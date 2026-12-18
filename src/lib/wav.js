// 16 kHz mono 16-bit PCM: what whisper.cpp reads directly, so no ffmpeg is needed.
const fs = require("fs");
const RATE = 16000;

function header(dataBytes) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + dataBytes, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(dataBytes, 40);
  return h;
}

function toPcm16(float32) {
  const b = Buffer.alloc(float32.length * 2);
  for (let i = 0; i < float32.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, float32[i])) * 32767), i * 2);
  return b;
}

// Opens a WAV for appending; the header gets its real sizes on close.
function writer(path) {
  const fd = fs.openSync(path, "w");
  fs.writeSync(fd, header(0));
  let bytes = 0;
  return {
    write(float32) { const b = toPcm16(float32); fs.writeSync(fd, b); bytes += b.length; },
    close() { fs.writeSync(fd, header(bytes), 0, 44, 0); fs.closeSync(fd); return bytes / 2 / RATE; },
    seconds: () => bytes / 2 / RATE,
  };
}

module.exports = { RATE, header, toPcm16, writer };
