    const React = require('react')
    const h = React.createElement
    const NS = 'nikoapi'
    const ENDPOINT = '/nikoapi/api'
    const zh = {
      nav: 'NikoAPI', title: 'NikoAPI', subtitle: '连接账号，按 Key 分组接入模型',
      tabKeys: 'Key 与分组', tabModels: '模型', tabCost: '费用联动', connected: '已连接', notConnected: '未连接',
      connection: '连接设置', reconnect: '更新凭据', tokenLabel: '管理访问令牌', tokenPlaceholder: '粘贴 NikoAPI 管理访问令牌',
      tokenHint: '需要 api_key:read 与 api_key:reveal；修改远端分组另需 api_key:write。凭据单向保存，不回显。',
      save: '保存', cancel: '取消', searchKeys: '搜索 Key 名称', refresh: '刷新', myKeys: '我的 Key', keyCount: '{count} 个 Key',
      hidden: '凭据已隐藏', unlimited: '不限 Key 额度', keyQuota: 'Key 剩余 {value} quota',
      keyCacheAt: '上次同步：{time}', keyCacheEmpty: '尚无 Key 缓存，点击刷新读取。',
      costAutomatic: '检测到 cost-meter 后自动联动；仅注册已确认且路由有效的模型。',
      costConflicts: '保留手工价格或其他计算器：{count}', costUnavailable: '等待有效费率或模型路由：{count}',
      waiting: '等待 cost-meter 或已确认模型', pending: '等待有效模型路由或费率', stale: '使用上次有效费率，刷新未完成',
      group: '分组', groupAuto: '自动分组', autoHint: '由服务端自动路由', inherit: '继承账号分组',
      searchGroups: '搜索分组…', noGroups: '没有匹配的分组', groupUnknown: '倍率未知', groupSelected: '当前分组',
      ratio: '{value}x', writeDenied: '缺少 api_key:write 权限，分组暂为只读。', groupSaved: '分组已保存，已自动刷新已确认模型费率。',
      groupHint: '选择分组会修改 NikoAPI 远端 Key；保存失败时保留原值。',
      selectedKeys: '已选 {count} 个 Key', preview: '确认', needKeys: '先到“Key 与分组”勾选 Key 并确认。',
      noKeys: '没有匹配的 Key', selectAll: '全选', clearAll: '取消全选',
      selectVisible: '全选当前结果', clearVisible: '取消当前结果', selectKey: '选择 Key：{name}',
      partialKeys: '{count} 个 Key 读取失败，请查看提示。', keyLimit: '最多选择 {count} 个 Key。',
      searchModels: '搜索模型或 Key 名称', modelCount: '{count} 个模型项', selectedModels: '已选 {count} 个模型项',
      noModels: '没有匹配的模型', loading: '加载中…', addModels: '配置模型列表', saveModels: '配置模型列表',
      confirmHint: '同名模型按 Key 分别接入；每个渠道使用对应 Key 与分组，不改变当前会话的默认模型。',
      priceTokens: '{currency} {input} / 百万输入 · {output} / 百万输出', priceCall: '{currency} {value} / 次',
      unknownPrice: '价格未知', dynamicPrice: 'NikoAPI 动态计价 · 按请求用量', zeroPrice: '按本地策略计价 · ¥0', reference: '参考价', priceUnknownReason: '缺少可准确转换的费率',
      registered: '已接入 {count} 个模型项', registrationFailed: '模型接入失败：{message}', saved: '已保存',
      unregistered: '尚未接入模型', registerAgain: '重新接入已保存模型', removeRegistration: '移除已接入模型',
      selected: '已选择', enabled: '已启用', disabled: '已禁用', expired: '已过期', exhausted: '已耗尽', unknown: '未知',
      failed: '操作失败：{message}', rateLimited: 'NikoAPI 请求已限流，请稍后再试。', rateLimitedKey: 'NikoAPI 对 Key #{keyId} 的请求已限流，请稍后再试。', rateLimitedWait: 'NikoAPI 请求已限流，请等待 {seconds} 秒后再试。', rateLimitedKeyWait: 'NikoAPI 对 Key #{keyId} 的请求已限流，请等待 {seconds} 秒后再试。', keyRequestNetwork: 'NikoAPI 网络请求失败：{message}', keyRequestNetworkKey: '读取 Key #{keyId} 时 NikoAPI 网络请求失败：{message}', keyRequestTimeout: 'NikoAPI 请求超时：{message}', keyRequestTimeoutKey: '读取 Key #{keyId} 时 NikoAPI 请求超时：{message}', keyConfirmPending: '正在确认 Key；如遇临时限流，会自动等待并重试。', removedKeysNotice: '已自动移除远端已删除或不可用的 Key：{keys}', failureDiagnostic: '诊断：{method} · {type} · {code}',
      unavailable: 'NikoAPI 服务暂不可用，请刷新或重启 DSH 后重试。',
      costPlugin: '费用插件', costReady: '已安装 · 服务可用', costMissing: '未启用或服务不可用',
      costMissingHint: 'dsh-cost-meter 尚不可用，无法建立联动。', costUnsupported: '费用插件缺少所需接口。',
      interval: '费率刷新间隔（分钟）', intervalHint: '自动刷新已确认模型的费率；Key 列表由刷新按钮更新。',
      costScope: '计算器只接管已确认且路由有效的精确模型；同步时保留手工价格，配置变更最迟在下次费率同步时识别。', costStatus: '当前状态',
      unbound: '未绑定', bound: '已绑定', boundPartial: '已绑定（部分模型费率未知）', paused: '联动已暂停', syncError: '同步失败',
      refreshCost: '手动刷新', saveSettings: '保存设置',
      tabImage: '生成设置', siteOrigin: '管理站点', siteHint: '管理令牌不会发送给自定义线路。', siteSaved: '连接设置已保存。', siteDefault: '默认值：{value}',
      imageKey: '生图 Key', imagePickKey: '选择一个 Key', imageNoKeys: '还没有 Key 目录：先连接管理令牌并在「Key 与分组」刷新。',
      imageModel: '生图模型', imageDir: '默认输出目录', imageDirPlaceholder: '例如 D:\\NikoAPI', commonOutputHint: '图片与视频共用此目录，分别保存在「图片」和「视频」子文件夹。', videoElapsedLabel: '生成耗时', videoEstimateLabel: '预估费用', videoActualLabel: '上游实际扣费', videoAutoDownloaded: '已自动下载', videoActualUnavailable: '上游未提供实扣金额', videoCompleteReport: '视频已生成并自动下载：{model}；耗时 {elapsed} 秒；预估 {estimate}；{actual}。',
      imageRefresh: '刷新列表', imageSaved: '生成设置已保存', imageNoModels: '这个 Key 当前没有可用的生图模型。',
      imageCacheAt: '模型列表读取于 {time}', imageNever: '尚未读取',
      imageHint: '模型名与价格只显示一次；列表、默认模型和读取时间会持久缓存。仅首次读取或手动刷新访问站点。生图与视频共用默认输出目录。',
      imagePerCall: '¥{price} / 次', imageMetered: '价格未知', imageDefault: '设为默认',
      videoSettings: '视频模型设置', videoKey: '视频 Key', videoModel: '默认视频模型', videoNoModels: '这个 Key 当前没有可用的视频模型。', videoRefresh: '刷新视频模型', videoHint: '视频模型与生图模型使用独立 Key；视频生成通过对话工具调用。', videoMode: '参考图方式', videoNone: '纯文本', videoStartEnd: '首帧 / 尾帧', videoRefs: '参考图（1–3 张）', videoPrompt: '视频描述', videoPromptHint: '描述视频内容；参考图会上传至当前站点。', videoSeconds: '时长（秒）', videoResolution: '分辨率', videoAspect: '画幅', videoLandscape: '横屏', videoPortrait: '竖屏', videoFiles: '选择参考图片', videoGenerate: '提交生成（可能产生费用）', videoTaskRefresh: '刷新任务', videoUnknownPrice: '价格未知', videoTasks: '任务记录', videoQueued: '排队中', videoInProgress: '生成中', videoCompleted: '已完成', videoFailed: '失败', videoUnknown: '结果未知（请勿自动重试）', videoDownload: '下载到视频目录', videoNoTasks: '暂无视频任务。', videoTaskId: '任务 ID', videoCreated: '提交于', videoProgress: '进度 {value}%', videoModeHint: '首尾帧支持 4/6 秒；参考图模式固定 8 秒。参考图会压缩到最长边 2048 px、每张不超过 1.5 MiB。', videoAutoDownload: '生成完成后自动下载到默认目录下的「视频」文件夹。', videoSubmitted: '视频任务已提交；可在下方查看进度。', videoImageCount: '此模式最多选择 {count} 张图片。', videoImagesReady: '已压缩 {count} 张参考图。', videoImageFailed: '参考图处理失败。', videoClearCompleted: '清理已结束任务', videoClearConfirmTitle: '确认清理已结束任务？', videoClearConfirmBody: '将仅移除已完成或失败的视频任务记录（{count} 条）；未完成及结果未知的任务会保留，已下载的视频文件不会删除。', videoClearConfirmAction: '确认清理', videoCleared: '已清理 {count} 条已结束任务记录。',
      imageModelsCached: '已恢复缓存的模型列表；不会自动重新读取。',
      versionMismatch: '插件正在更新，请重启 DSH 并刷新页面后重试。',
    }
    const en = {
      nav: 'NikoAPI', title: 'NikoAPI', subtitle: 'Connect an account and add models by key group',
      tabKeys: 'Keys and groups', tabModels: 'Models', tabCost: 'Cost link', connected: 'Connected', notConnected: 'Not connected',
      connection: 'Connection', reconnect: 'Update credential', tokenLabel: 'Management token', tokenPlaceholder: 'Paste a NikoAPI management token',
      tokenHint: 'Requires api_key:read and api_key:reveal. Changing a remote group also requires api_key:write. Credentials are write-only.',
      save: 'Save', cancel: 'Cancel', searchKeys: 'Search key names', refresh: 'Refresh', myKeys: 'My keys', keyCount: '{count} keys',
      hidden: 'Credential hidden', unlimited: 'Unlimited key quota', keyQuota: 'Key remaining: {value} quota',
      keyCacheAt: 'Last synchronized: {time}', keyCacheEmpty: 'No Key cache yet. Refresh to load it.',
      costAutomatic: 'Automatically linked when cost-meter is detected; only confirmed models with verified routes are registered.',
      costConflicts: 'Manual prices or other calculators preserved: {count}', costUnavailable: 'Waiting for a valid rate or model route: {count}',
      waiting: 'Waiting for cost-meter or confirmed models', pending: 'Waiting for a valid model route or rate', stale: 'Using last valid rates; refresh incomplete',
      group: 'Group', groupAuto: 'Auto group', autoHint: 'Routed automatically by the server', inherit: 'Inherit account group',
      searchGroups: 'Search groups…', noGroups: 'No matching groups', groupUnknown: 'Ratio unknown', groupSelected: 'Current group',
      ratio: '{value}x', writeDenied: 'api_key:write is missing; groups are read-only.', groupSaved: 'Group saved. Confirmed model rates were refreshed automatically.',
      groupHint: 'Choosing a group changes the remote NikoAPI key. Failure keeps the previous value.',
      selectedKeys: '{count} keys selected', preview: 'Confirm', needKeys: 'Select keys in Keys and groups, then confirm.',
      noKeys: 'No matching keys', selectAll: 'Select all', clearAll: 'Clear all',
      selectVisible: 'Select visible results', clearVisible: 'Clear visible results', selectKey: 'Select key: {name}',
      partialKeys: '{count} keys could not be read. See the details.', keyLimit: 'Select up to {count} keys.',
      searchModels: 'Search models or key names', modelCount: '{count} model entries', selectedModels: '{count} model entries selected',
      noModels: 'No matching models', loading: 'Loading…', addModels: 'Configure model list', saveModels: 'Configure model list',
      confirmHint: 'Matching model names stay separate per key. Each route uses that key and group; the current session default stays unchanged.',
      priceTokens: '{currency} {input} / M input · {output} / M output', priceCall: '{currency} {value} / call',
      unknownPrice: 'Price unknown', dynamicPrice: 'NikoAPI dynamic billing · per-request usage', zeroPrice: 'Local policy rate · ¥0', reference: 'Reference', priceUnknownReason: 'No accurately convertible rate',
      registered: '{count} model entries connected', registrationFailed: 'Model connection failed: {message}', saved: 'Saved',
      unregistered: 'No models connected yet', registerAgain: 'Reconnect saved models', removeRegistration: 'Remove connected models',
      selected: 'Selected', enabled: 'Enabled', disabled: 'Disabled', expired: 'Expired', exhausted: 'Exhausted', unknown: 'Unknown',
      failed: 'Failed: {message}', rateLimited: 'NikoAPI request was rate-limited. Try again later.', rateLimitedKey: 'NikoAPI request for Key #{keyId} was rate-limited. Try again later.', rateLimitedWait: 'NikoAPI request was rate-limited. Wait {seconds} seconds before trying again.', rateLimitedKeyWait: 'NikoAPI request for Key #{keyId} was rate-limited. Wait {seconds} seconds before trying again.', keyRequestNetwork: 'NikoAPI network request failed: {message}', keyRequestNetworkKey: 'NikoAPI request for Key #{keyId} failed: {message}', keyRequestTimeout: 'NikoAPI request timed out: {message}', keyRequestTimeoutKey: 'NikoAPI request for Key #{keyId} timed out: {message}', keyConfirmPending: 'Confirming Keys; temporary rate limits are waited out and retried automatically.', removedKeysNotice: 'Removed deleted or unavailable remote Keys: {keys}', failureDiagnostic: 'Diagnostic: {method} · {type} · {code}',
      unavailable: 'NikoAPI is unavailable. Refresh or restart DSH and try again.',
      costPlugin: 'Cost plugin', costReady: 'Installed · service available', costMissing: 'Not enabled or service unavailable',
      costMissingHint: 'dsh-cost-meter is unavailable; a link cannot be established.', costUnsupported: 'The cost plugin lacks the required API.',
      interval: 'Rate refresh interval (minutes)', intervalHint: 'Refreshes rates for confirmed models automatically. Use Refresh to update the Key directory.',
      costScope: 'Calculators cover confirmed models on exact routes; manual prices are preserved at sync checks and detected no later than the next rate sync.', costStatus: 'Current status',
      unbound: 'Not linked', bound: 'Linked', boundPartial: 'Linked (some rates are unknown)', paused: 'Link paused', syncError: 'Sync failed',
      refreshCost: 'Refresh now', saveSettings: 'Save settings',
      tabImage: 'Generation settings', siteOrigin: 'Management origin', siteHint: 'Custom model endpoints never receive the management token.', siteSaved: 'Connection settings saved.', siteDefault: 'Default: {value}',
      imageKey: 'Image key', imagePickKey: 'Pick a key', imageNoKeys: 'No key directory yet: connect a management token and refresh under "Keys and groups".',
      imageModel: 'Image models', imageDir: 'Default output folder', imageDirPlaceholder: 'e.g. D:\\NikoAPI', commonOutputHint: 'Images and videos share this folder, saved under separate Images and Videos subfolders.', videoElapsedLabel: 'Generation time', videoEstimateLabel: 'Estimated cost', videoActualLabel: 'Upstream actual charge', videoAutoDownloaded: 'Downloaded automatically', videoActualUnavailable: 'The site did not provide an actual charge', videoCompleteReport: 'Video generated and downloaded: {model}; elapsed {elapsed}s; estimate {estimate}; {actual}.',
      imageRefresh: 'Refresh list', imageSaved: 'Generation settings saved', imageNoModels: 'This key exposes no image model right now.',
      imageCacheAt: 'Model list read at {time}', imageNever: 'not read yet',
      imageHint: 'Model names and prices appear only once; the list, default model, and read time are cached. The site is contacted only on first load or manual refresh. Image and video share the output folder.',
      imagePerCall: '¥{price} / image', imageMetered: 'Price unknown', imageDefault: 'Set as default',
      videoSettings: 'Video model settings', videoKey: 'Video key', videoModel: 'Default video model', videoNoModels: 'This key exposes no video model right now.', videoRefresh: 'Refresh video models', videoHint: 'Video uses a separate Key from image generation; submit video generation through the conversation tool.', videoMode: 'Reference mode', videoNone: 'Text only', videoStartEnd: 'Start / end frame', videoRefs: 'Reference images (1–3)', videoPrompt: 'Video prompt', videoPromptHint: 'Describe the clip; reference images are uploaded to the current site.', videoSeconds: 'Duration (seconds)', videoResolution: 'Resolution', videoAspect: 'Aspect', videoLandscape: 'Landscape', videoPortrait: 'Portrait', videoFiles: 'Choose reference images', videoGenerate: 'Submit generation (may incur charges)', videoTaskRefresh: 'Refresh tasks', videoUnknownPrice: 'Price unknown', videoTasks: 'Tasks', videoQueued: 'Queued', videoInProgress: 'Generating', videoCompleted: 'Completed', videoFailed: 'Failed', videoUnknown: 'Outcome unknown (do not auto-retry)', videoDownload: 'Download to Videos folder', videoNoTasks: 'No video tasks yet.', videoTaskId: 'Task ID', videoCreated: 'Submitted', videoProgress: 'Progress {value}%', videoModeHint: 'Start/end frames support 4/6 seconds; reference-image mode is fixed at 8 seconds. Images are reduced to a 2048 px longest edge and 1.5 MiB each.', videoAutoDownload: 'Completed clips are downloaded to the Videos folder under the default output directory.', videoSubmitted: 'Video task submitted. Track progress below.', videoImageCount: 'This mode accepts at most {count} images.', videoImagesReady: 'Compressed {count} reference images.', videoImageFailed: 'Reference image processing failed.', videoClearCompleted: 'Clear terminal tasks', videoClearConfirmTitle: 'Clear terminal video tasks?', videoClearConfirmBody: 'Only completed or failed task records ({count}) will be removed. Active and unknown-outcome tasks stay; downloaded video files will not be deleted.', videoClearConfirmAction: 'Clear completed', videoCleared: 'Cleared {count} completed task records.',
      imageModelsCached: 'Restored the cached model list; it will not be refreshed automatically.',
      versionMismatch: 'Plugin update in progress. Restart DSH and refresh this page.',
    }
    let translate = (key, values = {}) => {
      const dictionary = document.documentElement.lang.toLowerCase().startsWith('zh') ? zh : en
      return (dictionary[key] ?? key).replace(/\{(\w+)\}/g, (_, field) => String(values[field] ?? ''))
    }
    const t = (key, values) => translate(key, values)
    const CSS = `
.nk-root{container-type:inline-size;display:flex;flex-direction:column;gap:14px;min-width:0;max-width:100%;font-size:14px;color:var(--dsw-alias-label-primary)}
.nk-root *{box-sizing:border-box}.nk-root button,.nk-root input{font:inherit}.nk-root button{cursor:pointer}.nk-root button:disabled{cursor:not-allowed;opacity:.55}
.nk-root button:focus-visible,.nk-root input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.nk-title{font-size:20px;font-weight:600;line-height:28px}.nk-muted{font-size:13px;line-height:1.55;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}.nk-note{font-size:12px;line-height:1.6;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}.nk-strong{font-weight:600;overflow-wrap:anywhere;min-width:0}
.nk-tabs{display:flex;border-bottom:1px solid var(--dsw-alias-border-l1);gap:4px}.nk-tab{flex:1;min-width:0;min-height:44px;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);padding:8px 4px;overflow-wrap:anywhere}.nk-tab[aria-selected=true]{border-bottom-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.nk-stack{display:flex;flex-direction:column;gap:12px;min-width:0}.nk-row{display:flex;align-items:center;gap:10px;min-width:0;flex-wrap:wrap}.nk-grow{flex:1 1 160px;min-width:0}.nk-card{display:flex;flex-direction:column;gap:10px;padding:12px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-2);min-width:0}
.nk-input{min-width:0;width:100%;min-height:44px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:inherit}.nk-search{flex:1 1 160px}
.nk-btn{min-width:0;min-height:44px;padding:8px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:inherit;overflow-wrap:anywhere}.nk-btn:hover:not(:disabled),.nk-tab:hover{background:var(--dsw-alias-interactive-bg-hover)}.nk-btn[data-primary=true]{background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-on-color);border-color:transparent}
.nk-foot{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;border-top:1px solid var(--dsw-alias-border-l1);padding-top:12px;min-width:0}.nk-foot .nk-btn{max-width:100%}
.nk-list{display:flex;flex-direction:column;gap:8px;min-width:0;max-height:440px;overflow:auto;padding:2px}.nk-key{display:flex;flex:0 0 auto;align-items:flex-start;gap:8px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;padding:12px;min-width:0}.nk-key[data-selected=true]{border-color:var(--dsw-alias-brand-primary)}.nk-key-body{flex:1;min-width:0;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:8px 12px}.nk-key-body>.nk-row{grid-column:1/-1}.nk-key-body>.nk-note{align-self:center}.nk-key-body>.nk-picker{grid-column:2}
.nk-check{display:inline-flex;align-items:center;gap:6px;min-height:44px;min-width:44px;flex:none;cursor:pointer}.nk-check input{width:18px;height:18px;margin:0;accent-color:var(--dsw-alias-brand-primary)}.nk-key>.nk-check{justify-content:center;min-width:32px}.nk-check-text{overflow-wrap:anywhere;min-width:0}.nk-model{display:flex;align-items:flex-start;gap:8px;padding:8px 0;border-top:1px solid var(--dsw-alias-border-l1);min-width:0}.nk-model .nk-check{align-items:flex-start;width:100%}.nk-model .nk-check input{margin-top:3px;flex:none}.nk-model-body{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1}.nk-catalogue-row{display:flex;align-items:center;gap:12px;min-width:0;flex-wrap:nowrap;padding:10px 8px;border-bottom:1px solid var(--dsw-alias-border-l1)}.nk-catalogue-name{flex:1;min-width:0;color:var(--dsw-alias-label-primary);font-weight:600;overflow-wrap:anywhere}.nk-catalogue-price{flex:none;min-width:110px;text-align:right;color:var(--dsw-alias-label-tertiary);font-size:13px;white-space:nowrap}.nk-model-picker{position:relative;min-width:0;width:100%}.nk-model-picker-trigger{display:flex;align-items:center;gap:12px;text-align:left;cursor:pointer}.nk-model-picker-trigger>.nk-catalogue-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.nk-picker-chevron{color:var(--dsw-alias-label-tertiary);margin-left:2px}.nk-model-picker-menu{position:absolute;z-index:20;top:calc(100% + 4px);left:0;right:0;max-height:280px;overflow:auto;background:var(--dsw-alias-surface-primary,#fff);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.16);padding:4px}.nk-model-picker-option{display:flex;align-items:center;gap:12px;width:100%;min-height:44px;padding:9px 10px;border:0;border-bottom:1px solid var(--dsw-alias-border-l1);background:transparent;text-align:left;cursor:pointer}.nk-model-picker-option:last-child{border-bottom:0}.nk-model-picker-option:hover,.nk-model-picker-option[aria-selected=true]{background:var(--dsw-alias-surface-secondary,#f3f4f6)}.nk-model-picker-empty{padding:12px}
.nk-badge{flex:none;border-radius:6px;padding:2px 7px;font-size:12px;line-height:20px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-interactive-bg-hover)}.nk-ok{color:var(--dsw-alias-state-success-primary)}.nk-warn{color:var(--dsw-alias-state-warning-primary)}.nk-error{color:var(--dsw-alias-state-error-primary);overflow-wrap:anywhere;font-size:13px;line-height:1.6}.nk-success{color:var(--dsw-alias-label-primary);overflow-wrap:anywhere;font-size:13px}
.nk-picker{display:flex;flex-direction:column;gap:6px;min-width:0;width:100%}.nk-group-trigger{display:flex;align-items:center;gap:8px;justify-content:space-between;text-align:left;width:100%;border:1px solid var(--dsw-alias-border-l2)}.nk-group-label{min-width:0;overflow-wrap:anywhere;flex:1}.nk-group-panel{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:6px;background:var(--dsw-alias-bg-layer-2);box-shadow:var(--dsw-elevation-prominent);min-width:0}.nk-group-options{display:flex;flex-direction:column;max-height:250px;overflow-y:auto;min-width:0;overscroll-behavior:contain}.nk-group-option{display:flex;gap:10px;align-items:flex-start;width:100%;min-height:64px;padding:12px 10px;border:0;border-radius:7px;text-align:left;background:transparent;color:inherit}.nk-group-option:hover,.nk-group-option[aria-selected=true]{background:var(--dsw-alias-interactive-bg-hover)}.nk-group-copy{flex:1;min-width:0}.nk-group-name{display:block;font-weight:500;overflow-wrap:anywhere;line-height:22px}.nk-group-desc{display:block;font-size:13px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;white-space:pre-wrap;line-height:20px}.nk-ratio{display:inline-flex;align-items:center;justify-content:center;flex:none;align-self:flex-start;padding:0 7px;line-height:20px;border:1px solid var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);border-radius:999px;font-size:12px;white-space:nowrap}.nk-group-options .nk-ratio{margin-top:2px}
.nk-modal-backdrop{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:20px;background:rgba(0,0,0,.45)}.nk-modal{width:min(480px,100%);padding:20px;border-radius:12px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1,#fff);box-shadow:0 16px 48px rgba(0,0,0,.28)}.nk-modal-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:18px}@container (max-width:480px){.nk-list{gap:10px}.nk-key{gap:8px;padding:10px}.nk-key-body{display:flex;flex-direction:column;gap:10px}.nk-group-trigger{min-height:44px}}
@container (max-width:360px){.nk-foot{align-items:stretch}.nk-foot>.nk-btn{width:100%}.nk-key{padding:8px;gap:8px}.nk-card{padding:10px}.nk-key .nk-grow{flex-basis:130px}.nk-key-body{gap:10px}}
`
    async function call(method, params = {}, signal) {
      let result
      try {
        const response = await fetch(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method, params }), credentials: 'same-origin', signal })
        result = await response.json()
      } catch (error) { if (error?.name === 'AbortError') throw error; throw new Error(t('unavailable')) }
      if (result?.ok === true) return result.data
      const error = new Error(result?.error?.message ?? t('unavailable'))
      error.code = result?.error?.code
      if (Number.isSafeInteger(result?.error?.retryAfterSeconds) && result.error.retryAfterSeconds > 0) error.retryAfterSeconds = result.error.retryAfterSeconds
      if (Number.isSafeInteger(result?.error?.keyId) && result.error.keyId > 0) error.keyId = result.error.keyId
      const diagnostic = result?.error?.diagnostic
      if (typeof diagnostic?.method === 'string' && /^[a-z][A-Za-z0-9]{0,39}$/.test(diagnostic.method)
        && typeof diagnostic.errorType === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,39}$/.test(diagnostic.errorType)
        && typeof diagnostic.errorCode === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(diagnostic.errorCode)) {
        error.diagnostic = { method: diagnostic.method, type: diagnostic.errorType, code: diagnostic.errorCode }
      }
      throw error
    }
    const badge = text => h('span', { className: 'nk-badge' }, text)
    const btn = (text, props = {}) => h('button', { type: 'button', className: 'nk-btn', ...props }, text)
    const pairId = (keyId, modelId) => JSON.stringify([keyId, modelId])
    const isSelectable = key => key.status === 'enabled'
    const groupTitle = (id, groups) => id === 'auto' ? t('groupAuto') : groups.find(group => group.id === id)?.id ?? (id || t('inherit'))
    const priceText = price => price?.kind === 'perMillion'
      ? `${price.reference ? `${t('reference')} · ` : ''}${t('priceTokens', { currency: price.currency, input: price.input, output: price.output })}`
      : price?.kind === 'perCall' ? `${price.reference ? `${t('reference')} · ` : ''}${t('priceCall', { currency: price.currency, value: price.perCall })}`
        : price?.kind === 'nikoExpression' ? `${price.reference ? `${t('reference')} · ` : ''}${t('dynamicPrice')}`
          : price?.kind === 'nikoZero' ? t('zeroPrice') : t('unknownPrice')

    function SelectCheckbox({ checked, mixed = false, children, ...props }) {
      const ref = React.useRef(null)
      React.useEffect(() => { if (ref.current) ref.current.indeterminate = mixed }, [mixed])
      return h('label', { className: 'nk-check' }, h('input', { ...props, ref, type: 'checkbox', checked, 'aria-checked': mixed ? 'mixed' : checked }), children ? h('span', { className: 'nk-check-text' }, children) : null)
    }
