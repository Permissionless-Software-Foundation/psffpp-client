/*
  Unit tests for the file-pair-mgmnt.js library
*/

// Public npm libraries
import { assert } from 'chai'
import sinon from 'sinon'
import cloneDeep from 'lodash.clonedeep'

// Local libraries
import { FilePairMgmnt, FilePair } from '../../../../../src/controllers/rest-api/file-ctl/file-pair-mgmnt.js'
import adapters from '../../../mocks/adapters/index.js'
import mockDataLib from '../../../mocks/controllers/file-pair-mock.js'

describe('#FilePairMgmnt', () => {
  let uut
  let sandbox
  let mockData

  beforeEach(() => {
    uut = new FilePairMgmnt({ adapters })

    sandbox = sinon.createSandbox()

    mockData = cloneDeep(mockDataLib)
  })

  afterEach(() => sandbox.restore())

  describe('#constructor', () => {
    it('should throw an error if adapters are not passed in', () => {
      try {
        uut = new FilePairMgmnt()

        assert.fail('Unexpected code path')
      } catch (err) {
        assert.include(
          err.message,
          'Instance of Adapters library required when instantiating FilePairMgmnt Controller.'
        )
      }
    })
  })

  describe('#getPair', () => {
    it('should return a file pair given the serial number', async () => {
      const sn = 77702
      uut.allPairs.push(mockData.filePair01)

      // Mock dependencies and force desired code path
      sandbox.stub(uut.axios, 'get').resolves({ data: mockData.pairQuery01 })

      const result = await uut.getPair(sn)
      // console.log('result: ', result)

      assert.equal(result.dataPinned, false)
    })

    it('should return false if pair can not be found', async () => {
      const result = await uut.getPair(1234)
      // console.log('result: ', result)

      assert.equal(result, false)
    })

    it('should never return a wif in the pair', async () => {
      const sn = 77702
      const pair = cloneDeep(mockData.filePair01)
      // Simulate a pair created by an older version of this service, which
      // retained the uploader-supplied WIF.
      pair.originalFile.wif = 'placeholder-not-a-private-key'
      uut.allPairs.push(pair)

      // Mock dependencies and force desired code path
      sandbox.stub(uut.axios, 'get').resolves({ data: mockData.pairQuery01 })

      const result = await uut.getPair(sn)

      assert.notProperty(result.originalFile, 'wif')
      assert.notInclude(JSON.stringify(result), 'wif')
    })

    it('should catch, report, and throw errors', async () => {
      try {
        const sn = 77702
        uut.allPairs.push(mockData.filePair01)

        // Mock dependencies and force desired code path
        sandbox.stub(uut.axios, 'get').rejects(new Error('test error'))

        await uut.getPair(sn)

        assert.fail('Unexpected code path')
      } catch (err) {
        assert.include(err.message, 'test error')
      }
    })
  })

  describe('#addFile', () => {
    it('should add a file to the filePair array', async () => {
      // Mock dependencies and force desired code path
      sandbox.stub(uut.fs, 'createReadStream').returns({})
      sandbox.stub(uut.adapters.ipfs.ipfs.fs, 'addFile').resolves('bafkreih7eeixbkyvabqdde4g5mdourjidxpsgf6bgz6f7ouxqr24stg6f4')

      const result = await uut.addFile(mockData.addFileIn01)
      // console.log('result: ', result)

      assert.equal(result, true)

      // The upload still completes, but the file is not pinned, because the
      // WIF-based pin claim has been removed.
      const pair = uut.allPairs[0]
      assert.equal(pair.cid, 'bafkreih7eeixbkyvabqdde4g5mdourjidxpsgf6bgz6f7ouxqr24stg6f4')
      assert.equal(pair.dataPinned, false)
    })

    it('should not retain a wif supplied with the upload', async () => {
      // Mock dependencies and force desired code path
      sandbox.stub(uut.fs, 'createReadStream').returns({})
      sandbox.stub(uut.adapters.ipfs.ipfs.fs, 'addFile').resolves('bafkreih7eeixbkyvabqdde4g5mdourjidxpsgf6bgz6f7ouxqr24stg6f4')

      const inObj = cloneDeep(mockData.addFileIn01)
      inObj.wif = 'placeholder-not-a-private-key'

      const result = await uut.addFile(inObj)

      assert.equal(result, true)
      assert.notProperty(uut.allPairs[0].originalFile, 'wif')
      assert.notInclude(JSON.stringify(uut.allPairs[0]), 'wif')
    })

    it('should throw an error fileSizeInMegabytes property is not included', async () => {
      try {
        await uut.addFile()

        assert.fail('Unexpected code path')
      } catch (err) {
        assert.include(err.message, 'File object input must contain a fileSizeInMegabytes property')
      }
    })

    it('should throw an error desiredFileName property is not included', async () => {
      try {
        await uut.addFile({ fileSizeInMegabytes: 100 })

        assert.fail('Unexpected code path')
      } catch (err) {
        assert.include(err.message, 'File object input must contain a desiredFileName property')
      }
    })

    it('should throw an error sn property is not included', async () => {
      try {
        await uut.addFile({ fileSizeInMegabytes: 100, desiredFileName: 'test.txt' })

        assert.fail('Unexpected code path')
      } catch (err) {
        assert.include(err.message, 'File object input must contain a sn (serial number) property')
      }
    })

    // it('should throw an error if file is over 1 MB', async () => {
    //   try {
    //     mockData.addFileIn01.fileSizeInMegabytes = 1.2
    //
    //     await uut.addFile(mockData.addFileIn01)
    //
    //     assert.fail('Unexpected code path')
    //   } catch (err) {
    //     assert.include(err.message, 'File size is over 1 MB')
    //   }
    // })
  })

  describe('#addFileToIpfs', () => {
    it('should add file to IPFS and record the CID', async () => {
      // Mock dependencies and force desired code path
      sandbox.stub(uut.fs, 'createReadStream').resolves({})
      sandbox.stub(uut.adapters.ipfs.ipfs.fs, 'addFile').resolves(mockData.filePair01.cid)

      const filePair = cloneDeep(mockData.filePair01)

      try {
        await uut.addFileToIpfs(filePair)

        assert.fail('Unexpected code path')
      } catch (err) {
        // Pin claims required the uploader's WIF, which is no longer accepted.
        assert.include(err.message, 'WIF-based pin claims removed')
        assert.include(err.message, 'ipfs-file-stager')
      }

      assert.equal(filePair.cid, mockData.filePair01.cid)
    })

    it('should catch, report, and throw errors', async () => {
      // Force error
      sandbox.stub(uut.fs, 'createReadStream').rejects(new Error('test error'))

      try {
        await uut.addFileToIpfs(mockData.filePair01)

        assert.fail('Unexpected code path')
      } catch (err) {
        // console.log('error: ', err)
        assert.include(err.message, 'Cannot read')
      }
    })
  })

  describe('#createPinClaim', () => {
    it('should throw a clear error, because WIF-based pin claims are removed', async () => {
      try {
        await uut.createPinClaim({
          cid: 'bafkreih7eeixbkyvabqdde4g5mdourjidxpsgf6bgz6f7ouxqr24stg6f4',
          filename: 'test.txt'
        })

        assert.fail('Unexpected code path')
      } catch (err) {
        assert.include(err.message, 'WIF-based pin claims removed')
        assert.include(err.message, 'ipfs-file-stager')
        assert.include(err.message, 'explorer.psffpp.com')
      }
    })
  })

  describe('#FilePair', () => {
    it('should generate a file-pair instance', () => {
      const inObj = {
        fileSizeInMegabytes: 0.1,
        desiredFileName: 'test.txt',
        sn: 12345
      }

      const result = new FilePair(inObj)
      // console.log('result: ', result)

      assert.property(result, 'originalFile')
    })

    it('should not retain uploader-supplied private key material', () => {
      const inObj = {
        fileSizeInMegabytes: 0.1,
        desiredFileName: 'test.txt',
        sn: 12345,
        wif: 'placeholder-not-a-private-key'
      }

      const result = new FilePair(inObj)

      assert.notProperty(result.originalFile, 'wif')
    })

    it('should throw an error if fileSizeInMegabytes is not specified', () => {
      try {
        const result = new FilePair()

        assert.fail('Unexpected code path')
        console.log('result: ', result)
      } catch (err) {
        assert.include(err.message, 'File object input must contain a fileSizeInMegabytes property')
      }
    })

    it('should throw an error if desiredFileName is not specified', () => {
      try {
        const inObj = {
          fileSizeInMegabytes: 0.1
        }

        const result = new FilePair(inObj)

        assert.fail('Unexpected code path')
        console.log(result)
      } catch (err) {
        assert.include(err.message, 'File object input must contain a desiredFileName property')
      }
    })

    it('should throw an error if serial number is not specified', () => {
      try {
        const inObj = {
          fileSizeInMegabytes: 0.1,
          desiredFileName: 'test.txt'
        }

        const result = new FilePair(inObj)

        assert.fail('Unexpected code path')
        console.log(result)
      } catch (err) {
        assert.include(err.message, 'File object input must contain a sn (serial number) property')
      }
    })
  })
})
