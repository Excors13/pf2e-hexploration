import {ID,calculate,cell,center,hours,pace,progressAt,routeOf,span} from "./core.js";
import {travelTime} from "./travel.js";
import {actualState,enabled,localData,lookup,notify,readMap,readTrip,uid,updatePosition,updateTrip,writeLocal,error} from "./store.js";
import {bind,button,dialog,esc,note,num} from "./forms.js";
import {summary} from "./editor.js";

const queues=new WeakMap();
export const pathFor=(doc,grid,positions)=>routeOf(grid,positions.filter(Boolean).map(p=>doc.getCenterPoint(p)));
const gridFor=scene=>canvas.scene===scene?canvas.grid:scene.grid;
const position=({x,y})=>({x,y});
const current=(doc,id,r)=>doc&&readTrip(doc).last===id&&doc.x===r.end.x&&doc.y===r.end.y;
const details=t=>span(t)+" · в пути "+hours(t.walkingMinutes);
export function movement(doc,m,op,user,skip){
  if(!game.user.isGM||game.users.activeGM?.id!==game.user.id||!enabled(doc.parent)||op?.hexplorationSkip||
      !["dragging","keyboard"].includes(m.method)||!doc.actor)return;
  const path=pathFor(doc,gridFor(doc.parent),[m.origin,...(m.passed?.waypoints||[]),m.destination]);
  if(path.length<2)return;
  const run=async()=>{
    if(skip)return updateTrip(doc,{state:null,last:null});
    await record(doc,path,position(m.origin),position(m.destination),user?.name||doc.name);
  };
  queues.set(doc,(queues.get(doc)||Promise.resolve()).then(run).catch(error));
  return queues.get(doc);
}

async function record(doc,path,start,end,who){
  const scene=doc.parent,grid=gridFor(scene),trip=readTrip(doc);
  const move=pace(doc.actor,trip.profile,lookup),data=readMap(scene);
  const before=actualState(doc,trip);
  const result=calculate(grid,data,path,move,before);
  if(result.status!=="ok"){
    await updateTrip(doc,{state:null,last:null});
    notify(doc.name+" · "+summary(result)+". Проверьте путь. Токен оставлен на месте назначения.","warn");return;
  }
  const estimate=calculate(grid,readMap(scene,false),path,move,trip.state||{});
  const id=uid();
  // Keep the detailed breakdown out of scene, token and chat data.
  const report={scene:scene.id,token:doc.id,who,name:doc.name,move,start,end,
    before,visibleBefore:trip.state||{},path,steps:result.steps,activities:result.activities,
    publicCosts:estimate.steps.map(s=>s.activities),
    expected:estimate.activities,miles:result.miles};
  await writeLocal(db=>{
    const list=db.reports??={};
    list[id]=report;
    for(const k of Object.keys(list).slice(0,-60))delete list[k];
  });
  await updateTrip(doc,{state:result.stop,last:id});
  const Message=globalThis.CONFIG?.ChatMessage?.documentClass??globalThis.ChatMessage;
  await Message.create({speaker:{alias:"PF2E Hexploration"},whisper:[game.user.id],
    flags:{[ID]:{report:id}},content:'<div class="hx-report-slot">Переход · '+esc(doc.name)+' · '+esc(summary(estimate))+'</div>'});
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
      let pos=r.start,state=r.before,visible=r.visibleBefore;
      if(n){
        const {index,partial}=select(n),grid=gridFor(doc.parent);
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
      const progress=JSON.stringify(visible)===JSON.stringify(state)?null:uid();
      if(progress)await writeLocal(db=>{
        (db.progress??={})[doc.parent.id+"."+doc.id]={id:progress,state};
      });
      await updatePosition(doc,pos,{...readTrip(doc),state:visible,progress,last:null});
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
    const lines=r.steps.filter(s=>s.activities).map(s=>{
      const mods=[s.road?"дорога":"",s.river?"река +"+s.river:"",s.remaining?"остаток":"",s.returning?"возврат":"",...s.zones].filter(Boolean);
      return '<li>'+esc(s.name)+(mods.length?" · "+esc(mods.join(", ")):"")+" — "+s.activities+" ◆</li>";
    });
    root.innerHTML=`<div class="hx-report"><strong>${esc(r.name)} · ${esc(r.who)}</strong>
      <div>${r.move.speed} фут.${r.move.forced?" · марш":""} · ${r.miles} миль · ${r.activities} ◆</div>
      ${r.expected!==r.activities?"<div>Оценка игрока · "+span(time(r.expected))+"</div>":""}
      <b>${r.correction?"До правки":"Факт"} · ${details(time(r.activities))}</b>
      <details><summary>По гексам</summary><ol>${lines.join("")}</ol></details>
      ${r.correction?"<b>Остановка · "+esc(r.correction)+"</b>":current(doc,id,r)?button("correct","Исправить переход","route"):""}</div>`;
    bind(root,"correct",()=>adjust(id,r,doc,refresh));
  };
  refresh();
}

