// tests/external-kb.test.js — route tests for /api/external-kb (External Knowledge Base assistant).

const request = require('supertest');
const { createTestApp } = require('./test-utils');

jest.mock('../services/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock('../middleware/auth', () => ({
    hasRole: jest.fn(() => (req, res, next) => next()),
    ROLES: { guest: 0, simple: 1, admin: 2, superadmin: 3 },
}));
jest.mock('../middleware/rate-limiter', () => ({
    externalKbLimiter: (req, res, next) => next(),
}));
jest.mock('../services/external-kb-service', () => {
    class ExternalKbError extends Error {
        constructor(message, status = 502) { super(message); this.status = status; }
    }
    return {
        ask: jest.fn(),
        getStatus: jest.fn(),
        unavailableReason: jest.fn(),
        ExternalKbError,
    };
});

const { hasRole } = require('../middleware/auth');
const externalKb = require('../services/external-kb-service');
const routes = require('../routes/api/external-kb');
const rolesRequired = hasRole.mock.calls.map(c => c[0]);

const app = createTestApp([{ path: '/api/external-kb', router: routes }]);
const CONV = '3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b';

beforeEach(() => {
    jest.clearAllMocks();
    externalKb.getStatus.mockReturnValue({ enabled: true, name: 'Test KB', maxQuestionChars: 50 });
    externalKb.unavailableReason.mockReturnValue(null);
});

describe('role protection', () => {
    it('requires the admin role on every handler', () => {
        expect(rolesRequired).toEqual(['admin', 'admin']);
    });
});

describe('GET /api/external-kb/status', () => {
    it('returns the assistant status', async () => {
        const res = await request(app).get('/api/external-kb/status');
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ enabled: true, name: 'Test KB', maxQuestionChars: 50 });
    });

    it('returns 500 when the status cannot be read', async () => {
        externalKb.getStatus.mockImplementation(() => { throw new Error('boom'); });
        const res = await request(app).get('/api/external-kb/status');
        expect(res.status).toBe(500);
        expect(res.body).toEqual({ error: 'boom' });
    });
});

describe('POST /api/external-kb/chat', () => {
    it('forwards the question with a server-built session id and returns the answer', async () => {
        externalKb.ask.mockResolvedValue({ answer: 'Wear chaps.', sources: [{ title: 'Chainsaw.pdf' }] });
        const res = await request(app).post('/api/external-kb/chat')
            .send({ question: '  What PPE?  ', conversationId: CONV });
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ answer: 'Wear chaps.', sources: [{ title: 'Chainsaw.pdf' }], conversationId: CONV });
        expect(externalKb.ask).toHaveBeenCalledWith('What PPE?', `opready:user99:${CONV}`);
    });

    it('returns 400 for an empty question', async () => {
        const res = await request(app).post('/api/external-kb/chat').send({ question: '   ', conversationId: CONV });
        expect(res.status).toBe(400);
        expect(externalKb.ask).not.toHaveBeenCalled();
    });

    it('returns 400 for a question over the configured length', async () => {
        const res = await request(app).post('/api/external-kb/chat').send({ question: 'x'.repeat(51), conversationId: CONV });
        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/50 characters/);
    });

    it('returns 400 when conversationId is not a UUID', async () => {
        const res = await request(app).post('/api/external-kb/chat').send({ question: 'Hi', conversationId: 'other-user:abc' });
        expect(res.status).toBe(400);
        expect(externalKb.ask).not.toHaveBeenCalled();
    });

    it('returns 503 when the assistant is unavailable (disabled or demo mode)', async () => {
        externalKb.unavailableReason.mockReturnValue('The knowledge base assistant is disabled in demo mode.');
        const res = await request(app).post('/api/external-kb/chat').send({ question: 'Hi', conversationId: CONV });
        expect(res.status).toBe(503);
        expect(res.body.error).toMatch(/demo mode/);
        expect(externalKb.ask).not.toHaveBeenCalled();
    });

    it('passes on the status of a webhook failure', async () => {
        externalKb.ask.mockRejectedValue(new externalKb.ExternalKbError('took too long', 504));
        const res = await request(app).post('/api/external-kb/chat').send({ question: 'Hi', conversationId: CONV });
        expect(res.status).toBe(504);
        expect(res.body).toEqual({ error: 'took too long' });
    });

    it('returns 500 on an unexpected failure', async () => {
        externalKb.ask.mockRejectedValue(new Error('bug'));
        const res = await request(app).post('/api/external-kb/chat').send({ question: 'Hi', conversationId: CONV });
        expect(res.status).toBe(500);
    });
});
