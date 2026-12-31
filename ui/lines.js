function LineManager({info, onClose, setInfo, setNotice}) {
  const [draft, setDraft] = React.useState(info.lines)
  const [consent, setConsent] = React.useState({})
  const [edit, setEdit] = React.useState(null)
  const [results, setResults] = React.useState({})
  const [msg, setMsg] = React.useState('')
  const [saving, setSaving] = React.useState(false)
  const [tick, refresh] = React.useReducer(i=>i+1,0)
  const remote = useRemote('getLines', {}, tick)
  const official = remote.value?.official ?? draft.official
  const types = {chat:'对话',image:'图片',video:'视频'}
  const rows = [...official,...draft.custom.filter(row=>!official.some(o=>o.url===row.url))]
  const needs = Object.keys(types).filter(type=>draft[type] !== info.lines[type] && !official.some(row=>row.url===draft[type]))
  const replace = (previous, item) => {
    const next = {...draft, custom:draft.custom.filter(row=>row.url!==previous)}
    if (item) next.custom.push(item)
    for (const type of Object.keys(types)) if (next[type]===previous) next[type]=item?.url || info.site.origin
    setConsent({}); setDraft(next); setEdit(null); setMsg('')
  }
  const accept = () => {
    try {
      const url = new URL(edit.url.trim())
      if (url.protocol!=='https:' || url.username || url.password || url.hash || url.search || !['/','/v1','/v1/'].includes(url.pathname)) throw Error()
      if (rows.some(row=>row.url===url.origin && row.url!==edit.old)) return setMsg('地址已存在')
      replace(edit.old,{url:url.origin, name:edit.name.trim() || url.host, custom:true})
    } catch { setMsg('请输入不含凭据、参数的 HTTPS 地址，可带 /v1。') }
  }
  const copy = async url => {
    try { await navigator.clipboard.writeText(url); setMsg('已复制 '+url) }
    catch { setMsg('无法写入剪贴板，请手动复制：'+url) }
  }
  const measure = async url => {
    const show = text=>setResults(old=>({...old,[url]:text}))
    show('测速中…')
    try { const result=await call('pingLine',{url}); show(result.reachable?`${result.ms} ms`:`HTTP ${result.status}`) }
    catch { show('不可达') }
  }
  const commit = async () => {
    setSaving(true)
    try {
      setInfo(await call('saveLines',{...draft,custom:rows.filter(row=>row.custom),confirm:consent}))
      setNotice('已保存调用线路'); onClose()
    } catch (err) { setMsg(err.message); setSaving(false) }
  }
  return h(Modal,{title:'API 线路',onClose,wide:true,busy:saving,footer:h(React.Fragment,null,
    action('取消',onClose,'',{disabled:saving}),action('应用线路',commit,'primary',{disabled:saving||!!edit||needs.some(type=>consent[type]!==draft[type])}))},
    h('div',{className:'between'},h('p',{className:'sub'},'管理地址：',info.site.origin),action('刷新主站线路',refresh,'small',{disabled:remote.loading})),
    remote.error && h('p',{className:'note'},'主站线路暂不可用，显示上次保存的地址。'),
    h('div',{className:'nk-line-grid'},Object.entries(types).map(([type,label])=>h('label',{className:'field',key:type},label+'线路',
      h('select',{value:draft[type],onChange:e=>{setDraft({...draft,[type]:e.target.value});setConsent({...consent,[type]:null})}},
        !rows.some(row=>row.url===draft[type]) && h('option',{value:draft[type]},'原地址已下线，请重选'),
        rows.map(row=>h('option',{key:row.url,value:row.url},row.name===new URL(row.url).host?row.name:`${row.name} · ${new URL(row.url).host}`)))))),
    needs.map(type=>h('div',{className:'notice',key:type},'自定义服务器将收到模型 Key、请求内容及相关素材，不会收到管理令牌。',
      switchRow(`确认将${types[type]}请求发往 ${draft[type]}`,consent[type]===draft[type],ok=>setConsent({...consent,[type]:ok?draft[type]:null})))),
    h('div',{className:'bar'},h('h3',null,'地址列表'),action('添加自定义地址',()=>setEdit({name:'',url:''}),'outline')),
    edit && h('div',{className:'nk-edit-line'},
      fieldRow('名称', h('input',{value:edit.name,maxLength:60,onChange:e=>setEdit({...edit,name:e.target.value})})),
      fieldRow('HTTPS 地址',h('input',{type:'url',value:edit.url,placeholder:'https://api.example.com/v1',onChange:e=>setEdit({...edit,url:e.target.value})})),
      h('div',{className:'row end'},action('放弃',()=>setEdit(null)),action('暂存',accept,'primary'))),
    msg && h('p',{className:'note',role:'status'},msg),
    rows.map(row=>h('div',{className:'setting wrap',key:row.url},h('div',null,h('strong',null,row.name),h('div',{className:'sub'},row.url)),
      h('div',{className:'row wrap tight'},action(results[row.url]||'测速',()=>measure(row.url),'small'),
        action('复制地址',()=>copy(row.url),'small'),action('复制 /v1',()=>copy(row.url+'/v1'),'small'),
        row.custom && iconAction('square-pen','编辑 '+row.name,()=>setEdit({...row,old:row.url})),
        row.custom && iconAction('trash-2','移除 '+row.name,()=>replace(row.url,null),{className:'ib danger'})))))
}
