// Reading the local meetings folder for the dashboard window.
const fs = require("fs");
const path = require("path");

const read = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };

function list(root) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).sort().reverse().map((id) => {
    const dir = path.join(root, id);
    const meta = read(path.join(dir, "meta.json"));
    if (!meta || meta.status === "skipped") return null;
    const s = read(path.join(dir, "summary.json"));
    return { id, status: meta.status, app: meta.app, started_at: meta.started_at, minutes: Math.round((meta.duration_s || 0) / 60),
      title: s?.title || meta.title || meta.topic || null, summary: s?.summary || null, error: meta.error || null,
      open: (s?.tasks || []).length };
  }).filter(Boolean);
}

// The folder name comes from the window: never let it point outside the root.
function get(root, id) {
  const dir = path.join(root, path.basename(String(id)));
  const meta = read(path.join(dir, "meta.json"));
  if (!meta) return null;
  const t = path.join(dir, "transcript.txt");
  return { id: path.basename(dir), dir, meta, summary: read(path.join(dir, "summary.json")), transcript: fs.existsSync(t) ? fs.readFileSync(t, "utf8") : "" };
}

module.exports = { list, get };
