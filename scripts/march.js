import {limit,tired,travelers} from "./core.js";
import {localData,lookup,writeLocal} from "./store.js";

// All forced travel rates divide 60. Keep fractional days across movements,
// transport changes and changes to the speed of the slowest traveller.
export const DAY=60;
export function walkers(doc,p){
  const people=travelers(doc.actor,p,lookup).map(s=>s.walker).filter(Boolean);
  return [...new Map(people.map(a=>[a.id,a])).values()];
}
export function marchStart(doc,profile){
  const db=localData();
  return walkers(doc,profile).map(a=>({
    id:a.id,name:a.name,limit:limit(a),days:db.march?.[a.id]||0,
    fraction:db.fractions?.[a.id]||0,condition:db.fatigue?.[a.id]||null
  }));
}
export function marchPlan(start,activities,perDay){
  const step=DAY/perDay;
  let used=activities;
  for(const s of start){
    const until=Math.max(1,s.limit+1-s.days)*DAY-s.fraction;
    used=Math.min(used,Math.ceil(until/step));
  }
  const people=start.map(s=>{
    const total=s.fraction+used*step;
    const days=s.days+Math.floor(total/DAY);
    return {...s,days,fraction:total%DAY,over:Math.max(0,days-s.limit),stop:days>s.days&&days>s.limit};
  });
  const stops=people.filter(p=>p.stop);
  return {used,people,stops};
}
function person(doc,id){return doc.actor?.id===id?doc.actor:lookup(id)??doc.actor?.members?.find(a=>a.id===id)}
async function removeOwn(a,id){
  if(!id)return;
  const item=a.items?.get(id);
  if(item?.type==="condition"&&item.slug==="fatigued"&&!item.isLocked)await item.delete();
}
export async function commitMarch(doc,plan,stamp,undo=false){
  const db=localData();
  if(undo&&plan.people.some(p=>db.marchStamp?.[p.id]!==stamp))
    throw Error("После этого перехода участники уже отдыхали или шли маршем.");
  const changes=[];
  for(const p of plan.people){
    const a=person(doc,p.id);
    if(!a)throw Error("Участник больше недоступен. Проверьте состав отряда.");
    let condition=db.fatigue?.[p.id]??null;
    if(undo&&!p.over&&!p.condition&&condition){
      await removeOwn(a,condition);condition=null;
    }
    if(p.stop&&!tired(a)){
      const item=await a.increaseCondition("fatigued");
      condition=item?.id||a.getCondition?.("fatigued")?.id||null;
      if(!tired(a)&&!item)throw Error("Не удалось наложить утомление на "+a.name);
    }
    changes.push({...p,condition});
  }
  if(changes.length)await writeLocal(data=>{
    for(const p of changes){
      (data.march??={})[p.id]=p.days;
      (data.fractions??={})[p.id]=p.fraction;
      (data.fatigue??={})[p.id]=p.condition;
      (data.marchStamp??={})[p.id]=stamp;
    }
  });
}
export async function rest(doc,people){
  const db=localData();
  for(const a of people)await removeOwn(a,db.fatigue?.[a.id]);
  await writeLocal(data=>{
    for(const a of people){
      (data.march??={})[a.id]=0;
      for(const k of ["fractions","fatigue","marchStamp"])if(data[k])delete data[k][a.id];
    }
  });
}

