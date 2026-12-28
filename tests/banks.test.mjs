import test from 'node:test';
import assert from 'node:assert/strict';
import {compileBanks} from '../scripts/banks.js';
import {planTravel,travelTime} from '../scripts/travel.js';
function hex(x,y){
 return [[-10,-6],[0,-12],[10,-6],[10,6],[0,12],[-10,6]].map(([u,v])=>[x+u,y+v]);
}
const hexes={L:hex(-20,0),C:hex(0,0),R:hex(20,0),SW:hex(-10,18),NW:hex(-10,-18)};
const west=[-20,0], river={id:'bend',points:[[0,-50],[0,-6],[-4,-3],[3,4],[0,6],[0,50]]};
const region=options=>compileBanks({hexes,rivers:[river],...options});
test('Following a winding bank is free even when the centre line hits water',()=>{
 const trip=region().plan(['SW','C','NW'],[-10,18]);
 assert.deepEqual(trip.events,[]);
 assert.equal(trip.status,'ok');
});
test('Stop inside the hex, restore the bank and travel in either direction',()=>{
 const stop=region().plan(['L','C'],west).stop;
 assert.equal(stop.hex,'C');
 const map=region({hexes:{C:hexes.C,R:hexes.R}});
 assert.equal(map.plan(['C','R'],stop.point).riverActivities,1);
 assert.equal(region().plan(['C','L'],stop.point).riverActivities,0);
});
test('Crossing a winding river adds one activity and reaches the opposite bank',()=>{
 const map=region(), p=map.plan(['L','C','R'],west);
 assert.equal(p.status,'ok');
 assert.equal(p.events.length,1);
 assert.equal(p.riverActivities,1);
 assert.equal(p.stop.hex,'R');
 assert.equal(map.plan(['R','C','L'],p.stop.point).riverActivities,1);
});
test('A bridge is optional. It can be crossed without leaving the hex',()=>{
 const map=region({crossings:[{kind:'bridge',river:'bend',point:[-4,-3]}]});
 assert.deepEqual(map.plan(['L','C'],west).events,[]);
 const p=map.plan(['C'],[-7,1],[7,1]);
 assert.equal(p.status,'ok');
 assert.deepEqual(p.events.map(x=>x.mode),['bridge']);
 assert.equal(map.plan(['L','C','R'],west).riverActivities,0);
});
test('A river exactly on an edge counts once, and the crossing works both ways',()=>{
 const map=region({rivers:[{id:'seam',points:[[10,-30],[10,30]]}]});
 for(const [a,b,x] of [['C','R',0],['R','C',20]]){
  const p=map.plan([a,b],[x,0]);
  assert.equal(p.riverActivities,1);assert.equal(p.events.length,1);
  assert.equal(p.stop.hex,b);
  assert.equal(p.events[0].at,1);
 }
});
test('Lake contour permits a shore path but cannot be crossed on foot',()=>{
 const map=region({rivers:[],lakes:[[[-3,-30],[3,-30],[3,30],[-3,30]]]});
 assert.equal(map.plan(['SW','C','NW'],[-10,18]).status,'ok');
 assert.equal(map.plan(['L','C','R'],west).status,'no-land');
});
test('A small lake with land on both sides can be walked around',()=>{
 const map=region({rivers:[],lakes:[[[-3,-3],[3,-3],[3,3],[-3,3]]]});
 assert.equal(map.plan(['L','C','R'],west).status,'ok');
});
test('Confluence and multiple branches keep separate banks',()=>{
 const map=region({rivers:[{id:'main',points:[[0,-80],[0,80]]},{id:'fork',points:[[-30,0],[0,0]]}]});
 assert.equal(map.plan(['C'],[-5,4],[-5,-4]).riverActivities,1);
 assert.equal(map.plan(['C'],[5,4],[5,-4]).riverActivities,0);
});
test('Dry route stays inside the chosen hex sequence',()=>{
 const map=region({rivers:[]});
 assert.equal(map.plan(['L','R'],west).status,'no-land');
 assert.equal(map.plan(['L','C','R'],west).status,'ok');
});
test('Only a bridge on the correct river cancels the extra activity',()=>{
 const p=region({crossings:[{kind:'ford',river:'bend',point:[-2,-4.5],minutes:45}]}).plan(['L','C','R'],west);
 assert.equal(p.riverActivities,1);
 assert.equal(region({crossings:[{kind:'bridge',river:'other',point:[-2,-4.5]}]}).plan(['L','C','R'],west).riverActivities,1);
});
test('Subsist uses one modifier only for reachable water, without duplicating bends',()=>{
 const map=region({rivers:[river,{id:'fish',points:[[6,-30],[6,30]]}]});
 const mods={'river:bend':-1,'river:fish':-3};
 assert.equal(map.subsist('C',[-8,2],15,mods).dc,14);
 assert.equal(map.subsist('C',[5,2],15,mods).dc,12);
 assert.equal(map.subsist('L',west,15,mods).dc,15);
});
test('A lake has no default modifier, and a GM may configure a shoreline bonus',()=>{
 const map=region({rivers:[],lakes:[[[-3,-3],[3,-3],[3,3],[-3,3]]]});
 assert.equal(map.subsist('C',[-7,1],15).dc,15);
 assert.equal(map.subsist('C',[-7,1],15,{'lake:0':-2}).dc,13);
});
const walk=(map,terrain,road=false)=>planTravel(map,
 [{hex:'L'},{hex:'C',terrain,road},{hex:'R'}],{start:west,speed:30});
test('Forest crossing and plain take four activities. A bridge saves one',()=>{
 const trip=walk(region(),2);
 assert.deepEqual(trip.steps.map(s=>s.activities),[0,3,1]);
 assert.equal(trip.activities,4);
 assert.equal(trip.time.walkingMinutes,960);
 assert.equal(trip.time.fullDays,2);
 assert.equal(trip.time.elapsedMinutes,1920);
 const bridge=region({crossings:[{kind:'bridge',river:'bend',point:[-4,-3]}]});
 const easy=walk(bridge,2);
 assert.equal(easy.activities,3);
 assert.equal(easy.time.remainderMinutes,240);
 assert.equal(walk(bridge,2,true).activities,2);
});
test('Road discount applies to terrain only. Mountains plus river cost four',()=>{
 assert.equal(walk(region(),1,true).steps[1].activities,2);
 assert.equal(walk(region(),2,true).steps[1].activities,2);
 assert.equal(walk(region(),3).steps[1].activities,4);
});
test('Changing banks after camping charges the crossing but not terrain again',()=>{
 const stay=planTravel(region(),[{hex:'C',terrain:2}],{start:[-7,1],speed:25});
 assert.equal(stay.activities,0);
 const across=planTravel(region(),[{hex:'C',terrain:2}],{start:stay.stop.point,finish:[7,1],speed:25});
 assert.equal(across.activities,1);
 assert.equal(across.time.walkingMinutes,480);
 const leave=planTravel(region(),[{hex:'C'},{hex:'R'}],{start:across.stop.point,speed:25});
 assert.equal(leave.activities,1);
});
test('Two forced crossings on a round trip are counted separately',()=>{
 const trip=planTravel(region(),['L','C','R','C','L'].map(hex=>({hex})),{start:west,speed:45});
 assert.equal(trip.riverActivities,2);
 assert.deepEqual(trip.steps.map(s=>s.river),[0,1,0,1,0]);
 assert.equal(trip.activities,6);
});
test('Each required crossing counts even if two rivers share a hex',()=>{
 const map=region({rivers:[river,{id:'east',points:[[6,-30],[6,30]]}]});
 assert.equal(walk(map,1).steps[1].river,2);
});
test('A lake blocking the way cannot be crossed for one extra activity',()=>{
 const map=region({rivers:[],lakes:[[[-3,-30],[3,-30],[3,30],[-3,30]]]});
 assert.deepEqual(walk(map,2),{status:'no-land',at:2});
});
test('Marching longer never discounts a crossing or adds another search delay',()=>{
 for(const [speed,minutes] of [[10,960],[15,480],[25,480],[30,240],[45,160],[60,120]]){
  assert.equal(travelTime(1,speed).walkingMinutes,minutes);
  assert.equal(travelTime(1,speed,true).walkingMinutes,minutes);
 }
 assert.equal(travelTime(3,30,true).fullDays,1);
 assert.equal(travelTime(3,30,true).elapsedMinutes,720);
});


