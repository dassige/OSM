// config.js — AI settings from the environment, incl. the legacy
// ENABLE_AI_EVALUATION / AI_PROVIDER / AI_MODEL initial-provider settings.
jest.mock('dotenv', () => ({ config: jest.fn() })); // never read the real .env

const AI_VARS = [
    'ENABLE_AI_EVALUATION', 'AI_PROVIDER', 'AI_MODEL', 'GEMINI_API_KEY', 'GEMINI_MODEL',
    'GEMINI_DECISION_MODEL', 'JEV_API_KEY', 'JEV_MODEL', 'OLLAMA_BASE_URL', 'OLLAMA_MODEL',
];
const saved = {};

function loadAiConfig(env) {
    AI_VARS.forEach((k) => delete process.env[k]);
    Object.assign(process.env, env);
    let aiConfig;
    jest.isolateModules(() => { aiConfig = require('../config').aiConfig; });
    return aiConfig;
}

beforeAll(() => AI_VARS.forEach((k) => { saved[k] = process.env[k]; }));
afterAll(() => AI_VARS.forEach((k) => {
    if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
}));

describe('config.aiConfig — legacy AI_MODEL', () => {
    it('ignores a leftover AI_MODEL once AI_PROVIDER and ENABLE_AI_EVALUATION are removed', () => {
        const ai = loadAiConfig({ AI_MODEL: 'jev-latest', GEMINI_API_KEY: 'k' });

        expect(ai.initialProvider).toBe('none');
        expect(ai.geminiModel).toBeUndefined();
        expect(ai.jevModel).toBe('jev-latest'); // its own default, not AI_MODEL
    });

    it('applies AI_MODEL to the provider named by AI_PROVIDER', () => {
        const ai = loadAiConfig({ ENABLE_AI_EVALUATION: 'true', AI_PROVIDER: 'ollama', AI_MODEL: 'qwen3:1.7b' });

        expect(ai.initialProvider).toBe('ollama');
        expect(ai.ollamaModel).toBe('qwen3:1.7b');
        expect(ai.geminiModel).toBeUndefined();
    });

    it('keeps the old default: AI_MODEL is the Gemini model when AI is enabled without AI_PROVIDER', () => {
        const ai = loadAiConfig({ ENABLE_AI_EVALUATION: 'true', AI_MODEL: 'gemini-test' });

        expect(ai.initialProvider).toBe('gemini');
        expect(ai.geminiModel).toBe('gemini-test');
    });

    it('applies AI_MODEL to an explicit AI_PROVIDER even while evaluation is disabled', () => {
        const ai = loadAiConfig({ AI_PROVIDER: 'gemini', AI_MODEL: 'gemini-test' });

        expect(ai.initialProvider).toBe('none');
        expect(ai.geminiModel).toBe('gemini-test');
    });

    it('a provider-specific model wins over AI_MODEL', () => {
        const ai = loadAiConfig({ AI_PROVIDER: 'jev', AI_MODEL: 'jev-old', JEV_MODEL: 'jev-new' });

        expect(ai.jevModel).toBe('jev-new');
    });

    it('treats .example.env placeholder keys as not set', () => {
        const ai = loadAiConfig({ GEMINI_API_KEY: 'your_gemini_api_key_here', JEV_API_KEY: 'real-key' });

        expect(ai.geminiKey).toBeUndefined();
        expect(ai.jevKey).toBe('real-key');
    });
});
