jest.mock('../services/logger', () => ({
    info: jest.fn(), warn: jest.fn(), error: jest.fn(),
}));

const logger = require('../services/logger');
const { runValidation } = require('../services/env-validator');

const demoConfig = (aiConfig) => ({ appMode: 'demo', proxyMode: 'none', aiConfig });

describe('env-validator — AI evaluation (never fatal)', () => {
    let exitSpy;

    beforeEach(() => {
        jest.clearAllMocks();
        exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
    });
    afterEach(() => exitSpy.mockRestore());

    it('warns, without aborting, when the legacy initial provider is missing its key', () => {
        runValidation(demoConfig({ initialProvider: 'jev', jevModel: 'jev-latest' }));

        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/AI_PROVIDER=jev is missing JEV_API_KEY/));
        expect(logger.error).not.toHaveBeenCalledWith(expect.stringMatching(/JEV_API_KEY/));
        expect(exitSpy).not.toHaveBeenCalled();
    });

    it('names the missing model setting for the Gemini LLM provider', () => {
        runValidation(demoConfig({ initialProvider: 'gemini', geminiKey: 'k' }));

        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/AI_PROVIDER=gemini is missing GEMINI_MODEL/));
        expect(exitSpy).not.toHaveBeenCalled();
    });

    it('warns about an unknown legacy provider', () => {
        runValidation(demoConfig({ initialProvider: 'openai' }));

        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/AI_PROVIDER=openai is not a known AI provider/));
    });

    it('stays quiet when the initial provider is configured or AI is off', () => {
        runValidation(demoConfig({ initialProvider: 'gemini-decision', geminiKey: 'k', geminiDecisionModel: 'gemini-decision-2' }));
        runValidation(demoConfig({ initialProvider: 'none' }));

        expect(logger.warn).not.toHaveBeenCalledWith(expect.stringMatching(/AI_PROVIDER/));
    });

    it('warns when JEV_MODEL does not look like a Jev model', () => {
        runValidation(demoConfig({ initialProvider: 'none', jevKey: 'k', jevModel: 'gemini-1.5-pro' }));

        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/does not look like a Jev model/));
        expect(exitSpy).not.toHaveBeenCalled();
    });
});

describe('env-validator — External Knowledge Base', () => {
    let exitSpy;
    const kbConfig = (externalKb) => ({ ...demoConfig({ enabled: false }), externalKb });

    beforeEach(() => {
        jest.clearAllMocks();
        exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
    });
    afterEach(() => exitSpy.mockRestore());

    it('warns (without aborting) when enabled but the webhook URL or key is missing', () => {
        runValidation(kbConfig({ enabled: true, webhookUrl: '', apiKey: '' }));

        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/EXT_KB_WEBHOOK_URL or EXT_KB_API_KEY/));
        expect(exitSpy).not.toHaveBeenCalled();
    });

    it('warns when the webhook URL is not https', () => {
        runValidation(kbConfig({ enabled: true, webhookUrl: 'http://10.0.0.5/hook', apiKey: 'k' }));

        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/does not use https/));
    });

    it('warns when only one Cloudflare Access value is set', () => {
        runValidation(kbConfig({ enabled: true, webhookUrl: 'https://kb.test/h', apiKey: 'k', cfAccessClientId: 'id' }));

        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/EXT_KB_CF_ACCESS_CLIENT_ID and EXT_KB_CF_ACCESS_CLIENT_SECRET/));
    });

    it('says nothing when the assistant is disabled', () => {
        runValidation(kbConfig({ enabled: false }));

        expect(logger.warn).not.toHaveBeenCalledWith(expect.stringMatching(/EXT_KB_/));
    });
});
