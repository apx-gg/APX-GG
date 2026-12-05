import { inflateSync } from 'node:zlib'
import { readFile, writeFile } from 'node:fs/promises'

const sourcePath = 'src/assets/apx-mark.png'
const outputPath = 'build/installerSidebar.bmp'
const png = await readFile(sourcePath)
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
if (!png.subarray(0, 8).equals(signature)) throw new Error('APX installer logo is not a valid PNG.')

let width = 0
let height = 0
let bitDepth = 0
let colorType = 0
const imageData = []
for (let offset = 8; offset < png.length;) {
  const length = png.readUInt32BE(offset)
  const type = png.toString('ascii', offset + 4, offset + 8)
  const dataStart = offset + 8
  const dataEnd = dataStart + length
  const chunk = png.subarray(dataStart, dataEnd)
  if (type === 'IHDR') {
    width = chunk.readUInt32BE(0)
    height = chunk.readUInt32BE(4)
    bitDepth = chunk[8]
    colorType = chunk[9]
    if (bitDepth !== 8 || colorType !== 6 || chunk[12] !== 0) {
      throw new Error('Installer logo renderer supports only 8-bit RGBA PNG files without interlacing.')
    }
  } else if (type === 'IDAT') {
    imageData.push(chunk)
  } else if (type === 'IEND') break
  offset = dataEnd + 4
}
if (!width || !height || !imageData.length) throw new Error('APX installer logo PNG is incomplete.')

const stride = width * 4
const filtered = inflateSync(Buffer.concat(imageData))
const rgba = Buffer.alloc(height * stride)
const paeth = (a, b, c) => {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

for (let y = 0; y < height; y += 1) {
  const inputRow = y * (stride + 1)
  const filter = filtered[inputRow]
  const outputRow = y * stride
  for (let x = 0; x < stride; x += 1) {
    const raw = filtered[inputRow + 1 + x]
    const left = x >= 4 ? rgba[outputRow + x - 4] : 0
    const up = y > 0 ? rgba[outputRow + x - stride] : 0
    const upperLeft = y > 0 && x >= 4 ? rgba[outputRow + x - stride - 4] : 0
    let predictor = 0
    if (filter === 1) predictor = left
    else if (filter === 2) predictor = up
    else if (filter === 3) predictor = Math.floor((left + up) / 2)
    else if (filter === 4) predictor = paeth(left, up, upperLeft)
    else if (filter !== 0) throw new Error(`Unsupported PNG filter ${filter}.`)
    rgba[outputRow + x] = (raw + predictor) & 0xff
  }
}

const bitmapWidth = 164
const bitmapHeight = 314
const bitmapStride = Math.ceil(bitmapWidth * 3 / 4) * 4
const pixelData = Buffer.alloc(bitmapStride * bitmapHeight)
const logoWidth = 132
const logoHeight = Math.round(logoWidth * height / width)
const logoLeft = Math.floor((bitmapWidth - logoWidth) / 2)
const logoTop = 28
const blend = (x, y, color, alpha = 1) => {
  const row = bitmapHeight - 1 - y
  const offset = row * bitmapStride + x * 3
  for (let channel = 0; channel < 3; channel += 1) {
    pixelData[offset + channel] = Math.round(color[2 - channel] * alpha + [13, 11, 11][channel] * (1 - alpha))
  }
}

const pointInPolygon = (x, y, vertices) => {
  let inside = false
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i, i += 1) {
    const [xi, yi] = vertices[i]
    const [xj, yj] = vertices[j]
    const intersects = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
    if (intersects) inside = !inside
  }
  return inside
}

const paintLogoX = (targetWidth, targetHeight, left, top, paint) => {
  const sourcePolygons = [
    [[438, 11], [492, 11], [664, 166], [606, 166]],
    [[432, 166], [488, 166], [659, 11], [605, 11]],
  ]
  for (const sourcePolygon of sourcePolygons) {
    const polygon = sourcePolygon.map(([x, y]) => [left + x * targetWidth / 671, top + y * targetHeight / 177])
    const minX = Math.floor(Math.min(...polygon.map(([x]) => x)))
    const maxX = Math.ceil(Math.max(...polygon.map(([x]) => x)))
    const minY = Math.floor(Math.min(...polygon.map(([, y]) => y)))
    const maxY = Math.ceil(Math.max(...polygon.map(([, y]) => y)))
    for (let y = minY; y < maxY; y += 1) {
      for (let x = minX; x < maxX; x += 1) {
        if (pointInPolygon(x + 0.5, y + 0.5, polygon)) paint(x, y)
      }
    }
  }
}

for (let y = 0; y < bitmapHeight; y += 1) {
  for (let x = 0; x < bitmapWidth; x += 1) {
    const fade = Math.round(13 - 2 * y / bitmapHeight)
    const offset = (bitmapHeight - 1 - y) * bitmapStride + x * 3
    pixelData[offset] = fade
    pixelData[offset + 1] = 11
    pixelData[offset + 2] = 11
  }
}
for (let y = 0; y < 3; y += 1) {
  for (let x = 0; x < bitmapWidth; x += 1) blend(x, y, [211, 18, 59], 0.9)
}

for (let y = 0; y < logoHeight; y += 1) {
  for (let x = 0; x < logoWidth; x += 1) {
    const sourceX = (x + 0.5) * width / logoWidth - 0.5
    const sourceY = (y + 0.5) * height / logoHeight - 0.5
    const x0 = Math.max(0, Math.floor(sourceX))
    const y0 = Math.max(0, Math.floor(sourceY))
    const x1 = Math.min(width - 1, x0 + 1)
    const y1 = Math.min(height - 1, y0 + 1)
    const dx = Math.max(0, Math.min(1, sourceX - x0))
    const dy = Math.max(0, Math.min(1, sourceY - y0))
    const sourcePixel = (sx, sy, channel) => rgba[(sy * width + sx) * 4 + channel]
    const color = [0, 1, 2].map((channel) => {
      const top = sourcePixel(x0, y0, channel) * (1 - dx) + sourcePixel(x1, y0, channel) * dx
      const bottom = sourcePixel(x0, y1, channel) * (1 - dx) + sourcePixel(x1, y1, channel) * dx
      return top * (1 - dy) + bottom * dy
    })
    const alpha = ((sourcePixel(x0, y0, 3) * (1 - dx) + sourcePixel(x1, y0, 3) * dx) * (1 - dy)
      + (sourcePixel(x0, y1, 3) * (1 - dx) + sourcePixel(x1, y1, 3) * dx) * dy) / 255
    blend(logoLeft + x, logoTop + y, color, alpha)
  }
}
paintLogoX(logoWidth, logoHeight, logoLeft, logoTop, (x, y) => blend(x, y, [225, 27, 60], 0.98))

const bmpHeader = Buffer.alloc(54)
bmpHeader.write('BM', 0)
bmpHeader.writeUInt32LE(54 + pixelData.length, 2)
bmpHeader.writeUInt32LE(54, 10)
bmpHeader.writeUInt32LE(40, 14)
bmpHeader.writeInt32LE(bitmapWidth, 18)
bmpHeader.writeInt32LE(bitmapHeight, 22)
bmpHeader.writeUInt16LE(1, 26)
bmpHeader.writeUInt16LE(24, 28)
bmpHeader.writeUInt32LE(0, 30)
bmpHeader.writeUInt32LE(pixelData.length, 34)
bmpHeader.writeInt32LE(2835, 38)
bmpHeader.writeInt32LE(2835, 42)
await writeFile(outputPath, Buffer.concat([bmpHeader, pixelData]))
console.info(`Wrote branded NSIS sidebar to ${outputPath} (${bitmapWidth}x${bitmapHeight}).`)

const headerWidth = 150
const headerHeight = 57
const headerStride = Math.ceil(headerWidth * 3 / 4) * 4
const headerPixels = Buffer.alloc(headerStride * headerHeight)
const headerLogoWidth = 112
const headerLogoHeight = Math.round(headerLogoWidth * height / width)
const headerLogoLeft = Math.floor((headerWidth - headerLogoWidth) / 2)
const headerLogoTop = Math.floor((headerHeight - headerLogoHeight) / 2)
for (let y = 0; y < headerHeight; y += 1) {
  for (let x = 0; x < headerWidth; x += 1) {
    const offset = (headerHeight - 1 - y) * headerStride + x * 3
    const glow = Math.max(0, 1 - Math.sqrt(((x - 8) / 95) ** 2 + ((y - 8) / 54) ** 2))
    headerPixels[offset] = Math.round(27 + glow * 4)
    headerPixels[offset + 1] = 25
    headerPixels[offset + 2] = 25
  }
}
for (let y = 0; y < 2; y += 1) {
  for (let x = 0; x < headerWidth; x += 1) {
    const offset = (headerHeight - 1 - y) * headerStride + x * 3
    headerPixels[offset] = 59
    headerPixels[offset + 1] = 18
    headerPixels[offset + 2] = 211
  }
}
for (let y = 0; y < headerLogoHeight; y += 1) {
  for (let x = 0; x < headerLogoWidth; x += 1) {
    const sourceX = (x + 0.5) * width / headerLogoWidth - 0.5
    const sourceY = (y + 0.5) * height / headerLogoHeight - 0.5
    const x0 = Math.max(0, Math.floor(sourceX))
    const y0 = Math.max(0, Math.floor(sourceY))
    const x1 = Math.min(width - 1, x0 + 1)
    const y1 = Math.min(height - 1, y0 + 1)
    const dx = Math.max(0, Math.min(1, sourceX - x0))
    const dy = Math.max(0, Math.min(1, sourceY - y0))
    const sourcePixel = (sx, sy, channel) => rgba[(sy * width + sx) * 4 + channel]
    const alpha = ((sourcePixel(x0, y0, 3) * (1 - dx) + sourcePixel(x1, y0, 3) * dx) * (1 - dy)
      + (sourcePixel(x0, y1, 3) * (1 - dx) + sourcePixel(x1, y1, 3) * dx) * dy) / 255
    const targetOffset = (headerHeight - 1 - (headerLogoTop + y)) * headerStride + (headerLogoLeft + x) * 3
    for (let channel = 0; channel < 3; channel += 1) {
      const color = sourcePixel(x0, y0, 2 - channel) * (1 - dx) * (1 - dy)
        + sourcePixel(x1, y0, 2 - channel) * dx * (1 - dy)
        + sourcePixel(x0, y1, 2 - channel) * (1 - dx) * dy
        + sourcePixel(x1, y1, 2 - channel) * dx * dy
      headerPixels[targetOffset + channel] = Math.round(color * alpha + headerPixels[targetOffset + channel] * (1 - alpha))
    }
  }
}
paintLogoX(headerLogoWidth, headerLogoHeight, headerLogoLeft, headerLogoTop, (x, y) => {
  const offset = (headerHeight - 1 - y) * headerStride + x * 3
  headerPixels[offset] = 60
  headerPixels[offset + 1] = 27
  headerPixels[offset + 2] = 225
})
const header = Buffer.alloc(54)
header.write('BM', 0)
header.writeUInt32LE(54 + headerPixels.length, 2)
header.writeUInt32LE(54, 10)
header.writeUInt32LE(40, 14)
header.writeInt32LE(headerWidth, 18)
header.writeInt32LE(headerHeight, 22)
header.writeUInt16LE(1, 26)
header.writeUInt16LE(24, 28)
header.writeUInt32LE(0, 30)
header.writeUInt32LE(headerPixels.length, 34)
header.writeInt32LE(2835, 38)
header.writeInt32LE(2835, 42)
const headerPath = 'build/installerHeader.bmp'
await writeFile(headerPath, Buffer.concat([header, headerPixels]))
console.info(`Wrote branded NSIS header to ${headerPath} (${headerWidth}x${headerHeight}).`)
