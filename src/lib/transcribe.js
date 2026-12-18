// Local transcription with whisper.cpp and the ivrit-ai Hebrew model. Nothing leaves the computer here.
const { execFile } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const NOISE = new Set(["תודה רבה", "תודה", "תודה רבה.", "תודה.", "כתוביות", "תרגום", "...", "שלום", "ביי"]);

function run(bin, args) {
  return new Promise((res, rej) => execFile(bin, args, { maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (e, out, err) =>
    e ? rej(new Error("whisper: " + String(err || e.message).slice(-300))) : res(out)));
}

// whisper.cpp -oj output → [[from_s, to_s, text]], without the hallucinations whisper makes on silence.
function cleanSegments(json) {
  const segs = []; let last = null, rep = 0;
  for (const s of json.transcription || []) {
    const t = String(s.text || "").trim();
    if (!t || NOISE.has(t) || /^[\p{P}\p{S}\s]+$/u.test(t)) continue;
    rep = t === last ? rep + 1 : 0; last = t;
    if (rep >= 2) continue;
    segs.push([s.offsets.from / 1000, s.offsets.to / 1000, t]);
  }
  return segs;
}

async function transcribe({ bin, model, wav, lang = "he" }) {
  const out = wav.replace(/\.wav$/, "");
  const threads = String(Math.max(2, Math.min(8, os.cpus().length - 1)));
  await run(bin, ["-m", model, "-l", lang, "-f", wav, "-oj", "-of", out, "-t", threads, "-np"]);
  const raw = fs.readFileSync(out + ".json", "utf8");
  return cleanSegments(JSON.parse(raw));
}

// Bigram similarity, enough to spot the mic picking up the speakers.
function similar(a, b) {
  const grams = (s) => { const g = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); g.set(k, (g.get(k) || 0) + 1); } return g; };
  const A = grams(a), B = grams(b); let hit = 0, n = 0;
  for (const [k, v] of A) { hit += Math.min(v, B.get(k) || 0); n += v; }
  for (const v of B.values()) n += v;
  return n ? (2 * hit) / n : 0;
}

// The other side comes from the computer's sound, the owner from the mic. Without headphones the mic also
// hears the other side: drop mic lines that repeat what the speakers just said.
function merge(sysSegs, micSegs, me = "אני", them = "משתתפים") {
  const out = sysSegs.map(([a, b, t]) => [a, b, them, t]);
  for (const [a, b, t] of micSegs) {
    const echo = sysSegs.some(([sa, , st]) => Math.abs(sa - a) < 4 && similar(st, t) > 0.6);
    if (!echo) out.push([a, b, me, t]);
  }
  out.sort((x, y) => x[0] - y[0]);
  return out.map(([a, b, w, t]) => [Math.round(a * 10) / 10, Math.round(b * 10) / 10, w, t]);
}

module.exports = { transcribe, cleanSegments, merge, similar };
