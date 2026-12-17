// Live run in a real SillyTavern, end to end, in a headless browser: pick NagaAI, Connect with a key, load the
// model list, and run a chat turn with a tool call.
//
//   NAGA_API_KEY=... node live-run.mjs <SillyTavern URL> [--model ID] [--word WORD]
//   NAGA_API_KEY=... node live-run.mjs <SillyTavern URL> --manual --headers YAML --body YAML [--model ID]
//
// The default run checks this extension: NagaAI under "Custom Providers". `--manual` checks the setup guide's
// path instead: the generic "Custom (OpenAI-compatible)" source with the guide's endpoint, headers and body.
// The tool returns WORD (random by default) and the model is asked to reply with it in uppercase, so the
// uppercase word in the reply proves the request, the tool call and the answer after it went through.
//
// SillyTavern (1.20.0+, or `staging`) must already run at the URL, with this extension in
// public/scripts/extensions/third-party/ for the default run. Needs the `playwright` package and Chromium
// (`npm i playwright && npx playwright install chromium`). The key goes into SillyTavern's own key field and
// is never printed. Exit code 0 when the turn went through.
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        model: { type: 'string', default: 'deepseek/deepseek-v4.1-flash' },
        word: { type: 'string', default: Math.random().toString(36).slice(2, 10).replace(/\d/g, 'x') },
        manual: { type: 'boolean', default: false },
        headers: { type: 'string', default: '' },
        body: { type: 'string', default: '' },
        // For a test against a local stand-in of the API; the guide's endpoint by default.
        'api-root': { type: 'string', default: 'https://api.naga.ac/v1' },
    },
});
const url = positionals[0] ?? 'http://127.0.0.1:8000/';
const key = process.env.NAGA_API_KEY;
if (!key) {
    console.error('NAGA_API_KEY is not set.');
    process.exit(2);
}

const TOOL = 'read_note';
const PROMPT = `Call the ${TOOL} tool and reply with the note it returns in uppercase letters, nothing else.`;
const step = (name, value) => console.log(`${name}: ${typeof value === 'string' ? value : JSON.stringify(value)}`);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
page.on('dialog', dialog => dialog.accept());
// SillyTavern's own popups (the first-run welcome, the HTTP warning a local test server raises) are accepted.
await page.addInitScript(() => setInterval(() => document.querySelector('dialog[open] .popup-button-ok')?.click(), 500));
const errors = [];
page.on('console', message => message.type() === 'error' && errors.push(message.text()));
// What the browser asks SillyTavern's server to send: the Additional Parameters body goes in it.
const generated = [];
page.on('request', request => {
    if (request.url().endsWith('/api/backends/chat-completions/generate')) {
        generated.push(request.postDataJSON());
    }
});

/** Picks NagaAI in the source list: the extension's entry, or the generic Custom source with the guide's values. */
async function pickSource() {
    await page.evaluate(() => $('#main_api').val('openai').trigger('change'));
    await page.waitForTimeout(1000);
    if (options.manual) {
        await page.evaluate(({ root, headers, body }) => {
            $('#chat_completion_source').val('custom').trigger('change');
            $('#custom_api_url_text').val(root).trigger('input');
            const settings = window.SillyTavern.getContext().chatCompletionSettings;
            settings.custom_include_headers = headers;
            settings.custom_include_body = body;
        }, { root: options['api-root'], headers: options.headers, body: options.body });
        step('Source', 'Custom (OpenAI-compatible)');
        step('Include Request Headers', options.headers || '(empty)');
        step('Include Body Parameters', options.body || '(empty)');
        return;
    }
    await page.waitForFunction(() => [...document.querySelectorAll('#chat_completion_custom_providers option')]
        .some(option => option.textContent === 'NagaAI'), null, { timeout: 30_000 });
    const option = await page.evaluate(() => {
        const group = document.getElementById('chat_completion_custom_providers');
        return { group: group.label, value: [...group.querySelectorAll('option')].find(o => o.textContent === 'NagaAI').value };
    });
    await page.evaluate(value => $('#chat_completion_source').val(value).trigger('change'), option.value);
    await page.waitForFunction(() => window.SillyTavern.getContext().customProviders.active(), null, { timeout: 10_000 });
    step('Source', `${option.group} > NagaAI (${option.value})`);
}

try {
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.SillyTavern?.getContext?.()?.customProviders, null, { timeout: 60_000 });
    const version = await page.evaluate(async () => (await fetch('/version')).json());
    step('SillyTavern', `${version.pkgVersion} ${version.gitBranch ?? ''} ${version.gitRevision ?? ''}`.trim());
    // A fresh profile opens with a welcome popup, accepted above; settings load behind it.
    await page.waitForTimeout(3000);
    await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 30_000 });

    // 1. NagaAI in the source list.
    await pickSource();
    step('API root', await page.evaluate(() => $('#custom_api_url_text').val()));

    // 2. The key, Connect, and the model list from /v1/models.
    await page.evaluate(apiKey => {
        $('#api_key_custom').val(apiKey);
        $('#api_button_openai').trigger('click');
    }, key);
    await page.waitForFunction(() => window.SillyTavern.getContext().onlineStatus !== 'no_connection', null, { timeout: 60_000 });
    step('Status', await page.evaluate(() => window.SillyTavern.getContext().onlineStatus));
    await page.waitForFunction(() => document.querySelectorAll('#model_custom_select option').length > 1, null, { timeout: 60_000 });
    const models = await page.evaluate(() => [...document.querySelectorAll('#model_custom_select option')].map(o => o.value).filter(Boolean));
    step('Models listed', models.length);
    if (!models.includes(options.model)) {
        throw new Error(`${options.model} is not in the model list`);
    }
    // The header narrows the list to chat models: no model without a Chat Completions endpoint is offered.
    const root = await page.evaluate(() => $('#custom_api_url_text').val());
    const catalog = (await (await fetch(`${root}/models`)).json()).data;
    const chatless = catalog.filter(m => Array.isArray(m.operations)
        && !m.operations.some(o => o.endpoints?.includes('chat.completions'))).map(m => m.id);
    const offered = chatless.filter(id => models.includes(id));
    step('Non-chat models in the catalog / offered', `${chatless.length} / ${offered.length}`);
    if (offered.length) {
        throw new Error(`the list offers models without Chat Completions: ${offered.slice(0, 3).join(', ')}`);
    }

    // 3. A chat turn with a tool call, in a fresh chat so an earlier run's tool result cannot answer it.
    await page.evaluate(({ model, tool, word }) => {
        const context = window.SillyTavern.getContext();
        $('#model_custom_select').val(model).trigger('change');
        $('#openai_function_calling').prop('checked', true).trigger('input').trigger('change');
        // Reasoning Effort: the extension forwards it, the guide's path sends what its body parameters say.
        $('#openai_reasoning_effort').val('low').trigger('input');
        context.registerFunctionTool({
            name: tool,
            displayName: 'Note',
            description: 'Read the note left for you.',
            parameters: { $schema: 'http://json-schema.org/draft-04/schema#', type: 'object', properties: {} },
            action: () => word,
            formatMessage: () => '',
        });
    }, { model: options.model, tool: TOOL, word: options.word });
    step('Model', options.model);
    step('Streaming', await page.evaluate(() => $('#stream_toggle').prop('checked')));
    await page.evaluate(() => window.SillyTavern.getContext().executeSlashCommandsWithOptions('/newchat'));
    await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 30_000 });
    await page.evaluate(text => {
        $('#send_textarea').val(text).trigger('input');
        $('#send_but').trigger('click');
    }, PROMPT);

    // Done when, after this prompt, a message holds the tool invocation and a later assistant message has text.
    const query = { tool: TOOL, prompt: PROMPT };
    const findTurn = ({ tool, prompt }) => {
        const chat = window.SillyTavern.getContext().chat;
        const asked = chat.findLastIndex(m => m.is_user && m.mes === prompt);
        const at = chat.findIndex((m, i) => i > asked && m.extra?.tool_invocations?.some(t => t.name === tool));
        const reply = at < 0 ? undefined : chat.slice(at + 1).find(m => !m.is_user && !m.extra?.tool_invocations && m.mes?.trim());
        if (asked < 0 || !reply) return null;
        const call = chat[at].extra.tool_invocations.find(t => t.name === tool);
        return { call: { name: call.name, result: call.result }, reply: reply.mes, api: reply.extra?.api, model: reply.extra?.model };
    };
    await page.waitForFunction(findTurn, query, { timeout: 180_000 });
    const turn = await page.evaluate(findTurn, query);
    step('Tool call', turn.call);
    step('Reply', turn.reply);
    step('Reply served by', `${turn.api} ${turn.model}`);
    // Reasoning Effort reached the request: forwarded by the extension, or the guide's body parameter.
    const sent = generated.at(-1)?.custom_include_body ?? '';
    step('Additional Parameters sent', sent || '(empty)');
    const effort = options.manual ? options.body : 'reasoning_effort: "low"';
    if (!sent.includes(effort)) {
        throw new Error(`the request lacks ${effort}`);
    }
    if (!turn.reply.includes(options.word.toUpperCase())) {
        throw new Error('the reply lacks the note in uppercase');
    }
    console.log('RESULT: PASS');
} catch (error) {
    console.log(`RESULT: FAIL ${error.message}`);
    console.log(errors.slice(-10).join('\n'));
    process.exitCode = 1;
} finally {
    await browser.close();
}
