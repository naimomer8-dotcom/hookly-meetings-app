// Settings live on this computer only. Keys and tokens are encrypted with the OS keychain (safeStorage).
const fs = require("fs");
const path = require("path");
const { app, safeStorage } = require("electron");

const SECRET = ["aiKey", "tgToken", "mailPass"];
const DEFAULTS = { provider: "anthropic", aiKey: "", model: "", tgToken: "", tgChat: null, tgBot: "",
  auto: true, keepAudio: false, me: "אני", folder: "",
  mailUser: "", mailPass: "", mailTo: "", mailHost: "", driveDir: "", fileTranscript: false };

const file = () => path.join(app.getPath("userData"), "config.json");

function load() {
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(file(), "utf8")); } catch {}
  const c = { ...DEFAULTS, ...raw };
  delete c.hooklyKey; delete c.hooklyName;  // left over from versions before 0.3.0, gone on the next save
  for (const k of SECRET) if (raw[k] && safeStorage.isEncryptionAvailable()) {
    try { c[k] = safeStorage.decryptString(Buffer.from(raw[k], "base64")); } catch { c[k] = ""; }
  }
  if (!c.folder) c.folder = path.join(app.getPath("documents"), "Hookly Meetings");
  return c;
}

function save(c) {
  const out = { ...c };
  for (const k of SECRET) if (out[k] && safeStorage.isEncryptionAvailable()) out[k] = safeStorage.encryptString(out[k]).toString("base64");
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(out, null, 2));
}

module.exports = { load, save, DEFAULTS };
