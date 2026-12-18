// services/external-kb-service.js
// External Knowledge Base — forwards an admin's question to a configured webhook
// (for example a RAG workflow in n8n, or any HTTP service) and returns its answer.
//
// Webhook contract (see README → "External Knowledge Base"):
//   POST <EXT_KB_WEBHOOK_URL>   JSON { question, session_id }
//   200 → JSON { answer: "<markdown text>", sources?: [{ title, url? }] }
//         (`output` or `text` are accepted in place of `answer`)
//   non-2xx → optional JSON { error: "<message>" }
const axios = require("axios");
const config = require("../config");

const MAX_ANSWER_CHARS = 20000;
const MAX_SOURCES = 20;

class ExternalKbError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

function settings() {
  return config.externalKb || {};
}

/** Why the assistant is unavailable, or null when it can be used. */
function unavailableReason() {
  const kb = settings();
  if (config.appMode === "demo") return "The knowledge base assistant is disabled in demo mode.";
  if (!kb.enabled) return "The knowledge base assistant is not enabled on this server.";
  if (!kb.webhookUrl || !kb.apiKey) return "The knowledge base assistant is not fully configured on this server.";
  return null;
}

function getStatus() {
  const kb = settings();
  return {
    enabled: unavailableReason() === null,
    name: kb.name || "Knowledge Base Assistant",
    maxQuestionChars: kb.maxQuestionChars || 2000,
  };
}

function cleanSources(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_SOURCES).map((s) => {
    const title = String((s && (s.title || s.name || s.file)) || (typeof s === "string" ? s : "")).slice(0, 300);
    const url = s && typeof s.url === "string" && /^https?:\/\//i.test(s.url) ? s.url.slice(0, 2000) : null;
    return url ? { title: title || url, url } : { title };
  }).filter((s) => s.title);
}

function upstreamMessage(data) {
  const msg = data && typeof data === "object" && typeof data.error === "string" ? data.error : "";
  return msg.slice(0, 300);
}

/**
 * Ask the external knowledge base a question.
 * @param {string} question  trimmed, already length-validated question
 * @param {string} sessionId conversation key passed to the webhook as session_id
 * @returns {Promise<{answer: string, sources: Array}>}
 */
async function ask(question, sessionId) {
  const reason = unavailableReason();
  if (reason) throw new ExternalKbError(reason, 503);

  const kb = settings();
  const headers = { "Content-Type": "application/json", [kb.authHeader || "X-API-Key"]: kb.apiKey };
  if (kb.cfAccessClientId && kb.cfAccessClientSecret) {
    headers["CF-Access-Client-Id"] = kb.cfAccessClientId;
    headers["CF-Access-Client-Secret"] = kb.cfAccessClientSecret;
  }

  let response;
  try {
    response = await axios.post(kb.webhookUrl, { question, session_id: sessionId }, {
      headers,
      timeout: kb.timeoutMs || 90000,
      maxRedirects: 0,              // an access-proxy login redirect must surface as an auth failure
      maxContentLength: 1024 * 1024,
      validateStatus: () => true,
    });
  } catch (e) {
    if (e.code === "ECONNABORTED" || e.code === "ETIMEDOUT")
      throw new ExternalKbError("The knowledge base took too long to answer. Please try again.", 504);
    throw new ExternalKbError("The knowledge base could not be reached.", 502);
  }

  const { status, data } = response;
  if (status >= 300 && status < 400 || status === 401 || status === 403)
    throw new ExternalKbError("The knowledge base rejected this server's credentials.", 502);
  if (status === 429)
    throw new ExternalKbError("The knowledge base is busy. Please wait a moment and try again.", 503);
  if (status < 200 || status >= 300)
    throw new ExternalKbError(upstreamMessage(data) || `The knowledge base returned an error (HTTP ${status}).`, 502);

  const answer = data && typeof data === "object" ? (data.answer ?? data.output ?? data.text) : null;
  if (typeof answer !== "string" || !answer.trim())
    throw new ExternalKbError("The knowledge base returned an unexpected response.", 502);

  return {
    answer: answer.replace(/<think>[\s\S]*?<\/think>/gi, "").trim().slice(0, MAX_ANSWER_CHARS),
    sources: cleanSources(data.sources),
  };
}

module.exports = { ask, getStatus, unavailableReason, ExternalKbError };
