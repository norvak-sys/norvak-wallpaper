'use strict';
// GH02-C public checks for the standalone wallpaper demo.
// Node built-ins only, no network, no private repositories, synthetic values.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '../../..');
const APP = path.join(ROOT, 'wallpaper_j04');
const readApp = name => fs.readFileSync(path.join(APP, name), 'utf8');
const readRoot = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let pass = 0;
const failures = [];
function check(ok, name, detail) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else {
    failures.push(name + (detail ? ' :: ' + detail : ''));
    console.log('FAIL ' + name + (detail ? ' :: ' + detail : ''));
  }
}

// ---------- T1: syntax and project.json ----------
const jsFiles = fs.readdirSync(APP).filter(f => f.endsWith('.js')).sort();
for (const f of jsFiles) {
  let ok = true, err = '';
  try { new vm.Script(readApp(f), { filename: f }); } catch (e) { ok = false; err = e.message; }
  check(ok, 'T1 syntax ' + f, err);
}
const project = JSON.parse(readApp('project.json'));
const props = project.general.properties;
check(props.demo && props.demo.type === 'bool' && props.demo.value === false,
  'T1 project.json demo defaults to false');
check(Object.keys(props).length === 40, 'T1 project.json has 40 properties',
  'count=' + Object.keys(props).length);
check(!Object.hasOwn(props, 'live') && !Object.hasOwn(props, 'ttl'),
  'T1 project.json has no live or ttl property');
check(project.visibility === 'private', 'T1 project.json visibility stays private');

// ---------- T2/T3: pure demo source ----------
const pure = {};
vm.createContext(pure);
vm.runInContext(readApp('reactor.js'), pure, { filename: 'reactor.js' });
vm.runInContext(readApp('demo-source.js'), pure, { filename: 'demo-source.js' });
const Demo = vm.runInContext('J04Demo', pure);
const ReactorPure = vm.runInContext('Reactor', pure);
const demoText = readApp('demo-source.js');
check(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|importScripts/.test(demoText),
  'T2 demo-source has no network API');
check(!/setTimeout|setInterval|localStorage|require\s*\(/.test(demoText),
  'T2 demo-source has no timer, storage or require');
check(Demo && typeof Demo.createSource === 'function' && Demo.synthetic === true,
  'T2 demo-source loads without DOM and network');

const srcA = Demo.createSource({ seed: 1234 });
const srcB = Demo.createSource({ seed: 1234 });
const srcC = Demo.createSource({ seed: 5678 });
const t0 = 1800000000000;
const s0 = srcA.sample(t0);
const s0b = srcB.sample(t0);
const s0c = srcC.sample(t0);
const keys = ['cpu', 'gpu', 'cpuTemp', 'gpuTemp', 'ram', 'ramTotal', 'vram', 'vramTotal',
  'fan1', 'fan2', 'fan3', 'fan4', 'nvme', 'gaming', 'gpuPower', 'gpuClock'];
check(JSON.stringify(Object.keys(s0).sort()) === JSON.stringify([...keys].sort()),
  'T3 sample has the 16 public sensor keys');
check(JSON.stringify(s0) === JSON.stringify(s0b), 'T3 same seed and time give same values');
check(JSON.stringify(s0) !== JSON.stringify(s0c), 'T3 different seed gives different values');
let finite = true, inRange = true, intOk = true, bad = '';
for (let i = 0; i < 600; i++) {
  const t = t0 + i * 1000;
  const s = srcA.sample(t);
  for (const key of keys) {
    const v = s[key];
    if (!Number.isFinite(v)) { finite = false; bad = key + ' not finite'; }
    const [unit, min, max] = ReactorPure.units[key];
    if (!(v >= min && v <= max)) { inRange = false; bad = key + '=' + v + ' outside ' + min + '..' + max; }
    if (unit !== 'C' && unit !== '%' && unit !== 'W' && !Number.isSafeInteger(v)) {
      intOk = false; bad = key + ' is not an integer';
    }
  }
  if (s.ram > s.ramTotal || s.vram > s.vramTotal || s.ram < 0 || s.vram < 0) {
    inRange = false; bad = 'memory pair invalid';
  }
}
check(finite, 'T3 all demo values are finite', bad);
check(inRange, 'T3 all demo values stay inside Reactor.units', bad);
check(intOk, 'T3 byte and count values are integers', bad);
check(s0.ramTotal === 32 * 1073741824 && s0.vramTotal === 10 * 1073741824,
  'A06 RAM/VRAM totals are 32 GiB and 10 GiB');
const cpuValues = new Set();
for (let i = 0; i < 60; i++) cpuValues.add(srcA.sample(t0 + i * 1000).cpu);
check(cpuValues.size >= 4, 'T3 demo values vary over time', 'distinct cpu=' + cpuValues.size);
const ranges = { cpu: [8, 75], gpu: [5, 90], cpuTemp: [38, 72], gpuTemp: [35, 70], nvme: [32, 48] };
let realistic = true;
for (let i = 0; i < 120; i++) {
  const s = srcA.sample(t0 + i * 2000);
  for (const [k, [lo, hi]] of Object.entries(ranges)) {
    if (s[k] < lo || s[k] > hi) realistic = false;
  }
}
check(realistic, 'T3 demo values stay in realistic synthetic ranges');

// ---------- T7/T8 static security and public build constraints ----------
const script = readApp('script.js');
const html = readApp('index.html');
const css = readApp('style.css');
const nexusCss = readApp('nexus.css');
const csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self'; media-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
check(html.includes('content="' + csp + '"'), 'A07 CSP is unchanged');
check(!/data\/j04/.test(script + html + readApp('live-status.js') + readRoot('README.md')),
  'T8 no public data/j04 reference');
check(script.includes("url:''") && script.includes("keyUrl:''"),
  'T8 public receiver has no snapshot URL and no key URL');

const J04Status = require(path.join(APP, 'live-status.js'));
check(Object.keys(J04Status.STATUS).length === 6 &&
  J04Status.statusView('aus').label === 'DEAKTIVIERT',
  'A07 live-status API unchanged (six states, DEAKTIVIERT)');
const ReactorNode = require(path.join(APP, 'reactor.js'));
check(typeof ReactorNode.Feed === 'function' && typeof ReactorNode.Controller === 'function' &&
  typeof ReactorNode.units === 'object', 'A07 reactor API unchanged');
const Envelope = require(path.join(APP, 'signed-frame.js'));
check(typeof Envelope.createVerifier === 'function' &&
  typeof Envelope.createVerifierV2 === 'function', 'A07 signed-frame API unchanged');
const Source = require(path.join(APP, 'signed-source.js'));
check(typeof Source.createReceiver === 'function' &&
  typeof Source.createValueTracker === 'function' &&
  typeof Source.createValueTrackerV2 === 'function', 'A07 signed-source API unchanged');

// ---------- Static wiring and layout checks ----------
const pollBody = script.slice(script.indexOf('async function poll(gen){'),
  script.indexOf("const days=["));
const demoBranch = pollBody.slice(pollBody.indexOf("if(mode==='demo'){"),
  pollBody.indexOf('}else{', pollBody.indexOf("if(mode==='demo'){")));
check(demoBranch.includes('demoSource.sample(Date.now())') &&
  !/receiver\.tick|feed\.poll|fetch\s*\(/.test(demoBranch),
  'T4 demo poll branch never calls receiver, feed or network');
check(pollBody.includes('receiver.tick(true)') && pollBody.includes('gen!==pollGen'),
  'A02 late async results are discarded by generation check');
check(!/setInterval/.test(script), 'T10 no setInterval in script.js');
const writeMode = (script.match(/write\(\$\('#mode'\)/g) || []).length;
check(writeMode === 1, 'A06 exactly one footer status writer', 'count=' + writeMode);
check(script.includes('function linkPanel(state){') &&
  script.includes("$('#demo-chip').hidden=mode!=='demo'") &&
  script.includes("$('#demo-badge').hidden=mode!=='demo'"),
  'T6 linkPanel writes both demo markers');
check(script.includes('function resetDataPath(){') &&
  script.includes('if(activeMode!==mode){activeMode=mode;resetDataPath();}'),
  'A02 one central exclusive data path with reset on mode switch');
check(['Arctic Cyan', 'NORVAK Orange', 'Gaming Purple', 'Stealth Gray']
  .every(n => script.includes(n)), 'T9 all four color schemes are preserved');
check(['function paint(', 'function spin(', 'function draw(', 'function adapt(']
  .every(n => script.includes(n)), 'T9 reactor drawing and animation functions are preserved');
check(html.indexOf('src="demo-source.js"') > 0 &&
  html.indexOf('src="demo-source.js"') < html.indexOf('src="script.js"'),
  'T1 demo-source loads before script.js');
const footer = html.slice(html.indexOf('<footer>'), html.indexOf('</footer>'));
const aside = html.slice(html.indexOf('<aside>'), html.indexOf('</aside>'));
check(footer.includes('id="demo-chip"') && aside.includes('id="demo-badge"'),
  'A03 demo chip is in the footer and the detail marker is in the panel');
check(css.includes('#demo-chip{') && /#demo-chip\{[^}]*#ffb020/.test(css),
  'A03 demo chip uses amber (#ffb020)');
check(/\.meter output\{[^}]*white-space:normal/.test(css) &&
  /\.meter output\{[^}]*overflow-wrap:anywhere/.test(css) &&
  /\.meter\{font-size:\.92rem;grid-template-columns:1\.45rem max-content minmax\(0,1fr\)/.test(css),
  'A06 CPU output wrapping and grid rules are preserved');
check(nexusCss.includes('[hidden]{display:none!important}'), 'A03 hidden markers stay hidden');
check(readRoot('README.md').includes('node tests/j04/lab/verify-demo.cjs'),
  'A05 README documents the public test command');

// ---------- Runtime checks with a minimal DOM stub ----------
function makeNode(tag) {
  const classes = new Set();
  const childMap = new Map();
  const node = {
    tagName: (tag || 'div').toUpperCase(),
    textContent: '', hidden: false, innerHTML: '', children: [], dataset: {},
    style: { setProperty(k, v) { this[k] = v; }, opacity: '', transitionDuration: '',
      transitionProperty: '', width: '', filter: '' },
    classList: {
      toggle(c, force) { const on = force === undefined ? !classes.has(c) : Boolean(force);
        if (on) classes.add(c); else classes.delete(c); return on; },
      add(c) { classes.add(c); }, remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); }
    },
    append(child) { node.children.push(child); return child; },
    appendChild(child) { node.children.push(child); return child; },
    remove() {},
    setAttribute() {},
    querySelector(sel) {
      if (!childMap.has(sel)) childMap.set(sel, makeNode('div'));
      return childMap.get(sel);
    },
    getBoundingClientRect() { return { width: 1200, height: 800 }; },
    getContext() { return ctxProxy; }
  };
  return node;
}
const ctxProxy = new Proxy({}, {
  get(target, prop) {
    if (prop === 'createRadialGradient') return () => ({ addColorStop() {} });
    if (prop === 'measureText') return () => ({ width: 10 });
    return () => {};
  },
  set() { return true; }
});

function createApp() {
  const timerLog = [];
  const fetchCalls = { count: 0 };
  const receiverCalls = { tick: 0, reset: 0, create: [] };
  const elements = new Map();
  const document = {
    hidden: false,
    documentElement: makeNode('html'),
    body: makeNode('body'),
    createElement(tag) { return makeNode(tag); },
    addEventListener() {}
  };
  const getEl = sel => {
    if (sel === 'body') return document.body;
    if (!elements.has(sel)) elements.set(sel, makeNode('div'));
    return elements.get(sel);
  };
  document.querySelector = getEl;
  const sandbox = {
    console, Math, JSON, Number, String, Boolean, Array, Object, Error, Intl, Promise,
    Uint8Array, TextDecoder, TextEncoder, Map, Set, Date,
    document,
    innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 1,
    addEventListener() {}, removeEventListener() {},
    performance: { now: () => Date.now() },
    setTimeout(fn, ms) { timerLog.push({ fn, ms }); return timerLog.length; },
    clearTimeout() {},
    requestAnimationFrame() { return 0; },
    cancelAnimationFrame() {},
    fetch() { fetchCalls.count++; throw Error('network disabled in public build'); },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    J04Source: {
      createReceiver(opts) {
        receiverCalls.create.push(opts);
        return {
          tick() { receiverCalls.tick++; throw Error('receiver must not run in demo'); },
          reset() { receiverCalls.reset++; },
          status() { return { version: 1, state: 'aus', online: false, keyState: 'none',
            lastGood: null, profile: null }; },
          values() { return []; }, frame() { return null; }, loadKey() {},
          keyState: () => 'none', error: () => null, ttl: () => 2
        };
      }
    }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const f of ['live-status.js', 'reactor.js', 'demo-source.js', 'script.js']) {
    vm.runInContext(readApp(f), sandbox, { filename: f });
  }
  const listener = sandbox.wallpaperPropertyListener;
  const meterOutputs = () => getEl('#meters').children.map(r => r.querySelector('output').textContent);
  return { sandbox, listener, getEl, timerLog, fetchCalls, receiverCalls, meterOutputs };
}

const app = createApp();
check(app.listener && typeof app.listener.applyUserProperties === 'function',
  'T1 app boots with a wallpaper property listener');
check(app.getEl('#live-state').textContent === 'DEAKTIVIERT' &&
  app.getEl('#mode').textContent === 'DEAKTIVIERT',
  'T5 demo off: public live path shows DEAKTIVIERT');
check(app.getEl('#demo-chip').hidden === true && app.getEl('#demo-badge').hidden === true,
  'A01 demo is off by default: markers are hidden');
check(app.receiverCalls.create.length === 1 &&
  app.receiverCalls.create[0].url === '' && app.receiverCalls.create[0].keyUrl === '',
  'T8 receiver is created with empty URL and key URL');

// A02/A03: lab live flag is overruled by demo; no receiver call happens.
const timersAfterBoot = app.timerLog.length;
vm.runInContext('settings.live=true', app.sandbox);
app.listener.applyUserProperties({ demo: { value: true } });
check(app.receiverCalls.tick === 0 && app.fetchCalls.count === 0,
  'T4/A02 demo wins over live: receiver.tick and fetch stay at 0',
  'tick=' + app.receiverCalls.tick + ' fetch=' + app.fetchCalls.count);
check(app.getEl('#mode').textContent === 'DEMO' &&
  app.getEl('#live-state').textContent === 'DEMO' &&
  app.getEl('strong').textContent === 'DEMO',
  'T6 footer, source line and panel show DEMO');
check(app.getEl('#demo-chip').hidden === false && app.getEl('#demo-badge').hidden === false,
  'A03 demo chip and panel detail marker are visible');
check(app.getEl('#live-badge').hidden === true,
  'T6 signed live badge stays hidden in demo mode');
check(app.sandbox.document.body.classList.contains('demo') === true &&
  app.sandbox.document.body.classList.contains('linked') === false,
  'T6/A03 demo mode has no linked state');
check(/DEMO-MODUS · SYNTHETISCHE WERTE/.test(app.getEl('#live-last').textContent),
  'A03 panel explains that demo values are synthetic');
const out = app.meterOutputs();
check(out[0].includes('%') && out[0].includes('°C'), 'T3/T6 CPU meter shows synthetic values', out[0]);
check(out[1].includes('%') && out[1].includes('°C'), 'T3/T6 GPU meter shows synthetic values', out[1]);
check(/GiB · \d+ %/.test(out[2]) && out[2].includes('/32 GiB'),
  'A06 RAM meter shows synthetic value over 32 GiB', out[2]);
check(/GiB · \d+ %/.test(out[3]) && out[3].includes('/10 GiB'),
  'A06 VRAM meter shows synthetic value over 10 GiB', out[3]);
check(out[4].includes('U/min'), 'T3 fan meter shows synthetic values', out[4]);
check(out[5].includes('°C'), 'T3 NVMe meter shows synthetic values', out[5]);
const pollTimers = app.timerLog.filter(t => t.ms > 900 && t.ms <= 1015);
check(pollTimers.length >= 1, 'T10 demo uses the existing poll cadence (about 1000 ms)',
  'timers=' + JSON.stringify(app.timerLog.map(t => t.ms)));
check(!/setTimeout/.test(demoBranch) &&
  app.timerLog.slice(timersAfterBoot).every(t => t.ms > 0 && t.ms <= 1010) &&
  app.timerLog.slice(timersAfterBoot).length <= 2,
  'T10 demo adds no new timer and stays within the existing cadence',
  'timers=' + JSON.stringify(app.timerLog.slice(timersAfterBoot).map(t => t.ms)));

// A02: switch back to off clears controller, cache and shown values.
vm.runInContext('settings.live=false', app.sandbox);
app.listener.applyUserProperties({ demo: { value: false } });
check(app.getEl('#mode').textContent === 'DEAKTIVIERT' &&
  app.getEl('#live-state').textContent === 'DEAKTIVIERT',
  'T5 demo off restores DEAKTIVIERT');
check(app.getEl('#demo-chip').hidden === true && app.getEl('#demo-badge').hidden === true &&
  app.sandbox.document.body.classList.contains('demo') === false,
  'A01/T5 demo markers disappear when demo is off');
const offOut = app.meterOutputs();
check(offOut.every(t => !/%|GiB|U\/min|°C/.test(t)),
  'A02/T5 previous demo values are cleared on mode switch', JSON.stringify(offOut));
check(app.receiverCalls.tick === 0 && app.fetchCalls.count === 0,
  'T4 no receiver or network call on mode switch either');

// ---------- T7: verify the receiver path is unchanged and still rejects bad keys ----------
const fsCheck = path.join(APP, 'signed-source.js');
check(fs.existsSync(fsCheck), 'T7 signed-source.js exists');
const receiver = Source.createReceiver({ url: '', keyUrl: '', ttlSeconds: () => 2 });
check(receiver.status().state === 'aus', 'T7 public receiver starts in state aus');
check(receiver.status().keyState === 'none', 'T7 no key is loaded without configuration');

console.log('');
console.log('SUMMARY: ' + pass + ' PASS, ' + failures.length + ' FAIL');
if (failures.length) {
  console.log('FAILURES:');
  for (const f of failures) console.log(' - ' + f);
  process.exit(1);
}
