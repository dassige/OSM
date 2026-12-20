'use strict';

/**
 * AI answer evaluation — provider catalog and active provider.
 *
 * Each provider's connection settings (API key, URL, model) come from the .env via
 * config.aiConfig. A provider is "configured" when every setting it needs is present;
 * the active provider is chosen by a superadmin in System Tools → AI and stored as the
 * global preference `ai_provider`. Until a choice is saved, the legacy
 * ENABLE_AI_EVALUATION / AI_PROVIDER settings give the initial provider.
 *
 * A stored provider that is no longer configured (e.g. its key was removed) is treated
 * as off, so grading never calls a provider that cannot work.
 */

const config = require('../config');

const PREF_KEY = 'ai_provider';
const NONE = 'none';

// Display order: decision models first (recommended for grading), then LLMs.
const PROVIDERS = [
    {
        id: 'gemini-decision',
        label: 'Google Gemini Decision',
        kind: 'decision',
        description: 'Google decision model: rates each answer against the reference answer on a fixed five-level scale and reports how confident it is. Low-confidence scores are flagged for review.',
        needs: (a) => [['GEMINI_API_KEY', a.geminiKey]],
        model: (a) => a.geminiDecisionModel,
        modelVar: 'GEMINI_DECISION_MODEL',
    },
    {
        id: 'jev',
        label: 'TypeSafe Jev',
        kind: 'decision',
        description: 'TypeSafe AI decision model: rates each answer against the reference answer on a fixed five-level scale and reports how confident it is. Low-confidence scores are flagged for review.',
        needs: (a) => [['JEV_API_KEY', a.jevKey]],
        model: (a) => a.jevModel,
        modelVar: 'JEV_MODEL',
    },
    {
        id: 'gemini',
        label: 'Google Gemini (LLM)',
        kind: 'llm',
        description: 'Google Gemini language model: scores each answer and writes a short justification.',
        needs: (a) => [['GEMINI_API_KEY', a.geminiKey]],
        model: (a) => a.geminiModel,
        modelVar: 'GEMINI_MODEL',
    },
    {
        id: 'ollama',
        label: 'Ollama (self-hosted LLM)',
        kind: 'llm',
        description: 'A language model running on your own Ollama server: scores each answer and writes a short justification. No data leaves your network.',
        needs: (a) => [['OLLAMA_BASE_URL', a.ollamaConfigured]],
        model: (a) => a.ollamaModel,
        modelVar: 'OLLAMA_MODEL',
    },
];

const PROVIDER_IDS = PROVIDERS.map((p) => p.id);

/**
 * @param {object} [aiConfig] - defaults to config.aiConfig (the env validator passes its own)
 * @returns {Array<{id, label, kind, description, model, configured, missing: string[]}>}
 *   `missing` lists the .env settings the system administrator must add.
 */
function getProviderCatalog(aiConfig = config.aiConfig) {
    const a = aiConfig || {};
    return PROVIDERS.map((p) => {
        const missing = p.needs(a).filter(([, value]) => !value).map(([name]) => name);
        const model = p.model(a) || null;
        if (!model) missing.push(p.modelVar);
        return { id: p.id, label: p.label, kind: p.kind, description: p.description, model, configured: missing.length === 0, missing };
    });
}

/**
 * Server-side runtime settings for one provider (keys never leave the server).
 * @param {string} id
 * @returns {object|null} { enabled, provider, model, geminiKey, ollamaUrl, jevKey, minConfidence }
 */
function getProviderConfig(id) {
    const p = PROVIDERS.find((x) => x.id === id);
    if (!p) return null;
    const a = config.aiConfig;
    const minConfidence = id === 'jev' ? a.jevMinConfidence
        : id === 'gemini-decision' ? a.geminiDecisionMinConfidence
        : undefined;
    return {
        enabled: true,
        provider: id,
        model: p.model(a) || null,
        geminiKey: a.geminiKey,
        ollamaUrl: a.ollamaUrl,
        jevKey: a.jevKey,
        minConfidence,
    };
}

function isConfigured(id) {
    const p = getProviderCatalog().find((x) => x.id === id);
    return !!(p && p.configured);
}

/** The provider chosen in System Tools (or the legacy .env default), configured or not. */
async function getSelectedProviderId() {
    const db = require('./db'); // lazy: keeps this module usable where the DB is not loaded
    const stored = await db.getPreference(PREF_KEY);
    const id = stored || config.aiConfig.initialProvider || NONE;
    return id === NONE || PROVIDER_IDS.includes(id) ? id : NONE;
}

/** The provider grading actually uses: the selected one if it is configured, else 'none'. */
async function getActiveProviderId() {
    const id = await getSelectedProviderId();
    return id !== NONE && isConfigured(id) ? id : NONE;
}

/** Runtime settings for the active provider, or { enabled: false, provider: 'none' }. */
async function getActiveAiConfig() {
    const id = await getActiveProviderId();
    return id === NONE ? { enabled: false, provider: NONE } : getProviderConfig(id);
}

/**
 * Stores the active provider. Throws a 400-style error for an unknown or
 * unconfigured provider.
 * @param {string} id - a provider id or 'none'
 */
async function setActiveProvider(id) {
    if (id !== NONE && !PROVIDER_IDS.includes(id)) {
        throw Object.assign(new Error(`Unknown AI provider "${id}".`), { status: 400 });
    }
    if (id !== NONE && !isConfigured(id)) {
        throw Object.assign(
            new Error('This AI provider is not configured on the server. It must be enabled by the system administrator.'),
            { status: 400 },
        );
    }
    const db = require('./db');
    await db.savePreference(PREF_KEY, id);
}

module.exports = {
    NONE,
    PROVIDER_IDS,
    getProviderCatalog,
    getProviderConfig,
    isConfigured,
    getSelectedProviderId,
    getActiveProviderId,
    getActiveAiConfig,
    setActiveProvider,
};
