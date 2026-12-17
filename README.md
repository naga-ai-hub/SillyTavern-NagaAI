# NagaAI for SillyTavern

Adds **NagaAI** to SillyTavern's Chat Completion sources.

NagaAI is one API for chat models from many labs. With this extension, SillyTavern connects to it with only an API key: the endpoint, the model list and Reasoning Effort are already set up.

## Requirements

- SillyTavern 1.20.0 or newer.
- A NagaAI account and API key: <https://naga.ac/dashboard/api-keys>

## Install

1. In SillyTavern, open **Extensions > Install extension**.
2. Paste this repository's URL, `https://github.com/naga-ai-hub/SillyTavern-NagaAI`, and confirm.

## Connect

1. Open **API Connections** and set **API** to **Chat Completion**.
2. Under **Chat Completion Source**, pick **NagaAI** in the **Custom Providers** group.
3. Enter your API key, or pick one you saved before.
4. Click **Connect**, then choose a model.

## Good to know

- The model list shows only models that serve Chat Completions. NagaAI's image, speech and embedding models are left out, because SillyTavern's Custom source can't use them.
- **Reasoning Effort** in the sampler settings applies to every model that reasons. NagaAI sends the nearest level the model supports and drops the setting for a model that doesn't reason. **Auto** sends nothing, so the model uses its default. A `reasoning_effort` you set yourself in **Additional Parameters** wins.
- Tool calling works with **Enable function calling** on. Each model's accepted parameters are listed in [`GET /v1/models`](https://docs.naga.ac/get-started/models).
- Requests are billed at NagaAI's price for the model you pick. Your requests and costs are in the [dashboard](https://naga.ac/dashboard).

## Support

- Documentation: <https://docs.naga.ac/integrations/chat-apps/sillytavern>
- Help with this extension: <https://github.com/naga-ai-hub/SillyTavern-NagaAI/issues>
- Problems with SillyTavern itself belong in the [SillyTavern issue tracker](https://github.com/SillyTavern/SillyTavern/issues).

## Development

`npm test` runs the unit tests. `test/live-run.mjs` drives a real SillyTavern in a headless browser: it picks NagaAI, connects, loads the model list and runs a chat turn with a tool call (usage in its header).

## License

AGPL-3.0. This extension is based on the [SillyTavern provider extension example](https://github.com/SillyTavern/Extension-ProviderExample), which is AGPL-3.0.
