import {defaults,validate,ID,field,banks,modes,roster,pace,limit,tired,cell,speedOf} from "./core.js";
import {uid,lookup,readTrip,actualState,updateTrip,draftFor,saveMap,exportMap,importMap,notify,safely,localData,writeLocal} from "./store.js";

export const esc=x=>String(x??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
export const opt=(items,current)=>items.map(([v,label])=>`<option value="${esc(v)}" ${String(v)===String(current)?"selected":""}>${esc(label)}</option>`).join("");
const choices=items=>items.map(x=>[x.id,x.name]);
export const select=(name,title,items,current)=>`<label>${esc(title)}<select name="${name}">${opt(items,current)}</select></label>`;
export const input=(key,title,val,attrs="")=>`<label>${esc(title)}<input name="${key}" value="${esc(val)}" ${attrs}></label>`;
export const num=(key,title,val,min=1,max=100,optional=false)=>input(key,title,val,`type="number" min="${min}" max="${max}" ${optional?'placeholder="Авто"':'required'}`);
export const check=(key,title,v)=>`<label class="hx-check"><input type="checkbox" name="${key}" ${v?"checked":""}> ${esc(title)}</label>`;
export const button=(key,title,icon="")=>`<button type="button" data-hx="${key}">${icon?`<i class="fa-solid fa-${icon}"></i> `:""}${esc(title)}</button>`;
export const row=(...values)=>'<div class="hx-row">'+values.join("")+'</div>';
export const note=text=>'<p class="hx-note">'+esc(text)+'</p>';
export const bind=(root,k,fn)=>root.querySelector('[data-hx="'+k+'"]')?.addEventListener("click",safely(fn));
export function dialog(title,body,save,label="Сохранить"){
  const dlg=document.createElement("dialog");
  dlg.className="hx-ui hx-dialog";dlg.setAttribute("aria-label",title);
  dlg.innerHTML=`<form><header><strong>${esc(title)}</strong>${button("close","Закрыть","xmark")}</header>
    <section>${body}</section><footer><span role="alert"></span>${save?`<button type="submit" class="hx-main">${esc(label)}</button>`:""}</footer></form>`;
  document.body.append(dlg);
  const form=dlg.querySelector("form");
  dlg.addEventListener("close",()=>dlg.remove(),{once:true});
  bind(dlg,"close",()=>dlg.close());
  form.onsubmit=async e=>{
    e.preventDefault();if(!save||form.dataset.busy)return;
    const btn=form.querySelector('[type="submit"]');btn.disabled=true;form.dataset.busy="true";
    try{if(await save(new FormData(form),dlg)!==false)dlg.close()}
    catch(err){dlg.querySelector('[role="alert"]').textContent=err.message;console.error(ID,err)}
    finally{btn.disabled=false;delete form.dataset.busy}
  };
  dlg.showModal();return dlg;
}
const optional=(fd,prefix,data)=>Object.fromEntries(data.filter(c=>fd.get(prefix+c.id)!=="").map(c=>[c.id,+fd.get(prefix+c.id)]));
const skills=[["survival","Выживание"],["perception","Восприятие"],["crafting","Ремесло"],["nature","Природа"],["athletics","Атлетика"],["arcana","Аркана"],["medicine","Медицина"],["religion","Религия"],["occultism","Оккультизм"],["society","Общество"],["stealth","Скрытность"],["acrobatics","Акробатика"],["diplomacy","Дипломатия"],["deception","Обман"],["intimidation","Запугивание"],["performance","Выступление"],["thievery","Воровство"]];
function editCheck(data,c,refresh){
  dialog("Проверка",input("title","Название",c?.name,'required maxlength="60"')+
    select("skill","Навык",skills,c?.skill)+num("mod","Изменение КС местности",c?.mod??0,-50,50)+check("secret","Тайная проверка",c?.secret),
    fd=>{
      const item={id:c?.id||uid(),name:fd.get("title").trim(),skill:fd.get("skill"),mod:+fd.get("mod"),secret:fd.has("secret")};
      if(!item.name)throw Error("Укажите название");
      if(c)Object.assign(c,item);else data.checks.push(item);refresh();
    });
}
function editKind(d,k,refresh){
  dialog("Местность",input("name","Название",k.name,'required maxlength="50"')+
    row(num("cost","Путь, акт.",k.cost,1,20),num("recon","Исследование",k.recon,1,20),num("dc","Базовая КС",k.dc))+
    input("color","Цвет кисти",k.color,'type="color"')+'<h3>Собственные КС</h3>'+
    d.checks.map(c=>num(c.id,c.name,k.dcs[c.id],1,100,true)).join(""),fd=>{
      Object.assign(k,{name:fd.get("name"),cost:+fd.get("cost"),recon:+fd.get("recon"),dc:+fd.get("dc"),color:fd.get("color"),dcs:optional(fd,"",d.checks)});
      refresh();
    });
}
export function editZone(d,z,refresh){
  const item=z??{id:uid(),name:"",hidden:true,travel:1,recon:0,mods:{},fixed:{},cells:[]};
  const dlg=dialog("Особые условия",input("title","Название",item.name,'required maxlength="60"')+
    row(num("travel","Путь ±",item.travel,-20,20),num("recon","Исследование ±",item.recon,-20,20))+
    check("noRoad","Дороги не облегчают путь",item.noRoad)+check("hidden","Скрыть от игроков",item.hidden)+
    note("Скрытые условия хранятся у этого ведущего. На гекс можно нанести несколько условий.")+
    d.checks.map(c=>row('<span>'+esc(c.name)+'</span>',num("f"+c.id,"КС",item.fixed[c.id],1,100,true),num("m"+c.id,"±",item.mods[c.id],-50,50,true))).join("")+
    (z?button("delete","Удалить условие со всех гексов"):""),fd=>{
      Object.assign(item,{name:fd.get("title"),hidden:fd.has("hidden"),noRoad:fd.has("noRoad"),
        travel:+fd.get("travel"),recon:+fd.get("recon"),fixed:optional(fd,"f",d.checks),mods:optional(fd,"m",d.checks)});
      if(!z)d.zones.push(item);refresh(item);
    });
  bind(dlg,"delete",()=>{if(confirm("Удалить условие вместе с его разметкой?")){d.zones=d.zones.filter(x=>x!==z);dlg.close();refresh()}});
}
export function sceneSettings(scene){
  if(!game.user.isGM)return;
  const draft=draftFor(scene),d=draft.data;
  const dlg=dialog("Гекследование · "+scene.name,
    check("enabled","Включить на этой сцене",d.enabled)+
    row(num("miles","Миль в гексе",d.miles,1,1000),select("base","Без разметки",choices(d.kinds),d.base))+
    note("Мили задают расстояние. Время определяется активностями. Разметка доступна на сцене по Shift + H.")+
    '<details><summary>Местность и КС</summary><div data-list="k"></div></details>'+
    '<details><summary>Проверки</summary><div data-list="c"></div></details>'+
    '<details><summary>Особые условия</summary><div data-list="z"></div></details>'+
    '<details><summary>Перенос разметки</summary>'+note("Экспорт включает секреты мастера. Для импорта нужна та же геометрия сетки. Изменения вступят в силу после сохранения.")+
    button("export","Экспорт JSON")+'<input type="file" accept=".json" name="file"></details>',async fd=>{
      sync(fd);await saveMap(scene,d,draft.before);notify("Настройки гекследования сохранены");
    });
  const sync=fd=>Object.assign(d,{enabled:fd.has("enabled"),base:fd.get("base"),miles:+fd.get("miles")});
  function refresh(){
    const base=dlg.querySelector('[name="base"]');base.innerHTML=opt(choices(d.kinds),base.value||d.base);
    for(const [name,list,fn] of [["k",d.kinds,editKind],["c",d.checks,editCheck],["z",d.zones,editZone]]){
      const host=dlg.querySelector('[data-list="'+name+'"]');
      host.replaceChildren();
      for(const item of list){
        const b=document.createElement("button");b.type="button";b.textContent=item.name+(item.cost?" · "+item.cost+" ◆ · КС "+item.dc:item.hidden?" · скрыто":"");
        b.onclick=()=>fn(d,item,refresh);host.append(b);
      }
      if(name!=="k"){
        const b=document.createElement("button");b.type="button";b.textContent=name==="c"?"+ Проверка":"+ Условие";
        b.onclick=()=>fn(d,null,refresh);host.append(b);
      }
    }
  }
  refresh();
  bind(dlg,"export",()=>{sync(new FormData(dlg.querySelector("form")));exportMap(validate(d))});
  dlg.querySelector('[name="file"]').onchange=safely(async e=>{
    if(!e.target.files[0])return;
    const data=await importMap(e.target.files[0]);
    for(const k of Object.keys(defaults()))d[k]=data[k];
    refresh();for(const k of ["miles","base"])dlg.querySelector('[name="'+k+'"]').value=d[k];
    dlg.querySelector('[name="enabled"]').checked=d.enabled;
  });
}

export function inspect(ctx,id,point,refresh){
  const {data:d}=ctx, f=field(d,id);
  const water=banks(canvas.grid,d,[id]);
  const dry=water?.dryPoint(id,point);
  const bonus=dry?water.subsist(id,dry,0,water.modifiers).modifier:0;
  const actors=game.actors.filter(a=>["character","npc"].includes(a.type)).sort((a,b)=>Number(b.hasPlayerOwner)-Number(a.hasPlayerOwner));
  const actorId=canvas.tokens.controlled[0]?.actor?.id;
  const dcs=f.dcs.map(c=>({...c,dc:Math.max(1,c.dc+(c.id==="food"&&d.overrides[id]?.food==null?bonus:0))}));
  const dlg=dialog(f.kind.name+" · "+id,
    row('<b>Путь '+Math.max(1,f.kind.cost+f.extra)+' ◆</b>','Исследование '+f.recon+' ◆')+
    note([f.zones.map(z=>z.name).join(", "),bonus?"Вода · КС пропитания "+bonus:""].filter(Boolean).join(" · "))+
    select("actor","Персонаж",choices(actors),actorId)+note("Кнопка броска использует текущую КС с учётом ручной поправки. Очистите поле для возврата к автоматической КС.")+
    dcs.map(c=>row(num(c.id,c.name,d.overrides[id]?.[c.id],1,100,true),button("roll"+c.id,"КС "+c.dc,"dice-d20"))).join("")+
    button("bank","Указать берег выбранного токена здесь","location-dot"),
    fd=>{const values=optional(fd,"",dcs);if(Object.keys(values).length)d.overrides[id]=values;else delete d.overrides[id];refresh()},"Изменить КС гекса");
  for(const c of dcs)bind(dlg,"roll"+c.id,async()=>{
    const fd=new FormData(dlg.querySelector("form")), actor=lookup(fd.get("actor"));
    const stat=actor?.getStatistic?.(c.skill)??actor?.skills?.[c.skill];
    if(!stat?.check?.roll)throw Error("У персонажа нет подходящей характеристики");
    const dc=+(fd.get(c.id)||c.dc);dlg.close();
    await stat.check.roll({dc:{value:dc},skipDialog:false,...(c.secret?{rollMode:"blindroll",extraRollOptions:["secret"]}:{})});
  });
  bind(dlg,"bank",async()=>{
    const doc=canvas.tokens.controlled[0]?.document;
    if(!doc||cell(canvas.grid,doc.getCenterPoint())!==id)throw Error("Выберите токен в этом гексе");
    if(water)water.subsist(id,point,0);
    const old=actualState(doc,readTrip(doc));
    if(old.partial&&old.hex===id&&!confirm("Сбросить неполный переход и указать новый берег?"))return;
    await updateTrip(doc,{state:{hex:id,point},last:null});dlg.close();
  });
}

export function party(doc){
  if(!doc?.actor)throw Error("Выберите токен персонажа или группы");
  const isGM=game.user.isGM,trip=readTrip(doc),p=trip.profile||{},all=roster(doc.actor,{},lookup);
  const extras=game.actors.filter(a=>["character","npc"].includes(a.type)&&!all.some(b=>b.id===a.id)&&a.visible!==false);
  const members=roster(doc.actor,p,lookup);
  const days=isGM?localData().march||{}:{};
  const title="Отряд · "+doc.name;
  if(!isGM){
    const m=pace(doc.actor,p,lookup);
    return dialog(title,note(modes[m.mode]+" · "+m.speed+" футов"+(m.forced?" · Форсированный марш":""))+
      members.map(a=>row(esc(a.name),esc(speedOf(a))+" фут.")).join(""));
  }
  let speed="—";
  try{speed=pace(doc.actor,p,lookup).speed}catch{/* The GM can set a manual speed below. */}
  const partial=actualState(doc,trip).partial;
  const dlg=dialog(title,note("Текущая скорость · "+speed+" фут."+(partial?" · пройдено "+partial.done+" из "+partial.total+" ◆":""))+select("mode","Как движемся",Object.entries(modes),p.mode)+
    num("speed","Скорость вручную, футы",p.speed||"",1,999,true)+
    select("mount","Ездовое животное",[["","Выбрать"],...choices(extras)],p.mount)+
    select("upstream","По воде",[[1,"По течению / озеро"],[2,"Против течения"],[3,"Быстрина против течения"]],p.upstream)+
    note("Для повозки, судна и своего режима укажите скорость. Ручное значение заменяет скорость всего отряда.")+
    '<h3>Участники</h3>'+all.map(a=>check("a"+a.id,a.name+" · "+speedOf(a)+" фут.",!p.exclude?.includes(a.id))).join("")+
    '<details><summary>Спутники</summary>'+extras.map(a=>check("a"+a.id,a.name,p.extra?.includes(a.id))).join("")+'</details>'+
    '<h3>Форсированный марш</h3>'+check("forced","Удлинить ходовой день",p.forced)+
    note("Только путешествие. Подтверждайте каждый день марша вручную. Счётчик общий для персонажа на всех сценах.")+
    members.map(a=>row(esc(a.name),tired(a)?"Утомление":(days[a.id]||0)+" / "+limit(a)+" дн.")).join("")+
    row(button("day","Учесть день марша"),button("reset","День отдыха")),
    async fd=>{
      const profile={mode:fd.get("mode"),speed:+fd.get("speed"),mount:fd.get("mount"),upstream:+fd.get("upstream"),forced:fd.has("forced"),
        exclude:all.filter(a=>!fd.has("a"+a.id)).map(a=>a.id),extra:extras.filter(a=>fd.has("a"+a.id)).map(a=>a.id)};
      const team=roster(doc.actor,profile,lookup);
      if(!team.length)throw Error("Выберите участников");
      if(profile.forced&&team.some(tired))throw Error("В отряде есть утомлённые участники");
      if(!profile.speed&&["wagon","boat","custom"].includes(profile.mode))throw Error("Укажите скорость транспорта");
      if(!profile.speed&&profile.mode==="mount"&&!profile.mount)throw Error("Выберите животное или задайте скорость");
      profile.fallback=pace(doc.actor,profile,lookup).speed;
      await updateTrip(doc,{profile});notify("Параметры отряда сохранены");
    });
  async function count(reset){
    if(!reset&&(!p.forced||members.some(tired)))throw Error("Сначала сохраните режим марша. Утомлённые персонажи идти маршем не могут.");
    if(!confirm((reset?"Обнулить дни марша после отдыха":"Учесть один день марша")+" для сохранённого состава отряда?"))return;
    await writeLocal(db=>{db.march??={};for(const a of members)db.march[a.id]=reset?0:(db.march[a.id]||0)+1});
    const excess=members.filter(a=>localData().march[a.id]>limit(a));
    if(excess.length&&confirm("Лимит превышен. Наложить Утомление на "+excess.map(a=>a.name).join(", ")+"?"))
      for(const a of excess)if(!tired(a))await a.increaseCondition("fatigued");
    if(reset||excess.length)await updateTrip(doc,{profile:{...p,forced:false}});
    dlg.close();party(doc);
  }
  bind(dlg,"day",()=>count(false));bind(dlg,"reset",()=>count(true));
}
