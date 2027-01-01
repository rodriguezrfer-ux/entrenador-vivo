import {Coach,TECNICA,fmtPace,parseHeartRate,parseRSC,haversine} from "./coach.js?v=6";
const $=id=>document.getElementById(id);
window.__evBoot=true; // v7: el diagnóstico inline sabe que el módulo arrancó
const S={running:false,demo:false,start:0,elapsed:0,fc:null,cadence:null,stride:null,strideSrc:null,dist:0,pace:null,grade:null,alt:null,gain:0,loss:0,lastGainAlt:null,lastPos:null,lastAlt:[],coach:null,timer:null,wake:null,device:null,fcSum:0,fcN:0,fcMax:null,splits:[],lastSplitDist:0,lastSplitT:0,lastWater:0,pain:null,rpe:null};
const status=t=>$("status").textContent=t;
const diag=t=>{const d=$("diag");if(d)d.textContent=t};
addEventListener("error",e=>diag(`Diagnóstico: error JS ${e.message||e.type} — recarga la página`));
const isIOS=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
if(isIOS)$("iphone").hidden=false;
function compat(){const bits=[];
 bits.push(window.isSecureContext?"Contexto seguro ✓":"⚠ Necesita HTTPS o localhost");
 bits.push("bluetooth" in navigator?"Bluetooth web ✓":isIOS?"⚠ Safari sin Bluetooth web: Bluefy/beacio para pulso, o GPS+voz sin pulso":"⚠ Este navegador no tiene Bluetooth web");
 bits.push("geolocation" in navigator?"GPS ✓":"⚠ Sin GPS");
 bits.push("speechSynthesis" in window?"Voz ✓":"⚠ Sin voz TTS");
 status(bits.join(" · "));diag(`Diagnóstico: Bluetooth web ${"bluetooth" in navigator?"sí":"no"} · seguro ${window.isSecureContext?"sí":"no"} · iPhone ${isIOS?"sí":"no"}`)}
try{compat()}catch(e){status("Compatibilidad con fallo: "+e.message+". Pulsa conectar igual.");diag(`Diagnóstico: compat falló ${e.message} · Bluetooth web ${"bluetooth" in navigator?"sí":"no"}`)}
if("bluetooth" in navigator&&navigator.bluetooth.getAvailability){Promise.race([navigator.bluetooth.getAvailability(),new Promise(r=>setTimeout(()=>r("timeout"),2500))]).then(v=>diag(`Diagnóstico: Bluetooth web sí · disponible ${v===true?"sí":v===false?"no (activa Bluetooth/permiso Bluefy)":"sin respuesta en 2,5 s, pulsa conectar igual"} · seguro ${window.isSecureContext?"sí":"no"}`)).catch(()=>{})}
function speak(text,prio=1){$("cue").textContent=text;
 if(!("speechSynthesis" in window))return;
 if(prio>=8)speechSynthesis.cancel();
 if(speechSynthesis.speaking&&prio<5)return; // silencio antes que charlatán
 const u=new SpeechSynthesisUtterance(text);u.lang="es-ES";u.rate=1.02;
 const v=speechSynthesis.getVoices().find(v=>v.lang?.toLowerCase().startsWith("es"));if(v)u.voice=v;
 speechSynthesis.speak(u)}
$("voice").onclick=()=>speak("Entrenador listo. Pulso manda, ritmo después. Un oído libre en cruces.",9);
const HR_SVC="0000180d-0000-1000-8000-00805f9b34fb",RSC_SVC="00001814-0000-1000-8000-00805f9b34fb"; // UUID texto: Bluefy/CoreBluetooth
const HR_CH="00002a37-0000-1000-8000-00805f9b34fb",RSC_CH="00002a53-0000-1000-8000-00805f9b34fb";
let lastFcAt=0,reconnects=0;
function bleError(e,step){
 const n=e?.name||"Error",m=e?.message||String(e);
 const hint=(/\b2\b|invalidHandle|readNotPermitted/i.test(m))?"Error 2 de Bluefy/CoreBluetooth: handle inválido o lectura no permitida, típico si el reloj ya está ocupado por Garmin Connect o la emisión se paró. Cierra Garmin Connect, en el reloj para y vuelve a Emitir FC con START, cierra y reabre Bluefy y reintenta. No olvides el fénix en Ajustes: rompería Garmin.":
  n==="NotFoundError"?"No apareció ningún sensor o cancelaste la lista. En el reloj: mantén MENU → Sensores y accesorios → FC en la muñeca → Emitir frecuencia cardíaca → START, y deja esa pantalla abierta. Luego pulsa «buscar todos».":
  n==="SecurityError"?"El navegador bloqueó Bluetooth: abre la página dentro de Bluefy, permite Bluetooth a Bluefy en Ajustes de iPhone y toca el botón directamente.":
  n==="NotSupportedError"?"Este navegador no deja usar Bluetooth web. En iPhone tiene que ser Bluefy; Safari y Chrome iPhone no pueden.":
  n==="NetworkError"?"El reloj se desconectó al conectar. Acércalo, cierra Garmin Connect y reintenta con «buscar todos».":
  "Revisa: Bluefy con permiso Bluetooth, reloj emitiendo FC con START y Garmin Connect cerrado.";
 return `Falló en ${step}: ${n}. ${hint} Detalle: ${m}`}
async function subscribe(server){
 let step="servicio de pulso";diag("Conectado GATT · buscando servicio de pulso 180D…");
 const svc=await server.getPrimaryService(HR_SVC);
 step="característica de pulso";diag("Servicio 180D ✓ · buscando característica 2A37…");
 const ch=await svc.getCharacteristic(HR_CH);
 ch.addEventListener("characteristicvaluechanged",e=>{S.fc=parseHeartRate(e.target.value);lastFcAt=Date.now();render();
  diag(`Pulso en directo: ${S.fc} ppm · ${new Date().toLocaleTimeString("es-ES")}`)});
 step="activar notificaciones de pulso";diag("Característica 2A37 ✓ · activando notificaciones…");
 await ch.startNotifications();
 // Sin readValue: la característica de pulso es notify-only; leerla da ATT error 2 (readNotPermitted) y Bluefy lo muestra como «2».
 try{const rsc=await server.getPrimaryService(RSC_SVC);
  const rc=await rsc.getCharacteristic(RSC_CH);
  rc.addEventListener("characteristicvaluechanged",e=>{const r=parseRSC(e.target.value);S.cadence=r.cadence;if(r.stride){S.stride=r.stride;S.strideSrc='medido RSC reloj'}render()});
  await rc.startNotifications();
 }catch{/* RSC opcional: cadencia sin medir */}
 setTimeout(()=>{if(!lastFcAt)status("Conectado pero sin datos de pulso en 12 s. En el reloj deja abierta la pantalla Emitir frecuencia cardíaca tras pulsar START; si sigue igual, desconecta y usa «buscar todos».")},12000);
}
async function connectDevice(device){
 let step="conectar con el reloj";
 const server=await device.gatt.connect();
 await new Promise(r=>setTimeout(r,600)); // Bluefy/CoreBluetooth: respiro antes de descubrir servicios
 step="leer pulso";
 await subscribe(server);
 reconnects=0;
 status(`Pulso conectado: ${device.name||"Garmin"}. Espera a ver ppm en pantalla, prueba voz y empieza.`);
 diag(`Conectado a ${device.name||"dispositivo sin nombre"} · esperando primer pulso…`);
}
async function connectHR(mode="hr"){
 if(!("bluetooth" in navigator)){status("Aquí no hay Bluetooth web: estás en Safari/Chrome de iPhone. Copia esta dirección y ábrela dentro de Bluefy (gratis); ahí pulsa conectar pulso.");diag("Diagnóstico: navigator.bluetooth no existe en este navegador.");return}
 let step=mode==="all"?"buscar todos los Bluetooth":"buscar solo fénix por nombre";
 try{status("Buscando… En el fénix: mantén MENU → Sensores y accesorios → FC en la muñeca → Emitir frecuencia cardíaca → START. Deja esa pantalla abierta y elige el reloj en la lista.");
  // v7: filtro por nombre, no por servicio. El fénix emitiendo FC anuncia
  // nombre corto tipo «fenix 7 - » (foro Garmin, fénix 8); el filtro por
  // servicio 180D dio error 2 en Bluefy y acceptAll lista todo el barrio.
  const opts=mode==="all"
   ?{acceptAllDevices:true,optionalServices:[HR_SVC,RSC_SVC]}
   :{filters:[{namePrefix:"fenix"},{namePrefix:"Fenix"},{namePrefix:"fēnix"},{namePrefix:"Garmin"}],optionalServices:[HR_SVC,RSC_SVC]};
  diag(mode==="all"?"Buscando todos los Bluetooth…":"Buscando solo fénix por nombre (fenix/Fenix/Garmin)… Si la lista sale vacía, pulsa 1b.");
  const device=await navigator.bluetooth.requestDevice(opts);
  S.device=device;
  device.addEventListener("gattserverdisconnected",async()=>{
   if(reconnects<3){reconnects++;status(`Pulso desconectado. Reintentando solo (${reconnects}/3)…`);
    setTimeout(()=>connectDevice(device).catch(e=>status(bleError(e,"reconexión"))),2000);
   }else status("Pulso desconectado. Vuelve a pulsar conectar; el GPS sigue.")});
  await connectDevice(device);
 }catch(e){status(bleError(e,step));diag(`Diagnóstico: falló en ${step} · ${e?.name||""} ${e?.message||e}`)}}
$("connect").onclick=()=>connectHR("hr");
$("connectAll").onclick=()=>connectHR("all");
$("copyUrl").onclick=async()=>{try{await navigator.clipboard.writeText(location.href);status("Dirección copiada. Abre Bluefy, pégala en su barra y pulsa conectar pulso ahí.")}catch{prompt("Copia esta dirección y pégala en Bluefy:",location.href)}};

function parsePace(v){const[m,s]=v.split(":").map(Number);return m*60+(s||0)}
function newCoach(){S.coach=new Coach({distGoal:Number($("goalKm").value)*1000,pace:parsePace($("goalPace").value),
 fcCeil:Number($("goalFc").value),cadence:Number($("goalCad").value),temp:$("temp").value?Number($("temp").value):null,
 durGoal:Number($("goalKm").value)*parsePace($("goalPace").value),type:$("goalType").value,
 wind:$("wind").value?Number($("wind").value):null,windAgainst:$("windAgainst").value==="1",water:$("hasWater").value==="1"})}
function goal(){return{km:Number($("goalKm").value)||10,pace:parsePace($("goalPace").value),fc:Number($("goalFc").value)||140,cad:Number($("goalCad").value)||172,temp:$("temp").value?Number($("temp").value):null,wind:$("wind").value?Number($("wind").value):null}}
function onPos(p){const c=p.coords;if(c.accuracy>35)return;
 const pos={lat:c.latitude,lon:c.longitude};
 if(S.lastPos){const d=haversine(S.lastPos,pos);
  if(d>=2&&d<80){S.dist+=d;
   if(c.altitude!=null){S.alt=c.altitude;
    if(S.lastGainAlt==null)S.lastGainAlt=c.altitude;
    const da=c.altitude-S.lastGainAlt;
    if(Math.abs(da)>=2){if(da>0)S.gain+=da;else S.loss-=da;S.lastGainAlt=c.altitude}
    S.lastAlt.push({d:S.dist,a:c.altitude});S.lastAlt=S.lastAlt.filter(x=>S.dist-x.d<=120);
    const old=S.lastAlt[0];if(old&&S.dist-old.d>=40)S.grade=100*(c.altitude-old.a)/(S.dist-old.d)}}}
 S.lastPos=pos;
 if(c.speed!=null&&c.speed>0.8)S.pace=1000/c.speed; if(c.altitude!=null&&S.alt==null)S.alt=c.altitude;
 render()}
let gpsWatch=null,gpsGeneration=0,runGeneration=0;
function stopGPS(){const id=gpsWatch;gpsWatch=null;++gpsGeneration;
 S.lastPos=null;S.lastGainAlt=null;S.lastAlt=[];
 if(id!==null)try{navigator.geolocation.clearWatch(id)}catch{}}
function clearLiveGPS(){S.pace=null;S.grade=null;S.alt=null;
 if(S.strideSrc==="derivado ritmo+cadencia"){S.stride=null;S.strideSrc=null}}
function startGPS(){stopGPS();clearLiveGPS();
 if(!S.running||S.demo)return;
 if(!("geolocation" in navigator)){status("Sin GPS en este navegador.");return}
 // Un callback puede estar en cola tras clearWatch; tampoco aceptar fixes de antes de reanudar.
 const generation=gpsGeneration,started=S.start,active=()=>S.running&&!S.demo&&generation===gpsGeneration;
 const fail=e=>{if(!active())return;
  clearLiveGPS();if(e.code===1)stopGPS();
  status(`GPS: ${e.message}. Permite ubicación precisa.`);render()};
 try{const id=navigator.geolocation.watchPosition(p=>{if(active()&&Number.isFinite(p.timestamp)&&p.timestamp>=started)onPos(p)},fail,
  {enableHighAccuracy:true,maximumAge:0,timeout:15000});
  if(active())gpsWatch=id;else navigator.geolocation.clearWatch(id)}
 catch(e){if(active()){fail(e);stopGPS()}}}
async function wake(){const generation=runGeneration;
 try{const lock=await navigator.wakeLock?.request("screen");if(!lock)return;
  if(!S.running||generation!==runGeneration){await lock.release();return}
  const previous=S.wake;S.wake=lock;if(previous&&previous!==lock)await previous.release()}catch{}}
function tick(){if(!S.running)return;const t=Math.floor((Date.now()-S.start)/1000)+S.elapsed;
 if(S.demo){S.fc=136+Math.round(8*Math.sin(t/180));S.cadence=168+Math.round(4*Math.sin(t/90));
  S.pace=405+Math.round(25*Math.sin(t/240));S.dist=t*2.55;S.grade=t>600&&t<900?4.2:0.4;
  S.alt=210+Math.round(18*Math.sin(t/600));S.gain=Math.round(t/45);S.loss=Math.round(t/60);S.stride=null;S.strideSrc=null}
 if(S.fc){S.fcSum+=S.fc;S.fcN++;S.fcMax=Math.max(S.fcMax||0,S.fc)}
 if(!S.stride&&S.cadence&&S.pace){S.stride=Math.round(6000000/(S.pace*S.cadence));S.strideSrc="derivado ritmo+cadencia"}
 const kmDone=Math.floor(S.dist/1000);
 while(S.splits.length<kmDone){const k=S.splits.length+1,splitT=t-S.lastSplitT;
  S.splits.push({km:k,pace:splitT,fc:S.fc});S.lastSplitT=t;S.lastSplitDist=k*1000}
 const cues=S.coach.sample({t,fc:S.fc,pace:S.pace,cadence:S.cadence,stride:S.stride,dist:S.dist,grade:S.grade,alt:S.alt,gain:S.gain});
 cues.sort((a,b)=>b.prio-a.prio).slice(0,1).forEach(c=>speak(c.texto,c.prio));
 render(t)}
function fmtTime(t){return `${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,"0")}`}
function render(t){
 const g=goal(),elapsed=t??(S.running?Math.floor((Date.now()-S.start)/1000)+S.elapsed:S.elapsed);
 $("fc").textContent=S.fc??"—";$("pace").textContent=fmtPace(S.pace);$("paceGoal").textContent=fmtPace(g.pace);
 $("paceSrc").textContent=S.demo?"demo simulado":S.pace?"GPS · medido/derivado":"GPS · sin medir aún";
 $("fcSrc").textContent=S.demo?"demo simulado":S.fc?"Garmin BLE · medido":"Garmin BLE · sin medir";
 const zone=!S.fc?"—":S.fc<=g.fc-15?"Z1 suave":S.fc<=g.fc?"Z2 buscada":S.fc<=g.fc+12?"Z3 tempo":"Z4+ alta";
 $("zone").textContent=zone;$("zoneSrc").textContent=`techo Z2 ${g.fc} ppm`;
 $("dist").textContent=(S.dist/1000).toFixed(2).replace(".",",");
 $("cad").textContent=S.cadence??"—";$("cadSrc").textContent=S.demo?"demo simulado":S.cadence?"reloj RSC · medido":"sin medir si el reloj no emite RSC";
 $("stride").textContent=S.stride??"—";$("strideSrc").textContent=S.strideSrc||"sin medir";
 $("grade").textContent=S.grade==null?"—":S.grade.toFixed(1).replace(".",",");
 $("alt").textContent=S.alt==null?"—":Math.round(S.alt);
 $("gain").textContent=S.alt==null&&!S.demo?"—":`+${Math.round(S.gain)} / −${Math.round(S.loss)} m`;
 $("time").textContent=fmtTime(elapsed);
 const avg=S.dist>100?elapsed/(S.dist/1000):null;
 $("paceAvg").textContent=fmtPace(avg);
 const last=S.splits[S.splits.length-1];
 $("split").textContent=last?fmtPace(last.pace):"—";
 $("splitSrc").textContent=last?`km ${last.km}${last.fc?` · ${last.fc} ppm al cerrar`:""}`:"sin parcial aún";
 const curD=S.dist-S.lastSplitDist,curT=elapsed-S.lastSplitT;
 $("splitNow").textContent=curD>80?fmtPace(curT/(curD/1000)):"—";
 const leftM=Math.max(0,g.km*1000-S.dist);
 $("left").textContent=`${(leftM/1000).toFixed(2).replace(".",",")} km`;
 $("proj").textContent=avg?fmtTime(elapsed+(leftM/1000)*avg):"—";
 $("fcStats").textContent=S.fcN?`${Math.round(S.fcSum/S.fcN)} / ${S.fcMax}`:"—";
 $("splits").innerHTML=S.splits.length?S.splits.map(x=>`<li>Km ${x.km}: ${fmtPace(x.pace)}/km${x.fc?` · ${x.fc} ppm`:""}</li>`).join(""):"<li>Sin parciales aún.</li>";
 const frac=g.km?S.dist/(g.km*1000):0;
 $("strategy").textContent=elapsed<600?"Calentamiento: 10 min suaves, pulso manda, no persigas ritmo.":
  frac<0.5?"Primera mitad controlada: Z2, guarda para volver igual o un punto más vivo.":
  frac<0.8?"Segunda mitad: si pulso controlado, progresa suave; técnica antes que tirón.":
  leftM>0?"Cierre: cadencia viva, brazos activos, fuerte sin sprint hasta el final.":"Objetivo hecho: camina, respira, agua a sorbos.";
 const tec=TECNICA[Math.floor(elapsed/240)%TECNICA.length];
 $("technique").textContent=tec[1]+" (recordatorio, no detectado)";
 $("breathing").textContent=S.fc&&S.fc>g.fc?"Vas sobre el techo: suelta aire, baja hasta poder hablar en frases.":"Ritmo cómodo: si no puedes decir una frase, vas rápido. No se mide, es recordatorio.";
 $("heat").textContent=(g.temp==null&&g.wind==null)?"Sin temperatura ni viento en ajustes: sin medir.":
  `${g.temp!=null?g.temp+" °C":"temp. sin medir"} · ${g.wind!=null?"viento "+g.wind+" km/h":"viento sin medir"}${g.temp>=28?". Calor: ritmo más lento, sombra y sorbos.":""}`;
 const sinceWater=S.lastWater?Math.round((elapsed-S.lastWater)/60):null;
 $("water").textContent=sinceWater==null?"A sorbos si tienes sed; recordatorio cada ~20 min.":`Último trago hace ${sinceWater} min. Sorbos pequeños, sin forzar.`;
 $("painState").textContent=S.pain==null&&S.rpe==null?"Sin declarar. Usa los botones si cambia.":
  `${S.pain!=null?"dolor "+S.pain+"/10":""}${S.pain!=null&&S.rpe!=null?" · ":""}${S.rpe!=null?"esfuerzo "+S.rpe+"/10":""} (declarado por ti)`;
}
function pause(announce=true){
 if(S.running)S.elapsed+=Math.floor((Date.now()-S.start)/1000);
 S.running=false;++runGeneration;clearInterval(S.timer);S.timer=null;stopGPS();
 const lock=S.wake;S.wake=null;if(lock)try{lock.release().catch(()=>{})}catch{}
 $("start").textContent="Seguir";if(announce)speak("Pausa. Respira, camina un poco.",8)}
function start(demo=false){
 if(S.running){pause();return}
 if(!S.coach||S.demo!==demo){newCoach();S.dist=0;S.elapsed=0;S.splits=[];S.lastSplitDist=0;S.lastSplitT=0;S.fcSum=0;S.fcN=0;S.fcMax=null;S.gain=0;S.loss=0;S.lastWater=0;clearLiveGPS();
  if(S.demo!==demo){S.fc=null;S.cadence=null;S.stride=null;S.strideSrc=null;S.pain=null;S.rpe=null}}
 S.demo=demo;S.running=true;S.start=Date.now();$("start").textContent="Pausar";
 const generation=++runGeneration;
 status(demo?"Demo en marcha: datos simulados, voz real.":"En marcha. Pantalla abierta, un oído libre.");
 if(demo)stopGPS();else startGPS();
 tick();S.timer=setInterval(()=>{if(generation===runGeneration)tick()},1000);
 wake()}
addEventListener("pagehide",()=>{if(S.running)pause(false);else stopGPS()});
$("start").onclick=()=>start(false);
$("demo").onclick=()=>start(true);
$("pain").onclick=()=>{const pain=Number(prompt("Dolor 0-10. Si es pecho, mareo o falta de aire escribe 10.","7"));
 if(!isFinite(pain))return;S.pain=pain;render();
 if(S.coach)speak(S.coach.sample({t:9999,pain,symptom:pain>=10?"pecho":null})[0].texto,9);
 else speak(pain>=7?"Dolor alto. Para y camina. Hoy no se negocia.":"Dolor anotado. Acorta zancada y reevalúa en un minuto.",9)};
$("rpe").onclick=()=>{const rpe=Number(prompt("Esfuerzo percibido 1-10. En suave deberías poder hablar.","5"));
 if(!isFinite(rpe))return;S.rpe=rpe;render();
 speak(rpe>=8?"Esfuerzo alto para día suave. Baja hasta poder hablar en frases.":`Esfuerzo ${rpe} anotado. Sigue controlado, pulso manda.`,8)};
$("drank").onclick=()=>{S.lastWater=S.running?Math.floor((Date.now()-S.start)/1000)+S.elapsed:S.elapsed;render();
 speak("Agua anotada. Sorbos pequeños, sin forzar.",5)};
$("talk").onclick=()=>speak("Di en voz alta: voy suave y controlado. Si no sale la frase entera, baja ritmo hasta que salga.",8);
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&S.running)wake()});
if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js?v=6",{updateViaCache:"none"}).catch(()=>{});
let deferred;addEventListener("beforeinstallprompt",e=>{e.preventDefault();deferred=e;
 const b=document.createElement("button");b.textContent="Instalar app";b.onclick=()=>deferred.prompt();document.body.prepend(b)});
