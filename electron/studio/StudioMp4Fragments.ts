import { open } from 'node:fs/promises'

/** Return the byte immediately after the last complete movie fragment. */
export async function completeStudioMp4Length(source: string): Promise<number> {
  const file = await open(source, 'r')
  try {
    const { size } = await file.stat()
    const header = Buffer.alloc(16)
    let initialized = false
    let awaitingMedia = false
    let verifiedEnd = 0
    for (let offset = 0; offset <= size - 8;) {
      if ((await file.read(header, 0, 8, offset)).bytesRead !== 8) break
      const kind = header.toString('ascii', 4, 8)
      let length = header.readUInt32BE(0)
      let headerSize = 8
      if (length === 1) {
        if ((await file.read(header, 8, 8, offset + 8)).bytesRead !== 8) break
        const extended = header.readBigUInt64BE(8)
        if (extended > BigInt(size - offset)) break
        length = Number(extended)
        headerSize = 16
      }
      if (length < headerSize || length > size - offset) break
      if (kind === 'moov') initialized = true
      if (initialized && kind === 'moof') awaitingMedia = true
      else if (kind === 'mdat' && awaitingMedia && length > headerSize) {
        verifiedEnd = offset + length
        awaitingMedia = false
      } else awaitingMedia = false
      offset += length
    }
    return verifiedEnd
  } finally {
    await file.close()
  }
}
