import {ID,defaults,splitMap,validate,copy,hexagonal} from "./core.js";

export const notify=(s,type="info")=>ui.notifications[type](s);
export function error(e){console.error(ID,e);notify(e.message||String(e),"error")}
export const safely=fn=>(...args)=>{try{return Promise.resolve(fn(...args)).catch(error)}catch(e){error(e)}};
export const uid=()=>foundry.utils.randomID();
export const lookup=id=>game.actors.get(id);
export const enabled=scene=>hexagonal(scene)&&scene.getFlag(ID,"enabled")===true;
export const readTrip=doc=>JSON.parse(doc.getFlag(ID,"trip")||"{}");
export function actualState(doc,trip){
  if(trip.progress&&game.user.isGM){
    const privateState=localData().progress?.[doc.parent.id+"."+doc.id];
    if(privateState?.id===trip.progress)return privateState.state;
  }
  return trip.state||{};
}
export const updateTrip=(doc,patch)=>doc.setFlag(ID,"trip",JSON.stringify({...readTrip(doc),...("state" in patch?{progress:null}:{}),...patch}));
export const updatePosition=(doc,pos,trip)=>doc.update({...pos,["flags."+ID+".trip"]:JSON.stringify(trip)},{animate:false,hexplorationSkip:true});
let queue=Promise.resolve();
export function registerSettings(){
  game.settings.register(ID,"private",{scope:"user",config:false,type:String,default:"{}"});
}
export function localData(){
  return game.user.isGM?JSON.parse(game.settings.get(ID,"private")||"{}"):{};
}
export function writeLocal(fn){
  if(!game.user.isGM)throw Error("Только для ведущего");
  const task=queue.then(async()=>{
    const db=localData();
    fn(db);
    await game.settings.set(ID,"private",JSON.stringify(db));
  });
  queue=task.catch(()=>{});
  return task;
}
const cache=new WeakMap();
export function readMap(scene,gm=game.user.isGM){
  const raw=scene.getFlag(ID,"map");
  const secret=gm&&game.user.isGM?game.settings.get(ID,"private"):"";
  let entry=cache.get(scene);
  if(!entry||entry.raw!==raw||entry.enabled!==enabled(scene)){
    const shared=raw?JSON.parse(raw):defaults();
    shared.enabled=enabled(scene);
    entry={raw,enabled:shared.enabled,shared};
    cache.set(scene,entry);
  }
  if(!secret)return entry.shared;
  if(entry.secret!==secret){
    const hidden=JSON.parse(secret).maps?.[scene.id]??[];
    entry.full={...entry.shared,zones:[...entry.shared.zones,...hidden]};
    entry.secret=secret;
  }
  return entry.full;
}
export async function saveMap(scene,draft,before){
  if(!game.user.isGM||!hexagonal(scene))throw Error("Выберите сцену с гексами");
  if(before&&JSON.stringify(readMap(scene))!==before)throw Error("Разметка уже изменена. Экспортируйте черновик и откройте редактор заново.");
  const {hidden,shared}=splitMap(validate(draft));
  const old=localData().maps?.[scene.id]??[];
  const changed=JSON.stringify(hidden)!==JSON.stringify(old);
  const write=zones=>writeLocal(db=>{(db.maps??={})[scene.id]=zones});
  if(changed)await write(hidden);
  const flags={enabled:shared.enabled,map:JSON.stringify(shared)};
  try{await scene.update({["flags."+ID]:flags})}
  catch(e){if(changed)await write(old);throw e}
  cache.delete(scene);
}
export function draftFor(scene){
  const data=readMap(scene);
  return {scene,data:copy(data),before:JSON.stringify(data)};
}
export function exportMap(data){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
  a.download="hexploration-gm.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
export async function importMap(file){
  if(!file||file.size>16000000)throw Error("Выберите файл разметки до 16 МБ");
  return validate(JSON.parse(await file.text()));
}
