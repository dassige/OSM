// calculateQuizScore delegates to the form scorer, which grades Paragraph answers with
// the active AI provider — mock both so no DB or network is touched.
jest.mock('../services/db', () => ({}));
jest.mock('../services/ai-settings', () => ({
    getActiveAiConfig: jest.fn().mockResolvedValue({ enabled: false, provider: 'none' }),
}));
jest.mock('../services/ai-service', () => ({ evaluateTextAnswer: jest.fn() }));

const { calculateQuizScore, calculateTimedQuizScore, scoreTimedAnswer } = require('../services/quiz-scoring');

describe('calculateTimedQuizScore', () => {
    const questions = [
        { id: 'q1', type: 'radio', correctAnswer: 'A', timeLimitSeconds: 20 },
        { id: 'q2', type: 'radio', correctAnswer: 'B', timeLimitSeconds: 10 },
    ];

    it('awards full points for an instant correct answer', () => {
        const { achieved, maximum } = calculateTimedQuizScore(
            [questions[0]],
            { q1: { answer: 'A', timeTakenMs: 0 } },
        );
        expect(achieved).toBe(1000);
        expect(maximum).toBe(1000);
    });

    it('awards half points for a correct answer right at the deadline', () => {
        const { achieved } = calculateTimedQuizScore(
            [questions[0]],
            { q1: { answer: 'A', timeTakenMs: 20000 } },
        );
        expect(achieved).toBe(500);
    });

    it('awards a fraction between half and full for a mid-time correct answer', () => {
        const { achieved } = calculateTimedQuizScore(
            [questions[0]],
            { q1: { answer: 'A', timeTakenMs: 10000 } },
        );
        // 1000 * (1 - (10000/20000)*0.5) = 1000 * 0.75 = 750
        expect(achieved).toBe(750);
    });

    it('awards zero for a wrong answer regardless of speed', () => {
        const { achieved } = calculateTimedQuizScore(
            [questions[0]],
            { q1: { answer: 'B', timeTakenMs: 0 } },
        );
        expect(achieved).toBe(0);
    });

    it('awards zero for a timeout (no answer submitted)', () => {
        const { achieved } = calculateTimedQuizScore(
            [questions[0]],
            { q1: { answer: null, timeTakenMs: 20000 } },
        );
        expect(achieved).toBe(0);
    });

    it('clamps an over-the-limit reported time to the deadline (never goes negative)', () => {
        const { achieved } = calculateTimedQuizScore(
            [questions[0]],
            { q1: { answer: 'A', timeTakenMs: 999999 } },
        );
        expect(achieved).toBe(500);
    });

    it('sums scores across multiple questions using each question own time limit', () => {
        const { achieved, maximum } = calculateTimedQuizScore(questions, {
            q1: { answer: 'A', timeTakenMs: 0 },      // 1000
            q2: { answer: 'B', timeTakenMs: 10000 },  // exactly at 10s limit -> 500
        });
        expect(achieved).toBe(1500);
        expect(maximum).toBe(2000);
    });

    it('returns zero achieved and correct maximum when nothing is answered', () => {
        const { achieved, maximum } = calculateTimedQuizScore(questions, {});
        expect(achieved).toBe(0);
        expect(maximum).toBe(2000);
    });
});

describe('scoreTimedAnswer (single live-hosted question, Phase 4)', () => {
    const question = { id: 'q1', correctAnswer: 'A', timeLimitSeconds: 20 };

    it('scores a correct answer using the same decay formula', () => {
        expect(scoreTimedAnswer(question, 'A', 10000)).toEqual({ isCorrect: true, points: 750 });
    });

    it('awards zero points for a wrong answer', () => {
        expect(scoreTimedAnswer(question, 'B', 0)).toEqual({ isCorrect: false, points: 0 });
    });

    it('awards zero points when no answer was given (timeout)', () => {
        expect(scoreTimedAnswer(question, null, 20000)).toEqual({ isCorrect: false, points: 0 });
    });
});

describe('calculateQuizScore (Score-based)', () => {
    const aiSettings = require('../services/ai-settings');
    const aiService = require('../services/ai-service');
    const paragraph = { id: 'q2', type: 'text_multi', description: 'Explain', correctAnswer: '- Stay 8 m away (2 pts)', points: 2 };

    beforeEach(() => {
        jest.clearAllMocks();
        aiSettings.getActiveAiConfig.mockResolvedValue({ enabled: false, provider: 'none' });
    });

    it('still scores a simple radio question correctly', async () => {
        const { achieved, maximum } = await calculateQuizScore(
            [{ id: 'q1', type: 'radio', correctAnswer: 'A', points: 5 }],
            { q1: 'A' },
        );
        expect(achieved).toBe(5);
        expect(maximum).toBe(5);
    });

    it('grades a Paragraph answer with the active AI provider', async () => {
        const active = { enabled: true, provider: 'jev', model: 'jev-latest' };
        aiSettings.getActiveAiConfig.mockResolvedValue(active);
        aiService.evaluateTextAnswer.mockResolvedValue({ result: { score: 1.5, justification: 'Closest match: "Mostly correct"', reviewSuggested: true } });

        const out = await calculateQuizScore(
            [{ id: 'q1', type: 'radio', correctAnswer: 'A', points: 1 }, paragraph],
            { q1: 'A', q2: 'Keep well back' },
        );

        expect(aiService.evaluateTextAnswer).toHaveBeenCalledWith('Explain', '- Stay 8 m away (2 pts)', 'Keep well back', 2, active);
        expect(out).toEqual({
            achieved: 2.5, maximum: 3, aiProvider: 'jev',
            feedback: { q2: { score: 1.5, reason: 'Closest match: "Mostly correct"', reviewSuggested: true } },
        });
    });

    it('awards nothing and keeps no feedback for Paragraph answers while AI is off', async () => {
        const out = await calculateQuizScore([paragraph], { q2: 'Keep well back' });

        expect(aiService.evaluateTextAnswer).not.toHaveBeenCalled();
        expect(out).toEqual({ achieved: 0, maximum: 2, feedback: {}, aiProvider: null });
    });

    it('skips AI when asked to', async () => {
        aiSettings.getActiveAiConfig.mockResolvedValue({ enabled: true, provider: 'jev' });

        const out = await calculateQuizScore([paragraph], { q2: 'x' }, true);

        expect(aiService.evaluateTextAnswer).not.toHaveBeenCalled();
        expect(out.aiProvider).toBeNull();
    });
});
