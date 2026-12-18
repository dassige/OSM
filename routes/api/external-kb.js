// routes/api/external-kb.js
// External Knowledge Base assistant — admin/superadmin chat that forwards questions
// to a configured webhook (see services/external-kb-service.js). Read-only: nothing
// is stored in OpReady, so there is no event-log entry; usage is logged via Winston.
const express = require("express");
const router = express.Router();

const externalKb = require("../../services/external-kb-service");
const logger = require("../../services/logger");
const { hasRole } = require("../../middleware/auth");
const { externalKbLimiter } = require("../../middleware/rate-limiter");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/external-kb/status — whether the assistant is available, and its display name
router.get("/status", hasRole("admin"), (req, res) => {
  try {
    res.json(externalKb.getStatus());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/external-kb/chat — { question, conversationId } → { answer, sources, conversationId }
router.post("/chat", hasRole("admin"), externalKbLimiter, async (req, res) => {
  const caller = req.apiKeyUser || req.session?.user || {};
  const callerKey = req.apiKeyUser ? `key${caller.id}` : `user${caller.id}`;
  const started = Date.now();
  try {
    const { maxQuestionChars } = externalKb.getStatus();
    const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
    const conversationId = req.body?.conversationId;

    if (!question) return res.status(400).json({ error: "Please enter a question." });
    if (question.length > maxQuestionChars)
      return res.status(400).json({ error: `Questions are limited to ${maxQuestionChars} characters.` });
    if (typeof conversationId !== "string" || !UUID_RE.test(conversationId))
      return res.status(400).json({ error: "conversationId must be a UUID." });

    const reason = externalKb.unavailableReason();
    if (reason) return res.status(503).json({ error: reason });

    // The session key is built server-side so a caller can only continue their own conversations.
    const { answer, sources } = await externalKb.ask(question, `opready:${callerKey}:${conversationId}`);

    logger.info("[External KB] Question answered", {
      caller: callerKey, questionLength: question.length, answerLength: answer.length, ms: Date.now() - started,
    });
    res.json({ answer, sources, conversationId });
  } catch (e) {
    const status = e instanceof externalKb.ExternalKbError ? e.status : 500;
    logger.warn("[External KB] Question failed", { caller: callerKey, status, error: e.message, ms: Date.now() - started });
    res.status(status).json({ error: e.message });
  }
});

module.exports = router;
