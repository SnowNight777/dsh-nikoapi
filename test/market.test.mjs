import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { buildMarket, siteFromStatus } from '../lib/portal/normalize.js'

// Load the production factory fragments without installing React into the plugin.
// A shallow hook runner drives one component at a time; no HTTP or credentials.
const source = (await Promise.all(['overview','widgets','market'].map(name=>
  readFile(new URL(`../ui/${name}.js`,import.meta.url),'utf8')))).join('\n')
const node = (type,props,...children)=>({type,props:props || {},children:children.flat(Infinity)})
function harness(remote=()=>{ throw Error('Unexpected remote operation') }) {
  let position = 0, state = []
  const React = {
    Fragment:'fragment',useRef:current=>({current}),useMemo:fn=>fn(),
    useState(initial) {
      const id = position++
      if (!(id in state)) state[id]=typeof initial==='function' ? initial() : initial
      return [state[id],v=>{state[id]=typeof v==='function' ? v(state[id]) : v}]
    },
    useReducer(fn,initial) { const [v,set]=this.useState(initial);return [v,()=>set(fn(v))] },
  }
  const scope = {h:node, React, ic:()=>node('svg'), URL,remote}
  runInNewContext(source+'\nuseRemote = remote',scope)
  return {...scope,render:(component,props)=>{position=0;return component(props)}}
}
const contents = tree=>tree?.children ? tree.children.map(contents).join('') :
  (typeof tree==='string' || typeof tree==='number' ? String(tree) : '')
function elements(tree) {
  return tree?.children ? [tree,...tree.children.flatMap(elements)] : []
}
const button = (tree,name)=>elements(tree).find(n=>n.type==='button' && (n.props['aria-label'] || contents(n))===name)
const site = siteFromStatus({data:{quota_display_type:'CNY',usd_exchange_rate:7,price:5.6,quota_per_unit:500000}})
const standard = {currency:site.currency,rate:'standard',unit:'M'}
const token = {model_name:'alpha',description:'视觉助手',quota_type:0,model_ratio:2,completion_ratio:4,cache_ratio:0.1,
  enable_groups:['low','GPT-A','unknown','negative','huge','private'],supported_endpoint_types:['openai','anthropic'],
  tags:'Vision,Code;tools',vendor_id:8}
const call = {model_name:'beta',quota_type:1,model_price:0.2,enable_groups:['GPT-A'],supported_endpoint_types:['image-generation']}
const small = {...token,model_name:'delta',description:'',model_ratio:1,completion_ratio:20,tags:'vision',enable_groups:['low']}
function data(rows=[token,call,small]) {
  return buildMarket({site,fetchedAt:1750000000000,pricingBody:{
    vendors:[{id:8,name:'Example'}],
    supported_endpoint:{openai:{path:'/v1/chat/completions',method:'POST'},anthropic:{path:'/v1/messages',method:'POST'}},
    usable_group:{low:'日常','GPT-A':'高性能',unknown:'未配置',negative:'异常',huge:'异常'},
    group_ratio:{low:0.25,'GPT-A':0.75,negative:-1,huge:1e20,private:0.01},
    model_order:{recommended:['delta'],requests:['beta','alpha'],tokens:['alpha','delta']},data:rows,
  }})
}

test('market: five facets intersect, tag counts are deduplicated, endpoint paths and descriptions are searchable',()=>{
  const ui = harness(), index = ui.marketIndex(data())
  const filters = {group:'GPT-A',vendor:'Example',tag:'tools',quota:'按 Token',endpoint:'anthropic'}
  assert.equal(index.counts.tag.get('Vision'),2)
  assert.equal(ui.marketResults(index,' /V1/MesSages ',filters,'recommended')[0].model.name,'alpha')
  assert.equal(ui.marketResults(index,'视觉',filters,'name').length,1)
  assert.equal(ui.marketResults(index,'',{...filters,quota:'按次'},'name').length,0)
  assert.equal(ui.marketResults(index,'',{group:'private'},'name').length,0)
})

test('market: ten sort choices preserve real server ranks and put inapplicable prices last both ways',()=>{
  const ui=harness(),index=ui.marketIndex(data())
  const orders={recommended:'delta alpha beta',requests:'beta alpha delta',tokens:'alpha delta beta',name:'alpha beta delta',
    inputAsc:'delta alpha beta',inputDesc:'alpha delta beta',outputAsc:'alpha delta beta',outputDesc:'delta alpha beta',
    perCallAsc:'beta alpha delta',perCallDesc:'beta alpha delta'}
  for(const [key,expected] of Object.entries(orders)) {
    assert.equal(ui.marketResults(index,'',{},key).map(row=>row.model.name).join(' '),expected,key)
  }
})

test('market: cheapest eligible vs. selected group, K/M and recharge units follow the host quote exactly once',()=>{
  const ui=harness(),index=ui.marketIndex(data())
  const cheapest=ui.marketResults(index,'alpha',{},'name')[0]
  const selected=ui.marketResults(index,'alpha',{group:'GPT-A'},'name')[0]
  assert.equal(cheapest.group.name,'low')
  assert.equal(ui.marketMoney(cheapest.price,'input',standard),'¥7')
  assert.equal(ui.marketMoney(selected.price,'input',standard),'¥21')
  assert.equal(ui.marketMoney(selected.price,'output',{...standard,unit:'K',rate:'recharge'}),'¥0.0672')
  assert.equal(ui.marketMoney(selected.price,'cacheHit',{...standard,unit:'K'}),'¥0.0021')
  assert.equal(ui.marketMoney(selected.price,'cacheWrite',standard),'—')
  const once=ui.marketResults(index,'beta',{},'name')[0]
  assert.equal(ui.marketMoney(once.price,'perCall',{...standard,unit:'K',rate:'recharge'}),'¥0.84')
  assert.equal(ui.marketUnit(once.price,standard),'次')
  assert.equal(ui.marketMoney({kind:'perMillion',input:1e-11},'input',{...standard,unit:'K'}),'¥1e-14')
})

test('market: missing and malformed group ratios never borrow another group; bad recharge rates are not free',()=>{
  const ui=harness(),index=ui.marketIndex(data())
  for (const group of ['unknown','negative','huge']) {
    const result=ui.marketResults(index,'alpha',{group},'name')[0]
    assert.equal(result.group.name,group)
    assert.equal(result.price.kind,'unknown')
    assert.equal(ui.marketMoney(result.price,'input',standard),'—')
  }
  const price=index.rows[0].model.basePrice
  for(const usdExchangeRate of [0,null,undefined,NaN,Infinity,-1,'7']) {
    assert.equal(ui.marketMoney(price,'input',{...standard,rate:'recharge',currency:{...site.currency,usdExchangeRate}}),'—')
  }
  assert.equal(ui.marketMoney({kind:'perMillion',input:0},'input',standard),'¥0')
  assert.equal(ui.marketMoney({kind:'perMillion',input:null},'input',standard),'—')
})

test('market: checked expression tiers use their own base/selected price; unsupported request rules stay nonnumeric',()=>{
  const ui=harness(),catalog=data([{...token,quota_type:1,billing_mode:'tiered_expr',
    billing_expr:'len < 200000 ? tier("短", p * 1) : tier("长", p * 2)'}])
  const row=ui.marketResults(ui.marketIndex(catalog),'',{},'name')[0]
  assert.equal(row.quota,'按 Token')
  assert.equal(ui.marketMoney(row.price,'input',standard),'¥1.75')
  const render=()=>ui.render(ui.MarketOverview,{row,options:standard})
  let tree=render()
  assert.match(contents(tree),/¥7 × 0\.25 = ¥1\.75/)
  elements(tree).find(n=>n.props['aria-label']==='计费档位').props.onChange({target:{value:'1'}})
  tree=render()
  assert.match(contents(tree),/适用条件：其他/)
  assert.match(contents(tree),/¥14 × 0\.25 = ¥3\.5/)
  assert.match(contents(tree),/¥10\.5/)
  const fixed=data([{...token,quota_type:0,billing_mode:'tiered_expr',billing_expr:'tier("基础", fixed(0.2))'}]).models[0]
  assert.equal(ui.marketQuota(fixed),'按次')
  assert.equal(ui.marketMoney(ui.marketTier(fixed.pricesByGroup.low),'perCall',standard),'¥0.35')
  assert.equal(contents(ui.marketRates({kind:'expression'},standard)),'动态计价 · 查看规则')
  assert.equal(contents(ui.marketRates({kind:'unconfigured'},standard)),'未配置价格')
})

test('market: search and filter reset are independent, cards paginate by 20, changing view resets the page',()=>{
  const ui=harness(),catalog=data(Array.from({length:21},(_,i)=>({...token,model_name:`model-${String(i).padStart(2,'0')}`})))
  const render=()=>ui.render(ui.MarketSquare,{data:catalog,focus:{group:'GPT-A'},info:{site:{origin:'https://example.test'}}})
  const cards=tree=>elements(tree).filter(node=>node.type===ui.MarketCard)
  const search=(tree,value)=>elements(tree).find(n=>n.props['aria-label']==='搜索模型').props.onChange({target:{value}})
  const filters=tree=>ui.MarketFilters(elements(tree).find(n=>n.type===ui.MarketFilters).props)
  let tree=render()
  assert.equal(cards(tree).length,20)
  assert.equal(cards(tree)[0].props.row.price.input,21)
  button(tree,'下一页').props.onClick()
  tree=render();assert.equal(cards(tree).length,1)
  button(tree,'表格视图').props.onClick()
  tree=render();assert.match(contents(tree),/第 1 \/ 2 页/)
  elements(tree).find(n=>n.props['aria-label']==='每页数量').props.onChange({target:{value:'10'}})
  tree=render();assert.match(contents(tree),/第 1 \/ 3 页/)
  button(tree,'卡片视图').props.onClick();search(render(),'model-07')
  tree=render();assert.equal(cards(tree).length,1)
  button(filters(tree),'重置').props.onClick()
  tree=render();assert.equal(cards(tree).length,1);assert.equal(cards(tree)[0].props.row.price.input,7)
  elements(filters(tree)).find(n=>n.props['data-v']==='GPT-A').props.onClick()
  button(render(),'清除搜索').props.onClick()
  tree=render();assert.equal(cards(tree).length,20);assert.equal(cards(tree)[0].props.row.price.input,21)
  search(tree,'no match');tree=render();assert.match(contents(tree),/无匹配模型/)
  button(tree,'清空筛选和搜索').props.onClick()
  assert.equal(cards(render()).length,20)
})

test('market: public group list links to its exact filter and handles an empty catalogue',()=>{
  const ui=harness(),catalog=data(),moves=[]
  const tree=ui.MarketGroups({data:catalog,go:(...args)=>moves.push(args)})
  const row=elements(tree).find(n=>n.type==='tr' && n.props.key==='GPT-A')
  assert.match(contents(row),/alpha、beta/)
  button(row,'查看价格').props.onClick()
  assert.equal(moves.length,1)
  assert.equal(moves[0][0],'prices');assert.equal(moves[0][1],'market');assert.equal(moves[0][2].group,'GPT-A')
  assert.match(contents(ui.MarketGroups({data:{groups:[]}})),/暂无可用分组/)
  assert.match(contents(ui.render(ui.MarketSquare,{data:data([])})),/主站暂无模型/)
})

test('market: access failure can retry, incomplete responses are not treated as a blank catalogue',()=>{
  const ui=harness((method,params,attempt)=>{
    assert.equal(method,'market')
    return attempt===0 ? {error:'需要账号授权'} : {value:{models:[]}}
  })
  const first=ui.render(ui.MarketPage,{view:ui.MarketSquare})
  assert.equal(first.props.role,'alert');assert.match(contents(first),/需要账号授权/)
  button(first,'重试').props.onClick()
  assert.match(contents(ui.render(ui.MarketPage,{view:ui.MarketSquare})),/价格目录不完整/)
})

test('market: sparse performance buckets preserve gaps, 0% success is not confused with a missing sample',()=>{
  const ui=harness(),start=1798610400000,hour=3600000
  const series=[{at:start,avgTtftMs:120,successRate:100},{at:start+hour,avgTtftMs:145,successRate:0},
    {at:start+hour*2,avgTtftMs:0,successRate:null},{at:start+hour*4,avgTtftMs:95,successRate:94}]
  const axis=ui.marketTimeline({series,windowStart:start,windowEnd:start+23.8*hour,groups:[]})
  const trend=ui.MarketTrend({series,axis})
  const path=elements(trend).find(node=>node.type==='path' && node.props.fill==='none')
  assert.equal((path.props.d.match(/M/g) || []).length,2)
  assert.equal(elements(trend).filter(node=>node.type==='circle').length,3)
  const rects=elements(ui.MarketAvailability({series,axis,name:'group'})).filter(node=>node.type==='rect')
  assert.equal(rects.length,3);assert.equal(rects[2].props.x,40)
  assert.match(contents(rects[1]),/0\.00%/)
  assert.equal(ui.marketPerfLabels({successRate:null}).success,null)
  assert.equal(ui.marketPerfLabels({successRate:0}).success,'0.00%')
  assert.equal(ui.marketPerfLabels({avgTps:0}).tps,null)
})

test('market: performance fetch is read-only, with real summary fallback on failure and explicit no-data state',()=>{
  const ui=harness((method,params)=>{
    assert.equal(method,'modelPerformance');assert.equal(params.model,'alpha');assert.equal(params.hours,24)
    return {value:{available:false,code:'forbidden'}}
  })
  const result=ui.render(ui.MarketPerformance,{model:{name:'alpha',performance:{successRate:92.5}}})
  assert.match(contents(result),/明细暂不可用/);assert.match(contents(result),/92\.50%/)
  assert.doesNotMatch(contents(result),/0 ms/)
  const empty=harness(()=>({value:{available:true,groups:[],series:[],summary:null}}))
  assert.match(contents(empty.render(empty.MarketPerformance,{model:{name:'alpha'}})),/暂无性能数据/)
})

test('market: API samples match advertised endpoint, encode model names, never copy secrets or follow an external path',()=>{
  const ui=harness(),origin='https://market.example'
  const model={name:"org/it’s 'special'",endpoints:['openai','openai-response','gemini','anthropic','image-generation','jina-rerank']}
  const example=(type,lang='curl',endpoints={})=>ui.marketExample(model,type,endpoints,origin,lang)
  assert.match(example('openai').code,/https:\/\/market\.example\/v1\/chat\/completions/)
  assert.ok(example('openai').code.includes(`'"'"'special'"'"'`))
  assert.equal(example('openai-response','python').body.input,'你好')
  assert.match(example('anthropic','python').code,/x-api-key.*YOUR_API_KEY/)
  assert.match(example('gemini','typescript').code,/org%2F.*:generateContent/)
  assert.match(example('gemini','typescript').code,/x-goog-api-key/)
  assert.equal(example('image-generation','javascript').body.model,model.name)
  assert.equal(example('jina-rerank').body.documents.length,2)
  assert.equal(example('embeddings'),null)
  for (const path of ['https://other.example','//other.example/v1','/\\other.example','/v1/chat?token=secret']) {
    assert.equal(example('openai','curl',{openai:{path}}),null)
  }
  assert.equal(ui.marketExample(model,'openai',{},'https://test:password@example.test','curl'),null)
})
