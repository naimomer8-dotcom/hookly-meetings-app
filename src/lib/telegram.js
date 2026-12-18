// The summary goes to the client's own Telegram bot, never through Hookly.
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function call(token, method, body) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error("טלגרם: " + (j.description || r.status));
  return j.result;
}

// Pairing: the client sends any message to their bot, and the newest chat that wrote to it becomes the target.
async function findChat(token) {
  const me = await call(token, "getMe");
  const ups = await call(token, "getUpdates", { timeout: 0, allowed_updates: ["message"] });
  const msg = [...ups].reverse().find((u) => u.message?.chat)?.message;
  return { bot: me.username, chat: msg ? { id: msg.chat.id, name: msg.chat.first_name || msg.chat.title || "" } : null };
}

function format(s, meta = {}) {
  const list = (title, arr) => (arr && arr.length ? `\n\n<b>${title}</b>\n` + arr.map((x) => "• " + esc(x)).join("\n") : "");
  const tasks = (s.tasks || []).map((t) => `☐ ${esc(t.what)}${t.who ? ` (${esc(t.who)})` : ""}${t.when ? ` · ${esc(t.when)}` : ""}`);
  const head = `📝 <b>${esc(s.title || "סיכום פגישה")}</b>` + (meta.when ? `\n<i>${esc(meta.when)}${meta.minutes ? ` · ${meta.minutes} דק׳` : ""}</i>` : "");
  return head + (s.summary ? `\n\n${esc(s.summary)}` : "") + list("נקודות", s.points) + list("החלטות", s.decisions)
    + (tasks.length ? `\n\n<b>משימות</b>\n${tasks.join("\n")}` : "") + list("הזדמנויות", s.opportunities)
    + (s.followup ? `\n\n<b>הודעת המשך מוכנה</b>\n<code>${esc(s.followup)}</code>` : "");
}

// Telegram caps a message at 4096 characters: split on line breaks.
function chunks(text, max = 4000) {
  const out = []; let cur = "";
  for (const line of text.split("\n")) {
    if ((cur + "\n" + line).length > max && cur) { out.push(cur); cur = line; } else cur = cur ? cur + "\n" + line : line;
  }
  if (cur) out.push(cur.slice(0, 4096));
  return out;
}

async function send(token, chatId, text) {
  for (const c of chunks(text)) await call(token, "sendMessage", { chat_id: chatId, text: c, parse_mode: "HTML", disable_web_page_preview: true });
}

module.exports = { call, findChat, format, chunks, send, esc };
