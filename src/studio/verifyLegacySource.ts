// Use byte ranges so neither the stored import nor the external recording is
// loaded into memory as a whole.
export async function verifyLegacySource(blob: Blob, url: string, signal: AbortSignal) {
  const rangeSize = 8 * 1024 * 1024
  for (let start = 0; start < blob.size; start += rangeSize) {
    signal.throwIfAborted()
    const end = Math.min(start + rangeSize, blob.size)
    const response = await fetch(url, { signal, headers: { Range: `bytes=${start}-${end - 1}` } })
    if (response.status !== 206 || response.headers.get('content-range') !== `bytes ${start}-${end - 1}/${blob.size}`) {
      await response.body?.cancel()
      return false
    }
    const [original, local] = await Promise.all([blob.slice(start, end).arrayBuffer(), response.arrayBuffer()])
    if (local.byteLength !== original.byteLength) return false
    const [originalHash, localHash] = await Promise.all([crypto.subtle.digest('SHA-256', original), crypto.subtle.digest('SHA-256', local)])
    const localDigest = new Uint8Array(localHash)
    if (!new Uint8Array(originalHash).every((byte, index) => byte === localDigest[index])) return false
  }
  return blob.size > 0
}
