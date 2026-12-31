/* Channels (ui/channels.js) - real read-only channel status from RPC `channels` (list, 60s refresh)
 * and `channelDetail` (model breakdown on demand). No paid probes, no simulated data, no auto writes.
 * Main-site contract: operational | degraded | failed | unknown; success rate 0-100 or null without samples. */

const NK_REFRESH_SECONDS = 60
const NK_FAMILIES = ['GPT', 'Claude', 'Gemini', '国产及其他']
const NK_FAMILY_ICON = { GPT: 'layers', Claude: 'book-open', Gemini: 'wand-sparkles', '国产及其他': 'globe' }
const NK_FAMILY_BRAND = { GPT: 'b1', Claude: 'b2', Gemini: 'b3', '国产及其他': 'b4' }
const NK_HEALTH_OPTIONS = [['', '全部状态'], ['operational', '正常'], ['degraded', '降级'], ['failed', '故障'], ['unknown', '暂无调用']]
const NK_FALLBACK_TEXT = { pat_missing: '尚未配置管理令牌', unauthorized: '管理令牌未授权', forbidden: '当前令牌缺少查看权限', error: '授权接口暂不可用' }
const NK_NO_NOTICE = () => {}

/* category comes from the main site's group_category; fall back to the public name when absent. */
function nkFamOf(item) {
  const category = String(item?.category || '').trim()
  if (category) return NK_FAMILIES.includes(category) ? category : '国产及其他'
  const name = String(item?.name || '')
  if (/claude/i.test(name)) return 'Claude'
  if (/gpt|codex/i.test(name)) return 'GPT'
  if (/gemini/i.test(name)) return 'Gemini'
  return '国产及其他'
}

function nkChannelMetrics(item) {
  const hasFirst = Number.isFinite(item.avgFirstTokenMs) && item.firstTokenSamples !== 0
  const durationOnly = !hasFirst && Number.isFinite(item.avgDurationMs)
  return {
    rate: item.requests === 0 ? null : nkPct(item.rate),
    cache: item.cacheEnabled ? nkCachePct(item.cacheHitRate) ?? '—' : null,
    speed: durationOnly ? nkSeconds(item.avgDurationMs) : nkSeconds(hasFirst ? item.avgFirstTokenMs : null),
    speedLabel: durationOnly ? '平均耗时' : '平均首字',
    sampleTitle: hasFirst && Number.isFinite(item.firstTokenSamples) ? `流式样本 ${nkInt(item.firstTokenSamples)}` : undefined,
  }
}

function nkChannelStats(item) {
  const meta = nkStatusMeta(item.status)
  const { rate, cache, speed, speedLabel, sampleTitle } = nkChannelMetrics(item)
  return h('span', { className: 'stats5' },
    h('span', null, h('small', null, '成功率'),
      rate ? h('strong', { className: meta.cls, title: '近一小时成功请求占比' }, rate)
        : h('strong', { className: 'nk-no-data', title: '近一小时暂无请求样本' }, '尚无样本')),
    cache && h('span', null, h('small', null, '缓存命中率'), h('strong', null, cache)),
    (Number.isFinite(item.requests) || speed !== '—') && h('span', null,
      h('small', null, '请求数 ', h('b', null, nkInt(item.requests))),
      h('small', { title: sampleTitle }, speedLabel + ' ', h('b', null, speed))))
}

function nkModelStat(model, index) {
  const rate = Number.isFinite(model?.rate) ? model.rate : null
  const success = Number.isFinite(model?.successCount)
  const failure = Number.isFinite(model?.failureCount)
  return h('div', { className: 'modelStat5', key: `${model?.model || 'model'}:${index}` },
    h('div', { className: 'between' }, h('b', null, model?.model || '未知模型'), nkStatus5(model?.status)),
    h('div', { className: 'between sub' },
      h('span', null, '成功率 ', rate == null ? '尚无样本' : nkPct(rate)),
      h('span', null, success || failure ? `成功 ${nkInt(model.successCount)} / 失败 ${nkInt(model.failureCount)}` : '成功 / 失败 暂无样本')),
    rate != null && h('progress', { max: 100, value: Math.max(0, Math.min(100, rate)), 'aria-label': `${model?.model || '模型'} 成功率 ${nkPct(rate)}` }),
    (Number.isFinite(model?.avgFirstTokenMs) || Number.isFinite(model?.avgDurationMs) || Number.isFinite(model?.requests)) && h('div', { className: 'nk-model-extra' },
      Number.isFinite(model?.avgFirstTokenMs) && h('span', null, '平均首字 ', nkSeconds(model.avgFirstTokenMs)),
      Number.isFinite(model?.avgDurationMs) && h('span', null, '平均耗时 ', nkSeconds(model.avgDurationMs)),
      Number.isFinite(model?.requests) && h('span', null, '请求数 ', nkInt(model.requests))))
}

function nkChannelCard(item, options) {
  const { data, modelCount, onOpen } = options
  const family = nkFamOf(item)
  const ratio = Number.isFinite(item.ratio) && item.ratio > 0 ? `${nkNum(item.ratio)}×` : null
  const sub = [family, ratio].filter(Boolean).join(' · ')
  const authorized = Boolean(data?.authorized)
  return h('button', { type: 'button', className: 'monitor5', key: item.id, 'data-channel-id': item.id, 'data-channel-status': item.status,
    'aria-label': `${item.name || '渠道'}，${nkStatusMeta(item.status).label}，${authorized ? '查看模型明细' : '查看公开摘要'}`, onClick: () => onOpen(item) },
    h('span', { className: 'row' },
      h('span', { className: 'brand5 ' + (NK_FAMILY_BRAND[family] || 'b1') }, ic(NK_FAMILY_ICON[family] || 'layers')),
      h('span', { className: 'wide' }, h('b', null, item.name || '未命名渠道'), h('small', null, sub || '渠道监控')),
      nkStatus5(item.status)),
    nkChannelStats(item),
    authorized && nkTrack(item, data),
    h('span', { className: 'between monitorFoot' },
      h('span', null, authorized ? '模型明细 ' : '公开摘要 ', ic('chevron-right')),
      h('small', null, authorized ? (modelCount != null ? `${modelCount} 个模型` : '查看') : '登录后可查看明细')))
}

function nkShouldRefresh({ paused, visible, detailOpen, modalOpen, seconds, lastOkAt, now }) {
  if (paused || !visible || detailOpen || modalOpen) return false
  return seconds === 0 || !Number.isFinite(lastOkAt) || now - lastOkAt >= NK_REFRESH_SECONDS * 1000
}

function Channels(props) {
  const info = props.info || {}
  const summary = props.summary || {}
  const setNotice = typeof props.setNotice === 'function' ? props.setNotice : NK_NO_NOTICE
  const openConnect = props.openConnect || props.openSettings || NK_NO_NOTICE
  const siteOrigin = nkSiteOrigin(summary, info)

  const [state, setState] = React.useState({ data: null, loading: true, refreshing: false, error: null, lastOkAt: null })
  const [seconds, setSeconds] = React.useState(NK_REFRESH_SECONDS)
  const [paused, setPaused] = React.useState(false)
  const [visible, setVisible] = React.useState(typeof document === 'undefined' ? true : document.visibilityState !== 'hidden')
  const [family, setFamily] = React.useState('all')
  const [health, setHealth] = React.useState('')
  const [detail, setDetail] = React.useState(null)
  const [modelCounts, setModelCounts] = React.useState({})

  const alive = React.useRef(true)
  const inflight = React.useRef(null)
  const detailCtrl = React.useRef(null)
  const stateRef = React.useRef(state); stateRef.current = state
  const lastOkRef = React.useRef(null); lastOkRef.current = state.lastOkAt
  const pausedRef = React.useRef(false); pausedRef.current = paused
  const detailRef = React.useRef(null); detailRef.current = detail
  const headerRef = React.useRef(null)
  const hasModal = () => Boolean(headerRef.current?.closest('.niko-page')?.querySelector('dialog[open]'))

  /* Read-only list: also the only request sent by the 60s countdown and the manual refresh. */
  const load = React.useCallback(async manual => {
    if (inflight.current) return
    const ctrl = new AbortController()
    inflight.current = ctrl
    setState(old => ({ ...old, loading: !old.data, refreshing: Boolean(old.data) }))
    try {
      const data = await call('channels', {}, ctrl.signal)
      if (!alive.current || ctrl.signal.aborted) return
      if (!Array.isArray(data?.items)) throw new Error('主站返回了无法解析的渠道状态')
      setState({ data, loading: false, refreshing: false, error: null, lastOkAt: Date.now() })
      setModelCounts({})
      setSeconds(NK_REFRESH_SECONDS)
      if (manual) setNotice('渠道状态已刷新')
    } catch (error) {
      if (!alive.current || ctrl.signal.aborted || error?.name === 'AbortError') return
      setState(old => ({ ...old, loading: false, refreshing: false, error }))
      setSeconds(NK_REFRESH_SECONDS)
      if (manual) setNotice('渠道状态刷新失败：' + nkChannelError(error))
    } finally {
      if (inflight.current === ctrl) inflight.current = null
    }
  }, [setNotice])

  React.useEffect(() => {
    alive.current = true
    // A successful credential update returns a fresh `info`. Never retain a
    // previous account's authorized cards or model counts across that change.
    setState({ data: null, loading: true, refreshing: false, error: null, lastOkAt: null })
    setDetail(null)
    setModelCounts({})
    setSeconds(NK_REFRESH_SECONDS)
    if (typeof document === 'undefined' || document.visibilityState !== 'hidden') load(false)
    return () => {
      alive.current = false
      if (inflight.current) { inflight.current.abort(); inflight.current = null }
      if (detailCtrl.current) { detailCtrl.current.abort(); detailCtrl.current = null }
    }
  }, [load, props.info])

  /* Leaving the page (hidden tab) pauses the countdown; returning refreshes at once if the data is older than 60s. */
  React.useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const onVisibility = () => {
      const nowVisible = document.visibilityState !== 'hidden'
      setVisible(nowVisible)
      if (nkShouldRefresh({ paused: pausedRef.current, visible: nowVisible, detailOpen: !!detailRef.current,
        modalOpen: hasModal(), lastOkAt: lastOkRef.current, now: Date.now() })) load(false)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [load])

  const detailOpen = Boolean(detail)
  React.useEffect(() => {
    if (paused || !visible || detailOpen || state.loading || state.refreshing) return undefined
    const timer = setInterval(() => {
      if (!hasModal()) setSeconds(old => Math.max(0, old - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [paused, visible, detailOpen, state.loading, state.refreshing])
  React.useEffect(() => {
    if (seconds !== 0 || !nkShouldRefresh({ seconds, paused, visible, detailOpen, modalOpen: hasModal() })) return
    setSeconds(NK_REFRESH_SECONDS)
    load(false)
  }, [seconds, paused, visible, detailOpen, load])

  const manualRefresh = () => {
    if (inflight.current) return
    setSeconds(NK_REFRESH_SECONDS)
    load(true)
  }
  const togglePause = () => setPaused(value => !value)

  const closeDetail = () => {
    if (detailCtrl.current) { detailCtrl.current.abort(); detailCtrl.current = null }
    setDetail(null)
  }
  const fetchDetail = async item => {
    if (detailCtrl.current) detailCtrl.current.abort()
    const ctrl = new AbortController()
    detailCtrl.current = ctrl
    setDetail({ id: item.id, item, loading: true, error: null, result: null })
    try {
      const result = await call('channelDetail', { id: item.id }, ctrl.signal)
      if (!alive.current || ctrl.signal.aborted) return
      setDetail(old => old && old.id === item.id ? { ...old, loading: false, result, error: null } : old)
      if (Array.isArray(result?.models)) setModelCounts(old => ({ ...old, [item.id]: result.models.length }))
    } catch (error) {
      if (!alive.current || ctrl.signal.aborted || error?.name === 'AbortError') return
      setDetail(old => old && old.id === item.id ? { ...old, loading: false, error } : old)
    } finally {
      if (detailCtrl.current === ctrl) detailCtrl.current = null
    }
  }
  const openDetail = item => {
    if (!stateRef.current.data?.authorized) { setDetail({ id: item.id, item, loading: false, error: null, result: null, publicOnly: true }); return }
    fetchDetail(item)
  }

  const data = state.data
  const items = Array.isArray(data?.items) ? data.items : []
  // Keep the SVG tracks intact while only the one-second countdown changes.
  const { familyTabs, cards } = React.useMemo(() => {
    const countsByFamily = {}
    for (const item of items) { const key = nkFamOf(item); countsByFamily[key] = (countsByFamily[key] || 0) + 1 }
    const filtered = nkSortChannels(items).filter(item => (family === 'all' || nkFamOf(item) === family) && (!health || item.status === health))
    return {
      familyTabs: [['all', '全部', items.length], ...NK_FAMILIES.map(name => [name, name, countsByFamily[name] || 0])],
      cards: filtered.map(item => nkChannelCard(item, { data, modelCount: modelCounts[item.id], onOpen: openDetail })),
    }
  }, [data, family, health, modelCounts])
  const resetFilters = () => { setFamily('all'); setHealth('') }

  const secondsLabel = paused ? '已暂停' : state.loading || state.refreshing ? '刷新中…' : `${seconds} 秒后刷新`
  const bucketText = Number.isFinite(data?.bucketSeconds) && data.bucketSeconds > 0
    ? (data.bucketSeconds >= 60 ? `每格 ${data.bucketSeconds % 60 === 0 ? data.bucketSeconds / 60 : Number((data.bucketSeconds / 60).toFixed(1))} 分钟` : `每格 ${data.bucketSeconds} 秒`) : ''
  const fallback = data && data.authorized === false ? (data.fallback || '') : ''
  const fallbackLabel = NK_FALLBACK_TEXT[fallback] || ''

  const header = h('header', { ref: headerRef, className: 'flight5', 'data-niko-channels': '1' },
    h('div', null,
      h('small', { className: 'gold' }, '魔女の旅々'),
      h('h1', null, '渠道状态'),
      h('div', { className: 'row controls5' },
        iconAction('refresh-cw', '手动刷新渠道状态', manualRefresh, { className: 'ib' + (state.loading || state.refreshing ? ' nk-spin' : ''), disabled: state.loading || state.refreshing }),
        iconAction(paused ? 'play' : 'pause', paused ? '恢复自动刷新' : '暂停自动刷新', togglePause, { className: 'ib', 'aria-pressed': paused }),
        h('span', { id: 'seconds5', 'data-countdown': seconds, 'data-paused': paused ? 'true' : 'false', 'aria-live': 'off' }, secondsLabel))))

  const fallbackBanner = data && data.authorized === false && h('div', { className: 'nk-banner info', role: 'status' },
    h('span', { className: 'row' }, ic('lock'), h('strong', null, '仅显示主站公开摘要'),
      fallbackLabel ? `（${fallbackLabel}）` : '', '；授权后可查看近一小时耗时、状态条与模型明细。'),
    fallback === 'error' ? nkBtn('重试', 'refresh-cw', manualRefresh, 'small outline', { disabled: state.refreshing })
      : nkBtn(fallback === 'pat_missing' ? '连接主站' : '更新凭据', 'key-round', openConnect, 'small outline'))

  const refreshError = state.error && data && h('div', { className: 'nk-banner', role: 'alert' },
    h('span', { className: 'row' }, ic('circle-alert'), h('strong', null, '渠道状态刷新失败'), '：' + nkChannelError(state.error)),
    h('span', { className: 'sub' }, state.lastOkAt ? `上次成功 ${nkTime(state.lastOkAt)}` : '尚无成功记录'))

  let body
  if (!data && state.loading) {
    body = h('div', { className: 'monitors5', 'aria-hidden': 'true', 'data-channel-loading': '1' }, [0, 1, 2].map(i => h('div', { className: 'nk-skeleton nk-skel-card', key: i })))
  } else if (!data) {
    body = h('div', { className: 'empty', role: 'alert' },
      h('p', null, '渠道状态加载失败：' + nkChannelError(state.error)),
      h('p', { className: 'sub' }, state.lastOkAt ? `上次成功 ${nkTime(state.lastOkAt)}` : '尚无成功记录'),
      nkBtn('重试', 'refresh-cw', manualRefresh, 'outline'))
  } else if (!items.length) {
    body = h('p', { className: 'empty', role: 'status' }, data.authorized ? '主站暂无可见渠道' : '主站暂无公开渠道')
  } else if (!cards.length) {
    body = h('div', { className: 'empty nk-filter-empty' }, h('p', null, '没有匹配的渠道'), nkBtn('重置筛选', 'rotate-ccw', resetFilters, 'small'))
  } else {
    body = h('div', { className: 'monitors5', 'data-channel-grid': '1' }, cards)
  }

  const updatedText = data ? `${data.authorized ? '主站授权数据' : '主站公开摘要'}${Number.isFinite(data.updatedAt) ? ' · ' + nkTime(data.updatedAt) + ' 更新' : ''}` : ''

  let modal = null
  if (detail) {
    const result = detail.result
    const item = (Array.isArray(data?.items) ? data.items.find(entry => entry.id === detail.id) : null) || result?.channel || detail.item
    const authorized = Boolean(data?.authorized) && !detail.publicOnly
    const title = `${item?.name || '渠道'} · ${authorized ? '模型明细' : '公开摘要'}`
    let panel
    if (!authorized) {
      panel = h('div', { className: 'monitorDetail5' },
        h('div', { className: 'between nk-detail-head' }, nkStatus5(item?.status), h('small', null, '近 1 小时 · 主站公开摘要')),
        nkChannelStats(item || {}),
        h('p', { className: 'note nk-detail-note' }, '当前仅显示主站公开摘要（状态与成功率）。配置有效的管理令牌后，可查看近一小时平均耗时、首字耗时、状态条与模型明细。'),
        h('p', { className: 'sub' }, '也可在主站登录后访问渠道状态页查看完整明细。'))
    } else if (detail.loading) {
      panel = h('div', { className: 'monitorDetail5' },
        h('div', { className: 'between nk-detail-head' }, nkStatus5(item?.status), h('small', null, '正在读取模型明细…')),
        nkChannelStats(item || {}),
        h('h3', null, '模型明细'),
        h('div', { className: 'nk-skeleton nk-skel-row' }), h('div', { className: 'nk-skeleton nk-skel-row' }))
    } else if (detail.error) {
      panel = h('div', { className: 'monitorDetail5' },
        h('div', { className: 'between nk-detail-head' }, nkStatus5(item?.status), h('small', null, '模型明细读取失败')),
        nkChannelStats(item || {}),
        h('div', { className: 'note up', role: 'alert' }, '模型明细加载失败：' + nkChannelError(detail.error)),
        h('div', { className: 'row' }, nkBtn('重试', 'refresh-cw', () => fetchDetail(item), 'outline small')))
    } else {
      const channel = result?.channel || item || {}
      const models = Array.isArray(result?.models) ? result.models : []
      panel = h('div', { className: 'monitorDetail5' },
        h('div', { className: 'between nk-detail-head' }, nkStatus5(channel.status),
          h('small', null, ['近 1 小时', Number.isFinite(channel.avgDurationMs) ? '平均耗时 ' + nkSeconds(channel.avgDurationMs) : '', Number.isFinite(channel.avgFirstTokenMs) ? '平均首字 ' + nkSeconds(channel.avgFirstTokenMs) : ''].filter(Boolean).join(' · '))),
        nkChannelStats(channel),
        nkTrack(channel, { bucketSeconds: result?.bucketSeconds ?? data?.bucketSeconds, windowStart: result?.windowStart ?? data?.windowStart }),
        h('h3', null, '模型明细'),
        models.length ? models.map((model, index) => nkModelStat(model, index)) : h('p', { className: 'empty' }, '近一小时暂无模型调用明细'),
        (Number.isFinite(result?.updatedAt) || Number.isFinite(data?.updatedAt)) && h('p', { className: 'sub' }, `数据更新于 ${nkTime(result?.updatedAt ?? data?.updatedAt)} · 仅只读查询，不发送探测请求`))
    }
    modal = h(Modal, { title, onClose: closeDetail,
      footer: h(React.Fragment, null, nkExtLink(siteOrigin, '/channel-status', '在主站查看', 'outline'), nkBtn('完成', 'check', closeDetail, 'primary')) }, panel)
  }

  return h(React.Fragment, null,
    header,
    fallbackBanner,
    refreshError,
    h('div', { className: 'bar nk-channel-filters' },
      h('div', { className: 'seg', role: 'group', 'aria-label': '按渠道分类筛选' }, familyTabs.map(([id, label, count]) =>
        nkBtn(`${label} ${count}`, '', () => setFamily(id), family === id ? 'chosen' : '', { key: id, 'aria-pressed': family === id }))),
      h('div', { className: 'row wrap' },
        h('span', { className: 'sub' }, ['近 1 小时', bucketText].filter(Boolean).join(' · ')),
        h('select', { id: 'health5', 'aria-label': '按状态筛选', value: health, onChange: event => setHealth(event.target.value) },
          NK_HEALTH_OPTIONS.map(([value, label]) => h('option', { key: value, value }, label))))),
    body,
    h('div', { className: 'bar' },
      h('span', { className: 'sub' }, data ? updatedText + (state.error ? ' · 显示上次成功数据' : '') : state.loading ? '正在读取渠道状态…' : ''),
      nkExtLink(siteOrigin, '/channel-status', '主站渠道状态')),
    modal)
}
