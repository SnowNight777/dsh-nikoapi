/* Overview (ui/overview.js) - real summary from RPC `overview` (props.summary), local state from props.info,
 * public price changes from the validated public feed, never from personal alerts. */

const NK_TZ_OFFSET = 8 * 3600 * 1000
const NK_CHANGE_LABELS = {
  ratioUp: '分组倍率上涨', ratioDown: '分组倍率下降', groupAdded: '新增公开分组', groupRemoved: '分组移出公开列表',
  description: '分组说明修改', modelAdded: '组内新增模型', modelRemoved: '组内移除模型', base: '公开模型基础价格变化',
  personal: '个人实际模型价格变化', rule: '个人优惠或计费规则变化',
}
const NK_CHANGE_SHORT = {
  ratioUp: '倍率上调', ratioDown: '倍率下调', groupAdded: '新增分组', groupRemoved: '移出公开列表', description: '说明更新',
  modelAdded: '新增模型', modelRemoved: '移除模型', base: '基础价变动', personal: '个人价格变动', rule: '规则变动',
}
const NK_ERROR_TEXT = {
  rate_limited: '请求过于频繁，请稍后再试。', network: '网络请求失败，请检查连接后重试。', timeout: '请求超时，主站暂未响应。',
  upstream: '主站接口暂不可用，请稍后再试。', pat_missing: '尚未配置管理令牌，请先在设置中连接主站。',
  credential_invalid: '管理令牌已失效，请重新连接主站。', scope_missing: '当前令牌缺少所需权限。',
  channel_not_found: '该渠道已不可见或未公开。', unauthorized: '管理令牌未授权。', forbidden: '当前令牌缺少所需权限。', bad_input: '请求参数无效。',
}

function nkPad(n) { return String(n).padStart(2, '0') }
/* All times are epoch milliseconds; display in Beijing time (UTC+8, no DST). */
function nkTime(at, style = 'short') {
  if (!Number.isFinite(at)) return '—'
  const d = new Date(at + NK_TZ_OFFSET)
  if (Number.isNaN(d.getTime())) return '—'
  const date = `${nkPad(d.getUTCMonth() + 1)}/${nkPad(d.getUTCDate())}`
  const hm = `${nkPad(d.getUTCHours())}:${nkPad(d.getUTCMinutes())}`
  return style === 'hm' ? hm : `${date} ${hm}`
}
function nkNum(v) { return Number.isFinite(v) ? String(Number(v.toPrecision(9))) : '—' }
function nkPct(rate, digits = 2) { return Number.isFinite(rate) ? `${rate.toFixed(digits)}%` : null }
function nkCachePct(rate) { return Number.isFinite(rate) ? `${Number(rate.toFixed(2))}%` : null }
function nkMoney(v) { return Number.isFinite(v) ? v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—' }
function nkInt(v) { return Number.isFinite(v) ? Math.round(v).toLocaleString('zh-CN') : '—' }
function nkSeconds(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  if (ms > 0 && ms < 100) return `${nkNum(ms)} ms`
  return `${Number((ms / 1000).toFixed(2))} s`
}

/* Main-site channel status contract: operational | degraded | failed | unknown. Never derive 0% from no samples. */
function nkStatusMeta(status) {
  switch (status) {
    case 'operational': return { label: '正常', cls: 'ok', icon: 'circle-check', fill: 'var(--green)', rank: 3 }
    case 'degraded': return { label: '降级', cls: 'warn', icon: 'circle-alert', fill: 'var(--amber)', rank: 1 }
    case 'failed': return { label: '故障', cls: 'up', icon: 'circle-x', fill: 'var(--rose)', rank: 0 }
    default: return { label: '暂无调用', cls: 'sub', icon: 'circle-help', fill: 'var(--line)', rank: 2 }
  }
}
function nkStatus5(status) {
  const meta = nkStatusMeta(status)
  return h('span', { className: 'status5 ' + meta.cls }, ic(meta.icon), meta.label)
}
/* Anomalies first (failed, degraded, unknown), stable within the same status. */
function nkSortChannels(items) {
  return (Array.isArray(items) ? items : []).map((item, index) => ({ item, index }))
    .sort((a, b) => nkStatusMeta(a.item.status).rank - nkStatusMeta(b.item.status).rank || a.index - b.index)
    .map(entry => entry.item)
}
function nkCounts(counts) {
  if (!counts) return null
  return [['operational', 'ok', '正常'], ['degraded', 'warn', '降级'], ['failed', 'up', '故障'], ['unknown', 'sub', '暂无调用']]
    .filter(([key]) => Number.isFinite(counts[key]) && counts[key] > 0)
    .map(([key, cls, label]) => h('b', { key, className: cls }, `${counts[key]} ${label}`))
}

function nkBucketTitle(point, seconds) {
  const details = []
  if (Number.isFinite(point.startAt)) {
    const start = nkTime(point.startAt, 'hm')
    details.push(Number.isFinite(seconds) && seconds > 0 ? `${start} 至 ${nkTime(point.startAt + seconds * 1000, 'hm')}` : start)
  }
  details.push(nkStatusMeta(point.status).label)
  if (Number.isFinite(point.rate)) details.push(`成功率 ${nkPct(point.rate)}`)
  if (Number.isFinite(point.successCount)) details.push(`成功 ${nkInt(point.successCount)}`)
  if (Number.isFinite(point.failureCount)) details.push(`失败 ${nkInt(point.failureCount)}`)
  return details.join(' · ')
}

/* One bar per timeline bucket. Compact: sparkline in rows; otherwise: main status track. */
function nkSpark(item, bucketSeconds, compact = true) {
  const points = Array.isArray(item?.timeline) ? item.timeline : []
  const className = compact ? 'spark' : 'track5'
  if (!points.length) return h('span', { className: className + ' nk-no-data', 'aria-hidden': 'true' })
  const step = compact ? 5 : 10
  const height = compact ? 20 : 25
  const bars = points.map((point, index) => {
    const meta = nkStatusMeta(point.status)
    const title = nkBucketTitle(point, bucketSeconds)
    const opacity = point.status === 'operational' ? 0.74 : point.status === 'unknown' ? 0.75 : 1
    return h('rect', { key: index, x: index * step, y: compact ? 1 : 0, width: compact ? 3.4 : 7.6, height: compact ? 18 : 25, rx: compact ? 1.4 : 2.5, fill: meta.fill, opacity },
      h('title', null, title))
  })
  return h('svg', { className, viewBox: `0 0 ${points.length * step} ${height}`, preserveAspectRatio: 'none', role: 'img',
    'aria-label': `近一小时状态，${nkStatusMeta(item.status).label}，共 ${points.length} 个时段`, focusable: 'false' }, bars)
}
function nkTrack(item, data) {
  const bucket = data?.bucketSeconds
  const points = Array.isArray(item?.timeline) ? item.timeline : []
  if (!points.length) return null
  const start = points[0].startAt ?? data?.windowStart
  let ticks = null
  if (Number.isFinite(start) && Number.isFinite(bucket) && bucket > 0) {
    const end = Number.isFinite(points.at(-1).startAt) ? points.at(-1).startAt + bucket * 1000 : start + points.length * bucket * 1000
    ticks = h('span', { className: 'between ticks5' }, [0, 0.25, 0.5, 0.75, 1].map((p, index) =>
      h('small', { key: index }, nkTime(start + (end - start) * p, 'hm'))))
  }
  return h(React.Fragment, null, nkSpark(item, bucket, false), ticks)
}

function nkErrText(error) {
  if (!error) return ''
  if (typeof error === 'string') return error
  if (typeof error.message === 'string' && error.message) return error.message
  if (typeof error.error === 'string') return error.error
  if (error.error && typeof error.error.message === 'string') return error.error.message
  return '请求失败'
}
function nkChannelError(error) {
  const code = error?.code
  let text = NK_ERROR_TEXT[code] || nkErrText(error) || '请求失败。'
  if (code === 'scope_missing' && error?.scope) text = `当前令牌缺少权限：${error.scope}。`
  if (code === 'rate_limited' && Number.isFinite(error?.retryAfterSeconds) && error.retryAfterSeconds > 0) text += ` ${error.retryAfterSeconds} 秒后可重试。`
  return text
}

/* External links: plain origin + hard-coded path, never any credential or query token. */
function nkSiteOrigin(summary, info) {
  for (const raw of [info?.site?.origin, summary?.site?.origin]) {
    if (typeof raw !== 'string' || !raw) continue
    try {
      const url = new URL(raw)
      const local = url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)
      if ((url.protocol === 'https:' || local) && !url.username && !url.password) return url.origin
    } catch { /* try next candidate */ }
  }
  return 'https://nikoapi.xyz'
}
function nkExtLink(origin, path, label, cls = 'small', key) {
  return h('a', { key, className: 'link' + (cls ? ' ' + cls : ''), href: origin + path, target: '_blank', rel: 'noreferrer noopener' }, label, ic('arrow-up-right'))
}
function nkBtn(text, icon, onClick, cls = '', extra = {}) {
  return h('button', { type: 'button', className: cls, onClick, ...extra }, icon ? ic(icon) : null, text)
}
function nkTitle(text, icon) { return h('div', { className: 'title' }, ic(icon), h('h2', null, text)) }

/* Account states: connected | missing | unauthorized | forbidden | error. Balance without permission is never shown as 0. */
function nkHeroStatus(summary, info) {
  const account = summary?.account
  const configured = info?.connection?.managementToken?.configured === true
  if (summary?.stale || summary?.error || account?.state === 'error') return { dot: 'warn', text: '暂不可用', retry: true }
  if (account?.state === 'connected') return { dot: 'ok', text: '已连接', hint: '旅行者' + (account.displayName ? ' · ' + account.displayName : '') }
  if (account?.state === 'forbidden') return { dot: 'warn', text: '权限受限', connect: '更新凭据' }
  if (account?.state === 'unauthorized') return { dot: 'warn', text: '令牌失效', connect: '更新凭据' }
  if (!account && configured) return { dot: 'sub', text: '正在验证账号…' }
  return { dot: 'warn', text: '未连接', connect: '连接主站' }
}
function nkBalanceView(account) {
  if (!account) return { kind: 'loading' }
  const symbol = account.symbol || (account.currency === 'USD' ? '$' : account.currency === 'TOKENS' ? '' : '¥')
  if (account.state === 'connected' && Number.isFinite(account.balance)) {
    return { kind: 'value', text: (symbol ? symbol + ' ' : '') + nkMoney(account.balance), hint: account.reason || '' }
  }
  const labels = { connected: '余额不可用', missing: '未连接', unauthorized: '未授权', forbidden: '未授权', error: '暂不可用' }
  const cls = account.state === 'missing' ? 'muted' : account.state === 'connected' ? 'muted' : 'warn'
  return { kind: 'state', text: labels[account.state] || '未授权', cls, hint: account.reason || '', state: account.state || 'error' }
}

function nkAnnounceTag(type) {
  return ['warning', 'error', 'danger'].includes(String(type || '').toLowerCase()) ? '提醒' : '公告'
}

/* Compact overview entry for one price change event (same fields as ui/notifications.js delta()). */
function nkChangeEntry(change, onClick) {
  const before = change.before
  const after = change.after
  const dir = Number.isFinite(before) && Number.isFinite(after) ? Math.sign(after - before) : 0
  const title = change.model || change.name || change.group || '价格变化'
  const full = NK_CHANGE_LABELS[change.kind] || change.kind || '价格变化'
  const sub = [full, change.group && change.group !== title ? change.group : '', change.field && typeof trendField==='function' ? trendField(change.field) : change.field].filter(Boolean).join(' · ')
  const fmt = v => change.unit === '×' ? `${nkNum(v)}×` : `${nkNum(v)}${change.unit ? ' ' + change.unit : ''}`
  const pct = dir && before > 0 ? `${Number((100 * Math.abs(after - before) / before).toFixed(2))}%` : null
  let label = NK_CHANGE_SHORT[change.kind] || full
  let cls = 'gold'
  if (dir > 0) { label = '上涨 ' + (pct || fmt(Math.abs(after - before))); cls = 'up' }
  else if (dir < 0) { label = '下降 ' + (pct || fmt(Math.abs(after - before))); cls = 'down' }
  else if (change.detail) { label = change.detail }
  const key = change.id || JSON.stringify([change.at,change.kind,change.group,title,change.field])
  return h('button', { type: 'button', className: 'entry', key, onClick, title: `${full}${change.detail ? ' · ' + change.detail : ''}` },
    h('span', null, h('strong', null, title), h('small', null, sub)),
    h('span', { className: 'right ' + cls }, label, h('small', null, nkTime(change.at))))
}

function nkPublicHighlights(inbox, changes) {
  const entries = Array.isArray(inbox?.publicChanges) ? inbox.publicChanges : changes
  if (!Array.isArray(entries)) return null
  return entries.filter(e => e?.source === 'public' && Number.isFinite(e.at))
    .sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 3)
}

function Overview(props) {
  const info = props.info || {}
  const summary = props.summary || {}
  const go = typeof props.go === 'function' ? props.go : () => {}
  const openSettings = typeof props.openSettings === 'function' ? props.openSettings : () => {}
  const openConnect = typeof props.openConnect === 'function' ? props.openConnect : openSettings
  const openLines = typeof props.openLines === 'function' ? props.openLines : openSettings
  const [noticeOpen, setNoticeOpen] = React.useState(false)

  const siteOrigin = nkSiteOrigin(summary, info)
  const account = summary.account || null
  const connections = info.connection || {}
  const keys = Array.isArray(connections.keys) ? connections.keys : []
  const connectedKeys = keys.filter(key => key.credentialConfigured !== false).length
  const confirmed = Array.isArray(info.confirmed) ? info.confirmed : []
  const keysTotal = Number.isFinite(summary.keys?.total) ? summary.keys.total : null
  let chatHost = ''
  try { chatHost = new URL(info.lines?.chat || summary.line?.chat || '').host } catch { chatHost = '' }
  const hasSummary = Boolean(summary.fetchedAt || summary.account || summary.channels || summary.site || summary.error)
  const loading = !hasSummary
  const errorText = nkErrText(summary.error)
  const lastSuccess = Number.isFinite(summary.lastSuccessAt) ? summary.lastSuccessAt : null
  const partialErrors = Array.isArray(summary.errors) ? summary.errors : []
  const channelsError = partialErrors.find(e => e.source === 'channels')
  const noticeError = partialErrors.find(e => e.source === 'notice')
  const channels = channelsError ? null : summary.channels || null
  const channelItems = Array.isArray(channels?.items) ? channels.items : []
  const topChannels = nkSortChannels(channelItems).slice(0, 4)
  const historySummary = props.historySummary
  const latestChanges = nkPublicHighlights(historySummary?.available ? historySummary : props.inbox, props.changes)
  const historyError = historySummary ? historySummary.error : props.inbox?.historyError
  const announcements = Array.isArray(summary.announcements) ? summary.announcements : []
  const hero = nkHeroStatus(summary, info)
  let balance = nkBalanceView(account)
  if (!account && errorText) balance = { kind: 'state', text: '暂不可用', cls: 'warn', hint: '', state: 'error' }

  let balanceHint = ''
  if (balance.kind === 'state') {
    if (balance.state === 'error' || account?.state === 'error') balanceHint = balance.hint || '余额查询失败'
    else balanceHint = balance.hint || ''
  }

  const staleBanner = (errorText || (summary.stale && lastSuccess)) && h('div', { className: 'nk-banner' + (errorText ? '' : ' info'), role: errorText ? 'alert' : 'status' },
    h('span', { className: 'row' }, ic(errorText ? 'cloud-off' : 'clock'),
      h('strong', null, errorText ? '总览刷新失败' : '显示上次成功数据'),
      errorText ? h('span', null, '：' + errorText) : null),
    h('span', { className: 'sub' }, lastSuccess ? `上次成功 ${nkTime(lastSuccess)}` : '尚无成功记录'))

  const keysMetric = h('div', { className: 'metric', 'data-metric': 'keys' },
    h('label', null, ic('key-round'), '已接入 Key'),
    h('div', { className: 'number' }, h('strong', null, String(connectedKeys)),
      h('small', null, keysTotal != null ? `/ ${keysTotal} 个` : '个')))

  const channelSection = h('section', { 'data-niko-section': 'channels' },
    h('div', { className: 'bar' }, nkTitle('渠道状态', 'activity'), nkBtn('查看全部', 'arrow-right', () => go('channels'), 'small')),
    h('div', { className: 'between sub' },
      h('span', null, channels?.authorized === false ? '公开摘要 · 成功率' : '近 1 小时 · 成功率'),
      channelCountsNode(channels?.counts, loading)),
    loading ? h('div', null, h('div', { className: 'nk-skeleton nk-skel-row' }), h('div', { className: 'nk-skeleton nk-skel-row' }), h('div', { className: 'nk-skeleton nk-skel-row' }))
      : topChannels.length
        ? topChannels.map((item, index) => h('button', { type: 'button', className: 'chrow', key: item.id ?? index, onClick: () => go('channels'),
          'aria-label': `${item.name || '渠道'}，${nkStatusMeta(item.status).label}，查看渠道状态` },
          h('strong', null, item.name || '未命名渠道'),
          h('span', { className: 'meta ' + nkStatusMeta(item.status).cls }, h('i', { className: 'dot' }), nkStatusMeta(item.status).label),
          nkSpark(item, channels?.bucketSeconds, true),
          nkPct(item.rate) ? h('span', { className: 'rate' }, nkPct(item.rate)) : h('span', { className: 'rate sub', title: '近一小时暂无请求样本' }, '—'),
          ic('chevron-right')))
        : h('p', { className: 'empty', role: 'status' }, channelsError ? `渠道状态读取失败：${nkChannelError(channelsError)}` : channels ? '暂无公开的渠道监控' : '渠道状态暂不可用'))

  const changesSection = h('section', { 'data-niko-section': 'changes' },
    h('div', { className: 'bar' }, nkTitle('价格变化', 'chart-no-axes-combined'), nkBtn('30 天记录', 'arrow-right', () => go('prices', 'history'), 'small')),
    h('div', { className: 'between sub' }, h('span', null, '公开分组'), h('span', null, '发现时间 · 北京时间')),
    historySummary?.available && h('div',{className:'sub',role:'status'},
      '监测 '+historySummary.models+' 个模型 · 有报价 '+historySummary.quoted+' 个',
      h('div',null,'最后采集 '+nkTime(historySummary.generatedAt)+'（北京时间）',
        historyStale(historySummary.generatedAt)&&h('strong',{className:'warn'},' · 快照已过期（超过 45 分钟）'))),
    historyError && h('p', { className: 'note', role: 'status' }, historyError),
    latestChanges === null ? h('div', null, h('div', { className: 'nk-skeleton nk-skel-row' }), h('div', { className: 'nk-skeleton nk-skel-row' }))
      : latestChanges.length
        ? latestChanges.map(change => nkChangeEntry(change, () => go('prices', 'history', change)))
        : (historySummary?.available||!historyError) && h('p', { className: 'empty' }, historySummary?.available ? (historyStale(historySummary.generatedAt)?'截至该次采集暂无调价':'当前暂无调价') : historySummary?'暂无公开报价快照':'正在读取公开价格…'))

  const noticeFooter = nkBtn('完成', 'check', () => setNoticeOpen(false), 'primary')

  return h(React.Fragment, null,
    h('div', { className: 'hero', 'data-niko-overview': '1' },
      h(HeroArt),
      h('div', { className: 'heroCopy' },
        h('div', { className: 'kicker' }, '伊蕾娜的旅途手记'),
        h('h1', null, 'NikoAPI'),
        h('div', { className: 'sub' },
          h('span', { className: hero.dot }, '● ' + hero.text), hero.hint && '　' + hero.hint),
        h('div', { className: 'row' },
          nkExtLink(siteOrigin, '/', '前往主站', 'outline'),
          nkExtLink(siteOrigin, '/pricing', '模型广场', 'outline'),
          hero.connect && nkBtn(hero.connect, 'plug', openConnect, 'primary'),
          hero.retry && props.refresh && nkBtn('重新加载', 'refresh-cw', props.refresh, 'primary', { disabled: props.busy })))),
    staleBanner,
    h('div', { className: 'metrics' },
      h('div', { className: 'metric', 'data-metric': 'balance' },
        h('label', null, ic('wallet'), '账户余额'),
        h('div', { className: 'number' },
          balance.kind === 'loading' ? h('span', { className: 'nk-skeleton nk-skel-inline', 'aria-hidden': 'true' })
            : balance.kind === 'value' ? h('strong', { title: balance.hint || undefined }, balance.text)
              : h('strong', { className: 'nk-state ' + balance.cls, title: balance.hint || undefined, 'data-account-state': balance.state }, balance.text)),
        balanceHint && h('div', { className: 'sub nk-metric-hint' }, balanceHint)),
      keysMetric,
      h('div', { className: 'metric', 'data-metric': 'models' },
        h('label', null, ic('layers'), '已接入模型'),
        h('div', { className: 'number' }, h('strong', null, String(confirmed.length)), h('small', null, '项'))),
      h('div', { className: 'metric', 'data-metric': 'line' },
        h('label', null, ic('globe'), '默认 API 线路'),
        h('div', { className: 'number' },
          h('button', { type: 'button', onClick: openLines, title: '修改 API 线路', 'aria-label': '修改默认 API 线路' },
            h('span', null, chatHost || '未设置'), ic('chevron-down'))))),
    h('div', { className: 'columns' }, channelSection, changesSection),
    h('div', { className: 'quick divider' },
      h('span', { className: 'sub' }, '主站直达'),
      nkExtLink(siteOrigin, '/dashboard', '控制台'),
      nkExtLink(siteOrigin, '/keys', 'Key 管理'),
      nkExtLink(siteOrigin, '/pricing', '模型广场'),
      nkExtLink(siteOrigin, '/channel-status', '渠道状态'),
      nkBtn('主站公告' + (announcements.length ? ` (${announcements.length})` : ''), 'mail', () => setNoticeOpen(true), 'small')),
    h('div', { className: 'sub nk-overview-foot' }, '公开数据来自主站，余额与渠道明细需管理令牌；所有外链仅打开主站页面，不附带任何凭据。'),
    noticeOpen && h(Modal, { title: '主站公告', wide: true, onClose: () => setNoticeOpen(false), footer: noticeFooter },
      h('div', { className: 'notice5' },
        loading && h('p', { role: 'status' }, '正在读取主站公告…'),
        (noticeError || errorText) && h('p', { className: 'note', role: 'alert' }, `主站公告刷新失败：${noticeError ? nkChannelError(noticeError) : errorText}`),
        summary.notice && h('p', { className: 'nk-announce' }, String(summary.notice)),
        announcements.length
          ? announcements.map((item, index) => h('article', { className: 'nk-announce-item', key: item.id ?? index },
            h('div', { className: 'nk-ann-meta' },
              h('span', { className: 'tag gold' }, nkAnnounceTag(item.type)),
              h('small', null, item.at ? nkTime(item.at) : '时间未知')),
            h('div', { className: 'nk-announce' }, String(item.content ?? ''))))
          : !loading && !noticeError && !errorText && !summary.notice && h('p', { className: 'empty' }, '暂无主站公告'))))
}

/* Channel counts line used by the overview and the channel page header. */
function channelCountsNode(counts, loading) {
  if (loading && !counts) return h('span', { className: 'nk-skeleton nk-skel-inline', 'aria-hidden': 'true' })
  if (!counts) return h('span', { className: 'sub' }, '暂无汇总')
  return h('span', { className: 'nk-inline-actions', 'data-channel-counts': [counts.operational, counts.degraded, counts.failed, counts.unknown].join(',') }, nkCounts(counts))
}
