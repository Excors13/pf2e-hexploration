import {ID,hexagonal,hours} from "./core.js";
import {enabled,notify,registerSettings,safely} from "./store.js";
import {sceneSettings} from "./forms.js";
import {Panel,estimate,summary} from "./editor.js";
import {movement,pathFor,renderReport} from "./reports.js";

let panel,tip,drag,frame,alt=false;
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
});
function visibility(){
  for(const el of document.querySelectorAll('[data-tool="'+ID+'"],[data-action="'+ID+'"],#scene-controls [name="'+ID+'"]')){
    const target=el.closest("li")??el;
    target.classList.toggle("hx-hidden",!enabled(canvas.scene));
  }
}
Hooks.on("renderSceneControls",visibility);
Hooks.on("canvasPan",()=>panel?.schedule());
Hooks.on("canvasReady",()=>{clear();visibility()});
Hooks.on("canvasTearDown",()=>{panel?.close(true);clear();ignored.clear()});
Hooks.on("updateScene",scene=>{
  if(scene!==canvas.scene)return;
  visibility();
  if(!enabled(scene)){panel?.close(true);clear()}
  else if(panel&&!game.user.isGM){panel.close(true);toggle()}
});

// Use the local user's ruler path, including intermediate waypoints. If the
// ruler is off, take the moving preview clone or the translated mouse point.
function clear(){
  cancelAnimationFrame(frame);frame=null;drag=null;tip?.remove();tip=null;
}
function preview(){
  frame=null;
  if(!drag||!enabled(canvas.scene))return;
  const {token,origin,x,y,dx,dy}=drag,doc=token.document;
  try{
    const path=token._plannedMovement?.[game.user.id]?.foundPath;
    const dest=canvas.canvasCoordinatesFromClient({x,y});
    const points=path?.length?path:[drag.clone||{x:dest.x+dx,y:dest.y+dy}];
    const ids=pathFor(doc,canvas.grid,[origin,...points]);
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
  if(e.button!==0||!canvas.ready||panel?.tool||!enabled(canvas.scene)||canvas.activeLayer!==canvas.tokens)return;
  if(e.target!==(document.getElementById("board")??canvas.app?.canvas))return;
  const p=canvas.canvasCoordinatesFromClient({x:e.clientX,y:e.clientY});
  const token=canvas.tokens.hover||canvas.tokens.controlled.find(t=>t.bounds?.contains(p.x,p.y));
  if(!token?.document?.actor||!(token.document.isOwner||token.isOwner))return;
  const {x,y}=token.document;
  clear();drag={token,origin:{x,y},dx:x-p.x,dy:y-p.y,x:e.clientX,y:e.clientY};
},true);
window.addEventListener("pointermove",e=>{
  if(!drag)return;
  drag.x=e.clientX;drag.y=e.clientY;schedule();
},true);
Hooks.on("refreshToken",t=>{
  if(!drag)return;
  if(t._original===drag.token){drag.clone={x:t.document.x,y:t.document.y};schedule()}
  else if(t===drag.token)schedule();
});
window.addEventListener("pointerup",e=>{
  if(e.button!==0)return;
  if(drag&&e.altKey&&game.user.isGM){
    const doc=drag.token.document;ignored.add(doc);setTimeout(()=>ignored.delete(doc),800);
  }
  clear();
},true);
window.addEventListener("pointercancel",clear,true);
window.addEventListener("blur",()=>{alt=false;clear()});
window.addEventListener("keydown",e=>{alt=e.altKey;if(e.key==="Escape")clear()},true);
window.addEventListener("keyup",e=>alt=e.altKey,true);
Hooks.on("moveToken",safely((doc,m,op,user)=>{
  const skip=user?.id===game.user.id&&game.user.isGM&&(ignored.delete(doc)||alt);
  return movement(doc,m,op,user,skip);
}));
Hooks.on("renderChatMessageHTML",renderReport);

