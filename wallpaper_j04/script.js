'use strict';
const $ = s => document.querySelector(s);
const themes = [
  ['Arctic Cyan',[54,222,255]], ['NORVAK Orange',[255,133,44]],
  ['Gaming Purple',[181,117,255]], ['Stealth Gray',[171,188,203]]
];
const settings = {
  "theme": 0,
  "custom": false,
  "accent": [
    31,
    222,
    255
  ],
  "motion": 65,
  "brightness": 100,
  "panel": true,
  "scale": 100,
  "auto": true,
  "floor": 50,
  "ceiling": 100,
  "sensitivity": 100,
  "transition": 3,
  "warning": true,
  "cpuwarn": 90,
  "gpuwarn": 83,
  "tint": true,
  "gaming": true,
  "night": false,
  "begin": 22,
  "end": 7,
  "fpslimit": 30,
  "interval": 1000,
  "compact": false,
  "swap": false,
  "inset": false,
  "showcpu": true,
  "showgpu": true,
  "showram": true,
  "showvram": true,
  "showairflow": true,
  "shownvme": true,
  "preset": 0,
  "audiotype": 1,
  "audiosens": 100,
  "bgdim": 60,
  "showwidgets": true,
  "perfmode": 0,
  "autogaming": false,
  "jarvisdemo": false,
  "demo": false,
  "ttl": 5
};
const limit = (x,min,max) => Math.min(max,Math.max(min,x));
const root = document.documentElement;
const icons = {
  CPU:'M5 5H19V19H5Z M9 9H15V15H9Z M9 2V5M15 2V5M9 19V22M15 19V22M2 9H5M2 15H5M19 9H22M19 15H22',
  GPU:'M2 5H22V18H2Z M5 21H14 M10 11.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0 M19 11.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  RAM:'M2 6H22V17H2Z M6 10V13M10 10V13M14 10V13M18 10V13M5 17V20M10 17V20M15 17V20M20 17V20',
  VRAM:'M3 4H10V11H3Z M14 4H21V11H14Z M3 15H10V21H3Z M14 15H21V21H14Z',
  AIRFLOW:'M12 12C2 4 20 -4 15 10M12 12C24 3 28 20 14 15M12 12C20 24 3 28 9 14M12 12C0 20 -4 3 10 9M12 10a2 2 0 1 1 0 4a2 2 0 1 1 0-4',
  NVMe:'M12 2L22 7L12 12L2 7Z M2 12L12 17L22 12 M2 17L12 22L22 17'
};
// Only fixed, local icon paths enter the markup. Sources supply percentages, never HTML.
const rows = Object.entries(icons).map(([name,path])=>{
  const row = document.createElement('div');
  row.className='meter';
  row.innerHTML='<svg viewBox="0 0 24 24"><path d="'+path+'"/></svg>'+name+
    '<output></output><div class="track"><div></div></div>';
  if(['AIRFLOW','NVMe'].includes(name)){
    row.classList.add(name==='AIRFLOW'?'rpm':'temp');row.querySelector('.track').remove();
  }
  $('#meters').append(row);
  return {row,name,label:row.querySelector('output'),bar:row.querySelector('.track div')};
});
// No production transport. A separately built lab copy substitutes a synchronous fixture.
const source=null;
// Public build: live telemetry is disabled and not offered as a setting.
// No snapshot URL and no key file are configured. signed-source.js stays
// available for lab builds, but the public page never fetches data/ files.
const storage=(()=>{try{return window.localStorage}catch{return null}})();
const receiver=J04Source.createReceiver({
  url:'',
  keyUrl:'',
  ttlSeconds:()=>settings.ttl,
  storage,
  // V1 lab display limits. V2 uses the C3B.1 target limits in signed-source.js.
  limits:{temperature:2,load:5}
});
// One exclusive data path: demo | live | offline. Demo wins over a lab live
// configuration; the public build has neither live URL nor key URL.
const modeOf=s=>s.demo?'demo':s.live?'live':'offline';
// Standalone demo source. Local synthetic values only; it never touches the
// receiver, the feed, a signed frame or the network.
const demoSource=J04Demo.createSource({seed:0x4a3034});
// V2 is opt-in. The active page keeps the V1 receiver and its display behaviour.
const liveVersion=receiver.status().version;
const feed=new Reactor.Feed();
const controller=new Reactor.Controller();
let sample={},pollTimer,seenSession,activeMode=null;
// Every mode switch clears controller, caches and all previous values.
function resetDataPath(){
  controller.reset();
  feed.clear();feed.next=0;
  receiver.reset();
  demoSource.reset();
  seenSession=undefined;
  sample={};
}
const write=(node,value)=>{if(node.textContent!==value)node.textContent=value};
// Live values: payload units, stale values are marked, never shown as current.
function fmtValue(v,unit){
  if(!Number.isFinite(v))return '—';
  if(unit==='%')return Math.round(v)+' %';
  if(unit==='C')return (Math.round(v*10)/10)+' C';
  if(unit==='B')return (v/1073741824).toLocaleString('de-DE',{maximumFractionDigits:1})+' GiB';
  if(unit==='W')return (Math.round(v*10)/10)+' W';
  if(unit==='MHz')return Math.round(v)+' MHz';
  return String(v)+(unit?' '+unit:'');
}
const NOSRC='keine Datenquelle';
function liveDisplay(now,mono){
  const map={};for(const v of receiver.values(now,mono))map[v.key]=v;
  const cell=k=>{const e=map[k];if(!e)return NOSRC;if(e.stale)return '— (veraltet)';return fmtValue(e.value,e.unit)};
  const out={};
  if(!receiver.frame()){const blank={text:'—'};return {cpu:blank,gpu:blank,ram:blank,vram:blank,airflow:blank,nvme:blank};}
  const cpu=map.cpu;
  // One message when both CPU fields are missing. Long values wrap in CSS.
  const cpuText=cell('cpu'),cpuTempText=map.cpuTemp?cell('cpuTemp'):NOSRC;
  out.cpu={text:cpuText===NOSRC&&cpuTempText===NOSRC?NOSRC:cpuText+' · Temp: '+cpuTempText,
    pct:cpu&&!cpu.stale?cpu.value:null};
  const gpu=map.gpu;
  const gpuParts=[cell('gpu'),cell('gpuTemp'),cell('gpuPower'),cell('gpuClock')].filter(t=>t!==NOSRC);
  out.gpu={text:gpuParts.join(' · ')||NOSRC,pct:gpu&&!gpu.stale?gpu.value:null};
  for(const [row,used,total] of [['ram','ram','ramTotal'],['vram','vram','vramTotal']]){
    const u=map[used],t=map[total];
    if(liveVersion===2){
      // V2: RAM/VRAM only as a valid pair. One missing, stale or inconsistent
      // side hides both; the envelope state stays separate.
      if(!u&&!t){out[row]={text:NOSRC};continue}
      if(!u||!t||u.stale||t.stale||!Number.isFinite(u.value)||!Number.isFinite(t.value)||
        t.value<=0||u.value<0||u.value>t.value){out[row]={text:'— (veraltet)'};continue}
    }else{
      // V1 stays the unchanged lab reference: show what is still valid.
      if(!u){out[row]={text:'—'};continue}
      if(u.stale){out[row]={text:'— (veraltet)'};continue}
      if(!t){out[row]={text:fmtValue(u.value,u.unit)};continue}
      if(t.stale){out[row]={text:fmtValue(u.value,u.unit)+' · Gesamt veraltet'};continue}
    }
    const pct=100*u.value/t.value;
    out[row]={text:fmtValue(u.value,u.unit)+' / '+fmtValue(t.value,t.unit)+' · '+Math.round(pct)+' %',pct};
  }
  const fans=[1,2,3,4].map(i=>map['fan'+i]);
  out.airflow={text:fans.some(f=>f&&!f.stale)
    ? fans.map(f=>f?(f.stale?'— (veraltet)':fmtValue(f.value,f.unit)):NOSRC).join('/') : NOSRC};
  out.nvme={text:cell('nvme')};
  // W01: validated gaming flag for the optional automatic GAMING preset.
  out.gaming={value:Boolean(map.gaming&&!map.gaming.stale&&map.gaming.value===1)};
  return out;
}
function diagnostics(){
  if(modeOf(settings)==='live'){
    const cells=liveDisplay(Date.now(),performance.now());
    for(const {row,name,label,bar} of rows){
      row.hidden=!settings['show'+name.toLowerCase()];
      const cell=cells[name.toLowerCase()]||{text:'—'};
      write(label,cell.text);
      row.classList.toggle('nosource',cell.text===NOSRC);
      if(bar)bar.style.width=(cell.pct??0)+'%';
    }
    if(window.Nexus)Nexus.telemetry({cells});
    return;
  }
  for(const {row,name,label,bar} of rows){
    row.hidden=!settings['show'+name.toLowerCase()];
    const key=name.toLowerCase();
    let value=sample[key],pct=null,text='—';
    if(key==='cpu'||key==='gpu'){
      pct=value;
      const temp=sample[key+'Temp'];
      text=(value==null?'—':Math.round(value)+' %')+' · '+(temp==null?'—':Math.round(temp)+' °C');
    }else if(key==='airflow'){
      const fans=[1,2,3,4].map(i=>sample['fan'+i]);
      if(fans.some(v=>v!=null))text=fans.map(v=>v??'–').join('/')+' U/min';
    }else if(key==='nvme'){
      if(value!=null)text=Math.round(value)+' °C';
    }else{
      const total=sample[key+'Total'];
      if(value!=null&&total!=null){
        pct=100*value/total;
        const gib=v=>(v/1073741824).toLocaleString('de-DE',{maximumFractionDigits:1});
        text=gib(value)+'/'+gib(total)+' GiB · '+Math.round(pct)+' %';
      }
    }
    write(label,text);
    if(bar)bar.style.width=(pct??0)+'%';
  }
  if(window.Nexus)Nexus.telemetry({sample});
}
// One label, one last-good line. A failed signature never shows values.
const LIVE_MAP={online:'verbunden',wait:'warten',stale:'Daten veraltet',lost:'Core nicht gestartet',invalid:'Daten abgelehnt',aus:'aus'};
// One connection view for every display. The source is the verified receiver
// status, passed in once. No second status logic and no extra timer.
function linkPanel(state){
  const status=state||receiver.status();
  const mode=modeOf(settings);
  let view;
  if(mode==='demo'){
    // Standalone demo: synthetic values, never a verified or online state.
    view=J04Demo.view();
  }else if(mode==='offline'){
    // V1 feed: its online flag is the connection state. Without a feed the
    // signed live path stays off.
    view=source
      ?(status.online?J04Status.statusView('verbunden'):J04Status.statusView('Core nicht gestartet'))
      :J04Status.statusView('aus');
  }else if(status.keyState!=='ok')view=J04Status.keyView(status.keyState)||J04Status.statusView('Daten abgelehnt');
  else view=J04Status.statusView(LIVE_MAP[status.state]||'warten');
  // Eco comes from the authenticated payload. V1 keeps its unchanged display.
  const eco=mode==='live'&&liveVersion===2&&status.profile==='eco'&&
    (status.state==='online'||status.state==='stale');
  const label=view.label+(eco?' · ECO':'');
  $('body').classList.toggle('linked',mode!=='demo'&&status.online);
  $('body').classList.toggle('demo',mode==='demo');
  // A lab copy keeps its visible test marker. The production page names the
  // signed channel only while live is on and a trusted key is loaded; it never
  // claims that a signature proves the origin of a single hardware value.
  $('#live-badge').hidden=!(mode!=='demo'&&(source||(settings.live&&status.keyState==='ok')));
  // Demo marker: footer chip always visible, panel badge with details.
  $('#demo-chip').hidden=mode!=='demo';
  $('#demo-badge').hidden=mode!=='demo';
  write($('strong'),label);
  write($('#mode'),label);
  write($('#live-state'),label);
  write($('#live-last'),mode==='demo'?J04Demo.detail():J04Status.lastGoodText(status.lastGood,Date.now()));
}
// One live poll at a time. A generation number invalidates a poll that a
// settings change interrupted: it may not write and may not start a timer.
let pollGen=0;
const POLL_MARGIN=20;
async function poll(gen){
  if(gen!==pollGen)return;
  const mode=modeOf(settings);
  const started=performance.now();
  let guard;
  if(mode==='demo'){
    // Standalone demo: one local synthetic sample per tick. No receiver call,
    // no network request, no feed and no signed frame enter this path.
    sample=demoSource.sample(Date.now());
  }else{
    try{
      if(mode==='live'){
        // Await the single receiver request. The guard only ends this display
        // wait; the receiver keeps the request and refuses a second one.
        const pending=receiver.tick(true);
        await Promise.race([pending,new Promise(r=>{guard=setTimeout(r,Math.max(250,settings.interval-100))})]);
      }else feed.poll(source,performance.now(),Date.now(),settings.interval);
    }catch{
      // The receiver reports a failed fetch. The loop must stay alive.
    }finally{
      clearTimeout(guard);
    }
  }
  // A late async result from the previous mode is discarded here.
  if(gen!==pollGen||modeOf(settings)!==mode)return;
  let state;
  if(mode==='demo'){
    state={online:false,data:{},delay:settings.interval};
    if(seenSession!==null){controller.reset();seenSession=null}
  }else{
    state=mode==='live'?receiver.status():feed.snapshot(performance.now(),Date.now());
    if(mode==='offline'){
      if(seenSession!==feed.session){controller.reset();seenSession=feed.session}
    }
    sample=mode==='live'?{}:state.data;
  }
  diagnostics();
  linkPanel(state);
  adapt();
  // Demo and live keep the configured poll cadence; the offline feed uses its
  // own delay. The 20 ms margin keeps every live tick above the receiver gate.
  const due=mode==='demo'?settings.interval:mode==='live'?settings.interval+POLL_MARGIN:Math.min(state.delay,settings.interval);
  pollTimer=setTimeout(()=>poll(gen),Math.max(0,due-(performance.now()-started)));
}
const days=['Mo','Di','Mi','Do','Fr','Sa','So'].map(day=>{
  const el=document.createElement('span');
  el.textContent=day;
  $('.days').append(el);
  return el;
});
const dateFormat=new Intl.DateTimeFormat('de-DE',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
const pad=n=>String(n).padStart(2,'0');
let clockTimer, lastDay, lastHour;
function clock(){
  const d=new Date();
  const hm=pad(d.getHours())+':'+pad(d.getMinutes());
  if($('#hm').textContent!==hm) $('#hm').textContent=hm;
  $('#sec').textContent=pad(d.getSeconds());
  if(!source&&settings.night&&lastHour!==d.getHours())adapt();
  lastHour=d.getHours();
  if(lastDay!==d.toDateString()){
    lastDay=d.toDateString();
    $('#date').textContent=dateFormat.format(d);
    days.forEach((el,i)=>el.classList.toggle('today',i===(d.getDay()+6)%7));
  }
  clockTimer=setTimeout(clock,1010-d.getMilliseconds());
}

// Draw at configuration changes only. The moving layer is transparent.
function paint(canvas,rgb,overlay){
  const size=Math.min(1800,Math.ceil($('figure').getBoundingClientRect().width*devicePixelRatio*1.35));
  if(!size) return;
  canvas.width=canvas.height=size;
  const c=canvas.getContext('2d');
  c.setTransform(size/1000,0,0,size/1000,size/2,size/2);
  const rad=Math.PI/180;
  const ink=a=>'rgba('+rgb+','+a+')';
  function arc(r,w,alpha,start=0,len=360,color=ink(alpha)){
    c.strokeStyle=color;c.lineWidth=w;c.beginPath();c.arc(0,0,r,start*rad,(start+len)*rad);c.stroke();
  }
  function ray(angle,r,length,width,alpha){
    c.save();c.rotate(angle*rad);c.fillStyle=ink(alpha);c.fillRect(r,-width/2,length,width);c.restore();
  }
  function disk(r,stops){
    const g=c.createRadialGradient(0,0,0,0,0,r);
    for(const [at,color] of stops)g.addColorStop(at,color);
    c.fillStyle=g;c.beginPath();c.arc(0,0,r,0,2*Math.PI);c.fill();
  }
  if(overlay){
    for(let i=0;i<3;i++){
      const a=i*120;
      arc(394,4,.9,a,31);arc(394,2,.4,a+34,8);
      for(let j=0;j<18;j++)ray(a+44+j*1.1,390,9,3,(18-j)/24);
      arc(280,5,.88,a+44,27);arc(276,1,.65,a+44,43);
      ray(a,381,23,4,1);
    }
    return;
  }
  disk(500,[[0,ink(.32)],[.55,ink(.1)],[1,ink(0)]]);
  for(let i=0;i<360;i+=2){
    ray(i,409,i%30===0?22:i%10===0?13:5,i%30===0?3:1.6,i%10===0?.85:.35);
    ray(i,308,i%6===0?13:8,2,.5);
  }
  arc(405,1,.5);arc(383,1,.32);arc(325,1,.45);
  for(let i=0;i<12;i++){
    const a=30*i;
    arc(442,1,.32,a+3,24);
    arc(372,2,.55,a+1,28);
    arc(358,17,.08,a+2,26);
    arc(348,1,.4,a+2,26);
    for(let j=0;j<16;j++) ray(a+3+1.6*j,352,12,4,j<9?.52:.16);
    c.save();c.rotate(a*rad);c.translate(462,0);c.rotate(-a*rad);
    c.font='15px Consolas, monospace';c.textAlign='center';c.fillStyle=ink(.76);
    c.fillText(String((a+90)%360).padStart(3,'0'),0,5);c.restore();
  }
  for(let i=0;i<4;i++){
    const a=i*90;
    arc(336,4,.85,a-12,24);arc(336,2,.28,a+14,62);
    ray(a,435,12,1,.45);
    for(const s of [-1,1])ray(a+s*2,435,8,2,1);
  }
  disk(300,[[0,'#000814'],[.82,'#06131e'],[.96,'#122634'],[1,'#01050b']]);
  arc(300,2,.65);arc(289,7,.16);arc(261,2,.7);
  for(let i=0;i<60;i++)ray(6*i,265,6,i%5?2:6,.65);
  // Machined jackets, luminous winding and radial ribs.
  for(let i=0;i<12;i++){
    const a=i*30;
    arc(220,67,.16,a+1,28);
    arc(252,3,.68,a+1,28);
    arc(245,5,.32,a+4,22);
    c.shadowColor=ink(.95);c.shadowBlur=size*.018;
    arc(219,36,.96,a+4,22);
    c.shadowBlur=0;
    for(let j=0;j<18;j++)ray(a+5+j*1.17,201,36,1.8,.4);
    arc(219,24,1,a+5,20,'rgba(239,255,255,.62)');
    arc(219,8,1,a+5,20,'#efffff');
    for(let j=0;j<19;j++)arc(219,36,1,a+5+j*1.1,.29,'#07212e77');
    arc(192,5,.58,a+4,22);
    arc(220,64,1,a-2,4,'#102232');
    ray(a,193,53,3,.6);ray(a,249,5,4,.98);
  }
  arc(180,2,.8);arc(171,9,.24);
  for(let i=0;i<120;i++)ray(i*3,149,i%5?11:16,2,.8);
  arc(143,2,.75);
  disk(140,[[0,ink(.85)],[.5,ink(.25)],[.86,ink(.07)],[1,ink(.55)]]);
  for(let i=0;i<3;i++)arc(133,5,.9,i*120+35,110);
  c.lineJoin='round';
  c.beginPath();c.moveTo(-99,-57);c.lineTo(99,-57);c.lineTo(0,114);c.closePath();
  c.shadowBlur=size*.026;c.shadowColor=ink(1);c.strokeStyle=ink(1);c.lineWidth=17;c.stroke();
  c.strokeStyle='#eaffff';c.lineWidth=5;c.stroke();
  c.fillStyle=ink(.55);c.fill();
  c.shadowBlur=0;
  disk(100,[[0,'white'],[.18,'#f8ffff'],[.41,ink(.7)],[1,ink(0)]]);
  arc(124,1,.6);
}
let paused=false,fps=30,frame=0,timer=0,last=0,angle=0,dirty=true;
const stopped=()=>paused||document.hidden;
const rotor=$('#rotor'),base=$('#reactor'),halo=$('#halo');
const modes={
  // normalized brightness, angular speed, pulse Hz, glow amplitude
  idle:[.50,.38,.16,.12],
  active:[.78,1,.34,.23],
  high:[1,1.7,.64,.40],
  gaming:[.55,.28,0,0],
  warning:[1,1.2,.72,.44],
  night:[0,.18,.1,.05],
  offline:[.91,1,0,0],
  manual:[1,1,0,0]
};
let speed=1,phase=0,pulse=0,glow=0,target=modes.offline,game=false,tinted=false;
function adapt(){
  const state=controller.update(sample,settings,performance.now(),new Date().getHours());
  target=modes[state.mode];
  game=state.game;
  if(window.Nexus)Nexus.state(state);
  const warn=state.warning&&settings.tint;
  if(warn!==tinted){tinted=warn;dirty=true}
  if(dirty&&!stopped())draw();
  document.body.classList.toggle('hot',state.warning);
  write($('.dot'),state.warning?'Temperaturwarnung':state.uncertain?'Warnung ungeklärt':'Lokaler Betrieb');
  document.body.classList.toggle('uncertain',state.uncertain);
  if(!settings.motion){
    speed=target[1];pulse=glow=0;
    halo.style.opacity=0;
  }
  const lo=Math.min(settings.floor,settings.ceiling);
  const hi=Math.max(settings.floor,settings.ceiling);
  const light=(lo+(hi-lo)*target[0])/100;
  for(const el of [base,rotor]){
    el.style.transitionDuration=stopped()||!settings.motion?'0s':settings.transition+'s';
    el.style.transitionProperty='opacity';
    el.style.opacity=el===base?light:light*(.65+.35*target[0]);
  }
}
function spin(now){
  if(stopped()||(window.Nexus&&Nexus.isStill()))return;
  if(last){
    const dt=Math.min(now-last,250);
    const k=1-Math.exp(-dt*3/(settings.transition*1000));
    speed+=(target[1]-speed)*k;
    angle=(angle+dt*settings.motion*.00022*speed)%360;
    rotor.style.transform='rotate('+angle+'deg)';
    if(target[3]||glow>.001){
      pulse+=(target[2]-pulse)*k;
      glow+=(target[3]-glow)*k;
      phase=(phase+dt*pulse*.002*Math.PI)%(2*Math.PI);
      halo.style.opacity=glow>.001?glow*(.5+.5*Math.sin(phase)):0;
    }
  }
  last=now;
  const rate=Math.min(fps,settings.fpslimit,game?8:30);
  timer=setTimeout(()=>{frame=requestAnimationFrame(spin)},1000/rate);
}
function sync(){
  clearTimeout(clockTimer);
  clearTimeout(timer);
  // Void a poll that is still waiting for its fetch before a new loop starts.
  pollGen++;
  clearTimeout(pollTimer);
  pollTimer=undefined;
  cancelAnimationFrame(frame);
  last=0;
  if(window.Nexus)Nexus.sync(stopped());
  const mode=modeOf(settings);
  if(activeMode!==mode){activeMode=mode;resetDataPath();}
  if(stopped()){
    base.style.transitionDuration=rotor.style.transitionDuration='0s';
    feed.clear();feed.next=0;controller.reset();receiver.reset();demoSource.reset();sample={};
    diagnostics();linkPanel(receiver.status());
    return;
  }
  diagnostics();
  // Live off: no polling, no fetch, and the panel must not keep ONLINE.
  if(mode==='offline'&&source===null){sample={};receiver.reset();diagnostics();linkPanel(receiver.status());}
  if(mode==='demo'||source||mode==='live')poll(pollGen);
  else adapt();
  clock();
  if(settings.motion&&!(window.Nexus&&Nexus.isStill()))frame=requestAnimationFrame(spin);
}
const buttons=themes.map(([title,rgb],i)=>{
  const button=document.createElement('button');
  button.title=title;
  button.setAttribute('aria-label',title);
  button.style.setProperty('--c','rgb('+rgb+')');
  button.onclick=()=>applyUserProperties({theme:{value:i},custom:{value:false}});
  $('nav').append(button);
  return button;
});
function draw(){
  const {theme,custom,accent,scale}=settings;
  const [name,color]=themes[theme];
  const rgb=tinted?[255,98,52]:custom?accent:color;
  root.style.setProperty('--rgb',rgb.join(','));
  root.style.setProperty('--zoom',scale/100);
  const portrait=innerWidth/innerHeight<=1.2;
  root.style.fontSize=Math.min(innerWidth/(portrait?59:100),innerHeight/(portrait?85:46))+'px';
  $('#scheme').textContent=custom?'Individuell':name;
  buttons.forEach((b,i)=>b.setAttribute('aria-pressed',!custom&&i===theme));
  paint($('#reactor'),rgb,false);
  paint($('#rotor'),rgb,true);
  dirty=false;
  if(window.Nexus)Nexus.themeChanged();
}
function applyUserProperties(p){
  const ranges={"theme":[0,3],"motion":[0,100],"brightness":[35,125],"scale":[75,115],"floor":[15,100],"ceiling":[15,100],"sensitivity":[50,150],"transition":[1,10],"cpuwarn":[65,99],"gpuwarn":[60,92],"begin":[0,23],"end":[0,23],"fpslimit":[5,30],"interval":[500,2000],"preset":[0,3],"audiotype":[0,4],"audiosens":[50,300],"bgdim":[0,100],"perfmode":[0,2]};
  for(const [key,[min,max]] of Object.entries(ranges)){
    const value=Number(p[key]?.value);
    if(Number.isFinite(value))settings[key]=limit(Math.round(value),min,max);
  }
  // TTL: only the agreed 2 s or 5 s. Invalid text keeps the current value.
  const ttl=Number(p.ttl?.value);
  if(ttl===2||ttl===5)settings.ttl=ttl;
  for(const key of Object.keys(settings))if(typeof settings[key]==='boolean'&&typeof p[key]?.value==='boolean')settings[key]=p[key].value;
  if(typeof p.accent?.value==='string'){
    const parts=p.accent.value.trim().split(/\s+/).map(Number);
    if(parts.length===3&&parts.every(Number.isFinite))settings.accent=parts.map(x=>Math.round(limit(x,0,1)*255));
  }
  for(const id of ['compact','swap','inset'])document.body.classList.toggle(id,settings[id]);
  $('aside').hidden=!settings.panel;
  $('main').style.opacity=Math.min(settings.brightness/100,1);
  $('main').style.filter=settings.brightness>100?'brightness('+settings.brightness+'%)':'none';
  dirty=dirty||['theme','custom','accent','scale','inset'].some(k=>k in p);
  if(window.Nexus)Nexus.apply(p);
  sync();
}
window.wallpaperPropertyListener={
  applyUserProperties,
  applyGeneralProperties(p){
    if(Number.isFinite(Number(p.fps))&&Number(p.fps)>0){fps=Math.min(30,Number(p.fps));if(window.Nexus)Nexus.setHostFps(fps);sync()}
  },
  setPaused(value){paused=Boolean(value);sync()}
};
document.addEventListener('visibilitychange',sync);
window.addEventListener('resize',()=>{dirty=true;sync()});
if(window.Nexus)Nexus.attach({getSettings:()=>settings});
sync();
