// Entrenador vivo: puerto JS de entrenador_vivo.py + entrenador_real.py
// Determinista, local, 0 red/tokens. Prioridad: seguridad>dolor>FC/calor>terreno>ritmo>parcial>fatiga>técnica.
export const TECNICA=[
 ["postura","Postura: alto, mirada al frente, pecho abierto sin arquear."],
 ["brazos","Brazos: codos cerca, manos sueltas, balanceo adelante y atrás, sin cruzar."],
 ["respiracion","Respiración: suelta el aire, ritmo cómodo, si no puedes hablar vas rápido."],
 ["hombros","Hombros y mandíbula sueltos. Sacude las manos un segundo."],
 ["pisada","Pisada bajo la cadera, pasos cortos, no busques zancada larga."],
 ["cadencia_suave","Cadencia viva y ligera, como pisando brasas, sin saltar."]];
export const fmtPace=s=>s&&isFinite(s)?`${Math.floor(s/60)}:${String(Math.round(s%60)).padStart(2,"0")}`:"—";
export class Coach{
 constructor(cfg={}){this.cfg={pace:390,fcCeil:140,cadence:172,distGoal:10000,durGoal:2700,temp:null,wind:null,windAgainst:false,dark:false,water:true,type:"suave",...cfg};
  this.last={};this.minAnnounced=-1;this.kmAnnounced=0;this.tecI=0;this.lastTec=0;this.hist=[];this.half=false;this.closing=new Set();this.started=false;}
 can(k,t,wait){if(t-(this.last[k]??-9999)>=wait){this.last[k]=t;return true}return false}
 plan(t){const m=t/60,c=this.cfg; // calentamiento 10' más lento, cierre un punto vivo
  if(m<10)return{pace:c.pace+30,fc:c.fcCeil,cad:c.cadence-2};
  if(c.distGoal&&m>35)return{pace:Math.max(240,c.pace-15),fc:c.fcCeil+5,cad:c.cadence+2};
  return{pace:c.pace,fc:c.fcCeil,cad:c.cadence}}
 sample({t,fc=null,pace=null,cadence=null,stride=null,dist=null,grade=null,alt=null,gain=null,pain=null,dolor=null,rpe=null,symptom=null}){pain=pain??dolor;
  const c=this.cfg,p=this.plan(t),cue=(tipo,texto,prio=1)=>({t,tipo,texto,prio});
  if(["pecho","mareo","falta_aire","desmayo"].includes(symptom))return[cue("seguridad","Para ahora. Siéntate, pide ayuda si no cede en un minuto. No sigas corriendo.",9)];
  if(pain!=null&&pain>=7)return[cue("dolor",`Dolor ${pain} sobre diez. Para y camina. Hoy no se negocia.`,9)];
  if(pain!=null&&pain>=4&&this.can("dolor",t,300))return[cue("dolor",`Dolor ${pain}. Acorta zancada, baja ritmo un minuto y reevalúa. Si sube, paras.`,8)];
  if(!this.started){this.started=true;return[cue("inicio",`Salimos suave. Primeros diez minutos manda el pulso, no el ritmo.${c.dark?" Un oído libre y luz visible.":" Un oído libre en cruces."}`,5)]}
  if(c.temp!=null&&c.temp>=28&&t>600&&this.can("calor",t,900))return[cue("calor",`${Math.round(c.temp)} grados. Ritmo objetivo más lento, pulso manda. Busca sombra y bebe a sorbos.`,6)];
  if(c.wind>=20&&this.can("viento",t,900))return[cue("viento",c.windAgainst?"Viento fuerte de cara. Inclínate un poco, acorta zancada y no pelees el parcial.":"Viento a favor. No te embales, guarda para la vuelta.",5)];
  if(t>=1200&&t%1200<5&&this.can("agua",t,1100))return[cue("agua",c.water?"Si tienes sed, bebe sorbos pequeños. Sin forzar.":"Sin agua encima: baja un punto y busca fuente si el calor aprieta.",4)];
  if(fc&&fc>p.fc+5&&this.can("fc",t,120))return[cue("fc",`Vas a ${fc}, por encima del techo ${p.fc}. Afloja, no persigas el ritmo.`,7)];
  if(dist!=null&&dist>=1000&&Math.floor(dist/1000)>this.kmAnnounced){this.kmAnnounced=Math.floor(dist/1000);const km=this.kmAnnounced,avg=t/km,left=c.distGoal-dist,proj=left>0?t+(left/1000)*avg:t;
   return[cue("parcial",`Kilómetro ${km}. Media ${fmtPace(avg)}. Quedan ${Math.max(0,left/1000).toFixed(1).replace(".",",")} kilómetros. Proyección ${Math.round(proj/60)} minutos. ${Math.abs(proj-c.durGoal)<=120?"Vas en plan.":"Ajusta suave, sin tirón."}`,4)]}
  if(dist&&c.distGoal&&!this.half&&dist>=c.distGoal/2){this.half=true;return[cue("estrategia","Mitad hecha. Si el pulso va controlado, segunda mitad igual o un punto más viva. Nada de heroísmo aún.",4)]}
  if(dist&&c.distGoal){const left=c.distGoal-dist;
   for(const[th,txt]of[[2000,"Quedan dos kilómetros. Sube progresivo si respiras bien, técnica primero."],[1000,"Último kilómetro. Cadencia viva, brazos activos, cierre fuerte sin sprint."],[400,"Cuatrocientos metros. Suelta hombros, pasos rápidos, termina alto."]])
    if(left<=th&&left>0&&!this.closing.has(th)){this.closing.add(th);return[cue("cierre",txt,5)]}}
  this.hist.push({t,fc,pace});this.hist=this.hist.filter(h=>t-h.t<=600);
  if(fc&&pace&&this.can("deriva",t,600)){const old=this.hist.find(h=>h.t<=t-480&&h.fc&&h.pace);
   if(old&&fc-old.fc>=8&&Math.abs(pace-old.pace)<=15)return[cue("fatiga","El pulso deriva hacia arriba al mismo ritmo. Baja diez segundos por kilómetro o camina treinta segundos.",6)];else this.last.deriva=t-540}
  if(rpe!=null&&rpe>=8&&c.type==="suave"&&this.can("rpe",t,600))return[cue("fatiga",`Esfuerzo ${rpe} en día suave: vas pasado. Baja hasta poder hablar.`,6)];
  const out=[];const minute=Math.floor(t/60);
  if(minute>this.minAnnounced&&t>=60){this.minAnnounced=minute;const parts=[`Minuto ${minute}.`];
   if(pace)parts.push(`Ritmo ${fmtPace(pace)}, objetivo ${fmtPace(p.pace)}.`);
   if(fc)parts.push(`${fc} pulsaciones, techo ${p.fc}.`);if(cadence)parts.push(`Cadencia ${cadence}.`);if(stride)parts.push(`Zancada ${Math.round(stride)} centímetros.`);if(dist!=null&&c.distGoal)parts.push(`Quedan ${Math.max(0,(c.distGoal-dist)/1000).toFixed(1).replace(".",",")} kilómetros.`);if(grade!=null&&Math.abs(grade)>=2)parts.push(`Pendiente ${Math.round(grade)} por ciento.`);
   out.push(cue("minuto",parts.join(" "),2))}
  if(fc&&fc>p.fc+5&&this.can("fc",t,120)){out.push(cue("fc",`Vas a ${fc}, por encima del techo ${p.fc}. Afloja, no persigas el ritmo.`,7));return out}
  if(grade!=null&&Math.abs(grade)>=3&&this.can("cuesta",t,180)){
   out.push(cue("cuesta",grade>0?`Cuesta del ${Math.round(grade)} por ciento. Acorta zancada, cadencia ${p.cad+2}, deja caer el ritmo treinta segundos por kilómetro.`:`Bajada del ${Math.round(Math.abs(grade))} por ciento. Pasos cortos, sin frenar con el talón, cadencia ${p.cad}.`,5));return out}
  if(pace&&Math.abs(pace-p.pace)>=20&&this.can("ritmo",t,120)){
   out.push(cue("ritmo",pace>p.pace?`Vas ${Math.round(pace-p.pace)} segundos por kilómetro lento. Sube un punto hasta ${fmtPace(p.pace)}.`:`Vas ${Math.round(p.pace-pace)} segundos por kilómetro rápido. Guarda, objetivo ${fmtPace(p.pace)}.`,4));return out}
  if(cadence&&cadence<p.cad-4&&this.can("cadencia",t,180)){
   out.push(cue("cadencia",`Cadencia ${cadence}, objetivo ${p.cad}. Pasos más cortos y rápidos${stride?`, zancada de ${Math.round(stride)} centímetros`:""}.`,3));return out}
  if(!out.length&&t>=480&&t-this.lastTec>=240){this.lastTec=t;const[k,txt]=TECNICA[this.tecI++%TECNICA.length];return[cue(k,txt,1)]}
  return out}}
export function parseHeartRate(dv){const f=dv.getUint8(0);return f&1?dv.getUint16(1,true):dv.getUint8(1)}
export function parseRSC(dv){const f=dv.getUint8(0);let o=1;const speed=dv.getUint16(o,true)/256;o+=2;const cadence=dv.getUint8(o++);let stride=null;
 if(f&1){stride=dv.getUint16(o,true);o+=2}return{speed,cadence:cadence||null,stride}}
export function haversine(a,b){const R=6371000,d=x=>x*Math.PI/180,dLa=d(b.lat-a.lat),dLo=d(b.lon-a.lon);
 const h=Math.sin(dLa/2)**2+Math.cos(d(a.lat))*Math.cos(d(b.lat))*Math.sin(dLo/2)**2;return 2*R*Math.asin(Math.sqrt(h))}
