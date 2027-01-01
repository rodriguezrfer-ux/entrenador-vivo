import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const root = process.env.PWA_ROOT || "pwa";
const variants = [root, path.join(root, "v6"), path.join(root, "v7")];
const settings = {goalKm:"10",goalPace:"6:30",goalFc:"140",goalCad:"172",
  goalType:"suave",temp:"",wind:"",windAgainst:"",hasWater:"1"};

async function launch(dir, {noGPS=false, pendingWake=false, denySync=false}={}) {
  const elements = new Map(
    Array.from((await readFile(path.join(dir,"index.html"),"utf8")).matchAll(/\bid="([^"]+)"/g),
      ([,id])=>[id,{value:settings[id]??"",textContent:"",innerHTML:"",hidden:true}])
  );
  let now=1000000, nextWatch=0, nextTimer=0, wakeResolve;
  const watches=new Map(), active=new Set(), timers=new Map(), listeners=new Map();
  const navigator={userAgent:"Synthetic test",platform:"",maxTouchPoints:0};
  if (!noGPS) navigator.geolocation={
    watchPosition(success,error) {
      const id=nextWatch++;
      active.add(id);
      watches.set(id,{success,error});
      if(denySync) error({code:1,message:"Denied"});
      return id;
    },
    clearWatch(id) {active.delete(id)}
  };
  if(pendingWake) navigator.wakeLock={request:()=>new Promise(resolve=>{wakeResolve=resolve})};
  const context=vm.createContext({
    navigator, document:{
      getElementById:id=>elements.get(id),
      addEventListener:(event,fn)=>listeners.set(event,fn),
      visibilityState:"visible"
    },
    addEventListener:(event,fn)=>listeners.set(event,fn),
    setInterval:fn=>{timers.set(++nextTimer,fn); return nextTimer},
    clearInterval:id=>timers.delete(id),
    setTimeout:()=>0,
    Date: class extends Date {static now(){return now}},
    isSecureContext:true
  });
  context.window=context;
  const module=new vm.SourceTextModule(await readFile(path.join(dir,"app.js"),"utf8"),{context});
  const coach=new vm.SourceTextModule(await readFile(path.join(dir,"coach.js"),"utf8"),{context});
  await module.link(specifier=>{
    assert.equal(specifier,"./coach.js?v=6");
    return coach;
  });
  await module.evaluate();
  return {
    click:id=>elements.get(id).onclick(),
    text:id=>String(elements.get(id).textContent),
    dist:()=>Number(String(elements.get("dist").textContent).replace(",",".")),
    active,watches,timers,listeners,
    pos:(id,lon,altitude=100,speed=2,timestamp=now)=>watches.get(id).success({timestamp,coords:{longitude:lon,latitude:0,accuracy:5,altitude,speed}}),
    err:(id,code=1)=>watches.get(id).error({code,message:"Denied"}),
    advance:ms=>{now+=ms; for(const cb of timers.values())cb()},
    releaseWake:()=>wakeResolve({release:async()=>{}}),
    pagehide:()=>listeners.get("pagehide")?.()
  };
}

for(const variant of variants) {
  test(variant+" pauses GPS and rejects queued callbacks; resume uses a single fresh baseline",async()=>{
    const app=await launch(variant);
    await app.click("start");
    assert.equal(app.active.size,1);
    const id=[...app.active][0];
    app.pos(id,0,100); app.pos(id,.0002,110); app.pos(id,.0003,120);
    const before=app.dist(), gain=app.text("gain");
    assert.ok(before>0);
    await app.click("start");
    // Delivery can be queued even after clearWatch. Neither success nor error may update UI.
    const pausedStatus=app.text("status");
    app.pos(id,.0005,150); app.err(id);
    assert.equal(app.dist(),before,"paused distance must not increase");
    assert.equal(app.text("gain"),gain,"paused ascent must not increase");
    assert.equal(app.text("status"),pausedStatus,"stale error must not overwrite status");
    assert.equal(app.active.size,0,"paused GPS watch must be cleared (ID 0 is valid)");
    assert.equal(app.timers.size,0);
    await app.click("start");
    assert.equal(app.active.size,1,"resuming must not register a second active watch");
    const fresh=[...app.active][0];
    assert.notEqual(fresh,id);
    app.pos(id,.0006,155); app.pos(fresh,.0005,150);
    assert.equal(app.dist(),before,"first resumed position is a baseline, not a jump");
    app.pos(fresh,.0007,151);
    assert.ok(app.dist()>before);
    assert.equal(app.text("gain"),gain,"paused elevation jump must not be added");
  });

  test(variant+" a cached pre-resume position from the new watch is not counted",async()=>{
    const app=await launch(variant);
    await app.click("start");
    const id=[...app.active][0];
    app.pos(id,0);app.pos(id,.0002);
    const before=app.dist();
    await app.click("start");
    app.advance(10000);
    await app.click("start");
    const fresh=[...app.active][0];
    app.pos(fresh,.0003,100,2,1000000); // cached before the resumed session
    app.pos(fresh,.0005);
    assert.equal(app.dist(),before);
    app.pos(fresh,.0007);
    assert.ok(app.dist()>before);
  });

  test(variant+" clears a denied watch and rejects its callbacks",async()=>{
    const app=await launch(variant);
    await app.click("start");
    const id=[...app.active][0];
    app.pos(id,0);app.pos(id,.0002);
    const before=app.dist();
    app.err(id,1);
    assert.equal(app.active.size,0,"denied permission must release GPS watch");
    assert.match(app.text("status"),/GPS: Denied/);
    assert.match(app.text("paceSrc"),/sin medir/);
    app.pos(id,.0004);
    assert.equal(app.dist(),before);
    await app.click("start");await app.click("start");
    assert.equal(app.active.size,1);
    const next=[...app.active][0];
    app.pos(id,.0006);app.pos(next,.0004);
    assert.equal(app.dist(),before);
    app.pos(next,.0006);
    assert.ok(app.dist()>before);
  });

  test(variant+" timeout does not invalidate the current GPS watch",async()=>{
    const app=await launch(variant);
    await app.click("start");
    const id=[...app.active][0];
    app.err(id,3);
    assert.equal(app.active.size,1);
    app.pos(id,0);app.pos(id,.0002);
    assert.ok(app.dist()>0);
  });

  test(variant+" does not mix real GPS and simulated sessions",async()=>{
    const app=await launch(variant);
    await app.click("start");
    const old=[...app.active][0];
    app.pos(old,0);app.pos(old,.0002);
    await app.click("start");
    await app.click("demo");
    assert.equal(app.active.size,0,"demo must not request or retain real GPS");
    app.advance(10000);
    const demo=app.dist();
    assert.ok(demo>0);
    app.pos(old,.0004);app.err(old);
    assert.equal(app.dist(),demo);
    assert.match(app.text("paceSrc"),/demo simulado/);
    await app.click("start"); // pause
    await app.click("start"); // fresh real session, no simulated values
    assert.equal(app.active.size,1);
    assert.equal(app.dist(),0);
    assert.equal(app.text("fc"),"—");
    assert.equal(app.text("cad"),"—");
    assert.equal(app.text("alt"),"—");
    assert.match(app.text("paceSrc"),/sin medir/);
    assert.match(app.text("fcSrc"),/sin medir/);
  });

  test(variant+" pagehide stops timers and GPS, including late callbacks",async()=>{
    const app=await launch(variant);
    await app.click("start");
    const id=[...app.active][0];
    app.pos(id,0);app.pos(id,.0002);
    const before=app.dist();
    app.pagehide();
    assert.equal(app.active.size,0);
    assert.equal(app.timers.size,0);
    app.pos(id,.0004);app.err(id);
    assert.equal(app.dist(),before);
  });

  test(variant+" pause during asynchronous wake acquisition cannot restart GPS",async()=>{
    const app=await launch(variant,{pendingWake:true});
    const starting=app.click("start");
    await app.click("start");
    app.releaseWake();
    await starting;
    assert.equal(app.active.size,0);
    assert.equal(app.timers.size,0);
  });

  test(variant+" without geolocation leaves GPS honestly unavailable",async()=>{
    const app=await launch(variant,{noGPS:true});
    await app.click("start");
    assert.equal(app.active.size,0);
    assert.match(app.text("status"),/Sin GPS/);
    assert.match(app.text("paceSrc"),/sin medir/);
  });

  test(variant+" synchronous permission-denial callback cannot leave a watch active",async()=>{
    const app=await launch(variant,{denySync:true});
    await app.click("start");
    assert.equal(app.active.size,0);
    assert.match(app.text("status"),/GPS: Denied/);
  });
}
