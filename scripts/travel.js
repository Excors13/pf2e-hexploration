// The activity duration stays fixed on a forced march. Only the day gets longer.
export function travelTime(activities,speed,forced=false){
  if(!Number.isFinite(speed)||speed<=0||!Number.isFinite(activities)||activities<0)
    throw new RangeError('Проверьте скорость и число активностей');
  const normal=speed<15?0.5:speed<30?1:speed<45?2:speed<60?3:4;
  const perDay=forced?normal+Math.min(1,normal):normal;
  const minutesPerActivity=480/normal;
  const walkingMinutes=Math.round(activities*minutesPerActivity);
  const fullDays=Math.floor(walkingMinutes/(perDay*minutesPerActivity));
  const remainderMinutes=walkingMinutes-fullDays*perDay*minutesPerActivity;
  const overnights=Math.max(0,Math.ceil(activities/perDay)-1);
  const elapsedMinutes=walkingMinutes+overnights*(1440-perDay*minutesPerActivity);
  return {perDay,minutesPerActivity,walkingMinutes,fullDays,remainderMinutes,elapsedMinutes};
}

// Each visit may have a different approach, even if it is the same hex.
// River time is never reduced by a road or capped at the mountain cost.
export function planTravel(map,visits,{start,finish=null,speed,forced=false,defaultTerrain=1}){
  const route=visits.map(v=>v.hex);
  const plan=map.plan(route,start,finish);
  if(plan.status!=='ok')return plan;
  const extras=Array(visits.length).fill(0);
  for(const event of plan.events) extras[event.at]+=event.activities;
  const steps=visits.map(({hex,terrain=defaultTerrain,road=false,extra=0},i)=>{
    const land=i===0?0:Math.max(1,Math.max(1,terrain-Number(road))+extra);
    return {hex,land,river:extras[i],activities:land+extras[i]};
  });
  const activities=steps.reduce((n,step)=>n+step.activities,0);
  return {...plan,steps,activities,time:travelTime(activities,speed,forced)};
}
