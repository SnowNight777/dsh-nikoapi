const mainTabs=[['overview','总览','house'],['keys','Key 与模型','key-round'],['channels','渠道状态','activity'],['prices','价格与费用','chart-no-axes-combined'],['media','生成设置','wand-sparkles']]
function ConnectDialog({info,setInfo,onClose,setNotice}) {
  const [token,setToken]=React.useState('')
  const [pending,wait]=React.useState(false)
  const [error,warn]=React.useState('')
  const connect=async()=>{
    wait(true)
    try {
      await call('connect',{managementToken:token})
      setInfo(await call('describe')); setNotice('已连接管理站点'); onClose()
    } catch(e){warn(e.message);wait(false)} finally {setToken('')}
  }
  return h(Modal,{title:'连接 NikoAPI',busy:pending,onClose,footer:h(React.Fragment,null,
    action('取消',onClose,'',{disabled:pending}),action('验证并连接',connect,'primary',{disabled:pending||!token.trim()}))},
    h('p',{className:'sub'},'管理站点：',info.site.origin),
    fieldRow(t('tokenLabel'),h('input',{type:'password',autoComplete:'off',value:token,onChange:e=>setToken(e.target.value),placeholder:t('tokenPlaceholder')})),
    h('p',{className:'note'},t('tokenHint')),inlineError(error))
}
// A five-minute collection and a thirty-minute publication can drift. Use the
// observation time, not successful downloads of an unchanged file, for freshness.
function historyStale(at,now=Date.now()) { return Number.isFinite(at)&&now-at>45*60000 }
function HistoryPane({focus}) {
  const [value,setValue]=React.useState(null)
  const [loading,setLoading]=React.useState(true)
  const [failure,setFailure]=React.useState('')
  const [attempt,retry]=React.useReducer(n=>n+1,0)
  React.useEffect(()=>{
    const ctrl=new AbortController()
    let pending=false
    async function sync(manual,initial=false) {
      if (pending||ctrl.signal.aborted) return
      pending=true;setLoading(true);setFailure('')
      try {
        if(initial) {
          const saved=await call('priceHistory',{cacheOnly:true},ctrl.signal)
          if (ctrl.signal.aborted) return
          if (saved?.data) setValue(saved)
        }
        const result=await call('priceHistory',{refresh:manual},ctrl.signal)
        if(!ctrl.signal.aborted) setValue(result)
      } catch(e){if(!ctrl.signal.aborted)setFailure(e.message||'未能连接插件，请重新读取。')}
      finally {pending=false;if(!ctrl.signal.aborted)setLoading(false)}
    }
    void sync(attempt>0,attempt===0)
    const timer=setInterval(()=>{if(!document.hidden)void sync(false)},300000)
    return ()=>{ctrl.abort();clearInterval(timer)}
  },[attempt])
  const data=value?.data
  const time=n=>n?new Date(n).toLocaleString('zh-CN',{hour12:false}):'暂无记录'
  const error=failure||value?.error
  return h(React.Fragment,null,
    h('div',{className:'bar',role:'status','aria-live':'polite'},
      h('div',{className:'sub'},data?`${value.source||'公开历史'} · ${data.prices.series.length} 条价格序列`:'公开价格历史',
        h('div',null,'上次同步：',time(value?.lastSuccessAt)),
        data&&h('div',null,'数据采集：',time(data.metadata.generatedAt))),
      action(loading?'正在同步…':error?'重新读取':'刷新历史',retry,'small',{disabled:loading})),
    !loading&&inlineError(error),
    historyStale(data?.metadata?.generatedAt)&&h('p',{className:'note',role:'status'},'公开快照已超过 45 分钟未更新，曲线止于最后采集时间。'),
    data&&data.changes.changes.length===0&&h('p',{className:'sub'},'已载入公开报价，暂未记录到调价。'),
    data?h(History,{history:data,focus}):h('p',{className:'empty'},loading?'正在读取公开历史…':'暂无已采集的公开价格历史'))
}
function PricePages(props) {
  const {priceTab,go,focus,info,openNotifications,openSettings}=props
  return h(React.Fragment,null,
    h('div',{className:'bar'},h('h1',null,'价格与费用'),h('div',{className:'row tight'},action(h(React.Fragment,null,ic('bell'),'查看调价'),openNotifications,'outline'),iconAction('settings','通知设置',openSettings))),
    h('div',{className:'between priceNav5'},tabsRow([['market','模型广场'],['history','变化记录'],['groups','分组倍率'],['cost','费用联动']],priceTab,id=>go('prices',id)),
      h('a',{target:'_blank',rel:'noreferrer',className:'link small',href:info.site.origin+'/pricing'},'主站模型广场',ic('arrow-up-right'))),
    priceTab==='market' && h(Market,props),priceTab==='groups' && h(GroupRatios,props),
    priceTab==='history' && h(HistoryPane,{focus}),priceTab==='cost' && h('div',{className:'nk-root'},h(CostTab,props)))
}
function Section({dark=false}) {
  const [info,setInfo]=React.useState(null)
  const [tab,setTab]=React.useState('overview')
  const [priceTab,setPrice]=React.useState('market')
  const [focus,locate]=React.useState(null)
  const [dialog,open]=React.useState('')
  const [summary,summarize]=React.useState({})
  const [historySummary,setHistorySummary]=React.useState(null)
  React.useEffect(()=>{
    if(!info||tab!=='overview')return
    const ctrl=new AbortController()
    let busy=false
    const check=async initial=>{
      if(busy||ctrl.signal.aborted||(!initial&&document.hidden))return
      busy=true
      try {
        for(const cacheOnly of initial?[true,false]:[false]) {
          const result=await call('priceHistory',{summaryOnly:true,cacheOnly},ctrl.signal)
          if(ctrl.signal.aborted)return
          if(result?.available||!cacheOnly)setHistorySummary(result)
        }
      } catch { if(!ctrl.signal.aborted)setHistorySummary(old=>({...old,error:'公开历史暂时无法更新。'})) }
      finally {busy=false}
    }
    void check(true)
    const timer=setInterval(()=>void check(false),5*60000)
    return ()=>{clearInterval(timer);ctrl.abort()}
  },[info,tab])
  const [notice,setNotice]=React.useState('')
  const [error,warn]=React.useState('')
  const [busy,wait]=React.useState(false)
  const [inbox,setInbox]=React.useState({changes:[],alerts:[],popup:[],unread:0})
  const [stamp,refresh]=React.useReducer(n=>n+1,0)
  const pending=React.useRef(false)
  const page=React.useRef(null)
  const run=React.useCallback(async work=>{
    if (pending.current) return
    pending.current=true; wait(true);warn('');setNotice('')
    try {return await work()}
    catch(e) {
      const detail=e.diagnostic?'（'+t('failureDiagnostic',e.diagnostic)+'）':''
      warn((e.message||t('unavailable'))+(e.retryAfterSeconds?` · ${e.retryAfterSeconds} 秒后重试`:'')+detail)
    } finally {pending.current=false; wait(false)}
  },[])
  const updateInbox=React.useCallback(next=>{
    setInbox(next)
    window.dispatchEvent(new CustomEvent('niko-unread',{detail:next.unread}))
  },[])
  const go=(name,price='market',event=null)=>{
    open('');warn('');setNotice('');setTab(name);setPrice(price);locate(event)
    if (page.current) page.current.scrollTop=0
  }
  const onClose=()=>open('')
  React.useEffect(()=>{void run(async()=>setInfo(await call('describe')))},[stamp,run])
  React.useEffect(()=>{
    if(!info||tab!=='overview')return
    const ctrl=new AbortController()
    call('overview',{},ctrl.signal).then(result=>{
      if (!ctrl.signal.aborted) summarize({...result,lastSuccessAt:result.fetchedAt})
    },e=>{if(!ctrl.signal.aborted)summarize(old=>({...old,error:e.message,stale:true}))})
    return ()=>ctrl.abort()
  },[tab,info])
  React.useEffect(()=>{
    if(!info||dialog)return
    let live=true
    const check=async()=>{
      if(document.hidden || page.current?.querySelector('dialog[open]')) return
      try {
        const next=await call('notifications',{claim:true})
        if(!live)return
        updateInbox(next)
        if(next.popup.length)open('auto')
      } catch(err){ if(live)warn(err.message) }
    }
    const initial=setTimeout(check,100)
    const timer=setInterval(check,60000)
    document.addEventListener('visibilitychange',check)
    return ()=>{live=false;clearInterval(timer);clearTimeout(initial);document.removeEventListener('visibilitychange',check)}
  },[info,dialog,updateInbox])
  React.useEffect(()=>{
    if(!notice)return
    const timer=setTimeout(()=>setNotice(''),5000)
    return ()=>clearTimeout(timer)
  },[notice])
  const loadDialog=name=>run(async()=>{updateInbox(await call('notifications'));open(name)})
  const props={info,setInfo,run,dark,go,summary,historySummary,priceTab,focus,changes:inbox.changes,openSettings:()=>loadDialog('settings'),
    openNotifications:()=>loadDialog('notifications'),openConnect:()=>open('connect'),openLines:()=>open('lines'),
    busy,setNotice,onClose,inbox,updateInbox,refresh}
  const content={overview:Overview,keys:KeyModels,channels:Channels,prices:PricePages,media:GenerationTab}
  return h('div',{className:'niko-page','data-dark':dark?'':undefined,ref:page,'data-nikoapi-ui':'v0.2.0'},
    h('style',null,CSS+'\n'+pageStyles),h(ArtDefs),
    h('div',{id:'work'},h('header',{id:'dock'},h('nav',{id:'pill','aria-label':'NikoAPI'},mainTabs.map(([id,label,icon])=>
      action(h(React.Fragment,null,ic(icon),label),e=>{go(id);e.currentTarget.scrollIntoView({inline:'nearest',block:'nearest'})},tab===id?'chosen':'',{key:id,'aria-current':tab===id?'page':undefined,disabled:busy}))),
      h('div',{className:'row',id:'tools'},iconAction('bell','价格通知',props.openNotifications,{className:'ib'+(inbox.unread?' flag':''),disabled:!info}),iconAction('settings','插件偏好设置',props.openSettings,{disabled:!info}))),
      error && h('div',{role:'alert',className:'note up between'},error,action('重试',refresh,'small')),
      notice && h('div',{className:'notice',role:'status'},notice),
      h('main',{id:'page'},info?h(content[tab],props):h('p',{className:'empty'},busy?'正在加载…':'暂时无法读取插件状态'))),
    info && dialog==='connect' && h(ConnectDialog,{...props,onClose:()=>{summarize({});onClose()}}),
    info && dialog==='lines' && h(LineManager,props),
    info && dialog==='settings' && h(Preferences,props),
    info && ['notifications','auto'].includes(dialog) && h(ChangesDialog,{...props,initial:dialog==='auto'}))
}
