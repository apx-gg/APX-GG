import type { FileHandle } from 'node:fs/promises'

const EBML = 0x1a45dfa3
const SEGMENT = 0x18538067
const INFO = 0x1549a966
const TRACKS = 0x1654ae6b
const CLUSTER = 0x1f43b675
const CUES = 0x1c53bb6b

function uint(value: number) {
  const out = Buffer.alloc(8)
  out.writeBigUInt64BE(BigInt(value))
  const offset = out.findIndex((byte) => byte !== 0)
  return out.subarray(offset < 0 ? 7 : offset)
}

function size(value: number, fixedWidth?: number) {
  const width = fixedWidth ?? Array.from({ length: 8 }, (_, index) => index + 1)
    .find((candidate) => BigInt(value) < (1n << BigInt(candidate * 7)) - 1n)
  if (!width || BigInt(value) >= (1n << BigInt(width * 7)) - 1n) throw new Error('WebM element is too large.')
  const encoded = Buffer.alloc(8)
  encoded.writeBigUInt64BE((1n << BigInt(width * 7)) | BigInt(value))
  return encoded.subarray(8 - width)
}

function node(id: number, ...payload: Buffer[]) {
  const bytes = payload.reduce((total, part) => total + part.length, 0)
  return Buffer.concat([uint(id), size(bytes), ...payload])
}

function vint(bytes: Buffer, offset: number, isId = false) {
  const first = bytes[offset]
  if (!first) throw new Error('Invalid WebM header.')
  const width = Math.clz32(first) - 23
  if (offset + width > bytes.length || (isId && width > 4)) throw new Error('Truncated WebM header.')
  const mask = 0xff >> width
  let value = BigInt(isId ? first : first & mask)
  for (let index = 1; index < width; index++) value = (value << 8n) + BigInt(bytes[offset + index])
  const unknown = !isId && value === (1n << BigInt(width * 7)) - 1n
  if (!unknown && value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Invalid WebM element size.')
  return { width, value: unknown ? null : Number(value) }
}

export async function finalizeRecordedWebm(file: FileHandle, end: number) {
  let cached = Buffer.alloc(0)
  let cacheStart = 0
  async function read(offset: number, length: number) {
    if (offset < cacheStart || offset + length > cacheStart + cached.length) {
      const buffer = Buffer.alloc(Math.min(end - offset, 256 * 1024))
      const { bytesRead } = await file.read(buffer, 0, buffer.length, offset)
      cached = buffer.subarray(0, bytesRead)
      cacheStart = offset
    }
    return cached.subarray(offset - cacheStart, offset - cacheStart + length)
  }
  async function element(offset: number) {
    const bytes = await read(offset, Math.min(12, end - offset))
    const key = vint(bytes, 0, true)
    const length = vint(bytes, key.width)
    const data = offset + key.width + length.width
    const next = length.value === null ? null : data + length.value
    if (next !== null && next > end) throw new Error('WebM block extends beyond the file.')
    return { id: key.value, offset, keyWidth: key.width, data, next }
  }
  async function unsigned(start: number, limit: number) {
    const length = limit - start
    if (length < 1 || length > 6) throw new Error('Invalid WebM integer.')
    return (await read(start, length)).readUIntBE(0, length)
  }
  async function writeAll(bytes: Buffer, start: number) {
    let written = 0
    while (written < bytes.length) {
      const result = await file.write(bytes, written, bytes.length - written, start + written)
      if (!result.bytesWritten) throw new Error('Could not write the WebM seek index.')
      written += result.bytesWritten
    }
  }

  const header = await element(0)
  if (header.id !== EBML || header.next === null) throw new Error('The export has an invalid WebM header.')
  const segment = await element(header.next)
  if (segment.id !== SEGMENT || segment.next !== null) throw new Error('Unexpected recorded WebM segment.')
  const reserved = await element(segment.data)
  if (reserved.id !== 0xec || reserved.next === null || reserved.next - reserved.offset !== 128) {
    throw new Error('The recording did not reserve a WebM seek index.')
  }
  let infoOffset = 0
  let tracksOffset = 0
  let videoTrack = 0
  let timecodeScale = 1_000_000
  let declaredDuration = NaN
  let cluster: { offset: number; data: number; time: number | null; sizeOffset: number; next: number | null } | null = null
  const clusterSizes: { offset: number; bytes: Buffer }[] = []
  let lastVideoTime = -1
  const cuePoints: Buffer[] = []

  async function visitBlock(data: number, limit: number, offset: number, groupKeyframe?: boolean) {
    if (!cluster) throw new Error('A WebM block is missing its cluster.')
    const block = await read(data, Math.min(11, limit - data))
    const track = vint(block, 0)
    if (track.value !== videoTrack) return
    if (cluster.time === null || block.length < track.width + 3) throw new Error('Invalid WebM video timestamp.')
    const time = cluster.time + block.readInt16BE(track.width)
    if (time < lastVideoTime || time < 0) throw new Error('WebM video timestamps are out of order.')
    lastVideoTime = time
    if (groupKeyframe ?? Boolean(block[track.width + 2] & 0x80)) {
      cuePoints.push(node(0xbb, node(0xb3, uint(time)), node(0xb7, node(0xf7, uint(videoTrack)),
        node(0xf1, uint(cluster.offset - segment.data)), node(0xf0, uint(offset - cluster.data)))))
    }
  }
  for (let offset = reserved.next; offset < end;) {
    const item = await element(offset)
    if (item.id === CUES) throw new Error('Unexpected duplicate WebM cues.')
    if (item.id === CLUSTER) {
      if (cluster && cluster.next === null) clusterSizes.push({ offset: cluster.sizeOffset,
        bytes: size(offset - cluster.data, cluster.data - cluster.sizeOffset) })
      cluster = { offset, data: item.data, time: null, sizeOffset: offset + item.keyWidth, next: item.next }
      offset = item.data
      continue
    }
    if (item.next === null) throw new Error('Unexpected open-ended WebM element.')
    if (item.id === INFO) {
      infoOffset = offset
      for (let field = item.data; field < item.next;) {
        const detail = await element(field)
        if (detail.next === null || detail.next > item.next) throw new Error('Invalid WebM timing metadata.')
        if (detail.id === 0x2ad7b1) timecodeScale = await unsigned(detail.data, detail.next)
        if (detail.id === 0x4489) {
          const bytes = await read(detail.data, detail.next - detail.data)
          if (bytes.length === 8) declaredDuration = bytes.readDoubleBE()
          else if (bytes.length === 4) declaredDuration = bytes.readFloatBE()
        }
        field = detail.next
      }
    } else if (item.id === TRACKS) {
      tracksOffset = offset
      for (let entry = item.data; entry < item.next;) {
        const track = await element(entry)
        if (track.id !== 0xae || track.next === null || track.next > item.next) throw new Error('Invalid WebM track.')
        let trackNumber = 0
        let type = 0
        for (let field = track.data; field < track.next;) {
          const detail = await element(field)
          if (detail.next === null || detail.next > track.next) throw new Error('Invalid WebM track metadata.')
          if (detail.id === 0xd7) trackNumber = await unsigned(detail.data, detail.next)
          if (detail.id === 0x83) type = await unsigned(detail.data, detail.next)
          field = detail.next
        }
        if (type === 1) videoTrack = trackNumber
        entry = track.next
      }
    } else if (item.id === 0xe7 && cluster) cluster.time = await unsigned(item.data, item.next)
    else if (item.id === 0xa3) await visitBlock(item.data, item.next, offset)
    else if (item.id === 0xa0) {
      let block: { data: number; next: number } | null = null
      let referencesFrame = false
      for (let childOffset = item.data; childOffset < item.next;) {
        const child = await element(childOffset)
        if (child.next === null || child.next > item.next) throw new Error('Invalid WebM block group.')
        if (child.id === 0xa1) block = { data: child.data, next: child.next }
        if (child.id === 0xfb) referencesFrame = true
        childOffset = child.next
      }
      if (!block) throw new Error('A WebM block group is missing its video or audio.')
      await visitBlock(block.data, block.next, offset, !referencesFrame)
    }
    offset = item.next
  }
  if (cluster && cluster.next === null) clusterSizes.push({ offset: cluster.sizeOffset,
    bytes: size(end - cluster.data, cluster.data - cluster.sizeOffset) })
  if (!cuePoints.length || !infoOffset || !tracksOffset) throw new Error('The WebM export has no usable video seek points.')
  const declaredSeconds = declaredDuration * timecodeScale / 1_000_000_000
  const lastVideoSeconds = lastVideoTime * timecodeScale / 1_000_000_000
  if (!Number.isFinite(declaredSeconds) || declaredSeconds <= 0 ||
    Math.abs(declaredSeconds - lastVideoSeconds) > Math.max(.3, declaredSeconds * .005)) {
    throw new Error('The recorded WebM duration does not match its video timestamps.')
  }
  const cues = node(CUES, ...cuePoints)
  const seeks = [[INFO, infoOffset], [TRACKS, tracksOffset], [CUES, end]].map(([key, offset]) =>
    node(0x4dbb, node(0x53ab, uint(key)), node(0x53ac, uint(offset - segment.data))))
  const head = node(0x114d9b74, ...seeks)
  const filler = node(0xec, Buffer.alloc(128 - head.length - 2))
  if (head.length + filler.length !== 128) throw new Error('WebM seek index does not fit its reserved space.')

  for (const clusterSize of clusterSizes) await writeAll(clusterSize.bytes, clusterSize.offset)
  await writeAll(cues, end)
  await writeAll(Buffer.concat([head, filler]), reserved.offset)
  await writeAll(size(end + cues.length - segment.data, segment.data - segment.offset - segment.keyWidth), segment.offset + segment.keyWidth)
}
