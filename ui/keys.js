function linkedNames(info, id) {
  const names = info.confirmed.filter(row=>row.keyId===id).map(row=>row.modelId)
  for (const [kind,title] of [['image','图片'],['video','视频']]) {
    const media = info[kind]
    if (media?.keyId===id) names.push(title+'：'+(media.model||'默认配置'))
  }
  for (const task of info.video?.tasks||[]) if (task.keyId===id && !['completed','failed'].includes(task.status)) names.push(`视频任务：${task.id}`)
  return names.join('、') || '无已关联模型和生成配置'
}

function keyFoldState(visible, folded) {
  const allExpanded = visible.length > 0 && visible.every(k=>!folded[k.id])
  return { allExpanded, label: allExpanded?'全部收起':'全部展开', disabled: !visible.length,
    toggle: () => allExpanded ? Object.fromEntries(visible.map(k=>[k.id,true])) : {} }
}

function KeyModels(props) {
  const {info,run,busy,setNotice,setInfo,openConnect} = props
  const [manager,manage] = React.useState(false)
  const [confirm,show] = React.useState(false)
  const [search,query] = React.useState('')
  const [normalFolds,setNormalFolds] = React.useState({})
  const [searchFolds,setSearchFolds] = React.useState({})
  const [revision,refresh] = React.useReducer(x=>x+1,0)
  const connected = info.connection.managementToken.configured
  const selected = info.connection.keys
  const remote = useRemote('previewModels',{modelsOnly:true,force:revision>0},revision,selected.length>0)
  const [choices,setChoices] = React.useState(null)
  const saved = new Set(info.confirmed.map(m=>pairId(m.keyId,m.modelId)))
  const picked = choices || saved
  const models = remote.value?.keys || []
  const affected = [...new Set([...saved,...picked])].filter(id=>saved.has(id)!==picked.has(id))
  const choose = (key,rows,mode) => {
    const next = new Set(picked)
    for(const row of rows) {
      const id=pairId(key.id,row.modelId)
      if (mode==='all'||!next.has(id)) next.add(id); else next.delete(id)
    }
    setChoices(next)
  }
  const save = () => run(async()=>{
    const selections = models.map(k=>({keyId:k.id,modelIds:k.models.filter(m=>picked.has(pairId(k.id,m.modelId))).map(m=>m.modelId)}))
    const result = await call('confirmModels',{selections})
    setInfo(await call('describe')); setChoices(null); show(false)
    setNotice(result.registration.lastStatus==='error'?result.registration.lastMessage:`已接入 ${result.registration.count} 个模型`)
  })
  const q = search.trim().toLowerCase()
  const visible = models.map(key=>({...key,models:key.models.filter(m=>`${key.name} ${key.group} ${m.name} ${m.modelId}`.toLowerCase().includes(q))})).filter(k=>!q||k.models.length)
  // Keep the main list's fold state while exploring search results.
  const folded = q ? searchFolds : normalFolds
  const fold = q ? setSearchFolds : setNormalFolds
  const toggle = keyFoldState(visible, folded)
  const directory = info.keyDirectory
  return h(React.Fragment,null,
    h('div',{className:'bar'},h('div',null,h('h1',null,'Key 与模型'),h('div',{className:'sub'},`主站 ${directory.at ? directory.total : '待同步'} 个 Key　·　已接入 ${selected.length} 个　·　${info.confirmed.length} 个模型`)),
      action(h(React.Fragment,null,ic('key-round'),connected?'管理全部 Key':'连接账号'),connected?()=>manage(true):openConnect,'primary',{id:'manageAll',disabled:busy})),
    h('div',{className:'bar'},h('input',{id:'findKey',type:'search',value:search,onChange:e=>{query(e.target.value);setSearchFolds({})},placeholder:'搜索 Key 或模型'}),
      h('div',{className:'row tight wrap'},action(toggle.label,()=>fold(toggle.toggle()),'small',{'aria-controls':'keylist','aria-expanded':toggle.allExpanded,disabled:toggle.disabled}),
        iconAction('refresh-cw','刷新模型',refresh,{disabled:busy||remote.loading}))),
    inlineError(remote.error),
    !visible.length && h('div',{className:'empty'},remote.loading?'正在读取模型…':selected.length?'暂无匹配模型':'暂无已接入的 Key'),
    h('div',{id:'keylist'},visible.map(k=>{
      const expanded = !folded[k.id]
      const ratio = directory.groups.find(g=>g.id===k.group)?.ratio
      return h('section',{key:k.id,className:'keyrow'},
        h('div',{className:'between'},action(h(React.Fragment,null,ic(expanded?'chevron-down':'chevron-right'),h('span',null,k.name,h('small',{className:'meta'},groupTitle(k.group,directory.groups),ratio!=null?` · ${ratio}×`:''))),()=>fold({...folded,[k.id]:expanded}),'toggler',{'aria-expanded':expanded}),
          h('span',{className:'sub'},`已选 ${k.models.filter(m=>picked.has(pairId(k.id,m.modelId))).length} / ${k.models.length}`)),
        inlineError(k.error),expanded && h(React.Fragment,null,
          h('div',{className:'models'},k.models.map(m=>h('label',{className:'row',key:m.modelId,title:`${m.modelId} · ${priceText(m.price)}`},
            h('input',{type:'checkbox',checked:picked.has(pairId(k.id,m.modelId)),onChange:()=>choose(k,[m]),disabled:busy}),m.name||m.modelId))),
          h('div',{className:'row end'},action('全选',()=>choose(k,k.models,'all'),'small'),action('反选',()=>choose(k,k.models,'invert'),'small'))))
    })),
    h('div',{className:'applybar between'},h('span',{className:'sub'},`已选 ${picked.size} · ${affected.length} 项变更`),
      action('预览接入变更',()=>show(true),'primary',{disabled:busy||!models.length||models.some(k=>k.error)})),
    confirm && h(Modal,{title:'预览接入变更',onClose:()=>show(false),busy,footer:h(React.Fragment,null,action('返回',()=>show(false),'',{disabled:busy}),action('确认接入',save,'primary',{disabled:busy}))},
      !affected.length && h('p',null,'模型选择没有变化，将重新核对并注册当前路由。'),
      affected.map(id=>{const [key,model]=JSON.parse(id);return h('p',{className:picked.has(id)?'ok':'up',key:id},picked.has(id)?'接入':'移除',` · #${key} · ${model}`)}),
      h('p',{className:'note'},'按 Key 分别注册模型，不改变本会话的默认模型。')),
    manager && h(KeyManager,{info,onClose:()=>manage(false),onApplied:next=>{setInfo(next);manage(false);setChoices(null);setNormalFolds({});setSearchFolds({});query('');refresh();setNotice('Key 列表已更新')}}))
}

function KeyEditor({item, directory, info, back, put}) {
  const [row, set] = React.useState(item)
  const [error, warn] = React.useState('')
  const change = patch => set(old=>({...old, ...patch}))
  const groups = new Map([['','继承账号分组'],['auto','自动分组'], ...directory.groups.map(g=>[g.id,`${g.id} · ${g.ratio??'未知'}×${g.desc?' · '+g.desc:''}`])])
  if (!groups.has(row.group)) groups.set(row.group,row.group)
  const save = () => {
    const name = row.name.trim()
    const amount = row.unlimitedQuota ? 0 : Number(row.remainQuota)
    if (!name || /^(sk-|nap_)/i.test(name) || new TextEncoder().encode(name).length>50) return warn('名称限 50 个 UTF-8 字节，请勿输入密钥。')
    if (!Number.isSafeInteger(amount) || amount<0) return warn('额度必须为非负整数。')
    if (row.group==='auto' && directory.autoGroupLimit>0 && row.autoGroups?.length>directory.autoGroupLimit) return warn(`最多可选 ${directory.autoGroupLimit} 个分组。`)
    if (row.restrictionsChanged && row.modelLimitsEnabled && !(row.modelLimits||[]).some(v=>v.trim())) return warn('启用模型限制时至少选择一个模型。')
    if (row.expiresAt>0 && row.expiresAt<=Date.now()/1000 && row.active) return warn('有效期已过，请调整有效期。')
    put({...row, name, remainQuota:amount, edited:true})
  }
  const options = directory.autoGroups || []
  return h(Modal,{title:row.id>0?'查看与编辑 Key':'新建 Key',onClose:back,footer:h(React.Fragment,null,
    action('返回列表',back),action('暂存并返回',save,'primary',{id:'saveDraft'}))},
    h('div',{className:'keymgr editor'},
      row.id>0 && h('div',{className:'sub'},`#${row.id} · ${t(row.status)} · 已用 ${row.usedQuota??'未知'} quota`),
      fieldRow('名称',h('input',{id:'kn',value:row.name,maxLength:50,placeholder:'只填写名称，不填写密钥',onChange:e=>change({name:e.target.value})})),
      fieldRow('分组',h('select',{id:'kg',value:row.group,onChange:e=>change({group:e.target.value})}, [...groups].map(([value,label])=>h('option',{key:value,value},label)))),
      row.group==='auto' && h('div',null,h('p',{className:'sub'},'自动分组 · 留空使用主站默认顺序'),
        h('div',{className:'row wrap'},options.map(g=>{
          const id = typeof g==='string'?g:g.id
          const list = row.autoGroups??[]
          return h('label',{key:id,className:'row'},h('input',{type:'checkbox',checked:list.includes(id),onChange:e=>change({autoGroups:e.target.checked?[...list,id]:list.filter(x=>x!==id)})}),id)
        })),switchRow('跨组重试',row.crossGroupRetry===true,v=>change({crossGroupRetry:v}))),
      h('div',{className:'fields'},fieldRow('剩余额度（quota，留空为无限）',h('input',{type:'number',id:'kl',min:0,step:1,value:row.unlimitedQuota?'':row.remainQuota??'',onChange:e=>change({unlimitedQuota:e.target.value==='',remainQuota:e.target.value})})),
        fieldRow('有效期',h('select',{id:'kt',value:row.term??'keep',onChange:e=>{const term=e.target.value; change({term,expiresAt:term==='keep'?item.expiresAt:term==='forever'?-1:Math.floor(Date.now()/1000)+Number(term)*86400})}},
          h('option',{value:'keep'},item.expiresAt>0?new Date(item.expiresAt*1000).toLocaleString():'长期'),
          item.expiresAt>0 && h('option',{value:'forever'},'长期'),[7,30,90].map(days=>h('option',{value:days,key:days},days+' 天'))))),
      h('details',null,h('summary',null,'高级限制'),
        switchRow('限制可用模型',!!row.modelLimitsEnabled,v=>change({modelLimitsEnabled:v,restrictionsChanged:true})),
        row.modelLimitsEnabled && fieldRow('模型 ID（每行一项）',h('textarea',{rows:3,value:(row.modelLimits||[]).join('\n'),onChange:e=>change({modelLimits:e.target.value.split(/[\n,]/),restrictionsChanged:true})})),
        fieldRow('IP 白名单（每行一项，留空不限制）',h('textarea',{rows:2,value:(row.allowIps||[]).join('\n'),onChange:e=>change({allowIps:e.target.value.split('\n'),restrictionsChanged:true})})),
        switchRow('允许通过此 Key 查询账号额度',row.allowUserQuotaQuery!==false,v=>change({allowUserQuotaQuery:v,restrictionsChanged:true}))),
      switchRow('在本机接入',row.active,v=>change({active:v}),row.status==='disabled'),
      h('div',{className:'notice'},row.active?'最终确认后按分组更新模型。':'仅取消本机接入，主站 Key 保留。',row.id>0 && h('p',null,'当前关联：',linkedNames(info,row.id))),inlineError(error)))
}

function KeyManager({info, onClose, onApplied}) {
  const [version, reload] = React.useReducer(i=>i+1,0)
  const {value:directory,loading,error} = useRemote('keyDraft',{},version)
  const [basket,setBasket] = React.useState(null)
  const [search,query] = React.useState('')
  const [filter,choose] = React.useState('all')
  const [editing,edit] = React.useState(null)
  const [deleting,ask] = React.useState(null)
  const [final,confirm] = React.useState(false)
  const [busy,pending] = React.useState(false)
  const [failure,warn] = React.useState('')
  const [invalid,stale] = React.useState(false)
  const serial = React.useRef(-1)
  const active = id=>info.connection.keys.some(k=>k.id===id)
  const rows = basket ?? (directory?.keys||[]).map(k=>({...k,active:active(k.id)}))
  const removed = rows.filter(k=>k.trash)
  const changed = k => k.trash?'待删除':k.id<0?'待新建':k.edited||active(k.id)!==k.active?'待应用':''
  const update = (id,patch)=>setBasket(rows.map(k=>k.id===id?{...k,...patch}:k))
  const shown = rows.filter(k=>`${k.name} ${k.group} #${k.id}`.toLowerCase().includes(search.toLowerCase().trim()) &&
    (filter==='all'||(filter==='dirty'?changed(k):!k.trash && k.active===(filter==='on'))))
  const open = async k => {
    if (k.edited || k.id<0) return edit(k)
    pending(true)
    try { edit({...k, ...await call('keyDetail',{id:k.id}), id:k.id,active:k.active}) }
    catch (e) {warn(e.message)} finally {pending(false)}
  }
  const back = ()=>{ask(null); edit(null);confirm(false)}
  const commit = async () => {
    if (removed.length && !final) {confirm(true);return}
    pending(true)
    try {
      const response = await call('applyKeys', {revision:directory.revision, rows:rows.map(k=>({
        id:k.id, active:k.active&&!k.trash, remove:!!k.trash,
        ...(k.edited&&!k.trash ? {edit:{name:k.name,group:k.group,autoGroups:k.autoGroups,crossGroupRetry:k.crossGroupRetry,
          remainQuota:k.remainQuota,unlimitedQuota:k.unlimitedQuota,expiresAt:k.expiresAt??-1,
          ...(k.restrictionsChanged?{modelLimitsEnabled:!!k.modelLimitsEnabled,modelLimits:(k.modelLimits||[]).map(s=>s.trim()).filter(Boolean),
            allowIps:(k.allowIps||[]).map(s=>s.trim()).filter(Boolean),allowUserQuotaQuery:k.allowUserQuotaQuery!==false}:{})}} : {})})),
        approved:final?removed.map(k=>k.id):[]})
      onApplied(response)
    } catch (e) { warn(e.message); stale(true); back() } finally {pending(false)}
  }
  if (editing) return h(KeyEditor,{info,directory,item:editing,back,put:k=>{
    setBasket(rows.some(x=>x.id===k.id)?rows.map(x=>x.id===k.id?k:x):[k,...rows]);query('');choose('all');back()
  }})
  if (deleting || final) return h(Modal,{title:final?'最后确认 · 从主站永久删除':'要从主站删除这个 Key 吗？',busy,onClose:back,
    footer:h(React.Fragment,null,action('返回核对',back,'',{disabled:busy}),action(final?'确认永久删除并更新':'标记为待删除',final?commit:()=>{update(deleting.id,{trash:true});back()},'solidDanger',{id:final?'deleteFinal':'markDelete',disabled:busy}))},
    h('p',null,'若只想取消本机接入，请返回列表取消勾选。'),
    h('p',{className:'up'},'永久删除后，所有使用这些 Key 的应用将无法调用，且不可撤销。'),
    (final?removed:[deleting]).map(k=>h('div',{className:'notice',key:k.id},h('b',null,`#${k.id} · ${directory.keys.find(x=>x.id===k.id)?.name}`),h('p',null,'本机关联：',linkedNames(info,k.id)))))
  return h(Modal,{title:'全部 Key',wide:true,busy,onClose,footer:h(React.Fragment,null,
    h('span',{className:'sub wide'},`共 ${rows.length-removed.length} 个 · 选中 ${rows.filter(k=>k.active&&!k.trash).length} 个 · ${rows.filter(changed).length} 项变更`),
    action('取消',onClose,'',{disabled:busy}),action(busy?'正在处理…':'确认并更新模型列表',commit,'primary',{id:'commitKeys',disabled:busy||invalid||!directory?.revision}))},
    h('div',{className:'keymgr'},h('div',{className:'between'},h('div',{className:'row wrap'},
      h('input',{type:'search',id:'allKeySearch',placeholder:'搜索名称或分组',value:search,onChange:e=>query(e.target.value)}),
      h('select',{id:'keyStatus',value:filter,'aria-label':'筛选 Key',onChange:e=>choose(e.target.value)},['全部状态','已接入','未接入','待变更'].map((l,i)=>h('option',{key:l,value:['all','on','off','dirty'][i]},l)))),
      action('新建 Key',()=>edit({id:serial.current--,name:'',group:'',active:true,unlimitedQuota:true,expiresAt:-1,status:'enabled'}),'outline',{id:'newKey',disabled:busy||!directory})),
      inlineError(failure||error), (invalid||error) && action('重新读取并核对主站状态',()=>{setBasket(null);warn('');stale(false);reload()},'outline'),
      h('div',{id:'directory'},h('div',{className:'keyline keylabels'},['接入 / 名称','分组与倍率','额度 / 期限','操作'].map(x=>h('span',{key:x},x))),
        shown.length===0 && h('p',{className:'empty'},loading?'正在读取…':'没有匹配的 Key'),
        shown.map(k=>h('div',{key:k.id,'data-kid':k.id,className:`keyline ${k.trash?'deleted':''}`},
          h('label',{className:'row'},h('input',{type:'checkbox','aria-label':'接入 '+k.name,checked:k.active&&!k.trash,disabled:busy||k.trash||k.status!=='enabled',onChange:e=>update(k.id,{active:e.target.checked})}),
            h('span',null,h('b',null,k.name),h('small',null,k.id>0?`#${k.id} · `:'',k.trash?'待删除':k.status!=='enabled'?t(k.status):k.active?'已接入':'未接入'))),
          h('span',null,groupTitle(k.group,directory.groups),h('small',null,(directory.groups.find(g=>g.id===k.group)?.ratio??'未知')+'×')),
          h('span',null,k.unlimitedQuota?'无限':k.remainQuota??'未知',h('small',null,k.expiresAt>0?new Date(k.expiresAt*1000).toLocaleDateString():'长期')),
          h('span',{className:'row end tight'},h('small',{className:'gold'},changed(k)),k.trash?action('撤销',()=>update(k.id,{trash:false}),'small'):
            h(React.Fragment,null,iconAction('square-pen','查看与编辑 '+k.name,()=>open(k),{className:'ib editDraft',disabled:busy}),
              iconAction('trash-2','删除 '+k.name,()=>k.id<0?setBasket(rows.filter(x=>x.id!==k.id)):ask(k),{className:'ib danger erase',disabled:busy})))) )),
      h('p',{className:'note'},'取消勾选只会从本机移除。删除主站 Key 会让其他使用它的应用也无法调用。')))
}
