/*
  This library manages file pairs
*/

// Global npm libraries
import fs from 'fs'
import axios from 'axios'

// Local libraries
import config from '../../../../config/index.js'

// Pin claims were previously funded and signed with the uploader's WIF, which
// was passed in through the tus Upload-Metadata header. That key handling has
// been removed for security (see README), so this service can no longer create
// a pin claim. Callers get this error instead of a half-working claim.
const PIN_CLAIM_REMOVED = 'WIF-based pin claims removed; use ipfs-file-stager + explorer.psffpp.com'

class FilePairMgmnt {
  constructor (localConfig = {}) {
    this.adapters = localConfig.adapters
    if (!this.adapters) {
      throw new Error(
        'Instance of Adapters library required when instantiating FilePairMgmnt Controller.'
      )
    }

    // Encapsulate dependencies
    this.axios = axios
    this.config = config
    this.fs = fs

    // State
    this.sn = 0
    this.allPairs = []
    this.hasOriginal = false
    this.hasThumbnail = false
    this.useThumbnail = false

    // Bind 'this' object to all subfunctions
    this.addFile = this.addFile.bind(this)
    this.addFileToIpfs = this.addFileToIpfs.bind(this)
    // this.checkPairs = this.checkPairs.bind(this)
    this.getPair = this.getPair.bind(this)

    // this.checkPairInterval = setInterval(this.checkPairs, 60000 * 10)
  }

  // Called by a timer interval to display data about pairs.
  // checkPairs () {
  //   try {
  //     // console.log('this.allPairs: ', this.allPairs)
  //
  //     const now = new Date()
  //
  //     console.log(`Heartbeat: ${now.toLocaleString()}, Number of file uploaded: ${this.allPairs.length}`)
  //   } catch (err) {
  //     console.error('Error in checkPairs()')
  //     throw err
  //   }
  // }

  // Get the status of an file-upload pair. This used by the REST API to get
  // the status of pinning the file.
  async getPair (sn) {
    try {
      console.log('getPair() sn: ', sn)

      let pairFound = false

      for (let i = 0; i < this.allPairs.length; i++) {
        const thisPair = this.allPairs[i]
        const thisSn = parseInt(thisPair.sn)
        // console.log('thisSn: ', thisSn)
        // console.log('typeof sn: ', typeof sn)
        // console.log('typeof thisSn: ', typeof thisSn)

        if (thisSn === parseInt(sn)) {
          // console.log('Pair found!')

          pairFound = thisPair

          break
        }
      }
      console.log('pairFound: ', pairFound)

      if (!pairFound) return pairFound

      // Never return uploader-supplied private key material. Older versions of
      // this service stored the uploader's WIF and echoed it back here.
      if (pairFound.originalFile) delete pairFound.originalFile.wif

      if (!pairFound.cid) return pairFound

      // Get the pin status from ipfs-file-pin-service
      // const result = await axios.get(`http://localhost:5031/ipfs/pin-status/${pairFound.cid}`)
      const result = await this.axios.get(`${this.config.filePinServer}/ipfs/pin-status/${pairFound.cid}`)

      // Display result on command line, but reduce screen spam.
      try {
        result.data.pobTxDetails = result.data.pobTxDetails.txid
        result.data.claimTxDetails = result.data.claimTxDetails.txid
        console.log('result.data2: ', result.data)
      } catch (err) { /* exit quietly */ }

      pairFound.dataPinned = result.data.dataPinned

      return pairFound
    } catch (err) {
      console.error('Error in getPair()')
      throw err
    }
  }

  // Add a file to the pair
  async addFile (inObj = {}) {
    try {
      console.log('addFile() inObj: ', inObj)

      const { fileSizeInMegabytes, desiredFileName, sn } = inObj

      // Input validation
      if (!fileSizeInMegabytes) {
        throw new Error('File object input must contain a fileSizeInMegabytes property')
      }
      if (!desiredFileName) {
        throw new Error('File object input must contain a desiredFileName property')
      }
      if (!sn) {
        throw new Error('File object input must contain a sn (serial number) property')
      }

      // Create a new File Pair. Only the fields needed to track the upload are
      // retained; any other uploader-supplied metadata (such as a wif) is
      // dropped by the FilePair constructor.
      const thisPair = new FilePair(inObj)
      console.log('new file pair created: ', thisPair)

      if (fileSizeInMegabytes > 100) {
        throw new Error('File size is over 100 MB')
      }

      console.log('upload complete for this file pair: ', thisPair)

      let cid = null
      try {
        cid = await this.addFileToIpfs(thisPair)
      } catch (err) {
        console.log(`File was not pinned: ${err.message}`)
        thisPair.dataPinned = false
        // addFileToIpfs() records the CID on the pair before the (removed)
        // pin-claim step, so keep it if it is available.
        cid = thisPair.cid || null
      }

      thisPair.cid = cid

      this.allPairs.push(thisPair)

      return true
    } catch (err) {
      console.error('Error in addPair(): ', err)
      throw err
    }
  }

  // Instruct the IPFS node to add the selected file to IPFS, so that it can
  // be downloaded and pinned by the pinning cluster.
  async addFileToIpfs (filePair) {
    try {
      console.log('file-pair-mgmnt.js/addFileToIpfs() ready to upload file')
      console.log('filePair: ', filePair)

      const path = `files/${filePair.originalFile.desiredFileName}`

      const readableStream = this.fs.createReadStream(path)

      const fileObj = {
        path,
        content: readableStream
      }
      // console.log('fileObj: ', fileObj)

      const options = {
        cidVersion: 1,
        wrapWithDirectory: true
      }

      const fileData = await this.adapters.ipfs.ipfs.fs.addFile(fileObj, options)
      console.log('fileData: ', fileData)

      const cid = fileData.toString()
      console.log(`File added with CID: ${cid}`)

      filePair.cid = cid

      // The pin claim used to be generated here, signed with the uploader's
      // WIF. That key handling has been removed (see README), so this service
      // can no longer create a pin claim. Fail loudly rather than returning a
      // file that looks like it is queued for pinning.
      throw new Error(PIN_CLAIM_REMOVED)
    } catch (err) {
      console.error('Error in addFileToIpfs()')

      throw err
    }
  }

  // Create a Pin Claim on the blockchain. This used to cause ipfs-file-pin-service
  // instances to download and pin the file.
  //
  // @deprecated The claim was funded and signed with the uploader's WIF, which
  // this service no longer accepts. The method is kept so that callers get a
  // clear error instead of a half-working claim. Pin claims are now created by
  // ipfs-file-stager, and pinning status can be checked at explorer.psffpp.com.
  async createPinClaim () {
    throw new Error(PIN_CLAIM_REMOVED)
  }
}

class FilePair {
  constructor (inObj = {}) {
    const { fileSizeInMegabytes, desiredFileName, sn } = inObj

    // Input validation
    if (!fileSizeInMegabytes) {
      throw new Error('File object input must contain a fileSizeInMegabytes property')
    }
    if (!desiredFileName) {
      throw new Error('File object input must contain a desiredFileName property')
    }
    if (!sn) {
      throw new Error('File object input must contain a sn (serial number) property')
    }

    // State
    // if (desiredFileName.includes('thumbnail')) {
    //   this.thumbnailFile = inObj
    //   this.thumbnailFile.isThubnail = true
    //
    //   this.thumbnailFile.isOver1MB = false
    //   if (fileSizeInMegabytes > 1) this.thumbnailFile.isOver1MB = true
    // } else {
    // Only retain the fields needed to track the file. Copying the raw input
    // object would retain uploader-supplied key material (e.g. a wif).
    this.originalFile = {
      desiredFileName,
      sn,
      fileSizeInMegabytes,
      isThumbnail: false,
      isOver1MB: fileSizeInMegabytes > 100
    }
    // }

    this.sn = sn
    this.useThumbnail = false
    this.uploadComplete = false
  }
}

export { FilePairMgmnt, FilePair }
