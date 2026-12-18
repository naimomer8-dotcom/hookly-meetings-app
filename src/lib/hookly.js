// The one thin line to Hookly: summary instructions, a "joined a meeting" ping, and the finished summary.
// The audio and the transcript never go there.
const BASE = process.env.HOOKLY_URL || "https://os.hookly.co.il";

async function req(key, method, op, body) {
  const r = await fetch(BASE + "/api/meetings/tenant" + (op ? "?op=" + op : ""), {
    method, headers: { "x-tenant-key": key, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Hookly " + r.status);
  return j;
}

module.exports = {
  check: (key) => req(key, "GET"),
  start: (key, b) => req(key, "POST", "start", b),
  done: (key, b) => req(key, "POST", "done", b),
};
