// The summary runs with the client's own AI key and model: Claude, Gemini or OpenAI. No Hookly key is involved.
const { parseSummary } = require("./prompt");

async function post(url, headers, body) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${r.status}: ${j?.error?.message || JSON.stringify(j).slice(0, 200)}`);
  return j;
}

const PROVIDERS = {
  anthropic: {
    label: "Claude (Anthropic)",
    async complete({ key, model }, system, user) {
      const j = await post("https://api.anthropic.com/v1/messages", { "x-api-key": key, "anthropic-version": "2023-06-01" }, {
        model, max_tokens: 4000,
        // the system text repeats across calls (same instructions / same archive): cached
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: user }],
      });
      return (j.content || []).map((c) => c.text || "").join("");
    },
    async models(key) {
      const r = await fetch("https://api.anthropic.com/v1/models?limit=100", { headers: { "x-api-key": key, "anthropic-version": "2023-06-01" } });
      if (!r.ok) throw new Error("המפתח לא עבד (" + r.status + ")");
      return ((await r.json()).data || []).map((m) => m.id);
    },
    prefer: [/sonnet/, /opus/, /haiku/],
  },
  gemini: {
    label: "Gemini (Google)",
    async complete({ key, model }, system, user, json) {
      const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { "x-goog-api-key": key }, {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        ...(json ? { generationConfig: { responseMimeType: "application/json" } } : {}),
      });
      return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
    },
    async models(key) {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": key } });
      if (!r.ok) throw new Error("המפתח לא עבד (" + r.status + ")");
      return ((await r.json()).models || []).filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
        .map((m) => m.name.replace(/^models\//, "")).filter((n) => /^gemini/.test(n));
    },
    prefer: [/pro/, /flash(?!-lite)/],
  },
  openai: {
    label: "OpenAI",
    async complete({ key, model }, system, user, json) {
      const j = await post("https://api.openai.com/v1/chat/completions", { authorization: "Bearer " + key }, {
        model, ...(json ? { response_format: { type: "json_object" } } : {}),
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
      });
      return j.choices?.[0]?.message?.content || "";
    },
    async models(key) {
      const r = await fetch("https://api.openai.com/v1/models", { headers: { authorization: "Bearer " + key } });
      if (!r.ok) throw new Error("המפתח לא עבד (" + r.status + ")");
      return ((await r.json()).data || []).map((m) => m.id).filter((id) => /^(gpt|o\d)/.test(id) && !/(audio|realtime|transcribe|tts|image|search)/.test(id));
    },
    prefer: [/^gpt-\d+(\.\d+)?$/, /^gpt/],
  },
};

// Newest-looking model that matches the provider's preference, so a fresh install needs no model knowledge.
function pickModel(provider, ids) {
  const sorted = [...ids].sort().reverse();
  for (const re of PROVIDERS[provider].prefer) { const m = sorted.find((id) => re.test(id)); if (m) return m; }
  return sorted[0] || "";
}

async function complete(ai, system, user, json = false) {
  const p = PROVIDERS[ai.provider];
  if (!p) throw new Error("לא נבחר ספק AI");
  if (!ai.key || !ai.model) throw new Error("חסרים מפתח או מודל");
  return p.complete(ai, system, user, json);
}

async function summarize(ai, instructions, transcript) {
  const s = parseSummary(await complete(ai, instructions, "התמלול:\n" + transcript, true));
  if (!s) throw new Error("המודל לא החזיר סיכום תקין");
  return s;
}

module.exports = { PROVIDERS, pickModel, summarize, complete };
