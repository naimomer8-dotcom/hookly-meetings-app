const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  platform: process.platform,
  // settings window
  get: () => ipcRenderer.invoke("cfg:get"),
  save: (c) => ipcRenderer.invoke("cfg:save", c),
  models: (provider, key) => ipcRenderer.invoke("ai:models", provider, key),
  pair: (token) => ipcRenderer.invoke("tg:pair", token),
  testTelegram: (token, chat) => ipcRenderer.invoke("tg:test", token, chat),
  checkHookly: (key) => ipcRenderer.invoke("hookly:check", key),
  modelStatus: () => ipcRenderer.invoke("model:status"),
  downloadModel: () => ipcRenderer.invoke("model:download"),
  onModelProgress: (fn) => ipcRenderer.on("model:progress", (_e, p) => fn(p)),
  openFolder: () => ipcRenderer.invoke("folder:open"),
  pickFolder: () => ipcRenderer.invoke("folder:pick"),
  testMail: (c) => ipcRenderer.invoke("mail:test", c),
  // hidden recorder window
  onRec: (fn) => ipcRenderer.on("rec:cmd", (_e, cmd) => fn(cmd)),
  chunk: (track, buf) => ipcRenderer.send("rec:chunk", track, buf),
  recStarted: (info) => ipcRenderer.send("rec:started", info),
  recStopped: () => ipcRenderer.send("rec:stopped"),
  recError: (msg) => ipcRenderer.send("rec:error", msg),
});
