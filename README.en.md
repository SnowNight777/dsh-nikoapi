# NikoAPI for DeepSeek Harness

[简体中文](README.md) · **English**　|　[Website](https://nikoapi.xyz/) · [Model catalog](https://nikoapi.xyz/pricing) · [Report an issue](https://github.com/SnowNight777/dsh-nikoapi/issues)

## Foreword

This plugin exists to make the [NikoAPI](http://nikoapi.xyz) relay convenient to use. It is written by a member of the site's community group, as a labour of love — feedback and suggestions are welcome.

Questions about the API itself go to the group owner; the author only maintains and updates the plugin itself. If you want to be certain, review the code for safety before installing. Should a key leak or another security problem occur, the author is sincerely sorry but accepts no responsibility.

Site chat groups — click or scan to join:

[Official chat group](https://qm.qq.com/q/OsKxIZL9Ck) · [Official notice group](https://qm.qq.com/q/jArGMUFuKI)

<details>
<summary>QQ group codes</summary>

[![NikoAPI chat group QR code](./images/readme/qq-main.png)](https://qm.qq.com/q/OsKxIZL9Ck) [![NikoAPI announcements QR code](./images/readme/qq-notify.png)](https://qm.qq.com/q/jArGMUFuKI)

</details>

---

**v0.2.0 user guide** · Connect NikoAPI models to DeepSeek Harness (DSH), check channel health, compare group rates, and generate images or videos from a conversation. Chinese labels in the instructions match the screenshots.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./images/readme/overview-dark.png">
  <img src="./images/readme/overview-light.png" alt="NikoAPI overview before sign-in: connect from the banner and check the balance, registered Keys, models and default endpoint below it">
</picture>

[Quick start](#quick-start) · [Keys and endpoints](#keys-and-endpoints) · [Channels and prices](#channels-and-prices) · [Price history](#price-history) · [Alerts and costs](#alerts-and-costs) · [Images and video](#images-and-video) · [Troubleshooting](#troubleshooting)

## Quick start

**Just browsing?** Open 价格与费用 → 模型广场 (Prices → Model catalog). To use a model in a conversation, follow the three steps below. You do not need to run a collector or install a cost plugin.

### 1. Install and connect

In DSH, open **Plugins → Add plugin** and install the npm package [`dsh-nikoapi`](https://www.npmjs.com/package/dsh-nikoapi) (`dsh-nikoapi@0.2.0` for this release). Check that the plugin is enabled and follow the host's reload or restart instructions. Alternatively, select the extracted plugin directory containing `package.json` and keep it in place if installed as a local link. If the sidebar entry is hidden, use **Open console** or **Show in sidebar** on the plugin details page.

Sign in to NikoAPI and create a **management access token** under [Security & access](https://nikoapi.xyz/security). In the DSH sidebar, open **NikoAPI → Key 与模型 → 连接账号** (Keys and models → Connect account), paste the token, and choose 验证并连接 (Verify and connect). You can also start from 连接主站 in the overview banner.

> The management token authorizes account operations. A model Key authorizes model requests. DSH stores both in its local credential store. Do not put a model Key in the connection dialog, and never paste either credential into a chat or issue report.

**Choose scopes by task.** You do not need write access just to connect an existing Key.

- `api_key:read` — list Keys and read their details and group information.
- `api_key:reveal` — retrieve a selected Key when first connecting it or when its local credential is missing. The plugin saves the value in the DSH credential store.
- `profile:read` — view the account, balance and available account groups. An unavailable balance is not a zero balance.
- `api_key:write` — create, edit, regroup or delete Keys on the site. Editing also requires read access.

### 2. Choose which Keys to use locally

Open 管理全部 Key (Manage all Keys). Search by name or group, select enabled Keys, and check the group, multiplier and expiry. Choose **确认并更新模型列表** (Confirm and update model list). If you do not have a Key, create one on the [Keys page](https://nikoapi.xyz/keys).

![Select a Key, check its group multiplier and confirm to load its model list](./images/readme/keys.png)

### 3. Register models in DSH

Select the models under each Key, choose 预览接入变更 (Preview changes), review additions and removals, then choose **确认接入** (Confirm). **Loading the list only shows candidates. The final confirmation registers them in DSH.**

![Select models under one Key and preview changes in the lower right](./images/readme/models.png)

Switch to the new model in the DSH model picker by Key name or model ID. Registration does not change the current session's default model. The single expand/collapse button offers Collapse all when every visible group is open, otherwise Expand all. Clearing a search restores the original fold state.

## Keys and endpoints

**To stop using a Key on this machine, uncheck it and confirm.** The trash button permanently deletes it on the site after two confirmations. This affects every app using that Key and cannot be undone.

暂存并返回 (Stage and return) edits the draft only. Cancel discards unsubmitted edits. If a batch fails partway through, some operations may already have succeeded. Use 重新读取并核对主站状态 to reload the directory before retrying any remaining change.

<details>
<summary>How does a Key map to a provider?</summary>

Each Key with confirmed chat models maps to one provider, `nikoapi-<Key ID>`. Different Keys can expose the same model ID. All models on one Key share a protocol. Use separate Keys for incompatible protocols.

The plugin prefers common protocols in this order: `openai-responses`, `anthropic-messages`, `google-generative-ai`, `openai-completions`. Selecting a GPT chat model forces `openai-responses` for the whole route.

</details>

<details>
<summary>How do I choose different endpoints for chat, images and video?</summary>

Open 默认 API 线路 on the overview or **Settings → API 线路**. Test reachability, choose an endpoint for each use and select 应用线路 (Apply). The test checks a public status endpoint, not whether a particular model will work.

![Select endpoints separately and verify each custom destination](./images/readme/routes.png)

Use an HTTPS origin, optionally ending in `/v1`, without credentials or query parameters. **The selected destination receives the corresponding model Key, request and relevant media.** Only approve hosts you trust. The management token stays on the management site. Review migrated custom endpoints before use. Switching invalidates video estimates; in-flight tasks keep their original endpoint.

</details>

## Channels and prices

**Select a group before comparing prices.** Under 价格与费用 → 模型广场, search by model, provider, endpoint or tag. 全部分组 (All groups) shows each model's lowest available rate, not necessarily your Key's rate. Choose your group, check 标准 / 充值 (standard or recharge pricing) and compare the same units: `/1M`, `/1K`, per call or per second.

![Public catalog snapshot with group filter, price basis, units and model detail link](./images/readme/market.png)

Use 分组倍率 (Group multipliers) to compare groups and 渠道状态 (Channel status) for recent availability. Neither view is an account balance or a final bill.

<details>
<summary>Why do channel cards show only success rates?</summary>

Without authorization, or if full metrics are unavailable, the plugin tries the public summary. Open an authorized channel card for the last hour's first-token latency, success rate, cache hits and per-model details where reported. Missing samples do not count as failures. Viewing this page does not send paid test requests.

![Channel detail example showing success rate, cache hits, recent time buckets and model metrics](./images/readme/channel.png)

</details>

## Price history

Choose **总览 → 价格变化 → 30 天记录** (Overview → Price changes → 30-day history) or **价格与费用 → 变化记录** (Prices → History). In 模型单价, choose the group, model and component. Switch between **24 hours, 7 days and 30 days** and select a point to inspect its calculation. 全部记录 (All records) also includes model additions and removals, group changes and description edits.

### Why did the curve move without a price change?

In the example below, `deepseek-v4.1-flash` in `国模-海外自部署` had a base input rate of CNY 1 per million tokens and a group multiplier of 0.2. The time multiplier dropped from 2× to 1× at midday and returned to 2× in the afternoon. **Two scheduled switches changed the effective price without changing the base rate.**

![Public observations on 31 December 2026: the input rate moved from CNY 0.40 to 0.20 and back to 0.40 per million tokens](./images/readme/time-rate-en.png)

This chart illustrates a historical snapshot, not a live quote. Times show when the collector first observed each change, in Beijing time (UTC+8). Each point uses its own base rate, group multiplier and time multiplier, without personal discounts. Routine time switches do not trigger price-change alerts.

<details>
<summary>What do gaps, missing prices and stale snapshots mean?</summary>

![The hatched region indicates a collection gap, not a zero price](./images/readme/gap.png)

- **Selectable model, no curve:** the group lists the model, but the snapshot has no comparable quote. The history directory is not an entitlement list for your Key.
- **Gap or non-comparable period:** missing data is not filled with zeros. The plugin does not compare prices across a gap or unit change. The first observation does not invent 30 days of history.
- **Stale snapshot:** check 数据采集 (collection time), not just 上次同步 (last successful sync). A snapshot older than 45 minutes is flagged, even if it was just downloaded. Use 刷新历史 (Refresh history) or 重新读取 (Retry).

</details>

<details>
<summary>Where does public history come from? Can I use my own source?</summary>

The visible overview and history pages check roughly every five minutes. By default the plugin reads the public GitHub [price-data branch](https://github.com/SnowNight777/dsh-nikoapi/tree/price-data) anonymously. If a preferred HTTPS source is configured, it tries that server first, falls back to GitHub on failure and retains the last verified local cache if needed. Sources can update at different times. An older snapshot cannot overwrite a newer valid cache.

For a custom feed, set `NIKOAPI_HISTORY_ORIGIN` or the `primaryOrigin` property in `history.local.json` in the plugin root. Use an origin such as `https://prices.example.org`, with no trailing slash or path. The environment variable wins. Reload the plugin after changes. The server must offer a single generation of `metadata.json`, `groups.json`, `prices-30d.json` and `changes-30d.json` under `/nikoapi/`. The plugin checks timestamps and SHA-256 digests. History requests carry no management token, model Key or personal discount information. Do not enter this feed as a model endpoint.

</details>

## Alerts and costs

**The overview shows public events. The bell shows your notifications.** The overview lists up to three recent public changes, including models added to a group. The first sync establishes a baseline without replaying old events. Background notification checks run roughly every 30 minutes, independently of history checks and calculator refreshes.

Open **Settings → 价格与模型通知** to control scope, event types, badges and pop-ups. The default scope is connected groups. Enable 组内新增模型 to hear about new models, and choose 全部可见分组 to include all visible groups.

![Notification settings on the left and the searchable public and personal event list on the right](./images/readme/alerts.png)

### Cost integration

With `dsh-cost-meter` 1.9.78 or later, open 价格与费用 → 费用联动 (Prices → Cost link) to check automatic registration. No extra switch is required. Public prices and history work without the cost plugin. **Refer to the provider's bill for actual charges.**

<details>
<summary>Why are there fewer active calculators than confirmed models?</summary>

Only exact model IDs on enabled Keys with verified routes and valid rates qualify. Manual prices or other calculators take precedence. Check conflicts and pending counts, then use 手动刷新 (Refresh now) if needed. Rate refreshes default to 15 minutes and accept 1–1440 minutes; the screenshot shows a custom 30-minute interval.

![Cost link example with status, refresh interval and calculator coverage](./images/readme/cost.png)

The plugin tries to reuse or create a NikoAPI balance query. If billion-context assisted metering is on, it attempts to turn it off once when the cost service connects, to avoid substituting official USD prices during replay. History charts never recalculate posted bills.

</details>

## Images and video

Under 生成设置 (Generation), **select and save an enabled Key** separately for images and video, then choose the default models. Both use the same output folder, with `图片` and `视频` subfolders respectively. Use 刷新图片模型 or 刷新视频模型 to refresh a stale model list.

![Image defaults on the left and a video estimate with reference-order confirmation on the right; demonstration data](./images/readme/media.png)

**Images:** generate or edit in chat. For example: `Use NikoAPI to create a 1536x1024 watercolor landscape and save it to D:\Art` Calls may incur charges. A per-call price is a quote, not a receipt. Metered or unknown pricing does not mean free.

**Video:** use 生成设置 → 视频生成 or chat. Try `Estimate a five-second video of a sunset at sea. Do not submit it yet.` Check the cost and each reference's position and role before confirming. Changes to parameters, media or endpoints, or an expired quote, require a new estimate. Smart duration shows a reserve estimate.

<details>
<summary>Tool names, references and task history</summary>

- `nikoapi_image` requires `prompt`. Optional: `model`, `size`, `dir`, `referenceImage`. A reference image selects editing. `dir` overrides the output folder for one call; supported sizes depend on the model.
- `nikoapi_video_estimate` quotes without submitting. `nikoapi_video_submit` needs a matching, unexpired quote and explicit confirmation. With multiple references, confirm numbered filenames, order and roles as well.
- `nikoapi_video_status` and `nikoapi_video_result` query or download an existing local task by ID without submitting a new generation. Known tasks are monitored and downloaded automatically; monitoring resumes after a restart.

`referenceMode` accepts `none` (text), `start_end` (one or two images in first/last order) and `references`. Use `referenceImagePaths`, `referenceVideos` and `referenceAudioPaths` in that order, preserving order within each type. Supply absolute paths readable on the **DSH host**. Some non-HappyWan models also accept public HTTPS video URLs.

HappyWan takes local MP4/MOV video and MP3/WAV audio. `edit` and `extend` require exactly one source video. `edit` requires `ratio: adaptive` and `seconds: -1`. Duration, resolution, audio and watermark options depend on model capabilities.

**If the submission outcome is unknown, check the site before trying again.** Actual charges appear only when reported by the provider. Clearing finished tasks removes only completed or failed local records, not downloaded files, active tasks or tasks with unknown outcomes.

</details>

## Troubleshooting

- **Connected but cannot select a model:** check the Key's status, group and model restrictions. Refresh the list, preview and confirm. Catalog visibility does not grant access.
- **Unauthorized or expired token:** use Settings → 主站账号 → 更新凭据 (Update credentials) and check the requested scopes. Do not include tokens in reports.
- **`image_key_missing`:** check that the original Key is still valid, select and save an enabled Key under 生成设置 → 图片生成, then refresh image models.
- **Old UI or missing tools after an update:** check which plugin version is enabled. If module versions are out of sync, fully restart DSH and reload the page.

## Support and development

For plugin bugs, open a [GitHub issue](https://github.com/SnowNight777/dsh-nikoapi/issues) with DSH and plugin versions, steps, error text and a redacted screenshot. For account, quota or billing questions, contact the site team through the [groups in the foreword](#foreword).

<details>
<summary>Compatibility, build and tests</summary>

Requires Node.js ≥ 20 and no third-party runtime dependencies. The package declares DSH `>=0.2.2-rc.1 <0.3.0-0`, `>=0.3.0-0 <0.4.0-0` or `>=0.4.0-rc.1 <0.5.0-0`. For development, use Node.js 24 and run these commands in the full source directory:

```sh
npm run build
npm test
```

Edit `ui/`, not the generated `client.js`. The runtime package does not need a build. Screenshots show crops from the v0.2.0 client with anonymous or isolated test data. Values marked DEMO are not a real account or a live quote.

</details>

[MIT](./LICENSE) © SnowNight777 · See [asset sources and licensing](./ui/theme/SOURCES.md) for artwork, branding and third-party icons.
