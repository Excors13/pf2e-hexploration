import {copy,key,cell,offset,center,xy,asPoint,edge,line,calculate,pace,span,hours,field} from "./core.js";
import {draftFor,saveMap,exportMap,lookup,readTrip,uid,notify,readMap,actualState} from "./store.js";
import {dialog,button,opt,row,input,num,bind,inspect,editZone,note,party} from "./forms.js";
import {travelMenu} from "./journey.js";
import {marchPlan,marchStart} from "./march.js";

export function summary(result){
  if(result.status!=="ok")return "Пешего прохода нет · гекс "+(result.at+1);
  return result.miles+" миль · "+result.activities+" ◆ · "+span(result.time)+
    (result.haltAfter?" · остановка через "+result.haltAfter+" ◆":"");
}
export function estimate(doc,ids,data=readMap(doc.parent),grid=canvas.grid){
  const trip=readTrip(doc),movement=pace(doc.actor,trip.profile,lookup);
  const result=calculate(grid,data,ids,movement,actualState(doc,trip));
  if(movement.forced&&result.time){
    const start=game.user.isGM?marchStart(doc,trip.profile):Object.values(trip.exertion||{}).filter(Boolean);
    const plan=marchPlan(start,result.activities,result.time.perDay);
    if(plan.stops.length)result.haltAfter=plan.used;
  }
  return result;
}
const tools=[
  ["paint","Кисть","paint-brush"],["erase","Ластик","eraser"],["sample","Пипетка","eye-dropper"],
  ["area","Область","vector-square"],["fill","Заливка","fill-drip"],["road","Дорога","road"],
  ["river","Река","water"],["lake","Озеро","draw-polygon"],["bridge","Мост","bridge"],
  ["edit","Узлы","bezier-curve"],["zone","Условия","layer-group"],["inspect","Проверки","dice-d20"]
];
const hints={
 paint:"Ведите по гексам. Цвет видит только мастер.",erase:"Вернуть гекс к местности по умолчанию.",
 area:"Протяните прямоугольник по центрам гексов.",sample:"Выберите гекс на карте.",
 fill:"Заполнить смежную область одного типа в пределах сцены.",
 road:"Проведите по гексам или щёлкайте их по очереди. ПКМ завершает линию. Shift стирает участки.",
 river:"ЛКМ ставит точки, ПКМ отменяет точку. Завершите двойным щелчком или кнопкой.",
 lake:"Обведите берег точками. Завершите двойным щелчком или кнопкой. ПКМ отменяет точку.",
 bridge:"Щёлкните у русла, чтобы поставить мост. Щелчок по мосту удаляет его.",
 edit:"Тяните точки. ЛКМ на линии открывает свойства. ПКМ по узлу удаляет точку.",
 zone:"Нанесите условие кистью. Shift снимает только выбранное условие.",
 inspect:"Щёлкните по суше для просмотра КС и проверок.",
 plan:"Укажите точки пути. ПКМ убирает последний отрезок. Токен останется на месте."
};
function closest(p,a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));
  const q=[a[0]+t*dx,a[1]+t*dy];
  return {point:q,distance:Math.hypot(q[0]-p[0],q[1]-p[1])};
}
function nearest(d,p,onlyRiver=false){
  let best={distance:Infinity};
  for(const w of [...d.rivers,...(onlyRiver?[]:d.lakes)]){
    const lake=d.lakes.includes(w),n=w.points.length;
    for(let i=0;i<n;i++){
      const a=w.points[i],b=w.points[(i+1)%n];
      const hit=closest(p,a,b);
      const distance=Math.hypot(p[0]-a[0],p[1]-a[1]);
      if(distance<best.distance)best={distance,point:a,w,index:i,lake};
      if((lake||i<n-1)&&hit.distance<best.distance)best={...hit,w,lake};
    }
  }
  return best;
}
export class Panel {
  constructor(scene,onClose){
    this.scene=scene;this.onClose=onClose;this.abort=new AbortController();
    this.ctx=draftFor(scene);this.d=this.ctx.data;this.undo=[];this.points=[];this.stops=[];
    this.kind=this.d.base;this.opacity=.44;this.size=0;
    this.grid=canvas.grid;this.board=document.getElementById("board")||canvas.app.canvas;
    this.overlay=document.createElement("canvas");this.overlay.className="hx-overlay";
    this.ui=document.createElement("aside");this.ui.className="hx-ui hx-panel";
    document.body.append(this.overlay,this.ui);
    this.ui.innerHTML=`<header><strong>Гекследование</strong>${button("close","Закрыть","xmark")}</header>
      <section><div class="hx-buttons">${button("plan","Маршрут","route")}${button("travel","Путешествие","horse")}</div>
      ${game.user.isGM?button("party","Отряд · настройки ведущего","users"):""}
      ${game.user.isGM?`<div class="hx-buttons">${tools.map(t=>button(...t)).join("")}</div>
      <div class="hx-terrain"><i></i><select aria-label="Местность"></select></div>
      <div data-zone>${row('<select aria-label="Особое условие"></select>',button("newzone","+"),button("editzone","Изменить"))}</div>
      <div data-brush>${row('<label>Кисть<select aria-label="Радиус"><option value="0">1 гекс</option><option value="1">7 гексов</option><option value="2">19 гексов</option></select></label>','<label>Прозрачность<input type="range" min="10" max="90" value="44" aria-label="Прозрачность"></label>')}</div>
      <div data-water>${row(button("finish","Завершить"),button("discard","Сбросить точки"))}</div>`:""}
      <p class="hx-note" data-info></p><div data-route></div>
      ${game.user.isGM?row(button("undo","Отмена","rotate-left"),button("export","JSON","download"),button("save","Сохранить","floppy-disk")):""}
      </section>`;
    const listen=(target,type,fn)=>target.addEventListener(type,fn,{capture:true,signal:this.abort.signal});
    listen(window,"resize",()=>this.schedule());
    listen(window,"pointerdown",e=>this.down(e));
    listen(window,"pointermove",e=>this.move(e));
    listen(window,"pointerup",e=>this.up(e));
    const cancel=()=>{this.endPan();this.drag=null;this.moving=null};
    listen(window,"pointercancel",cancel);
    listen(window,"blur",cancel);
    listen(this.board,"lostpointercapture",e=>{if(this.panGesture?.id===e.pointerId)this.endPan()});
    listen(window,"contextmenu",e=>{if(e.target===this.board&&this.tool){e.preventDefault();e.stopImmediatePropagation()}});
    listen(window,"dblclick",e=>{if(e.target===this.board&&this.tool){e.preventDefault();e.stopImmediatePropagation();if(this.water)this.finish()}});
    listen(window,"keydown",e=>{
      if(document.querySelector("dialog[open]")||e.target.matches?.("input,textarea,select"))return;
      if(e.key==="Escape"){e.preventDefault();e.stopImmediatePropagation();if(this.points.length){this.points=[];this.schedule()}else this.close()}
      if(e.key==="Enter"&&this.water)this.finish();
      if(e.ctrlKey&&e.code==="KeyZ"&&game.user.isGM){e.preventDefault();e.stopImmediatePropagation();this.back()}
    });
    this.ui.querySelector("header").onpointerdown=e=>{
      if(e.target.closest("button"))return;
      const r=this.ui.getBoundingClientRect();this.moving=[r.left-e.clientX,r.top-e.clientY];
    };
    bind(this.ui,"close",()=>this.close());
    bind(this.ui,"party",()=>party(this.token()));
    bind(this.ui,"travel",()=>travelMenu(this.token()));
    bind(this.ui,"plan",()=>this.select("plan"));
    if(game.user.isGM)this.setupGM();
    this.select(game.user.isGM?"paint":"plan");
  }
  $(sel){return this.ui.querySelector(sel)}
  token(){return canvas.tokens.controlled[0]?.document}
  get water(){return ["river","lake"].includes(this.tool)}
  setupGM(){
    for(const [id] of tools)bind(this.ui,id,()=>this.select(id));
    const pick=this.$(".hx-terrain select");
    pick.innerHTML=opt(this.d.kinds.map(k=>[k.id,k.name+" · "+k.cost+" ◆"]),this.kind);
    pick.onchange=()=>{this.kind=pick.value;this.select(["fill","area"].includes(this.tool)?this.tool:"paint")};
    this.$("[data-brush] select").onchange=e=>this.size=+e.target.value;
    this.$("[type=range]").oninput=e=>{this.opacity=+e.target.value/100;this.schedule()};
    this.$("[data-zone] select").onchange=()=>this.schedule();
    for(const action of ["newzone","editzone"])bind(this.ui,action,()=>{
      const snapshot=copy(this.d);
      editZone(this.d,action==="editzone"?this.zone():null,z=>{
        this.remember(snapshot);this.zones(z?.id);this.schedule();
      });
    });
    this.zones();
    bind(this.ui,"finish",()=>this.finish());
    bind(this.ui,"discard",()=>{this.points=[];this.schedule()});
    bind(this.ui,"undo",()=>this.back());
    bind(this.ui,"export",()=>exportMap(this.d));
    bind(this.ui,"save",async()=>{
      if(this.points.length)throw Error("Завершите или сбросьте линию");
      const data=copy(this.d);
      await saveMap(this.scene,data,this.ctx.before);
      this.ctx.before=JSON.stringify(readMap(this.scene));this.dirty=JSON.stringify(data)!==JSON.stringify(this.d);
      this.undo=[];this.schedule();notify("Разметка сохранена");
    });
  }
  zones(id){this.$("[data-zone] select").innerHTML=opt(this.d.zones.map(z=>[z.id,z.name+(z.hidden?" · скрыто":"")]),id)}
  zone(){return this.d.zones.find(z=>z.id===this.$("[data-zone] select")?.value)}
  remember(prev=copy(this.d)){
    this.undo.push(prev);if(this.undo.length>25)this.undo.shift();this.dirty=true;
  }
  back(){
    if(this.points.length)this.points.pop();
    else if(this.undo.length){this.d=this.ctx.data=this.undo.pop();this.dirty=true;this.zones()}
    this.anchor=null;this.schedule();
  }
  select(id){
    if(this.points.length&&this.tool!==id&&!confirm("Сбросить незавершённую линию?"))return;
    if(this.tool!==id)this.points=[];
    this.endPan();this.anchor=null;this.tool=id;this.stops=[];this.drag=null;
    for(const b of this.ui.querySelectorAll(".hx-buttons button"))b.setAttribute("aria-pressed",String(b.dataset.hx===id));
    this.$("[data-info]").textContent=hints[id]+" Зажмите ПКМ и тяните карту.";
    this.$("[data-route]").replaceChildren();
    if(game.user.isGM){
      this.$("[data-zone]").hidden=id!=="zone";
      this.$("[data-water]").hidden=!this.water;
      this.$("[data-brush]").hidden=id==="plan";
      this.$(".hx-terrain").hidden=!["paint","erase","sample","fill","area"].includes(id);
      this.$(".hx-terrain select").value=this.kind;
      this.$(".hx-terrain i").style.background=this.d.kinds.find(k=>k.id===this.kind)?.color;
    }
    if(id==="plan"){
      this.doc=this.token();
      if(!this.doc?.actor){this.$("[data-info]").textContent="Выберите токен и нажмите «Маршрут».";this.tool=null}
      else this.stops=[cell(this.grid,this.doc.getCenterPoint())];
    }
    this.schedule();
  }
  close(force=false){
    if(!force&&(this.dirty||this.points.length)&&!confirm("Закрыть без сохранения разметки?"))return;
    this.endPan();
    this.abort.abort();cancelAnimationFrame(this.frame);this.overlay.remove();this.ui.remove();this.onClose();
  }
  pos(e){return xy(canvas.canvasCoordinatesFromClient({x:e.clientX,y:e.clientY}))}
  valid(id){const p=center(this.grid,id);return canvas.dimensions.sceneRect.contains(p.x,p.y)}
  down(e){
    if(!this.tool||e.target!==this.board||![0,2].includes(e.button)||!e.isPrimary||document.querySelector("dialog[open]"))return;
    e.preventDefault();e.stopImmediatePropagation();
    if(e.button===2){
      // Wait until release before applying a potentially destructive right click.
      this.panGesture={id:e.pointerId,x:e.clientX,y:e.clientY,point:this.pos(e),moved:false};
      this.board.setPointerCapture(e.pointerId);
      return;
    }
    this.applyClick(e,this.pos(e));
  }
  endPan(){
    const g=this.panGesture;
    this.panGesture=null;
    if(g&&this.board.hasPointerCapture(g.id))this.board.releasePointerCapture(g.id);
  }
  pan(e){
    const g=this.panGesture;
    e.preventDefault();e.stopImmediatePropagation();
    if(!g.moved&&Math.hypot(e.clientX-g.x,e.clientY-g.y)<5)return;
    g.moved=true;
    const [x,y]=this.pos(e),pivot=canvas.stage.pivot;
    canvas.pan({x:pivot.x+(g.point[0]-x),y:pivot.y+(g.point[1]-y)});
    this.schedule();
  }
  applyClick(e,p){
    const id=cell(this.grid,asPoint(p)),right=e.button===2;
    if(!this.valid(id))return;
    if(this.tool==="plan"){
      if(right){if(this.stops.length>1)this.stops.pop()}
      else if(this.stops.at(-1)!==id)this.stops.push(id);
    }else if(!game.user.isGM)return;
    else if(this.water){
      if(right)this.points.pop();
      else if(!this.points.length||Math.hypot(...p.map((x,i)=>x-this.points.at(-1)[i]))*canvas.stage.scale.x>4)this.points.push(p);
    }else if(this.tool==="edit"||this.tool==="bridge")this.nodeDown(p,e);
    else if(right)this.anchor=null;
    else if(this.tool==="inspect"){
      const prev=copy(this.d);inspect(this.ctx,id,p,()=>{this.remember(prev);this.schedule()});
    }else if(this.tool==="sample"){this.kind=this.d.tiles[id]||this.d.base;this.select("paint")}
    else if(this.tool==="fill")this.fill(id);
    else{
      if(this.tool==="zone"&&!this.zone()){notify("Сначала создайте условие кнопкой +","warn");return}
      this.remember();
      this.drag={id:e.pointerId,first:id,last:id,shift:e.shiftKey};
      if(this.tool==="road"){if(this.anchor)this.connect(this.anchor,id,e.shiftKey);this.anchor=id}
      else if(this.tool!=="area")this.paint(id,e.shiftKey);
    }
    this.schedule();
  }
  connect(a,b,remove){
    const path=line(this.grid,a,b),set=new Set(this.d.roads);
    for(let i=1;i<path.length;i++){
      const k=edge(path[i-1],path[i]);if(remove)set.delete(k);else set.add(k);
    }
    this.d.roads=[...set];this.anchor=b;
  }
  paint(id,remove){
    const cells=new Set([id]);
    for(let n=0;n<this.size&&this.tool!=="area";n++)for(const c of [...cells])
      for(const a of this.grid.getAdjacentOffsets(offset(c)))if(this.valid(key(a)))cells.add(key(a));
    const zone=this.zone();
    for(const c of cells){
      if(this.tool==="zone"){
        if(remove)zone.cells=zone.cells.filter(k=>k!==c);
        else if(!zone.cells.includes(c))zone.cells.push(c);
      }else if(this.tool==="erase")delete this.d.tiles[c];else this.d.tiles[c]=this.kind;
    }
  }
  fill(id){
    const match=this.d.tiles[id]||this.d.base,found=new Set([id]);
    for(const k of found){
      if(found.size>30000){notify("Слишком большая область. Используйте прямоугольное выделение.","warn");return}
      for(const n of this.grid.getAdjacentOffsets(offset(k))){
        const next=key(n);
        if(!found.has(next)&&(this.d.tiles[next]||this.d.base)===match&&this.valid(next))found.add(next);
      }
    }
    if(found.size>100&&!confirm("Изменить гексов: "+found.size+"?"))return;
    this.remember();for(const k of found)this.d.tiles[k]=this.kind;
  }
  move(e){
    if(this.panGesture?.id===e.pointerId){
      if(!(e.buttons&2)){this.endPan();return}
      this.pan(e);return;
    }
    if(this.moving){
      this.ui.style.left=Math.max(0,Math.min(innerWidth-this.ui.offsetWidth,e.clientX+this.moving[0]))+"px";
      this.ui.style.top=Math.max(0,Math.min(innerHeight-48,e.clientY+this.moving[1]))+"px";return;
    }
    if(!this.drag||this.drag.id!==e.pointerId)return;
    e.stopImmediatePropagation();
    const p=this.pos(e),id=cell(this.grid,asPoint(p)),g=this.drag;
    if(!this.valid(id))return;
    if(g.node){g.node.w.points[g.node.index]=p}
    else if(g.last!==id){
      if(this.tool==="road")this.connect(g.last,id,g.shift);
      else if(this.tool!=="area")for(const step of line(this.grid,g.last,id))this.paint(step,g.shift);
      g.last=id;
    }else return;
    this.schedule();
  }
  up(e){
    if(this.panGesture?.id===e.pointerId){
      const g=this.panGesture;
      this.pan(e);this.endPan();
      if(!g.moved&&e.button===2)this.applyClick(e,g.point);
      return;
    }
    this.moving=null;
    if(!this.drag||this.drag.id!==e.pointerId)return;
    e.stopImmediatePropagation();
    const g=this.drag;this.drag=null;
    if(g.node)this.snapBridges(g.node.w);
    else if(this.tool==="area"){
      const a=offset(g.first),b=offset(g.last);
      for(let i=Math.min(a.i,b.i);i<=Math.max(a.i,b.i);i++)for(let j=Math.min(a.j,b.j);j<=Math.max(a.j,b.j);j++){
        const id=key({i,j});if(this.valid(id))this.paint(id,false);
      }
    }
    this.schedule();
  }
  snapBridges(w){
    for(const b of this.d.bridges)if(b.river===w.id)b.point=nearest({rivers:[w]},b.point,true).point;
  }
  nodeDown(p,e){
    const d=this.d,r=13/canvas.stage.scale.x;
    if(this.tool==="bridge"){
      const old=d.bridges.find(b=>Math.hypot(p[0]-b.point[0],p[1]-b.point[1])<r);
      if(old){this.remember();d.bridges=d.bridges.filter(b=>b!==old);return}
      const h=nearest(d,p,true);
      if(h.distance>r){notify("Укажите русло реки","warn");return}
      this.remember();d.bridges.push({river:h.w.id,point:[...h.point]});return;
    }
    for(const w of [...d.rivers,...d.lakes]){
      const index=w.points.findIndex(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<r*.65);
      if(index===-1)continue;
      if(e.button===2){
        if(w.points.length>(d.lakes.includes(w)?3:2)){this.remember();w.points.splice(index,1);this.snapBridges(w)}
      }else{this.remember();this.drag={id:e.pointerId,node:{w,index}}}
      return;
    }
    const h=nearest(d,p);
    if(h.distance<=r)this.waterDialog(h.w,h.lake,false);
  }
  finish(){
    const lake=this.tool==="lake";
    if(this.points.length<(lake?3:2)){notify("Добавьте ещё точки","warn");return}
    this.waterDialog({id:uid(),points:copy(this.points),food:0,name:lake?"Озеро":"Река"},lake,true);
  }
  waterDialog(w,lake,fresh){
    const dlg=dialog(lake?"Озеро":"Река",input("title","Название",w.name,'maxlength="60"')+num("food","Изменение КС пропитания",w.food,-30,30)+
      note(lake?"Берег доступен для пешего пути.":"Переправа без моста стоит одну дополнительную активность.")+(fresh?"":button("delete","Удалить")),fd=>{
      this.remember();w.name=fd.get("title");w.food=+fd.get("food");
      if(fresh){this.d[lake?"lakes":"rivers"].push(w);this.points=[]}this.schedule();
    },"Применить");
    bind(dlg,"delete",()=>{
      this.remember();const list=this.d[lake?"lakes":"rivers"];list.splice(list.indexOf(w),1);
      this.d.bridges=this.d.bridges.filter(b=>b.river!==w.id);dlg.close();this.schedule();
    });
  }
  schedule(){
    if(this.frame||this.abort.signal.aborted)return;
    this.frame=requestAnimationFrame(()=>{this.frame=null;try{this.draw()}catch(e){this.$("[data-info]").textContent=e.message;console.error(e)}});
  }
  draw(){
    const c=this.overlay,ctx=c.getContext("2d"),scale=devicePixelRatio||1;
    c.width=Math.round(innerWidth*scale);c.height=Math.round(innerHeight*scale);ctx.scale(scale,scale);
    const client=p=>xy(canvas.clientCoordinatesFromCanvas(p));
    const at=k=>client(center(this.grid,k));
    const path=(ps,color,width=2,fill=null)=>{
      if(!ps.length)return;
      ctx.beginPath();ctx.moveTo(...ps[0]);for(const p of ps.slice(1))ctx.lineTo(...p);
      if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill()}
      ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineJoin="round";ctx.lineCap="round";ctx.stroke();
    };
    const dot=(p,color,r=5)=>{ctx.beginPath();ctx.arc(...p,r,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();ctx.strokeStyle="#251e17";ctx.lineWidth=1.5;ctx.stroke()};
    const d=this.d;
    if(this.tool==="plan"&&this.doc){
      const ids=[this.stops[0]];
      for(const stop of this.stops.slice(1))ids.push(...line(this.grid,ids.at(-1),stop).slice(1));
      path(ids.map(at),"#40200f",6);path(ids.map(at),"#f9d17a",3);
      for(const k of this.stops)dot(at(k),"#fff0ae");
      const trip=estimate(this.doc,ids,d);
      this.$("[data-route]").textContent=summary(trip)+(trip.time?" · в движении "+hours(trip.time.walkingMinutes):"");
      return;
    }
    if(!game.user.isGM||!this.tool)return;
    this.$('[data-hx="undo"]').disabled=!this.undo.length&&!this.points.length;
    this.$('[data-hx="save"]').textContent=this.dirty?"Сохранить *":"Сохранить";
    const drawHex=(k,color,opacity)=>{
      const [x,y]=at(k),pad=this.grid.size*canvas.stage.scale.x;
      if(x<-pad||y<-pad||x>innerWidth+pad||y>innerHeight+pad)return;
      ctx.globalAlpha=opacity;path(this.grid.getVertices(offset(k)).map(client),color,1,color);ctx.globalAlpha=1;
    };
    const colors=Object.fromEntries(d.kinds.map(k=>[k.id,k.color]));
    for(const [k,t] of Object.entries(d.tiles))drawHex(k,colors[t],this.opacity);
    if(this.tool==="zone")for(const k of this.zone()?.cells||[])drawHex(k,"#d680ed",.7);
    for(const k of d.roads)path(k.split("|").map(at),"#ffbf6f",4);
    if(this.anchor)dot(at(this.anchor),"#ffcf76");
    for(const w of [...d.lakes,...d.rivers,{points:this.points}]){
      const points=w.points.map(p=>client(asPoint(p)));
      path(points,"#76ddff",3,d.lakes.includes(w)?"#267fc977":null);
      if(this.tool==="edit"||this.water)for(const p of points)dot(p,"#d1f6ff");
    }
    for(const b of d.bridges){const [x,y]=client(asPoint(b.point));dot([x,y],"#f2ce86",8);path([[x-4,y],[x+4,y]],"#5b271b",3)}
    if(this.tool==="area"&&this.drag){
      const [x,y]=at(this.drag.first),[u,v]=at(this.drag.last);path([[x,y],[u,y],[u,v],[x,v]],"#ffecad",1,"#fde69933");
    }
  }
}
