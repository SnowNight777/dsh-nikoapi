const changeLabels = {
  ratioUp:'分组倍率上涨',ratioDown:'分组倍率下降',groupAdded:'新增公开分组',groupRemoved:'分组移出公开列表',
  description:'分组说明修改',modelAdded:'组内新增模型',modelRemoved:'组内移除模型',base:'公开模型基础价格变化',
  personal:'个人实际模型价格变化',rule:'个人优惠或计费规则变化'
}
function Preferences({info,inbox,onClose,updateInbox,openConnect,openLines}) {
  const [prefs,set] = React.useState(inbox.prefs)
  const [visible,show] = React.useState(sidebarVisible)
  const [busy,pending] = React.useState(false)
  const [error,warn] = React.useState('')
  const save = async()=>{
    pending(true)
    try {
      updateInbox(await call('savePreferences',prefs))
      setSidebarVisible(visible)
      onClose()
    } catch(err){warn(err.message);pending(false)}
  }
  const toggle=(key,label)=>switchRow(label,prefs[key],v=>set({...prefs,[key]:v}))
  return h(Modal,{title:'插件偏好设置',busy,onClose,footer:h(React.Fragment,null,action('取消',onClose,'',{disabled:busy}),action('保存设置',save,'primary',{disabled:busy}))},
    h('h3',null,'入口与线路'),switchRow('侧边栏显示 NikoAPI',visible,show),
    h('div',{className:'setting'},'主站账号',action(info.connection.managementToken.configured?'更新凭据':'连接账号',openConnect,'outline')),
    h('div',{className:'setting'},'API 线路',action(new URL(info.lines.chat).host,openLines,'outline')),
    h('h3',null,'价格与模型通知'),toggle('popup','弹窗总开关'),toggle('badge','未读角标'),
    h('label',{className:'setting'},'通知范围',h('select',{value:prefs.scope,onChange:e=>set({...prefs,scope:e.target.value})},h('option',{value:'connected'},'已接入的分组'),h('option',{value:'all'},'全部可见分组'))),
    ...Object.entries(changeLabels).map(([key,title])=>switchRow(title,prefs.kinds[key],v=>set({...prefs,kinds:{...prefs.kinds,[key]:v}}))),
    toggle('merge','同批变化合并通知'),toggle('startup','启动时检查未读变化'),inlineError(error))
}

function ChangesDialog({info,inbox,updateInbox,initial,onClose,openSettings,go}) {
  const [filter,pick] = React.useState(0)
  const [search,query] = React.useState('')
  const [limit,more] = React.useState(12)
  const [busy,pending] = React.useState(false)
  const [error,warn] = React.useState('')
  const source=initial?inbox.popup:inbox.changes
  const direction=e=>Number.isFinite(e.before)&&Number.isFinite(e.after)?Math.sign(e.after-e.before):0
  const visible=source.filter(e=>(!filter||direction(e)===filter)&&[e.group,e.name,e.model,e.field].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const ack = async()=>{
    pending(true)
    try {
      const next=await call('markRead',{scopeId:inbox.scopeId,ids:source.map(e=>e.id)})
      if (initial && !next.prefs.merge && next.alerts.length) {
        const batch=await call('notifications',{claim:true})
        if (batch.popup.length) {updateInbox(batch);pending(false);query('');pick(0);return}
      }
      updateInbox(next);onClose()
    } catch(err) {warn(err.message);pending(false)}
  }
  function delta(e) {
    const sign=direction(e)
    const pct=e.before>0 ? `${Number((100*Math.abs(e.after-e.before)/e.before).toFixed(2))}%` : null
    const fmt=v=>e.unit==='×'?`${v}×`:`${v} ${e.unit||''}`
    return h('div',{className:'changes5',key:e.id},
      h('div',{className:'between'},h('b',null,e.model||e.name||e.group),h('span',{className:'chip5'},e.group,' · ',e.source==='personal'?'个人':'公开')),
      h('div',{className:'sub'},changeLabels[e.kind]||e.kind,' · ',new Date(e.at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})),
      sign ? h('div',{className:'delta5'},h('span',null,e.field?trendField(e.field):e.detail||'分组倍率'),
        h('span',{className:'before5'},h('del',null,fmt(e.before)),ic('arrow-right'),h('strong',{className:sign>0?'up':'down'},fmt(e.after))),
        h('span',{className:'status5 '+(sign>0?'up':'down')},ic(sign>0?'trending-up':'trending-down'),sign>0?'上涨 ':'下降 ',pct||fmt(Math.abs(e.after-e.before))))
        : h('div',{className:'note'},e.detail || changeLabels[e.kind]),
      e.source==='public' && action('定位到记录',()=>go('prices','history',e),'small'))
  }
  return h(Modal,{title:h('span',{className:'row'},h('span',{className:'priceIcon5'},ic('chart-no-axes-combined')),'价格变化'),onClose,busy,
    footer:h(React.Fragment,null,action('通知设置',openSettings),action('模型广场',()=>go('prices','market'),'outline'),
      action(initial && !inbox.prefs.merge && inbox.alerts.length>1?'下一条':'我知道了',ack,'primary',{id:'ack5',disabled:busy}))},
    h('div',{className:'notice5'},h('div',{className:'sub'},initial?'自上次查看以来':'最近变化',' · 个人价格与公开历史分开记录'),
      h('div',{id:'directions5'},...[[0,'全部'],[1,'上涨'],[-1,'下降']].map(([id,label])=>action(`${label} ${source.filter(e=>!id||direction(e)===id).length}`,()=>{pick(id);more(12)},id===1?'up':id===-1?'down':'all5',{'aria-pressed':filter===id}))),
      h('input',{id:'deltaSearch',type:'search',value:search,placeholder:'搜索模型或分组',onChange:e=>{query(e.target.value);more(12)}}),
      h('div',{id:'deltaList5'},visible.length?visible.slice(0,limit).map(delta):h('p',{className:'empty'},'没有符合条件的变动'),
        visible.length>limit && action('展开其余 '+(visible.length-limit)+' 项',()=>more(limit+12),'outline')),
      inbox.personalError && h('div',{className:'note'},inbox.personalError),inbox.historyError && h('div',{className:'note'},inbox.historyError),inlineError(error)))
}
