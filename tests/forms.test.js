const request = require('supertest');
const { createTestApp } = require('./test-utils');

jest.mock('../services/db', () => ({
    logEvent: jest.fn().mockResolvedValue(),
}));

jest.mock('../services/forms-service', () => ({
    calculateFormScore: jest.fn(),
    createForm: jest.fn().mockResolvedValue(42),
    getFormById: jest.fn(),
    updateForm: jest.fn().mockResolvedValue(),
}));

jest.mock('../middleware/auth', () => ({
    hasRole: () => (req, res, next) => next(),
    ROLES: { guest: 0, simple: 1, admin: 2, superadmin: 3 },
}));

jest.mock('../middleware/validation', () => ({
    validateForm:     (req, res, next) => next(),
    validateBulkData: (req, res, next) => next(),
}));

// Active AI provider (System Tools → AI)
jest.mock('../services/ai-settings', () => ({
    NONE: 'none',
    getActiveProviderId: jest.fn(),
}));

jest.mock('../services/form-schema-doc', () => ({
    getFormAuthoringSchema: jest.fn(),
}));

jest.mock('../middleware/rate-limiter', () => ({
    aiTestLimiter: (req, res, next) => next(),
}));

jest.mock('../services/logger', () => ({
    info: jest.fn(), warn: jest.fn(), error: jest.fn(),
}));

jest.mock('../config', () => ({
    appMode:  'production',
}));

const db = require('../services/db');
const aiSettings = require('../services/ai-settings');
const formsService = require('../services/forms-service');
const formSchemaDoc = require('../services/form-schema-doc');
const formRoutes = require('../routes/api/forms');

const app = createTestApp({ path: '/api/forms', router: formRoutes });

const structure = [
    { id: 'q1', type: 'radio', points: '1', options: ['A', 'B'], correctAnswer: 'A' },
    { id: 'q2', type: 'text_multi', points: '3', correctAnswer: 'Reference', description: 'Explain' },
];

describe('POST /api/forms/test-score (Scoring Simulator)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        aiSettings.getActiveProviderId.mockResolvedValue('gemini-decision');
    });

    it('scores with AI when evaluation is enabled and stores nothing', async () => {
        formsService.calculateFormScore.mockResolvedValue({
            achieved: 3.5, maximum: 4,
            feedback: { q2: { score: 2.5, reason: 'Closest match: "Mostly correct"', reviewSuggested: true } },
        });

        const res = await request(app)
            .post('/api/forms/test-score')
            .send({ structure, answers: { q1: 'A', q2: 'My answer' } });

        expect(res.status).toBe(200);
        expect(res.body).toEqual({
            achieved: 3.5, maximum: 4, aiEnabled: true,
            feedback: { q2: { score: 2.5, reason: 'Closest match: "Mostly correct"', reviewSuggested: true } },
        });
        // third argument is skipAi
        expect(formsService.calculateFormScore).toHaveBeenCalledWith(structure, { q1: 'A', q2: 'My answer' }, false);
        expect(db.logEvent).not.toHaveBeenCalled();
    });

    it('skips AI when evaluation is disabled', async () => {
        aiSettings.getActiveProviderId.mockResolvedValue('none');
        formsService.calculateFormScore.mockResolvedValue({ achieved: 1, maximum: 4, feedback: {} });

        const res = await request(app)
            .post('/api/forms/test-score')
            .send({ structure, answers: { q1: 'A' } });

        expect(res.status).toBe(200);
        expect(res.body.aiEnabled).toBe(false);
        expect(formsService.calculateFormScore).toHaveBeenCalledWith(structure, { q1: 'A' }, true);
    });

    it('returns 400 for an empty structure', async () => {
        const res = await request(app)
            .post('/api/forms/test-score')
            .send({ structure: [], answers: {} });

        expect(res.status).toBe(400);
        expect(formsService.calculateFormScore).not.toHaveBeenCalled();
    });

    it('returns 400 for more than 200 questions', async () => {
        const big = Array.from({ length: 201 }, (_, i) => ({ id: `q${i}`, type: 'radio', points: '1' }));
        const res = await request(app)
            .post('/api/forms/test-score')
            .send({ structure: big, answers: {} });

        expect(res.status).toBe(400);
    });

    it('returns 400 when answers is not an object', async () => {
        const res = await request(app)
            .post('/api/forms/test-score')
            .send({ structure, answers: ['A'] });

        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/answers/);
    });

    it('returns 500 when scoring throws', async () => {
        formsService.calculateFormScore.mockRejectedValue(new Error('boom'));

        const res = await request(app)
            .post('/api/forms/test-score')
            .send({ structure, answers: { q1: 'A' } });

        expect(res.status).toBe(500);
        expect(res.body.error).toBe('boom');
    });
});

describe('Form scoring and member-results settings', () => {
    beforeEach(() => jest.clearAllMocks());

    const settings = {
        min_score: 80, min_score_type: 'percentage', max_tries: 2,
        member_results_view: 'answers', member_results_hours: 36,
    };

    it('POST /api/forms saves the settings with the new form', async () => {
        formsService.getFormById.mockResolvedValue({ id: 42, name: 'F', ...settings });

        const res = await request(app)
            .post('/api/forms')
            .send({ name: 'F', status: 0, intro: '', structure, ...settings });

        expect(res.status).toBe(200);
        expect(formsService.createForm).toHaveBeenCalledWith('F', 0, '', structure, expect.objectContaining(settings));
        expect(db.logEvent).toHaveBeenCalledWith(expect.any(String), 'Forms', 'Created Form',
            expect.objectContaining({ memberResultsView: 'answers', memberResultsHours: 36 }));
    });

    it('PUT /api/forms/:id logs a change to the member-results settings', async () => {
        const res = await request(app)
            .put('/api/forms/42')
            .send({ name: 'F', member_results_view: 'full', member_results_hours: 0 });

        expect(res.status).toBe(200);
        expect(formsService.updateForm).toHaveBeenCalledWith('42', expect.objectContaining({ member_results_view: 'full' }));
        expect(db.logEvent).toHaveBeenCalledWith(expect.any(String), 'Forms', 'Updated Form',
            expect.objectContaining({ memberResultsView: 'full', memberResultsHours: 0 }));
    });

    it('GET /api/forms/:id/export includes the settings', async () => {
        formsService.getFormById.mockResolvedValue({ id: 42, name: 'F', intro: '', status: 1, structure: [], ...settings });

        const res = await request(app).get('/api/forms/42/export');

        expect(res.status).toBe(200);
        const body = JSON.parse(res.text);
        expect(body).toMatchObject(settings);
    });
});

describe('GET /api/forms/schema (AI Form Generation prompt)', () => {
    beforeEach(() => jest.clearAllMocks());

    it('returns the generated schema and example, not a form lookup', async () => {
        formSchemaDoc.getFormAuthoringSchema.mockReturnValue({ schema: { type: 'object' }, example: { name: 'X' } });

        const res = await request(app).get('/api/forms/schema');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ schema: { type: 'object' }, example: { name: 'X' } });
        expect(formsService.getFormById).not.toHaveBeenCalled();
    });

    it('returns 500 with an error message when generation fails', async () => {
        formSchemaDoc.getFormAuthoringSchema.mockImplementation(() => { throw new Error('boom'); });

        const res = await request(app).get('/api/forms/schema');

        expect(res.status).toBe(500);
        expect(res.body).toEqual({ error: 'boom' });
    });
});
