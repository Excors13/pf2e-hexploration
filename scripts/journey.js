import {ID,hours,limit,pace,roster,speedOf,travelers} from "./core.js";
import {enabled,lookup,readTrip,updateTrip,uid,notify,safely,localData} from "./store.js";
import {bind,button,check,dialog,esc,note,opt} from "./forms.js";
import {rest,walkers} from "./march.js";
import {travelTime} from "./travel.js";

const owner=(a,u)=>!!a&&(u.isGM||a.testUserPermission?.(u,"OWNER")===true);
const activeGM=()=>game.user.isGM&&game.user.id===game.users.activeGM?.id;
const eligible=(a,u)=>["npc","vehicle"].includes(a?.type)&&owner(a,u)&&speedOf(a)>0;
const members=(doc,p)=>roster(doc.actor,p,lookup);
const myMembers=(doc,p,user)=>members(doc,p).filter(a=>owner(a,user));
const types={land:"Пешком",mount:"Верхом",wagon:"Транспорт",boat:"По воде"};
const choices=kind=>kind==="mount"?"npc":"vehicle";

export function changeProfile(doc,user,request){
  if(!enabled(doc.parent))throw Error("Гекследование выключено");
  const old=readTrip(doc).profile||{},profile={...old,rides:{...old.rides}};
  const permitted=myMembers(doc,old,user);
  if(!permitted.length)throw Error("У вас нет управляемого персонажа в отряде");
  if(typeof request.forced==="boolean")profile.forced=request.forced;
  for(const entry of request.changes){
    const who=permitted.find(a=>a.id===entry.member);
    if(!who||!Object.hasOwn(types,entry.mode))throw Error("Проверьте права на персонажа");
    if(entry.mode==="land"){
      profile.rides[who.id]={mode:"land"};continue;
    }
    const a=lookup(entry.id);
    if(!eligible(a,user)||a.id===who.id||a.type!==choices(entry.mode))throw Error("Нет управления или скорости у выбранного транспорта");
    profile.rides[who.id]={mode:entry.mode,id:a.id,speed:speedOf(a)};
  }
  const used=new Set();
  for(const member of members(doc,profile)){
    const ride=profile.rides[member.id];
    if(ride?.mode!=="mount")continue;
    if(used.has(ride.id))throw Error("Это животное уже занято другим всадником");
    used.add(ride.id);
  }
  if(request.changes.length){
    profile.speed=0;profile.mode="land";profile.mount="";
    if(profile.upstream==null)profile.upstream=1;
  }
  const list=travelers(doc.actor,profile,lookup);
  if(!list.length)throw Error("Проверьте состав отряда и выбранных животных");
  profile.fallback=pace(doc.actor,{...profile,fallback:0},lookup).speed;
  return profile;
}

export function status(doc,p){
  const db=localData();
  const stats=a=>({days:db.march?.[a.id]||0,limit:limit(a),fraction:db.fractions?.[a.id]||0});
  return Object.fromEntries(travelers(doc.actor,p,lookup).map(s=>[s.member.id,s.walker?stats(s.walker):null]));
}
async function accept(doc,user,request){
  const profile=changeProfile(doc,user,request);
  await updateTrip(doc,{profile,exertion:status(doc,profile),receipt:request.nonce,halt:null});
}
let pending=Promise.resolve();
function queue(fn){
  const task=pending.then(fn);pending=task.catch(()=>{});return task;
}
// The server supplies the writer's id on updateUser. Never accept an alleged
// owner id in the payload. Only the active GM writes shared token settings.
export function registerTravel(){
  Hooks.on("updateUser",safely((user,delta,op,writer)=>{
    if(!activeGM()||user.id!==(writer?.id??writer))return;
    const raw=delta.flags?.[ID]?.request??delta["flags."+ID+".request"];
    if(!raw||typeof raw!=="string"||raw.length>12000)return;
    const r=JSON.parse(raw);
    const doc=game.scenes.get(r.scene)?.tokens.get(r.token);
    if(!doc||!Array.isArray(r.changes)||typeof r.nonce!=="string")return;
    return queue(()=>accept(doc,user,r));
  }));
  Hooks.on("updateToken",(doc,delta)=>{
    if(!enabled(doc.parent))return;
    const raw=delta.flags?.[ID]?.trip??delta["flags."+ID+".trip"];
    if(typeof raw!=="string")return;
    const trip=JSON.parse(raw);
    if(trip.halt&&trip.halt.id===trip.last&&trip.halt.id!==seen.get(doc)){
      seen.set(doc,trip.halt.id);
      if(!game.user.isGM&&(doc.isOwner||myMembers(doc,trip.profile,game.user).length)){
        if(trip.halt.user===game.user.id)doc.stopMovement?.();
        notify(esc(trip.halt.text),"warn");
      }
    }
  });
}
const seen=new WeakMap();

function pickToken(){
  const selected=canvas.tokens.controlled[0]?.document;
  if(selected?.actor)return selected;
  const tokens=(canvas.tokens.placeables||[]).filter(t=>t.visible!==false).map(t=>t.document);
  const parties=tokens.filter(d=>d.actor?.type==="party"&&myMembers(d,readTrip(d).profile,game.user).length);
  return parties.length===1?parties[0]:tokens.find(d=>game.user.character&&d.actor?.id===game.user.character.id);
}
export function travelMenu(doc=pickToken()){
  if(!canvas.ready||!enabled(canvas.scene))return;
  if(!doc?.actor)throw Error("Выберите токен группы или героя");
  const trip=readTrip(doc),p=trip.profile||{},user=game.user;
  const people=myMembers(doc,p,user);
  if(!people.length)throw Error("Выберите свой токен или группу со своим персонажем");
  const available=game.actors.filter(a=>eligible(a,user));
  const stats=user.isGM?status(doc,p):trip.exertion||{};
  const group=doc.actor.type==="party";
  const rows=people.map((a,i)=>{
    const ride=p.rides?.[a.id];
    const value=ride?.mode||(Object.hasOwn(types,p.mode)?p.mode:"land");
    const traveler=value==="mount"?lookup(ride?.id||p.mount):a;
    const s=Object.hasOwn(stats,a.id)?stats[a.id]:
      (value==="wagon"||value==="boat"||!traveler?null:{days:0,limit:limit(traveler)});
    const horse=available.some(b=>b.type==="npc"&&b.id!==a.id);
    const vehicle=available.some(b=>b.type==="vehicle");
    const options=Object.entries(types).filter(([k])=>k==="land"||k===value||(k==="mount"?horse:vehicle));
    return `<div class="hx-rider" data-index="${i}"><strong>${esc(a.name)}</strong>
      <select aria-label="Способ передвижения" name="mode${i}">${opt(options,value)}</select>
      <select aria-label="Животное или транспорт" name="carrier${i}"></select>
      <p class="hx-note" data-limits>${s?esc("Дней марша · "+s.days+" / "+s.limit+(s.days>s.limit?" · сверх лимита "+(s.days-s.limit):"")):"Пассажир · без утомления"}</p></div>`;
  }).join("");
  const dlg=dialog("Путешествие · "+doc.name,
    check("forced","Форсированный марш"+(group?" всего отряда":""),p.forced)+
    '<div data-pace></div>'+rows+
    note("В седле устаёт животное. Пассажиры транспорта не устают. После превышения лимита марш остановится.")+
    (available.length?"":note("Для езды нужны права владельца на НПС или транспорт с указанной скоростью."))+
    (user.isGM?button("rest","День отдыха","campground"):""),
    async()=>{
      const r=build();
      changeProfile(doc,user,r);
      if(activeGM())await queue(()=>accept(doc,user,r));
      else{
        if(!game.users.activeGM)throw Error("Для смены режима нужен ведущий в игре");
        await user.setFlag(ID,"request",JSON.stringify(r));
      }
      notify(activeGM()?"Режим путешествия сохранён":"Выбор отправлен ведущему");
    },"Применить");
  const form=dlg.querySelector("form"),edited=new Set();
  const build=()=>({scene:doc.parent.id,token:doc.id,nonce:uid(),
    forced:form.elements.forced.checked!==Boolean(p.forced)?form.elements.forced.checked:undefined,
    changes:[...edited].map(i=>({member:people[i].id,mode:form.elements["mode"+i].value,id:form.elements["carrier"+i].value}))});
  function refresh(){
    const out=dlg.querySelector("[data-pace]");
    try{
      const profile=changeProfile(doc,user,build());
      const move=pace(doc.actor,profile,lookup);
      const time=travelTime(1,move.speed,move.forced);
      out.textContent=move.speed+" фут. · "+time.perDay+" ◆ за день · "+hours(time.perDay*time.minutesPerActivity);
      const seats=travelers(doc.actor,profile,lookup);
      if(seats.some(s=>s.mode==="boat")&&move.mode!=="boat")out.textContent+=" · Чтобы плыть, посадите на судно весь отряд.";
      for(const i of edited){
        const seat=seats.find(s=>s.member.id===people[i].id);
        const line=form.querySelector('[data-index="'+i+'"] [data-limits]');
        line.textContent=seat?.walker?"Безопасных дней · "+limit(seat.walker):"Пассажир · без утомления";
      }
    }catch(e){out.textContent=e.message}
  }
  people.forEach((a,i)=>{
    const mode=form.elements["mode"+i],carrier=form.elements["carrier"+i];
    function options(){
      carrier.hidden=mode.value==="land";
      const items=available.filter(b=>b.type===choices(mode.value)&&b.id!==a.id)
        .map(b=>[b.id,b.name+" · "+speedOf(b)+" фут."]);
      const current=p.rides?.[a.id]?.id??(mode.value==="mount"?p.mount:null);
      if(!edited.has(i)&&!carrier.hidden&&!items.some(([id])=>id===current))
        items.unshift(["","Выбор ведущего"]);
      carrier.innerHTML=opt(items,current);
    }
    options();
    mode.onchange=()=>{edited.add(i);options();refresh()};
    carrier.onchange=()=>{edited.add(i);refresh()};
  });
  form.elements.forced.onchange=refresh;
  refresh();
  bind(dlg,"rest",async()=>{
    if(!user.isGM)return;
    const targets=[...new Map([...members(doc,p),...walkers(doc,p)].map(a=>[a.id,a])).values()];
    if(!confirm("Подтвердить полный день отдыха для отряда и его текущих животных?"))return;
    await rest(doc,targets);
    const profile={...p,forced:false};
    await updateTrip(doc,{profile,exertion:status(doc,profile),halt:null});
    dlg.close();notify("День отдыха учтён");
  });
}

