const trendFields={p:'输入',c:'输出',cr:'缓存读取',cc:'缓存写入',cc1h:'缓存写入 1h',cc12h:'缓存写入 12h',img:'图片输入',img_o:'图片输出',img_cr:'图片缓存',ai:'音频输入',ao:'音频输出',fixed:'按次',seconds:'按秒',ratio:'分组倍率'}
const trendReasons={schedule:'时段倍率切换',baseline:'首次采集',price:'基础单价调整',ratio:'分组倍率调整',gap:'采集中断',unit_change:'计价单位变化',removed:'移出公开列表',resume:'恢复采集',opening:'期初'}
const trendField=field=>{const [key,...tier]=field.split('@');return [trendFields[key]||key,...tier].join(' · ')}
const trendAmount=(v,ratio,unit='')=>v==null?'暂无报价':ratio?`${Number(v.toPrecision(9))}×`:`${unit.startsWith('USD')?'$':'¥'}${Number(v.toPrecision(9))}`
function trendChange(a,b) {
  if(a==null||b==null)return '不可比'
  if(a===b)return '持平'
  if(a===0)return `+${Number(b.toPrecision(8))}`
  const pct=Math.abs((b-a)*100/a)
  return (b>a?'+':'−')+(pct<0.01?'<0.01':Number(pct.toFixed(2)))+'%'
}

function trendWindow(points,from,to) {
  const seq=[]
  let opening=null, prior=null
  for(const point of points) {
    if(point.at>to) break
    const value=Number.isFinite(point.base)&&Number.isFinite(point.ratio)&&point.ratio>0&&point.base>=0
      ? (point.finalPrice??Number((point.base*point.ratio).toPrecision(13))) : null
    const item={...point,value}
    if(point.at<=from){opening=item;continue}
    seq.push(item)
  }
  if(opening)seq.unshift({...opening,at:from,reason:opening.at<from?'opening':opening.reason})
  const prices=[],moves=[]
  for(const item of seq) {
    if(item.value!=null)prices.push(item.value)
    if(item.reason==='unit_change'||item.reason==='resume'||item.reason==='baseline')prior=null
    if(prior!=null&&item.value!=null&&prior!==item.value){item.before=prior;moves.push(item)}
    prior=item.value
  }
  const first=opening?.value??null,last=seq.at(-1)?.value??null
  const comparable=first!=null&&last!=null&&seq.slice(1).every(p=>p.value!=null&&!['unit_change','resume','baseline'].includes(p.reason))
  return {from,to,seq,moves,first,last,comparable,min:prices.length?Math.min(...prices):null,max:prices.length?Math.max(...prices):null}
}

function trendPaths({seq,to},x,y) {
  const paths=[],gaps=[]
  let active
  for(let i=0;i<seq.length;i++){
    const p=seq[i],left=x(p.at),right=x(seq[i+1]?.at??to)
    if(p.value==null){gaps.push({left,right,reason:p.reason});active=null;continue}
    if(!active||['unit_change','resume','baseline'].includes(p.reason)) {
      active={left,d:`M${left} ${y(p.value)}`};paths.push(active)
    } else active.d+=` V${y(p.value)}`
    active.d+=` H${right}`
  }
  return {paths,gaps}
}

function TrendPlot({data,ratio,selected,pick,label,unit}) {
  const ref=React.useRef(null)
  const [width,setWidth]=React.useState(640)
  const [hover,preview]=React.useState(null)
  const uid=React.useId().replace(/:/g,'')
  React.useLayoutEffect(()=>{
    const root=ref.current
    const measure=()=>{if(root.clientWidth>0)setWidth(root.clientWidth)}
    measure()
    const watch=new ResizeObserver(measure);watch.observe(root)
    return ()=>watch.disconnect()
  },[])
  const {seq,from,to,min,max}=data
  if(min==null)return h('div',{ref,id:'plot7'},h('div',{className:'empty emptyPlot7'},'当前时段没有可用的公开报价'))
  const slim=width<570,height=slim?226:246,bottom=height-34,top=15
  const spread=max-min||Math.abs(max)*0.2||1
  const power=10**Math.floor(Math.log10(spread/4))
  const step=([1,1.5,2,2.5,3,4,5,6,8,10].find(n=>n>=spread/4/power)||10)*power
  const lo=Math.max(0,Math.floor((min-spread*(min===max?0.5:0.055))/step)*step)
  const hi=Math.ceil((max+spread*(min===max?0.5:0.055))/step)*step
  const ticks=Array.from({length:Math.round((hi-lo)/step)+1},(_,i)=>lo+step*i)
  const fmt=v=>trendAmount(v,ratio,unit)
  const left=Math.min(width/3,Math.max(42,...ticks.map(n=>fmt(n).length*7+12))),right=width-(slim?10:17)
  const x=t=>left+(right-left)*(t-from)/(to-from),y=v=>bottom-(v-lo)*(bottom-top)/(hi-lo)
  const {paths,gaps}=trendPaths(data,x,y)
  const atPoint=e=>{
    const rect=e.currentTarget.getBoundingClientRect()
    const px=(e.clientX-rect.left)*width/rect.width
    const direct=Number(e.target.getAttribute('data-stamp'))
    if(direct)return direct
    let best=seq[0]
    for(const p of seq){if(x(p.at)<=px||Math.abs(px-x(p.at))<8)best=p;else break}
    return best.at
  }
  const point=seq.find(p=>p.at===hover)||selected
  const index=seq.indexOf(selected)
  const shift=n=>pick(seq[Math.min(seq.length-1,Math.max(0,index+n))].at)
  const count=slim?3:6
  const guide=x(point.at), bubble=Math.max(37,Math.min(width-37,guide))
  const keydown=e=>{
    const moves={Home:-seq.length,End:seq.length,ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1}
    if(Object.hasOwn(moves,e.key)){e.preventDefault();shift(moves[e.key])}
  }
  return h(React.Fragment,null,h('div',{ref,id:'plot7'},
    h('svg',{id:'svg7',width:'100%',height,viewBox:`0 0 ${width} ${height}`,role:'slider',tabIndex:0,'aria-label':label,
      'aria-valuemin':1,'aria-valuemax':seq.length,'aria-valuenow':index+1,'aria-valuetext':`${nkTime(selected.at)} ${fmt(selected.value)}`,
      onPointerMove:e=>{if(e.pointerType==='mouse'&&!e.buttons)preview(atPoint(e))},onPointerLeave:()=>preview(null),onClick:e=>pick(atPoint(e)),onKeyDown:keydown},
      h('defs',null,h('linearGradient',{id:'shade'+uid,x1:0,y1:0,x2:0,y2:1},h('stop',{offset:0,stopColor:'var(--plot7)',stopOpacity:0.16}),h('stop',{offset:1,stopColor:'var(--plot7)',stopOpacity:0.01})),
        h('pattern',{id:'gap'+uid,width:8,height:8,patternUnits:'userSpaceOnUse'},h('path',{d:'M-1 1L1 -1M0 8L8 0M7 9L9 7',stroke:'var(--line)'}))),
      h('g',{className:'axis7'},ticks.map((v,i)=>h('g',{key:i},h('path',{d:`M${left} ${y(v)}H${right}`}),h('text',{x:left-8,y:y(v)+4,textAnchor:'end'},fmt(v)))),
        Array.from({length:count+1},(_,i)=>{const t=from+(to-from)*i/count;return h('text',{key:i,x:x(t),y:bottom+23,textAnchor:i===0?'start':i===count?'end':'middle'},to-from<=86400000?nkTime(t,'hm'):nkTime(t).slice(0,5))})),
      gaps.map((g,i)=>h('g',{key:i,className:'gap7'},h('rect',{x:g.left,y:top,width:g.right-g.left,height:bottom-top,fill:`url(#gap${uid})`}),g.right-g.left>90&&h('text',{x:(g.left+g.right)/2,y:bottom/2,textAnchor:'middle'},trendReasons[g.reason]||'暂无报价'))),
      paths.map(({d,left:start},i)=>h('g',{key:i},h('path',{d:`${d} V${bottom} H${start}Z`,fill:`url(#shade${uid})`}),h('path',{d,className:'trace7'}))),
      seq.map(p=>p.value==null?null:h('circle',{key:p.at,'data-stamp':p.at,cx:x(p.at),cy:y(p.value),r:p.before==null?3.1:4.2,className:'point7 '+(p.before==null?'initial7':p.before<p.value?'up':'down')})),
      h('g',{pointerEvents:'none'},h('line',{x1:guide,x2:guide,y1:top,y2:bottom,stroke:'var(--gold)',strokeDasharray:'4 4'}),
        point.value!=null && h('g',null,h('circle',{cx:guide,cy:y(point.value),r:5,fill:'var(--plot7)',className:'selected7'}),
          h('rect',{x:bubble-36,y:Math.max(0,y(point.value)-34),width:72,height:22,rx:4,fill:'var(--blue)'}),
          h('text',{x:bubble,y:Math.max(0,y(point.value)-34)+15,textAnchor:'middle',fontSize:12,fill:'var(--surface)'},fmt(point.value)))))),
    h('div',{id:'readout7','aria-live':'polite'},h('div',{id:'pointInfo7'},nkTime(point.at),'　',h('b',null,trendReasons[point.reason]||'公开报价'),'　',
      point.before!=null&&`${fmt(point.before)} → `,h('b',null,fmt(point.value)),point.before!=null&&`　${trendChange(point.before,point.value)}`,
      !ratio && point.value!=null && h('small',null,('　基础 '+fmt(point.rawBase??point.base)+' × 分组 '+point.ratio+(point.timeFactor!=null?' × 时段 '+point.timeFactor:'')))),
      h('div',{className:'row tight arrows7'},iconAction('chevron-left','上一个时间点',()=>shift(-1),{disabled:index===0}),iconAction('chevron-right','下一个时间点',()=>shift(1),{disabled:index===seq.length-1}))))
}

function trendDirectory(history,ratio,group,model) {
  const directory=history.groups?.groups??[]
  const available=history.prices.series.filter(s=>(s.field==='ratio')===ratio)
  // Keep delisted series accessible for their remaining history window.
  const groups=[...new Set([...directory.filter(g=>ratio||g.models.length).map(g=>g.id),...available.map(s=>s.group)])]
  const gid=groups.includes(group)?group:groups[0]
  const grouped=available.filter(s=>s.group===gid)
  const members=directory.find(g=>g.id===gid)?.models??[]
  const models=ratio?['']:[...new Set([...members,...grouped.map(s=>s.model)])]
  const mid=models.includes(model)?model:models[0]
  return {groups,gid,models,mid,fields:grouped.filter(s=>s.model===mid)}
}
function History({history,focus}) {
  const series=history.prices.series
  const [mode,setMode]=React.useState(focus?.kind?.startsWith('ratio')?'ratio':'model')
  const [group,setGroup]=React.useState(focus?.group||'')
  const [model,setModel]=React.useState(focus?.model||'')
  const [field,setField]=React.useState(focus?.field||'')
  const [selectedUnit,selectUnit]=React.useState(focus?.unit||'')
  const [stamp,pick]=React.useState(focus?.at||null)
  const [period,setPeriod]=React.useState(30)
  const [all,setAll]=React.useState(false)
  const [query,search]=React.useState('')
  const [kind,filter]=React.useState('')
  const [expanded,expand]=React.useState(-1)
  const [limit,more]=React.useState(50)
  const root=React.useRef(null)
  const ratio=mode==='ratio'
  const {groups,gid,models,mid,fields}=trendDirectory(history,ratio,group,model)
  const fieldKey=s=>fields.some(other=>other!==s&&other.field===s.field)?`${s.field} · ${s.unit}`:s.field
  const chosen=fields.find(s=>s.field===field && s.unit===selectedUnit)||fields.find(s=>fieldKey(s)===field)||fields.find(s=>s.field==='p')||fields[0]
  const end=history.metadata.generatedAt
  const from=end-period*86400000
  const data=trendWindow(chosen?.points||[],from,end)
  const selected=data.seq.find(p=>p.at===stamp) || data.seq.at(-1)
  const unit=chosen?.unit||''
  const fmt=v=>trendAmount(v,ratio,unit)
  const change=(set,value)=>{set(value);pick(null);expand(-1);more(50)}
  const options=(id,label,rows,value,set,labelFn=v=>v)=>fieldRow(label,h('select',{id,value:value??'',onChange:e=>change(set,e.target.value),'aria-label':'选择'+label},
    rows.map(v=>h('option',{key:v,value:v},labelFn(v)))))
  const locate=row=>{
    if(row.group){setGroup(row.group);setMode(row.model&&(series.some(s=>s.group===row.group&&s.model===row.model)||history.groups?.groups?.some(g=>g.id===row.group&&g.models.includes(row.model)))?'model':'ratio');setModel(row.model||'');setField(row.field||'')}
    selectUnit(row.unit||'');pick(row.at);setAll(false);more(50);root.current?.scrollIntoView({block:'start'})
  }
  const kinds={'':'全部变化',ratio:'倍率变动',model:'模型增减',group:'分组增减',description:'说明修改',base:'基础价变动'}
  const logs=all?history.changes.changes.filter(row=>row.at>=from&&row.kind.startsWith(kind)&&[row.group,row.model,row.detail].join(' ').toLowerCase().includes(query.trim().toLowerCase())).sort((a,b)=>b.at-a.at):[...data.moves].reverse()
  const titles=all?['发现时间','分组','变化内容','调整前','调整后','曲线','详情']:['发现时间','原因','调整前','调整后（'+unit+'）','变化','曲线']
  const record=(row,i)=>{
    const isRatio=row.kind?.startsWith('ratio')||false
    const show=v=>v==null?'—':trendAmount(v,isRatio,row.unit)
    const before=row.before,after=all?row.after:row.value
    const tone=before==null||after==null?'sub':before<after?'up':'down'
    const jump=action(all?'查看':'定位',()=>locate(row),'small')
    const cells=all?[nkTime(row.at),row.group,[changeLabels[row.kind],row.model,row.field&&trendField(row.field)].filter(Boolean).join(' · '),show(before),show(after),jump,
      iconAction(expanded===i?'chevron-down':'chevron-right','展开变化明细',()=>expand(expanded===i?-1:i),{'aria-expanded':expanded===i})]:
      [nkTime(row.at),trendReasons[row.reason]||'单价调整',fmt(before),fmt(after),trendChange(before,after),jump]
    return h(React.Fragment,{key:i},h('tr',{'data-t':row.at,className:!all&&selected?.at===row.at?'marked7':''},cells.map((v,j)=>h('td',{key:j,className:j===4?tone:''},v))),
      all&&expanded===i&&h('tr',{className:'expand'},h('td',{colSpan:7},h('b',{className:tone},trendChange(before,after)),'　',row.detail||row.unit||changeLabels[row.kind])))
  }
  return h(React.Fragment,null,
    h('section',{className:'trend7',id:'trend7',ref:root},
      h('div',{className:'between head7'},h('h2',null,ic('chart-line'),'价格走势'),tabsRow([[1,'24 小时'],[7,'7 天'],[30,'30 天']],period,v=>change(setPeriod,v),'range7')),
      h('div',{className:'filters7'},tabsRow([['model','模型单价'],['ratio','分组倍率']],mode,v=>change(setMode,v),'mode7'),
        options('group7','分组',groups,gid,setGroup),!ratio&&options('model7','模型',models,mid,setModel),
        !ratio&&chosen&&options('field7','计价项',fields.map(fieldKey),chosen&&fieldKey(chosen),v=>{setField(v);selectUnit('')},v=>{const s=fields.find(f=>fieldKey(f)===v);return trendField(s.field)+(v===s.field?'':` · ${s.unit}`)})),
      !chosen ? h('p',{className:'note',role:'status'},mid?mid+' 已在分组目录中，但当前公开快照没有该型号的可比报价。需等待采集端支持相应计价规则并发布新数据。':'此分组暂无可用历史报价。') : h(React.Fragment,null,
      h('div',{className:'valueRow7'},h('div',{className:'latest7'},h('small',null,ratio?'当前倍率':'当前公开单价',' · ',unit),
        h('div',{className:'row'},h('strong',{id:'latest7'},fmt(data.last)),h('span',{id:'delta7',className:!data.comparable?'sub':data.last>data.first?'up':'down'},data.comparable?trendChange(data.first,data.last):'不可比'))),
        [['期初',fmt(data.first)],['最低',fmt(data.min)],['最高',fmt(data.max)],['调价次数',data.moves.filter(p=>p.reason!=='schedule').length+' 次']].map(([key,val])=>h('div',{key},h('small',null,key),h('b',null,val)))),
      h(TrendPlot,{key:JSON.stringify([gid,mid,chosen?.field,period]),data,ratio,selected,pick,unit,label:[gid,mid,trendField(chosen?.field||''),unit].join(' ')}),
      h('div',{className:'axisNote7'},h('span',null,'北京时间 · 按首次发现时间'),h('span',null,ratio?'公开分组倍率':'基础价 × 分组倍率 × 时段倍率',' · 不含个人优惠')),
      !ratio&&data.seq.some(p=>p.timeFactor!=null)&&h('p',{className:'sub'},'时段切换 '+data.moves.filter(p=>p.reason==='schedule').length+' 次，按实际观测绘制，不计为调价。'))),
    h('section',{className:'logs7'},h('div',{className:'between'},h('h2',null,'变化明细'),tabsRow([[false,'当前曲线'],[true,'全部记录']],all,v=>change(setAll,v),'scope7')),
      all&&h('div',{className:'row wrap',id:'logControls7'},h('input',{id:'gp',type:'search',placeholder:'搜索分组或模型',value:query,onChange:e=>change(search,e.target.value)}),options('kind','变化类型',Object.keys(kinds),kind,filter,k=>kinds[k])),
      h('div',{id:'history'},!logs.length?h('p',{className:'empty'},'该时段没有匹配的变化记录'):h('div',{className:'tablewrap'},
        h('table',null,h('thead',null,h('tr',null,titles.map(s=>h('th',{key:s},s)))),h('tbody',null,logs.slice(0,limit).map(record)))),
        limit<logs.length&&action(`展开更多 · ${logs.length-limit}`,()=>more(limit+50),'outline'))),
    h('p',{className:'sub'},'price-data · ',nkTime(end),' · 公开快照'))
}
