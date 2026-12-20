// services/ai-settings.js — provider catalog from the .env, active provider from the DB.
jest.mock('../config', () => ({
    aiConfig: {
        initialProvider: 'none',
        geminiKey: 'g-key',
        geminiModel: undefined,
        geminiDecisionModel: 'gemini-decision-2',
        geminiDecisionMinConfidence: 0.7,
        ollamaUrl: 'http://localhost:11434',
        ollamaConfigured: false,
        ollamaModel: undefined,
        jevKey: undefined,
        jevModel: 'jev-latest',
        jevMinConfidence: 0.6,
    },
}));
jest.mock('../services/db', () => ({
    getPreference: jest.fn(),
    savePreference: jest.fn().mockResolvedValue(),
}));

const config = require('../config');
const db = require('../services/db');
const aiSettings = require('../services/ai-settings');

const byId = (id) => aiSettings.getProviderCatalog().find((p) => p.id === id);

beforeEach(() => {
    jest.clearAllMocks();
    db.getPreference.mockResolvedValue(null);
    config.aiConfig.initialProvider = 'none';
});

describe('getProviderCatalog', () => {
    it('lists the providers with the decision models first', () => {
        expect(aiSettings.getProviderCatalog().map((p) => p.id)).toEqual(['gemini-decision', 'jev', 'gemini', 'ollama']);
    });

    it('marks a provider configured when its key and model are set', () => {
        expect(byId('gemini-decision')).toMatchObject({ configured: true, missing: [], model: 'gemini-decision-2', kind: 'decision' });
    });

    it('lists the missing .env settings of unconfigured providers', () => {
        expect(byId('jev')).toMatchObject({ configured: false, missing: ['JEV_API_KEY'] });
        expect(byId('gemini')).toMatchObject({ configured: false, missing: ['GEMINI_MODEL'], model: null });
        expect(byId('ollama')).toMatchObject({ configured: false, missing: ['OLLAMA_BASE_URL', 'OLLAMA_MODEL'] });
    });

    it('never exposes API keys', () => {
        expect(JSON.stringify(aiSettings.getProviderCatalog())).not.toContain('g-key');
    });
});

describe('active provider', () => {
    it('is off when nothing is stored and no legacy provider is enabled', async () => {
        expect(await aiSettings.getActiveProviderId()).toBe('none');
        expect(await aiSettings.getActiveAiConfig()).toEqual({ enabled: false, provider: 'none' });
    });

    it('uses the stored choice with its server settings', async () => {
        db.getPreference.mockResolvedValue('gemini-decision');

        expect(await aiSettings.getActiveAiConfig()).toMatchObject({
            enabled: true, provider: 'gemini-decision', model: 'gemini-decision-2', geminiKey: 'g-key', minConfidence: 0.7,
        });
    });

    it('falls back to the legacy .env provider until a choice is stored', async () => {
        config.aiConfig.initialProvider = 'gemini-decision';

        expect(await aiSettings.getActiveProviderId()).toBe('gemini-decision');
    });

    it('a stored "none" wins over the legacy provider', async () => {
        config.aiConfig.initialProvider = 'gemini-decision';
        db.getPreference.mockResolvedValue('none');

        expect(await aiSettings.getActiveProviderId()).toBe('none');
    });

    it('is off when the chosen provider is no longer configured, but remembers the choice', async () => {
        db.getPreference.mockResolvedValue('jev');

        expect(await aiSettings.getSelectedProviderId()).toBe('jev');
        expect(await aiSettings.getActiveProviderId()).toBe('none');
    });

    it('ignores an unknown stored value', async () => {
        db.getPreference.mockResolvedValue('openai');

        expect(await aiSettings.getSelectedProviderId()).toBe('none');
    });
});

describe('setActiveProvider', () => {
    it('stores a configured provider', async () => {
        await aiSettings.setActiveProvider('gemini-decision');
        expect(db.savePreference).toHaveBeenCalledWith('ai_provider', 'gemini-decision');
    });

    it('stores "none" to turn AI evaluation off', async () => {
        await aiSettings.setActiveProvider('none');
        expect(db.savePreference).toHaveBeenCalledWith('ai_provider', 'none');
    });

    it('refuses an unconfigured provider with a 400 error', async () => {
        await expect(aiSettings.setActiveProvider('jev')).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/system administrator/) });
        expect(db.savePreference).not.toHaveBeenCalled();
    });

    it('refuses an unknown provider with a 400 error', async () => {
        await expect(aiSettings.setActiveProvider('openai')).rejects.toMatchObject({ status: 400 });
    });
});
