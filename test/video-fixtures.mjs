export function mp4Box(type, payload) {
  const box = Buffer.alloc(8 + payload.length)
  box.writeUInt32BE(box.length, 0)
  box.write(type, 4, 'ascii')
  payload.copy(box, 8)
  return box
}

export function makeMp4({ duration = 3.2, timescale = 1000, videoTrack = true, brand = 'isom' } = {}) {
  const header = Buffer.alloc(100)
  header.writeUInt32BE(timescale, 12)
  header.writeUInt32BE(Math.round(duration * timescale), 16)
  const handler = Buffer.alloc(24)
  handler.write(videoTrack ? 'vide' : 'soun', 8, 'ascii')
  const trak = mp4Box('trak', mp4Box('mdia', mp4Box('hdlr', handler)))
  const ftyp = mp4Box('ftyp', Buffer.concat([Buffer.from(brand.padEnd(4, ' ').slice(0, 4), 'ascii'), Buffer.alloc(4), Buffer.from('isom', 'ascii')]))
  return Buffer.concat([ftyp, mp4Box('moov', Buffer.concat([mp4Box('mvhd', header), trak]))])
}

export function makePng(width = 4, height = 3, marker = 0) {
  const bytes = Buffer.alloc(25)
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes, 0)
  bytes.write('IHDR', 12, 'ascii')
  bytes.writeUInt32BE(width, 16)
  bytes.writeUInt32BE(height, 20)
  bytes[24] = marker
  return bytes
}

export function makeJpeg(width = 32, height = 16) {
  const bytes = Buffer.alloc(21)
  bytes.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08], 0)
  bytes.writeUInt16BE(height, 7)
  bytes.writeUInt16BE(width, 9)
  return bytes
}

export function makeBmp(width = 3, height = 2, marker = 0) {
  const bytes = Buffer.alloc(54)
  bytes.write('BM', 0, 'ascii')
  bytes.writeUInt32LE(bytes.length, 2)
  bytes.writeUInt32LE(54, 10)
  bytes.writeUInt32LE(40, 14)
  bytes.writeInt32LE(width, 18)
  bytes.writeInt32LE(height, 22)
  bytes.writeUInt16LE(1, 26)
  bytes.writeUInt16LE(24, 28)
  bytes[53] = marker
  return bytes
}

export function makeWav(marker = 0) {
  const bytes = Buffer.alloc(44)
  bytes.write('RIFF', 0, 'ascii')
  bytes.writeUInt32LE(36, 4)
  bytes.write('WAVEfmt ', 8, 'ascii')
  bytes.writeUInt32LE(16, 16)
  bytes[43] = marker
  return bytes
}

export function makeMp3(marker = 0) {
  const bytes = Buffer.alloc(24)
  bytes.write('ID3', 0, 'ascii')
  bytes[3] = 4
  bytes[23] = marker
  return bytes
}
