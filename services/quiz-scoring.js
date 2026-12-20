// services/quiz-scoring.js

/**
 * Scores a Score-based quiz submission. Quiz questions share the form question schema
 * by design, so this delegates to forms-service.js's calculateFormScore: choice
 * questions are scored the same way, and Paragraph questions with a reference answer
 * are graded by the AI provider chosen in System Tools → AI (when one is active).
 *
 * @param {Array} questions
 * @param {object} submittedData - question id → answer (array for checkboxes)
 * @param {boolean} [skipAi=false] - score choice questions only
 * @returns {Promise<{ achieved, maximum, feedback, aiProvider }>} `feedback` holds the
 *   AI result per Paragraph question; `aiProvider` is null when no AI grading ran.
 */
async function calculateQuizScore(questions, submittedData, skipAi = false) {
  // Lazy require: forms-service loads the DB barrel, which itself loads this module.
  const { calculateFormScore } = require("./forms-service");
  const { achieved, maximum, feedback, aiProvider } =
    await calculateFormScore(questions || [], submittedData || {}, skipAi);
  // Without AI the form scorer marks Paragraph answers "Manual review required" —
  // quizzes have no manual review, so keep feedback only when AI actually graded.
  return { achieved, maximum, feedback: aiProvider ? feedback : {}, aiProvider: aiProvider || null };
}

// Timed games are always played against the clock — even solo or as one team on
// one device, there is no untimed/self-paced mode for this type. Each question is
// worth a fixed maximum; a correct answer earns a fraction of it based on how
// quickly it was given (answering instantly earns the full amount, answering right
// at the deadline earns half — the classic Kahoot-style decay), a wrong answer or a
// timeout earns nothing. `submittedData[q.id]` is `{ answer, timeTakenMs }`.
const TIMED_MAX_POINTS_PER_QUESTION = 1000;

function calculateTimedQuizScore(questions, submittedData) {
  let achieved = 0;
  let maximum = 0;

  for (const q of questions || []) {
    maximum += TIMED_MAX_POINTS_PER_QUESTION;

    const entry = submittedData[q.id];
    if (!entry || entry.answer === undefined || entry.answer === null) continue;
    if (entry.answer !== q.correctAnswer) continue;

    const limitMs = (parseFloat(q.timeLimitSeconds) || 20) * 1000;
    const takenMs = Math.max(0, Math.min(parseFloat(entry.timeTakenMs) || 0, limitMs));
    const fraction = 1 - (takenMs / limitMs) * 0.5;
    achieved += Math.round(TIMED_MAX_POINTS_PER_QUESTION * fraction);
  }

  return { achieved, maximum };
}

// Scores a single live-hosted question — used by the host-driven Timed play
// route, which records one answer at a time as questions are revealed,
// instead of the whole-quiz submission calculateTimedQuizScore expects.
// Reuses the same decay formula by scoring a one-question "quiz".
function scoreTimedAnswer(question, answer, timeTakenMs) {
  const { achieved } = calculateTimedQuizScore([question], { [question.id]: { answer, timeTakenMs } });
  return { isCorrect: achieved > 0, points: achieved };
}

module.exports = { calculateQuizScore, calculateTimedQuizScore, scoreTimedAnswer, TIMED_MAX_POINTS_PER_QUESTION };
