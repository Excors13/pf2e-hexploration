import test from "node:test";
import assert from "node:assert/strict";
import {defaults,validate,routeOf,calculate,progressAt,field,splitMap,pace,limit,span,hexagonal} from "../scripts/core.js";
import {travelTime} from "../scripts/travel.js";
const grid={
 getCenterPoint:({i,j})=>({x:j*20+10*(i&1),y:i*18}),
 getOffset:({x,y})=>({i:Math.round(y/18),j:Math.round((x-10*(Math.round(y/18)&1))/20)}),
 getVertices(pos){
   const {x,y}=this.getCenterPoint(pos);
   return [[-10,-6],[0,-12],[10,-6],[10,6],[0,12],[-10,6]].map(([u,v])=>({x:x+u,y:y+v}));
 },
 getDirectPath:([{i,j},b])=>Array.from({length:Math.abs(j-b.j)+1},(_,n)=>({i,j:j+n*Math.sign(b.j-j)}))
};
const walk={speed:30,mode:"land"};
const path=["0,0","0,1","0,2"];
const trip=(data,ids=path,state)=>calculate(grid,data,ids,walk,state);
const zone={name:"Проклятие",id:"curse",hidden:true,cells:["0,1"],mods:{food:2},fixed:{find:25},travel:1,recon:1};
test("Scene defaults, validation and grid types",()=>{
 const d=validate(defaults());assert.equal(d.enabled,false);assert.equal(d.miles,12);
 for(const type of [2,3,4,5])assert.ok(hexagonal({grid:{type}}));
 assert.equal(hexagonal({grid:{type:1}}),false);
 for(const bad of [{version:2},{miles:-1},{tiles:{"0,1":"unknown"}},{roads:["0,0|a"]},{zones:[{...zone,id:"constructor"}]}])
   assert.throws(()=>validate({...d,...bad}));
});
test("Slowest PF2e member including added companions, exceptions, old and new speeds",()=>{
 const a={id:"A",movement:{speeds:{land:{value:40}}},abilities:{con:{mod:2}}};
 const b={id:"B",system:{attributes:{speed:{total:25,value:30}}}};
 const c={id:"C",system:{movement:{speeds:{land:{value:10}}}}};
 const group={type:"party",members:[a,b]};
 assert.equal(pace(group).speed,25);assert.equal(pace(group,{exclude:["B"]}).speed,40);
 assert.equal(pace(group,{extra:["C"]},()=>c).speed,10);
 assert.equal(pace(a,{mode:"mount",mount:"B"},()=>b).speed,25);
 assert.equal(limit(a),2);assert.equal(limit(b),1);
 assert.throws(()=>pace({type:"party",members:[]}));
});
test("Direct path keeps intermediate stops and backtracking but removes adjacent duplicates",()=>{
 const ids=routeOf(grid,[0,0,40,20,20].map(x=>({x,y:0})));
 assert.deepEqual(ids,[...path,"0,1"]);
 const d=defaults();d.miles=6;d.tiles={"0,0":"mountain","0,1":"forest"};
 assert.equal(trip(d,ids).activities,5);assert.equal(trip(d,ids).miles,18);
 assert.equal(trip(d,path,null).activities,3);
});
test("Hidden modifier stripped for players, road bonus directional by edge, fixed DC and override",()=>{
 const d=defaults();d.tiles["0,1"]="forest";d.roads=["0,0|0,1"];d.zones=[structuredClone(zone)];
 const {shared}=splitMap(validate(d));
 assert.equal(trip(shared).activities,2);assert.equal(trip(d).activities,3);
 assert.equal(trip(shared,[...path].reverse()).activities,3);
 assert.equal(JSON.stringify(shared).includes(zone.name),false);
 d.zones[0].noRoad=true;assert.equal(trip(d).activities,4);
 const get=id=>field(d,"0,1").dcs.find(c=>c.id===id).dc;
 assert.equal(get("food"),17);assert.equal(get("find"),25);
 d.overrides["0,1"]={food:24};assert.equal(get("food"),24);
});
test("Two activities out of three, then proceed, turn around or interrupt the return",()=>{
 const d=defaults();d.tiles["0,1"]="mountain";
 const result=trip(d),progress=progressAt(result.steps,2);
 assert.equal(progress.index,1);
 const state={hex:"0,1",partial:progress.partial};
 assert.equal(trip(d,path.slice(1),state).activities,2);
 const back=trip(d,["0,1","0,0"],state);
 assert.equal(back.activities,2);
 assert.equal(progressAt(back.steps,1,state).partial.done,1);
 assert.deepEqual(progressAt(result.steps,3),{index:1});
});
test("Bank persists between separate trips and a real bridge cancels exactly one charge",()=>{
 const d=defaults();d.rivers=[{name:"Река",id:"stream",points:[[18,-100],[18,100]],food:-2}];
 const stay=trip(d,path.slice(0,2));
 assert.equal(stay.activities,1);
 assert.equal(trip(d,path.slice(1),stay.stop).activities,2);
 assert.equal(trip(d,["0,1","0,0"],stay.stop).activities,1);
 d.bridges.push({river:"stream",point:[18,1]});assert.equal(trip(validate(d)).activities,2);
});
test("Water blocks walking and respects upstream movement or flight",()=>{
 const d=defaults();d.tiles["0,1"]="water";assert.equal(trip(d).status,"no-land");
 assert.equal(calculate(grid,d,path,{...walk,mode:"boat",upstream:2}).activities,4);
 assert.equal(calculate(grid,d,path,{...walk,mode:"fly"}).activities,2);
});
test("Stopping on the exit bank never charges for the same crossing twice",()=>{
 const d=defaults();d.rivers=[{name:"Река",id:"stream",points:[[18,-100],[18,100]],food:0}];
 const route=trip(d),s=route.steps[1],after=path.slice(1);
 assert.equal(s.activities,2);
 assert.equal(trip(d,after,{hex:s.hex,point:s.bank}).activities,1);
 const interrupted=progressAt(route.steps,1);
 assert.equal(trip(d,after,{hex:s.hex,point:s.bank,partial:interrupted.partial}).activities,2);
});
test("Hours, slow speeds and complete days",()=>{
 assert.equal(span(travelTime(5,30)),"2 д. 4 ч");
 assert.equal(span(travelTime(1,45)),"2 ч 40 мин");
 assert.equal(span(travelTime(1,10)),"2 д.");
 assert.equal(span(travelTime(1,10,true)),"1 д.");
 assert.equal(travelTime(1,10,true).walkingMinutes,960);
});
