/**
 * NagaAI provider for SillyTavern.
 *
 * Adds NagaAI to the Chat Completion source list, in the "Custom Providers" group. Under the hood it is a
 * Custom (OpenAI-compatible) connection to https://api.naga.ac/v1 with NagaAI's defaults filled in.
 * The extension only describes the connection. It never connects on its own and never stores or reads
 * a key: the user picks NagaAI, chooses a key and clicks Connect.
 *
 * Based on the SillyTavern provider extension example (https://github.com/SillyTavern/Extension-ProviderExample).
 */

/* global SillyTavern */

// Types from SillyTavern. They resolve when this folder sits in public/scripts/extensions/third-party/.
/** @typedef {import('../../../custom-providers.js').CustomProviderDefaults} CustomProviderDefaults */
/** @typedef {import('../../../custom-providers.js').ModelSetup} ModelSetup */
/** @typedef {import('../../../custom-providers.js').AuthPolicy} AuthPolicy */
/** @typedef {import('../../../custom-providers.js').Registration} Registration */

// Saved connections refer to this id: never change it.
const PROVIDER_ID = 'nagaai';
const PROVIDER_LABEL = 'NagaAI';

/** @type {CustomProviderDefaults} */
const CONNECTION = {
    custom_url: 'https://api.naga.ac/v1',
    // SillyTavern sends these headers with the model list request too. NagaAI's /v1/models lists every
    // model kind (image, speech, embeddings and more); this header narrows it to the models that serve
    // Chat Completions, the only endpoint SillyTavern's Custom source calls.
    custom_include_headers: 'x-naga-supported-endpoint: chat.completions',
};

/** @type {ModelSetup} */
const MODELS = {
    mode: 'discover',
    // Offered before the first connection. After connecting, the list comes from /v1/models.
    suggestions: [
        { id: 'anthropic/claude-sonnet-5.5', label: 'Claude Sonnet 5.5' },
        { id: 'openai/gpt-6.1-sol', label: 'GPT-6.1 Sol' },
        { id: 'deepseek/deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash' },
        { id: 'z-ai/glm-5.3', label: 'GLM 5.3' },
        { id: 'moonshotai/kimi-k3.1-pro', label: 'Kimi K3.1 Pro' },
    ],
};

/** @type {AuthPolicy} */
const AUTH = { mode: 'bearer', required: true };

const LINKS = {
    documentationUrl: 'https://docs.naga.ac/integrations/chat-apps/sillytavern',
    supportUrl: 'https://github.com/naga-ai-hub/SillyTavern-NagaAI/issues',
    note: 'Create an API key at naga.ac/dashboard/api-keys.',
};

// SillyTavern's own names for the Reasoning Effort setting, mapped to NagaAI's scale. "auto" sends nothing,
// so the model uses its default.
const REASONING_EFFORT = {
    min: 'minimal',
    low: 'low',
    medium: 'medium',
    high: 'high',
    max: 'max',
};

/**
 * Runs right before a request built for NagaAI is sent. Changes `request` in place.
 * @param {object} request The Chat Completion request SillyTavern built
 */
function adjustRequest(request) {
    // The Custom source forwards Reasoning Effort only for a few OpenAI model ids. NagaAI takes it for every
    // model and sends the nearest level the model has, or drops it for a model that does not reason.
    const effort = REASONING_EFFORT[request.reasoning_effort];
    if (effort) {
        addBodyParameter(request, 'reasoning_effort', effort);
    }
}

// ===== Registration =========================================================

const LOG_PREFIX = `[Provider: ${PROVIDER_LABEL}]`;
/** @type {Registration|null} */
let registration = null;

/**
 * Adds one field to the request's "Additional Parameters" body for this request only.
 * The user's own Additional Parameters are not changed permanently, and a field the user already set
 * there is left as the user wrote it.
 */
function addBodyParameter(request, name, value) {
    const own = String(request.custom_include_body ?? '');
    // The field is YAML. A key the user wrote, quoted or not, in block or flow style, stays as written.
    if (new RegExp(`(^|[{,\\s])["']?${name}["']?\\s*:`, 'm').test(own)) {
        return;
    }
    // A flow mapping, e.g. JSON, takes no extra line: merge the key into it, or leave it alone if it isn't JSON.
    if (own.trim().startsWith('{')) {
        try {
            const body = JSON.parse(own);
            if (body && typeof body === 'object' && !Array.isArray(body)) {
                request.custom_include_body = JSON.stringify({ ...body, [name]: value });
            }
        } catch {
            // Not JSON: SillyTavern reads it as YAML, which this function does not rewrite.
        }
        return;
    }
    const line = `${name}: ${JSON.stringify(value)}`;
    request.custom_include_body = [own, line].filter(Boolean).join('\n');
}

/**
 * @param {object} request The request SillyTavern built
 * @param {{customProviderId: string|null}} [context] Says which provider the request was built for
 */
function onRequestReady(request, context) {
    // Compare with the request's own provider, not with what is selected now.
    if (registration && context?.customProviderId === registration.id) {
        adjustRequest(request);
    }
}

/** Runs on "activate" and "enable". Both can fire, so registering twice is harmless. */
export function onActivate() {
    if (registration) {
        return;
    }

    const { customProviders, eventSource, eventTypes } = SillyTavern.getContext();
    if (!customProviders || customProviders.apiVersion !== 1) {
        console.warn(`${LOG_PREFIX} This SillyTavern version does not support Custom providers (API version 1). Nothing was added.`);
        return;
    }

    try {
        registration = customProviders.register(PROVIDER_ID, {
            label: PROVIDER_LABEL,
            defaults: CONNECTION,
            models: MODELS,
            auth: AUTH,
            ...LINKS,
        });
    } catch (error) {
        console.error(`${LOG_PREFIX} Could not register the provider:`, error);
        return;
    }

    eventSource.on(eventTypes.CHAT_COMPLETION_SETTINGS_READY, onRequestReady);
}

/** Runs on "disable", "delete" and "clean". Connections the user saved keep working without the extension. */
export function onDisable() {
    if (!registration) {
        return;
    }

    const { eventSource, eventTypes } = SillyTavern.getContext();
    eventSource.removeListener(eventTypes.CHAT_COMPLETION_SETTINGS_READY, onRequestReady);
    registration.unregister();
    registration = null;
}
