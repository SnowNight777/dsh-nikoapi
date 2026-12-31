    /* NikoAPI v0.2.0 — client registration (ui/register.js).
     * Last module spliced into the single client factory by scripts/build.mjs.
     * Factory bindings available here: React, h, NS, zh, en, translate, t, call, Section, pageStyles. */

    const NIKO_PANEL_ID = 'nikoapi'
    const NIKO_PACKAGE_NAME = 'dsh-nikoapi'
    const NIKO_SIDEBAR_ORDER = -2
    const NIKO_SIDEBAR_PREF_KEY = 'nikoapi.ui.sidebarVisible'
    const NIKO_UNREAD_EVENT = 'niko-unread'
    const NIKO_UNREAD_POLL_MS = 30 * 60 * 1000
    const NIKO_AVATAR_DATA_URL = "data:image/webp;base64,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"

    /* Extra copy for the DSH shell integration only (sidebar tooltip, badge, plugin detail section).
     * Merged into the existing NS dictionaries at apply time so Section and the legacy keys keep working. */
    const NIKO_UI_ZH = {
      regOpenConsole: '打开控制台',
      regSidebarShow: '在侧边栏显示',
      regSidebarShowHint: '默认开启。关闭后仍可从插件详情打开控制台。',
      regDetailTitle: 'NikoAPI 控制台',
      regDetailHint: '独立控制台页面，汇总连接、Key 与模型、渠道状态、价格与费用。',
      regUnreadCount: 'NikoAPI，{count} 条未读价格通知',
      regUnreadAny: 'NikoAPI，有未读价格通知',
    }
    const NIKO_UI_EN = {
      regOpenConsole: 'Open console',
      regSidebarShow: 'Show in sidebar',
      regSidebarShowHint: 'On by default. When off, you can still open the console from this plugin detail page.',
      regDetailTitle: 'NikoAPI console',
      regDetailHint: 'Standalone console for the connection, keys and models, channel status, prices and costs.',
      regUnreadCount: 'NikoAPI, {count} unread price notifications',
      regUnreadAny: 'NikoAPI, unread price notifications',
    }

    /* Component-local styles: rendered with the component, removed when it unmounts. No :root/html/body rules. */
    const NIKO_PAGE_CSS = `
.nkp-page{display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;width:100%;height:100%;overflow:auto;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary)}
.nkp-page>*{min-width:0}
`
    const NIKO_DETAIL_CSS = `
.nkp-detail{box-sizing:border-box;display:flex;flex-direction:column;gap:14px;width:100%;margin:20px 0 8px;padding:16px 18px;border:0.5px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px}
.nkp-detail *{box-sizing:border-box}
.nkp-detail-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px 16px;flex-wrap:wrap}
.nkp-detail-copy{min-width:0;flex:1 1 220px}
.nkp-detail-title{font-size:14px;font-weight:600;line-height:22px}
.nkp-detail-label{font-size:13px;font-weight:500;line-height:20px}
.nkp-detail-hint{margin-top:2px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.nkp-detail-row{display:flex;align-items:center;justify-content:space-between;gap:12px 16px;padding-top:12px;border-top:0.5px solid var(--dsw-alias-border-l1)}
.nkp-primary{flex:none;display:inline-flex;align-items:center;justify-content:center;height:32px;padding:0 12px;border:none;border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);font:inherit;font-size:13px;font-weight:600;line-height:20px;cursor:pointer}
@media (hover:hover){.nkp-primary:hover{background:var(--dsw-alias-button-primary-hover)}}
.nkp-primary:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
.nkp-switch{position:relative;flex:0 0 auto;box-sizing:border-box;width:36px;height:20px;padding:2px;border:0;border-radius:999px;background:var(--dsw-alias-border-l3);cursor:pointer}
.nkp-switch[aria-checked='true']{background:var(--dsw-alias-brand-primary)}
.nkp-switch:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
.nkp-switch-thumb{display:block;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-label-primary-foreground);transition:transform 120ms ease}
.nkp-switch[aria-checked='false'] .nkp-switch-thumb{background:var(--dsw-alias-switch-thumb)}
.nkp-switch[aria-checked='true'] .nkp-switch-thumb{transform:translateX(16px)}
@media (prefers-reduced-motion:reduce){.nkp-switch-thumb{transition:none}}
`
    const NIKO_SR_ONLY = { position: 'absolute', width: '1px', height: '1px', padding: 0, margin: '-1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', clipPath: 'inset(50%)', whiteSpace: 'nowrap', border: 0 }

    /* ---- unread state (sidebar badge) ---- */

    let nikoUnreadCount = 0
    const nikoUnreadListeners = new Set()

    function nikoNormalizeUnread(value) {
      return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
    }

    function nikoPublishUnread(value) {
      const next = nikoNormalizeUnread(value)
      if (next === nikoUnreadCount) return false
      nikoUnreadCount = next
      for (const listener of Array.from(nikoUnreadListeners)) {
        try { listener(next) } catch (error) { console.warn('[nikoapi] unread listener failed:', error) }
      }
      return true
    }

    function useNikoUnread() {
      const [value, setValue] = React.useState(nikoUnreadCount)
      React.useEffect(() => {
        setValue(nikoUnreadCount)
        nikoUnreadListeners.add(setValue)
        return () => { nikoUnreadListeners.delete(setValue) }
      }, [])
      return value
    }

    /* ---- sidebar launcher visibility (default on, local to this machine) ---- */

    let nikoSidebarVisible = true
    const nikoSidebarListeners = new Set()

    function nikoReadSidebarPref() {
      try {
        const stored = window.localStorage.getItem(NIKO_SIDEBAR_PREF_KEY)
        return stored !== 'off' && stored !== '0'
      } catch { return true }
    }

    /** Whether the NikoAPI avatar is shown in the DSH sidebar. Defaults to true. */
    function sidebarVisible() {
      return nikoSidebarVisible
    }

    /** Show or hide the NikoAPI avatar in the DSH sidebar; persists locally for the next session. */
    function setSidebarVisible(visible) {
      const next = Boolean(visible)
      try { window.localStorage.setItem(NIKO_SIDEBAR_PREF_KEY, next ? 'on' : 'off') } catch {}
      if (next === nikoSidebarVisible) return
      nikoSidebarVisible = next
      for (const listener of Array.from(nikoSidebarListeners)) {
        try { listener(next) } catch (error) { console.warn('[nikoapi] sidebar visibility listener failed:', error) }
      }
    }

    function useNikoSidebarVisible() {
      const [value, setValue] = React.useState(nikoSidebarVisible)
      React.useEffect(() => {
        setValue(nikoSidebarVisible)
        nikoSidebarListeners.add(setValue)
        return () => { nikoSidebarListeners.delete(setValue) }
      }, [])
      return value
    }

    /* ---- slot components ---- */

    /* The DSH sidebar owns the row button, label and tooltip; this only draws the main-site avatar. */
    function NikoSidebarIcon({ size }) {
      const edge = typeof size === 'number' && size > 0 ? size : 18
      return h('img', {
        src: NIKO_AVATAR_DATA_URL,
        alt: '',
        width: edge,
        height: edge,
        draggable: false,
        'aria-hidden': true,
        'data-nikoapi-icon': 'sidebar',
        style: { display: 'block', flex: 'none', width: edge + 'px', height: edge + 'px', borderRadius: '50%', objectFit: 'cover', userSelect: 'none', pointerEvents: 'none' },
      })
    }

    /* Non-interactive count at the end of the panel row; collapsed rail gets a dot over the icon corner. */
    function NikoSidebarBadge(props) {
      const count = useNikoUnread()
      const tr = typeof props.t === 'function' ? props.t : t
      if (count <= 0) return null
      const label = props.wide === true ? tr('regUnreadCount', { count }) : tr('regUnreadAny')
      if (props.wide === true) {
        return h('span', { 'data-nikoapi-badge': 'count', style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', minWidth: '18px', height: '18px', padding: '0 5px', borderRadius: '999px', background: 'var(--dsw-alias-state-error-primary)', color: 'var(--dsw-alias-label-primary-foreground)', fontSize: '11px', fontWeight: 600, lineHeight: '18px', fontVariantNumeric: 'tabular-nums' } },
          h('span', { 'aria-hidden': true }, count > 99 ? '99+' : String(count)),
          h('span', { style: NIKO_SR_ONLY }, label))
      }
      return h('span', { 'data-nikoapi-badge': 'dot', style: { display: 'inline-flex' } },
        h('span', { 'aria-hidden': true, style: { display: 'block', width: '8px', height: '8px', borderRadius: '50%', background: 'var(--dsw-alias-state-error-primary)', boxShadow: '0 0 0 2px var(--dsw-specific-sidebar-fill)' } }),
        h('span', { style: NIKO_SR_ONLY }, label))
    }

    /* Standalone central panel: fills the main column and follows the active DSH color scheme. */
    function NikoMainPanel(props) {
      const useTheme = props && props.useTheme
      let dark = false
      if (typeof useTheme === 'function') {
        dark = Boolean(useTheme(snapshot => Boolean(snapshot && snapshot.active && snapshot.active.colorScheme === 'dark')))
      }
      return h('div', { className: 'nkp-page', 'data-nikoapi-page': 'main' },
        h('style', null, NIKO_PAGE_CSS),
        h(Section, { dark }))
    }

    /* Bundle/row detail page contribution: the switch is on by default and can always restore the sidebar entry. */
    function NikoDetailSection(props) {
      const visible = useNikoSidebarVisible()
      const subject = props && props.subject
      const pkg = subject && (subject.kind === 'bundle' || subject.kind === 'row') ? subject.pkg : null
      if (!pkg || pkg.name !== NIKO_PACKAGE_NAME) return null
      const tr = typeof props.t === 'function' ? props.t : t
      const openConsole = props.openConsole
      const toggle = props.setSidebarVisible
      return h('section', { className: 'nkp-detail', 'data-nikoapi-detail': NIKO_PACKAGE_NAME, 'aria-label': tr('regDetailTitle') },
        h('style', null, NIKO_DETAIL_CSS),
        h('div', { className: 'nkp-detail-head' },
          h('div', { className: 'nkp-detail-copy' },
            h('div', { className: 'nkp-detail-title' }, tr('regDetailTitle')),
            h('div', { className: 'nkp-detail-hint' }, tr('regDetailHint'))),
          typeof openConsole === 'function'
            ? h('button', { type: 'button', className: 'nkp-primary', onClick: () => openConsole() }, tr('regOpenConsole'))
            : null),
        h('div', { className: 'nkp-detail-row' },
          h('div', { className: 'nkp-detail-copy' },
            h('div', { className: 'nkp-detail-label' }, tr('regSidebarShow')),
            h('div', { className: 'nkp-detail-hint' }, tr('regSidebarShowHint'))),
          typeof toggle === 'function'
            ? h('button', {
              type: 'button', role: 'switch', 'aria-checked': visible, 'aria-label': tr('regSidebarShow'), className: 'nkp-switch',
              onClick: () => toggle(!visible),
            }, h('span', { className: 'nkp-switch-thumb' }))
            : null))
    }

    /* ---- registration ---- */

    return {
      inject: ['slots', 'locale', 'layout', 'theme'],
      apply(ctx) {
        /* Existing dictionaries and the bound translate stay owned by NS so Section and the legacy keys work. */
        ctx.effect(() => ctx.locale.register(NS, { zh: { ...zh, ...NIKO_UI_ZH }, en: { ...en, ...NIKO_UI_EN } }), 'nikoapi: dictionaries')
        translate = ctx.locale.bind(NS)

        /* Unread count: window 'niko-unread' (detail = number) plus the first check and a 30-minute poll. */
        ctx.effect(() => {
          let alive = true
          const onUnread = event => {
            const raw = event && event.detail
            const next = typeof raw === 'number' ? raw : raw && typeof raw.unread === 'number' ? raw.unread : null
            if (next !== null) nikoPublishUnread(next)
          }
          const refresh = () => {
            if (!alive) return
            Promise.resolve()
              .then(() => call('notificationStatus', {}))
              .then(result => {
                if (!alive) return
                const next = result && typeof result.unread === 'number' ? result.unread : 0
                if (nikoPublishUnread(next) && typeof window.dispatchEvent === 'function') {
                  try { window.dispatchEvent(new CustomEvent(NIKO_UNREAD_EVENT, { detail: nikoUnreadCount })) } catch {}
                }
              })
              .catch(() => { /* Host not ready yet: keep the last known count; the next poll or event retries. */ })
          }
          window.addEventListener(NIKO_UNREAD_EVENT, onUnread)
          refresh()
          const timer = window.setInterval(refresh, NIKO_UNREAD_POLL_MS)
          return () => {
            alive = false
            window.removeEventListener(NIKO_UNREAD_EVENT, onUnread)
            window.clearInterval(timer)
          }
        }, 'nikoapi: unread check')

        /* Sidebar avatar + badge: registered only while the local switch is on, re-registered when restored. */
        nikoSidebarVisible = nikoReadSidebarPref()
        let sidebarDisposers = []
        const disposeSidebarEntries = () => {
          const pending = sidebarDisposers
          sidebarDisposers = []
          for (const dispose of pending) { try { dispose() } catch {} }
        }
        const syncSidebarEntries = () => {
          if (nikoSidebarVisible && sidebarDisposers.length === 0) {
            const next = []
            try {
              next.push(ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
                name: 'sidebar.panellist', id: NIKO_PANEL_ID, order: NIKO_SIDEBAR_ORDER, label: 'NikoAPI',
              }, NikoSidebarIcon)))
              next.push(ctx.slots.inject('sidebar.panellist.trailing', () => ctx.slots.register({
                name: 'sidebar.panellist.trailing', id: NIKO_PANEL_ID, order: NIKO_SIDEBAR_ORDER, locale: NS,
              }, NikoSidebarBadge)))
              sidebarDisposers = next
            } catch (error) {
              for (const dispose of next) { try { dispose() } catch {} }
              console.warn('[nikoapi] sidebar entry registration failed:', error)
            }
          } else if (!nikoSidebarVisible && sidebarDisposers.length > 0) {
            disposeSidebarEntries()
          }
        }
        nikoSidebarListeners.add(syncSidebarEntries)
        ctx.effect(() => () => {
          nikoSidebarListeners.delete(syncSidebarEntries)
          disposeSidebarEntries()
        }, 'nikoapi: sidebar entries')

        /* Standalone page and plugin-detail section stay registered even when the sidebar entry is hidden. */
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: NIKO_PANEL_ID }, NikoMainPanel))
        ctx.slots.inject('plugins.detail.section', () => ctx.slots.register({
          name: 'plugins.detail.section', id: NIKO_PANEL_ID, order: 60, locale: NS,
          inject: () => ({
            openConsole: () => { ctx.layout.selectPanel(NIKO_PANEL_ID) },
            setSidebarVisible,
          }),
        }, NikoDetailSection))
        syncSidebarEntries()
      },
    }
