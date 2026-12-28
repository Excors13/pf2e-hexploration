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
    canvas:{grid,ready:true,scene,tokens,activeLayer:tokens,stage:{scale:{x:1}},dimensions:{sceneRect:{contains:()=>true}},clientCoordinatesFromCanvas:p=>p,canvasCoordinatesFromClient:p=>p},
    game:{user:gm,users:{activeGM:gm},actors:Object.assign([actor],{get:()=>actor}),scenes:new Map([[scene.id,scene]]),
      keybindings:{register:(m,k,v)=>window.toggle=v.onDown},
      settings:{register:(m,k,v)=>settings[k]=v.default,get:(m,k)=>settings[k],set:async(m,k,v)=>settings[k]=v}},
    messages:[],ChatMessage:{async create(p){messages.push(p);const el=document.createElement("article");el.innerHTML=p.content;
      document.querySelector("#chat").append(el);await fire("renderChatMessageHTML",{getFlag:(m,k)=>p.flags[m][k]},el)}}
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
 await page.click(".hx-config");
 await page.check('[name=enabled]');await submit();
 await page.evaluate(()=>controls.tokens.tools["pf2e-hexploration"].onChange());
 await page.selectOption(".hx-terrain select","forest");
 await page.mouse.click(720,288);
 await click("zone");await click("newzone");await page.fill('[name=title]',"Проклятие");await submit();
 await page.mouse.click(720,288);
 await click("river");await page.mouse.click(900,170);await page.mouse.click(910,410);await click("finish");await submit();
 await click("bridge");await page.mouse.click(905,290);await click("save");
 const map=await page.evaluate(()=>JSON.parse(flags.map));
 assert.equal(map.tiles["4,9"],"forest");assert.equal(map.zones.length,0);
 assert.equal(map.rivers.length,1);assert.equal(map.bridges.length,1);
 assert.ok(await page.evaluate(()=>settings.private.includes("Проклятие")));
 await click("plan");await page.mouse.click(800,288);
 await page.waitForFunction(()=>document.querySelector("[data-route]").textContent.includes("4 ◆"));
 await click("close");
 await page.evaluate(()=>{game.user=player;toggle()});
 assert.equal(await page.locator('[data-hx=paint]').count(),0);
 await page.mouse.click(800,288);
 await page.waitForFunction(()=>document.querySelector("[data-route]").textContent.includes("3 ◆"));
 await click("close");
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
   a.hasCondition=s=>a.condition===s;a.increaseCondition=async s=>{a.condition=s};
   const b={type:"character",id:"b",name:"Талион",movement:{speeds:{land:{value:20}}},abilities:{con:{mod:3}}};
   doc.actor={type:"party",members:[a,b]};
   toggle();
 });
 await click("party");
 assert.match(await text("dialog[open]"),/20 фут/);
 await page.check('[name=forced]');await submit();
 assert.equal(await page.evaluate(()=>JSON.parse(trip.trip).profile.fallback),20);
 await click("party");await click("day");
 await page.waitForFunction(()=>JSON.parse(settings.private).march?.a===1);
 await page.click('dialog[open] [data-hx=day]');
 await page.waitForFunction(()=>doc.actor.members[0].condition==="fatigued");
 assert.equal(await page.evaluate(()=>JSON.parse(trip.trip).profile.forced),false);
 await page.click('dialog[open] [data-hx=reset]');
 await page.waitForFunction(()=>JSON.parse(settings.private).march.a===0);
 await page.click('dialog[open] [data-hx=close]');
 await click("close");
 await page.evaluate(async()=>{await move(840,"api");await fire("canvasTearDown")});
 assert.equal(await page.evaluate(()=>messages.length),2);
 assert.deepEqual(faults,[]);
 console.log("Browser simulation OK: scene, paint, river, bridge, GM and player planning, drag, hidden report, correction, continuation, party, march, fatigue and rest");
}finally{await browser.close()}
