function action(text, onClick, className = '', props = {}) {
  return h('button', { type: 'button', className, onClick, ...props }, text)
}
function iconAction(name, label, onClick, props = {}) {
  return action(ic(name), onClick, 'ib', { 'aria-label': label, title: label, ...props })
}
function Modal({ title, children, footer, wide, onClose, busy, className = '' }) {
  const ref = React.useRef(null)
  React.useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const labelId = React.useId()
  return h('dialog', { ref, className: `niko-dialog ${wide ? 'wide' : ''} ${className}`, 'aria-labelledby': labelId,
    onCancel: e => { e.preventDefault(); if (!busy) onClose?.() } },
    h('div', { className: 'pophead between' }, h('h2', {id:labelId}, title), iconAction('x', '关闭', onClose, {disabled:busy})),
    h('div', { className: 'popbody' }, children),
    footer && h('div', { className: 'popfoot' }, footer))
}
function fieldRow(label, child) { return h('label', {className:'field'}, label, child) }
function switchRow(label, checked, onChange, disabled = false) {
  return h('label', {className:'setting'}, label, h('input', {type:'checkbox', className:'switch', role:'switch', checked, disabled, onChange:e=>onChange(e.target.checked)}))
}
function tabsRow(items, current, set, id) {
  return h('div', {className:'seg', id}, items.map(([value,label])=>action(label,()=>set(value),current===value?'chosen':'',{key:value,'aria-pressed':current===value})))
}
function useRemote(method, params, refresh = 0, enabled = true) {
  const [result,setResult] = React.useState({loading:enabled})
  const data = JSON.stringify(params || {})
  React.useEffect(()=>{
    if (!enabled) { setResult({loading:false}); return }
    const ctrl = new AbortController()
    setResult({loading:true})
    call(method,JSON.parse(data),ctrl.signal).then(value=>{
      if (!ctrl.signal.aborted) setResult({value,loading:false})
    },err=>{ if (!ctrl.signal.aborted) setResult({error:err.message,loading:false}) })
    return ()=>ctrl.abort()
  },[method,data,refresh,enabled])
  return result
}
function inlineError(text) { return text ? h('div',{role:'alert',className:'note up'},text) : null }
