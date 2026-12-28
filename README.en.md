# dsh-nikoapi

**English** · [简体中文](README.md)

![npm version](https://img.shields.io/npm/v/dsh-nikoapi) ![license](https://img.shields.io/npm/l/dsh-nikoapi)

## Foreword

This plugin exists to make the [NikoAPI](http://nikoapi.xyz) relay convenient to use. It is written by a member of the site's community group, as a labour of love — feedback and suggestions are welcome.

Questions about the API itself go to the group owner; the author only maintains and updates the plugin itself. If you want to be certain, review the code for safety before installing. Should a key leak or another security problem occur, the author is sincerely sorry but accepts no responsibility.

Site chat groups — click or scan to join:

[Official chat group](https://qm.qq.com/q/OsKxIZL9Ck)

![Chat group QR code](./images/qrcode_main.jpg)

[Official notice group](https://qm.qq.com/q/jArGMUFuKI)

![Notice group QR code](./images/qrcode_notify.jpg)

Connect NikoAPI model Keys to DeepSeek Harness: pick Keys and models in Settings, press **Confirm**, and the models appear in DSH's model picker. With `dsh-cost-meter` installed, price calculators register automatically.

|                      |                                              |
| -------------------- | -------------------------------------------- |
| DSH version          | `>=0.2.2-rc.1 <0.3.0-0` or `>=0.3.0-0 <0.4.0-0` or `>=0.4.0-rc.1 <0.5.0-0` (includes `0.3.0-rc.2`, `0.4.0-rc.1`) |
| Node.js              | `>= 20`                                      |
| Runtime dependencies | none (Node built-ins and DSH Host APIs only) |
| License              | MIT                                          |

## Install

**Option 1 (recommended):** install the package `dsh-nikoapi` through DSH's plugin manager, then confirm the plugin row is enabled.

**Option 2:** add the dependency to your profile's `package.json`, reinstall, and restart DSH:

```json
{ "dependencies": { "dsh-nikoapi": "^0.1.0" } }
```

Restart DSH after installing; once **NikoAPI** appears in Settings, the install worked.

> A local `link:` install bypasses the `files` whitelist (everything in the directory is linked), so only an install **from npm** actually proves the packed file list is complete.

> The site address defaults to `https://nikoapi.xyz`; a self-hosted relay can change `baseUrl` in the plugin config.

## Quick start

1. Register and sign in on the main site.
2. After signing in, create an access token in the console under [Security & access](https://nikoapi.xyz/security). The recommended permission set lets the plugin use all of its features.
3. **DSH → Settings → NikoAPI → Connection**: paste the **management token** and press **Save**.
4. **Keys and groups** tab: press **Refresh** to load the remote Key directory. Only an explicit refresh goes to the network; otherwise the last synchronized cache is shown.
5. Select the model Keys to add, then press **Confirm**.
6. **Models** tab: preview the models available on the selected Keys, select them, and press **Confirm** again. The plugin reads back the credential, site address, capabilities, and exact model IDs before it creates one route per Key.

## One Key, one Provider

- Each Key gets exactly one route, with the stable ID `nikoapi-<Key ID>`. A Key is never split into multiple Providers.
- Protocols are aggregated per group, in priority order: `openai-responses` → `anthropic-messages` → `google-generative-ai` → `openai-completions`.
- Explicit GPT model IDs always use `openai-responses`, even when the site omits that declaration. This is the only model-ID protocol override.
- Every confirmed model on a Key shares that single protocol, so **keep mixed selections within what that protocol supports**.
- Models with the same ID are added per Key; each channel uses its own Key and group, and the current session's default model is never changed.

## Token permissions

Recommended token permissions:

![Token permissions](./images/key_permissions.png)

Without `api_key:write` the group picker is read-only; everything else still works.

## Cost link

The plugin is linked with the `dsh-cost-meter` cost plugin, providing accurate accounting of site prices and balance queries.

Active automatically when `dsh-cost-meter` 1.9.78 or later is present; no checkbox needed. Without cost-meter the plugin still works, just without prices.

- Calculators are registered only for confirmed, enabled **exact** models whose routes passed verification.
- Model refreshes and the scheduled rate refresh both update rates; the Key directory is not reloaded by them and updates only through **Refresh**.
- The **Cost link** tab sets the rate-refresh interval (15 minutes by default) and offers **Refresh now**.
- When cost-meter is detected and its "billion-context assisted metering" switch is on, the plugin turns it off once (at most once per start; turning it back on later is not overridden). Reason: with that switch on, cost-meter replays skip the plugin's stored CNY quotes and fall back to official USD prices, so per-turn details no longer match.
- Beyond that, the plugin never modifies cost-meter's price configuration, balances, or recorded ledger entries.

## Image generation

The plugin ships a native tool, `nikoapi_image`, so images can be generated straight from the conversation — no terminal, no extra script. The image Key is separate from the model Keys and lives only in DSH's local credential store.

### First-time setup

1. Open **Settings → NikoAPI → Image generation**.
2. Enter a Key under **Image Key** and click **Save**. It can be a Key already selected under Keys and groups, or any Key in the directory; only the last four characters are echoed back.
3. Pick a model under **Default model**. The list is the intersection of that Key's `/v1/models` and the site price table — image-capable models only — cached for 15 minutes and refreshable at any time.
4. Set an output folder under **Default folder**, for example `D:\images`. A missing folder is created; if that fails, the call reports an error instead of quietly writing somewhere else.

Once that is done, one sentence in the conversation is enough.

### How to use

- **Shortest** (all defaults): `Generate a cyberpunk cat and save it to D:\tmp`
- **Different model**: `Generate a poster with seedream-4.0`
- **Different size**: `Generate a 1536x1024 landscape`
- **Image to image**: `Restyle the image at E:\ref.png the same way, 1536x1024`

`model`, `size`, `dir` and `referenceImage` are all optional: without `model` the configured default is used, without `size` the site default applies, and without `dir` the default folder is used — a one-off folder only affects that call. Only `prompt` is required.

### Parameters

| Parameter | Required | Meaning |
| --- | --- | --- |
| `prompt` | yes | What the picture should show |
| `model` | no | Model for this call only; the default is used otherwise |
| `size` | no | Passed through to the site unchanged — the plugin imposes no limits; defaults to `auto` |
| `dir` | no | Output folder for this call, overriding the default; a relative path resolves against the workspace |
| `referenceImage` | no | Path to a reference image; switches to the edit endpoint |

### Size and payload

The plugin caps neither image dimensions nor download size. What can be generated, and which aspect ratios are supported, is entirely up to the site and the model; the size value is forwarded untouched.

Image URLs may point at public CDN hosts that change. Before downloading, the plugin verifies that every resolved address is public, that the URL uses HTTPS on port 443, and that no redirect is followed; it then connects to the address it verified.

### Price

- Per-call models show NikoAPI's actual CNY price, group multiplier included.
- Metered models show "metered" instead of an invented number.

Every completed call reports the model used, the real cost of that image, and where it was written.

## Video generation

Video generation is available through conversation tools; tasks are not submitted directly from Settings. Before the first use, choose a separate video Key and default model under **Settings → NikoAPI → Video generation**. Images and videos share the default output folder and are saved in its `Images` and `Videos` subfolders.

### How to use

Describe the video in the conversation. The tool first shows an estimate based on the model, resolution, duration and Key group; it submits only after you confirm the cost. Finished videos are downloaded automatically and the plugin reports elapsed time; the actual charge is shown only when the site returns it.

### Reference media

Whether reference images, reference videos and reference audio are supported depends on the current model's capabilities. The available media types, formats, counts, sizes and duration limits follow the model capability profile and the site's limits; unsupported media is rejected rather than silently skipped. Pass absolute paths to local files; some models also accept public HTTPS URLs for reference videos.

| Parameter | Purpose |
| --- | --- |
| `referenceImagePaths` | Reference images |
| `referenceVideos` | Reference videos |
| `referenceAudioPaths` | Reference audio (only on models that support it) |
| `referenceMode` | `none`, `start_end`, `references`; models that support editing or extension also accept `edit` and `extend` |

- `none`: no reference media.
- `start_end`: one or two images used as the first and last frames; cannot be combined with reference video or audio.
- `references`: pass image, video and/or audio references supported by the model. Multiple files keep their input order, which must be confirmed before submission.
- `edit` / `extend`: on models that support them, pass one source video in `referenceVideos`, with optional image or audio references the model accepts; `edit` uses `ratio: "adaptive"` and smart duration (`seconds: -1`).

Some models expose additional options such as `ratio`, `generateAudio`, `watermark` and smart duration (`seconds: -1`); the available durations, resolutions and billing rules depend on the model.

### Task history

**Video generation** in Settings shows task status, errors, cost estimates and downloaded files. Known tasks are polled automatically and downloaded when finished; monitoring resumes after a plugin restart. Tasks with an unknown submission outcome and no upstream task ID are never retried automatically, to avoid duplicate submissions.

**Clear finished tasks** removes only completed or failed records and asks for confirmation first; active and unknown-outcome records are kept. Clearing records does not delete videos already downloaded.

## Credentials and privacy

- The management token and model Keys live in DSH's local credential store and are written one way; the UI never echoes them.
- Apart from the NikoAPI site itself, the plugin sends data nowhere.

## Troubleshooting

- **Keys and groups shows "Not connected"**: the token was not saved or has expired. Use **Update credential** to re-enter it.
- **"The plugin is updating; restart DSH and refresh the page"**: module generations differ after an upgrade. Restart DSH.
- **"The service is temporarily unavailable"**: refresh the page or restart DSH, then retry.
- **No prices**: `dsh-cost-meter` 1.9.78+ is missing, or the model is not confirmed or its route failed verification.
- **No `nikoapi_image` tool in the conversation**: restart DSH completely and confirm the plugin row is enabled. The tool is registered when the plugin loads; a hot reload does not register it again.
- **`image_key_missing`**: no image Key has been chosen under Image generation, or the chosen Key was deleted on the site; pick one in settings.

## Development

```bash
npm test   # uses a local mock site and never reaches the network
```

## Feedback and suggestions

- Repository: <https://github.com/SnowNight777/dsh-nikoapi>
- Issues: <https://github.com/SnowNight777/dsh-nikoapi/issues>

## License

MIT © SnowNight777
