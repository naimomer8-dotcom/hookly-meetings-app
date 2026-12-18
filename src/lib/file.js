// Filing a finished summary: by email (the client's own mailbox, SMTP with an app password)
// and/or as a file in a folder (e.g. a Google Drive for desktop folder, which syncs it to Drive).
const fs = require("fs");
const path = require("path");
const nodemailer = require("nodemailer");
const telegram = require("./telegram");

const safeName = (s) => String(s || "סיכום פגישה").replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);

function emailHtml(s, meta) {
  return `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6">${telegram.format(s, meta).replace(/\n/g, "<br>")}</div>`;
}

async function email(cfg, s, meta, transcriptPath) {
  const t = nodemailer.createTransport({ host: cfg.mailHost || "smtp.gmail.com", port: 465, secure: true, auth: { user: cfg.mailUser, pass: cfg.mailPass } });
  await t.sendMail({
    from: cfg.mailUser, to: cfg.mailTo || cfg.mailUser,
    subject: "סיכום פגישה: " + (s.title || meta.when), html: emailHtml(s, meta),
    attachments: cfg.fileTranscript && transcriptPath && fs.existsSync(transcriptPath) ? [{ filename: "תמליל.txt", path: transcriptPath }] : [],
  });
}

function copyTo(dest, dir, s, meta, withTranscript) {
  fs.mkdirSync(dest, { recursive: true });
  const base = `${String(meta.date || "").slice(0, 10)} ${safeName(s.title)}`.trim();
  fs.copyFileSync(path.join(dir, "summary.md"), path.join(dest, base + ".md"));
  if (withTranscript && fs.existsSync(path.join(dir, "transcript.txt"))) fs.copyFileSync(path.join(dir, "transcript.txt"), path.join(dest, base + " - תמליל.txt"));
  return base;
}

module.exports = { email, copyTo, emailHtml, safeName };
