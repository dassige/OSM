// tests/external-kb-service.test.js — unit tests for the External Knowledge Base webhook client.

jest.mock('axios', () => ({ post: jest.fn() }));
jest.mock('../config', () => ({ appMode: 'production', externalKb: {} }));

const axios = require('axios');
const config = require('../config');
const kb = require('../services/external-kb-service');

const BASE = {
    enabled: true,
    name: 'Test KB',
    webhookUrl: 'https://kb.example.com/webhook/abc',
    authHeader: 'X-Test-Key',
    apiKey: 'secret-key',
    cfAccessClientId: '',
    cfAccessClientSecret: '',
    timeoutMs: 1000,
    maxQuestionChars: 2000,
};

beforeEach(() => {
    jest.clearAllMocks();
    config.appMode = 'production';
    config.externalKb = { ...BASE };
});

describe('getStatus / unavailableReason', () => {
    it('is enabled when fully configured', () => {
        expect(kb.getStatus()).toEqual({ enabled: true, name: 'Test KB', maxQuestionChars: 2000 });
    });

    it('is disabled in demo mode even when configured', () => {
        config.appMode = 'demo';
        expect(kb.getStatus().enabled).toBe(false);
        expect(kb.unavailableReason()).toMatch(/demo mode/);
    });

    it('is disabled when not enabled or missing the URL / key', () => {
        config.externalKb.enabled = false;
        expect(kb.getStatus().enabled).toBe(false);
        config.externalKb = { ...BASE, apiKey: '' };
        expect(kb.unavailableReason()).toMatch(/not fully configured/);
    });
});

describe('ask', () => {
    it('posts question + session_id with the auth header and returns the answer', async () => {
        axios.post.mockResolvedValue({ status: 200, data: { answer: '<think>x</think> Wear chaps.', sources: [{ title: 'A.pdf', url: 'javascript:alert(1)' }, { title: 'B', url: 'https://x.test/b' }] } });
        const out = await kb.ask('What PPE?', 'opready:user1:abc');
        expect(out).toEqual({ answer: 'Wear chaps.', sources: [{ title: 'A.pdf' }, { title: 'B', url: 'https://x.test/b' }] });
        const [url, body, opts] = axios.post.mock.calls[0];
        expect(url).toBe(BASE.webhookUrl);
        expect(body).toEqual({ question: 'What PPE?', session_id: 'opready:user1:abc' });
        expect(opts.headers['X-Test-Key']).toBe('secret-key');
        expect(opts.headers['CF-Access-Client-Id']).toBeUndefined();
        expect(opts.maxRedirects).toBe(0);
        expect(opts.timeout).toBe(1000);
    });

    it('adds Cloudflare Access headers when both are configured', async () => {
        config.externalKb = { ...BASE, cfAccessClientId: 'id.access', cfAccessClientSecret: 'cf-secret' };
        axios.post.mockResolvedValue({ status: 200, data: { output: 'ok' } });
        const out = await kb.ask('q', 's');
        expect(out.answer).toBe('ok');
        const opts = axios.post.mock.calls[0][2];
        expect(opts.headers['CF-Access-Client-Id']).toBe('id.access');
        expect(opts.headers['CF-Access-Client-Secret']).toBe('cf-secret');
    });

    it('refuses with 503 when unavailable, without calling the webhook', async () => {
        config.appMode = 'demo';
        await expect(kb.ask('q', 's')).rejects.toMatchObject({ status: 503 });
        expect(axios.post).not.toHaveBeenCalled();
    });

    it.each([
        [401, 502, /credentials/],
        [403, 502, /credentials/],
        [302, 502, /credentials/],
        [429, 503, /busy/],
    ])('maps HTTP %i to %i', async (upstream, status, msg) => {
        axios.post.mockResolvedValue({ status: upstream, data: '' });
        await expect(kb.ask('q', 's')).rejects.toMatchObject({ status, message: expect.stringMatching(msg) });
    });

    it('passes on the webhook error message for other failures', async () => {
        axios.post.mockResolvedValue({ status: 502, data: { error: 'agent failed' } });
        await expect(kb.ask('q', 's')).rejects.toMatchObject({ status: 502, message: 'agent failed' });
    });

    it('rejects a 200 response without an answer', async () => {
        axios.post.mockResolvedValue({ status: 200, data: '<html>login</html>' });
        await expect(kb.ask('q', 's')).rejects.toMatchObject({ status: 502, message: expect.stringMatching(/unexpected/) });
    });

    it('maps a timeout to 504 and a network error to 502', async () => {
        axios.post.mockRejectedValueOnce(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }));
        await expect(kb.ask('q', 's')).rejects.toMatchObject({ status: 504 });
        axios.post.mockRejectedValueOnce(Object.assign(new Error('nope'), { code: 'ENOTFOUND' }));
        await expect(kb.ask('q', 's')).rejects.toMatchObject({ status: 502, message: expect.stringMatching(/reached/) });
    });
});
