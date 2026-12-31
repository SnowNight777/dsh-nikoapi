/* NikoAPI v0.2.0 media & billing (ui/media.js)
 * Spliced into the dsh-nikoapi client factory by scripts/build.mjs.
 * Shared factory helpers (React, h, ic, call, run, setInfo, setNotice) come from shared.js/widgets.js.
 * This module never touches the management token or site settings; generation always runs on the
 * Host's image/video lines (info.lines.image / info.lines.video) and old tasks keep task.site. */
const NK_MEDIA_TEXT = Object.freeze({
  zh: Object.freeze({
    generationMode: '生成类型', imageStudio: '图片生成', videoStudio: '视频生成', studioArtAlt: '伊蕾娜的工坊',
    imageSettings: '图片生成设置', videoSettings: '视频生成设置', videoCreate: '视频生成', videoTasks: '任务记录',
    enabledOnly: '仅已启用 Key', imageKey: '生图 Key', videoKey: '视频 Key', pickKey: '选择一个已启用的 Key',
    noEnabledKeys: '还没有已启用的 Key。请先在「Key 与模型」接入 Key。',
    enabledKeyHint: '生成设置只引用已启用 Key 的可用模型；同名模型按 Key 区分。',
    imageModel: '默认图片模型', videoModel: '默认视频模型', refreshImage: '刷新图片模型', refreshVideo: '刷新视频模型',
    save: '保存', saved: '已保存', imageSaved: '图片生成设置已保存', videoSaved: '视频生成设置已保存', dirSaved: '保存目录已保存',
    imageNoModels: '这个 Key 当前没有可用的图片模型。', videoNoModels: '这个 Key 当前没有可用的视频模型。',
    modelPickerEmpty: '暂无可选模型', pickModel: '选择模型', never: '尚未读取', cacheAt: '模型列表读取于 {time}',
    priceUnknown: '价格未知', imagePerCall: '¥{price} / 次', imageMetered: '价格未知',
    line: '当前线路', noLine: '跟随默认线路', lineImageHint: '图片生成调用此线路；管理令牌只用于管理站点，不会随生成请求发送。', lineVideoHint: '视频生成调用此线路；旧任务沿用提交时的线路，切换线路不会重复提交。',
    lineNote: '线路在设置中统一管理；这里只显示实际调用地址。',
    outputDir: '保存目录', outputDirPlaceholder: '例如 D:\\NikoAPI', outputHint: '图片保存在此目录下的「图片」子文件夹，视频保存在「视频」子文件夹。',
    imageHint: '图片生成与编辑、尺寸由对话工具执行，沿用默认模型与保存目录。模型列表首次读取或手动刷新时才访问站点。',
    videoHint: '视频生成使用独立的视频 Key 与默认模型；参考素材由 DSH 主机按绝对路径读取，不经过浏览器上传。',
    videoPrompt: '视频描述', videoPromptPlaceholder: '描述视频内容（1–4000 字）', videoPromptAria: '视频描述',
    referenceMode: '参考模式', modeNone: '纯文本', modeStartEnd: '首帧 / 尾帧', modeRefs: '参考素材', modeEdit: '视频编辑（HappyWan）', modeExtend: '视频延长（HappyWan）',
    seconds: '时长（秒）', smartDuration: '智能时长（-1）', secondsValue: '{value} 秒', resolution: '分辨率', aspect: '画幅', landscape: '横屏', portrait: '竖屏', ratio: '画幅比例', ratioAdaptive: '自适应',
    generateAudio: '生成音频', watermark: '添加水印', happyWanHint: 'HappyWan 专用参数只对 HappyWan 发送；其他模型不会收到 ratio、generateAudio、watermark 或参考音频。',
    imagePaths: '参考图路径', videoPaths: '参考视频路径', audioPaths: '参考音频路径',
    imagePathsHint: '每行一个 DSH 主机上的绝对路径，按输入顺序生效；可直接粘贴本机路径。',
    imagePathsStartEndHint: '首尾帧模式：每行一个绝对路径，第 1 行为首帧，第 2 行为尾帧；同类型内可用上移/下移调整。',
    videoPathsHintHw: '每行一个 HappyWan 源视频/参考视频在 DSH 主机上的绝对路径（MP4/MOV）；不支持 URL。',
    videoPathsHintNative: '每行一个 DSH 主机绝对路径（MP4/MOV）或公开 HTTPS URL。',
    audioPathsHint: '仅 HappyWan 支持；每行一个 DSH 主机绝对路径（MP3/WAV）。',
    editHint: '编辑/延长必须填写 1 个源视频路径；编辑模式比例固定为自适应、时长固定为智能时长。',
    imagePathsPlaceholder: 'D:\\素材\\first.png\nD:\\素材\\last.png', videoPathsPlaceholderHw: 'D:\\素材\\clip.mp4', videoPathsPlaceholderNative: 'D:\\素材\\clip.mp4 或 https://example.com/clip.mp4', audioPathsPlaceholder: 'D:\\素材\\voice.mp3',
    moveUp: '上移', moveDown: '下移', remove: '移除', firstFrame: '首帧', lastFrame: '尾帧', imageN: '图{n}', videoN: '视频{n}', audioN: '音频{n}', roleImage: '参考图片', roleVideo: '参考视频', roleAudio: '参考音频',
    orderTitle: '素材顺序', orderNote: '提交顺序固定为图片 → 视频 → 音频；同类型内按输入顺序，可用上移/下移调整。',
    pathInvalidImage: '第 {line} 行不是 DSH 主机上的绝对路径：{value}', pathInvalidVideoHw: '第 {line} 行不是 HappyWan 可用的 DSH 主机绝对路径：{value}', pathInvalidVideoNative: '第 {line} 行必须是 DSH 主机绝对路径或公开 HTTPS URL：{value}', pathInvalidAudio: '第 {line} 行不是 DSH 主机上的绝对路径：{value}',
    promptRequired: '请填写视频描述。', promptTooLong: '视频描述不能超过 4000 字。', invalidMode: '当前模型不支持所选的参考模式，请重新选择。', chooseVideoKey: '请选择一个已启用的视频 Key 并保存。', saveKeyFirst: '视频 Key 已更改但尚未保存，请先保存再预估提交。', keyNotEnabled: '当前视频 Key 不是已启用状态，请重新选择已启用的 Key 并保存。',
    needStartEndImages: '首尾帧模式需要 1–2 张参考图路径。', needAnyMedia: '参考素材模式至少需要一个参考图、参考视频或参考音频路径。', needAnyImageOrVideo: '参考素材模式至少需要一个参考图或参考视频路径。', needSourceVideo: '视频编辑/延长必须填写 1 个源视频路径。', onlyOneSourceVideo: '视频编辑/延长只能填写 1 个源视频路径。', tooManyStartEnd: '首尾帧模式最多只能填写 2 张参考图路径。',
    estimateAction: '预估费用', reestimate: '重新预估', estimating: '正在预估…', submitting: '正在提交…', estimatingHint: '先预估，核对费用与素材顺序后再明确确认；预估不会发起生成或扣费。', estimateReady: '报价已生成，请核对费用与素材顺序后明确确认。', estimateMissing: '服务未返回有效报价，请重新预估。',
    quoteTitle: '预估费用', quoteExpires: '报价有效期至 {time}', quoteInvalidNote: '更改任意参数或素材后报价自动失效，需要重新预估。', estimateUnknownNote: '费用未知：提交后将按站点实际计费，请确认后再提交。', priceUnknownSafe: '费用未知',
    orderConfirmTitle: '请按上述序号核对素材顺序与角色', orderConfirmLabel: '我已核对以上 {count} 项素材的顺序、标签与角色，确认按此顺序提交。', orderRequired: '多素材须先勾选确认顺序才能提交。', orderCount: '{count} 项素材',
    submitWithEstimate: '确认并提交（预估 {estimate}）', submitAction: '确认并提交', submitHint: '提交将调用付费生成；同一报价只提交一次，失败或结果未知时不会自动重试。',
    pricingChanged: '价格或费率已变化，已生成新报价；请重新核对并确认，未提交生成。', estimateExpired: '报价已过期或失效，请重新预估。', submitted: '视频任务已提交；可在下方查看进度。', submissionFailed: '视频提交被拒绝：{message}', unknownOutcome: '结果未知（请勿自动重试）。请先核对站点任务，再手动刷新状态。', unknownValue: '未知',
    completeReport: '视频已生成并自动下载：{model}；耗时 {elapsed} 秒；预估 {estimate}；{actual}。', actualUnavailable: '上游未提供实扣金额',
    tasksNote: '已完成任务会自动下载到「视频」文件夹；旧任务沿用提交时的线路，切换线路不会重新提交。', refreshTasks: '刷新任务', clearCompleted: '清理已结束任务', noTasks: '暂无视频任务。',
    taskId: '任务 ID', createdAt: '提交于', taskSite: '提交线路', taskSiteUnknown: '未记录', estimateLabel: '预估费用', elapsedLabel: '生成耗时', actualLabel: '上游实际扣费', progress: '进度 {value}%', autoDownloaded: '已自动下载', download: '下载到视频目录', unknownNoRetry: '结果未知（请勿自动重试）；可手动刷新状态，但不会自动重新提交。',
    statusQueued: '排队中', statusInProgress: '生成中', statusCompleted: '已完成', statusFailed: '失败', statusUnknown: '结果未知（请勿自动重试）',
    clearConfirmTitle: '确认清理已结束任务？', clearConfirmBody: '将仅移除已完成或失败的视频任务记录（{count} 条）；未完成及结果未知的任务会保留，已下载的视频文件不会删除。', clearConfirmAction: '确认清理', cleared: '已清理 {count} 条已结束任务记录。', close: '关闭', cancel: '取消',
    costTitle: '费用联动', costPlugin: '费用插件', costService: 'dsh-cost-meter', costReady: '已安装 · 服务可用', costMissing: '未启用或服务不可用', costMissingHint: 'dsh-cost-meter 尚不可用，无法建立联动。', costUnsupported: '费用插件缺少所需接口。', costStatus: '当前状态', costAutomatic: '检测到 cost-meter 后自动联动；仅注册已确认且路由有效的模型。', costInterval: '费率刷新间隔（分钟）', costIntervalUnit: '分钟', costIntervalHint: '这里的间隔只影响费用插件的费率刷新；Key 列表由刷新按钮更新，图片/视频生成线路与采集各自独立。', costScope: '计算器只接管已确认且路由有效的精确模型；同步时保留手工价格，配置变更最迟在下次费率同步时识别。', costSave: '保存设置', costRefresh: '手动刷新', costSaved: '费用联动设置已保存', costRefreshDone: '已刷新费用联动', costInvalidInterval: '刷新间隔需为 1–1440 的整数分钟。', costStatusApi: '计算器状态', costRegistered: '已接管计算器：{count}', costConfirmed: '已确认模型：{count}', costConflicts: '保留手工价格或其他计算器：{count}', costUnavailable: '等待有效费率或路由：{count}',
    costBound: '已绑定', costBoundPartial: '已绑定（部分模型费率未知）', costStale: '使用上次有效费率，刷新未完成', costWaiting: '等待 cost-meter 或已确认模型', costPending: '等待有效模型路由或费率', costSyncError: '同步失败', costUnbound: '未绑定', costPaused: '联动已暂停',
  }),
  en: Object.freeze({
    generationMode: 'Generation type', imageStudio: 'Image generation', videoStudio: 'Video generation', studioArtAlt: "Elaina's atelier",
    imageSettings: 'Image generation settings', videoSettings: 'Video generation settings', videoCreate: 'Video generation', videoTasks: 'Tasks',
    enabledOnly: 'Enabled Keys only', imageKey: 'Image key', videoKey: 'Video key', pickKey: 'Pick an enabled Key',
    noEnabledKeys: 'No enabled Keys yet. Connect Keys under "Keys and models" first.',
    enabledKeyHint: 'Generation settings only reference compatible models of enabled Keys; same-name models stay separate per Key.',
    imageModel: 'Default image model', videoModel: 'Default video model', refreshImage: 'Refresh image models', refreshVideo: 'Refresh video models',
    save: 'Save', saved: 'Saved', imageSaved: 'Image generation settings saved', videoSaved: 'Video generation settings saved', dirSaved: 'Output folder saved',
    imageNoModels: 'This Key exposes no image model right now.', videoNoModels: 'This Key exposes no video model right now.',
    modelPickerEmpty: 'No models available', pickModel: 'Choose a model', never: 'not read yet', cacheAt: 'Model list read at {time}',
    priceUnknown: 'Price unknown', imagePerCall: '¥{price} / image', imageMetered: 'Price unknown',
    line: 'Current line', noLine: 'Follows the default line', lineImageHint: 'Image generation calls this line. The management token stays with the management site and is never sent with generation calls.', lineVideoHint: 'Video generation calls this line. Existing tasks keep the line they were submitted on; switching lines never resubmits.',
    lineNote: 'Lines are managed in settings; this only shows the actual call address.',
    outputDir: 'Output folder', outputDirPlaceholder: 'e.g. D:\\NikoAPI', outputHint: 'Images are saved in the "Images" subfolder and videos in the "Videos" subfolder of this folder.',
    imageHint: 'Image generation, editing and sizes are run by conversation tools with the default model and output folder. The site is contacted only on first load or manual refresh.',
    videoHint: 'Video uses a separate video Key and default model. Reference media is read by DSH Host from absolute paths, not uploaded through the browser.',
    videoPrompt: 'Video prompt', videoPromptPlaceholder: 'Describe the clip (1–4000 characters)', videoPromptAria: 'Video prompt',
    referenceMode: 'Reference mode', modeNone: 'Text only', modeStartEnd: 'Start / end frame', modeRefs: 'Reference media', modeEdit: 'Video edit (HappyWan)', modeExtend: 'Video extend (HappyWan)',
    seconds: 'Duration (seconds)', smartDuration: 'Smart duration (-1)', secondsValue: '{value}s', resolution: 'Resolution', aspect: 'Aspect', landscape: 'Landscape', portrait: 'Portrait', ratio: 'Aspect ratio', ratioAdaptive: 'Adaptive',
    generateAudio: 'Generate audio', watermark: 'Watermark', happyWanHint: 'HappyWan-only parameters are sent to HappyWan only; other models never receive ratio, generateAudio, watermark or reference audio.',
    imagePaths: 'Reference image paths', videoPaths: 'Reference video paths', audioPaths: 'Reference audio paths',
    imagePathsHint: 'One absolute path on DSH Host per line, applied in input order; paste local paths directly.',
    imagePathsStartEndHint: 'Start/end mode: one absolute path per line; line 1 is the first frame and line 2 the last frame. Use move up/down to reorder within a type.',
    videoPathsHintHw: 'One absolute path on DSH Host (MP4/MOV) per line for a HappyWan source/reference video; URLs are not supported.',
    videoPathsHintNative: 'One absolute path on DSH Host (MP4/MOV) or public HTTPS URL per line.',
    audioPathsHint: 'HappyWan only; one absolute path on DSH Host (MP3/WAV) per line.',
    editHint: 'Edit/extend requires exactly one source video path. Edit mode fixes ratio to adaptive and duration to smart duration.',
    imagePathsPlaceholder: 'D:\\media\\first.png\nD:\\media\\last.png', videoPathsPlaceholderHw: 'D:\\media\\clip.mp4', videoPathsPlaceholderNative: 'D:\\media\\clip.mp4 or https://example.com/clip.mp4', audioPathsPlaceholder: 'D:\\media\\voice.mp3',
    moveUp: 'Move up', moveDown: 'Move down', remove: 'Remove', firstFrame: 'First frame', lastFrame: 'Last frame', imageN: 'Image {n}', videoN: 'Video {n}', audioN: 'Audio {n}', roleImage: 'Reference image', roleVideo: 'Reference video', roleAudio: 'Reference audio',
    orderTitle: 'Media order', orderNote: 'Submission order is always images, videos, then audio; within a type it follows input order and can be adjusted with move up/down.',
    pathInvalidImage: 'Line {line} is not an absolute path on DSH Host: {value}', pathInvalidVideoHw: 'Line {line} is not an absolute path on DSH Host usable by HappyWan: {value}', pathInvalidVideoNative: 'Line {line} must be an absolute path on DSH Host or a public HTTPS URL: {value}', pathInvalidAudio: 'Line {line} is not an absolute path on DSH Host: {value}',
    promptRequired: 'Enter a video prompt.', promptTooLong: 'The video prompt cannot exceed 4000 characters.', invalidMode: 'The selected model does not support this reference mode; choose another mode.', chooseVideoKey: 'Choose and save an enabled video Key.', saveKeyFirst: 'The video Key changed but is not saved yet; save it before estimating or submitting.', keyNotEnabled: 'The current video Key is not enabled; choose and save an enabled Key again.',
    needStartEndImages: 'Start/end mode needs 1–2 reference image paths.', needAnyMedia: 'Reference media mode needs at least one reference image, video or audio path.', needAnyImageOrVideo: 'Reference media mode needs at least one reference image or video path.', needSourceVideo: 'Video edit/extend requires exactly one source video path.', onlyOneSourceVideo: 'Video edit/extend accepts exactly one source video path.', tooManyStartEnd: 'Start/end mode accepts at most 2 reference image paths.',
    estimateAction: 'Estimate cost', reestimate: 'Estimate again', estimating: 'Estimating…', submitting: 'Submitting…', estimatingHint: 'Estimate first, check the cost and media order, then confirm explicitly. Estimating never starts a generation or charges money.', estimateReady: 'Quote ready. Check the cost and media order, then confirm explicitly.', estimateMissing: 'The service returned no valid quote; estimate again.',
    quoteTitle: 'Estimated cost', quoteExpires: 'Quote valid until {time}', quoteInvalidNote: 'Changing any parameter or media invalidates the quote; estimate again.', estimateUnknownNote: 'Cost unknown: the site bills the actual usage after submission. Confirm before submitting.', priceUnknownSafe: 'Cost unknown',
    orderConfirmTitle: 'Check the numbered media order and roles above', orderConfirmLabel: 'I checked the order, labels and roles of all {count} media items and confirm submitting in this order.', orderRequired: 'Multiple media items require checking the order before submitting.', orderCount: '{count} media items',
    submitWithEstimate: 'Confirm and submit (estimate {estimate})', submitAction: 'Confirm and submit', submitHint: 'Submission starts a paid generation; each quote submits once and is never auto-retried after failure or unknown outcome.',
    pricingChanged: 'Prices or rates changed and a new quote was issued; check and confirm again. Nothing was submitted.', estimateExpired: 'The quote expired or became invalid; estimate again.', submitted: 'Video task submitted. Track progress below.', submissionFailed: 'Video submission was rejected: {message}', unknownOutcome: 'Outcome unknown (do not auto-retry). Check the site task first, then refresh status manually.', unknownValue: 'unknown',
    completeReport: 'Video generated and downloaded: {model}; elapsed {elapsed}s; estimate {estimate}; {actual}.', actualUnavailable: 'The site did not provide an actual charge',
    tasksNote: 'Completed clips are downloaded to the "Videos" folder automatically. Existing tasks keep their submission line; switching lines never resubmits.', refreshTasks: 'Refresh tasks', clearCompleted: 'Clear terminal tasks', noTasks: 'No video tasks yet.',
    taskId: 'Task ID', createdAt: 'Submitted', taskSite: 'Submitted line', taskSiteUnknown: 'not recorded', estimateLabel: 'Estimated cost', elapsedLabel: 'Generation time', actualLabel: 'Upstream actual charge', progress: 'Progress {value}%', autoDownloaded: 'Downloaded automatically', download: 'Download to Videos folder', unknownNoRetry: 'Outcome unknown (do not auto-retry). Status can be refreshed manually, but nothing is resubmitted automatically.',
    statusQueued: 'Queued', statusInProgress: 'Generating', statusCompleted: 'Completed', statusFailed: 'Failed', statusUnknown: 'Outcome unknown (do not auto-retry)',
    clearConfirmTitle: 'Clear terminal video tasks?', clearConfirmBody: 'Only completed or failed video task records ({count}) are removed. Active and unknown-outcome tasks stay, and downloaded video files are not deleted.', clearConfirmAction: 'Clear', cleared: 'Cleared {count} terminal video task records.', close: 'Close', cancel: 'Cancel',
    costTitle: 'Cost link', costPlugin: 'Cost plugin', costService: 'dsh-cost-meter', costReady: 'Installed · service available', costMissing: 'Not enabled or service unavailable', costMissingHint: 'dsh-cost-meter is unavailable; a link cannot be established.', costUnsupported: 'The cost plugin lacks the required API.', costStatus: 'Current status', costAutomatic: 'Automatically linked when cost-meter is detected; only confirmed models with verified routes are registered.', costInterval: 'Rate refresh interval (minutes)', costIntervalUnit: 'minutes', costIntervalHint: 'This interval only affects cost plugin rate refreshes. Key lists refresh with the button; image/video generation lines and history collection stay independent.', costScope: 'Calculators cover confirmed models on exact routes; manual prices are preserved at sync checks and config changes are detected no later than the next rate sync.', costSave: 'Save settings', costRefresh: 'Refresh now', costSaved: 'Cost link settings saved', costRefreshDone: 'Cost link refreshed', costInvalidInterval: 'The refresh interval must be an integer from 1 to 1440 minutes.', costStatusApi: 'Calculator status', costRegistered: 'Calculators owned: {count}', costConfirmed: 'Confirmed models: {count}', costConflicts: 'Manual prices or other calculators kept: {count}', costUnavailable: 'Waiting for valid rates or routes: {count}',
    costBound: 'Linked', costBoundPartial: 'Linked (some model rates unknown)', costStale: 'Using last valid rates; refresh incomplete', costWaiting: 'Waiting for cost-meter or confirmed models', costPending: 'Waiting for valid model routes or rates', costSyncError: 'Sync failed', costUnbound: 'Not linked', costPaused: 'Link paused',
  }),
})

function mt(key, values = {}) {
  let language = 'zh'
  try { if (typeof document !== 'undefined' && document.documentElement?.lang) language = document.documentElement.lang } catch {}
  const dictionary = String(language).toLowerCase().startsWith('zh') ? NK_MEDIA_TEXT.zh : NK_MEDIA_TEXT.en
  const template = dictionary[key] ?? NK_MEDIA_TEXT.zh[key] ?? key
  return String(template).replace(/\{(\w+)\}/g, (_, field) => values[field] === undefined || values[field] === null ? '' : String(values[field]))
}

const NK_HW_MODEL = 'happywan'
const NK_HW_RATIOS = ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16']
const NK_HW_RESOLUTIONS = ['480p', '720p', '1080p']
const NK_NATIVE_RESOLUTIONS = ['720p', '1080p', '4k']
const NK_HW_DURATIONS = ['-1', ...Array.from({ length: 44 }, (_, index) => String(index + 2))]
const NK_MEDIA_REPORTED_DOWNLOADS = new Set()

function mediaIsEnabledKey(key) { return key?.status === 'enabled' }
function mediaIsHappyWan(model) { return String(model ?? '').trim().toLowerCase() === NK_HW_MODEL }
function mediaTime(value) { return value ? new Date(value).toLocaleString() : mt('never') }
function mediaShorten(value, max = 64) { const text = String(value ?? ''); return text.length > max ? `${text.slice(0, max - 1)}…` : text }
function mediaBasename(value) {
  const text = String(value ?? '').trim().replace(/[\\/]+$/, '')
  return text.split(/[\\/]/).pop() || text
}
function mediaPathLines(text) { return String(text ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean) }
function mediaPathIsAbsolute(value) { return /^(?:[A-Za-z]:[\\/]|\\\\[^\\]|\/)/.test(String(value ?? '')) }
function mediaPathIsHttps(value) { return /^https:\/\/\S+$/i.test(String(value ?? '')) }

function mediaModeOptions(happyWan) { return happyWan ? ['none', 'start_end', 'references', 'edit', 'extend'] : ['none', 'start_end', 'references'] }
function mediaModeUsage(mode, happyWan) {
  if (mode === 'none') return { images: false, videos: false, audio: false }
  if (mode === 'start_end') return { images: true, videos: false, audio: false }
  return { images: true, videos: true, audio: happyWan === true }
}
function mediaDurationChoices({ happyWan, mode, imageCount = 0, capabilities } = {}) {
  if (happyWan) return mode === 'edit' ? ['-1'] : NK_HW_DURATIONS.slice()
  const profile = capabilities?.durations
  const key = mode === 'references' ? 'references' : mode === 'none' ? 'text' : imageCount === 2 ? 'startEnd' : 'start'
  let values = profile && typeof profile === 'object' && Array.isArray(profile[key]) && profile[key].length ? profile[key] : null
  if (!values) values = mode === 'references' ? [8] : mode === 'start_end' && imageCount === 2 ? [4, 6] : [4, 6, 8]
  return values.map(String)
}
function mediaResolutionChoices({ happyWan, capabilities } = {}) {
  if (happyWan) return NK_HW_RESOLUTIONS.slice()
  return Array.isArray(capabilities?.resolutions) && capabilities.resolutions.length ? capabilities.resolutions.map(String) : NK_NATIVE_RESOLUTIONS.slice()
}
function mediaRoleFor(kind, index, mode) {
  if (kind === 'images') return mode === 'start_end' ? (index === 0 ? 'first_frame' : 'last_frame') : 'reference_image'
  return kind === 'videos' ? 'reference_video' : 'reference_audio'
}
function mediaLabelFor(kind, index, mode) {
  if (kind === 'images') {
    if (mode === 'start_end') return index === 0 ? mt('firstFrame') : mt('lastFrame')
    return mt('imageN', { n: index + 1 })
  }
  return kind === 'videos' ? mt('videoN', { n: index + 1 }) : mt('audioN', { n: index + 1 })
}
function mediaRoleLabel(role) {
  if (role === 'first_frame') return mt('firstFrame')
  if (role === 'last_frame') return mt('lastFrame')
  if (role === 'reference_video') return mt('roleVideo')
  if (role === 'reference_audio') return mt('roleAudio')
  return mt('roleImage')
}
function mediaNormalizeOrder(rows) {
  const counts = { image: 0, video: 0, audio: 0 }
  return (Array.isArray(rows) ? rows : []).map((row, index) => {
    const type = ['image', 'video', 'audio'].includes(row?.type) ? row.type : 'image'
    counts[type] += 1
    const role = row?.role || (type === 'image' ? 'reference_image' : type === 'video' ? 'reference_video' : 'reference_audio')
    let label = typeof row?.label === 'string' && row.label ? row.label : ''
    if (!label) label = role === 'first_frame' ? mt('firstFrame') : role === 'last_frame' ? mt('lastFrame')
      : type === 'image' ? mt('imageN', { n: counts.image }) : type === 'video' ? mt('videoN', { n: counts.video }) : mt('audioN', { n: counts.audio })
    return {
      position: Number.isSafeInteger(row?.position) && row.position > 0 ? row.position : index + 1,
      type,
      label,
      role,
      roleLabel: mediaRoleLabel(role),
      filename: typeof row?.filename === 'string' && row.filename ? row.filename : '',
      durationSeconds: typeof row?.durationSeconds === 'number' && Number.isFinite(row.durationSeconds) ? row.durationSeconds : null,
      width: Number.isFinite(row?.width) ? row.width : null,
      height: Number.isFinite(row?.height) ? row.height : null,
    }
  })
}

/** Validates the request shape; Host still validates files, formats, sizes, limits and billing. */
function mediaValidateVideoInput({ model, prompt, mode, imagePaths, videoPaths, audioPaths } = {}) {
  const errors = []
  const happyWan = mediaIsHappyWan(model)
  const text = String(prompt ?? '').trim()
  if (!text) errors.push(mt('promptRequired'))
  else if (text.length > 4000) errors.push(mt('promptTooLong'))
  if (!mediaModeOptions(happyWan).includes(mode)) errors.push(mt('invalidMode'))
  const use = mediaModeUsage(mode, happyWan)
  const images = use.images ? mediaPathLines(imagePaths) : []
  const videos = use.videos ? mediaPathLines(videoPaths) : []
  const audios = use.audio ? mediaPathLines(audioPaths) : []
  const badImage = images.map((value, index) => ({ value, line: index + 1 })).find(row => !mediaPathIsAbsolute(row.value))
  if (badImage) errors.push(mt('pathInvalidImage', { line: badImage.line, value: mediaShorten(badImage.value) }))
  const badVideo = videos.map((value, index) => ({ value, line: index + 1 })).find(row => happyWan ? !mediaPathIsAbsolute(row.value) : !(mediaPathIsAbsolute(row.value) || mediaPathIsHttps(row.value)))
  if (badVideo) errors.push(mt(happyWan ? 'pathInvalidVideoHw' : 'pathInvalidVideoNative', { line: badVideo.line, value: mediaShorten(badVideo.value) }))
  const badAudio = audios.map((value, index) => ({ value, line: index + 1 })).find(row => !mediaPathIsAbsolute(row.value))
  if (badAudio) errors.push(mt('pathInvalidAudio', { line: badAudio.line, value: mediaShorten(badAudio.value) }))
  if (mode === 'start_end') {
    if (images.length < 1 || images.length > 2) errors.push(images.length > 2 ? mt('tooManyStartEnd') : mt('needStartEndImages'))
  } else if (mode === 'references') {
    if (happyWan ? images.length + videos.length + audios.length < 1 : images.length + videos.length < 1) errors.push(mt(happyWan ? 'needAnyMedia' : 'needAnyImageOrVideo'))
  } else if (mode === 'edit' || mode === 'extend') {
    if (videos.length < 1) errors.push(mt('needSourceVideo'))
    else if (videos.length > 1) errors.push(mt('onlyOneSourceVideo'))
  }
  return errors
}

/** Exact request contract of Host index.js videoEstimateInput / submitVideo. Non-HappyWan never receives HappyWan fields. */
function mediaBuildVideoPayload({ model, prompt, seconds, resolution, aspect, ratio, generateAudio, watermark, mode, imagePaths, videoPaths, audioPaths } = {}) {
  const happyWan = mediaIsHappyWan(model)
  const use = mediaModeUsage(mode, happyWan)
  const payload = { model, prompt: String(prompt ?? '').trim(), seconds: Number(seconds), resolution, referenceMode: mode }
  if (happyWan) {
    payload.ratio = mode === 'edit' ? 'adaptive' : ratio
    payload.aspect = payload.ratio === '9:16' || payload.ratio === '3:4' ? 'portrait' : 'landscape'
    payload.generateAudio = generateAudio === true
    payload.watermark = watermark === true
  } else {
    payload.aspect = aspect === 'portrait' ? 'portrait' : 'landscape'
  }
  const images = use.images ? mediaPathLines(imagePaths) : []
  const videos = use.videos ? mediaPathLines(videoPaths) : []
  const audios = use.audio ? mediaPathLines(audioPaths) : []
  if (images.length) payload.referenceImagePaths = images
  if (videos.length) payload.referenceVideos = videos
  if (audios.length) payload.referenceAudioPaths = audios
  return payload
}

function mediaImagePrice(row) {
  return row?.perCall === null || row?.perCall === undefined ? mt('imageMetered') : mt('imagePerCall', { price: String(row.perCall) })
}
function mediaVideoPrice(row) {
  return row?.priceLabel || (row?.price === null || row?.price === undefined ? mt('priceUnknown') : String(row.price))
}
function mediaStatusKey(status) {
  return status === 'queued' ? 'statusQueued' : status === 'in_progress' ? 'statusInProgress' : status === 'completed' ? 'statusCompleted' : status === 'failed' ? 'statusFailed' : 'statusUnknown'
}
function mediaStatusIcon(status) {
  return status === 'completed' ? 'check' : status === 'failed' ? 'x' : status === 'in_progress' ? 'timer' : status === 'queued' ? 'clock' : 'circle-alert'
}

function ModelPicker({ rows, value, onChange, priceLabel, emptyLabel, disabled, label }) {
  const [open, setOpen] = React.useState(false)
  const selected = rows.find(row => row.id === value)
  const price = selected ? priceLabel(selected) : ''
  return h('div', { className: 'nk-media-picker', 'data-media-picker': label },
    h('button', { type: 'button', className: 'nk-media-picker-trigger', disabled, 'aria-label': label, 'aria-haspopup': 'listbox', 'aria-expanded': open,
      onClick: () => setOpen(previous => !previous), onKeyDown: event => { if (event.key === 'Escape') setOpen(false) } },
      h('span', { className: selected ? 'nk-media-picker-name' : 'nk-media-picker-empty' }, selected ? (selected.name || selected.id) : emptyLabel),
      selected ? h('span', { className: 'nk-media-picker-price', title: selected.priceDetail || price }, price) : null,
      h('span', { className: 'nk-media-picker-chevron', 'aria-hidden': true }, open ? '▴' : '▾')),
    open ? h('div', { className: 'nk-media-picker-menu', role: 'listbox', 'aria-label': label },
      rows.length ? rows.map(row => h('button', { key: row.id, type: 'button', role: 'option', 'aria-selected': row.id === value, 'data-media-option': row.id,
        className: 'nk-media-picker-option', onClick: () => { onChange(row.id); setOpen(false) } },
        h('span', { className: 'nk-media-picker-name' }, row.name || row.id),
        h('span', { className: 'nk-media-picker-price', title: row.priceDetail || priceLabel(row) }, priceLabel(row))))
        : h('div', { className: 'nk-media-picker-empty nk-media-picker-none' }, emptyLabel)) : null)
}

function mediaOrderList(rows, extraProps = {}) {
  return h('ol', { className: 'nk-media-order', ...extraProps },
    rows.map(row => h('li', { key: `${row.position}-${row.type}-${row.filename || row.label}`, className: 'nk-media-order-item', 'data-order-position': row.position, 'data-order-type': row.type },
      h('span', { className: 'nk-media-order-pos' }, String(row.position)), ' ',
      h('span', { className: 'nk-media-order-label' }, row.label),
      row.roleLabel && row.roleLabel !== row.label ? [' ', h('span', { className: 'nk-media-order-role' }, row.roleLabel)] : null,
      row.filename ? [' ', h('span', { className: 'nk-media-order-name', title: row.filename }, row.filename)] : null,
      row.durationSeconds !== null ? [' ', h('span', { className: 'nk-media-order-meta' }, `${Number(row.durationSeconds).toFixed(1)}s`)] : null,
      row.width && row.height ? [' ', h('span', { className: 'nk-media-order-meta' }, `${row.width}×${row.height}`)] : null)))
}

function ImageTab({ info, busy, run, setInfo, setNotice }) {
  const image = info.image ?? {}
  const [keyId, setKeyId] = React.useState(() => image.keyId === null || image.keyId === undefined ? '' : String(image.keyId))
  const [model, setModel] = React.useState(() => image.model ?? '')
  const [dir, setDir] = React.useState(() => image.dir ?? '')
  const [rows, setRows] = React.useState(() => image.models ?? [])
  const [at, setAt] = React.useState(() => image.at ?? null)
  const [working, setWorking] = React.useState('')
  const inFlight = React.useRef(false)
  React.useEffect(() => {
    setKeyId(image.keyId === null || image.keyId === undefined ? '' : String(image.keyId))
    setModel(image.model ?? '')
    setRows(image.models ?? [])
    setAt(image.at ?? null)
  }, [image.keyId, image.model, image.models, image.at])
  React.useEffect(() => { setDir(image.dir ?? '') }, [image.dir])
  const keys = (image.keys ?? []).filter(mediaIsEnabledKey)
  const enabledIds = new Set(keys.map(key => String(key.id)))
  const selectedKey = enabledIds.has(String(keyId)) ? String(keyId) : ''
  const line = info.lines?.image || info.lines?.chat || info.site?.origin || ''
  const loadModels = async (force = false) => {
    const result = await run(async () => {
      const data = await call('imageModels', { force })
      setRows(data.rows ?? []); setAt(data.at ?? null)
      if (data.model) setModel(data.model)
      setInfo(await call('describe'))
      return data
    })
    if (result && (result.rows ?? []).length === 0) setNotice(mt('imageNoModels'))
    return result
  }
  React.useEffect(() => { if (image.keyId && image.at == null && !busy) void loadModels(false) }, [image.keyId, image.at])
  const saveKey = async () => {
    if (!selectedKey || busy || working || inFlight.current) return
    inFlight.current = true; setWorking('key')
    try {
      const result = await run(async () => { await call('imageSave', { keyId: Number(selectedKey) }); setInfo(await call('describe')); return true })
      if (result) { setNotice(mt('imageSaved')); await loadModels(false) }
    } finally { inFlight.current = false; setWorking('') }
  }
  const chooseModel = async value => {
    if (busy || working || inFlight.current || value === model) return
    const previous = model
    inFlight.current = true; setWorking('model'); setModel(value)
    try {
      const result = await run(async () => { await call('imageSave', { model: value }); setInfo(await call('describe')); return true })
      if (result) setNotice(mt('imageSaved')); else setModel(previous)
    } finally { inFlight.current = false; setWorking('') }
  }
  const saveDir = async () => {
    if (busy || working || inFlight.current) return
    inFlight.current = true; setWorking('dir')
    try {
      const result = await run(async () => { await call('imageSave', { dir }); setInfo(await call('describe')); return true })
      if (result) setNotice(mt('dirSaved'))
    } finally { inFlight.current = false; setWorking('') }
  }
  const time = mediaTime(at)
  return h('div', { className: 'nk-media nk-stack', 'data-media-panel': 'image' },
    h('section', { className: 'nk-media-card' },
      h('div', { className: 'nk-media-cardhead' },
        h('h2', { className: 'nk-media-cardtitle' }, ic('image'), mt('imageSettings')),
        h('span', { className: 'chip5' }, mt('enabledOnly'))),
      keys.length === 0
        ? h('p', { className: 'note', 'data-media-empty': 'keys' }, mt('noEnabledKeys'))
        : h('div', null,
          h('div', { className: 'setting' },
            h('label', { className: 'nk-media-setting-label' }, mt('imageKey')),
            h('div', { className: 'nk-media-control' },
              h('select', { className: 'nk-media-select', value: selectedKey, disabled: busy || !!working, 'aria-label': mt('imageKey'), 'data-media-field': 'image-key',
                onChange: event => setKeyId(event.target.value) },
                h('option', { value: '' }, mt('pickKey')),
                keys.map(key => h('option', { key: key.id, value: String(key.id) }, `${key.id} · ${key.name || key.id}${key.group ? ` · ${key.group}` : ''}`))),
              h('button', { type: 'button', className: 'primary small', 'data-media-action': 'save-image-key', disabled: busy || !!working || !selectedKey || selectedKey === String(image.keyId ?? ''), onClick: () => void saveKey() }, ic('check'), mt('save')))),
          h('div', { className: 'setting' },
            h('span', { className: 'nk-media-setting-label' }, mt('imageModel')),
            h('div', { className: 'nk-media-control' },
              h(ModelPicker, { rows, value: model, onChange: value => void chooseModel(value), priceLabel: mediaImagePrice, emptyLabel: mt('imageNoModels'), disabled: busy || !!working || !image.keyId || keys.length === 0, label: mt('imageModel') }),
              h('button', { type: 'button', className: 'outline small', 'data-media-action': 'refresh-image-models', disabled: busy || !!working || !image.keyId || keys.length === 0, onClick: () => void loadModels(true) }, ic('refresh-cw'), mt('refreshImage')))),
          h('div', { className: 'setting' },
            h('span', { className: 'nk-media-setting-label' }, mt('line')),
            h('span', { className: 'tag nk-media-line', 'data-media-line': 'image' }, ic('globe'), h('span', { className: 'nk-media-line-url' }, line || mt('noLine')))),
          h('div', { className: 'setting' },
            h('label', { className: 'nk-media-setting-label' }, mt('outputDir')),
            h('div', { className: 'nk-media-control nk-media-dir' },
              h('input', { className: 'nk-media-input', value: dir, placeholder: mt('outputDirPlaceholder'), disabled: busy || !!working, 'aria-label': mt('outputDir'), 'data-media-field': 'dir', onChange: event => setDir(event.target.value) }),
              h('button', { type: 'button', className: 'primary small', 'data-media-action': 'save-dir', disabled: busy || !!working, onClick: () => void saveDir() }, ic('check'), mt('save'))))),
      h('p', { className: 'note' }, mt('cacheAt', { time }), ' · ', mt('imageHint')),
      h('p', { className: 'note' }, mt('lineImageHint'), ' ', mt('lineNote')),
      h('p', { className: 'note' }, mt('outputHint'))))
}

function GenerationTab({ info, busy, run, setInfo, setNotice, openLines }) {
  const [kind, setKind] = React.useState('image')
  const video = info?.video ?? {}
  const reportedDownloads = React.useRef(new Set((video.tasks ?? []).filter(task => task.localPath).map(task => task.id)))
  for (const task of (video.tasks ?? [])) if (task.localPath) NK_MEDIA_REPORTED_DOWNLOADS.add(task.id)
  React.useEffect(() => {
    const timer = setInterval(() => {
      void call('describe').then(next => {
        const completed = (next.video?.tasks ?? []).find(task => task.localPath && task.downloadedAt && !reportedDownloads.current.has(task.id) && !NK_MEDIA_REPORTED_DOWNLOADS.has(task.id))
        if (completed) {
          reportedDownloads.current.add(completed.id)
          NK_MEDIA_REPORTED_DOWNLOADS.add(completed.id)
          const elapsed = completed.elapsedMs == null ? mt('unknownValue') : String(Math.round(completed.elapsedMs / 1000))
          const actual = completed.actualCost ? `${completed.actualCost.currency} ${completed.actualCost.amount}` : mt('actualUnavailable')
          setNotice(mt('completeReport', { model: completed.model || mt('unknownValue'), elapsed, estimate: completed.estimatedCost?.label ?? mt('priceUnknown'), actual }))
        }
        setInfo(next)
      }).catch(() => {})
    }, 15_000)
    return () => clearInterval(timer)
  }, [])
  return h('div', { className: 'nk-media', 'data-media-root': 'generation' },
    h('div', { className: 'nk-media-bar' },
      h('div', { className: 'seg', role: 'tablist', 'aria-label': mt('generationMode') },
        h('button', { type: 'button', role: 'tab', 'aria-selected': kind === 'image', 'aria-pressed': kind === 'image', className: kind === 'image' ? 'chosen' : '', 'data-media-tab': 'image', disabled: busy, onClick: () => setKind('image') }, ic('image'), mt('imageStudio')),
        h('button', { type: 'button', role: 'tab', 'aria-selected': kind === 'video', 'aria-pressed': kind === 'video', className: kind === 'video' ? 'chosen' : '', 'data-media-tab': 'video', disabled: busy, onClick: () => setKind('video') }, ic('video'), mt('videoStudio'))),
      openLines ? h('button', {type:'button', className:'outline',onClick:openLines,disabled:busy},ic('globe'),'管理线路') : h('span', { className: 'sub' }, mt('enabledKeyHint'))),
    kind === 'image'
      ? h('div', { className: 'studio nk-media-studio' },
        h('div', { className: 'nk-media-studio-main' }, h(ImageTab, { info, busy, run, setInfo, setNotice })),
        h('aside', { className: 'nk-media-aside' }, h('svg', { className: 'studioArt', viewBox: '0 0 720 480', role: 'img', 'aria-label': mt('studioArtAlt') },
          h('use', { href: '#studio', className: 'day' }), h('use', { href: '#studioN', className: 'night' }))))
      : h('div', { className: 'studio nk-media-studio' },
        h('div', { className: 'nk-media-studio-main' }, h(VideoTab, { info, busy, run, setInfo, setNotice })),
        h('aside', { className: 'nk-media-aside' }, h('svg', { className: 'studioArt', viewBox: '0 0 720 480', role: 'img', 'aria-label': mt('studioArtAlt') },
          h('use', { href: '#studio', className: 'day' }), h('use', { href: '#studioN', className: 'night' })))))
}

function VideoTab({ info, busy, run, setInfo, setNotice }) {
  const video = info.video ?? {}, image = info.image ?? {}
  const keys = (image.keys ?? []).filter(mediaIsEnabledKey)
  const enabledIds = new Set(keys.map(key => String(key.id)))
  const [keyId, setKeyId] = React.useState(() => video.keyId === null || video.keyId === undefined ? '' : String(video.keyId))
  const [rows, setRows] = React.useState(() => video.models ?? [])
  const [at, setAt] = React.useState(() => video.at ?? null)
  const [model, setModel] = React.useState(() => video.model ?? '')
  const [dir, setDir] = React.useState(() => image.dir ?? '')
  const [prompt, setPrompt] = React.useState('')
  const [mode, setMode] = React.useState('none')
  const [seconds, setSeconds] = React.useState(() => mediaIsHappyWan(video.model) ? '5' : '8')
  const [resolution, setResolution] = React.useState('720p')
  const [aspect, setAspect] = React.useState('landscape')
  const [ratio, setRatio] = React.useState('16:9')
  const [generateAudio, setGenerateAudio] = React.useState(true)
  const [watermark, setWatermark] = React.useState(false)
  const [imagePaths, setImagePaths] = React.useState('')
  const [videoPaths, setVideoPaths] = React.useState('')
  const [audioPaths, setAudioPaths] = React.useState('')
  const [quote, setQuote] = React.useState(null)
  const [orderConfirmed, setOrderConfirmed] = React.useState(false)
  const [working, setWorking] = React.useState('')
  const [clearOpen, setClearOpen] = React.useState(false)
  const inFlight = React.useRef(false)
  const pollingRef = React.useRef(false)
  const nextPoll = React.useRef(new Map())
  React.useEffect(() => {
    setKeyId(video.keyId === null || video.keyId === undefined ? '' : String(video.keyId))
    setRows(video.models ?? []); setAt(video.at ?? null)
  }, [video.keyId, video.models, video.at])
  React.useEffect(() => { if (typeof video.model === 'string') setModel(video.model) }, [video.model])
  React.useEffect(() => { setDir(image.dir ?? '') }, [image.dir])
  const happyWan = mediaIsHappyWan(model)
  const parsedImages = mediaPathLines(imagePaths)
  const selectedKey = enabledIds.has(String(keyId)) ? String(keyId) : ''
  const savedKey = video.keyId === null || video.keyId === undefined ? '' : String(video.keyId)
  const line = info.lines?.video || info.lines?.chat || info.site?.origin || ''
  const loadModels = async (force = false) => run(async () => {
    const data = await call('videoModels', { force })
    setRows(data.rows ?? []); setAt(data.at ?? null)
    if (data.model) setModel(data.model)
    setInfo(await call('describe'))
    return data
  })
  React.useEffect(() => { if (video.keyId && video.at == null && !busy) void loadModels(false) }, [video.keyId, video.at])
  const requestSignature = JSON.stringify([model, prompt, mode, seconds, resolution, aspect, ratio, generateAudio, watermark, imagePaths, videoPaths, audioPaths])
  const currentRef = React.useRef(requestSignature)
  currentRef.current = requestSignature
  // Any parameter/media change clears the quote; comparing signatures also closes the render before the effect runs.
  const previousSignature = React.useRef(requestSignature)
  React.useEffect(() => {
    if (previousSignature.current !== requestSignature) { previousSignature.current = requestSignature; setQuote(null); setOrderConfirmed(false) }
  }, [requestSignature])
  const quoteFresh = Boolean(quote && quote.quoteId && quote.signature === requestSignature)
  const modes = mediaModeOptions(happyWan)
  const editMode = happyWan && mode === 'edit'
  const durationChoices = mediaDurationChoices({ happyWan, mode, imageCount: parsedImages.length, capabilities: quoteFresh ? quote.capabilities : null })
  const durationKey = durationChoices.join('|')
  React.useEffect(() => {
    if (!durationChoices.includes(String(seconds))) setSeconds(durationChoices[0] ?? '8')
  }, [durationKey, happyWan, mode])
  const resolutionChoices = mediaResolutionChoices({ happyWan, capabilities: quoteFresh ? quote.capabilities : null })
  const resolutionKey = resolutionChoices.join('|')
  React.useEffect(() => {
    if (!resolutionChoices.includes(resolution)) setResolution(resolutionChoices.includes('720p') ? '720p' : (resolutionChoices[0] ?? '720p'))
  }, [resolutionKey])
  React.useEffect(() => {
    if (!happyWan && (mode === 'edit' || mode === 'extend')) setMode('references')
  }, [happyWan, mode])
  React.useEffect(() => {
    if (happyWan && mode === 'edit') {
      if (ratio !== 'adaptive') setRatio('adaptive')
      if (String(seconds) !== '-1') setSeconds('-1')
    }
  }, [happyWan, mode])
  // Poll active tasks (and completed tasks whose download is still missing): status/download only, never submit.
  React.useEffect(() => {
    const timer = setInterval(async () => {
      if (pollingRef.current || busy) return
      const pending = (video.tasks ?? []).filter(task => task.upstreamId && (['queued', 'in_progress'].includes(task.status) || (task.status === 'completed' && !task.localPath)))
      const now = Date.now()
      const task = pending.find(row => (nextPoll.current.get(row.id) ?? 0) <= now)
      if (!task) return
      pollingRef.current = true; nextPoll.current.set(task.id, now + 6000)
      try {
        await call('videoStatus', { id: task.id })
        const latest = await call('describe')
        const finished = latest.video?.tasks?.find(row => row.id === task.id)
        if (finished?.status === 'completed' && !finished.localPath) await call('videoDownload', { id: task.id })
        const finalInfo = await call('describe')
        const downloaded = finalInfo.video?.tasks?.find(row => row.id === task.id)
        if (downloaded?.localPath && downloaded.downloadedAt && !NK_MEDIA_REPORTED_DOWNLOADS.has(downloaded.id)) {
          NK_MEDIA_REPORTED_DOWNLOADS.add(downloaded.id)
          const elapsed = downloaded.elapsedMs == null ? mt('unknownValue') : String(Math.round(downloaded.elapsedMs / 1000))
          const actual = downloaded.actualCost ? `${downloaded.actualCost.currency} ${downloaded.actualCost.amount}` : mt('actualUnavailable')
          setNotice(mt('completeReport', { model: downloaded.model || mt('unknownValue'), elapsed, estimate: downloaded.estimatedCost?.label ?? mt('priceUnknown'), actual }))
        }
        setInfo(finalInfo)
      } catch {} finally { pollingRef.current = false }
    }, 3000)
    return () => clearInterval(timer)
  }, [video.tasks, busy, setInfo])
  const saveKey = async () => {
    if (!selectedKey || busy || working || inFlight.current) return
    inFlight.current = true; setWorking('key')
    try {
      const result = await run(async () => {
        await call('videoSave', { keyId: Number(selectedKey) })
        const data = await call('videoModels', { force: false })
        setRows(data.rows ?? []); setAt(data.at ?? null)
        if (data.model) setModel(data.model)
        setInfo(await call('describe'))
        return data
      })
      if (result) setNotice((result.rows ?? []).length === 0 ? mt('videoNoModels') : mt('videoSaved'))
    } finally { inFlight.current = false; setWorking('') }
  }
  const chooseModel = async value => {
    if (busy || working || inFlight.current || value === model) return
    const previous = model
    inFlight.current = true; setWorking('model'); setModel(value)
    try {
      const result = await run(async () => { await call('videoModelSave', { model: value }); setInfo(await call('describe')); return true })
      if (result) setNotice(mt('videoSaved')); else setModel(previous)
    } finally { inFlight.current = false; setWorking('') }
  }
  const saveDir = async () => {
    if (busy || working || inFlight.current) return
    inFlight.current = true; setWorking('dir')
    try {
      const result = await run(async () => { await call('imageSave', { dir }); setInfo(await call('describe')); return true })
      if (result) setNotice(mt('dirSaved'))
    } finally { inFlight.current = false; setWorking('') }
  }
  const changeMode = value => {
    setMode(value)
    if (mediaIsHappyWan(model) && value === 'edit') { setRatio('adaptive'); setSeconds('-1') }
  }
  const pathTexts = { images: imagePaths, videos: videoPaths, audios: audioPaths }
  const pathSetters = { images: setImagePaths, videos: setVideoPaths, audios: setAudioPaths }
  const movePath = (kind, index, delta) => {
    const list = mediaPathLines(pathTexts[kind]); const target = index + delta
    if (target < 0 || target >= list.length) return
    const [item] = list.splice(index, 1); list.splice(target, 0, item)
    pathSetters[kind](list.join('\n'))
  }
  const removePath = (kind, index) => {
    const list = mediaPathLines(pathTexts[kind]); list.splice(index, 1); pathSetters[kind](list.join('\n'))
  }
  const use = mediaModeUsage(mode, happyWan)
  const errors = []
  if (!video.keyId || !enabledIds.has(savedKey)) errors.push(mt(video.keyId ? 'keyNotEnabled' : 'chooseVideoKey'))
  else if (savedKey !== String(keyId)) errors.push(mt('saveKeyFirst'))
  errors.push(...mediaValidateVideoInput({ model, prompt, mode, imagePaths, videoPaths, audioPaths }))
  const localOrder = mediaNormalizeOrder([
    ...(use.images ? parsedImages.map((path, index) => ({ type: 'image', label: mediaLabelFor('images', index, mode), role: mediaRoleFor('images', index, mode), filename: mediaBasename(path) })) : []),
    ...(use.videos ? mediaPathLines(videoPaths).map((path, index) => ({ type: 'video', label: mediaLabelFor('videos', index, mode), role: 'reference_video', filename: mediaBasename(path) })) : []),
    ...(use.audio ? mediaPathLines(audioPaths).map((path, index) => ({ type: 'audio', label: mediaLabelFor('audios', index, mode), role: 'reference_audio', filename: mediaBasename(path) })) : []),
  ])
  const quoteOrder = mediaNormalizeOrder(quoteFresh ? (quote.params?.referenceOrder?.length ? quote.params.referenceOrder : localOrder) : [])
  const needsOrderConfirmation = Boolean(quoteFresh && (quote.requiresOrderConfirmation === true || quoteOrder.length > 1))
  const estimateLabel = quoteFresh ? (quote.estimate?.label || mt('priceUnknownSafe')) : ''
  const unknownEstimate = Boolean(quoteFresh && quote.estimate && (quote.estimate.known === false || !quote.estimate.label || quote.estimate.label === mt('priceUnknown')))
  const canEstimate = !busy && !working && errors.length === 0
  const canSubmit = canEstimate && quoteFresh && (!needsOrderConfirmation || orderConfirmed === true)
  const estimate = async () => {
    if (!canEstimate || inFlight.current) return undefined
    inFlight.current = true; setWorking('estimate')
    const sent = requestSignature
    try {
      const payload = mediaBuildVideoPayload({ model, prompt, seconds, resolution, aspect, ratio, generateAudio, watermark, mode, imagePaths, videoPaths, audioPaths })
      const result = await run(async () => await call('videoEstimate', payload))
      if (!result || currentRef.current !== sent) return undefined
      if (!result.quoteId) { setNotice(mt('estimateMissing')); return undefined }
      setQuote({ ...result, signature: sent }); setOrderConfirmed(false); setNotice(mt('estimateReady'))
      return result
    } finally { inFlight.current = false; setWorking('') }
  }
  const submit = async () => {
    if (!canSubmit || inFlight.current) return undefined
    const currentQuote = quoteFresh ? quote : null
    if (!currentQuote) return undefined
    inFlight.current = true; setWorking('submit')
    const sent = requestSignature
    try {
      const payload = {
        ...mediaBuildVideoPayload({ model, prompt, seconds, resolution, aspect, ratio, generateAudio, watermark, mode, imagePaths, videoPaths, audioPaths }),
        quoteId: currentQuote.quoteId, confirmed: true,
        referenceOrderConfirmed: needsOrderConfirmation ? orderConfirmed === true : true,
      }
      const result = await run(async () => {
        const data = await call('videoSubmit', payload)
        setInfo(await call('describe'))
        return data
      })
      if (!result) return undefined
      if (result.requiresConfirmation) {
        if (currentRef.current === sent) {
          if (result.quoteId) setQuote({ ...result, signature: sent }); else setQuote(null)
          setOrderConfirmed(false)
          setNotice(result.pricingChanged ? mt('pricingChanged') : mt('estimateExpired'))
        }
        return result
      }
      if (result.task) {
        if (currentRef.current === sent) {
          setPrompt(''); setImagePaths(''); setVideoPaths(''); setAudioPaths(''); setQuote(null); setOrderConfirmed(false)
        }
        if (result.submissionUnknown) setNotice(mt('unknownOutcome'))
        else if (result.submissionFailed) setNotice(mt('submissionFailed', { message: result.task?.error || mt('unknownValue') }))
        else setNotice(mt('submitted'))
      }
      return result
    } finally { inFlight.current = false; setWorking('') }
  }
  const refreshTasks = async () => run(async () => {
    let firstError = null
    for (const task of video.tasks ?? []) {
      if (!task.upstreamId) continue
      if (!(['queued', 'in_progress', 'unknown'].includes(task.status) || (task.status === 'completed' && !task.localPath))) continue
      try { await call('videoStatus', { id: task.id }) } catch (error) { firstError ||= error }
    }
    setInfo(await call('describe'))
    if (firstError) throw firstError
    return true
  })
  const saveResult = async task => run(async () => { await call('videoDownload', { id: task.id }); setInfo(await call('describe')); return true })
  const clearCompleted = async () => {
    const result = await run(async () => {
      const data = await call('videoClearCompleted')
      setInfo(await call('describe'))
      return data
    })
    if (!result) return
    setClearOpen(false)
    setNotice(mt('cleared', { count: result.removed ?? 0 }))
  }
  const renderPathBlock = (kind, title, hint, placeholder, allowHttps) => {
    const text = pathTexts[kind], setText = pathSetters[kind]
    const parsed = mediaPathLines(text)
    const bad = parsed.map((value, index) => ({ value, line: index + 1 })).filter(row => allowHttps ? !(mediaPathIsAbsolute(row.value) || mediaPathIsHttps(row.value)) : !mediaPathIsAbsolute(row.value))
    const errorKey = kind === 'audios' ? 'pathInvalidAudio' : kind === 'videos' ? (allowHttps ? 'pathInvalidVideoNative' : 'pathInvalidVideoHw') : 'pathInvalidImage'
    return h('div', { className: 'nk-media-pathblock', 'data-media-pathblock': kind, key: kind },
      h('label', { className: 'field nk-media-pathfield' },
        h('span', { className: 'nk-media-strong' }, title),
        h('textarea', { className: 'nk-media-textarea', rows: Math.min(6, Math.max(2, parsed.length + 1)), value: text, placeholder, disabled: busy || !!working,
          spellCheck: false, 'aria-label': title, 'data-media-field': `${kind === 'images' ? 'image' : kind === 'videos' ? 'video' : 'audio'}-paths`,
          onChange: event => setText(event.target.value) })),
      h('p', { className: 'sub nk-media-pathhint' }, hint),
      parsed.length ? h('ol', { className: 'nk-media-order', 'data-media-order': kind },
        parsed.map((path, index) => h('li', { key: `${kind}-${index}`, className: 'nk-media-order-item', 'data-media-order-item': `${kind}:${index}` },
          h('span', { className: 'nk-media-order-pos' }, String(index + 1)),
          h('span', { className: 'nk-media-order-label' }, mediaLabelFor(kind, index, mode)),
          h('span', { className: 'nk-media-order-role' }, mediaRoleLabel(mediaRoleFor(kind, index, mode))),
          h('span', { className: 'nk-media-order-name', title: path }, mediaBasename(path)),
          h('span', { className: 'nk-media-order-actions' },
            h('button', { type: 'button', className: 'outline small', 'data-media-action': 'move-path-up', 'data-path-kind': kind, 'data-path-index': index, 'aria-label': `${mt('moveUp')} ${mediaBasename(path)}`, title: mt('moveUp'), disabled: busy || !!working || index === 0, onClick: () => movePath(kind, index, -1) }, '↑'),
            h('button', { type: 'button', className: 'outline small', 'data-media-action': 'move-path-down', 'data-path-kind': kind, 'data-path-index': index, 'aria-label': `${mt('moveDown')} ${mediaBasename(path)}`, title: mt('moveDown'), disabled: busy || !!working || index === parsed.length - 1, onClick: () => movePath(kind, index, 1) }, '↓'),
            h('button', { type: 'button', className: 'outline small', 'data-media-action': 'remove-path', 'data-path-kind': kind, 'data-path-index': index, 'aria-label': `${mt('remove')} ${mediaBasename(path)}`, title: mt('remove'), disabled: busy || !!working, onClick: () => removePath(kind, index) }, ic('x')))))) : null,
      bad.length ? h('p', { className: 'note up', role: 'alert', 'data-media-invalid': kind }, bad.slice(0, 3).map(row => mt(errorKey, { line: row.line, value: mediaShorten(row.value) })).join('；')) : null)
  }
  const tasks = video.tasks ?? []
  const terminalCount = tasks.filter(task => ['completed', 'failed'].includes(task.status)).length
  const clearDialog = clearOpen ? h('div', { className: 'nk-media-modal-backdrop', onMouseDown: event => { if (event.target === event.currentTarget && !busy && !working) setClearOpen(false) } },
    h('div', { className: 'nk-media-modal', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'nk-media-clear-title', 'aria-describedby': 'nk-media-clear-desc', 'data-media-dialog': 'clear',
      onKeyDown: event => { if (event.key === 'Escape' && !busy && !working) setClearOpen(false) } },
      h('h3', { className: 'nk-media-modal-title', id: 'nk-media-clear-title' }, mt('clearConfirmTitle')),
      h('p', { className: 'sub', id: 'nk-media-clear-desc' }, mt('clearConfirmBody', { count: terminalCount })),
      h('div', { className: 'nk-media-modal-actions' },
        h('button', { type: 'button', className: 'outline', 'data-media-action': 'cancel-clear', disabled: busy || !!working, onClick: () => setClearOpen(false) }, mt('cancel')),
        h('button', { type: 'button', className: 'primary', 'data-media-action': 'confirm-clear', disabled: busy || !!working || terminalCount === 0, autoFocus: true, onClick: () => void clearCompleted() }, mt('clearConfirmAction'))))) : null
  const taskCards = tasks.slice(0, 30).map(task => {
    const status = task.status || 'unknown'
    const progress = Number.isFinite(task.progress) ? Math.max(0, Math.min(100, Math.round(task.progress))) : null
    return h('div', { key: task.id, className: 'nk-media-task', 'data-video-task': task.id, 'data-task-status': status },
      h('div', { className: 'between nk-media-taskhead' },
        h('div', { className: 'row nk-media-tasktitle' },
          h('span', { className: 'nk-media-status', 'data-status': status, 'data-task-status-label': status }, ic(mediaStatusIcon(status)), mt(mediaStatusKey(status))),
          h('strong', { className: 'nk-media-taskmodel' }, task.model || mt('unknownValue'))),
        progress !== null ? h('span', { className: 'sub', 'data-task-progress': progress }, mt('progress', { value: progress })) : null),
      progress !== null ? h('div', { className: 'nk-media-progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': progress }, h('span', { className: 'nk-media-progress-bar', style: { width: `${progress}%` } })) : null,
      h('div', { className: 'sub nk-media-meta' },
        h('span', null, `${mt('taskId')}: ${task.id}`),
        h('span', null, `${mt('createdAt')}: ${mediaTime(task.createdAt)}`),
        h('span', { className: 'tag nk-media-taskline', 'data-task-site': task.site || '' }, ic('globe'), `${mt('taskSite')}: ${task.site || mt('taskSiteUnknown')}`)),
      task.prompt ? h('div', { className: 'nk-media-taskprompt' }, task.prompt) : null,
      h('div', { className: 'nk-media-costrows' },
        h('span', null, `${mt('estimateLabel')}: `, h('b', null, task.estimatedCost?.label ?? mt('priceUnknown'))),
        task.elapsedMs !== null && task.elapsedMs !== undefined ? h('span', null, `${mt('elapsedLabel')}: ${Math.round(task.elapsedMs / 1000)} s`) : null,
        task.actualCost ? h('span', null, `${mt('actualLabel')}: ${task.actualCost.currency} ${task.actualCost.amount}`) : null),
      status === 'completed' && !task.actualCost ? h('div', { className: 'sub' }, mt('actualUnavailable')) : null,
      task.error ? h('div', { className: 'note up', role: 'alert' }, task.error) : null,
      status === 'unknown' ? h('div', { className: 'note nk-media-warn' }, mt('unknownNoRetry')) : null,
      task.localPath
        ? h('div', { className: 'nk-media-path', role: 'status' }, ic('check'), h('span', null, task.localPath), h('span', { className: 'sub' }, mt('autoDownloaded')))
        : status === 'completed'
          ? h('div', { className: 'row nk-media-taskactions' }, h('button', { type: 'button', className: 'primary small', 'data-media-action': 'download-task', 'data-task-id': task.id, disabled: busy || !!working, onClick: () => void saveResult(task) }, ic('download'), mt('download')))
          : null)
  })
  return h('div', { className: 'nk-media nk-stack', 'data-media-panel': 'video' },
    h('section', { className: 'nk-media-card' },
      h('div', { className: 'nk-media-cardhead' },
        h('h2', { className: 'nk-media-cardtitle' }, ic('video'), mt('videoSettings')),
        h('span', { className: 'chip5' }, mt('enabledOnly'))),
      keys.length === 0
        ? h('p', { className: 'note', 'data-media-empty': 'keys' }, mt('noEnabledKeys'))
        : h('div', null,
          h('div', { className: 'setting' },
            h('label', { className: 'nk-media-setting-label' }, mt('videoKey')),
            h('div', { className: 'nk-media-control' },
              h('select', { className: 'nk-media-select', value: selectedKey, disabled: busy || !!working, 'aria-label': mt('videoKey'), 'data-media-field': 'video-key', onChange: event => setKeyId(event.target.value) },
                h('option', { value: '' }, mt('pickKey')),
                keys.map(key => h('option', { key: key.id, value: String(key.id) }, `${key.id} · ${key.name || key.id}${key.group ? ` · ${key.group}` : ''}`))),
              h('button', { type: 'button', className: 'primary small', 'data-media-action': 'save-video-key', disabled: busy || !!working || !selectedKey || selectedKey === savedKey, onClick: () => void saveKey() }, ic('check'), mt('save')))),
          h('div', { className: 'setting' },
            h('span', { className: 'nk-media-setting-label' }, mt('videoModel')),
            h('div', { className: 'nk-media-control' },
              h(ModelPicker, { rows, value: model, onChange: value => void chooseModel(value), priceLabel: mediaVideoPrice, emptyLabel: mt('videoNoModels'), disabled: busy || !!working || !video.keyId || keys.length === 0, label: mt('videoModel') }),
              h('button', { type: 'button', className: 'outline small', 'data-media-action': 'refresh-video-models', disabled: busy || !!working || !video.keyId || keys.length === 0, onClick: () => void loadModels(true) }, ic('refresh-cw'), mt('refreshVideo')))),
          h('div', { className: 'setting' },
            h('span', { className: 'nk-media-setting-label' }, mt('line')),
            h('span', { className: 'tag nk-media-line', 'data-media-line': 'video' }, ic('globe'), h('span', { className: 'nk-media-line-url' }, line || mt('noLine')))),
          h('div', { className: 'setting' },
            h('label', { className: 'nk-media-setting-label' }, mt('outputDir')),
            h('div', { className: 'nk-media-control nk-media-dir' },
              h('input', { className: 'nk-media-input', value: dir, placeholder: mt('outputDirPlaceholder'), disabled: busy || !!working, 'aria-label': mt('outputDir'), 'data-media-field': 'video-dir', onChange: event => setDir(event.target.value) }),
              h('button', { type: 'button', className: 'primary small', 'data-media-action': 'save-video-dir', disabled: busy || !!working, onClick: () => void saveDir() }, ic('check'), mt('save'))))),
      h('p', { className: 'note' }, mt('cacheAt', { time: mediaTime(at) }), ' · ', mt('videoHint')),
      h('p', { className: 'note' }, mt('lineVideoHint'), ' ', mt('lineNote')),
      h('p', { className: 'note' }, mt('outputHint'))),
    h('section', { className: 'nk-media-card', 'data-media-generate': 'video' },
      h('div', { className: 'nk-media-cardhead' },
        h('h2', { className: 'nk-media-cardtitle' }, ic('wand-sparkles'), mt('videoCreate')),
        h('span', { className: 'sub' }, `${mt('line')}: ${line || mt('noLine')}`)),
      h('label', { className: 'field' }, mt('videoPrompt'),
        h('textarea', { className: 'nk-media-prompt', rows: 4, maxLength: 4000, value: prompt, disabled: busy || !!working, placeholder: mt('videoPromptPlaceholder'), 'aria-label': mt('videoPromptAria'), 'data-media-field': 'video-prompt', onChange: event => setPrompt(event.target.value) })),
      h('div', { className: 'fields nk-media-fields' },
        h('label', { className: 'field' }, mt('referenceMode'),
          h('select', { value: mode, disabled: busy || !!working, 'aria-label': mt('referenceMode'), 'data-media-field': 'video-mode', onChange: event => changeMode(event.target.value) },
            modes.map(value => h('option', { key: value, value }, mt(value === 'none' ? 'modeNone' : value === 'start_end' ? 'modeStartEnd' : value === 'references' ? 'modeRefs' : value === 'edit' ? 'modeEdit' : 'modeExtend'))))),
        h('label', { className: 'field' }, mt('seconds'),
          h('select', { value: String(seconds), disabled: busy || !!working || editMode, 'aria-label': mt('seconds'), 'data-media-field': 'video-duration', onChange: event => setSeconds(event.target.value) },
            durationChoices.map(value => h('option', { key: value, value }, value === '-1' ? mt('smartDuration') : mt('secondsValue', { value }))))),
        h('label', { className: 'field' }, mt('resolution'),
          h('select', { value: resolution, disabled: busy || !!working, 'aria-label': mt('resolution'), 'data-media-field': 'video-resolution', onChange: event => setResolution(event.target.value) },
            resolutionChoices.map(value => h('option', { key: value, value }, value)))),
        happyWan
          ? h('label', { className: 'field' }, mt('ratio'),
            h('select', { value: editMode ? 'adaptive' : ratio, disabled: busy || !!working || editMode, 'aria-label': mt('ratio'), 'data-media-field': 'video-ratio', onChange: event => setRatio(event.target.value) },
              (editMode ? ['adaptive'] : NK_HW_RATIOS).map(value => h('option', { key: value, value }, value === 'adaptive' ? mt('ratioAdaptive') : value))))
          : h('label', { className: 'field' }, mt('aspect'),
            h('select', { value: aspect, disabled: busy || !!working, 'aria-label': mt('aspect'), 'data-media-field': 'video-aspect', onChange: event => setAspect(event.target.value) },
              h('option', { value: 'landscape' }, mt('landscape')), h('option', { value: 'portrait' }, mt('portrait'))))),
      happyWan ? h('div', { className: 'nk-media-switches' },
        h('label', { className: 'nk-media-switchrow' }, h('span', null, mt('generateAudio')), h('input', { type: 'checkbox', className: 'switch', role: 'switch', checked: generateAudio, disabled: busy || !!working, 'aria-label': mt('generateAudio'), 'data-media-field': 'video-audio', onChange: event => setGenerateAudio(event.target.checked === true) })),
        h('label', { className: 'nk-media-switchrow' }, h('span', null, mt('watermark')), h('input', { type: 'checkbox', className: 'switch', role: 'switch', checked: watermark, disabled: busy || !!working, 'aria-label': mt('watermark'), 'data-media-field': 'video-watermark', onChange: event => setWatermark(event.target.checked === true) })),
        h('p', { className: 'sub nk-media-hwhint' }, mt('happyWanHint'))) : null,
      mode === 'none' ? null : h('div', { className: 'nk-media-pathsection' },
        h('div', { className: 'between nk-media-pathhead' }, h('span', { className: 'nk-media-strong' }, mt('orderTitle')), h('span', { className: 'sub' }, mt('orderNote'))),
        use.images ? renderPathBlock('images', mode === 'start_end' ? mt('firstFrame') + ' / ' + mt('lastFrame') : mt('imagePaths'), mode === 'start_end' ? mt('imagePathsStartEndHint') : mt('imagePathsHint'), mode === 'start_end' ? mt('imagePathsPlaceholder') : mt('imagePathsPlaceholder'), false) : null,
        use.videos ? renderPathBlock('videos', mt('videoPaths'), happyWan ? mt('videoPathsHintHw') : mt('videoPathsHintNative'), happyWan ? mt('videoPathsPlaceholderHw') : mt('videoPathsPlaceholderNative'), !happyWan) : null,
        use.audio ? renderPathBlock('audios', mt('audioPaths'), mt('audioPathsHint'), mt('audioPathsPlaceholder'), false) : null,
        happyWan && (mode === 'edit' || mode === 'extend') ? h('p', { className: 'note up nk-media-editnote' }, ic('circle-alert'), mt('editHint')) : null,
       localOrder.length && !quoteFresh ? h('div', { className: 'nk-media-orderpreview', 'data-media-local-order': '' },
          h('div', { className: 'between' }, h('span', { className: 'nk-media-strong' }, `${mt('orderTitle')} · ${mt('orderCount', { count: localOrder.length })}`)),
          mediaOrderList(localOrder, { 'data-media-order': 'all' })) : null),
      errors.length ? h('p', { className: 'note up nk-media-validation', role: 'alert', 'data-media-validation': 'error' }, errors.map(message => h('span', { key: message, className: 'nk-media-errorline' }, message))) : null,
      quoteFresh ? h('div', { className: 'nk-media-quote', 'data-media-quote': '', 'data-quote-id': quote.quoteId },
        h('div', { className: 'between nk-media-quotehead' },
          h('span', { className: 'nk-media-quotetitle' }, ic('wallet'), mt('quoteTitle')),
          h('strong', { className: 'nk-media-amount', 'data-quote-amount': '' }, estimateLabel)),
        quote.estimate?.detail ? h('p', { className: 'sub nk-media-quotedetail' }, quote.estimate.detail) : null,
        unknownEstimate ? h('p', { className: 'note nk-media-warn' }, mt('estimateUnknownNote')) : null,
        quoteOrder.length ? h('div', { className: 'nk-media-quoteorder' },
          h('div', { className: 'between' }, h('span', { className: 'nk-media-strong' }, `${mt('orderTitle')} · ${mt('orderCount', { count: quoteOrder.length })}`), h('span', { className: 'sub' }, mt('orderNote'))),
          mediaOrderList(quoteOrder, { 'data-media-order': 'quote' })) : null,
        quote.pricingChanged ? h('p', { className: 'note nk-media-warn' }, mt('pricingChanged')) : null,
        needsOrderConfirmation ? h('div', { className: 'notice nk-media-orderbox', 'data-media-order-required': '' },
          h('div', { className: 'row nk-media-orderwarn' }, ic('circle-alert'), h('strong', null, mt('orderConfirmTitle'))),
          h('label', { className: 'nk-media-confirm' },
            h('input', { type: 'checkbox', checked: orderConfirmed, disabled: busy || !!working, 'data-media-action': 'confirm-order', 'data-order-count': quoteOrder.length, onChange: event => setOrderConfirmed(event.target.checked === true) }),
            h('span', null, mt('orderConfirmLabel', { count: quoteOrder.length }))),
          orderConfirmed ? null : h('p', { className: 'sub nk-media-orderreq' }, mt('orderRequired'))) : null,
        h('div', { className: 'between nk-media-quotefoot' },
          h('span', { className: 'sub', 'data-quote-expiry': '' }, quote.expiresAt ? mt('quoteExpires', { time: mediaTime(quote.expiresAt) }) : mt('quoteInvalidNote')),
          h('span', { className: 'sub' }, mt('submitHint')))) : null,
      h('div', { className: 'row wrap nk-media-quotebar' },
        quoteFresh
          ? h('button', { type: 'button', className: 'outline', 'data-media-action': 'estimate-video', disabled: busy || !!working || errors.length > 0, onClick: () => void estimate() }, ic('refresh-cw'), working === 'estimate' ? mt('estimating') : mt('reestimate'))
          : h('button', { type: 'button', className: 'primary', 'data-media-action': 'estimate-video', disabled: !canEstimate, onClick: () => void estimate() }, ic('wallet'), working === 'estimate' ? mt('estimating') : mt('estimateAction')),
        quoteFresh ? h('button', { type: 'button', className: 'primary', 'data-media-action': 'submit-video', disabled: !canSubmit, onClick: () => void submit() }, ic('send'), working === 'submit' ? mt('submitting') : mt('submitWithEstimate', { estimate: estimateLabel })) : null,
        h('span', { className: 'sub' }, mt('estimatingHint'))),
      h('p', { className: 'sub nk-media-footnote' }, mt('quoteInvalidNote'))),
    h('section', { className: 'nk-media-card', 'data-media-tasks': 'video' },
      h('div', { className: 'nk-media-cardhead' },
        h('h2', { className: 'nk-media-cardtitle' }, ic('list'), mt('videoTasks'), h('span', { className: 'chip5' }, String(tasks.length))),
        h('div', { className: 'row nk-media-tasktools' },
          h('button', { type: 'button', className: 'outline small', 'data-media-action': 'refresh-tasks', disabled: busy || !!working, onClick: () => void refreshTasks() }, ic('refresh-cw'), mt('refreshTasks')),
          h('button', { type: 'button', className: 'outline small', 'data-media-action': 'clear-completed', disabled: busy || !!working || terminalCount === 0, onClick: () => setClearOpen(true) }, ic('trash-2'), mt('clearCompleted')))),
      h('p', { className: 'note' }, mt('tasksNote')),
      taskCards.length ? h('div', { className: 'nk-media-tasks' }, taskCards) : h('div', { className: 'empty nk-media-empty' }, ic('inbox'), h('p', null, mt('noTasks')))),
    clearDialog)
}

function CostTab({ info, busy, run, setInfo, setNotice }) {
  const cost = info.cost ?? {}
  const available = cost.available === true
  const [minutes, setMinutes] = React.useState(() => String(cost.refreshMinutes ?? ''))
  const [working, setWorking] = React.useState('')
  const inFlight = React.useRef(false)
  React.useEffect(() => {
    if (cost.refreshMinutes !== undefined && cost.refreshMinutes !== null) setMinutes(String(cost.refreshMinutes))
  }, [cost.refreshMinutes])
  const rawMinutes = String(minutes).trim()
  const intervalValid = /^\d+$/.test(rawMinutes) && Number(rawMinutes) >= 1 && Number(rawMinutes) <= 1440
  const status = cost.status === 'bound' ? 'bound' : cost.status === 'bound-partial' ? 'boundPartial' : cost.status === 'bound-stale' ? 'stale' : cost.status === 'waiting' ? 'waiting' : cost.status === 'pending' ? 'pending' : cost.status === 'error' ? 'syncError' : cost.status === 'paused' ? 'paused' : 'unbound'
  const statusText = mt(`cost${status.charAt(0).toUpperCase()}${status.slice(1)}`)
  const conflicts = Array.isArray(cost.conflicts) ? cost.conflicts.length : 0
  const unavailable = Array.isArray(cost.unavailable) ? cost.unavailable.length : 0
  const save = async () => {
    if (!intervalValid) { setNotice(mt('costInvalidInterval')); return }
    if (busy || working || inFlight.current || !available) return
    inFlight.current = true; setWorking('save')
    try {
      const result = await run(async () => {
        const data = await call('saveCostBinding', { refreshMinutes: Number(rawMinutes) })
        setInfo(await call('describe'))
        return data
      })
      if (result !== undefined) setNotice(mt('costSaved'))
    } finally { inFlight.current = false; setWorking('') }
  }
  const refresh = async () => {
    if (busy || working || inFlight.current || !available) return
    inFlight.current = true; setWorking('refresh')
    try {
      const result = await run(async () => { await call('refresh'); setInfo(await call('describe')); return true })
      if (result) setNotice(mt('costRefreshDone'))
    } finally { inFlight.current = false; setWorking('') }
  }
  return h('div', { className: 'nk-media nk-stack nk-media-cost', 'data-media-root': 'cost' },
    h('section', { className: 'nk-media-card' },
      h('div', { className: 'nk-media-cardhead' },
        h('h2', { className: 'nk-media-cardtitle' }, ic('wallet'), mt('costTitle')),
        h('span', { className: 'tag nk-media-service' }, mt('costService'))),
      h('div', { className: 'setting' },
        h('b', null, mt('costPlugin')),
        h('span', { className: available ? 'ok nk-media-state' : 'up nk-media-state', 'data-cost-available': available ? 'true' : 'false' }, ic(available ? 'plug' : 'cloud-off'), mt(available ? 'costReady' : 'costMissing'))),
      h('div', { className: 'setting' },
        h('b', null, mt('costStatus')),
        h('span', { className: 'nk-media-status', 'data-status': cost.status || 'unbound', 'data-cost-status': cost.status || 'unbound' }, ic(available ? 'check' : 'circle-alert'), statusText)),
      available ? null : h('p', { className: 'note up' }, mt(cost.reason === 'unsupported' ? 'costUnsupported' : 'costMissingHint')),
      h('p', { className: 'note' }, mt('costAutomatic')),
      h('div', { className: 'setting' },
        h('label', { className: 'nk-media-setting-label' }, mt('costInterval')),
        h('div', { className: 'nk-media-control' },
          h('input', { className: 'nk-media-number', type: 'number', min: 1, max: 1440, step: 1, value: minutes, disabled: busy || !!working || !available, 'aria-label': mt('costInterval'), 'data-media-field': 'cost-interval', onChange: event => setMinutes(event.target.value) }),
          h('span', { className: 'sub' }, mt('costIntervalUnit')))),
      h('p', { className: 'note' }, mt('costIntervalHint')),
      h('div', { className: 'nk-media-stats' },
        h('div', { className: 'nk-media-stat' }, h('b', { 'data-cost-stat': 'registeredCount' }, String(cost.registeredCount ?? 0)), h('span', null, mt('costRegistered', { count: cost.registeredCount ?? 0 }))),
        h('div', { className: 'nk-media-stat' }, h('b', { 'data-cost-stat': 'confirmedCount' }, String(cost.confirmedCount ?? 0)), h('span', null, mt('costConfirmed', { count: cost.confirmedCount ?? 0 }))),
        h('div', { className: 'nk-media-stat' }, h('b', { 'data-cost-stat': 'conflicts' }, String(conflicts)), h('span', null, mt('costConflicts', { count: conflicts }))),
        h('div', { className: 'nk-media-stat' }, h('b', { 'data-cost-stat': 'unavailable' }, String(unavailable)), h('span', null, mt('costUnavailable', { count: unavailable })))),
      h('p', { className: 'note' }, mt('costScope')),
      cost.message ? h('p', { className: 'note nk-media-costmessage', role: 'status' }, cost.message) : null,
      intervalValid ? null : h('p', { className: 'note up', role: 'alert' }, mt('costInvalidInterval')),
      h('div', { className: 'row wrap nk-media-costactions' },
        h('button', { type: 'button', className: 'outline', 'data-media-action': 'refresh-cost', disabled: busy || !!working || !available, onClick: () => void refresh() }, ic('refresh-cw'), working === 'refresh' ? mt('costRefresh') + '…' : mt('costRefresh')),
        h('button', { type: 'button', className: 'primary', 'data-media-action': 'save-cost', disabled: busy || !!working || !available || !intervalValid, onClick: () => void save() }, ic('check'), mt('costSave')))))
}
