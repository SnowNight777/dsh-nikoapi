/* Read-only catalogue. The host owns pricing rules, account access and all HTTP requests.
 * Group prices already include both the effective multiplier and display-currency conversion. */
const marketSorts = [
  ['recommended','推荐'], ['requests','请求量最多'], ['tokens','Token 用量最多'], ['name','名称'],
  ['inputAsc','输入价格：从低到高'], ['inputDesc','输入价格：从高到低'],
  ['outputAsc','输出价格：从低到高'], ['outputDesc','输出价格：从高到低'],
  ['perCallAsc','按次价格：从低到高'], ['perCallDesc','按次价格：从高到低'],
]
const marketFields = [['input','输入'],['output','输出'],['cacheHit','缓存'],['cacheWrite','写入缓存'],
  ['cacheWrite1h','写入缓存 1 小时'],['cacheWrite12h','写入缓存 12 小时'],['image','图像输入'],['imageOutput','图像输出'],
  ['imageCache','图像缓存'],['audioInput','音频输入'],['audioOutput','音频输出']]
const marketFacets = [['group','分组'],['vendor','供应商'],['tag','模型标签'],['quota','计费类型'],['endpoint','接口类型']]
const marketValid = value => Number.isFinite(value) && value >= 0
const marketValidRatio = value => marketValid(value) && value <= 1e12
const marketRatio = value => marketValidRatio(value) ? `${value}×` : '倍率未知'
const marketCanRecharge = currency => marketValidRatio(currency.price) && currency.price > 0 &&
  marketValidRatio(currency.usdExchangeRate) && currency.usdExchangeRate > 0
const marketText = (...nodes) => h(React.Fragment,null,...nodes)

// Only the host's checked, decomposed rules can produce numeric tiers. Do not
// parse or run raw expressions in the browser, nor infer a tier from live usage.
function marketTier(price, tier=0) {
  if (price?.kind!=='expression' || !price.tiers?.length) return price
  return price.tiers[tier] || {kind:'unknown'}
}
function marketQuota(model) {
  if (model.billing.taskUsage) return '任务计费'
  const tiers = model.basePrice?.tiers
  if (tiers?.length) return tiers.every(tier=>tier.kind==='perCall') ? '按次' : '按 Token'
  if (model.quotaType === 1) return '按次'
  return model.quotaType === 0 ? '按 Token' : '计费类型未知'
}

function marketIndex(data) {
  const groups = [...data.groups].sort((a,b) =>
    (marketValidRatio(a.ratio) ? a.ratio : Infinity) - (marketValidRatio(b.ratio) ? b.ratio : Infinity) ||
    a.name.localeCompare(b.name, 'zh-CN', { numeric:true }))
  const categories = ['Claude','GPT','其他'].map(label => ({ label, groups:[] }))
  for (const group of groups) {
    const category = /claude/i.test(group.name) ? 0 : /gpt|codex/i.test(group.name) ? 1 : 2
    categories[category].groups.push(group)
  }
  const counts = {vendor:new Map(), tag:new Map(), quota:new Map(), endpoint:new Map()}
  const tags = new Map()
  const rows = data.models.map(model => {
    // The host expands wildcard groups. Never select a route outside usable_group,
    // even when an upstream row still carries a price for a private/retired group.
    const allowed = groups.filter(group => Object.hasOwn(model.pricesByGroup, group.name))
    const labels = [...new Set(model.tags.flatMap(label => label.split(/[,;|\s]+/)).filter(Boolean).map(label => {
      const key = label.toLowerCase()
      if (!tags.has(key)) tags.set(key, label)
      return tags.get(key)
    }))]
    const quota = marketQuota(model)
    const facets = {group:allowed.map(group=>group.name),vendor:model.vendor ? [model.vendor.name] : [],
      tag:labels,quota:[quota],endpoint:model.endpoints}
    for (const [field, map] of Object.entries(counts)) {
      for (const item of facets[field]) map.set(item,(map.get(item) || 0)+1)
    }
    const paths = model.endpoints.map(type=>data.endpoints[type]?.path)
    const keywords = [model.name,model.description,model.vendor?.name,...labels,...model.endpoints,...paths].join(' ').toLowerCase()
    return {model, allowed, facets, labels, quota, keywords}
  })
  return {rows,counts,categories:categories.filter(item=>item.groups.length),groups,order:data.order}
}

function marketQuote(row, selected) {
  // Only trust validated public multipliers. A missing selected price must not
  // silently fall back to some other (possibly cheaper) group.
  const group = selected ? row.allowed.find(g=>g.name===selected) : row.allowed.find(g=>marketValidRatio(g.ratio))
  const price = group && marketValidRatio(group.ratio) ? row.model.pricesByGroup[group.name] : null
  return {...row,group,price:marketTier(price) || {kind:'unknown'}}
}

function marketResults(index, query, filters, sort) {
  const text = query.trim().toLowerCase()
  const selected = Object.entries(filters).filter(([,value])=>value)
  const rows = index.rows.filter(row => row.keywords.includes(text) &&
    selected.every(([field,value])=>row.facets[field].includes(value))).map(row=>marketQuote(row,filters.group))
  const byPrice = /^(input|output|perCall)(Asc|Desc)$/.exec(sort)
  if (byPrice) {
    const field = byPrice[1], direction = byPrice[2] === 'Asc' ? 1 : -1
    // Match the site's base price ordering (not the K/M or recharge presentation).
    return rows.sort((a,b)=>{
      const x = marketTier(a.model.basePrice)?.[field], y = marketTier(b.model.basePrice)?.[field]
      if (!marketValid(x) || !marketValid(y)) return Number(marketValid(y))-Number(marketValid(x))
      return (x-y)*direction
    })
  }
  const order = index.order?.[sort] || []
  const ranks = new Map(order.map((name,i)=>[name,i]))
  return rows.sort((a,b)=>(ranks.get(a.model.name) ?? order.length)-(ranks.get(b.model.name) ?? order.length) ||
    a.model.name.localeCompare(b.model.name))
}

function marketAmount(price, field, options) {
  const value = price?.[field]
  if (!marketValid(value)) return null
  const {currency, rate, unit} = options
  let amount = value
  if (rate === 'recharge') {
    if (!marketCanRecharge(currency)) return null
    amount *= currency.price / currency.usdExchangeRate
  }
  if (price.kind === 'perMillion' && unit === 'K') amount /= 1000
  if (!marketValid(amount) || (value > 0 && amount === 0)) return null
  const rounded = Number(amount.toPrecision(9))
  return Number.isFinite(rounded) ? rounded : null
}
function marketMoney(price, field, options) {
  const value = marketAmount(price,field,options)
  if (value == null) return '—'
  const currency = options.currency
  const shown = value > 0 && value < 1e-12 ? value.toExponential() : value.toLocaleString('zh-CN',{maximumSignificantDigits:9})
  return (currency.symbol || (currency.code === 'TOKENS' ? '$' : currency.code+' ')) + shown
}
function marketUnit(price, options) {
  if (price?.kind === 'perCall') return '次'
  if (price?.kind === 'perMillion') return `1${options.unit} Token`
  return price?.kind === 'expression' ? '按规则' : '—'
}
function marketRuleLabel(price) {
  if (price?.kind === 'expression') return '动态计价 · 查看规则'
  if (price?.kind === 'unconfigured') return '未配置价格'
  return '价格未知'
}
function marketPriceFields(price) {
  if (price?.kind === 'perCall') return [['perCall','单价']]
  if (price?.kind !== 'perMillion') return []
  return marketFields.filter(([field])=>marketValid(price[field]))
}
function marketRates(price, options, compact=false) {
  const fields = marketPriceFields(price)
  if (!fields.length) return h('div',{className:'rate6 sub'},marketRuleLabel(price))
  return h('div',{className:'rate6'},fields.slice(0,compact ? 3 : fields.length).map(([field,label])=>
    h('div',{key:field},h('small',null,label),h('b',null,marketMoney(price,field,options)))))
}
function marketTable(headings, rows, label) {
  return h('div',{className:'tablewrap',tabIndex:0,role:'region','aria-label':label},h('table',null,
    h('thead',null,h('tr',null,headings.map((heading,i)=>h('th',{key:i,scope:'col'},heading)))),h('tbody',null,rows)))
}
function marketCells(key, values, props={}) {
  return h('tr',{key,...props},values.map((value,i)=>h('td',{key:i},value)))
}
function marketSelect(id,label,items,value,change) {
  return h('select',{id,'aria-label':label,value,onChange:e=>change(e.target.value)},
    items.map(([id,text])=>h('option',{key:id,value:id},text)))
}
function MarketCopy({text, label='复制模型名称'}) {
  const [message,setMessage] = React.useState('')
  React.useEffect(()=>{
    if (!message) return
    const timer = setTimeout(()=>setMessage(''),2200)
    return ()=>clearTimeout(timer)
  },[message])
  return h('span',{className:'market-copy'},iconAction(message==='已复制' ? 'copy-check' : 'copy',label,async e=>{
    e.stopPropagation()
    try { await navigator.clipboard.writeText(text); setMessage('已复制') }
    catch { setMessage('请选中文本手动复制') }
  }),message && h('small',{role:'status'},message))
}
function MarketChannels({summary,go}) {
  const recent = summary?.channels && summary.fetchedAt && Date.now()-summary.fetchedAt < 60000
  const remote = useRemote('channels',{},0,!recent)
  const data = remote.value || summary?.channels
  return h('section',{className:'public6'},h('div',{className:'between'},h('div',{className:'row wrap'},
    h('b',null,ic('activity'),' 渠道状态'),h('small',null,'近 1 小时',data?.updatedAt ? ` · ${nkTime(data.updatedAt)} 更新` : ''),
    data ? nkCounts(data.counts) : h('small',null,remote.loading ? '读取中…' : '暂无渠道摘要'),
    remote.error && h('small',{className:'warn'},data ? '刷新失败，显示上次数据' : '读取失败')),
    action(marketText('查看详情',ic('arrow-right')),()=>go('channels'),'small')),
    data?.items?.length > 0 && h('div',{className:'summary6'},data.items.map(item=>{
      const status = nkStatusMeta(item.status)
      return h('span',{key:item.id,title:`${item.name} · ${status.label}`},h('i',{className:'dot '+status.cls}),
        h('span',null,item.name),h('b',{className:status.cls},item.status==='unknown' ? '暂无调用' : nkPct(item.rate) || '—'))
    })))
}
function MarketFilters({index,filters,setFilters,folded,setFolded,active}) {
  function option(field,value,label,count,title) {
    return action(marketText(h('span',null,label),h('small',null,count)),()=>setFilters({...filters,[field]:value}),
      field==='group' ? 'group6' : 'chip6',{key:value,title,'data-f':field,'data-v':value,'aria-pressed':(filters[field] || '')===value})
  }
  return h('div',{className:'insideFilters6'},h('div',{className:'between filterTitle6'},
    h('b',null,ic('sliders-horizontal'),' 筛选',active ? ` · ${active}` : ''),
    action(marketText(ic('rotate-ccw'),'重置'),()=>setFilters({}),'small reset6',{disabled:!active})),
    marketFacets.map(([field,title])=>h('details',{key:field,'data-facet':field,open:!folded[field],
      onToggle:e=>{
        const closed = !e.currentTarget.open
        if (closed!==Boolean(folded[field])) setFolded(old=>({...old,[field]:closed}))
      }},h('summary',null,title,ic('chevron-down')),
      h('div',{className:'options6'},option(field,'','全部'+title,field==='group' ? '' : index.rows.length),
        field==='group' ? index.categories.map(({label,groups})=>h('div',{key:label,className:'groupCat6'},
          h('small',null,label),groups.map(group=>option(field,group.name,group.name,marketRatio(group.ratio),group.description)))) :
          [...index.counts[field]].map(([name,count])=>option(field,name,name,count))))))
}
function marketPerfLabels(perf) {
  const {successRate,avgLatencyMs,avgTps} = perf || {}
  return {
    success:marketValid(successRate) && successRate<=100 ? nkPct(successRate) : null,
    latency:marketValid(avgLatencyMs) && avgLatencyMs>0 ? nkSeconds(avgLatencyMs) : null,
    tps:marketValid(avgTps) && avgTps>0 ? `${Number(avgTps.toFixed(2))} t/s` : null,
  }
}
function marketGroupLabel({group,allowed}) {
  if (!group) return allowed.length ? '倍率未知' : '暂无可用分组'
  return `${group.name} · ${marketRatio(group.ratio)}`
}
function marketBillingLabel(row) {
  const tiers = row.model.basePrice?.tiers
  return tiers?.length>1 ? `${row.quota} · 首档 / ${tiers.length} 档` : row.quota
}
function MarketCard({row,options,open}) {
  const {model,labels,allowed,price} = row
  const perf = marketPerfLabels(model.performance)
  const kind = model.endpoints.includes('image-generation') ? ['image','b2'] : model.endpoints.includes('openai-video') ?
    ['video','b3'] : /code|代码/i.test(labels.join(' ')) ? ['code-xml','b4'] : ['boxes','b1']
  return h('article',{className:'resultCard6','data-id':model.name},
    h('div',{className:'row'},h('span',{className:'brand5 '+kind[1]},ic(kind[0])),
      h('div',{className:'wide'},h('b',null,model.name),h('small',null,model.vendor?.name || '未标明供应商')),
      h(MarketCopy,{text:model.name})),
    h('div',{className:'description6',title:model.description},model.description || '暂无模型说明'),
    h('small',{className:'market-tags',title:labels.join(' · ')},'标签　',labels.join(' · ') || '—'),
    h('section',null,h('div',{className:'between'},h('span',{className:'chip5'},marketBillingLabel(row)),h('small',null,'/ ',marketUnit(price,options))),
      marketRates(price,options,true),h('div',{className:'between groupLabel6'},
        h('small',{title:allowed.map(group=>group.name).join('、')},marketGroupLabel(row),allowed.length>1 ? `　+${allowed.length-1}` : ''),
        h('small',null,model.endpoints.join(' · ')))),
    h('div',{className:'between perf6'},h('small',{title:'近 24 小时：成功率 · 平均延迟 · 吞吐量'},
      perf.success && h('span',{className:'ok'},perf.success),perf.success && (perf.latency || perf.tps) ? ' · ' : '',
      [perf.latency,perf.tps].filter(Boolean).join(' · '), !perf.success && !perf.latency && !perf.tps && '暂无性能数据'),
      action(marketText('详情',ic('chevron-right')),()=>open(row),'small modelDetail6',{'aria-haspopup':'dialog'})))
}
function MarketList({rows,options,open}) {
  return marketTable(['模型','计费类型','输入 / 单价','输出','缓存','单位','供应商','标签','接口','适用分组'],rows.map(row=>{
    const {model,price,labels} = row
    const first = price.kind==='perCall' ? 'perCall' : 'input'
    return marketCells(model.name,[h('div',{className:'row'},action(model.name,e=>{e.stopPropagation();open(row)},'small modelDetail6',{'aria-haspopup':'dialog'}),
      h(MarketCopy,{text:model.name})),marketBillingLabel(row),marketPriceFields(price).length ? marketMoney(price,first,options) : marketRuleLabel(price),
      marketMoney(price,'output',options),marketMoney(price,'cacheHit',options),marketUnit(price,options),model.vendor?.name || '—',
      labels.join(' · ') || '—',model.endpoints.join(' · ') || '—',marketGroupLabel(row)],{'data-id':model.name,onClick:()=>open(row)})
  }),'模型报价')
}
function MarketOverview({row,options}) {
  const {model,allowed,group,quota,labels} = row
  const [tier,setTier] = React.useState(0)
  const tiers = model.basePrice?.tiers || []
  const base = marketTier(model.basePrice,tier)
  const groupPrice = g=>marketValidRatio(g?.ratio) ? marketTier(model.pricesByGroup[g.name],tier) : null
  const price = groupPrice(group)
  const fields = marketPriceFields(base)
  const first = fields[0]?.[0]
  const rules = [{pluginName:'模型计费',billingExpr:model.billingExpr,usageSchema:model.usageSchema},
    {pluginName:'图像计费',billingExpr:model.imagePriceExpr},...model.variants].filter(v=>v.billingExpr || v.usageSchema)
  return marketText(
    h('div',{className:'metas6'},h('span',null,'计费类型',h('b',null,quota)),
      h('span',null,'报价模式',h('b',null,options.rate==='standard' ? '标准' : '充值')),
      h('span',null,'计价单位',h('b',null,marketUnit(base,options)))),
    tiers.length>1 && h('div',{className:'market-tiers'},fieldRow('计费档位',marketSelect('marketTier','计费档位',
      tiers.map((item,i)=>[i,`${i+1} · ${item.label || '未命名档位'}`]),tier,value=>setTier(Number(value)))),
      h('p',{className:'sub'},'适用条件：',tiers[tier].condition || '以主站规则为准')),
    h('h3',null,'基础价格 ',h('small',null,'未乘分组倍率')),marketRates(base,options),
    h('h3',null,'分组价格 ',fields.length>0 && h('small',null,`每 ${marketUnit(base,options)}`)),
    allowed.length ? marketTable(['分组','倍率',...(fields.length ? fields.map(item=>item[1]) : ['计费方式'])],allowed.map(g=>{
      const selected = g===group && marketValidRatio(g.ratio)
      const quote = groupPrice(g)
      return marketCells(g.name,[marketText(g.name,selected && h('small',null,options.selected ? '已选' : '最低')),marketRatio(g.ratio),
        ...(fields.length ? fields.map(([field])=>marketMoney(quote,field,options)) : [marketRuleLabel(quote)])],
        {className:selected ? 'selectedPrice6' : ''})
    }),'分组价格') : h('p',{className:'sub'},'暂无可用分组'),
    first && group && marketAmount(price,first,options)!=null && h('p',{className:'sub calc6'},
      `${fields[0][1]}：${marketMoney(base,first,options)} × ${group.ratio} = `,
      h('b',null,marketMoney(price,first,options)),` / ${marketUnit(price,options)}`),
    rules.length>0 && marketText(h('h3',null,'主站计费规则'),h('p',{className:'sub'},'以下为主站原始规则，不含分组倍率和充值折算；实际费用取决于请求参数和用量。'),
      rules.map((rule,i)=>h('details',{className:'market-rule',key:i,open:i===0},h('summary',null,rule.pluginName || rule.pluginKey || '计费规则'),
        rule.billingExpr && h('pre',null,rule.billingExpr),Object.entries(rule.usageSchema || {}).map(([name,def])=>{
          const desc = typeof def.description==='string' ? def.description : def.description?.zh || def.description?.en
          return h('div',{key:name,className:'setting'},h('span',null,desc || name),h('code',null,[name,def.unit,def.enum?.join(' / ')].filter(Boolean).join(' · ')))
        })))),
    h('h3',null,'模型信息'),[['供应商',model.vendor?.name],['标签',labels.join('、')],['支持接口',model.endpoints.join('、')],
      ['可用分组',allowed.map(g=>g.name).join('、')]].map(([key,value])=>h('div',{className:'setting',key},h('span',{className:'sub'},key),h('b',null,value || '—'))))
}

// The server omits unsampled buckets. Position points by timestamp, not array index,
// and leave missing intervals blank rather than implying availability or 0% success.
function marketTimeline(data) {
  const hour = 3600000
  const stamps = new Set()
  for (const list of [data.series,...data.groups.map(g=>g.series)]) {
    for (const point of list) if (Number.isFinite(point.at)) stamps.add(point.at)
  }
  const times = [...stamps].sort((a,b)=>a-b)
  let step = hour
  for (let i=1;i<times.length;i++) step = Math.min(step,times[i]-times[i-1])
  const end = data.windowEnd ?? times.at(-1) ?? data.windowStart ?? 0
  const start = data.windowStart ?? (end - (24*hour-step))
  const span = Math.max(1,Math.floor((end-start)/step)+1)*step
  return {start,end,step,x:t=>(t-start)/span,width:step/span}
}
function MarketTrend({series,axis}) {
  const points = series.filter(p=>marketValid(p.avgTtftMs) && p.avgTtftMs>0 && p.at>=axis.start && p.at<=axis.end)
    .sort((a,b)=>a.at-b.at)
  if (!points.length) return h('p',{className:'sub'},'暂无首字耗时样本')
  const max = Math.ceil(points.reduce((v,p)=>Math.max(v,p.avgTtftMs),0)/100)*100
  const x = p=>60+(axis.x(p.at)+axis.width/2)*512, y = p=>130-110*p.avgTtftMs/max
  const d = points.map((p,i)=>(!i || p.at-points[i-1].at>axis.step ? 'M' : 'L')+x(p)+' '+y(p)).join(' ')
  return h('div',{className:'plot6'},h('svg',{viewBox:'0 0 596 163',role:'img','aria-label':'近 24 小时首字耗时趋势，单位毫秒'},
    [0,1,2].map(i=>h('g',{key:i},h('path',{d:`M60 ${20+i*55}H572`,stroke:'var(--line)'}),
      h('text',{x:53,y:24+i*55,textAnchor:'end'},max*(2-i)/2))),
    h('path',{d,fill:'none',stroke:'var(--blue)',strokeWidth:2}),
    points.map((p,i)=>h('circle',{key:i,cx:x(p),cy:y(p),r:3,fill:'var(--blue)'},h('title',null,`${nkTime(p.at)} · ${p.avgTtftMs} ms`))),
    [axis.start,(axis.start+axis.end)/2,axis.end].map((stamp,i)=>h('text',{key:i,x:60+i*256,y:152,textAnchor:['start','middle','end'][i]},nkTime(stamp,'hm')))))
}
function MarketAvailability({name,series,axis}) {
  const points = series.filter(p=>p.at>=axis.start && p.at<=axis.end && marketValid(p.successRate) && p.successRate<=100)
  return h('div',{className:'avail6'},h('span',null,name),points.length ?
    h('svg',{viewBox:'0 0 240 14',preserveAspectRatio:'none',role:'img','aria-label':name+' 各时段成功率'},
      points.map((p,i)=>h('rect',{key:i,x:axis.x(p.at)*240,width:axis.width*205,height:14,rx:1.5,
        fill:p.successRate===100 ? 'var(--green)' : p.successRate===0 ? 'var(--rose)' : 'var(--amber)'},
      h('title',null,`${nkTime(p.at)} · ${nkPct(p.successRate)}`)))) : h('small',null,'暂无样本'))
}
function MarketPerformance({model}) {
  const [stamp,retry] = React.useReducer(i=>i+1,0)
  const {loading,value,error} = useRemote('modelPerformance',{model:model.name,hours:24},stamp)
  if (loading) return h('p',{className:'empty',role:'status'},'正在读取主站性能数据…')
  const data = value?.available && (!value.model || value.model===model.name) ? value : null
  const summary = data?.summary || model.performance
  const perf = marketPerfLabels(summary)
  const axis = data && marketTimeline(data)
  const groups = data?.groups || []
  const hasData = summary || groups.length || data?.series.length
  return marketText(!data && h('div',{className:'between note',role:'alert'},error || '主站性能明细暂不可用',action('重试',retry,'small')),
    !hasData ? h('p',{className:'empty'},'近 24 小时暂无性能数据') : marketText(
      h('div',{className:'metas6'},h('span',null,'吞吐量',h('b',null,perf.tps || '—')),
        h('span',null,'平均延迟',h('b',null,perf.latency || '—')),h('span',null,'成功率',h('b',null,perf.success || '—'))),
      h('h3',null,'分组性能 ',h('small',null,'近 24 小时')),
      groups.length ? marketTable(['分组','首字耗时','平均延迟','TPS','成功率'],groups.map(group=>{
        const metrics = marketPerfLabels(group)
        return marketCells(group.group,[group.group,group.avgTtftMs>0 ? `${group.avgTtftMs} ms` : '—',
          metrics.latency || '—',metrics.tps || '—',metrics.success || '—'])
      }),'分组性能') : h('p',{className:'sub'},'暂无分组明细'),
      data && marketText(h('h3',null,'首字耗时趋势 ',h('small',null,'ms · 北京时间')),h(MarketTrend,{series:data.series,axis}),
        h('h3',null,'可用性 ',h('small',null,'近 24 小时 · 空白为无样本')),
        h(MarketAvailability,{name:'全部分组',series:data.series,axis}),
        groups.map(g=>h(MarketAvailability,{key:g.group,name:g.group,series:g.series,axis})))))
}

// Only produce text. No live credentials, user inputs, network calls or execution.
const marketPaths = new Map([['openai','/v1/chat/completions'],['openai-response','/v1/responses'],
  ['openai-response-compact','/v1/responses/compact'],['anthropic','/v1/messages'],['gemini','/v1beta/models/{model}:generateContent'],
  ['image-generation','/v1/images/generations'],['embeddings','/v1/embeddings'],['jina-rerank','/v1/rerank'],['openai-video','/v1/videos']])
function marketExample(model, type, endpoints, origin, lang) {
  if (!model.endpoints.includes(type)) return null
  const entry = Object.hasOwn(endpoints,type) ? endpoints[type] : null
  const path = entry?.path || marketPaths.get(type)
  if (!path || !/^\/(?!\/)/.test(path) || /[\\\s?#\x00-\x1f]/.test(path) || (entry?.method || 'POST').toUpperCase()!=='POST') return null
  let url
  try {
    const site = new URL(origin)
    if (!['https:','http:'].includes(site.protocol) || site.username || site.password) return null
    const dest = new URL(path.replaceAll('{model}',encodeURIComponent(model.name)),site.origin)
    if (dest.origin!==site.origin) return null
    url = dest.href
  } catch {return null}
  const headers = {'Content-Type':'application/json'}
  if (type==='anthropic') { headers['x-api-key']='YOUR_API_KEY';headers['anthropic-version']='2023-06-01' }
  else if (type==='gemini') headers['x-goog-api-key']='YOUR_API_KEY'
  else headers.Authorization='Bearer YOUR_API_KEY'
  let body = {model:model.name}
  switch(type) {
    case 'gemini': body={contents:[{role:'user',parts:[{text:'你好'}]}]};break
    case 'openai-response': case 'embeddings': body.input='你好';break
    case 'openai-response-compact': body.input=[{role:'user',content:'你好'}];break
    case 'image-generation': case 'openai-video': body.prompt='暮色中的湖畔小镇';break
    case 'jina-rerank': body.query='天气';body.documents=['晴天','海边'];break
    case 'anthropic': case 'openai':
      if (type==='anthropic') body.max_tokens=256
      body.messages=[{role:'user',content:'你好'}];break
    default: return null
  }
  const json = JSON.stringify(body,null,2), target = JSON.stringify(url)
  const quote = input=>"'"+input.replaceAll("'", "'\"'\"'")+"'"
  let code
  if (lang==='curl') code = [`curl -X POST ${quote(url)}`,...Object.entries(headers).map(([key,v])=>`  -H ${quote(key+': '+v)}`),`  -d ${quote(json)}`].join(' \\\n')
  else if (lang==='python') code = `import requests\n\nres = requests.post(\n    ${target},\n    headers=${JSON.stringify(headers)},\n    json=${json},\n    timeout=60,\n)\nres.raise_for_status()\nprint(res.json())`
  else code = `const response${lang==='typescript' ? ': Response' : ''} = await fetch(${target}, {\n  method: 'POST',\n  headers: ${JSON.stringify(headers,null,2)},\n  body: JSON.stringify(${json})\n});\nif (!response.ok) throw new Error(String(response.status));\nconsole.log(await response.json());`
  return {code,body}
}
function MarketApi({model,endpoints,origin}) {
  const [type,setType] = React.useState(model.endpoints[0])
  const [lang,setLang] = React.useState('curl')
  const example = marketExample(model,type,endpoints,origin,lang)
  return marketText(h('div',{className:'between apiHead6'},h('h3',null,'代码示例'),
    model.endpoints.length>0 && marketSelect('endpoint6','接口类型',model.endpoints.map(name=>[name,name]),type,setType)),
    example ? marketText(h('div',{className:'between apiTools6'},tabsRow([['curl','cURL'],['python','Python'],['typescript','TypeScript'],['javascript','JavaScript']],lang,setLang),
      h(MarketCopy,{key:type+lang,text:example.code,label:'复制示例'})),h('pre',{id:'snippet6'},example.code),
      h('p',{className:'sub'},'示例使用主站地址及模型 Key 占位符，不会自动发送请求。请勿使用管理令牌；自行执行请求可能产生费用。'),
      h('h3',null,'请求参数'),marketTable(['参数','类型','示例'],Object.entries(example.body).map(([name,value])=>marketCells(name,
        [name,Array.isArray(value) ? '数组' : typeof value==='number' ? '整数' : '字符串',Array.isArray(value) ? '见上方代码' : value])),'请求参数')) :
      h('p',{className:'note'},'此接口暂无可验证的代码示例，请查看主站文档。'),
    h('h3',null,'分组限制'),h('p',{className:'sub'},'价格目录未提供每分钟请求及 Token 限额。'))
}
function MarketDetail({row,options,endpoints,origin,onClose}) {
  const [tab,setTab] = React.useState('overview')
  const {model} = row
  const tabs = [['overview','概览','info'],['performance','性能','heart-pulse'],['api','API','code-xml']]
  return h(Modal,{title:h('span',{className:'row'},model.name,h(MarketCopy,{text:model.name})),onClose,className:'market-detail'},
    h('div',{className:'right6'},h('div',{className:'sub'},[model.vendor?.name,model.description].filter(Boolean).join(' · ')),
      h('div',{id:'detailTabs6'},tabs.map(([id,label,icon])=>action(marketText(ic(icon),label),()=>setTab(id),tab===id ? 'chosen' : '',{key:id,'aria-pressed':tab===id}))),
      h('section',{id:'detailBody6'},tab==='overview' && h(MarketOverview,{row,options}),
        tab==='performance' && h(MarketPerformance,{model}),tab==='api' && h(MarketApi,{model,endpoints,origin}))))
}

function MarketSquare({data,focus,summary,info,go,retry}) {
  const [query,setQuery] = React.useState('')
  const [filters,choose] = React.useState(()=>focus?.group ? {group:focus.group} : {})
  const [folded,setFolded] = React.useState({})
  const [mobile,openFilters] = React.useState(false)
  const [detail,open] = React.useState(null)
  const [view,setView] = React.useState('cards')
  const [unit,setUnit] = React.useState('M')
  const [rate,setRate] = React.useState('standard')
  const [sort,setSort] = React.useState('recommended')
  const [size,setSize] = React.useState(20)
  const [page,setPage] = React.useState(1)
  const resultTop = React.useRef(null), input = React.useRef(null)
  const index = React.useMemo(()=>marketIndex(data),[data])
  const list = React.useMemo(()=>marketResults(index,query,filters,sort),[index,query,filters,sort])
  const selected = index.groups.find(g=>g.name===filters.group)
  const active = Object.values(filters).filter(Boolean).length
  const options = {unit,rate,selected,currency:data.currency}
  const perPage = view==='cards' ? 20 : size
  const pages = Math.max(1,Math.ceil(list.length/perPage))
  const rows = list.slice((page-1)*perPage,page*perPage)
  const change = set=>value=>{set(value);setPage(1)}
  const jump = to=>{setPage(to);resultTop.current?.scrollIntoView({block:'start'})}
  const panel = {index,filters,setFilters:change(choose),folded,setFolded,active}
  const quote = selected ? `${selected.name} · ${marketValidRatio(selected.ratio) ? '已含 '+marketRatio(selected.ratio)+' 倍率' : '倍率未知'}` : '各模型最低可用价'
  const rechargeLabel = marketCanRecharge(data.currency) ? ` · 充值折算 ${data.currency.price} / ${data.currency.usdExchangeRate}` : ' · 主站未提供有效充值汇率，暂无法折算'
  return h('div',{className:'square6'},h(MarketChannels,{summary,go}),
    h('div',{className:'query6'},ic('search'),h('input',{id:'modelQuery',ref:input,'aria-label':'搜索模型',placeholder:'搜索模型、供应商、接口或标签',
      value:query,onChange:e=>change(setQuery)(e.target.value)}),query && iconAction('x','清除搜索',()=>{change(setQuery)('');input.current?.focus()},{id:'clear6'})),
    h('div',{className:'market6'},h('aside',{className:'filterSide6','aria-label':'模型筛选'},h(MarketFilters,panel)),
      h('section',{id:'resultTop6',ref:resultTop},
        h('div',{className:'tools6'},h('div',{className:'amount6'},h('span',{className:'narrow6'},
          action(marketText(ic('filter'),'筛选',active ? ' '+active : ''),()=>openFilters(true),'outline small',{id:'openFilters6','aria-haspopup':'dialog'})),
          h('span',{'aria-live':'polite'},h('b',null,list.length),' 个模型 ',list.length<index.rows.length && h('small',null,'/ ',index.rows.length))),
          tabsRow([['standard','标准'],['recharge','充值']],rate,setRate),tabsRow([['M','/1M'],['K','/1K']],unit,setUnit),
          marketSelect('sort6','模型排序',marketSorts,sort,change(setSort)),h('div',{className:'seg'},
            [['cards','卡片视图','layout-grid'],['table','表格视图','table-2']].map(([id,label,icon])=>iconAction(icon,label,()=>change(setView)(id),
              {key:id,'aria-pressed':id===view,className:id===view ? 'ib chosen' : 'ib'})))),
        h('div',{className:'quoteLabel6 between'},h('span',null,quote,rate==='recharge' && rechargeLabel,
          data.fetchedAt && ` · ${nkTime(data.fetchedAt)} 更新`),iconAction('refresh-cw','刷新模型广场',retry)),
        rows.length ? h('div',{id:'marketRows'},view==='table' ? h(MarketList,{rows,options,open}) :
          h('div',{className:'cards6'},rows.map(row=>h(MarketCard,{key:row.model.name,row,options,open})))) :
          h('div',{className:'empty empty6'},ic('search'),h('h3',null,index.rows.length ? '无匹配模型' : '主站暂无模型'),
            index.rows.length ? action('清空筛选和搜索',()=>{change(choose)({});setQuery('')},'outline') : action('重新读取',retry,'outline')),
        list.length>0 && (pages>1 || view==='table') && h('div',{className:'bar pager6'},h('span',null,`第 ${page} / ${pages} 页`),
          view==='table' && marketSelect('size6','每页数量',[10,20,30,40,50].map(number=>[number,`${number} 条 / 页`]),size,v=>change(setSize)(Number(v))),
          h('div',{className:'row'},action(marketText(ic('chevron-left'),'上一页'),()=>jump(page-1),'outline small',{disabled:page===1}),
            action(marketText('下一页',ic('chevron-right')),()=>jump(page+1),'outline small',{disabled:page>=pages}))))),
    mobile && h(Modal,{title:'筛选',className:'market-filters',onClose:()=>openFilters(false),
      footer:action(marketText(ic('check'),`查看 ${list.length} 个模型`),()=>openFilters(false),'primary',{id:'apply6'})},
      h('div',{className:'left6'},h(MarketFilters,panel))),
    detail && h(MarketDetail,{row:detail,options,endpoints:data.endpoints,origin:info.site.origin,onClose:()=>open(null)}))
}
function MarketGroups({data,go,retry}) {
  if (!data.groups.length) return h('div',{className:'empty'},'暂无可用分组',action('重新读取',retry,'small'))
  return h('section',{className:'market-groups'},marketTable(['分组','公开倍率','模型数量','当前模型','操作'],data.groups.map(group=>{
    const models = data.models.filter(model=>Object.hasOwn(model.pricesByGroup,group.name)).map(model=>model.name)
    const names = models.length>8 ? h('details',null,h('summary',null,models.slice(0,3).join('、'),` 等 ${models.length} 个`),models.join('、')) : models.join('、') || '—'
    return marketCells(group.name,[marketText(h('b',null,group.name),group.description && h('small',null,group.description)),
      marketRatio(group.ratio),models.length,names,action(marketText('查看价格',ic('arrow-right')),()=>go('prices','market',{group:group.name}),'small')])
  }),'分组倍率'),h('div',{className:'between'},h('small',null,'目录报价不代替所选 Key 的实际结算。'),action('刷新',retry,'small')))
}
function MarketPage({view, ...props}) {
  const [stamp,retry] = React.useReducer(i=>i+1,0)
  const {loading,value,error} = useRemote('market',{},stamp)
  if (loading) return h('p',{className:'empty',role:'status'},'正在读取主站价格目录…')
  if (error || !Array.isArray(value?.models) || !Array.isArray(value?.groups) || !value.currency) {
    return h('div',{className:'between note',role:'alert'},error || '主站价格目录不完整',action('重试',retry,'outline small'))
  }
  return h(view,{...props,data:value,retry})
}
function Market(props) { return h(MarketPage,{...props,view:MarketSquare}) }
function GroupRatios(props) { return h(MarketPage,{...props,view:MarketGroups}) }
