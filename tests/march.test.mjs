import test from "node:test";
import assert from "node:assert/strict";
import {marchPlan,rest,commitMarch} from "../scripts/march.js";
import {travelers,pace,limit} from "../scripts/core.js";
const hero=(id,n=1)=>({id,name:id,limit:n,days:0,fraction:0});
test("A safe day never applies fatigue. Only the first over-limit day ends the trip",()=>{
  const roster=[hero("A"),hero("B",3)];
  assert.deepEqual(marchPlan(roster,2,2).stops,[]);
  const result=marchPlan(roster,20,2);
  assert.equal(result.used,4);
  assert.deepEqual(result.stops.map(x=>[x.name,x.over]),[["A",1]]);
  const next=marchPlan(result.people,8,2);
  assert.equal(next.used,2);
  assert.equal(next.stops[0].over,2);
  assert.deepEqual(marchPlan(next.people,2,2).stops.map(x=>x.over),[3,1]);
});
test("No rounding drift at 1–5 activities per day. Negative Constitution still gets one day",()=>{
  assert.equal(limit({abilities:{con:{mod:-2}}}),1);
  for(const daily of [1,2,3,4,5]){
    let roster=[hero("A")];
    for(let i=1;i<=daily*2;i++){
      const result=marchPlan(roster,1,daily);roster=result.people;
      assert.equal(result.stops.length,Number(i===daily*2));
      assert.equal(roster[0].days,Math.floor(i/daily));
    }
  }
});
test("Riders and passengers use their carrier speed. Only the mount and walkers expend effort",()=>{
  const a={id:"a"},b={id:"b"},c={id:"c",system:{attributes:{speed:{total:30}}}};
  const horse={id:"horse",type:"npc",movement:{speeds:{land:{value:40}}}};
  const cart={id:"cart",type:"vehicle",system:{details:{speed:"25 feet"}}};
  const get=id=>({horse,cart})[id],party={type:"party",members:[a,b,c,horse]};
  const p={rides:{a:{mode:"mount",id:"horse"},b:{mode:"wagon",id:"cart"}},forced:true};
  assert.deepEqual(travelers(party,p,get).map(t=>t.walker?.id),["horse",undefined,"c"]);
  assert.equal(pace(party,p,get).speed,25);
  assert.equal(marchPlan([],13,3).used,13);
});
test("Rest preserves fatigue from another source and invalidates earlier march corrections",async()=>{
  let raw="{}";
  const a={id:"a",hasCondition:()=>true,increaseCondition:()=>assert.fail("Duplicate condition")};
  globalThis.game={user:{isGM:true},settings:{get:()=>raw,set:(m,k,s)=>raw=s}};
  try{
    const doc={actor:a},plan=marchPlan([hero("a")],4,2);
    await commitMarch(doc,plan,"old");
    assert.equal(JSON.parse(raw).fatigue.a,null);
    await rest(doc,[a]);
    assert.equal(JSON.parse(raw).march.a,0);
    await assert.rejects(commitMarch(doc,plan,"old",true),/отдыхали/);
  }finally{delete globalThis.game}
});
