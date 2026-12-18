// Collects one second of 16 kHz samples, then hands it to the page.
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(16000); this.n = 0; this.port.onmessage = () => this.flush(); }
  flush() { if (this.n) { this.port.postMessage(this.buf.slice(0, this.n)); this.n = 0; } }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) for (let i = 0; i < ch.length; i++) { this.buf[this.n++] = ch[i]; if (this.n === this.buf.length) this.flush(); }
    return true;
  }
}
registerProcessor("tap", Tap);
