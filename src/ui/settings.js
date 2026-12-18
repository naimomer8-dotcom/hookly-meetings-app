const $ = (id) => document.getElementById(id);
const say = (id, text, ok) => { const e = $(id); e.textContent = text; e.className = "st " + (ok === true ? "ok" : ok === false ? "bad" : ""); };
let cfg;

function fillModels(list, pick) {
  $("model").innerHTML = "";
  for (const m of list) { const o = document.createElement("option"); o.value = o.textContent = m; $("model").appendChild(o); }
  if (pick) $("model").value = pick;
}

async function refreshModel() {
  const s = await window.api.modelStatus();
  if (!s.whisper) say("mdSt", "מנוע התמלול (whisper) לא נמצא. " + (window.api.platform === "darwin" ? "במק: brew install whisper-cpp" : "התקן מחדש את האפליקציה."), false);
  else if (s.downloading) say("mdSt", "מוריד את מודל העברית...");
  else if (!s.model) { say("mdSt", "חסר מודל העברית. בלי זה אין תמלול.", false); $("mdDl").hidden = false; }
  else { say("mdSt", "מוכן ✓", true); $("mdDl").hidden = true; $("mdProg").hidden = true; }
}

(async () => {
  cfg = await window.api.get();
  for (const k of ["provider", "aiKey", "tgToken", "hooklyKey", "me", "mailUser", "mailPass", "mailTo", "driveDir"]) $(k).value = cfg[k] || "";
  $("auto").checked = !!cfg.auto; $("fileTranscript").checked = !!cfg.fileTranscript; $("keepAudio").checked = !!cfg.keepAudio;
  $("folder").textContent = cfg.folder;
  fillModels(cfg.model ? [cfg.model] : [], cfg.model);
  if (cfg.tgChat) say("tgSt", `מחובר ל-@${cfg.tgBot}, שולח ל${cfg.tgChat.name || "צ׳אט"} ✓`, true);
  if (cfg.hooklyName) say("hkSt", `מחובר כ${cfg.hooklyName} ✓`, true);
  refreshModel();
})();

$("provider").onchange = () => { fillModels([]); say("aiSt", "לחץ על 'בדוק מפתח' כדי לטעון מודלים"); };
$("loadModels").onclick = async () => {
  say("aiSt", "בודק...");
  const r = await window.api.models($("provider").value, $("aiKey").value.trim());
  if (r.error) return say("aiSt", r.error, false);
  fillModels(r.models, r.pick); say("aiSt", `המפתח תקין ✓ (${r.models.length} מודלים)`, true);
};
$("pair").onclick = async () => {
  say("tgSt", "מחפש את ההודעה שלך לבוט...");
  const r = await window.api.pair($("tgToken").value.trim());
  if (r.error) return say("tgSt", r.error, false);
  if (!r.chat) return say("tgSt", `הבוט @${r.bot} תקין. עכשיו שלח לו הודעה בטלגרם ולחץ שוב "חבר".`, false);
  cfg.tgChat = r.chat; cfg.tgBot = r.bot;
  say("tgSt", `מחובר ל-@${r.bot}, שולח ל${r.chat.name || "צ׳אט"} ✓`, true);
};
$("tgTest").onclick = async () => {
  if (!cfg.tgChat) return say("tgSt", "קודם לחץ חבר", false);
  const r = await window.api.testTelegram($("tgToken").value.trim(), cfg.tgChat.id);
  say("tgSt", r.error || "נשלחה הודעת בדיקה ✓", !r.error);
};
$("hooklyCheck").onclick = async () => {
  const r = await window.api.checkHookly($("hooklyKey").value.trim());
  if (r.error) return say("hkSt", r.error, false);
  cfg.hooklyName = r.name; say("hkSt", `מחובר כ${r.name} ✓`, true);
};
const mailFields = () => ({ mailUser: $("mailUser").value.trim(), mailPass: $("mailPass").value.replace(/\s+/g, ""), mailTo: $("mailTo").value.trim() });
$("mailTest").onclick = async () => {
  say("mailSt", "שולח...");
  const r = await window.api.testMail(mailFields());
  say("mailSt", r.error ? "לא נשלח: " + r.error : "נשלח ✓ תבדוק את תיבת הדואר", !r.error);
};
$("pickDrive").onclick = async () => { const d = await window.api.pickFolder(); if (d) $("driveDir").value = d; };
$("clearDrive").onclick = () => { $("driveDir").value = ""; };
$("openFolder").onclick = () => window.api.openFolder();
$("mdDl").onclick = () => { $("mdDl").hidden = true; $("mdProg").hidden = false; window.api.downloadModel().then(refreshModel); refreshModel(); };
window.api.onModelProgress((p) => { $("mdProg").hidden = false; $("mdProg").value = p; say("mdSt", `מוריד את מודל העברית... ${p}%`); if (p >= 100) setTimeout(refreshModel, 500); });

$("save").onclick = async () => {
  Object.assign(cfg, { provider: $("provider").value, aiKey: $("aiKey").value.trim(), model: $("model").value, tgToken: $("tgToken").value.trim(),
    hooklyKey: $("hooklyKey").value.trim(), ...mailFields(), driveDir: $("driveDir").value, fileTranscript: $("fileTranscript").checked, auto: $("auto").checked, keepAudio: $("keepAudio").checked, me: $("me").value.trim() || "אני" });
  const r = await window.api.save(cfg);
  say("saveSt", r.missing.length ? "נשמר. חסר עדיין: " + r.missing.join(", ") : "נשמר ✓ הכל מוכן", !r.missing.length);
};
