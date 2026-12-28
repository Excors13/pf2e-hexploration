// Compile only the hexes touched by a planned route.
// Points are [x,y]. A bank is a connected piece of dry ground within ONE hex.
const EPS = 1e-7;
const sub = ([x,y],[u,v]) => [x-u,y-v];
const cross = ([x,y],[u,v]) => x*v-y*u;
const between = t => t >= -EPS && t <= 1+EPS;
const pairs = (points,closed) => points.slice(closed?0:1).map((b,i) =>
  [points[closed?(i+points.length-1)%points.length:i], b]);

function onLine([x,y], a,b) {
  const d=sub(b,a), p=sub([x,y],a);
  return Math.abs(cross(p,d)) <= EPS*Math.hypot(...d)
    && p[0]*d[0]+p[1]*d[1] >= -EPS && p[0]*d[0]+p[1]*d[1] <= d[0]**2+d[1]**2+EPS;
}
function inside([x,y], poly) {
  let yes=false;
  for(const [a,b] of pairs(poly,true)){
    if ((a[1]>y)!==(b[1]>y) && x<a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1])) yes=!yes;
  }
  return yes;
}
const unique = ns => ns.sort((a,b)=>a-b).filter((x,i,a)=>!i||x-a[i-1]>EPS);
function root(cell) {
  while(cell.parent) cell=cell.parent;
  return cell;
}
function unite(a,b){
  const first=root(a), second=root(b);
  if(first!==second) second.parent=first;
}

export function compileBanks({hexes,rivers=[],lakes=[],crossings=[]}) {
  const raw=[];
  const bridges=crossings.filter(c=>c.kind==='bridge');
  function add(points,closed,river=null,lake=null) {
    for(const [a,b] of pairs(points,closed)){
      if(Math.hypot(...sub(b,a))>EPS*4) raw.push({a,b,river,lake});
    }
  }
  for(const poly of Object.values(hexes)) add(poly,true);
  for(const [i,poly] of lakes.entries()) add(poly,true,null,i);
  for(const r of rivers) add(r.points,false,r.id);
  // A shear keeps all segments nonvertical, including rivers on hex boundaries.
  let k=0.317;
  while(raw.some(({a,b})=>Math.abs(a[0]-b[0]+k*(a[1]-b[1]))<EPS*2)) k+=0.127;
  const project=([x,y])=>[x+k*y,y], invert=(x,y)=>[x-k*y,y];
  const lines=raw.map(({a,b,river,lake})=>{
    const p=project(a), q=project(b), d=sub(q,p);
    return {p,q,d,river,lake,at:x=>p[1]+(x-p[0])*d[1]/d[0]};
  });
  const cuts=lines.flatMap(l=>[l.p[0],l.q[0]]);
  for(let i=0;i<lines.length;i++)for(const b of lines.slice(i+1)){
    const a=lines[i], diff=sub(b.p,a.p), det=cross(a.d,b.d);
    if(Math.abs(det)<EPS)continue;
    const t=cross(diff,b.d)/det,u=cross(diff,a.d)/det;
    if(between(t)&&between(u))cuts.push(a.p[0]+t*a.d[0]);
  }
  const xs=unique(cuts), cells=[], links=[];
  let previous=[];
  // Between neighbouring cut positions all boundary segments keep the same order.
  for(let i=1;i<xs.length;i++){
    const left=xs[i-1],right=xs[i],mid=(left+right)/2;
    const active=lines.filter(l=>mid>Math.min(l.p[0],l.q[0])&&mid<Math.max(l.p[0],l.q[0]))
      .sort((a,b)=>a.at(mid)-b.at(mid));
    const walls=[];
    for(const line of active) {
      const last=walls.at(-1);
      if(!last||Math.abs(last.at(mid)-line.at(mid))>EPS)walls.push(line);
      else if(line.river!=null||line.lake!=null)walls[walls.length-1]=line;
    }
    const current=[];
    let lower=null;
    for(let j=1;j<walls.length;j++){
      const lo=walls[j-1],hi=walls[j],sample=invert(mid,(lo.at(mid)+hi.at(mid))/2);
      const hex=Object.keys(hexes).find(id=>inside(sample,hexes[id]));
      if(hex===undefined||lakes.some(p=>inside(sample,p))){ lower=null;continue; }
      const cell={hex,left,right,lo,hi,sample,id:cells.length};
      current.push(cell);cells.push(cell);
      for(const prev of previous){
        // A shared vertex alone is never a passage, e.g. around a lake corner.
        const overlap=Math.min(hi.at(left),prev.hi.at(left))-Math.max(lo.at(left),prev.lo.at(left));
        if(prev.hex===hex&&overlap>EPS)unite(prev,cell);
      }
      if(lower){
        const p=invert(left,lo.at(left)),q=invert(right,lo.at(right));
        const bridge=lo.river!=null&&bridges.some(c=>c.river===lo.river&&onLine(c.point,p,q));
        links.push({a:lower,b:cell,river:lo.river,bridge});
      }
      lower=cell;
    }
    previous=current;
  }
  const graph=new Map();
  for(const cell of cells)graph.set(root(cell),[]);
  for(const {a,b,river,bridge} of links){
    const from=root(a),to=root(b);
    if(from===to)continue;
    const mode=river==null?'land':bridge?'bridge':'river';
    graph.get(from).push({to,mode,river});
    graph.get(to).push({to:from,mode,river});
  }
  function locate(hex,point){
    if(raw.some(l=>onLine(point,l.a,l.b)))throw Error('Выберите точку на суше внутри гекса');
    const [x,y]=project(point);
    const cell=cells.find(c=>c.hex===hex&&x>=c.left-EPS&&x<=c.right+EPS&&y>=c.lo.at(x)-EPS&&y<=c.hi.at(x)+EPS);
    if(!cell)throw Error('Точка за пределами суши');
    return root(cell);
  }
  // Follow the requested hex sequence. Minimize unbridged crossings first,
  // then changes of bank, so a nearby bridge never forces a detour.
  function plan(route,start,finish=null) {
    if(!route.length)throw Error('Нужен начальный гекс');
    const goal=finish?locate(route.at(-1),finish):null;
    let states=new Map([[locate(route[0],start),{events:[],riverActivities:0}]]);
    for(let i=0;i<route.length;i++){
      const next=new Map(), queue=[...states.keys()];
      while(queue.length){
        const here=queue.shift(), old=states.get(here);
        for(const link of graph.get(here)){
          const {to,mode,river}=link,local=to.hex===route[i];
          if(!local&&to.hex!==route[i+1])continue;
          const target=local?states:next, saved=target.get(to);
          const activities=Number(mode==='river');
          const riverActivities=old.riverActivities+activities;
          const n=old.events.length+Number(mode!=='land');
          if(saved&&(saved.riverActivities<riverActivities||
            saved.riverActivities===riverActivities&&saved.events.length<=n))continue;
          // On an edge, charge the destination. Within a hex, charge that visit.
          const events=mode==='land'?old.events:[...old.events,
            {mode,river,at:local?i:i+1,hex:to.hex,activities}];
          // Keep the actual exit bank of each visit. Replanning just a prefix
          // might prefer to stay on the near side and charge a crossing twice.
          const trace=local?old.trace:{point:here.sample,prev:old.trace};
          target.set(to,{events,riverActivities,trace});
          if(local)queue.push(to);
        }
      }
      if(i+1<route.length){
        if(!next.size)return {status:'no-land',at:i+1};
        states=next;
      }
    }
    const candidates=[...states.entries()].filter(([node])=>!goal||node===goal)
      .sort((a,b)=>a[1].riverActivities-b[1].riverActivities||a[1].events.length-b[1].events.length);
    if(!candidates.length)return {status:'no-land',at:route.length-1};
    const [node,{trace,events,riverActivities}]=candidates[0];
    const stops=[finish||node.sample];
    for(let n=trace;n;n=n.prev)stops.push(n.point);
    return {status:'ok',events,riverActivities,stops:stops.reverse(),stop:{hex:node.hex,point:finish||node.sample}};
  }
  // Only water touching this dry patch can affect the combined food/water check.
  // Use one modifier per water body, even if it has many shoreline segments.
  const water=new Map([...graph.keys()].map(n=>[n,new Set()]));
  for(const cell of cells)for(const edge of [cell.lo,cell.hi]){
    const sources=water.get(root(cell));
    if(edge.river!=null)sources.add('river:'+edge.river);
    if(edge.lake!=null)sources.add('lake:'+edge.lake);
  }
  function subsist(hex,point,baseDC,modifiers={}){
    const sources=[...water.get(locate(hex,point))];
    const values=sources.map(key=>modifiers[key]).filter(Number.isFinite);
    // If there are several usable sources, choose the most favourable one.
    const modifier=values.length?Math.min(...values):0;
    return {sources,modifier,dc:baseDC+modifier};
  }
  function dryPoint(hex,preferred){
    if(preferred){
      try {locate(hex,preferred);return preferred;} catch { /* boundary or water */ }
    }
    return cells.find(c=>c.hex===hex)?.sample;
  }
  return {plan,subsist,dryPoint};
}

