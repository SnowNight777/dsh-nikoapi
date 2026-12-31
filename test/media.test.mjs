/* NikoAPI v0.2.0 media & billing regressions (ui/media.js, ui/media.css).
 * No browser, network or paid call: a tiny React hook runner renders the factory fragments against
 * a scripted Host `call`, asserting request shapes, confirmation gates, line isolation and costs. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const mediaSource = await readFile(new URL('../ui/media.js', import.meta.url), 'utf8')
const cssSource = await readFile(new URL('../ui/media.css', import.meta.url), 'utf8')
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value))
const sleep = () => new Promise(resolve => setTimeout(resolve, 0))
async function settle(rounds = 10) { for (let index = 0; index < rounds; index++) await sleep() }

function baseInfo() {
  return {
    site: { origin: 'https://mgmt.example' },
    lines: { chat: 'https://chat.example', image: 'https://img.example', video: 'https://vid.example' },
    image: {
      keyId: 11, model: 'gpt-image-2', dir: 'D:\\NikoAPI', at: '2026-12-30T10:00:00.000Z',
      models: [{ id: 'gpt-image-2', name: 'GPT Image 2', perCall: 0.3 }, { id: 'gemini-image', name: 'Gemini Image', perCall: null }],
      keys: [
        { id: 11, name: '图像与视频', group: '创作', status: 'enabled' },
        { id: 12, name: '停用 Key', group: '创作', status: 'disabled' },
        { id: 13, name: '日常开发', group: '日常', status: 'enabled' },
      ],
    },
    video: {
      keyId: 11, model: 'happywan', at: '2026-12-30T10:00:00.000Z',
      models: [{ id: 'happywan', name: 'HappyWan', priceLabel: '0.5元/秒' }, { id: 'veo-3.1-fast', name: 'Veo 3.1 Fast', priceLabel: '0.24元/秒' }],
      tasks: [],
    },
    cost: { available: true, refreshMinutes: 15, status: 'bound', registeredCount: 3, confirmedCount: 5, conflicts: [{ reason: 'manual' }], unavailable: [], message: '已绑定示例' },
  }
}

function createHarness() {
  const state = {
    info: null, notice: '', error: null, busy: false, calls: [], responders: new Map(), intervals: new Map(), timerSeq: 0,
    notify: () => {}, runs: 0, renderError: null,
  }
  const instances = new Map()
  let current = null, rendering = false, dirty = false, queued = false, rootElement = null, rootTree = null
  let pendingEffects = [], visited = new Set(), idSeq = 0

  function cleanupInstance(instance) {
    for (const hook of instance.hooks) {
      if (hook && hook.kind === 'effect' && typeof hook.cleanup === 'function') {
        try { hook.cleanup() } catch {}
        hook.cleanup = null
      }
    }
  }
  const React = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      const source = props || {}
      const { key = null, ...rest } = source
      if (children.length === 1) rest.children = children[0]
      else if (children.length > 1) rest.children = children
      return { type, props: rest, key }
    },
    useState(initial) {
      const instance = current, index = instance.index++
      if (!(index in instance.hooks)) instance.hooks[index] = typeof initial === 'function' ? initial() : initial
      const set = value => {
        const next = typeof value === 'function' ? value(instance.hooks[index]) : value
        if (Object.is(next, instance.hooks[index])) return
        instance.hooks[index] = next
        schedule()
      }
      return [instance.hooks[index], set]
    },
    useRef(initial) {
      const instance = current, index = instance.index++
      if (!(index in instance.hooks)) instance.hooks[index] = { current: initial }
      return instance.hooks[index]
    },
    useEffect(fn, deps) {
      const instance = current, index = instance.index++
      const previous = instance.hooks[index]
      const nextDeps = Array.isArray(deps) ? deps.slice() : null
      const changed = !previous || !nextDeps || !previous.deps || nextDeps.length !== previous.deps.length || nextDeps.some((item, at) => !Object.is(item, previous.deps[at]))
      instance.hooks[index] = { kind: 'effect', fn, deps: nextDeps, cleanup: previous?.cleanup ?? null, changed }
      if (changed) pendingEffects.push({ instance, index })
    },
    useCallback(fn, deps) {
      const instance = current, index = instance.index++, previous = instance.hooks[index]
      if (previous && deps && previous.deps && deps.length === previous.deps.length && deps.every((item, at) => Object.is(item, previous.deps[at]))) return previous.fn
      instance.hooks[index] = { fn, deps: deps ? deps.slice() : null }
      return fn
    },
    useMemo(factory, deps) {
      const instance = current, index = instance.index++, previous = instance.hooks[index]
      if (previous && deps && previous.deps && deps.length === previous.deps.length && deps.every((item, at) => Object.is(item, previous.deps[at]))) return previous.value
      const value = factory()
      instance.hooks[index] = { value, deps: deps ? deps.slice() : null }
      return value
    },
    useId() {
      const instance = current, index = instance.index++
      if (!(index in instance.hooks)) instance.hooks[index] = 'id-' + (++idSeq)
      return instance.hooks[index]
    },
  }
  const h = React.createElement

  function getInstance(path, type) {
    let instance = instances.get(path)
    if (instance && instance.type !== type) { cleanupInstance(instance); instance = null }
    if (!instance) { instance = { type, hooks: [], index: 0, path }; instances.set(path, instance) }
    return instance
  }
  function renderNode(element, path) {
    if (element === null || element === undefined || typeof element === 'boolean') return null
    if (typeof element === 'string' || typeof element === 'number') return { text: String(element) }
    if (Array.isArray(element)) {
      const children = []
      element.forEach((child, index) => { const node = renderNode(child, path + '/' + (child && child.key !== null && child.key !== undefined ? child.key : index)); if (node) children.push(node) })
      return { tag: '#fragment', props: {}, children }
    }
    if (element.type === React.Fragment) return renderNode(element.props.children, path + '/fragment')
    if (typeof element.type === 'function') {
      const instance = getInstance(path, element.type)
      visited.add(path)
      instance.index = 0
      const previous = current
      current = instance
      let output
      try { output = element.type(element.props || {}) } finally { current = previous }
      return renderNode(output, path + '>')
    }
    const props = { ...(element.props || {}) }
    const raw = props.children
    delete props.children
    const children = []
    const list = Array.isArray(raw) ? raw : [raw]
    list.forEach((child, index) => {
      if (Array.isArray(child)) child.forEach((item, at) => { const node = renderNode(item, path + '/' + index + ':' + at); if (node) children.push(node) })
      else { const node = renderNode(child, path + '/' + (child && child.key !== null && child.key !== undefined ? child.key : index)); if (node) children.push(node) }
    })
    return { tag: element.type, props, children }
  }
  function rerender() {
    if (!rootElement) return
    let guard = 0
    rendering = true
    try {
      do {
        dirty = false; pendingEffects = []; visited = new Set(); current = null
        rootTree = renderNode(rootElement, 'root')
        for (const [path, instance] of [...instances]) if (!visited.has(path)) { cleanupInstance(instance); instances.delete(path) }
        const effects = pendingEffects; pendingEffects = []
        for (const item of effects) {
          const hook = item.instance.hooks[item.index]
          if (!hook || hook.kind !== 'effect' || !hook.changed) continue
          if (typeof hook.cleanup === 'function') { try { hook.cleanup() } catch {} }
          hook.changed = false
          let cleanup = null
          try { cleanup = hook.fn() } catch (error) { state.renderError = error; throw error }
          hook.cleanup = typeof cleanup === 'function' ? cleanup : null
        }
        guard++
      } while (dirty && guard < 100)
    } finally { rendering = false; current = null }
  }
  function schedule() {
    dirty = true
    if (rendering) return
    if (!queued) { queued = true; queueMicrotask(() => { queued = false; try { rerender() } catch (error) { state.renderError = error; state.error = error } }) }
  }

  state.setInfo = info => { state.info = info; state.notify() }
  state.setNotice = notice => { state.notice = notice; state.notify() }
  state.run = async work => { state.runs++; state.error = null; try { return await work() } catch (error) { state.error = error; return undefined } }
  state.call = async (method, params = {}) => {
    const parameters = clone(params) ?? {}
    state.calls.push({ method, params: parameters })
    const entry = state.responders.get(method)
    if (entry) {
      const responder = entry.queue ? (entry.queue.length > 1 ? entry.queue.shift() : entry.queue[0]) : entry.fn
      const value = typeof responder === 'function' ? await responder(clone(parameters) ?? {}, state) : clone(responder)
      return clone(value)
    }
    if (method === 'describe') return clone(state.info)
    throw new Error(`unexpected call: ${method}`)
  }
  state.setResponders = responders => {
    state.responders = new Map()
    for (const [method, responder] of Object.entries(responders || {})) {
      state.responders.set(method, Array.isArray(responder) ? { queue: responder.slice() } : { fn: responder })
    }
  }
  function Harness({ component }) {
    const [, setVersion] = React.useState(0)
    state.notify = () => setVersion(value => value + 1)
    return h('div', { className: 'niko-page', 'data-test-harness': '' },
      h(component, { info: state.info, busy: state.busy, run: state.run, setInfo: state.setInfo, setNotice: state.setNotice }),
      h('div', { 'data-test-notice': '' }, state.notice || ''),
      h('div', { 'data-test-error': '' }, state.error ? String(state.error.message ?? state.error) : ''))
  }

  const sandbox = {
    React, h, ic: name => h('svg', { className: 'ic', 'data-icon': name }),
    call: (method, params) => state.call(method, params),
    document: { documentElement: { lang: 'zh-CN' } }, console,
    setInterval(fn, ms) { const id = ++state.timerSeq; state.intervals.set(id, { fn, ms }); return id },
    clearInterval(id) { state.intervals.delete(id) },
    setTimeout, clearTimeout, queueMicrotask,
  }
  const context = vm.createContext(sandbox)
  state.media = vm.runInContext('(function(){' + mediaSource + '\nreturn { ImageTab, GenerationTab, VideoTab, CostTab, ModelPicker, mediaBuildVideoPayload, mediaValidateVideoInput, mediaDurationChoices, mediaNormalizeOrder, mediaModeOptions }; })()', context)

  function walk(node, out = []) {
    if (!node) return out
    if (node.text !== undefined) { out.push(node); return out }
    out.push(node)
    for (const child of node.children || []) walk(child, out)
    return out
  }
  const hostNodes = () => walk(rootTree).filter(node => typeof node.tag === 'string' && !node.tag.startsWith('#'))
  function text(node) {
    if (node === null || node === undefined) return ''
    if (node.text !== undefined) return node.text
    return (node.children || []).map(text).join('')
  }
  const find = predicate => hostNodes().find(predicate) || null
  const findAll = predicate => hostNodes().filter(predicate)
  const byAction = action => findAll(node => node.props['data-media-action'] === action)
  const action = name => find(node => node.props['data-media-action'] === name)
  const field = name => find(node => node.props['data-media-field'] === name)
  const options = select => (select?.children || []).filter(child => child.tag === 'option').map(child => ({ value: child.props.value, text: text(child) }))
  function click(node) {
    assert(node, 'click target is missing')
    assert(!node.props.disabled, `click target is disabled: ${text(node) || node.props['data-media-action'] || node.tag}`)
    return node.props.onClick?.({ target: node, currentTarget: node, preventDefault() {}, stopPropagation() {} })
  }
  function change(node, value) {
    assert(node, 'change target is missing')
    assert(!node.props.disabled, `change target is disabled: ${node.props['data-media-field'] || node.tag}`)
    return node.props.onChange?.({ target: { value, checked: value === true, files: [] }, currentTarget: node })
  }
  async function tick(ms) {
    for (const interval of [...state.intervals.values()]) if (interval.ms === ms) await interval.fn()
    await settle()
  }
  function mount(component, info, responders = {}, options = {}) {
    state.info = clone(info); state.calls = []; state.notice = ''; state.error = null; state.renderError = null
    state.setResponders(responders)
    if (options.lang) sandbox.document.documentElement.lang = options.lang
    rootElement = h(Harness, { component })
    rerender()
    return api
  }
  const api = {
    state, mount, find, findAll, byAction, action, field, options, text, click, change, tick, settle,
    notice: () => text(find(node => 'data-test-notice' in node.props)),
    errorText: () => text(find(node => 'data-test-error' in node.props)),
    calls: method => state.calls.filter(call => call.method === method),
    lastCall: method => [...state.calls].reverse().find(call => call.method === method),
    quote: () => find(node => 'data-media-quote' in node.props),
    setInfo: async info => { state.setInfo(clone(info)); await settle() },
  }
  return api
}

const results = []
async function test(name, fn) {
  try { await fn(); results.push({ name, ok: true }); console.log('PASS', name) }
  catch (error) { results.push({ name, ok: false }); console.error('FAIL', name, '\n ', error?.stack || error); }
}

// ---------------------------------------------------------------------------------------------
await test('fragment contract: classic factory fragment, media-only calls, no site/token settings', async () => {
  assert(!/^\s*(import|export)\s/m.test(mediaSource), 'media.js must stay a classic factory fragment')
  assert(!/\bsiteSave\b/.test(mediaSource), 'siteSave must not be referenced')
  assert(!/\bmanagementToken\b|\bsiteOrigin\b|\btokenLabel\b|\btokenPlaceholder\b/.test(mediaSource), 'no management token/site settings in media.js')
  assert(!/\bfetch\s*\(/.test(mediaSource), 'media.js must use the factory call() transport only')
  const methods = [...new Set([...mediaSource.matchAll(/\bcall\('([A-Za-z]+)'/g)].map(match => match[1]))].sort()
  const allowed = ['describe', 'imageModels', 'imageSave', 'refresh', 'saveCostBinding', 'videoClearCompleted', 'videoDownload', 'videoEstimate', 'videoModelSave', 'videoModels', 'videoSave', 'videoStatus', 'videoSubmit']
  assert.deepEqual(methods, allowed, 'only media/cost Host operations may be called')
})

await test('CSS contract: every media rule stays under .niko-page', async () => {
  const stripped = cssSource.replace(/\/\*[\s\S]*?\*\//g, '')
  const unwrapped = stripped.replace(/@media[^{]*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g, (_, inner) => inner)
  assert(!/@media[^{]*\{[^{}]*\{[^{}]*\{/.test(stripped.replace(/@media[^{]*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g, '$1')) , 'no nested media blocks expected')
  let selectors = 0
  for (const match of unwrapped.matchAll(/([^{}]+)\{/g)) {
    for (const part of match[1].split(',')) {
      const selector = part.trim()
      if (!selector) continue
      selectors++
      assert(selector.startsWith('.niko-page'), `unscoped selector: ${selector}`)
      assert(!/^(html|body|:root)\b/.test(selector), `global selector: ${selector}`)
    }
  }
  assert(selectors > 80, 'expected a complete media stylesheet')
  assert(!/@keyframes/.test(stripped), 'no global keyframes in media.css')
})

await test('pure request helpers: exact Host contract for HappyWan and native models', async () => {
  const { mediaBuildVideoPayload: build, mediaValidateVideoInput: validate, mediaNormalizeOrder: normalize, mediaDurationChoices: durations } = createHarness().state.media
  const happy = build({ model: 'happywan', prompt: '  星空  ', seconds: '-1', resolution: '720p', aspect: 'landscape', ratio: '9:16', generateAudio: true, watermark: true, mode: 'references', imagePaths: 'D:\\a.png\n\n/opt/b.png', videoPaths: '/opt/v.mp4', audioPaths: '/opt/a.mp3\n' })
   assert.deepEqual(clone(happy), { model: 'happywan', prompt: '星空', seconds: -1, resolution: '720p', ratio: '9:16', aspect: 'portrait', generateAudio: true, watermark: true, referenceMode: 'references', referenceImagePaths: ['D:\\a.png', '/opt/b.png'], referenceVideos: ['/opt/v.mp4'], referenceAudioPaths: ['/opt/a.mp3'] })
  assert.equal('duration' in happy, false, 'seconds is the single duration field')
  const native = build({ model: 'veo-3.1-fast', prompt: '湖畔', seconds: '4', resolution: '1080p', aspect: 'portrait', ratio: '9:16', generateAudio: true, watermark: true, mode: 'start_end', imagePaths: '/opt/a.png\n/opt/b.png', videoPaths: '/opt/ignored.mp4', audioPaths: '/opt/ignored.mp3' })
   assert.deepEqual(clone(native), { model: 'veo-3.1-fast', prompt: '湖畔', seconds: 4, resolution: '1080p', aspect: 'portrait', referenceMode: 'start_end', referenceImagePaths: ['/opt/a.png', '/opt/b.png'] })
  for (const key of ['ratio', 'generateAudio', 'watermark', 'referenceAudioPaths', 'referenceVideos']) assert.equal(key in native, false, `${key} must not leak to non-HappyWan`)
  const edit = build({ model: 'happywan', prompt: '改', seconds: '-1', resolution: '480p', ratio: '16:9', mode: 'edit', imagePaths: '', videoPaths: '/opt/src.mp4', audioPaths: '' })
   assert.equal(edit.ratio, 'adaptive'); assert.equal(edit.seconds, -1); assert.deepEqual(clone(edit.referenceVideos), ['/opt/src.mp4'])
  const none = build({ model: 'happywan', prompt: '纯文本', seconds: '5', resolution: '720p', ratio: '16:9', mode: 'none', imagePaths: '/opt/leftover.png', videoPaths: '/opt/leftover.mp4', audioPaths: '/opt/leftover.mp3' })
  assert.equal('referenceImagePaths' in none, false); assert.equal('referenceVideos' in none, false); assert.equal('referenceAudioPaths' in none, false)
   assert.deepEqual(clone(durations({ happyWan: true, mode: 'references' }).slice(0, 3)), ['-1', '2', '3']); assert.deepEqual(clone(durations({ happyWan: true, mode: 'edit' })), ['-1'])
   assert.deepEqual(clone(durations({ happyWan: false, mode: 'start_end', imageCount: 2 })), ['4', '6']); assert.deepEqual(clone(durations({ happyWan: false, mode: 'references' })), ['8'])
  assert.equal(validate({ model: 'happywan', prompt: 'x', mode: 'references', imagePaths: 'relative.png', videoPaths: '', audioPaths: '' }).length, 1)
  assert.equal(validate({ model: 'happywan', prompt: 'x', mode: 'references', imagePaths: '', videoPaths: 'https://example.com/a.mp4', audioPaths: '' }).length, 1, 'HappyWan rejects URLs')
   assert.deepEqual(clone(validate({ model: 'veo-3.1-fast', prompt: 'x', mode: 'references', imagePaths: '/opt/a.png', videoPaths: 'https://example.com/a.mp4', audioPaths: '' })), [], 'native accepts HTTPS reference videos')
  assert.equal(validate({ model: 'happywan', prompt: 'x', mode: 'edit', imagePaths: '', videoPaths: '', audioPaths: '' }).length, 1, 'edit needs one source video')
  assert.equal(validate({ model: 'happywan', prompt: 'x', mode: 'edit', imagePaths: '', videoPaths: '/a.mp4\n/b.mp4', audioPaths: '' }).length, 1, 'edit accepts only one source video')
  assert.equal(validate({ model: 'happywan', prompt: 'x', mode: 'start_end', imagePaths: '', videoPaths: '', audioPaths: '' }).length, 1)
  const order = normalize([{ position: 1, type: 'image', filename: 'a.png', role: 'first_frame', label: '首帧' }, { position: 2, type: 'video', filename: 'clip.mp4', durationSeconds: 5.25 }, { position: 3, type: 'audio', filename: 'v.mp3' }])
   assert.deepEqual(clone(order.map(row => [row.label, row.roleLabel, row.filename])), [['首帧', '首帧', 'a.png'], ['视频1', '参考视频', 'clip.mp4'], ['音频1', '参考音频', 'v.mp3']])
})

// ---------------------------------------------------------------------------------------------
await test('generation settings: enabled Keys only, per-media lines, saves and model pickers', async () => {
  const harness = createHarness()
  const info = baseInfo()
  const responders = {
     imageSave: (params, state) => {
       if (params.keyId === 13) state.info.image.keyId = 13
      if (params.model !== undefined) state.info.image.model = params.model
      if (params.dir !== undefined) state.info.image.dir = params.dir
      return state.info.image
    },
    imageModels: () => ({ rows: [{ id: 'gemini-image', name: 'Gemini Image', perCall: null }], at: '2026-12-30T11:00:00.000Z', model: 'gemini-image' }),
    videoSave: (params, state) => { state.info.video.keyId = params.keyId; state.info.video.model = 'veo-3.1-fast'; state.info.video.models = [{ id: 'veo-3.1-fast', name: 'Veo 3.1 Fast', priceLabel: '0.24元/秒' }, { id: 'happywan', name: 'HappyWan', priceLabel: '0.5元/秒' }]; return state.info.video },
    videoModels: () => ({ rows: [{ id: 'veo-3.1-fast', name: 'Veo 3.1 Fast', priceLabel: '0.24元/秒' }, { id: 'happywan', name: 'HappyWan', priceLabel: '0.5元/秒' }], at: '2026-12-30T11:10:00.000Z', model: 'veo-3.1-fast' }),
    videoModelSave: (params, state) => { state.info.video.model = params.model; return state.info.video },
  }
  harness.mount(harness.state.media.GenerationTab, info, responders)
  await settle()
  const keySelect = harness.field('image-key')
  assert.deepEqual(harness.options(keySelect).map(option => option.value), ['', '11', '13'], 'disabled Key #12 is not offered')
  assert.equal(keySelect.props.value, '11')
  assert(harness.text(harness.find(node => node.props['data-media-line'] === 'image')).includes('https://img.example'))
  assert(!harness.text(harness.find(node => node.props['data-media-line'] === 'image')).includes('mgmt.example'))
  assert.equal(harness.action('save-image-key').props.disabled, true, 'unchanged Key save disabled')
  harness.change(keySelect, '13'); await settle()
  assert.equal(harness.action('save-image-key').props.disabled, false)
  harness.click(harness.action('save-image-key')); await settle()
  assert.deepEqual(harness.calls('imageSave').map(call => call.params), [{ keyId: 13 }])
  assert.deepEqual(harness.calls('imageModels').map(call => call.params), [{ force: false }])
  assert(harness.calls('describe').length >= 2)
  assert.equal(harness.notice(), '图片生成设置已保存')
  // pick a different image model through the listbox
  const picker = harness.find(node => node.props['data-media-picker'] === '默认图片模型')
  harness.click(harness.find(node => node.tag === 'button' && node.props['aria-haspopup'] === 'listbox' && node.props['aria-label'] === '默认图片模型'))
  await settle()
  harness.click(harness.find(node => node.props['data-media-option'] === 'gemini-image')); await settle()
  assert.deepEqual(harness.calls('imageSave').at(-1).params, { model: 'gemini-image' })
  // save output directory
  harness.change(harness.field('dir'), 'D:\\NikoAPI2'); await settle()
  harness.click(harness.action('save-dir')); await settle()
  assert.deepEqual(harness.calls('imageSave').at(-1).params, { dir: 'D:\\NikoAPI2' })
  // switch to video generation: video line must be its own origin, never image or management
  harness.click(harness.find(node => node.props['data-media-tab'] === 'video')); await settle()
  const videoLine = harness.find(node => node.props['data-media-line'] === 'video')
  assert(harness.text(videoLine).includes('https://vid.example'))
  assert(!harness.text(videoLine).includes('img.example') && !harness.text(videoLine).includes('mgmt.example'))
  const videoKey = harness.field('video-key')
  assert.deepEqual(harness.options(videoKey).map(option => option.value), ['', '11', '13'])
  harness.change(videoKey, '13'); await settle()
  harness.click(harness.action('save-video-key')); await settle()
  assert.deepEqual(harness.calls('videoSave').map(call => call.params), [{ keyId: 13 }])
  assert(harness.calls('videoModels').length >= 1)
  assert.equal(harness.state.info.video.keyId, 13)
  harness.click(harness.find(node => node.tag === 'button' && node.props['aria-label'] === '默认视频模型')); await settle()
  harness.click(harness.find(node => node.props['data-media-option'] === 'happywan')); await settle()
  assert.deepEqual(harness.calls('videoModelSave').map(call => call.params), [{ model: 'happywan' }])
  for (const call of harness.state.calls) {
    for (const forbidden of ['site', 'origin', 'siteOrigin', 'managementToken', 'token']) assert.equal(forbidden in call.params, false, `${forbidden} must never be sent by media UI`)
  }
  assert.equal(harness.errorText(), '')
})

// ---------------------------------------------------------------------------------------------
function happyWanQuote(overrides = {}) {
  return {
    quoteId: 'q-hw-1', expiresAt: '2026-12-30T16:10:00.000Z', model: 'happywan',
    estimate: { label: '预扣约 ¥5.40', detail: 'HappyWan：0.5元/秒 × 5 秒' },
    capabilities: { protocol: 'happywan', ratios: ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'], resolutions: ['480p', '720p', '1080p'] },
    params: {
      resolution: '720p', seconds: 5, ratio: '16:9', duration: 5, aspect: 'landscape', referenceMode: 'references',
      referenceOrder: [
        { position: 1, type: 'image', role: 'reference_image', label: '图1', filename: 'a.png' },
        { position: 2, type: 'image', role: 'reference_image', label: '图2', filename: 'b.png' },
        { position: 3, type: 'image', role: 'reference_image', label: '图3', filename: 'c.png' },
        { position: 4, type: 'video', role: 'reference_video', label: '视频1', filename: 'clip.mp4', durationSeconds: 5.2 },
        { position: 5, type: 'audio', role: 'reference_audio', label: '音频1', filename: 'voice.mp3' },
      ],
    },
    requiresOrderConfirmation: true, referenceOrderConfirmed: false,
    ...overrides,
  }
}

await test('HappyWan: ordered media, estimate, no auto-submit, explicit order+cost confirmation', async () => {
  const harness = createHarness()
  const info = baseInfo()
  let submittedPayload = null
  const responders = {
    videoEstimate: () => happyWanQuote(),
    videoSubmit: (params, state) => {
      submittedPayload = params
      const task = { id: 't-hw-1', upstreamId: 'up-hw-1', site: 'https://vid.example', keyId: 11, model: 'happywan', prompt: params.prompt, status: 'queued', progress: 0, createdAt: '2026-12-30T16:00:00.000Z', estimatedCost: { label: '预扣约 ¥5.40' }, actualCost: null, localPath: '' }
      state.info.video.tasks = [task, ...state.info.video.tasks]
      return { task, estimate: { label: '预扣约 ¥5.40' } }
    },
  }
  harness.mount(harness.state.media.GenerationTab, info, responders)
  harness.click(harness.find(node => node.props['data-media-tab'] === 'video')); await settle()
  const mode = harness.field('video-mode')
  assert.deepEqual(harness.options(mode).map(option => option.value), ['none', 'start_end', 'references', 'edit', 'extend'], 'HappyWan exposes edit/extend')
  assert.equal(harness.field('video-duration').props.value, '5', 'HappyWan default duration')
  assert.equal(harness.field('video-ratio').props.value, '16:9')
  assert.equal(harness.field('video-audio').props.checked, true)
  assert.equal(harness.field('video-watermark').props.checked, false)
  // no submit before a quote exists; estimate stays disabled until the prompt/media are valid
  assert.equal(harness.action('submit-video'), null)
  assert.equal(harness.action('estimate-video').props.disabled, true)
  harness.change(mode, 'references'); await settle()
  harness.change(harness.field('video-prompt'), '一只猫在星夜湖边奔跑'); await settle()
  harness.change(harness.field('image-paths'), 'D:\\素材\\b.png\nD:\\素材\\a.png\n/opt/refs/c.png'); await settle()
  harness.change(harness.field('video-paths'), 'D:\\素材\\clip.mp4'); await settle()
  harness.change(harness.field('audio-paths'), '/opt/refs/voice.mp3'); await settle()
  assert.equal(harness.action('estimate-video').props.disabled, false)
  // per-kind ordering: move a.png (index 1) up, resulting D:\a.png, D:\b.png, /opt/refs/c.png
  harness.click(harness.find(node => node.props['data-media-action'] === 'move-path-up' && node.props['data-path-kind'] === 'images' && node.props['data-path-index'] === 1))
  await settle()
  assert.equal(harness.field('image-paths').props.value, 'D:\\素材\\a.png\nD:\\素材\\b.png\n/opt/refs/c.png')
  const localOrder = harness.findAll(node => node.props['data-order-type'] && node.props['data-order-position'])
  assert.deepEqual(localOrder.filter(node => node.tag === 'li').map(node => harness.text(node).replace(/\s+/g, ' ')), [
    '1 图1 参考图片 a.png', '2 图2 参考图片 b.png', '3 图3 参考图片 c.png', '4 视频1 参考视频 clip.mp4', '5 音频1 参考音频 voice.mp3',
  ])
  // estimate only → no paid call, no quote yet before click
  assert.equal(harness.calls('videoEstimate').length, 0)
  harness.click(harness.action('estimate-video')); await settle()
  assert.equal(harness.calls('videoEstimate').length, 1)
  assert.equal(harness.calls('videoSubmit').length, 0, 'estimating never submits')
  assert.deepEqual(harness.calls('videoEstimate')[0].params, {
    model: 'happywan', prompt: '一只猫在星夜湖边奔跑', seconds: 5, resolution: '720p', ratio: '16:9', aspect: 'landscape',
    generateAudio: true, watermark: false, referenceMode: 'references',
    referenceImagePaths: ['D:\\素材\\a.png', 'D:\\素材\\b.png', '/opt/refs/c.png'], referenceVideos: ['D:\\素材\\clip.mp4'], referenceAudioPaths: ['/opt/refs/voice.mp3'],
  })
  const quote = harness.quote()
  assert(quote, 'quote panel rendered')
  assert.equal(quote.props['data-quote-id'], 'q-hw-1')
  assert(harness.text(harness.find(node => 'data-quote-amount' in node.props)).includes('预扣约 ¥5.40'))
  const quoteOrder = harness.findAll(node => node.tag === 'li' && node.props['data-order-type'])
  assert.deepEqual(quoteOrder.map(node => harness.text(node).replace(/\s+/g, ' ')), [
    '1 图1 参考图片 a.png', '2 图2 参考图片 b.png', '3 图3 参考图片 c.png', '4 视频1 参考视频 clip.mp4 5.2s', '5 音频1 参考音频 voice.mp3',
  ])
  const confirm = harness.action('confirm-order')
  assert.equal(confirm.props.checked, false, 'order confirmation is never pre-checked')
  assert.equal(harness.action('submit-video').props.disabled, true, 'submit stays disabled until order is confirmed')
  assert.equal(harness.action('reestimate'), null)
  assert.equal(harness.action('estimate-video').props.disabled, false, 'estimate-again is available')
  // changing any parameter invalidates the quote and unchecks confirmation
  harness.change(harness.field('video-prompt'), '一只猫在星夜湖边奔跑！'); await settle()
  assert.equal(harness.quote(), null, 'quote disappears after editing the prompt')
  assert.equal(harness.action('submit-video'), null)
  harness.change(harness.field('video-prompt'), '一只猫在星夜湖边奔跑'); await settle()
  harness.click(harness.action('estimate-video')); await settle()
  assert(harness.quote())
  // watermark change after quote must invalidate it again
  harness.change(harness.field('video-watermark'), true); await settle()
  assert.equal(harness.quote(), null)
  harness.change(harness.field('video-watermark'), false); await settle()
  harness.click(harness.action('estimate-video')); await settle()
  assert(harness.quote())
  harness.change(harness.action('confirm-order'), true); await settle()
  assert.equal(harness.action('confirm-order').props.checked, true)
  assert.equal(harness.action('submit-video').props.disabled, false)
  // double click must submit only once (in-flight guard + busy)
  const submit = harness.action('submit-video')
  harness.click(submit); harness.click(submit); await settle()
  assert.equal(harness.calls('videoSubmit').length, 1, 'a paid submit is sent at most once per click burst')
  assert.deepEqual(submittedPayload, {
    model: 'happywan', prompt: '一只猫在星夜湖边奔跑', seconds: 5, resolution: '720p', ratio: '16:9', aspect: 'landscape',
    generateAudio: true, watermark: false, referenceMode: 'references',
    referenceImagePaths: ['D:\\素材\\a.png', 'D:\\素材\\b.png', '/opt/refs/c.png'], referenceVideos: ['D:\\素材\\clip.mp4'], referenceAudioPaths: ['/opt/refs/voice.mp3'],
    quoteId: 'q-hw-1', confirmed: true, referenceOrderConfirmed: true,
  })
  assert(harness.notice().includes('视频任务已提交'))
  assert.equal(harness.field('video-prompt').props.value, '', 'prompt cleared after submission')
  assert.equal(harness.field('image-paths').props.value, '', 'reference paths cleared after submission')
  assert.equal(harness.quote(), null)
  const task = harness.find(node => node.props['data-video-task'] === 't-hw-1')
  assert(task, 'submitted task is listed')
  assert.equal(task.props['data-task-status'], 'queued')
  // later polls must not resubmit
  await harness.tick(3000); await harness.tick(15000)
  assert.equal(harness.calls('videoSubmit').length, 1)
  assert.equal(harness.errorText(), '')
})

await test('video: pricing changed requires a fresh explicit confirmation, never auto-resubmits', async () => {
  const harness = createHarness()
  const info = baseInfo()
  let submitCalls = 0
  const responderSubmit = (params, state) => {
    submitCalls++
    if (submitCalls === 1) {
      return { requiresConfirmation: true, pricingChanged: true, quoteId: 'q-2', expiresAt: '2026-12-30T16:20:00.000Z', model: 'happywan', estimate: { label: '¥1.50', detail: '费率已更新' }, params: { referenceOrder: [{ position: 1, type: 'image', role: 'first_frame', label: '首帧', filename: 'a.png' }] }, requiresOrderConfirmation: false }
    }
    const task = { id: 't-second', status: 'queued', progress: 0, createdAt: '2026-12-30T16:05:00.000Z', model: 'happywan', estimatedCost: { label: '¥1.50' }, localPath: '', prompt: params.prompt }
    state.info.video.tasks = [task]
    return { task, estimate: { label: '¥1.50' } }
  }
  const responders = {
    videoEstimate: () => ({ quoteId: 'q-1', expiresAt: '2026-12-30T16:10:00.000Z', model: 'happywan', estimate: { label: '¥1.00', detail: 'old rate' }, params: { referenceOrder: [{ position: 1, type: 'image', role: 'first_frame', label: '首帧', filename: 'a.png' }] }, requiresOrderConfirmation: false }),
    videoSubmit: responderSubmit,
  }
  harness.mount(harness.state.media.GenerationTab, info, responders)
  harness.click(harness.find(node => node.props['data-media-tab'] === 'video')); await settle()
  harness.change(harness.field('video-mode'), 'start_end'); await settle()
  harness.change(harness.field('video-prompt'), '湖面晨雾'); await settle()
  harness.change(harness.field('image-paths'), '/opt/a.png'); await settle()
  harness.click(harness.action('estimate-video')); await settle()
  assert.equal(harness.action('confirm-order'), null, 'single media needs no order checkbox')
  assert.equal(harness.action('submit-video').props.disabled, false)
  harness.click(harness.action('submit-video')); await settle()
  assert.equal(harness.calls('videoSubmit').length, 1)
  assert.equal(harness.calls('videoSubmit')[0].params.referenceOrderConfirmed, true)
  // new quote replaces the old one, order gate reset, nothing auto-submitted
  assert.equal(harness.quote().props['data-quote-id'], 'q-2')
  assert(harness.text(harness.find(node => 'data-quote-amount' in node.props)).includes('¥1.50'))
  assert(harness.notice().includes('价格或费率已变化'))
  await settle(14)
  assert.equal(harness.calls('videoSubmit').length, 1, 'pricing change never auto-submits the new quote')
  harness.click(harness.action('submit-video')); await settle()
  assert.equal(harness.calls('videoSubmit').length, 2)
  assert.equal(harness.calls('videoSubmit')[1].params.quoteId, 'q-2')
  assert.equal(harness.calls('videoSubmit')[1].params.confirmed, true)
  assert.equal(harness.errorText(), '')
})

// ---------------------------------------------------------------------------------------------
await test('native models: no HappyWan fields, profile durations, multi-image order gate and path checks', async () => {
  const harness = createHarness()
  const info = baseInfo()
  info.video.model = 'veo-3.1-fast'
  let estimateParams = null
  const quote = {
    quoteId: 'q-veo', expiresAt: '2026-12-30T16:30:00.000Z', model: 'veo-3.1-fast',
    estimate: { label: '¥0.96', detail: 'Veo 3.1 Fast · 4 秒' },
    capabilities: { resolutions: ['720p', '1080p', '4k'], durations: { text: [4, 6, 8], start: [4, 6, 8], startEnd: [4, 6], references: [8] } },
    params: { referenceOrder: [{ position: 1, type: 'image', filename: 'a.png' }, { position: 2, type: 'image', filename: 'b.png' }] },
    requiresOrderConfirmation: true, referenceOrderConfirmed: false,
  }
  const responders = {
    videoEstimate: params => { estimateParams = params; return quote },
    videoSubmit: (params, state) => { const task = { id: 't-veo', status: 'queued', progress: 0, model: 'veo-3.1-fast', createdAt: '2026-12-30T16:10:00.000Z', prompt: params.prompt, estimatedCost: { label: '¥0.96' }, localPath: '' }; state.info.video.tasks = [task]; return { task } },
  }
  harness.mount(harness.state.media.GenerationTab, info, responders)
  harness.click(harness.find(node => node.props['data-media-tab'] === 'video')); await settle()
  assert.equal(harness.field('video-ratio'), null, 'native model has no HappyWan ratio')
  assert.equal(harness.field('video-audio'), null, 'native model has no generateAudio')
  assert.equal(harness.field('video-watermark'), null, 'native model has no watermark')
  assert.deepEqual(harness.options(harness.field('video-mode')).map(option => option.value), ['none', 'start_end', 'references'])
  harness.change(harness.field('video-mode'), 'start_end'); await settle()
  harness.change(harness.field('video-prompt'), '云海日出'); await settle()
  harness.change(harness.field('image-paths'), '/opt/a.png\n/opt/b.png'); await settle()
  assert.deepEqual(harness.options(harness.field('video-duration')).map(option => option.value), ['4', '6'], 'two-frame start/end offers 4 and 6 seconds')
  assert.equal(harness.field('video-duration').props.value, '4', 'stale 8s value is clamped to a valid option')
  assert.equal(harness.field('video-audio'), null)
  harness.click(harness.action('estimate-video')); await settle()
  assert.deepEqual(estimateParams, { model: 'veo-3.1-fast', prompt: '云海日出', seconds: 4, resolution: '720p', aspect: 'landscape', referenceMode: 'start_end', referenceImagePaths: ['/opt/a.png', '/opt/b.png'] })
  for (const key of ['ratio', 'generateAudio', 'watermark', 'referenceAudioPaths', 'referenceVideos', 'duration']) assert.equal(key in estimateParams, false)
  // Host reference order has no label/role for native models: UI derives 图1/图2 and requires confirmation
  const quoteItems = harness.findAll(node => node.tag === 'li' && node.props['data-order-type'])
  assert.deepEqual(quoteItems.map(node => harness.text(node).replace(/\s+/g, ' ')), ['1 图1 参考图片 a.png', '2 图2 参考图片 b.png'])
  assert.equal(harness.action('confirm-order').props.checked, false)
  assert.equal(harness.action('submit-video').props.disabled, true)
  harness.change(harness.action('confirm-order'), true); await settle()
  harness.click(harness.action('submit-video')); await settle()
  assert.equal(harness.calls('videoSubmit')[0].params.referenceOrderConfirmed, true)
  assert.equal('ratio' in harness.calls('videoSubmit')[0].params, false)

  // Invalid relative path blocks estimation; native references accept a public HTTPS video URL.
  const second = createHarness()
  const info2 = baseInfo(); info2.video.model = 'veo-3.1-fast'
  let payload2 = null
  second.mount(second.state.media.GenerationTab, info2, { videoEstimate: params => { payload2 = params; return { ...quote, requiresOrderConfirmation: false, params: { referenceOrder: [{ position: 1, type: 'image', filename: 'a.png' }] } } } })
  second.click(second.find(node => node.props['data-media-tab'] === 'video')); await settle()
  second.change(second.field('video-mode'), 'references'); await settle()
  second.change(second.field('video-prompt'), '街头雨夜'); await settle()
  second.change(second.field('image-paths'), 'relative/a.png'); await settle()
  assert.equal(second.action('estimate-video').props.disabled, true)
  assert(second.find(node => node.props['data-media-validation'] === 'error'), 'invalid path shows validation error')
  second.change(second.field('image-paths'), '/opt/a.png'); await settle()
  second.change(second.field('video-paths'), 'https://example.com/clip.mp4'); await settle()
  assert.equal(second.action('estimate-video').props.disabled, false)
  second.click(second.action('estimate-video')); await settle()
  assert.deepEqual(payload2.referenceVideos, ['https://example.com/clip.mp4'])
  assert.equal('ratio' in payload2, false)
  assert.equal(second.errorText(), '')
})

// ---------------------------------------------------------------------------------------------
await test('tasks: keep submission line on switch, poll status/download only, report cost, clear terminal records', async () => {
  const harness = createHarness()
  const info = baseInfo()
  info.video.tasks = [
    { id: 'old-active', upstreamId: 'up-old-1', site: 'https://old-video.example', keyId: 11, model: 'happywan', prompt: '旧任务提示词', status: 'in_progress', progress: 40, createdAt: '2026-12-30T09:00:00.000Z', estimatedCost: { label: '¥2.00' }, actualCost: null, localPath: '' },
    { id: 'old-download', upstreamId: 'up-old-2', site: 'https://old-video.example', keyId: 11, model: 'happywan', prompt: '手动下载', status: 'completed', progress: 100, createdAt: '2026-12-30T08:30:00.000Z', elapsedMs: 9000, estimatedCost: { label: '¥1.00' }, actualCost: { currency: 'CNY', amount: 0.85 }, localPath: '' },
    { id: 'old-done', upstreamId: 'up-old-3', site: 'https://old-video.example', keyId: 11, model: 'happywan', prompt: '自动下载', status: 'completed', progress: 100, createdAt: '2026-12-30T08:00:00.000Z', completedAt: '2026-12-30T08:00:20.000Z', downloadedAt: '2026-12-30T08:00:21.000Z', elapsedMs: 20000, estimatedCost: { label: '¥0.80' }, actualCost: { currency: 'CNY', amount: 0.75 }, localPath: 'D:\\NikoAPI\\视频\\old-done.mp4' },
    { id: 'old-fail', upstreamId: '', site: 'https://old-video.example', keyId: 11, model: 'happywan', prompt: '失败示例', status: 'failed', progress: null, createdAt: '2026-12-30T07:00:00.000Z', estimatedCost: { label: '¥0.50' }, error: 'upstream rejected', localPath: '' },
    { id: 'old-unknown', upstreamId: '', site: 'https://old-video.example', keyId: 11, model: 'happywan', prompt: '结果未知示例', status: 'unknown', createdAt: '2026-12-30T06:00:00.000Z', estimatedCost: { label: '¥0.60' }, error: 'submission outcome unknown', localPath: '' },
  ]
  const findTask = (state, id) => state.info.video.tasks.find(task => task.id === id)
  const responders = {
    videoStatus: (params, state) => {
      const task = findTask(state, params.id)
      if (task && task.id === 'old-active') { task.status = 'completed'; task.progress = 100; task.completedAt = '2026-12-30T09:01:00.000Z'; task.elapsedMs = 60000; task.actualCost = { currency: 'CNY', amount: 1.9 } }
      return { task: clone(task) }
    },
    videoDownload: (params, state) => {
      const task = findTask(state, params.id)
      if (task) { task.localPath = `D:\\NikoAPI\\视频\\${task.id}.mp4`; task.downloadedAt = '2026-12-30T09:01:02.000Z' }
      return { task: clone(task), file: task?.localPath }
    },
    videoClearCompleted: (_, state) => {
      const before = state.info.video.tasks
      state.info.video.tasks = before.filter(task => !['completed', 'failed'].includes(task.status))
      return { removed: before.length - state.info.video.tasks.length, tasks: clone(state.info.video.tasks) }
    },
  }
  harness.mount(harness.state.media.GenerationTab, info, responders)
  harness.click(harness.find(node => node.props['data-media-tab'] === 'video')); await settle()
  assert(harness.text(harness.find(node => node.props['data-media-line'] === 'video')).includes('https://vid.example'))
  for (const id of ['old-active', 'old-download', 'old-done', 'old-fail', 'old-unknown']) {
    const node = harness.find(task => task.props['data-video-task'] === id)
    assert(node, `task ${id} rendered`)
    const site = harness.find(item => item.props['data-task-site'] === 'https://old-video.example' && harness.text(item).includes('提交线路'))
    assert(site, 'existing tasks show their own submission line')
    assert(!harness.text(node).includes('https://vid.example'), 'task card never shows the new line as its submission line')
  }
  assert(harness.text(harness.find(node => node.props['data-video-task'] === 'old-done')).includes('D:\\NikoAPI\\视频\\old-done.mp4'))
  assert(harness.find(node => node.props['data-video-task'] === 'old-unknown').props['data-task-status'] === 'unknown')
  assert(harness.text(harness.find(node => node.props['data-video-task'] === 'old-unknown')).includes('请勿自动重试'))
  // manual download for a completed task without a local file
  harness.click(harness.action('download-task')); await settle()
  assert.deepEqual(harness.calls('videoDownload').map(call => call.params), [{ id: 'old-download' }])
  // switching the current line must not touch or resubmit existing tasks
  const before = harness.state.calls.length
  const nextInfo = clone(harness.state.info); nextInfo.lines.video = 'https://new-video.example'
  await harness.setInfo(nextInfo)
  assert.equal(harness.state.calls.length, before, 'a line change alone makes no generation call')
  assert(harness.text(harness.find(node => node.props['data-media-line'] === 'video')).includes('https://new-video.example'))
  assert.equal(harness.find(node => node.props['data-task-site'] === 'https://new-video.example'), null, 'old task site values stay unchanged')
  // active task poll: status → describe → download → describe, strictly by id
  await harness.tick(3000)
  const pollMethods = harness.state.calls.slice(before).map(call => call.method)
  assert.deepEqual(pollMethods, ['videoStatus', 'describe', 'videoDownload', 'describe'])
  assert.deepEqual(harness.calls('videoStatus').at(-1).params, { id: 'old-active' })
  assert.deepEqual(harness.calls('videoDownload').at(-1).params, { id: 'old-active' })
  assert.equal(harness.calls('videoSubmit').length, 0, 'polling never submits')
  assert(harness.text(harness.find(node => node.props['data-video-task'] === 'old-active')).includes('D:\\NikoAPI\\视频\\old-active.mp4'))
  // completion report notices once, and never for tasks that were already downloaded at mount
  await settle(4)
  const notice = harness.notice()
  assert(notice.includes('视频已生成并自动下载') && notice.includes('happywan') && notice.includes('60') && notice.includes('CNY 1.9'), `completion report: ${notice}`)
  await harness.tick(15000); await harness.tick(15000)
  // manual refresh only checks active/unknown tasks that have an upstream id; unknown without id is kept untouched
  const refreshBefore = harness.state.calls.length
  harness.click(harness.action('refresh-tasks')); await settle()
  assert.deepEqual(harness.state.calls.slice(refreshBefore).map(call => call.method), ['describe'])
  // clear terminal records: only completed/failed; cancel does nothing
  harness.click(harness.action('clear-completed')); await settle()
  const dialog = harness.find(node => node.props['data-media-dialog'] === 'clear')
  assert(dialog, 'clear confirmation dialog opens')
   assert(harness.text(dialog).includes('4 条'), 'counts all completed and failed records')
  harness.click(harness.action('cancel-clear')); await settle()
  assert.equal(harness.find(node => node.props['data-media-dialog'] === 'clear'), null)
  assert.equal(harness.calls('videoClearCompleted').length, 0)
  harness.click(harness.action('clear-completed')); await settle()
  harness.click(harness.action('confirm-clear')); await settle()
  assert.equal(harness.calls('videoClearCompleted').length, 1)
   assert(harness.notice().includes('已清理 4 条'))
  assert.equal(harness.find(node => node.props['data-media-dialog'] === 'clear'), null)
   assert.deepEqual(harness.state.info.video.tasks.map(task => task.id).sort(), ['old-unknown'], 'unknown tasks survive clearing')
  assert.equal(harness.calls('videoSubmit').length, 0)
  assert.equal(harness.errorText(), '')
})

// ---------------------------------------------------------------------------------------------
await test('submission failure and unknown outcome are reported and never auto-retried', async () => {
  for (const kind of ['failed', 'unknown']) {
    const harness = createHarness()
    const info = baseInfo()
    const responders = {
      videoEstimate: () => ({ quoteId: `q-${kind}`, expiresAt: '2026-12-30T16:40:00.000Z', model: 'happywan', estimate: { label: '¥0.50', detail: '' }, params: { referenceOrder: [] }, requiresOrderConfirmation: false }),
      videoSubmit: (params, state) => {
        const task = kind === 'failed'
          ? { id: 't-failed', upstreamId: '', site: 'https://vid.example', model: 'happywan', prompt: params.prompt, status: 'failed', createdAt: '2026-12-30T16:15:00.000Z', estimatedCost: { label: '¥0.50' }, error: '400 bad prompt', localPath: '' }
          : { id: 't-unknown', upstreamId: '', site: 'https://vid.example', model: 'happywan', prompt: params.prompt, status: 'unknown', createdAt: '2026-12-30T16:15:00.000Z', estimatedCost: { label: '¥0.50' }, error: 'the submit request may have reached the site', localPath: '' }
        state.info.video.tasks = [task]
        return kind === 'failed' ? { task, submissionFailed: true } : { task, submissionUnknown: true }
      },
    }
    harness.mount(harness.state.media.GenerationTab, info, responders)
    harness.click(harness.find(node => node.props['data-media-tab'] === 'video')); await settle()
    harness.change(harness.field('video-prompt'), '海边的灯塔'); await settle()
    harness.click(harness.action('estimate-video')); await settle()
    harness.click(harness.action('submit-video')); await settle()
    assert.equal(harness.calls('videoSubmit').length, 1)
    const task = harness.find(node => node.props['data-video-task'] === (kind === 'failed' ? 't-failed' : 't-unknown'))
    assert(task, 'failed/unknown task listed')
    assert.equal(task.props['data-task-status'], kind)
    if (kind === 'failed') {
      assert(harness.notice().includes('视频提交被拒绝') && harness.notice().includes('400 bad prompt'))
      assert(harness.text(task).includes('400 bad prompt'))
    } else {
      assert(harness.notice().includes('结果未知') && harness.notice().includes('请勿自动重试'))
      assert(harness.text(task).includes('请勿自动重试'))
      assert.equal(harness.action('download-task'), null)
    }
    assert.equal(harness.field('video-prompt').props.value, '')
    await harness.tick(3000); await harness.tick(15000); await settle(12)
    assert.equal(harness.calls('videoSubmit').length, 1, `${kind}: no automatic retry`)
    assert.equal(harness.errorText(), '')
  }
})

// ---------------------------------------------------------------------------------------------
await test('cost link: availability, interval validation, save/refresh and status text', async () => {
  const harness = createHarness()
  const responders = {
    saveCostBinding: (params, state) => { state.info.cost.refreshMinutes = params.refreshMinutes; return { cost: clone(state.info.cost) } },
    refresh: () => ({ ok: true }),
  }
  harness.mount(harness.state.media.CostTab, baseInfo(), responders); await settle()
  assert.equal(harness.find(node => 'data-cost-status' in node.props).props['data-cost-status'], 'bound')
  assert(harness.text(harness.find(node => 'data-cost-status' in node.props)).includes('已绑定'))
  assert.equal(harness.find(node => node.props['data-cost-stat'] === 'registeredCount').children[0].text, '3')
  assert.equal(harness.find(node => node.props['data-cost-stat'] === 'confirmedCount').children[0].text, '5')
  assert.equal(harness.find(node => node.props['data-cost-stat'] === 'conflicts').children[0].text, '1')
  assert.equal(harness.field('cost-interval').props.value, '15')
  harness.change(harness.field('cost-interval'), '0'); await settle()
  assert.equal(harness.action('save-cost').props.disabled, true, 'out-of-range interval cannot be saved')
  harness.change(harness.field('cost-interval'), '1441'); await settle()
  assert.equal(harness.action('save-cost').props.disabled, true)
  harness.change(harness.field('cost-interval'), '30'); await settle()
  harness.click(harness.action('save-cost')); await settle()
  assert.deepEqual(harness.calls('saveCostBinding').map(call => call.params), [{ refreshMinutes: 30 }])
  assert(harness.notice().includes('费用联动设置已保存'))
  assert.equal(harness.state.info.cost.refreshMinutes, 30)
  harness.click(harness.action('refresh-cost')); await settle()
  assert.equal(harness.calls('refresh').length, 1)
  assert(harness.notice().includes('已刷新费用联动'))
  assert.equal(harness.errorText(), '')

  const second = createHarness()
  const info = baseInfo()
  info.cost = { available: false, reason: 'unsupported', status: 'unbound', refreshMinutes: 15, registeredCount: 0, confirmedCount: 0, conflicts: [], unavailable: [] }
  second.mount(second.state.media.CostTab, info, {}); await settle()
  assert.equal(second.action('save-cost').props.disabled, true)
  assert.equal(second.action('refresh-cost').props.disabled, true)
  assert.equal(second.field('cost-interval').props.disabled, true)
  assert(second.text(second.find(node => 'data-test-harness' in node.props)).includes('费用插件缺少所需接口'))
  assert.equal(second.calls('saveCostBinding').length + second.calls('refresh').length, 0)

  // status mapping + English dictionary
  const third = createHarness()
  const info3 = baseInfo(); info3.cost.status = 'bound-partial'
  third.mount(third.state.media.CostTab, info3, {}, { lang: 'en-US' }); await settle()
  assert(third.text(third.find(node => 'data-cost-status' in node.props)).includes('Linked (some model rates unknown)'))
  assert(third.text(third.find(node => 'data-test-harness' in node.props)).includes('Cost link'))
})

// ---------------------------------------------------------------------------------------------
const failed = results.filter(result => !result.ok)
console.log(`\nmedia regressions: ${results.length - failed.length}/${results.length} passed`)
if (failed.length) process.exit(1)
