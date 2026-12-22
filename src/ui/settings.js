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
  if (!s.whisper) say("mdSt", "מנוע התמלול (whisper) לא נמצא. " + "התקן מחדש את האפליקציה.", false);
  else if (s.downloading) say("mdSt", "מוריד את מודל העברית...");
  else if (!s.model) { say("mdSt", "חסר מודל העברית. בלי זה אין תמלול.", false); $("mdDl").hidden = false; }
  else { say("mdSt", "מוכן ✓", true); $("mdDl").hidden = true; $("mdProg").hidden = true; }
}

(async () => {
  cfg = await window.api.get();
  for (const k of ["provider", "aiKey", "tgToken", "me", "mailUser", "mailPass", "mailTo", "driveDir"]) $(k).value = cfg[k] || "";
  $("auto").checked = !!cfg.auto; $("fileTranscript").checked = !!cfg.fileTranscript; $("keepAudio").checked = !!cfg.keepAudio;
  $("folder").textContent = cfg.folder;
  fillModels(cfg.model ? [cfg.model] : [], cfg.model);
  if (cfg.tgChat) say("tgSt", `מחובר ל-@${cfg.tgBot}, שולח ל${cfg.tgChat.name || "צ׳אט"} ✓`, true);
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
if (window.api.platform === "darwin") $("macPerm").hidden = false;
$("permCheck").onclick = async () => {
  if (!(await window.api.macMic())) { window.api.macPrivacy("mic"); return say("permSt", "חסרה הרשאת מיקרופון. הדלק את Hookly Meetings ברשימה שנפתחה ובדוק שוב.", false); }
  let ok = false;
  try {
    const d = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    ok = d.getAudioTracks().some((t) => t.readyState === "live");
    d.getTracks().forEach((t) => t.stop());
  } catch {}
  if (ok) return say("permSt", "מיקרופון וסאונד המחשב מאושרים ✓", true);
  window.api.macPrivacy("screen");
  say("permSt", "חסרה הרשאה לסאונד המחשב. הדלק את Hookly Meetings ברשימות שנפתחו (מסך וסאונד), ואז לחץ \"הפעל מחדש\" ובדוק שוב.", false);
};
$("macRestart").onclick = () => window.api.macRestart();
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
    ...mailFields(), driveDir: $("driveDir").value, fileTranscript: $("fileTranscript").checked, auto: $("auto").checked, keepAudio: $("keepAudio").checked, me: $("me").value.trim() || "אני" });
  const r = await window.api.save(cfg);
  say("saveSt", r.missing.length ? "נשמר. חסר עדיין: " + r.missing.join(", ") : "נשמר ✓ הכל מוכן", !r.missing.length);
};
