// Run separately with Playwright and Chromium. This simulates the Foundry client API.
import {createRequire} from "node:module";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
const {chromium}=createRequire(import.meta.url)("playwright");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true});
const page=await browser.newPage({viewport:{width:1280,height:800}});
page.setDefaultTimeout(3500);
const faults=[];
page.on("pageerror",e=>{console.error(e);faults.push(e.message)});
page.on("console",m=>{if(m.type()==="error"){console.error(m.text());faults.push(m.text())}});
page.on("dialog",d=>d.accept());
await page.route("http://mock.local/**",async route=>{
 const name=new URL(route.request().url()).pathname.slice(1);
 if(!name)return route.fulfill({contentType:"text/html",body:`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/hexploration.css">
   <style>body{margin:0;background:#334233}#board{position:absolute;inset:0}aside#settings,#chat{position:relative;background:white;width:240px}</style>
   <canvas id="board" width="1280" height="800"></canvas><aside id="settings"><div class="tab" data-tab="basics"></div></aside><div id="chat"></div>`});
 if(!name.endsWith(".js")&&!name.endsWith(".css"))return route.fulfill({status:204});
 return route.fulfill({contentType:name.endsWith(".js")?"text/javascript":"text/css",body:await readFile(new URL("../"+name,import.meta.url))});
});
try{
 await page.goto("http://mock.local");
 await page.evaluate(async()=>{
  const hooks={},id="pf2e-hexploration",settings={},flags={},trip={};
  const on=(k,f)=>(hooks[k]??=[]).push(f);
  window.Hooks={on,once:on};window.fire=(k,...args)=>Promise.all((hooks[k]||[]).map(f=>f(...args)));
  const gm={isGM:true,id:"gm",name:"GM"},player={isGM:false,id:"pc",name:"Игрок"};
  const grid={type:2,size:80,
    getCenterPoint:({i,j})=>({x:j*80+(i&1)*40,y:i*72}),
    getOffset:({x,y})=>({i:Math.round(y/72),j:Math.round((x-(Math.round(y/72)&1)*40)/80)}),
    getVertices(o){const p=this.getCenterPoint(o);return [[-40,-24],[0,-48],[40,-24],[40,24],[0,48],[-40,24]].map(([x,y])=>({x:x+p.x,y:y+p.y}))},
    getDirectPath:([{i,j},b])=>Array.from({length:Math.abs(j-b.j)+1},(_,n)=>({i,j:j+n*Math.sign(b.j-j)}))};
  const scene={id:"escann",name:"Эсканн",grid,getFlag:(m,k)=>flags[k],async update(p){Object.assign(flags,p["flags."+id]);await fire("updateScene",scene,p)}};
  const actor={type:"character",id:"a",name:"Лормал",movement:{speeds:{land:{value:30}}}};
  const doc={actor,name:"Отряд",parent:scene,isOwner:true,x:600,y:248,id:"abc",getFlag:(m,k)=>trip[k],
    getCenterPoint(p=this){return {x:p.x+40,y:p.y+40}},async setFlag(m,k,v){trip[k]=v},
    async update(p){this.x=p.x;this.y=p.y;trip.trip=p["flags."+id+".trip"]}};
  const token={document:doc,actor,isOwner:true},tokens={hover:token,controlled:[token]};
  scene.tokens=new Map([[doc.id,doc]]);
  Object.assign(window,{gm,player,scene,token,doc,trip,flags,settings,controls:{tokens:{tools:{}}},
    foundry:{utils:{randomID:()=>Math.random().toString(36).slice(2)}},
    ui:{notifications:{error:console.error,warn:console.warn,info:()=>{}}},
    canvas:{grid,ready:true,scene,tokens,activeLayer:tokens,controls:{ruler:{path:[]}},
      stage:{scale:{x:1},pivot:{x:640,y:400}},dimensions:{sceneRect:{contains:()=>true}},
      pan(p){this.stage.pivot=p;fire("canvasPan")},
      clientCoordinatesFromCanvas(p){const {scale,pivot}=this.stage;return {x:640+(p.x-pivot.x)*scale.x,y:400+(p.y-pivot.y)*scale.x}},
      canvasCoordinatesFromClient(p){const {scale,pivot}=this.stage;return {x:pivot.x+(p.x-640)/scale.x,y:pivot.y+(p.y-400)/scale.x}}},
    game:{user:gm,users:{activeGM:gm},actors:Object.assign([actor],{get:()=>actor}),scenes:new Map([[scene.id,scene]]),
      keybindings:{register:(m,k,v)=>window[k==="panel"?"toggle":"travel"]=v.onDown},
      settings:{register:(m,k,v)=>settings[k]=v.default,get:(m,k)=>settings[k],set:async(m,k,v)=>settings[k]=v}},
    messages:[],ChatMessage:{async create(p){messages.push(p);const el=document.createElement("article");
      document.querySelector("#chat").append(el);
      const message={getFlag:(m,k)=>p.flags[m][k],async update(changes){
        Object.assign(p,changes);el.innerHTML=p.content;await fire("renderChatMessageHTML",message,el);
      }};
      await message.update({});return message;
    }}
  });
  await import("/scripts/main.js");
  await fire("init");await fire("getSceneControlButtons",controls);
  await fire("renderSceneConfig",{document:scene},document.querySelector("#settings"));
  await fire("canvasReady");
  window.move=async (x,method="dragging")=>{
   const origin={x:doc.x,y:doc.y};doc.x=x;
   await fire("moveToken",doc,{origin,destination:{x,y:doc.y},method,passed:{waypoints:[]}}, {},player);
  };
 });
 const click=k=>page.click('[data-hx="'+k+'"]');
 const submit=()=>page.click('dialog[open] [type=submit]');
 const text=s=>page.locator(s).innerText();
 const pan=async(x,y,dx,dy)=>{
   await page.mouse.move(x,y);await page.mouse.down({button:"right"});
   await page.mouse.move(x+dx,y+dy,{steps:4});await page.mouse.up({button:"right"});
 };
 await page.click(".hx-config");
 await page.check('[name=enabled]');await submit();
 await page.evaluate(()=>controls.tokens.tools["pf2e-hexploration"].onChange());
 await page.selectOption(".hx-terrain select","forest");
 await page.mouse.click(720,288);
 await click("zone");await click("newzone");await page.fill('[name=title]',"Проклятие");await submit();
 await page.mouse.click(720,288);
 await click("river");await page.mouse.click(900,170);await page.mouse.click(905,290);
 await pan(905,290,-160,80);
 assert.deepEqual(await page.evaluate(()=>canvas.stage.pivot),{x:800,y:320});
 await page.mouse.click(750,490);await page.mouse.click(760,520);
 await page.mouse.click(760,520,{button:"right"});
 await pan(750,490,160,-80);
 await click("finish");await submit();
 await click("bridge");await page.mouse.click(905,290);await click("save");
 await click("edit");await pan(905,290,50,0);await pan(955,290,-50,0);
 await click("bridge");await pan(905,290,60,10);await pan(965,300,-60,-10);
 await click("road");await page.mouse.click(800,576);
 await pan(800,576,-80,0);await page.mouse.click(800,576);
 await pan(800,576,80,0);await click("save");
 const map=await page.evaluate(()=>JSON.parse(flags.map));
 assert.equal(map.tiles["4,9"],"forest");assert.equal(map.zones.length,0);
 assert.equal(map.rivers.length,1);assert.equal(map.bridges.length,1);
 assert.deepEqual(map.rivers[0].points,[[900,170],[905,290],[910,410]]);
 assert.deepEqual(map.roads,["8,10|8,11"]);
 assert.ok(await page.evaluate(()=>settings.private.includes("Проклятие")));
 await click("plan");await page.mouse.click(800,288);
 await page.waitForFunction(()=>document.querySelector("[data-route]").textContent.includes("4 ◆"));
 await click("close");
 await page.evaluate(()=>{game.user=player;toggle()});
 assert.equal(await page.locator('[data-hx=paint]').count(),0);
 await page.mouse.click(800,288);
 await page.waitForFunction(()=>document.querySelector("[data-route]").textContent.includes("3 ◆"));
 await page.evaluate(()=>canvas.stage.scale.x=2);
 await pan(740,288,120,-80);
 assert.deepEqual(await page.evaluate(()=>canvas.stage.pivot),{x:580,y:440});
 await pan(860,208,-120,80);
 assert.match(await text("[data-route]"),/3 ◆/);
 await page.evaluate(()=>canvas.stage.scale.x=1);
 await click("close");
 // The general ruler path is in scene coordinates, even without token hover.
 await page.evaluate(()=>{canvas.tokens.hover=null;canvas.controls.ruler.path=[640,800,720].map(x=>({x,y:288}))});
 await page.keyboard.down("Control");await page.mouse.click(720,288);
 await page.waitForFunction(()=>document.querySelector(".hx-tip")?.textContent.includes("5 ◆"));
 assert.match(await text(".hx-tip"),/36 миль.*20 ч/);
 await page.evaluate(()=>{canvas.controls.ruler.path.pop()});
 await page.mouse.click(800,288);
 await page.waitForFunction(()=>document.querySelector(".hx-tip")?.textContent.includes("3 ◆"));
 await page.evaluate(()=>{canvas.tokens.hover=token;canvas.controls.ruler.path=[]});
 await page.keyboard.up("Control");await page.waitForSelector(".hx-tip",{state:"detached"});
 await page.mouse.move(640,288);await page.mouse.down();await page.mouse.move(800,288);
 assert.match(await text(".hx-tip"),/3 ◆/);
 await page.evaluate(()=>{token._plannedMovement={pc:{foundPath:[{x:680,y:248}]}};fire("refreshToken",token)});
 await page.waitForFunction(()=>document.querySelector(".hx-tip")?.textContent.includes("2 ◆"));
 await page.mouse.up();
 await page.evaluate(async()=>{await move(760);game.user=gm;doc.x=600;await move(760)});
 assert.equal(await page.evaluate(()=>messages.length),1);
 assert.deepEqual(await page.evaluate(()=>messages[0].whisper),["gm"]);
 assert.ok(await page.evaluate(()=>!JSON.stringify(messages[0]).includes("Проклятие")));
 assert.match(await text(".hx-report"),/Факт · 2 д/);
 await click("correct");await page.fill('[name=amount]',"2");await submit();
 assert.equal(await page.evaluate(()=>doc.x),680);
 assert.ok(await page.evaluate(()=>!JSON.parse(trip.trip).state.partial));
 assert.equal(await page.evaluate(()=>JSON.parse(settings.private).progress["escann.abc"].state.partial.done),2);
 await page.evaluate(()=>move(760));
 assert.match(await page.locator(".hx-report").last().innerText(),/2 ◆/);
 await page.evaluate(()=>{
   const a=doc.actor;
   const b={type:"character",id:"b",name:"Талион",movement:{speeds:{land:{value:20}}},abilities:{con:{mod:3}}};
   const horse={id:"horse",name:"Искра",type:"npc",movement:{speeds:{land:{value:40}}}};
   const stolen={...horse,id:"enemy",name:"Чужой конь"};
   const cart={id:"cart",name:"Повозка",type:"vehicle",system:{movement:{speeds:{drive:{value:25}}}}};
   game.actors.push(b,horse,stolen,cart);
   game.actors.get=id=>game.actors.find(a=>a.id===id);
   for(const c of game.actors){
     c.testUserPermission=u=>u.id==="pc"&&[a,horse,cart].includes(c);
     c.items=new Map();
     c.hasCondition=s=>c.condition===s;
     c.increaseCondition=async slug=>{
       c.condition=slug;
       const item={id:c.id+"fat",slug,type:"condition",delete:async()=>{c.condition=null;c.items.clear()}};
       c.items.set(item.id,item);return item;
     };
   }
   player.setFlag=async(m,k,v)=>{
     game.user=gm;
     try{await fire("updateUser",player,{flags:{[m]:{[k]:v}}},{},player.id)}
     finally{game.user=player}
   };
   doc.actor={type:"party",members:[a,b]};
   toggle();
 });
 await click("party");
 assert.match(await text("dialog[open]"),/20 фут/);
 await submit();
 assert.equal(await page.evaluate(()=>JSON.parse(trip.trip).profile.fallback),20);
 await click("close");
 await page.evaluate(async()=>{await move(840,"api");delete token._plannedMovement});
 assert.equal(await page.evaluate(()=>messages.length),2);
 await page.evaluate(async()=>{
   window.section=async(id,x,extra={},op={})=>{
     const origin={x:doc.x,y:doc.y},destination={x,y:doc.y};
     const m={origin,destination,id,method:"dragging",passed:{waypoints:[destination]},...extra};
     doc.x=x;await fire("moveToken",doc,m,op,player);
   };
   let done;
   const finished=new Promise(resolve=>done=resolve);
   await section("r1",920,{pending:{waypoints:[{x:1000,y:248}]},finished});
   if(messages.length!==2)throw Error("premature partial report");
   await section("r2",1000,{chain:["r1"]});done(true);
 });
 assert.equal(await page.evaluate(()=>messages.length),3);
 assert.match(await page.locator(".hx-report").last().innerText(),/24 миль · 2 ◆/);
 await page.evaluate(async()=>{
   await section("r3",1080,{chain:["r1","r2"]});
 });
 assert.equal(await page.evaluate(()=>messages.length),3);
 assert.match(await page.locator(".hx-report").last().innerText(),/36 миль · 3 ◆/);
 await page.evaluate(async()=>{
   await section("s1",1000,{pending:{waypoints:[{x:920,y:248}]},finished:Promise.resolve(false)});
 });
 await page.waitForFunction(()=>messages.length===4);
 assert.match(await page.locator(".hx-report").last().innerText(),/12 миль · 1 ◆/);
 await page.evaluate(async()=>{await move(920);await move(840)});
 assert.equal(await page.evaluate(()=>messages.length),6);
 await page.keyboard.down("Control");
 for(const [id,x] of [["c1",920],["c2",1000]]){
   await page.mouse.move(x-40,288);await page.mouse.down();
   await page.evaluate(async({id,x})=>{
     const op={};await fire("preMoveToken",doc,{id,method:"dragging"},op);await section(id,x,{},op);
   },{id,x});
   await page.mouse.up();
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 }
 await page.keyboard.up("Control");
 assert.equal(await page.evaluate(()=>messages.length),7);
 assert.match(await page.locator(".hx-report").last().innerText(),/24 миль · 2 ◆/);
 await page.locator("[data-hx=correct]").last().click();await page.fill('[name=amount]',"0");await submit();
 assert.equal(await page.evaluate(()=>doc.x),840);
 // Foundry can dispatch individual operations after releasing Ctrl.
 await page.keyboard.down("Control");await page.mouse.move(880,288);await page.mouse.down();
 await page.evaluate(()=>{
   token._plannedMovement={gm:{foundPath:[840,920,1000,920].map(x=>({x,y:248}))}};
   fire("refreshToken",token);
 });
 await page.waitForFunction(()=>document.querySelector(".hx-tip")?.textContent.includes("36 миль"));
 await page.mouse.up();await page.keyboard.up("Control");
 await page.evaluate(()=>{delete token._plannedMovement;fire("refreshToken",token)});
 await page.waitForSelector(".hx-tip",{state:"detached"});
 await page.evaluate(async()=>{
   for(const [id,x] of [["p1",920],["p2",1000],["p3",920]]){
     const op={},origin={x:doc.x,y:doc.y},destination={x,y:doc.y};
     await fire("preMoveToken",doc,{id,origin,destination,method:"dragging"},op);
     await section(id,x,{},op);
   }
 });
 assert.equal(await page.evaluate(()=>messages.length),8);
 assert.match(await page.locator(".hx-report").last().innerText(),/36 миль · 3 ◆/);
 await page.evaluate(()=>move(840));
 assert.equal(await page.evaluate(()=>messages.length),9);
 // Player chooses a personal mount. The other member walks at 20 ft.
 await page.evaluate(()=>{game.user=player;return controls.tokens.tools["pf2e-hexploration-travel"].onChange()});
 assert.equal(await page.locator(".hx-rider").count(),1);
 await page.selectOption("[name=mode0]","mount");
 assert.deepEqual(await page.locator("[name=carrier0] option").allTextContents(),["Искра · 40 фут."]);
 await page.check("[name=forced]");await submit();
 await page.waitForFunction(()=>JSON.parse(trip.trip).profile.rides?.a?.id==="horse");
 await page.evaluate(()=>{game.user=gm});
 await page.evaluate(()=>move(920));
 assert.equal(await page.evaluate(()=>JSON.parse(settings.private).fractions.horse),30);
 await page.evaluate(()=>move(1000));
 assert.equal(await page.evaluate(()=>JSON.parse(settings.private).march.horse),1);
 await page.evaluate(()=>move(1400));
 assert.equal(await page.evaluate(()=>doc.x),1160);
 assert.match(await page.locator(".hx-report").last().innerText(),/Искра · дней сверх лимита 1/);
 assert.equal(await page.evaluate(()=>game.actors.get("horse").condition),"fatigued");
 assert.ok(await page.evaluate(()=>!game.actors.get("a").condition&&!game.actors.get("b").condition));
 assert.equal(await page.evaluate(()=>JSON.parse(trip.trip).profile.forced),false);
 await page.evaluate(()=>{game.user=player;travel()});
 await page.check("[name=forced]");await submit();
 await page.waitForFunction(()=>JSON.parse(trip.trip).profile.forced);
 await page.evaluate(()=>{game.user=gm;return move(1560)});
 assert.equal(await page.evaluate(()=>doc.x),1320);
 assert.match(await page.locator(".hx-report").last().innerText(),/Искра · дней сверх лимита 2/);
 await page.evaluate(()=>travel());await click("rest");
 await page.waitForFunction(()=>!game.actors.get("horse").condition);
 await page.evaluate(()=>{game.user=player;travel()});
 await page.selectOption("[name=mode0]","wagon");
 await page.check("[name=forced]");await submit();
 await page.waitForFunction(()=>JSON.parse(trip.trip).profile.rides.a.id==="cart");
 await page.evaluate(()=>{game.user=gm;return move(2120)});
 assert.equal(await page.evaluate(()=>doc.x),1960);
 assert.equal(await page.evaluate(()=>game.actors.get("b").condition),"fatigued");
 assert.equal(await page.evaluate(()=>JSON.parse(settings.private).march.a),0);
 await page.locator("[data-hx=correct]").last().click();await page.fill('[name=amount]',"0");await submit();
 assert.ok(await page.evaluate(()=>!game.actors.get("b").condition));
 assert.equal(await page.evaluate(()=>doc.x),1320);
 await page.evaluate(async()=>{
   const {changeProfile}=await import("/scripts/journey.js");
   for(const [member,id] of [["a","enemy"],["b","horse"]]){
     let denied=false;
     try{changeProfile(doc,player,{changes:[{member,mode:"mount",id}]})}catch{denied=true}
     if(!denied)throw Error("Ownership check failed");
   }
   const data=JSON.parse(flags.map);
   data.tiles["4,21"]="mountain";data.tiles["4,22"]="mountain";
   flags.map=JSON.stringify(data);
   game.user=player;travel();
 });
 await page.check("[name=forced]");await submit();
 await page.waitForFunction(()=>JSON.parse(trip.trip).profile.forced);
 const veto=await page.evaluate(async()=>{
   const origin={x:doc.x,y:doc.y};
   doc.move=async(path,op)=>{
     window.sent=path;
     game.user=gm;
     const destination=path.at(-1);doc.x=destination.x;
     await fire("moveToken",doc,{origin,destination,method:op.method,passed:{waypoints:path}},op,player);
   };
   return (await fire("preMoveToken",doc,{origin,destination:{x:2200,y:248},method:"dragging"},{})).includes(false);
 });
 assert.equal(veto,true);
 await page.waitForFunction(()=>JSON.parse(trip.trip).state.partial?.done===2);
 assert.equal(await page.evaluate(()=>sent.at(-1).x),1720);
 assert.equal(await page.evaluate(()=>JSON.parse(trip.trip).state.partial.total),3);
 assert.match(await page.locator(".hx-report").last().innerText(),/8 ◆/);
 await page.evaluate(()=>move(1800));
 assert.match(await page.locator(".hx-report").last().innerText(),/2 ◆/);
 await page.evaluate(()=>fire("canvasTearDown"));
 assert.deepEqual(faults,[]);
 console.log("Browser simulation OK: pan, river, bridge, road, plans, Ctrl ruler, drag, hidden report, correction, march, grouped and interrupted moves");
}finally{await browser.close()}
