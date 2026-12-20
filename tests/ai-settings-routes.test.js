// System Tools → AI: GET/PUT /api/system/ai-settings and the Test Lab provider rules.
const request = require('supertest');
const { createTestApp } = require('./test-utils');

jest.mock('axios');

jest.mock('../middleware/auth', () => ({
    hasRole: () => (req, res, next) => { req.session = { user: { name: 'Super Admin' } }; next(); },
}));

jest.mock('../middleware/rate-limiter', () => ({
    backupLimiter:       (req, res, next) => next(),
    restoreLimiter:      (req, res, next) => next(),
    restoreChunkLimiter: (req, res, next) => next(),
    aiTestLimiter:       (req, res, next) => next(),
}));

jest.mock('../services/db', () => ({
    logEvent: jest.fn().mockResolvedValue(),
    getDbPath: jest.fn().mockReturnValue('/tmp/test.db'),
    initDB: jest.fn().mockResolvedValue({ get: jest.fn().mockResolvedValue() }),
}));

jest.mock('../services/ai-service', () => ({
    evaluateTextAnswer: jest.fn().mockResolvedValue({ result: { score: 2, justification: 'ok' }, raw: '{}' }),
}));

jest.mock('../services/logger', () => ({
    info: jest.fn(), warn: jest.fn(), error: jest.fn(),
}));

jest.mock('../config', () => ({
    appMode:        'production',
    aiConfig:       { ollamaUrl: 'http://ollama.internal:11434' },
    ui:             { loginTitle: 'TestApp' },
    enableWhatsApp: false,
}));

const CATALOG = [
    { id: 'gemini-decision', label: 'Google Gemini Decision', kind: 'decision', description: 'd', model: 'gemini-decision-2', configured: true, missing: [] },
    { id: 'jev', label: 'TypeSafe Jev', kind: 'decision', description: 'd', model: 'jev-latest', configured: false, missing: ['JEV_API_KEY'] },
    { id: 'gemini', label: 'Google Gemini (LLM)', kind: 'llm', description: 'd', model: null, configured: false, missing: ['GEMINI_MODEL'] },
    { id: 'ollama', label: 'Ollama', kind: 'llm', description: 'd', model: null, configured: false, missing: ['OLLAMA_BASE_URL', 'OLLAMA_MODEL'] },
];

jest.mock('../services/ai-settings', () => ({
    NONE: 'none',
    getProviderCatalog: jest.fn(),
    getSelectedProviderId: jest.fn(),
    getActiveProviderId: jest.fn(),
    setActiveProvider: jest.fn(),
    isConfigured: jest.fn((id) => id === 'gemini-decision'),
    getProviderConfig: jest.fn((id) => (['gemini-decision', 'jev', 'gemini', 'ollama'].includes(id) ? {
        enabled: true, provider: id,
        model: { 'gemini-decision': 'gemini-decision-2', jev: 'jev-latest' }[id] || null,
        geminiKey: 'server-gemini-key', jevKey: undefined, ollamaUrl: 'http://ollama.internal:11434',
    } : null)),
}));

const config = require('../config');
const db = require('../services/db');
const aiService = require('../services/ai-service');
const aiSettings = require('../services/ai-settings');
const systemRoutes = require('../routes/api/system');

const app = createTestApp([{ path: '/api', router: systemRoutes }]);

beforeEach(() => {
    jest.clearAllMocks();
    config.appMode = 'production';
    aiSettings.getProviderCatalog.mockReturnValue(CATALOG);
    aiSettings.getSelectedProviderId.mockResolvedValue('gemini-decision');
    aiSettings.getActiveProviderId.mockResolvedValue('gemini-decision');
    aiSettings.setActiveProvider.mockResolvedValue();
});

describe('GET /api/system/ai-settings', () => {
    it('returns the active and selected provider with the catalog', async () => {
        const res = await request(app).get('/api/system/ai-settings');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ activeProvider: 'gemini-decision', selectedProvider: 'gemini-decision', providers: CATALOG });
    });

    it('returns 500 when the setting cannot be read', async () => {
        aiSettings.getSelectedProviderId.mockRejectedValue(new Error('db down'));

        const res = await request(app).get('/api/system/ai-settings');

        expect(res.status).toBe(500);
        expect(res.body.error).toBe('db down');
    });
});

describe('PUT /api/system/ai-settings', () => {
    it('stores the provider and logs the change', async () => {
        aiSettings.getActiveProviderId.mockResolvedValue('none');

        const res = await request(app).put('/api/system/ai-settings').send({ provider: 'gemini-decision' });

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ success: true, activeProvider: 'gemini-decision' });
        expect(aiSettings.setActiveProvider).toHaveBeenCalledWith('gemini-decision');
        expect(db.logEvent).toHaveBeenCalledWith('Super Admin', 'System', 'AI Provider Changed', {
            previousProvider: 'none', newProvider: 'gemini-decision', model: 'gemini-decision-2',
        });
    });

    it('turns AI evaluation off', async () => {
        const res = await request(app).put('/api/system/ai-settings').send({ provider: 'none' });

        expect(res.status).toBe(200);
        expect(db.logEvent).toHaveBeenCalledWith('Super Admin', 'System', 'AI Provider Changed', {
            previousProvider: 'gemini-decision', newProvider: 'none', model: null,
        });
    });

    it('returns 400 for an unconfigured provider and logs nothing', async () => {
        aiSettings.setActiveProvider.mockRejectedValue(Object.assign(
            new Error('This AI provider is not configured on the server. It must be enabled by the system administrator.'),
            { status: 400 },
        ));

        const res = await request(app).put('/api/system/ai-settings').send({ provider: 'jev' });

        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/system administrator/);
        expect(db.logEvent).not.toHaveBeenCalled();
    });

    it('returns 400 when provider is missing', async () => {
        const res = await request(app).put('/api/system/ai-settings').send({});

        expect(res.status).toBe(400);
        expect(aiSettings.setActiveProvider).not.toHaveBeenCalled();
    });

    it('is disabled in demo mode', async () => {
        config.appMode = 'demo';

        const res = await request(app).put('/api/system/ai-settings').send({ provider: 'none' });

        expect(res.status).toBe(403);
        expect(aiSettings.setActiveProvider).not.toHaveBeenCalled();
    });
});

describe('POST /api/system/ai-test — provider rules', () => {
    const body = (configOverride) => ({ question: 'Q', reference: 'R', answer: 'A', maxPoints: 2, configOverride });

    it('tests a configured provider with the server key and model', async () => {
        const res = await request(app).post('/api/system/ai-test').send(body({ provider: 'gemini-decision', model: '' }));

        expect(res.status).toBe(200);
        const override = aiService.evaluateTextAnswer.mock.calls[0][4];
        expect(override).toMatchObject({ provider: 'gemini-decision', model: 'gemini-decision-2', geminiKey: 'server-gemini-key' });
    });

    it('ignores an API key sent by the browser', async () => {
        await request(app).post('/api/system/ai-test').send(body({ provider: 'gemini-decision', geminiKey: 'browser-key' }));

        expect(aiService.evaluateTextAnswer.mock.calls[0][4].geminiKey).toBe('server-gemini-key');
    });

    it('refuses a provider whose server key is missing', async () => {
        const res = await request(app).post('/api/system/ai-test').send(body({ provider: 'jev', model: 'jev-latest' }));

        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/system administrator/);
        expect(aiService.evaluateTextAnswer).not.toHaveBeenCalled();
    });

    it('allows a provider that only lacks a model when the test supplies one', async () => {
        const res = await request(app).post('/api/system/ai-test').send(body({ provider: 'gemini', model: 'gemini-test-model' }));

        expect(res.status).toBe(200);
        expect(aiService.evaluateTextAnswer.mock.calls[0][4].model).toBe('gemini-test-model');
    });

    it('returns 400 when no model is set anywhere', async () => {
        const res = await request(app).post('/api/system/ai-test').send(body({ provider: 'gemini' }));

        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/No model/);
    });

    it('refuses Ollama without a server URL, even with a public test URL', async () => {
        const res = await request(app).post('/api/system/ai-test')
            .send(body({ provider: 'ollama', ollamaUrl: 'https://ollama.example.com', model: 'llama3' }));

        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/system administrator/);
        expect(aiService.evaluateTextAnswer).not.toHaveBeenCalled();
    });

    it('still reports a blocked Ollama test URL as invalid first', async () => {
        const res = await request(app).post('/api/system/ai-test')
            .send(body({ provider: 'ollama', ollamaUrl: 'http://192.168.1.20:11434', model: 'llama3' }));

        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/invalid ollama url/i);
    });

    it('returns 400 for an unknown provider', async () => {
        const res = await request(app).post('/api/system/ai-test').send(body({ provider: 'openai' }));

        expect(res.status).toBe(400);
    });
});
