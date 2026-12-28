import {ID,calculate,cell,center,hours,pace,progressAt,routeOf,span} from "./core.js";
import {travelTime} from "./travel.js";
import {actualState,enabled,localData,lookup,notify,readMap,readTrip,uid,updatePosition,updateTrip,writeLocal,error} from "./store.js";
import {bind,button,dialog,esc,note,num} from "./forms.js";
import {summary} from "./editor.js";
import {marchStart,marchPlan,commitMarch} from "./march.js";
import {status} from "./journey.js";

const journeys=new WeakMap();
let queue=Promise.resolve();
function enqueue(doc,run){
  // The same mount can appear in more than one token's travel history.
  queue=queue.then(run).catch(error);
  return queue;
}
export const pathFor=(doc,grid,positions)=>routeOf(grid,positions.filter(Boolean).map(p=>doc.getCenterPoint(p)));
const gridFor=scene=>canvas.scene===scene?canvas.grid:scene.grid;
const position=({x,y})=>({x,y});
const current=(doc,id,r)=>doc&&readTrip(doc).last===id&&doc.x===r.end.x&&doc.y===r.end.y;
const details=t=>span(t)+" · в пути "+hours(t.walkingMinutes);
export function movement(doc,m,op,user,skip){
  if(!game.user.isGM||game.users.activeGM?.id!==game.user.id||!enabled(doc.parent)||op?.hexplorationSkip||
      !["dragging","keyboard"].includes(m.method)||!doc.actor)return;
  const passed=m.passed?.waypoints||[], pending=!!m.pending?.waypoints?.length;
  const end=position(pending&&passed.length?passed.at(-1):m.destination);
  const path=pathFor(doc,gridFor(doc.parent),[m.origin,...passed,end]);
  const tag=op?.hexplorationRoute;
  return enqueue(doc,async()=>{
    const prev=journeys.get(doc);
    if(prev?.stopped&&prev.user===user?.id&&readTrip(doc).last===prev.id&&
       (m.chain?.includes(prev.moveId)||(tag&&tag===prev.tag))){
      if(prev.user===game.user.id)doc.stopMovement?.();
      return updatePosition(doc,prev.end,readTrip(doc));
    }
    // Merge only linked operations from this user. Do not group unrelated
    // moves by timing or by combat movement history.
    const linked=prev&&prev.user===user?.id&&prev.path.at(-1)===path[0]&&
      (!prev.message||readTrip(doc).last===prev.id)&&(
        (prev.moveId&&(m.chain?.includes(prev.moveId)||prev.moveId===m.id))||
        (tag&&tag===prev.tag)||(prev.waiting&&m.subpathId&&m.subpathId===prev.subpath));
    if(prev?.waiting&&!linked)await record(doc,prev);
    if(skip||linked&&prev.skip){
      journeys.set(doc,{skip:true,user:user?.id,path,moveId:m.id,tag});
      return updateTrip(doc,{state:null,last:null});
    }
    if(path.length<2&&!linked&&!pending)return;
    const j=linked?prev:{id:uid(),user:user?.id,who:user?.name||doc.name,start:position(m.origin),
      trip:readTrip(doc),path:[path[0]]};
    j.path.push(...path.slice(1));
    Object.assign(j,{moveId:m.id,tag:tag||j.tag,subpath:m.subpathId,end,waiting:pending});
    journeys.set(doc,j);
    if(!pending)return record(doc,j);
    if(j.trip.profile?.forced){
      await record(doc,j,true);
      if(j.stopped)return;
    }
    // Interrupted moves finish without a final moveToken. Count only the
    // section that was actually traversed, never the remaining waypoints.
    const flush=()=>enqueue(doc,()=>{
      if(journeys.get(doc)===j&&j.waiting&&j.moveId===m.id)return record(doc,j);
    });
    if(m.finished?.then)m.finished.then(flush,flush);
    else setTimeout(flush,800);
  });
}

async function record(doc,j,checkOnly=false){
  if(!checkOnly)j.waiting=false;
  const {path,start,who,trip,id}=j;
  if(path.length<2||!enabled(doc.parent))return;
  const scene=doc.parent,grid=gridFor(scene);
  const move=pace(doc.actor,trip.profile,lookup),data=readMap(scene);
  const before=j.before??=actualState(doc,trip);
  const result=calculate(grid,data,path,move,before);
  if(result.status!=="ok"){
    if(checkOnly)return;
    await updateTrip(doc,{state:null,last:null});
    notify(doc.name+" · "+summary(result)+". Проверьте путь. Токен оставлен на месте назначения.","warn");return;
  }
  const estimate=calculate(grid,readMap(scene,false),path,move,trip.state||{});
  const initial=move.forced?(j.march??=marchStart(doc,trip.profile)):null;
  const plan=initial&&marchPlan(initial,result.activities,result.time.perDay);
  const halted=!!plan?.stops.length;
  if(checkOnly&&!halted)return;
  // Keep the detailed breakdown out of scene, token and chat data.
  const report={scene:scene.id,token:doc.id,who,name:doc.name,move,start,end:j.end,
    before,visibleBefore:trip.state||{},path:[...path],steps:result.steps,activities:result.activities,
    publicCosts:estimate.steps.map(s=>s.activities),
    expected:estimate.activities,miles:result.miles};
  let patch={state:result.stop,last:id,halt:null,progress:null};
  if(plan){
    report.march=initial;
    if(halted){
      if(j.user===game.user.id)doc.stopMovement?.();
      j.waiting=false;j.stopped=true;
      const {pos,state,visible,index}=atDistance(doc,report,plan.used);
      const summary=plan.stops.map(s=>s.name+" · дней сверх лимита "+s.over).join(", ");
      const text="Марш остановлен. Утомление — "+summary;
      const profile={...trip.profile,forced:false};
      patch={...patch,...await saveProgress(doc,state,visible),profile,halt:{id,text,user:j.user}};
      report.halt=text;
      report.activities=plan.used;
      report.miles=index*data.miles;
      report.expected=estimate.steps.slice(0,index+1).reduce((sum,s)=>sum+s.activities,0);
      if(visible.partial&&index)report.expected-=visible.partial.total-visible.partial.done;
      report.end=j.end=pos;
    }
    await commitMarch(doc,plan,id);
    patch.exertion=status(doc,trip.profile);
  }
  await writeLocal(db=>{
    const list=db.reports??={};
    list[id]=report;
    for(const k of Object.keys(list).slice(0,-60))delete list[k];
  });
  if(halted){
    await updatePosition(doc,j.end,{...readTrip(doc),...patch});
    notify(esc(report.halt),"warn");
  }else await updateTrip(doc,patch);
  const Message=globalThis.CONFIG?.ChatMessage?.documentClass??globalThis.ChatMessage;
  const shown={...estimate,miles:report.miles,activities:report.expected,time:travelTime(report.expected,move.speed,move.forced)};
  const content='<div class="hx-report-slot">Переход · '+esc(doc.name)+' · '+esc(summary(shown))+'</div>';
  if(j.message)return j.message.update({content});
  j.message=await Message.create({speaker:{alias:"PF2E Hexploration"},whisper:[game.user.id],
    flags:{[ID]:{report:id}},content});
}

function atDistance(doc,r,n){
  const {index,partial}=progressAt(r.steps,n,r.before);
  const grid=gridFor(doc.parent);
  let pos=r.start,state=r.before,visible=r.visibleBefore;
  if(n){
    state={hex:r.path[index],point:r.steps[index].bank};
    visible={...state};
    if(partial){
      if(index>0)partial.bank=r.steps[index-1].bank;
      state.partial=partial;
      const total=index?r.publicCosts[index]:r.visibleBefore.partial?.total;
      if(total>partial.done)visible.partial={...partial,total};
    }
    if(index){
      const c=center(grid,r.path[index]),now=doc.getCenterPoint();
      pos={x:Math.round(doc.x+c.x-now.x),y:Math.round(doc.y+c.y-now.y)};
      if(cell(grid,doc.getCenterPoint(pos))!==r.path[index])throw Error("Не удалось определить точку остановки");
    }
  }
  return {pos,state,visible,index};
}
async function saveProgress(doc,state,visible){
  const progress=JSON.stringify(visible)===JSON.stringify(state)?null:uid();
  if(progress)await writeLocal(db=>{
    (db.progress??={})[doc.parent.id+"."+doc.id]={id:progress,state};
  });
  return {state:visible,progress};
}
function adjust(id,r,doc,refresh){
  if(!current(doc,id,r))throw Error("Этот переход уже изменён или токен переместился");
  const select=n=>progressAt(r.steps,n,r.before);
  const describe=n=>{
    const {index,partial}=select(n);
    return "Гекс "+r.path[index]+(partial?" · "+partial.done+" из "+partial.total+" ◆":"")+
      " · "+details(travelTime(n,r.move.speed,r.move.forced));
  };
  const dlg=dialog("Остановить отряд · "+r.name,
    num("amount","Потрачено активностей",r.activities,0,r.activities)+
    '<p data-target></p>'+note("Ноль возвращает токен на исходное место. Неполный переход сохраняется до следующего движения. Календарь не меняется."),
    async fd=>{
      if(!current(doc,id,r)||!enabled(doc.parent))throw Error("Положение токена изменилось");
      const n=+fd.get("amount");
      if(n===r.activities)return;
      if(!Number.isInteger(n)||n<0||n>r.activities)throw Error("Проверьте число активностей");
      const {pos,state,visible}=atDistance(doc,r,n);
      const trip=readTrip(doc);
      if(r.march)await commitMarch(doc,marchPlan(r.march,n,travelTime(n,r.move.speed,true).perDay),id,true);
      const saved=await saveProgress(doc,state,visible);
      await updatePosition(doc,pos,{...trip,...saved,last:null,halt:null,
        exertion:r.march?status(doc,trip.profile):trip.exertion});
      const correction=describe(n);
      await writeLocal(db=>{if(db.reports?.[id])db.reports[id].correction=correction});
      refresh();notify("Переход исправлен · "+correction);
    },"Подтвердить остановку");
  const a=dlg.querySelector('[name="amount"]'),target=dlg.querySelector("[data-target]");
  a.oninput=()=>{target.textContent=a.validity.valid?describe(+a.value):""};a.oninput();
}
export function renderReport(message,html){
  if(!game.user.isGM)return;
  const id=message.getFlag(ID,"report");
  if(!id||typeof id!=="string")return;
  const root=html.querySelector(".hx-report-slot")||html.querySelector(".message-content");
  if(!root)return;
  const refresh=()=>{
    const r=localData().reports?.[id];
    if(!r?.steps)return;
    const doc=game.scenes.get(r.scene)?.tokens.get(r.token),time=n=>travelTime(n,r.move.speed,r.move.forced);
    let remaining=r.activities;
    const lines=r.steps.map(s=>{
      const activities=Math.min(remaining,s.activities);remaining-=activities;
      return {...s,activities};
    }).filter(s=>s.activities).map(s=>{
      const mods=[s.road?"дорога":"",s.river?"река +"+s.river:"",s.remaining?"остаток":"",s.returning?"возврат":"",...s.zones].filter(Boolean);
      return '<li>'+esc(s.name)+(mods.length?" · "+esc(mods.join(", ")):"")+" — "+s.activities+" ◆</li>";
    });
    root.innerHTML=`<div class="hx-report"><strong>${esc(r.name)} · ${esc(r.who)}</strong>
      <div>${r.move.speed} фут.${r.move.forced?" · марш":""} · ${r.miles} миль · ${r.activities} ◆</div>
      ${r.expected!==r.activities?"<div>Оценка игрока · "+span(time(r.expected))+"</div>":""}
      <b>${r.correction?"До правки":"Факт"} · ${details(time(r.activities))}</b>
      ${r.halt&&!r.correction?"<div>"+esc(r.halt)+"</div>":""}
      <details><summary>По гексам</summary><ol>${lines.join("")}</ol></details>
      ${r.correction?"<b>Остановка · "+esc(r.correction)+"</b>":current(doc,id,r)?button("correct","Исправить переход","route"):""}</div>`;
    bind(root,"correct",()=>adjust(id,r,doc,refresh));
  };
  refresh();
}

