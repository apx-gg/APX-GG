// Chromium's streaming recorder omits Duration from its WebM Info header.
// Its Segment is open-ended and has no SeekHead before Info, so adding this
// element in the first chunk leaves cluster data and timestamps untouched.
export async function withRecordedWebmDuration(chunk: Blob, seconds: number, reserveSeekHead = false): Promise<Blob> {
  const bytes = new Uint8Array(await chunk.slice(0, 64 * 1024).arrayBuffer())
  const header = elementAt(bytes, 0)
  if (header?.id !== 0x1a45dfa3 || header.end === null) return chunk
  const segment = elementAt(bytes, header.end)
  if (segment?.id !== 0x18538067 || segment.end !== null) return chunk
  const info = elementAt(bytes, segment.data)
  if (info?.id !== 0x1549a966 || info.end === null || info.end > bytes.length) return chunk

  let scale = 1_000_000
  for (let offset = info.data; offset < info.end;) {
    const field = elementAt(bytes, offset)
    if (!field || field.end === null || field.end > info.end) return chunk
    if (field.id === 0x4489) return chunk
    if (field.id === 0x2ad7b1) {
      scale = 0
      for (const byte of bytes.subarray(field.data, field.end)) scale = scale * 256 + byte
    }
    offset = field.end
  }
  if (!(scale > 0)) return chunk
  const duration = Uint8Array.of(0x44, 0x89, 0x88, 0, 0, 0, 0, 0, 0, 0, 0)
  new DataView(duration.buffer).setFloat64(3, seconds * 1_000_000_000 / scale)
  const size = info.end - info.data + duration.length
  const sizeWidth = size < 127 ? 1 : size < 16383 ? 2 : 3
  const sizeBytes = new Uint8Array(sizeWidth)
  let encoded = (1 << (7 * sizeWidth)) + size
  for (let index = sizeWidth - 1; index >= 0; index--) {
    sizeBytes[index] = encoded & 255
    encoded >>>= 8
  }
  const reserved = reserveSeekHead ? Uint8Array.of(0xec, 0xfe, ...new Uint8Array(126)) : new Uint8Array()
  return new Blob([chunk.slice(0, segment.data), reserved, chunk.slice(segment.data, info.sizeOffset),
    sizeBytes, chunk.slice(info.data, info.end), duration, chunk.slice(info.end)], { type: chunk.type })
}

function variableWidth(byte: number) {
  for (let width = 1; width <= 8; width++) if (byte & (0x80 >> (width - 1))) return width
  return 0
}

function elementAt(bytes: Uint8Array, offset: number) {
  const idWidth = variableWidth(bytes[offset] ?? 0)
  if (!idWidth || idWidth > 4) return null
  const sizeOffset = offset + idWidth
  const sizeWidth = variableWidth(bytes[sizeOffset] ?? 0)
  const data = sizeOffset + sizeWidth
  if (!sizeWidth || data > bytes.length) return null
  let id = 0
  for (let index = offset; index < sizeOffset; index++) id = id * 256 + bytes[index]
  const sizeMask = 0xff >> sizeWidth
  let size = bytes[sizeOffset] & sizeMask
  let unknown = size === sizeMask
  for (let index = sizeOffset + 1; index < data; index++) {
    size = size * 256 + bytes[index]
    unknown &&= bytes[index] === 0xff
  }
  if (!unknown && !Number.isSafeInteger(size)) return null
  return { id, sizeOffset, data, end: unknown ? null : data + size }
}
