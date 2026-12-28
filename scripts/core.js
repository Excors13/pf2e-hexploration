import {compileBanks} from "./banks.js";
import {planTravel,travelTime} from "./travel.js";

export const ID="pf2e-hexploration";
export const copy=x=>JSON.parse(JSON.stringify(x));
export const key=({i,j})=>i+","+j;
export const offset=id=>{const [i,j]=id.split(",").map(Number);return {i,j}};
export const edge=(a,b)=>[a,b].sort().join("|");
export const asPoint=([x,y])=>({x,y});
export const xy=({x,y})=>[x,y];
export const num=(x,min,max,fallback=min)=>Number.isFinite(+x)?Math.min(max,Math.max(min,+x)):fallback;
export const cell=(grid,p)=>key(grid.getOffset(p));
export const center=(grid,id)=>grid.getCenterPoint(offset(id));
export const hexagonal=s=>[2,3,4,5].includes(s?.grid?.type);
export const modes={land:"Пешком",mount:"Верхом",wagon:"Повозка",boat:"По воде",fly:"Полёт",custom:"Своя скорость"};
export const landModes=new Set(["land","mount","wagon","custom"]);
export const checks=[
 ["food","Добыча пропитания","survival"],["find","Скрытые объекты","perception"],
 ["map","Картографирование","survival"],["camp","Обустройство лагеря","survival"],
 ["fortify","Укрепление лагеря","crafting"]
].map(([id,name,skill])=>({id,name,skill,secret:id==="find",mod:0}));
export function defaults(){
  const kinds=[
    ["plain","Равнина",1,15,"#daca7d"],["hill","Холмы",2,15,"#bd9451"],
    ["forest","Лес",2,15,"#548653"],["thicket","Чаща",3,20,"#1d5e43"],
    ["mountain","Горы",3,20,"#8d8184"],["swamp","Болото",3,20,"#78916c"],
    ["desert","Пустыня",2,20,"#cf8652"],["arctic","Снега",2,20,"#bed5e1"],
    ["water","Водоём",1,15,"#427ea1"],["blocked","Непроходимо",3,30,"#573f41"]
  ].map(([id,name,cost,dc,color])=>({id,name,cost,dc,color,recon:cost,dcs:{}}));
  return {version:1,enabled:false,miles:12,base:"plain",kinds,tiles:{},roads:[],rivers:[],lakes:[],bridges:[],zones:[],checks:copy(checks),overrides:{}};
}
export function splitMap(data){
  const hidden=data.zones.filter(z=>z.hidden);
  const shared={...data,zones:data.zones.filter(z=>!z.hidden)};
  return {hidden,shared};
}
export function validate(data){
  const fail=()=>{throw Error("Некорректная или несовместимая разметка")};
  const cellId=id=>typeof id==="string"&&/^-?\d{1,7},-?\d{1,7}$/.test(id);
  const valid=id=>typeof id==="string"&&/^[a-zA-Z0-9_-]{1,60}$/.test(id)&&!Object.hasOwn(Object.prototype,id);
  const pos=p=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&Math.abs(n)<1e8);
  const obj=o=>o&&typeof o==="object"&&!Array.isArray(o);
  if(!obj(data)||data.version!==1||!Number.isFinite(data.miles)||data.miles<=0||data.miles>1000||
    typeof data.enabled!=="boolean"||!obj(data.tiles)||!obj(data.overrides))fail();
  for(const name of ["kinds","checks","rivers","lakes","zones","roads","bridges"])if(!Array.isArray(data[name]))fail();
  const ids=new Set();
  for(const item of [...data.kinds,...data.checks,...data.zones,...data.rivers,...data.lakes]){
    if(!valid(item?.id)||ids.has(item.id)||typeof item.name!=="string"||item.name.length>100)fail();
    ids.add(item.id);
  }
  const terrain=id=>data.kinds.some(k=>k.id===id);
  if(!terrain(data.base)||Object.entries(data.tiles).some(([id,t])=>!cellId(id)||!terrain(t)))fail();
  for(const road of data.roads)if(typeof road!=="string"||road.split("|").length!==2||!road.split("|").every(cellId))fail();
  const nums=o=>obj(o)&&Object.entries(o).every(([k,n])=>valid(k)&&Number.isFinite(n)&&Math.abs(n)<=100);
  for(const k of data.kinds)if(![k.cost,k.dc,k.recon].every(n=>Number.isInteger(n)&&n>=1&&n<=100)||
    !/^#[a-f0-9]{6}$/i.test(k.color)||!nums(k.dcs))fail();
  for(const c of data.checks)if(!valid(c.skill)||!Number.isFinite(c.mod))fail();
  for(const [id,dcs] of Object.entries(data.overrides))if(!cellId(id)||!nums(dcs))fail();
  for(const z of data.zones)if(!Array.isArray(z.cells)||!z.cells.every(cellId)||!nums(z.mods)||!nums(z.fixed)||
    ![z.travel,z.recon].every(n=>Number.isInteger(n)&&Math.abs(n)<=20))fail();
  for(const w of [...data.rivers,...data.lakes])if(!Array.isArray(w.points)||!w.points.every(pos)||w.points.length<(data.lakes.includes(w)?3:2)||!Number.isFinite(w.food))fail();
  for(const b of data.bridges)if(!pos(b.point)||!data.rivers.some(r=>r.id===b.river))fail();
  return data;
}

export function line(grid,a,b){
  if(a===b)return [a];
  const path=grid.getDirectPath([offset(a),offset(b)]).map(key);
  return [a,...path,b].filter((x,i,arr)=>!i||x!==arr[i-1]);
}
export function routeOf(grid,points){
  const result=[];
  for(const point of points){
    const id=cell(grid,point);
    if(!result.length)result.push(id);
    else if(result.at(-1)!==id)result.push(...line(grid,result.at(-1),id).slice(1));
  }
  return result;
}

export function speedOf(actor,type="land"){
  if(actor?.type==="vehicle"&&type==="land"){
    const drive=actor.movement?.speeds?.drive??actor.system?.movement?.speeds?.drive;
    return Number(drive?.value)||parseInt(actor.system?.details?.speed,10)||0;
  }
  const old=actor?.system?.attributes?.speed;
  const legacy=type==="land"?old:old?.otherSpeeds?.find(s=>s.type===type);
  return Number(actor?.movement?.speeds?.[type]?.value??actor?.system?.movement?.speeds?.[type]?.value??
    legacy?.total??legacy?.value??0);
}
export function roster(actor,profile={},lookup=()=>null){
  if(!actor)return [];
  const group=actor.type==="party"?Array.from(actor.members??[]):[actor];
  const extras=(profile.extra??[]).map(lookup).filter(Boolean);
  return [...new Map([...group,...extras].filter(a=>a&&!(profile.exclude??[]).includes(a.id)).map(a=>[a.id,a])).values()];
}
export function travelers(actor,p={},lookup=()=>null){
  const members=roster(actor,p,lookup);
  const seats=members.map(member=>{
    const ride=p.rides?.[member.id];
    const id=ride?.id??(p.mode==="mount"?p.mount:null);
    const carrier=id&&lookup(id);
    const mode=ride?.mode||p.mode||"land";
    const passenger=mode==="wagon"||mode==="boat";
    const speed=id?speedOf(carrier)||Number(ride?.speed):speedOf(member,mode==="fly"?"fly":"land");
    const walker=passenger?null:mode==="mount"&&id?carrier:member;
    return {member,mode,carrier,speed,walker};
  });
  const carriers=new Set(seats.flatMap(s=>s.carrier?[s.carrier.id]:[]));
  return seats.filter(s=>!carriers.has(s.member.id));
}
export function pace(actor,p={},lookup){
  const seats=travelers(actor,p,lookup);
  const mode=seats.length&&seats.every(s=>s.mode===seats[0].mode)?seats[0].mode:"land";
  let speed=p.speed>0?Number(p.speed):Math.min(...seats.map(s=>s.speed));
  if(mode==="mount"&&p.mount&&!p.speed)speed=speedOf(lookup?.(p.mount));
  if(!Number.isFinite(speed)||speed<=0)speed=Number(p.fallback)||0;
  if(!speed)throw Error("Задайте скорость в настройках отряда");
  return {speed,mode,forced:Boolean(p.forced),upstream:p.upstream||1};
}
export const tired=a=>Boolean(a.hasCondition?.("fatigued"));
export const limit=a=>Math.max(1,Number(a.abilities?.con?.mod??a.system?.abilities?.con?.mod)||0);
export const hours=n=>Math.floor(n/60)+" ч"+(n%60?" "+n%60+" мин":"");
export const span=t=>[t.fullDays?t.fullDays+" д.":"",t.remainderMinutes||!t.fullDays?hours(t.remainderMinutes):""].filter(Boolean).join(" ");
export function field(data,id){
  const kind=data.kinds.find(k=>k.id===(data.tiles[id]||data.base));
  const zones=data.zones.filter(z=>z.cells.includes(id));
  const dcs=data.checks.map(check=>{
    const fixed=zones.map(z=>z.fixed[check.id]).filter(Number.isFinite);
    const base=fixed.length?Math.max(...fixed):(kind.dcs[check.id]??kind.dc)+check.mod;
    const value=base+zones.reduce((s,z)=>s+(z.mods[check.id]||0),0);
    return {...check,dc:data.overrides[id]?.[check.id]??value};
  });
  return {kind,zones,dcs,recon:Math.max(1,kind.recon+zones.reduce((s,z)=>s+z.recon,0)),
    extra:zones.reduce((s,z)=>s+z.travel,0),noRoad:zones.some(z=>z.noRoad)};
}
const dry={plan:(route,start,finish)=>({status:"ok",events:[],riverActivities:0,stop:{hex:route.at(-1),point:finish}})};
export function banks(grid,data,ids){
  if(!data.rivers.length&&!data.lakes.length)return null;
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
  const hexes={};
  for(const id of new Set(ids)){
    hexes[id]=grid.getVertices(offset(id)).map(({x,y})=>{
      x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
      return [Math.round(x*1e5)/1e5,Math.round(y*1e5)/1e5];
    });
  }
  const touches=([x,y],[a,b])=>Math.max(x,a)>=x0&&Math.min(x,a)<=x1&&Math.max(y,b)>=y0&&Math.min(y,b)<=y1;
  const rivers=[];
  for(const {id,points} of data.rivers)for(let i=1;i<points.length;i++){
    if(touches(points[i-1],points[i]))rivers.push({id,points:[points[i-1],points[i]]});
  }
  const lakes=data.lakes.map(l=>l.points).filter(p=>p.some(([x])=>x>=x0)&&p.some(([x])=>x<=x1)&&p.some(([,y])=>y>=y0)&&p.some(([,y])=>y<=y1));
  if(!rivers.length&&!lakes.length)return null;
  const map=compileBanks({hexes,rivers,lakes,crossings:data.bridges.map(b=>({...b,kind:"bridge"}))});
  const modifiers=Object.fromEntries(data.rivers.map(r=>["river:"+r.id,r.food]));
  lakes.forEach((p,i)=>modifiers["lake:"+i]=data.lakes.find(l=>l.points===p).food);
  return {...map,modifiers};
}
export function calculate(grid,data,ids,move,state={},finish=null,prepared){
  const {speed,forced,mode}=move, walking=landModes.has(mode);
  const route=ids.filter((id,i)=>!i||ids[i-1]!==id);
  if(!route.length)throw Error("Выберите начальный гекс");
  const roads=new Set(data.roads);
  const visits=route.map((id,i)=>{
    const f=field(data,id),road=!!i&&walking&&!f.noRoad&&roads.has(edge(route[i-1],id));
    const terrain=walking?f.kind.cost:mode==="boat"?Number(move.upstream)||1:1;
    return {hex:id,terrain,road,extra:f.extra,name:f.kind.name,kind:f.kind.id,zones:f.zones.map(z=>z.name)};
  });
  const blocked=visits.findIndex((v,i)=>i>0&&walking&&["water","blocked"].includes(v.kind));
  if(blocked>0)return {status:"no-land",at:blocked};
  const water=walking?(prepared===undefined?banks(grid,data,route):prepared):null;
  const origin=route[0];
  const previous=state?.hex===origin?state:{};
  const startPos=previous.point||xy(center(grid,origin));
  const start=water?water.dryPoint(origin,startPos):startPos;
  if(!start)return {status:"no-land",at:0};
  const trip=planTravel(water||dry,visits,{start,finish,speed,forced});
  if(trip.status!=="ok")return trip;
  const steps=trip.steps.map((s,i)=>({...visits[i],...s,bank:trip.stops?.[i]??null}));
  const partial=previous.partial;
  if(partial&&steps.length>1){
    if(steps[1].hex===partial.from){
      Object.assign(steps[1],{activities:partial.done,returning:true,river:0});
      if(partial.bank){
        steps[1].bank=partial.bank;
        if(steps.length===2)trip.stop.point=partial.bank;
      }
    }else{
      steps[0].activities+=partial.total-partial.done;
      steps[0].remaining=true;
    }
  }
  const activities=steps.reduce((n,s)=>n+s.activities,0);
  return {...trip,steps,activities,time:travelTime(activities,speed,forced),miles:(route.length-1)*data.miles};
}
export function progressAt(steps,amount,previous={}){
  let spent=0;
  for(let i=0;i<steps.length;i++){
    const step=steps[i];
    if(spent+step.activities>amount){
      const done=amount-spent;
      if(step.remaining&&previous.partial&&previous.partial.done+done<previous.partial.total)
        return {index:0,partial:{...previous.partial,done:previous.partial.done+done}};
      if(i===0)return {index:0};
      if(step.returning&&previous.partial)return {index:0,partial:{...previous.partial,done:previous.partial.done-done}};
      if(done<=0)return {index:Math.max(0,i-1)};
      return {index:i,partial:{from:steps[i-1].hex,done,total:step.activities}};
    }
    spent+=step.activities;
  }
  return {index:steps.length-1};
}
