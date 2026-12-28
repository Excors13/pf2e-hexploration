import {ID,cell,center,hexagonal,hours,progressAt,routeOf} from "./core.js";
import {enabled,notify,readTrip,registerSettings,safely,uid} from "./store.js";
import {sceneSettings} from "./forms.js";
import {Panel,estimate,summary} from "./editor.js";
import {movement,pathFor,renderReport} from "./reports.js";
import {travelMenu,registerTravel} from "./journey.js";

let panel,tip,drag,frame,releaseCheck,ctrlSession,submitted,alt=false;
const ctrlTag=()=>ctrlSession??=uid();
const ignored=new Set();
function toggle(){
  if(panel)return panel.close();
  if(!canvas.ready||!enabled(canvas.scene)){
    if(game.user.isGM&&hexagonal(canvas.scene))sceneSettings(canvas.scene);
    else notify("Откройте сцену с включённым гекследованием","warn");
    return;
  }
  clear();
  panel=new Panel(canvas.scene,()=>panel=null);
}

Hooks.once("init",()=>{
  registerSettings();
  registerTravel();
  game.keybindings.register(ID,"travel",{name:"Путешествие · транспорт и марш",
    editable:[{key:"KeyV",modifiers:["Shift"]}],onDown:()=>{
      if(!canvas.ready||!enabled(canvas.scene))return false;
      safely(()=>travelMenu())();return true;
    }});
  game.keybindings.register(ID,"panel",{name:"Гекследование · открыть или закрыть",
    editable:[{key:"KeyH",modifiers:["Shift"]}],onDown:()=>{
      if(!canvas.ready||!(enabled(canvas.scene)||game.user.isGM&&hexagonal(canvas.scene)))return false;
      safely(toggle)();return true;
    }});
});
Hooks.on("renderSceneConfig",(app,html)=>{
  const scene=app.document??app.object;
  if(!game.user.isGM||!scene?.id||!hexagonal(scene)||html.querySelector(".hx-config"))return;
  const button=document.createElement("button");
  button.className="hx-config";button.type="button";
  button.innerHTML='<i class="fa-solid fa-map-location-dot"></i> Гекследование';
  button.onclick=safely(()=>sceneSettings(scene));
  const host=html.querySelector('.tab[data-tab="basics"],.tab[data-tab="general"],.tab[data-tab="grid"]')||
    html.querySelector(".window-content")||html;
  host.prepend(button);
});
Hooks.on("getSceneControlButtons",controls=>{
  const tools=controls.tokens?.tools;
  if(tools)tools[ID]={name:ID,title:"Гекследование · Shift + H",icon:"fa-solid fa-map-location-dot",
    order:Object.keys(tools).length,button:true,visible:true,onChange:safely(toggle)};
  if(tools)tools[ID+"-travel"]={name:ID+"-travel",title:"Путешествие · транспорт и марш · Shift + V",icon:"fa-solid fa-horse",
    order:Object.keys(tools).length,button:true,visible:true,onChange:safely(()=>travelMenu())};
});
function visibility(){
  for(const id of [ID,ID+"-travel"])for(const el of document.querySelectorAll('[data-tool="'+id+'"],[data-action="'+id+'"],#scene-controls [name="'+id+'"]')){
    const target=el.closest("li")??el;
    target.classList.toggle("hx-hidden",!enabled(canvas.scene));
  }
}
Hooks.on("renderSceneControls",visibility);
Hooks.on("canvasPan",()=>{panel?.schedule();if(drag)schedule()});
Hooks.on("canvasReady",()=>{clear();visibility()});
Hooks.on("canvasTearDown",()=>{panel?.close(true);submitted=ctrlSession=null;clear();ignored.clear()});
Hooks.on("updateScene",scene=>{
  if(scene!==canvas.scene)return;
  visibility();
  if(!enabled(scene)){panel?.close(true);clear()}
  else if(panel&&!game.user.isGM){panel.close(true);toggle()}
});

// The standalone Ctrl ruler uses scene points. Token paths, in contrast,
// contain token positions which need to be converted to centres.
const owned=t=>t?.document?.actor&&(t.document.isOwner||t.isOwner);
const rulerPath=()=>canvas.controls?.ruler?.path||[];
const planned=t=>t?._plannedMovement?.[game.user.id]?.foundPath;
function start(token,p,x,y,ctrl){
  const {x:tx,y:ty}=token.document;
  submitted=null;
  clear();
  drag={token,origin:{x:tx,y:ty},dx:tx-p.x,dy:ty-p.y,x,y,ctrl:ctrl?ctrlTag():null};
}
function clear(){
  clearTimeout(releaseCheck);
  cancelAnimationFrame(frame);frame=null;drag=null;tip?.remove();tip=null;
}
function checkRelease(){
  if(!drag?.released)return;
  if(!canvas.ready||(!rulerPath().length&&!planned(drag.token)?.length)){clear();return}
  releaseCheck=setTimeout(checkRelease,120);
}
function preview(){
  frame=null;
  if(!drag||!canvas.ready||!enabled(canvas.scene)){clear();return}
  const {token,origin,x,y,dx,dy}=drag,doc=token.document;
  try{
    const ruler=rulerPath(),path=planned(token);
    if(drag.released){
      clearTimeout(releaseCheck);checkRelease();
      if(!drag)return;
    }
    const dest=canvas.canvasCoordinatesFromClient({x,y});
    const points=path?.length?path:[drag.clone||{x:dest.x+dx,y:dest.y+dy}];
    const ids=ruler.length?routeOf(canvas.grid,ruler):pathFor(doc,canvas.grid,[origin,...points]);
    if(drag.ctrl&&(ruler.length||path?.length)&&!submitted?.started){
      submitted={doc,tag:drag.ctrl,ids};
    }
    const key=ids.join("|");
    if(ids.length<2){tip?.remove();tip=null;drag.key=null;return}
    if(!tip){
      tip=document.createElement("div");tip.className="hx-tip";document.body.append(tip);
    }
    if(drag.key!==key){
      const trip=estimate(doc,ids);
      tip.textContent=summary(trip)+(trip.time?" · в пути "+hours(trip.time.walkingMinutes):"");
      drag.key=key;
    }
  }catch(e){
    if(!tip){tip=document.createElement("div");tip.className="hx-tip";document.body.append(tip)}
    tip.textContent=e.message;drag.key=null;
  }
  tip.style.left=Math.max(4,Math.min(x+24,innerWidth-tip.offsetWidth-8))+"px";
  tip.style.top=Math.max(6,y-tip.offsetHeight-25)+"px";
}
function schedule(){if(!frame)frame=requestAnimationFrame(preview)}
window.addEventListener("pointerdown",e=>{
  if(!canvas.ready||panel?.tool||!enabled(canvas.scene)||canvas.activeLayer!==canvas.tokens)return;
  if(e.target!==(document.getElementById("board")??canvas.app?.canvas))return;
  if(drag?.ctrl&&(rulerPath().length||planned(drag.token)?.length)){
    drag.x=e.clientX;drag.y=e.clientY;schedule();return;
  }
  if(e.button!==0)return;
  if(!e.ctrlKey)ctrlSession=null;
  const p=canvas.canvasCoordinatesFromClient({x:e.clientX,y:e.clientY});
  const selected=canvas.tokens.controlled.filter(owned);
  const hit=canvas.tokens.hover||selected.find(t=>t.bounds?.contains(p.x,p.y));
  const token=owned(hit)?hit:e.ctrlKey&&(
    canvas.tokens.placeables?.find(t=>owned(t)&&cell(canvas.grid,t.document.getCenterPoint())===cell(canvas.grid,p))||
    selected[0]);
  if(token)start(token,p,e.clientX,e.clientY,e.ctrlKey);
},true);
window.addEventListener("pointermove",e=>{
  if(!drag){
    if(!canvas.ready||panel?.tool||!enabled(canvas.scene)||!rulerPath().length)return;
    const p=rulerPath()[0],selected=canvas.tokens.controlled.filter(owned);
    const token=selected.find(t=>cell(canvas.grid,t.document.getCenterPoint())===cell(canvas.grid,p))||selected[0];
    if(!token)return;
    start(token,p,e.clientX,e.clientY,true);
  }
  if(e.ctrlKey)drag.ctrl??=ctrlTag();
  drag.x=e.clientX;drag.y=e.clientY;schedule();
},true);
Hooks.on("refreshToken",t=>{
  if(!drag&&canvas.ready&&!panel?.tool&&enabled(canvas.scene)&&owned(t)&&planned(t)?.length&&!t._original){
    const pos=canvas.clientCoordinatesFromCanvas(t.document.getCenterPoint(planned(t).at(-1)));
    start(t,t.document.getCenterPoint(),pos.x,pos.y,true);
    drag.released=true;
  }
  if(!drag)return;
  if(t._original===drag.token){drag.clone={x:t.document.x,y:t.document.y};schedule()}
  else if(t===drag.token)schedule();
});
window.addEventListener("pointerup",e=>{
  if(!drag)return;
  if(e.button!==0){schedule();return}
  if(e.altKey&&game.user.isGM){
    const doc=drag.token.document;ignored.add(doc);setTimeout(()=>ignored.delete(doc),800);
  }
  if((e.ctrlKey||drag.ctrl)&&!e.altKey){
    drag.ctrl??=ctrlTag();drag.released=true;schedule();
  }else clear();
},true);
window.addEventListener("pointercancel",()=>{submitted=ctrlSession=null;clear()},true);
window.addEventListener("blur",()=>{alt=false;submitted=ctrlSession=null;clear()});
window.addEventListener("keydown",e=>{
  alt=e.altKey;
  if(e.key==="Escape"){submitted=ctrlSession=null;clear()}
  else if(drag){
    if(e.ctrlKey)drag.ctrl??=ctrlTag();
    schedule();
  }
},true);
window.addEventListener("keyup",e=>{alt=e.altKey;if(!e.ctrlKey)ctrlSession=null;if(drag)schedule()},true);
// A Ctrl gesture may be submitted as several separate database operations.
// Tag the options, never the token data or the read-only movement itself.
Hooks.on("preMoveToken",(doc,m,op)=>{
  if(m.method!=="dragging"||!enabled(doc.parent)||!Object.isExtensible(op))return;
  let tag=drag?.token.document===doc?drag.ctrl:ctrlSession;
  // Later waypoints can be dispatched after Ctrl and the ruler have gone.
  // Accept only the next contiguous part of this exact token's planned path.
  if(submitted?.doc===doc&&m.origin&&m.destination){
    const ids=pathFor(doc,canvas.grid,[m.origin,...(m.passed?.waypoints||[]),m.destination]);
    if(ids.every((v,i)=>submitted.ids[i]===v)){
      tag=submitted.tag;
      submitted.started=true;
      submitted.ids=submitted.ids.slice(ids.length-1);
      if(submitted.ids.length<2)submitted=null;
    }else submitted=null;
  }
  if(tag)op.hexplorationRoute=tag;
});
// A pre-movement path is read-only. Re-submit the shorter part as the same
// user, retaining Foundry's own movement checks. The GM verifies the result
// again with hidden terrain and the actual movement in reports.js.
Hooks.on("preMoveToken",(doc,m,op)=>{
  if(!["dragging","keyboard"].includes(m.method)||!m.origin||!m.destination||
    doc.parent!==canvas.scene||!enabled(doc.parent)||op?.hexplorationClip||
    !readTrip(doc).profile?.forced||game.user.isGM&&(alt||ignored.has(doc)))return;
  if(!game.users.activeGM){
    notify("Для учёта форсированного марша нужен ведущий в игре.","warn");return false;
  }
  if(!doc.move||m.chain?.length||m.pending?.waypoints?.length)return;
  const positions=[m.origin,...(m.passed?.waypoints||[]),m.destination];
  if(positions.some(p=>p.teleport||p.elevation!=null&&p.elevation!==doc.elevation))return;
  const ids=pathFor(doc,canvas.grid,positions);
  if(ids.length<3)return;
  const result=estimate(doc,ids);
  if(!result.haltAfter||result.haltAfter>=result.activities)return;
  const {index}=progressAt(result.steps,result.haltAfter,readTrip(doc).state||{});
  if(index<1||index===ids.length-1)return;
  const prefix=ids.slice(0,index+1);
  // A shorter path can stay on a different bank. Leave such cases to the
  // authoritative stop, so that a river crossing isn't charged twice.
  if(estimate(doc,prefix).haltAfter!==result.haltAfter)return;
  const base=doc.getCenterPoint(m.origin);
  const path=prefix.slice(1).map(id=>{
    const c=center(canvas.grid,id);
    return {x:Math.round(m.origin.x+c.x-base.x),y:Math.round(m.origin.y+c.y-base.y)};
  });
  const options={method:m.method,hexplorationClip:true,hexplorationRoute:op?.hexplorationRoute};
  setTimeout(safely(async()=>{
    if(canvas.scene!==doc.parent||doc.x!==m.origin.x||doc.y!==m.origin.y)return;
    await doc.move(path,options);
  }),0);
  return false;
});
Hooks.on("moveToken",safely((doc,m,op,user)=>{
  const skip=user?.id===game.user.id&&game.user.isGM&&(ignored.delete(doc)||alt);
  return movement(doc,m,op,user,skip);
}));
Hooks.on("renderChatMessageHTML",renderReport);

