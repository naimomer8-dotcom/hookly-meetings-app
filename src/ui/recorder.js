// Records two tracks: the mic (the owner) and the computer's sound (the other side), as 16 kHz mono.
let ctx = null, streams = [], taps = [];

async function tap(stream, track) {
  const src = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "tap");
  node.port.onmessage = (e) => window.api.chunk(track, e.data.buffer);
  src.connect(node);
  taps.push(node); streams.push(stream);
}

async function start() {
  ctx = new AudioContext({ sampleRate: 16000 });
  await ctx.audioWorklet.addModule("worklet.js");
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
  await tap(mic, "mic");
  let sys = false;
  if (window.api.platform !== "linux") {
    try {
      const d = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      d.getVideoTracks().forEach((t) => t.stop());
      // without permission a Mac still returns a track, already ended
      if (d.getAudioTracks().some((t) => t.readyState === "live")) { await tap(new MediaStream(d.getAudioTracks()), "sys"); sys = true; }
    } catch {}
  }
  window.api.recStarted({ sys });
}

async function stop() {
  for (const n of taps) n.port.postMessage("flush");
  await new Promise((r) => setTimeout(r, 300));
  for (const s of streams) s.getTracks().forEach((t) => t.stop());
  if (ctx) await ctx.close();
  ctx = null; streams = []; taps = [];
  window.api.recStopped();
}

window.api.onRec((cmd) => (cmd === "start" ? start() : stop()).catch((e) => window.api.recError(String(e && e.message || e))));
