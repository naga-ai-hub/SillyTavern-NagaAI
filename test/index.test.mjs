// Behaviour of the extension against a stand-in for SillyTavern's context. Run: npm test
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

const EVENT = 'chat_completion_settings_ready';
let registered;
let listeners;
let unregistered;
const warn = console.warn;

function fakeContext(apiVersion = 1) {
    return {
        customProviders: {
            apiVersion,
            register(providerId, definition) {
                registered.push({ providerId, definition });
                return { id: `third-party/SillyTavern-NagaAI:${providerId}`, update() {}, unregister() { unregistered += 1; } };
            },
        },
        eventTypes: { CHAT_COMPLETION_SETTINGS_READY: EVENT },
        eventSource: {
            on(name, fn) { listeners.push([name, fn]); },
            removeListener(name, fn) { listeners = listeners.filter(([n, f]) => n !== name || f !== fn); },
        },
    };
}

const ext = await import('../index.js');

beforeEach(() => {
    ext.onDisable();
    registered = [];
    listeners = [];
    unregistered = 0;
    globalThis.SillyTavern = { getContext: () => fakeContext() };
    console.warn = () => {};
});

afterEach(() => {
    console.warn = warn;
});

test('registers NagaAI once with discovery, bearer auth and the chat-only model list header', () => {
    ext.onActivate();
    ext.onActivate();
    assert.equal(registered.length, 1);
    const { providerId, definition } = registered[0];
    assert.equal(providerId, 'nagaai');
    assert.equal(definition.label, 'NagaAI');
    assert.equal(definition.defaults.custom_url, 'https://api.naga.ac/v1');
    assert.equal(definition.defaults.custom_include_headers, 'x-naga-supported-endpoint: chat.completions');
    assert.equal(definition.models.mode, 'discover');
    assert.deepEqual(definition.auth, { mode: 'bearer', required: true });
});

test('does nothing on a SillyTavern without the Custom provider API', () => {
    globalThis.SillyTavern = { getContext: () => ({ ...fakeContext(), customProviders: undefined }) };
    ext.onActivate();
    assert.equal(registered.length, 0);
});

test('forwards Reasoning Effort on its own requests only, in NagaAI scale', () => {
    ext.onActivate();
    const [, onReady] = listeners.find(([name]) => name === EVENT);
    const id = 'third-party/SillyTavern-NagaAI:nagaai';

    const ours = { reasoning_effort: 'min', custom_include_body: '' };
    onReady(ours, { customProviderId: id });
    assert.equal(ours.custom_include_body, 'reasoning_effort: "minimal"');

    const auto = { reasoning_effort: 'auto' };
    onReady(auto, { customProviderId: id });
    assert.equal(auto.custom_include_body, undefined);

    const other = { reasoning_effort: 'high', custom_include_body: '' };
    onReady(other, { customProviderId: null });
    assert.equal(other.custom_include_body, '');

    const userSet = { reasoning_effort: 'high', custom_include_body: 'reasoning_effort: low\ntemperature: 1' };
    onReady(userSet, { customProviderId: id });
    assert.equal(userSet.custom_include_body, 'reasoning_effort: low\ntemperature: 1');

    const userQuoted = { reasoning_effort: 'high', custom_include_body: '{"temperature": 1, "reasoning_effort": "low"}' };
    onReady(userQuoted, { customProviderId: id });
    assert.equal(userQuoted.custom_include_body, '{"temperature": 1, "reasoning_effort": "low"}');

    const json = { reasoning_effort: 'high', custom_include_body: '{"temperature": 1}' };
    onReady(json, { customProviderId: id });
    assert.deepEqual(JSON.parse(json.custom_include_body), { temperature: 1, reasoning_effort: 'high' });

    const flow = { reasoning_effort: 'high', custom_include_body: '{temperature: 1}' };
    onReady(flow, { customProviderId: id });
    assert.equal(flow.custom_include_body, '{temperature: 1}');
});

test('unregisters and stops listening on disable', () => {
    ext.onActivate();
    ext.onDisable();
    ext.onDisable();
    assert.equal(unregistered, 1);
    assert.equal(listeners.length, 0);
});
