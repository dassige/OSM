const request = require('supertest');
const { createTestApp } = require('./test-utils');

jest.mock('../config', () => ({
    appMode: 'production',
}));

jest.mock('../services/db', () => ({
    getQuizGames:      jest.fn(),
    getQuizGameById:    jest.fn(),
    createQuizGame:     jest.fn(),
    updateQuizGame:     jest.fn(),
    deleteQuizGame:     jest.fn(),
    logEvent:           jest.fn().mockResolvedValue(),
}));

// Bypass RBAC for functional testing (already proven in security.test.js)
jest.mock('../middleware/auth', () => ({
    hasRole: () => (req, res, next) => next(),
    ROLES: { guest: 0, simple: 1, admin: 2, superadmin: 3 }
}));

jest.mock('../middleware/rate-limiter', () => ({
    aiTestLimiter: (req, res, next) => next(),
}));
jest.mock('../services/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock('../services/ai-settings', () => ({ NONE: 'none', getActiveProviderId: jest.fn() }));
jest.mock('../services/quiz-scoring', () => ({ calculateQuizScore: jest.fn() }));

const db = require('../services/db');
const aiSettings = require('../services/ai-settings');
const { calculateQuizScore } = require('../services/quiz-scoring');
const quizRoutes = require('../routes/api/quiz');

const app = createTestApp({ path: '/api/quiz', router: quizRoutes });

describe('Quiz API Endpoints (Isolated)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    const sampleQuestion = {
        id: 'fld_1', type: 'radio', description: 'What is the correct BA cylinder check interval?',
        required: true, options: ['Daily', 'Weekly', 'Monthly', 'Annually'],
        correctAnswer: 'Daily', points: 1, timeLimitSeconds: 20,
    };

    describe('GET /api/quiz/games', () => {
        it('returns 200 and an array of games', async () => {
            const mockGames = [{ id: 1, name: 'Pump Ops', game_type: 'score', enabled: true, questions: [], questionCount: 0 }];
            db.getQuizGames.mockResolvedValue(mockGames);

            const response = await request(app).get('/api/quiz/games');

            expect(response.status).toBe(200);
            expect(response.body).toEqual(mockGames);
        });
    });

    describe('GET /api/quiz/games/:id', () => {
        it('returns the game when found', async () => {
            db.getQuizGameById.mockResolvedValue({ id: 1, name: 'Pump Ops' });

            const response = await request(app).get('/api/quiz/games/1');

            expect(response.status).toBe(200);
            expect(response.body).toHaveProperty('name', 'Pump Ops');
        });

        it('returns 404 when not found', async () => {
            db.getQuizGameById.mockResolvedValue(undefined);

            const response = await request(app).get('/api/quiz/games/999');

            expect(response.status).toBe(404);
        });
    });

    describe('POST /api/quiz/games', () => {
        it('creates a game and returns its ID', async () => {
            db.createQuizGame.mockResolvedValue(5);

            const response = await request(app)
                .post('/api/quiz/games')
                .send({ name: 'Pump Ops', game_type: 'score', questions: [sampleQuestion] });

            expect(response.status).toBe(200);
            expect(response.body).toHaveProperty('id', 5);
            expect(db.logEvent).toHaveBeenCalledWith('Test Admin', 'Quiz', 'Quiz Game Created', expect.objectContaining({ gameId: 5 }));
        });

        it('returns 400 when required fields are missing', async () => {
            const response = await request(app)
                .post('/api/quiz/games')
                .send({ name: 'Missing Type' });

            expect(response.status).toBe(400);
            expect(response.body).toHaveProperty('error', 'Validation Failed');
            expect(db.createQuizGame).not.toHaveBeenCalled();
        });

        it('returns 400 when a question is missing its description', async () => {
            const response = await request(app)
                .post('/api/quiz/games')
                .send({ name: 'Bad Game', game_type: 'score', questions: [{ ...sampleQuestion, description: undefined }] });

            expect(response.status).toBe(400);
            expect(db.createQuizGame).not.toHaveBeenCalled();
        });

        it('returns 400 when a radio question has no options', async () => {
            const response = await request(app)
                .post('/api/quiz/games')
                .send({ name: 'Bad Game', game_type: 'timed', questions: [{ ...sampleQuestion, options: [] }] });

            expect(response.status).toBe(400);
            expect(db.createQuizGame).not.toHaveBeenCalled();
        });
    });

    describe('PUT /api/quiz/games/:id', () => {
        it('updates an existing game and returns success', async () => {
            db.updateQuizGame.mockResolvedValue();

            const response = await request(app)
                .put('/api/quiz/games/1')
                .send({ name: 'Pump Ops Updated', game_type: 'timed', questions: [] });

            expect(response.status).toBe(200);
            expect(response.body).toEqual({ success: true });
            expect(db.updateQuizGame).toHaveBeenCalledWith('1', expect.objectContaining({ name: 'Pump Ops Updated', game_type: 'timed' }));
        });
    });

    describe('GET /api/quiz/games/:id/export', () => {
        it('returns a downloadable JSON payload for an existing game', async () => {
            db.getQuizGameById.mockResolvedValue({
                id: 1, name: 'Pump Ops', description: 'desc', game_type: 'score',
                questions: [sampleQuestion], questionCount: 1,
            });

            const response = await request(app).get('/api/quiz/games/1/export');

            expect(response.status).toBe(200);
            expect(response.headers['content-disposition']).toContain('attachment');
            expect(response.body).toMatchObject({ name: 'Pump Ops', description: 'desc', game_type: 'score' });
            expect(response.body.questions).toHaveLength(1);
        });

        it('returns 404 when the game does not exist', async () => {
            db.getQuizGameById.mockResolvedValue(undefined);

            const response = await request(app).get('/api/quiz/games/999/export');

            expect(response.status).toBe(404);
        });
    });

    describe('PATCH /api/quiz/games/:id/toggle', () => {
        it('flips the enabled state', async () => {
            db.getQuizGameById.mockResolvedValue({ id: 1, name: 'Pump Ops', enabled: true, questions: [] });
            db.updateQuizGame.mockResolvedValue();

            const response = await request(app).patch('/api/quiz/games/1/toggle');

            expect(response.status).toBe(200);
            expect(db.updateQuizGame).toHaveBeenCalledWith('1', expect.objectContaining({ enabled: false }));
            expect(db.logEvent).toHaveBeenCalledWith('Test Admin', 'Quiz', 'Quiz Game Toggled', expect.objectContaining({ newState: 'disabled' }));
        });

        it('returns 404 when the game does not exist', async () => {
            db.getQuizGameById.mockResolvedValue(undefined);

            const response = await request(app).patch('/api/quiz/games/999/toggle');

            expect(response.status).toBe(404);
        });
    });

    describe('DELETE /api/quiz/games/:id', () => {
        it('deletes a game and logs the event', async () => {
            db.getQuizGameById.mockResolvedValue({ id: 1, name: 'Pump Ops' });
            db.deleteQuizGame.mockResolvedValue();

            const response = await request(app).delete('/api/quiz/games/1');

            expect(response.status).toBe(200);
            expect(response.body).toEqual({ success: true });
            expect(db.logEvent).toHaveBeenCalledWith('Test Admin', 'Quiz', 'Quiz Game Deleted', expect.objectContaining({ gameId: '1', gameName: 'Pump Ops' }));
        });
    });
});

describe('POST /api/quiz/games/test-score (Scoring Simulator)', () => {
    const questions = [
        { id: 'q1', type: 'radio', options: ['A', 'B'], correctAnswer: 'A', points: 1 },
        { id: 'q2', type: 'text_multi', description: 'Explain', correctAnswer: 'Ref', points: 2 },
    ];

    beforeEach(() => jest.clearAllMocks());

    it('scores with AI when a provider is active and stores nothing', async () => {
        aiSettings.getActiveProviderId.mockResolvedValue('jev');
        calculateQuizScore.mockResolvedValue({ achieved: 2.5, maximum: 3, feedback: { q2: { score: 1.5, reason: 'ok' } }, aiProvider: 'jev' });

        const res = await request(app).post('/api/quiz/games/test-score').send({ questions, answers: { q1: 'A', q2: 'text' } });

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ achieved: 2.5, maximum: 3, feedback: { q2: { score: 1.5, reason: 'ok' } }, aiEnabled: true });
        expect(calculateQuizScore).toHaveBeenCalledWith(questions, { q1: 'A', q2: 'text' }, false); // third arg = skipAi
        expect(db.logEvent).not.toHaveBeenCalled();
    });

    it('skips AI when evaluation is off', async () => {
        aiSettings.getActiveProviderId.mockResolvedValue('none');
        calculateQuizScore.mockResolvedValue({ achieved: 1, maximum: 3, feedback: {}, aiProvider: null });

        const res = await request(app).post('/api/quiz/games/test-score').send({ questions, answers: { q1: 'A' } });

        expect(res.body.aiEnabled).toBe(false);
        expect(calculateQuizScore).toHaveBeenCalledWith(questions, { q1: 'A' }, true);
    });

    it('returns 400 for an empty question list or a bad answers object', async () => {
        expect((await request(app).post('/api/quiz/games/test-score').send({ questions: [], answers: {} })).status).toBe(400);
        expect((await request(app).post('/api/quiz/games/test-score').send({ questions, answers: ['A'] })).status).toBe(400);
        expect(calculateQuizScore).not.toHaveBeenCalled();
    });

    it('returns 500 when scoring throws', async () => {
        aiSettings.getActiveProviderId.mockResolvedValue('jev');
        calculateQuizScore.mockRejectedValue(new Error('boom'));

        const res = await request(app).post('/api/quiz/games/test-score').send({ questions, answers: {} });

        expect(res.status).toBe(500);
        expect(res.body.error).toBe('boom');
    });
});
