/*
  Unit tests for the REST API handler for the /files endpoints.
*/

// Public npm libraries
import { assert } from 'chai'
import sinon from 'sinon'
import * as url from 'url'

// Local libraries
import FileController from '../../../../../src/controllers/rest-api/file-ctl/controller.js'
import adapters from '../../../mocks/adapters/index.js'
import UseCasesMock from '../../../mocks/use-cases/index.js'

import { context as mockContext } from '../../../mocks/ctx-mock.js'

const __dirname = url.fileURLToPath(new URL('.', import.meta.url))
const filesDir = `${__dirname}../../../../../files`

let uut
let sandbox
let ctx

describe('#IPFS REST API', () => {
  before(async () => {
  })

  beforeEach(() => {
    const useCases = new UseCasesMock()

    uut = new FileController({ adapters, useCases })

    sandbox = sinon.createSandbox()

    // Mock the context object.
    ctx = mockContext()
  })

  afterEach(() => sandbox.restore())

  describe('#constructor', () => {
    it('should throw an error if adapters are not passed in', () => {
      try {
        uut = new FileController()

        assert.fail('Unexpected code path')
      } catch (err) {
        assert.include(
          err.message,
          'Instance of Adapters library required when instantiating /files REST Controller.'
        )
      }
    })

    it('should throw an error if useCases are not passed in', () => {
      try {
        uut = new FileController({ adapters })

        assert.fail('Unexpected code path')
      } catch (err) {
        assert.include(
          err.message,
          'Instance of Use Cases library required when instantiating /files REST Controller.'
        )
      }
    })
  })

  describe('#POST /addFile', () => {
    it('should return the output of tus', async () => {
      sandbox.stub(uut.tusServer, 'handle').returns(true)

      ctx.request.body = {}

      const result = await uut.addFile(ctx)

      assert.equal(result, true)
    })
  })

  describe('#GET /status', () => {
    it('should return 422 status on biz logic error', async () => {
      try {
        // Force an error
        sandbox.stub(uut.filePairMgmnt, 'getPair').rejects(new Error('test error'))

        ctx.params = {
          sn: 'test-sn'
        }

        await uut.fileStatus(ctx)

        assert.fail('Unexpected result')
      } catch (err) {
        console.log('err: ', err)
        assert.equal(err.status, 422)
        assert.include(err.message, 'test error')
      }
    })

    it('should return 200 status on success', async () => {
      // Mock dependencies
      sandbox.stub(uut.filePairMgmnt, 'getPair').resolves({ a: 'b' })

      ctx.params = {
        sn: 'test-sn'
      }

      await uut.fileStatus(ctx)
      // console.log('ctx.body: ', ctx.body)

      assert.property(ctx.body, 'success')
      assert.equal(ctx.body.success, true)
    })

    it('should never return a wif, even for a legacy file pair', async () => {
      // Simulate a file pair created by an older version of this service, which
      // stored the uploader-supplied WIF.
      uut.filePairMgmnt.allPairs.push({
        originalFile: {
          desiredFileName: 'aah.jpeg',
          sn: '4435',
          fileSizeInMegabytes: 0.1,
          wif: 'placeholder-not-a-private-key'
        },
        sn: '4435',
        cid: 'bafkreih7eeixbkyvabqdde4g5mdourjidxpsgf6bgz6f7ouxqr24stg6f4',
        dataPinned: false
      })

      // Mock dependencies and force desired code path
      sandbox.stub(uut.filePairMgmnt.axios, 'get').resolves({ data: { dataPinned: false } })

      ctx.params = {
        sn: '4435'
      }

      await uut.fileStatus(ctx)

      assert.equal(ctx.body.success, true)
      assert.notProperty(ctx.body.fileStatus.originalFile, 'wif')
      assert.notInclude(JSON.stringify(ctx.body), 'wif')
    })
  })

  describe('#onUploadCreate', () => {
    it('should strip a wif from the tus metadata', async () => {
      const upload = {
        metadata: {
          sn: '4435',
          wif: 'placeholder-not-a-private-key',
          filename: 'aah.jpeg'
        }
      }

      await uut.onUploadCreate({}, {}, upload)

      assert.notProperty(upload.metadata, 'wif')
      assert.equal(upload.metadata.sn, '4435')
      assert.equal(upload.metadata.filename, 'aah.jpeg')
    })

    it('should not throw if there is no metadata', async () => {
      const res = { statusCode: 201 }

      const result = await uut.onUploadCreate({}, res, {})

      assert.equal(result, res)
    })
  })

  describe('#tusEventHandler', () => {
    it('should return true on successful upload without a wif', async () => {
      const upload = {
        id: 'ad369eb4032ec52b18f5eb253df0cdf2',
        size: 81527,
        offset: 81527,
        metadata: {
          test: 'avatar',
          sn: '4435',
          relativePath: 'null',
          name: 'aah.jpeg',
          type: 'image/jpeg',
          filetype: 'image/jpeg',
          filename: 'aah.jpeg'
        },
        creation_date: '2024-01-10T14:48:03.209Z'
      }

      // Mock dependencies and force desired code path
      sandbox.stub(uut.fs, 'renameSync').returns()
      sandbox.stub(uut.fs, 'statSync').returns({ size: 100 })
      sandbox.stub(uut.filePairMgmnt, 'addFile').returns()

      const result = await uut.tusEventHandler({}, {}, upload)

      assert.equal(result, true)

      // No key material is passed on to the file-pair manager.
      const fileObj = uut.filePairMgmnt.addFile.firstCall.args[0]
      assert.notProperty(fileObj, 'wif')
      assert.equal(fileObj.desiredFileName, 'aah.jpeg')
    })

    it('should scrub a persisted wif from the tus metadata file', async () => {
      const upload = {
        id: 'ad369eb4032ec52b18f5eb253df0cdf2',
        metadata: {
          sn: '4435',
          filename: 'aah.jpeg'
        }
      }

      // Simulate a tus metadata file written by an older version of this
      // service, which persisted the uploader-supplied WIF.
      const metaPath = `${filesDir}/${upload.id}.json`
      uut.fs.mkdirSync(filesDir, { recursive: true })
      uut.fs.writeFileSync(
        metaPath,
        JSON.stringify({
          id: upload.id,
          size: 81527,
          offset: 81527,
          metadata: {
            sn: '4435',
            wif: 'placeholder-not-a-private-key',
            filename: 'aah.jpeg'
          },
          creation_date: '2024-01-10T14:48:03.209Z'
        }, null, 2)
      )

      // Mock dependencies and force desired code path
      sandbox.stub(uut.fs, 'renameSync').returns()
      sandbox.stub(uut.fs, 'statSync').returns({ size: 100 })
      sandbox.stub(uut.filePairMgmnt, 'addFile').returns()

      try {
        const result = await uut.tusEventHandler({}, {}, upload)

        assert.equal(result, true)

        const metaStr = uut.fs.readFileSync(metaPath, 'utf8')
        assert.notInclude(metaStr, 'wif')

        const meta = JSON.parse(metaStr)
        assert.notProperty(meta.metadata, 'wif')
        assert.equal(meta.metadata.filename, 'aah.jpeg')
      } finally {
        uut.fs.rmSync(metaPath, { force: true })
      }
    })

    it('should catch, report, and throw errors', async () => {
      const result = await uut.tusEventHandler()

      assert.equal(result, false)
    })
  })

  // describe('#POST /relays', () => {
  //   it('should return 422 status on biz logic error', async () => {
  //     try {
  //       // Force an error
  //       sandbox.stub(uut.adapters.ipfs, 'getRelays').rejects(new Error('test error'))
  //
  //       await uut.getRelays(ctx)
  //
  //       assert.fail('Unexpected result')
  //     } catch (err) {
  //       assert.equal(err.status, 422)
  //       assert.include(err.message, 'test error')
  //     }
  //   })
  //
  //   it('should return 200 status on success', async () => {
  //     // Mock dependencies
  //     sandbox.stub(uut.adapters.ipfs, 'getRelays').resolves({ a: 'b' })
  //
  //     await uut.getRelays(ctx)
  //     // console.log('ctx.body: ', ctx.body)
  //
  //     assert.property(ctx.body, 'relays')
  //     assert.equal(ctx.body.relays.a, 'b')
  //   })
  // })
  //
  // describe('#POST /connect', () => {
  //   it('should return 422 status on biz logic error', async () => {
  //     try {
  //       // Force an error
  //       sandbox.stub(uut.adapters.ipfs.ipfsCoordAdapter.ipfsCoord.adapters.ipfs, 'connectToPeer').rejects(new Error('test error'))
  //
  //       ctx.request.body = {
  //         multiaddr: '/ip4/161.35.99.207/tcp/4001/p2p/12D3KooWDtj9cfj1SKuLbDNKvKRKSsGN8qivq9M8CYpLPDpcD5pu'
  //       }
  //
  //       await uut.connect(ctx)
  //
  //       assert.fail('Unexpected result')
  //     } catch (err) {
  //       assert.equal(err.status, 422)
  //       assert.include(err.message, 'test error')
  //     }
  //   })
  //
  //   it('should return 200 status on success', async () => {
  //     // Mock dependencies
  //     sandbox.stub(uut.adapters.ipfs.ipfsCoordAdapter.ipfsCoord.adapters.ipfs, 'connectToPeer').resolves({ success: true })
  //
  //     ctx.request.body = {
  //       multiaddr: '/ip4/161.35.99.207/tcp/4001/p2p/12D3KooWDtj9cfj1SKuLbDNKvKRKSsGN8qivq9M8CYpLPDpcD5pu'
  //     }
  //
  //     await uut.connect(ctx)
  //     // console.log('ctx.body: ', ctx.body)
  //
  //     assert.property(ctx.body, 'success')
  //     assert.equal(ctx.body.success, true)
  //   })
  // })
  //
  // describe('#handleError', () => {
  //   it('should still throw error if there is no message', () => {
  //     try {
  //       const err = {
  //         status: 404
  //       }
  //
  //       uut.handleError(ctx, err)
  //     } catch (err) {
  //       assert.include(err.message, 'Not Found')
  //     }
  //   })
  //
  //   it('should throw error with message', () => {
  //     try {
  //       const err = {
  //         status: 422,
  //         message: 'test error'
  //       }
  //
  //       uut.handleError(ctx, err)
  //     } catch (err) {
  //       assert.include(err.message, 'test error')
  //     }
  //   })
  // })
})
