// Finds whisper.cpp and downloads the Hebrew model (ivrit-ai, ~1.6 GB) once, on first run.
const fs = require("fs");
const path = require("path");
const { app } = require("electron");

const MODEL_URL = "https://huggingface.co/ivrit-ai/whisper-large-v3-turbo-ggml/resolve/main/ggml-model.bin";

function whisperBin() {
  const exe = process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli";
  const tries = [
    path.join(process.resourcesPath || "", "vendor", "whisper", exe),
    path.join(__dirname, "..", "..", "vendor", "whisper", exe),
    "/opt/homebrew/bin/whisper-cli", "/usr/local/bin/whisper-cli",
  ];
  return tries.find((p) => p && fs.existsSync(p)) || null;
}

const modelPath = () => path.join(app.getPath("userData"), "models", "ggml-ivrit-turbo.bin");
const modelReady = () => fs.existsSync(modelPath());

async function downloadModel(onProgress) {
  const dest = modelPath(), part = dest + ".part";
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const r = await fetch(MODEL_URL);
  if (!r.ok || !r.body) throw new Error("הורדת המודל נכשלה (" + r.status + ")");
  const total = Number(r.headers.get("content-length")) || 0;
  const out = fs.createWriteStream(part);
  let got = 0, lastPct = -1;
  for await (const chunk of r.body) {
    if (!out.write(chunk)) await new Promise((res) => out.once("drain", res));
    got += chunk.length;
    const pct = total ? Math.floor((got / total) * 100) : 0;
    if (pct !== lastPct) { lastPct = pct; onProgress?.(pct); }
  }
  await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
  if (total && fs.statSync(part).size !== total) throw new Error("ההורדה נקטעה, נסה שוב");
  fs.renameSync(part, dest);
}

module.exports = { whisperBin, modelPath, modelReady, downloadModel };
