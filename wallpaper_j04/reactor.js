'use strict';
// Transport-independent, bounded projection. This validator is not authentication.
const Reactor = (()=>{
  const units={
    cpu:['%',0,100],gpu:['%',0,100],cpuTemp:['C',-30,130],gpuTemp:['C',-30,130],
    ram:['B',0,2**50],ramTotal:['B',1,2**50],vram:['B',0,2**50],vramTotal:['B',1,2**50],
    fan1:['rpm',0,20000],fan2:['rpm',0,20000],fan3:['rpm',0,20000],fan4:['rpm',0,20000],
    nvme:['C',-30,130],gaming:['bool',0,1],gpuPower:['W',0,2000],gpuClock:['MHz',0,10000]
  };
  const exact=(obj,keys)=>obj && Object.getPrototypeOf(obj)===Object.prototype &&
    Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k));
  // V1 uses only fixed ASCII keys, unit labels, hex and numbers. No free text.
  // Check size before decoding. All allowed property names are globally distinct.
  function parse(bytes){
    if(!(bytes instanceof Uint8Array)||bytes.byteLength<2||bytes.byteLength>4096)
      throw Error('size');
    const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
    if(/[^\x20-\x7e\t\r\n]|\\/.test(raw))throw Error('encoding');
    const seen=new Set();
    const tokens=/"([a-zA-Z0-9%]{1,32})"|-?(?:0|[1-9]\d*)(?:\.\d{1,12})?|null|[\s{}\[\],:]/gy;
    let pos=0,depth=0;
    while(pos<raw.length){
      const token=tokens.exec(raw);
      if(!token)throw Error('token');
      pos=tokens.lastIndex;
      if(token[1] && /^\s*:/.test(raw.slice(pos))){
        if(seen.has(token[1]))throw Error('duplicate key');
        seen.add(token[1]);
      }
      if(token[0]==='['||token[0]==='{'){
        if(++depth>3)throw Error('depth');
      }else if(token[0]===']'||token[0]==='}')depth--;
      else if(/^-?\d/.test(token[0])){
        const n=token[0];
        if(n.length>24||Number(n)===0&&n.startsWith('-')||
          (n.includes('.')&&Number.isInteger(Number(n))&&!/\.0+$/.test(n)))throw Error('precision');
      }
    }
    return JSON.parse(raw);
  }
  function decode(bytes,wall){
    const f=parse(bytes);
    if(!exact(f,['version','session','seq','at','profile','values'])||f.version!==1||
      typeof f.session!=='string'||!/^([a-f0-9]{32})$/.test(f.session)||
      !Number.isSafeInteger(f.seq)||f.seq<0||!Number.isSafeInteger(f.at)||
      !['normal','eco'].includes(f.profile)||!exact(f.values,Object.keys(units)))throw Error('header');
    const age=wall-f.at;
    if(f.at<=0||age<0||age>=(f.profile==='eco'?12000:3000))throw Error('age');
    const fields={};
    for(const [id,[unit,min,max]] of Object.entries(units)){
      const sample=f.values[id];
      if(sample===null)continue;
      // v1: [Wert, Einheit, Alter_ms]; neu: plus Änderungs_ms als viertes Element.
      if(!Array.isArray(sample)||(sample.length!==3&&sample.length!==4)||sample[1]!==unit)throw Error('unit');
      const [v,,ms]=sample;
      if(!Number.isFinite(v)||v<min||v>max||(unit!=='C'&&unit!=='%'&&unit!=='W'&&!Number.isSafeInteger(v))||
        !Number.isSafeInteger(ms)||ms<0||ms>60000)throw Error('range');
      const ttl=f.profile==='eco'?12000:/^(gpu|vram)/.test(id)?3000:2000;
      if(age+ms<ttl)fields[id]={value:v,left:ttl-age-ms};
    }
    for(const key of ['ram','vram']){
      const total=fields[key+'Total'];
      if(Boolean(f.values[key])!==Boolean(f.values[key+'Total']))throw Error('unpaired');
      if(f.values[key]&&f.values[key].length===3&&f.values[key][2]!==f.values[key+'Total'][2])throw Error('timing');
      if(total&&fields[key]?.value>total.value)throw Error('memory');
    }
    return {session:f.session,seq:f.seq,at:f.at,fields};
  }
  // Only accept NEW authenticated messages here. Repeated UI reads use snapshot().
  class Feed{
    constructor(){
      this.latest=null;
      this.next=0;
      this.failures=0;
      this.session=null;
      this.retired=new Set();
      this.sequence=-1;
      this.timestamp=-1;
    }
    clear(){this.latest=null}
    // Binding comes from trusted pairing, never from an incoming frame.
    bind(id){
      if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)||/^0+$/.test(id)||
         this.retired.has(id))throw Error('session');
      if(this.session!==id){
        // No eviction and subsequent acceptance of old sessions.
        if(this.retired.size>=32)throw Error('pair again');
        if(this.session!==null)this.retired.add(this.session);
        this.session=id;
        this.sequence=-1;
        this.timestamp=-1;
        // A new session must not inherit the old source's backoff.
        this.next=0;
        this.failures=0;
        this.clear();
      }
    }
    accept(bytes,now,wall){
      const frame=decode(bytes,wall);
      if(!this.session||frame.session!==this.session)throw Error('binding');
      if(frame.seq<=this.sequence||frame.at<this.timestamp)throw Error('order');
      this.sequence=frame.seq;
      this.timestamp=frame.at;
      this.latest={...frame,received:now,wall};
    }
    poll(read,now,wall,interval){
      if(now<this.next)return;
      try{
        const message=read();
        // An empty mailbox is not a disconnect, nor a new freshness proof.
        if(message===undefined){
          this.next=now+interval;
          return;
        }
        if(message===null)throw Error('disconnect');
        this.accept(message,now,wall);
        this.failures=0;
        this.next=now+interval;
      }catch{
        this.clear();
        this.next=now+Math.min(30000,1000*2**this.failures);
        this.failures=Math.min(5,this.failures+1);
      }
    }
    snapshot(now,wall){
      const f=this.latest,data={};
      let delay=this.next-now;
      if(f){
        if(now<f.received||wall<f.wall){this.clear()}
        else{
          const elapsed=Math.max(now-f.received,wall-f.wall);
          for(const [key,item] of Object.entries(f.fields)){
            // Purge expired values. A later wall-clock adjustment cannot revive them.
            if(elapsed>=item.left){delete f.fields[key];continue}
            data[key]=item.value;
            delay=Math.min(delay,item.left-elapsed);
          }
          if(!Object.keys(data).length)this.clear();
        }
      }
      return {data,delay:Math.max(1,Math.ceil(delay)),online:Object.keys(data).length>0};
    }
  }
  // Opt-in live client. No transport is built in; the caller supplies read().
  // read() must return at once: undefined = no frame yet, Uint8Array = frame,
  // throw = failure. An Error may carry code offline|timeout|denied|schema.
  class Link {
    constructor(options = {}) {
      this.enabled = options.enabled === true;
      this.read = typeof options.read === 'function' ? options.read : null;
      this.feed = new Feed();
      this.attempts = 0;
      this.successes = 0;
      this.seen = false;
      this.error = null;
      this.lastGood = null;
    }
    // Pairing comes from a trusted source, never from a frame.
    bind(id) {
      this.feed.bind(id);
      this.seen = false;
      this.error = null;
      this.lastGood = null;
    }
    // One attempt. False when the switch is off or no transport is set.
    poll(now, wall, interval) {
      if (!this.enabled || !this.read) return false;
      if (now < this.feed.next) return false;
      const read = this.read;
      const before = this.feed.failures;
      const beforeSeq = this.feed.sequence;
      this.attempts++;
      this.feed.poll(() => {
        try {
          const message = read();
          if (message instanceof Uint8Array) {
            this.successes++;
            this.seen = true;
            this.error = null;
          } else if (message === null) this.error = 'offline';
          else if (message !== undefined) this.error = 'schema';
          return message;
        } catch (error) {
          this.error = (error && error.code) || 'error';
          throw error;
        }
      }, now, wall, interval);
      if (this.feed.failures > before && this.error === null) this.error = 'schema';
      if (this.feed.sequence > beforeSeq) this.lastGood = wall;
      return true;
    }
    status(now, wall) {
      if (!this.enabled) return { data: {}, online: false, delay: 1, state: 'aus' };
      if (!this.read) return { data: {}, online: false, delay: 1000, state: 'kein Transport' };
      const state = this.feed.snapshot(now, wall);
      let label;
      if (state.online) label = 'verbunden';
      else if (this.error === 'denied') label = 'Zugriff verweigert';
      else if (this.error === 'timeout') label = 'Core antwortet nicht';
      else if (this.error === 'offline') label = this.seen ? 'Verbindung verloren' : 'Core nicht gestartet';
      else if (this.error === 'schema') label = 'Daten abgelehnt';
      else if (this.seen) label = 'Daten veraltet';
      else if (this.feed.failures) label = 'keine Verbindung';
      else label = 'warten';
      return { ...state, state: label };
    }
    reset() {
      this.feed.clear();
      this.feed.next = 0;
      this.feed.failures = 0;
      this.feed.sequence = -1;
      this.feed.timestamp = -1;
      this.attempts = 0;
      this.lastGood = null;
      this.successes = 0;
      this.seen = false;
      this.error = null;
    }
  }
  function night(h,start,end){
    return start>end?h>=start||h<end:h>=start&&h<end;
  }
  class Controller{
    constructor(){this.alarms=new Set();this.reset()}
    reset(){this.level=0;this.hot=false;this.load=0;this.last=null}
    update(d,opts,now,hour){
      const active=Object.keys(d).length>0;
      if(!active)this.reset();
      const delta=Math.min(2500,Math.max(0,now-(this.last??now)));
      this.last=now;
      // Only a valid reading from the same sensor may clear its latch.
      let missing=false,high=false;
      for(const sensor of ['cpu','gpu']){
        const value=d[sensor+'Temp'];
        if(value==null){missing ||= this.alarms.has(sensor);continue}
        const threshold=opts[sensor+'warn'];
        if(value>=threshold)this.alarms.add(sensor);
        else if(value<threshold-4)this.alarms.delete(sensor);
        high ||= this.alarms.has(sensor);
      }
      this.hot=opts.warning&&high;
      const target=Math.min(100,Math.max(d.cpu??0,d.gpu??0)*opts.sensitivity/100);
      this.load+=(target-this.load)*(1-Math.exp(-delta/3500));
      if(this.load>=76)this.level=2;
      else if(this.load<18)this.level=0;
      else if(this.load>=28&&this.level===0||this.load<62&&this.level===2)this.level=1;
      const game=opts.gaming&&d.gaming===1;
      const dark=opts.night&&night(hour,opts.begin,opts.end);
      let mode=!opts.auto?'manual':game?'gaming':dark?'night':!active?'offline':['idle','active','high'][this.level];
      if(this.hot)mode='warning';
      return {mode,game,warning:this.hot,uncertain:opts.warning&&missing};
    }
  }
  return {Feed,Controller,Link,night,units};
})();
if(typeof module!=='undefined')module.exports=Reactor;
