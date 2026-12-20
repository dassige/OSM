const express = require('express');
const router = express.Router();
const db = require('../../services/db');
const config = require('../../config');
const { hasRole } = require('../../middleware/auth');
const { validateQuizGame } = require('../../middleware/validation');
const logger = require('../../services/logger');
const { aiTestLimiter } = require('../../middleware/rate-limiter');
const aiSettings = require('../../services/ai-settings');
const { calculateQuizScore } = require('../../services/quiz-scoring');

router.get('/games', hasRole('admin'), async (req, res) => {
  try {
    res.json(await db.getQuizGames());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Scoring Simulator (Quiz Games → Test). Scores sample answers for an unsaved set of
// Score-based questions with the same logic as a real submission, including AI grading
// of Paragraph answers when an AI provider is active. Read-only: nothing is stored, so
// no event log entry. Must stay above GET /games/:id.
router.post('/games/test-score', hasRole('admin'), aiTestLimiter, async (req, res) => {
  try {
    const { questions, answers } = req.body || {};
    if (!Array.isArray(questions) || questions.length === 0 || questions.length > 200)
      return res.status(400).json({ error: 'questions must be an array of 1–200 questions.' });
    if (!answers || typeof answers !== 'object' || Array.isArray(answers))
      return res.status(400).json({ error: 'answers must be an object keyed by question id.' });

    const provider = await aiSettings.getActiveProviderId();
    const aiEnabled = provider !== aiSettings.NONE;
    const { achieved, maximum, feedback } = await calculateQuizScore(questions, answers, !aiEnabled);

    logger.info('[Quiz] Scoring simulation run', {
      questions: questions.length,
      aiEvaluated: Object.keys(feedback).length,
      provider: aiEnabled ? provider : null,
      user: (req.apiKeyUser || req.session?.user)?.name || 'Unknown',
    });
    res.json({ achieved, maximum, feedback, aiEnabled });
  } catch (e) {
    logger.error('[Quiz] Scoring simulation failed', { error: e.message });
    res.status(500).json({ error: e.message });
  }
});

router.get('/games/:id', hasRole('admin'), async (req, res) => {
  try {
    const game = await db.getQuizGameById(req.params.id);
    if (!game) return res.status(404).json({ error: 'Quiz game not found' });
    res.json(game);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/games', hasRole('admin'), validateQuizGame, async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
  try {
    const id = await db.createQuizGame(req.body);
    const actor = (req.apiKeyUser || req.session?.user)?.name || 'Unknown';
    await db.logEvent(actor, 'Quiz', 'Quiz Game Created', {
      gameId: id,
      gameName: req.body.name,
      gameType: req.body.game_type,
      questionCount: (req.body.questions || []).length,
    });
    logger.info('[Quiz] Game created', { gameId: id, name: req.body.name });
    res.json({ id });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.put('/games/:id', hasRole('admin'), validateQuizGame, async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
  try {
    await db.updateQuizGame(req.params.id, req.body);
    const actor = (req.apiKeyUser || req.session?.user)?.name || 'Unknown';
    await db.logEvent(actor, 'Quiz', 'Quiz Game Updated', {
      gameId: req.params.id,
      gameName: req.body.name,
      gameType: req.body.game_type,
      questionCount: (req.body.questions || []).length,
    });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.patch('/games/:id/toggle', hasRole('admin'), async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
  try {
    const game = await db.getQuizGameById(req.params.id);
    if (!game) return res.status(404).json({ error: 'Quiz game not found' });
    await db.updateQuizGame(req.params.id, { ...game, enabled: !game.enabled });
    const actor = (req.apiKeyUser || req.session?.user)?.name || 'Unknown';
    await db.logEvent(actor, 'Quiz', 'Quiz Game Toggled', {
      gameId: req.params.id,
      gameName: game.name,
      newState: !game.enabled ? 'enabled' : 'disabled',
    });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get('/games/:id/export', hasRole('admin'), async (req, res) => {
  try {
    const game = await db.getQuizGameById(req.params.id);
    if (!game) return res.status(404).json({ error: 'Quiz game not found' });
    const filename = `quiz_game_export_${game.id}_${game.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.json`;
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Type', 'application/json');
    res.send(JSON.stringify({
      name: game.name,
      description: game.description,
      game_type: game.game_type,
      questions: game.questions,
    }, null, 2));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.delete('/games/:id', hasRole('admin'), async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
  try {
    const game = await db.getQuizGameById(req.params.id);
    await db.deleteQuizGame(req.params.id);
    const actor = (req.apiKeyUser || req.session?.user)?.name || 'Unknown';
    await db.logEvent(actor, 'Quiz', 'Quiz Game Deleted', {
      gameId: req.params.id,
      gameName: game?.name,
    });
    res.json({ success: true });
  } catch (e) {
    logger.error('[Quiz] Delete game error', { error: e.message });
    res.status(500).json({ error: 'Could not delete quiz game.' });
  }
});

module.exports = router;
