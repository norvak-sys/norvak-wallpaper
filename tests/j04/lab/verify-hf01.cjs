'use strict';
// GH02-C-HF01 behavioral regression checks for the standalone wallpaper demo.
// Node built-ins only, no network, no private fixtures, synthetic values.
// Separate from the existing 77 public checks in verify-demo.cjs.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '../../..');
const APP = path.join(ROOT, 'wallpaper_j04');
const readApp = name => fs.readFileSync(path.join(APP, name), 'utf8');

let pass = 0;
const failures = [];
function check(ok, name, detail) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else {
    failures.push(name + (detail ? ' :: ' + detail : ''));
    console.log('FAIL ' + name + (detail ? ' :: ' + detail : ''));
  }
}
function section(title) { console.log('\n# ' + title); }
const flush = async () => {
  await Promise.resolve();
  await new Promise(resolve => setImmediate(resolve));
  await Promise.resolve();
};

// ---------- Controllable timer scheduler ----------
// Unique IDs, working clearTimeout, fake performance.now(), separate active and
// cleared stores, and a manual fire path for queued callbacks of old generations.
function createScheduler(startMs) {
  let now = startMs;
  let nextId = 1;
  const active = new Map();
  const cleared = new Map();
  const all = [];
  const errors = [];
  const manualFires = [];

  function classify(fn) {
    let text = '';
    try { text = Function.prototype.toString.call(fn); } catch { /* keep empty */ }
    if (/poll\s*\(\s*gen\s*\)/.test(text)) return 'poll';
    if (/function\s+clock\b/.test(text)) return 'clock';
    if (/requestAnimationFrame/.test(text)) return 'anim';
    if (/\[native code\]/.test(text)) return 'guard';
    return 'other';
  }
  function invoke(entry, mode) {
    entry.fired = (entry.fired || 0) + 1;
    entry.invocations = entry.invocations || [];
    entry.invocations.push(mode);
    if (mode === 'manual-late') manualFires.push(entry.id);
    try {
      const result = entry.fn();
      if (result && typeof result.then === 'function') {
        result.catch(error => errors.push(String(error && error.stack || error)));
      }
    } catch (error) {
      errors.push(String(error && error.stack || error));
    }
  }
  const scheduler = {
    setTimeout(fn, ms) {
      const id = nextId++;
      const delay = Math.max(0, Number(ms) || 0);
      const entry = { id, fn, delay, due: now + delay, kind: classify(fn),
        cleared: false, fired: 0, createdAt: now };
      active.set(id, entry);
      all.push(entry);
      return id;
    },
    clearTimeout(id) {
      const entry = active.get(id);
      if (!entry) return;
      active.delete(id);
      entry.cleared = true;
      entry.clearedAt = now;
      cleared.set(id, entry);
    },
    advance(ms) {
      const target = now + ms;
      let guard = 0;
      for (;;) {
        let next = null;
        for (const entry of active.values()) {
          if (entry.due > target) continue;
          if (!next || entry.due < next.due || (entry.due === next.due && entry.id < next.id)) {
            next = entry;
          }
        }
        if (!next) break;
        active.delete(next.id);
        next.firedAt = next.due;
        now = next.due;
        invoke(next, 'advance');
        if (++guard > 10000) throw Error('timer loop in test scheduler');
      }
      now = target;
    },
    fireCleared(id) {
      const entry = cleared.get(id);
      if (!entry) return false;
      invoke(entry, 'manual-late');
      return true;
    },
    activeEntries() { return [...active.values()]; },
    clearedEntries() { return [...cleared.values()]; },
    snapshot() {
      return {
        active: [...active.values()].map(e => ({ id: e.id, kind: e.kind, due: e.due })),
        cleared: [...cleared.values()].map(e => ({ id: e.id, kind: e.kind }))
      };
    },
    now() { return now; },
    all, errors, manualFires
  };
  return scheduler;
}

// ---------- Minimal DOM stub ----------
const ctxProxy = new Proxy({}, {
  get(target, prop) {
    if (prop === 'createRadialGradient') return () => ({ addColorStop() {} });
    if (prop === 'measureText') return () => ({ width: 10 });
    return () => {};
  },
  set() { return true; }
});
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
    remove() {}, setAttribute() {},
    querySelector(sel) {
      if (!childMap.has(sel)) childMap.set(sel, makeNode('div'));
      return childMap.get(sel);
    },
    getBoundingClientRect() { return { width: 1200, height: 800 }; },
    getContext() { return ctxProxy; }
  };
  return node;
}

function createApp() {
  const scheduler = createScheduler(1800000000000);
  // Controlled wall clock so clock() and demo timestamps follow scheduler time.
  class FakeDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(scheduler.now());
      else super(...args);
    }
    static now() { return scheduler.now(); }
  }
  const counters = { create: 0, tick: 0, loadKey: 0, feedPoll: 0, fetch: 0,
    reset: 0, status: 0, values: 0, frame: 0 };
  const tickCalls = [];
  let receiverState = 'aus';
  let keyState = 'none';
  let online = false;
  let currentCpu = null;
  let currentTemp = 50;
  let lastGood = null;
  const elements = new Map();
  const documentListeners = new Map();
  const windowListeners = new Map();
  const addListener = (map, type, fn) => {
    if (!map.has(type)) map.set(type, []);
    map.get(type).push(fn);
  };
  const document = {
    hidden: false,
    documentElement: makeNode('html'),
    body: makeNode('body'),
    createElement(tag) { return makeNode(tag); },
    addEventListener(type, fn) { addListener(documentListeners, type, fn); }
  };
  const getEl = sel => {
    if (sel === 'body') return document.body;
    if (!elements.has(sel)) elements.set(sel, makeNode('div'));
    return elements.get(sel);
  };
  document.querySelector = getEl;

  function receiverStatus() {
    return { version: 1, state: receiverState, online: receiverState === 'online' && online,
      keyState, lastGood, profile: null, ttl: 2, reason: null, kid: null,
      keyFingerprint: null, keySource: null, exp: null };
  }
  function makeReceiver() {
    counters.create++;
    const receiver = {
      tick(enabled = true) {
        counters.tick++;
        if (!enabled) { receiverState = 'aus'; return Promise.resolve(receiverStatus()); }
        let resolve, reject;
        const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
        const call = { index: tickCalls.length, enabled, promise, resolve, reject, done: false };
        tickCalls.push(call);
        return promise;
      },
      reset() {
        counters.reset++;
        online = false; currentCpu = null; currentTemp = 50; lastGood = null;
        receiverState = keyState === 'ok' ? 'wait' : 'aus';
      },
      loadKey() { counters.loadKey++; return Promise.resolve('ok'); },
      setKeyText() { counters.loadKey++; return Promise.resolve('ok'); },
      reloadKey() { counters.loadKey++; return Promise.resolve('ok'); },
      status() { counters.status++; return receiverStatus(); },
      values() {
        counters.values++;
        if (!online) return [];
        return [
          { key: 'cpu', value: currentCpu, unit: '%', ageMs: 10, limitMs: 5000, stale: false },
          { key: 'cpuTemp', value: currentTemp, unit: 'C', ageMs: 10, limitMs: 2000, stale: false },
          { key: 'gpu', value: 10, unit: '%', ageMs: 10, limitMs: 5000, stale: false },
          { key: 'gpuTemp', value: 40, unit: 'C', ageMs: 10, limitMs: 2000, stale: false },
          { key: 'gpuPower', value: 100, unit: 'W', ageMs: 10, limitMs: 5000, stale: false },
          { key: 'gpuClock', value: 1000, unit: 'MHz', ageMs: 10, limitMs: 5000, stale: false },
          { key: 'ram', value: 4 * 1073741824, unit: 'B', ageMs: 10, limitMs: 5000, stale: false },
          { key: 'ramTotal', value: 32 * 1073741824, unit: 'B', ageMs: 10, limitMs: 5000, stale: false },
          { key: 'vram', value: 4 * 1073741824, unit: 'B', ageMs: 10, limitMs: 5000, stale: false },
          { key: 'vramTotal', value: 10 * 1073741824, unit: 'B', ageMs: 10, limitMs: 5000, stale: false },
          { key: 'fan1', value: 1000, unit: 'rpm', ageMs: 10, limitMs: 5000, stale: false },
          { key: 'fan2', value: 1000, unit: 'rpm', ageMs: 10, limitMs: 5000, stale: false },
          { key: 'fan3', value: 1000, unit: 'rpm', ageMs: 10, limitMs: 5000, stale: false },
          { key: 'fan4', value: 1000, unit: 'rpm', ageMs: 10, limitMs: 5000, stale: false },
          { key: 'nvme', value: 40, unit: 'C', ageMs: 10, limitMs: 2000, stale: false },
          { key: 'gaming', value: 0, unit: '', ageMs: 10, limitMs: 5000, stale: false }
        ];
      },
      frame() { counters.frame++; return online ? { kid: 'test', v: 1, seq: 1 } : null; },
      trustedFingerprint: () => null,
      keyFingerprint: () => null,
      state() { return receiverStatus(); },
      hasPayload: () => online,
      freshValues: () => [],
      error: () => null,
      keyid: () => null,
      ttl: () => 2,
      stats: () => ({ fetches: 0 }),
      replayState: () => ({})
    };
    return receiver;
  }

  const sandbox = {
    console, Math, JSON, Number, String, Boolean, Array, Object, Error, Intl, Promise,
    Uint8Array, TextDecoder, TextEncoder, Map, Set, Date: FakeDate,
    document,
    innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 1,
    addEventListener(type, fn) { addListener(windowListeners, type, fn); },
    removeEventListener() {},
    performance: { now: () => scheduler.now() },
    setTimeout(fn, ms) { return scheduler.setTimeout(fn, ms); },
    clearTimeout(id) { scheduler.clearTimeout(id); },
    requestAnimationFrame() { return 0; },
    cancelAnimationFrame() {},
    fetch() { counters.fetch++; throw Error('network disabled in public test'); },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    J04Source: { createReceiver() { return makeReceiver(); } }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const file of ['live-status.js', 'reactor.js', 'demo-source.js']) {
    vm.runInContext(readApp(file), sandbox, { filename: file });
  }
  const Reactor = vm.runInContext('Reactor', sandbox);
  const originalPoll = Reactor.Feed.prototype.poll;
  Reactor.Feed.prototype.poll = function patchedFeedPoll(...args) {
    counters.feedPoll++;
    return originalPoll.apply(this, args);
  };
  vm.runInContext(readApp('script.js'), sandbox, { filename: 'script.js' });

  function resolveTick(call, outcome = {}) {
    if (!call || call.done) throw Error('tick call is not pending');
    call.done = true;
    if (outcome.result === 'accept') {
      keyState = 'ok';
      receiverState = 'online';
      online = true;
      currentCpu = outcome.cpu === undefined ? 42 : outcome.cpu;
      currentTemp = outcome.temp === undefined ? 50 : outcome.temp;
      lastGood = scheduler.now();
    } else if (outcome.result === 'lost') {
      receiverState = 'lost';
      online = false;
      currentCpu = null;
    }
    call.resolve({ result: outcome.result || 'accept' });
  }
  const listener = sandbox.wallpaperPropertyListener;
  const activePollTimers = () =>
    scheduler.activeEntries().filter(e => e.kind === 'poll');
  const clearedPollTimers = () =>
    scheduler.clearedEntries().filter(e => e.kind === 'poll');
  return {
    sandbox, scheduler, counters, tickCalls, resolveTick, listener,
    getEl, activePollTimers, clearedPollTimers,
    meterOutputs: () => getEl('#meters').children.map(r => r.querySelector('output').textContent),
    setLive(value) {
      vm.runInContext('settings.live=' + (value ? 'true' : 'false'), sandbox);
    },
    getSample() {
      return JSON.parse(JSON.stringify(vm.runInContext('sample', sandbox)));
    },
    getMode() { return vm.runInContext('modeOf(settings)', sandbox); },
    apply(properties) { listener.applyUserProperties(properties); },
    dispatchVisibility() {
      for (const fn of documentListeners.get('visibilitychange') || []) fn();
    }
  };
}

(async () => {
  // ================= F02: network isolation =================
  section('F02 network isolation (explicit call counters)');
  {
    const app = createApp();
    check(app.counters.create === 1, 'F02 receiver stub created once');
    check(app.counters.tick === 0 && app.counters.loadKey === 0 &&
      app.counters.feedPoll === 0 && app.counters.fetch === 0,
      'F02 boot offline: all four counters start at zero',
      JSON.stringify(app.counters));

    app.apply({ demo: { value: true } });
    await flush();
    check(app.getMode() === 'demo', 'F02 demo mode is active');
    check(app.counters.tick === 0, 'F02 active demo: receiver.tick() remains 0',
      'tick=' + app.counters.tick);
    check(app.counters.loadKey === 0, 'F02 active demo: receiver.loadKey() remains 0',
      'loadKey=' + app.counters.loadKey);
    check(app.counters.feedPoll === 0, 'F02 active demo: feed.poll() remains 0',
      'feedPoll=' + app.counters.feedPoll);
    check(app.counters.fetch === 0, 'F02 active demo: fetch() remains 0',
      'fetch=' + app.counters.fetch);
    const sample0 = JSON.stringify(app.getSample());
    check(sample0 !== '{}', 'F02 demo produced a synthetic sample', sample0);

    // Lab live flag is set while demo is active; demo must still win.
    app.setLive(true);
    app.apply({ demo: { value: true } });
    await flush();
    check(app.getMode() === 'demo', 'F02 demo still wins with lab live flag');
    app.scheduler.advance(3500);
    await flush();
    check(app.counters.tick === 0 && app.counters.loadKey === 0 &&
      app.counters.feedPoll === 0 && app.counters.fetch === 0,
      'F02 five seconds of active demo keep all four counters at 0',
      JSON.stringify(app.counters));
    check(app.activePollTimers().length === 1,
      'F02 active demo keeps one poll timer', 'count=' + app.activePollTimers().length);
    check(app.scheduler.errors.length === 0, 'F02 no hidden timer callback errors',
      app.scheduler.errors.join(' | '));
  }

  // ================= F01: async race 1 =================
  section('F01 race 1: LIVE -> DEMO -> late LIVE result');
  {
    const app = createApp();
    app.setLive(true);
    app.apply({ demo: { value: false } });
    await flush();
    check(app.getMode() === 'live' && app.tickCalls.length === 1 &&
      app.tickCalls[0].done === false,
      'F01/1 live poll starts one deferred receiver request');
    const lateLive = app.tickCalls[0];

    app.apply({ demo: { value: true } });
    await flush();
    const demoSample = JSON.stringify(app.getSample());
    const demoMeters = app.meterOutputs();
    const demoTimerIds = app.activePollTimers().map(e => e.id);
    const timerCount = app.scheduler.all.length;
    check(app.getMode() === 'demo' &&
      app.getEl('#mode').textContent === 'DEMO' &&
      app.getEl('#live-state').textContent === 'DEMO',
      'F01/1 switch to demo shows DEMO');
    check(demoTimerIds.length === 1, 'F01/1 demo has one poll timer',
      'ids=' + demoTimerIds.join(','));
    check(app.sandbox.document.body.classList.contains('demo') === true &&
      app.sandbox.document.body.classList.contains('linked') === false,
      'F01/1 demo has demo class and no linked class');

    app.resolveTick(lateLive, { result: 'accept', cpu: 11 });
    await flush();
    check(JSON.stringify(app.getSample()) === demoSample,
      'F01/1 late live result does not overwrite the demo sample');
    check(JSON.stringify(app.meterOutputs()) === JSON.stringify(demoMeters),
      'F01/1 late live result does not overwrite the displayed demo values');
    check(app.getEl('#mode').textContent === 'DEMO' &&
      app.getEl('#live-state').textContent === 'DEMO' &&
      app.getEl('strong').textContent === 'DEMO',
      'F01/1 late live result causes no false ONLINE status');
    check(!/ONLINE|verbunden/i.test(app.getEl('#live-state').textContent + ' ' +
      app.getEl('strong').textContent),
      'F01/1 no online label appears after late live result');
    check(app.sandbox.document.body.classList.contains('demo') === true &&
      app.sandbox.document.body.classList.contains('linked') === false,
      'F01/1 no false linked state after late live result');
    check(app.activePollTimers().map(e => e.id).join(',') === demoTimerIds.join(',') &&
      app.activePollTimers().length === 1,
      'F01/1 late live result starts no additional poll timer');
    check(app.scheduler.all.length === timerCount,
      'F01/1 late live result creates no new timer at all',
      'before=' + timerCount + ' after=' + app.scheduler.all.length);
    check(app.tickCalls.length === 1 && app.counters.feedPoll === 0 &&
      app.counters.fetch === 0,
      'F01/1 late live result calls no receiver, feed or network');
    check(app.getEl('#demo-chip').hidden === false &&
      app.getEl('#live-badge').hidden === true,
      'F01/1 demo markers stay correct after late live result');

    // The old guard timer was left for the pending race. Its expiry must not
    // revive the old generation. Advance 900 ms: guard due, demo poll not yet.
    app.scheduler.advance(900);
    await flush();
    check(JSON.stringify(app.getSample()) === demoSample &&
      app.getEl('#live-state').textContent === 'DEMO',
      'F01/1 expired guard timer of old generation has no effect');
    check(app.activePollTimers().length === 1 &&
      app.scheduler.all.length === timerCount,
      'F01/1 expired guard timer starts no poll timer and no new timer',
      'timers=' + app.scheduler.all.length + ' poll=' + app.activePollTimers().length);
    check(app.scheduler.errors.length === 0, 'F01/1 no timer callback errors',
      app.scheduler.errors.join(' | '));
  }

  // ================= F01: async race 2a =================
  section('F01 race 2a: LIVE -> DEMO -> LIVE -> late result of generation 1');
  {
    const app = createApp();
    app.setLive(true);
    app.apply({ demo: { value: false } });
    await flush();
    const gen1 = app.tickCalls[0];
    app.apply({ demo: { value: true } });
    await flush();
    app.apply({ demo: { value: false } });
    await flush();
    check(app.getMode() === 'live' && app.tickCalls.length === 2,
      'F01/2a second live entry starts generation 3 request',
      'ticks=' + app.tickCalls.length);
    const gen3 = app.tickCalls[1];
    const valuesBefore = app.counters.values;
    const timerCount = app.scheduler.all.length;
    check(app.activePollTimers().length === 0,
      'F01/2a live poll is pending, no active poll timer yet');

    app.resolveTick(gen1, { result: 'accept', cpu: 11 });
    await flush();
    check(app.getEl('#live-state').textContent !== 'ONLINE' &&
      app.getEl('#mode').textContent !== 'ONLINE',
      'F01/2a late generation 1 result shows no ONLINE while generation 3 waits',
      app.getEl('#live-state').textContent);
    check(app.sandbox.document.body.classList.contains('linked') === false,
      'F01/2a late generation 1 result does not set linked');
    check(app.counters.values === valuesBefore,
      'F01/2a late generation 1 result does not run live diagnostics',
      'values ' + valuesBefore + ' -> ' + app.counters.values);
    check(app.activePollTimers().length === 0 &&
      app.scheduler.all.length === timerCount,
      'F01/2a late generation 1 result starts no poll timer',
      'timers ' + timerCount + ' -> ' + app.scheduler.all.length);
    check(app.tickCalls.length === 2,
      'F01/2a late generation 1 result starts no new request');

    app.resolveTick(gen3, { result: 'accept', cpu: 77 });
    await flush();
    const liveMeters = app.meterOutputs();
    check(app.getMode() === 'live' &&
      app.getEl('#live-state').textContent === 'ONLINE',
      'F01/2a generation 3 result shows ONLINE',
      app.getEl('#live-state').textContent);
    check(app.sandbox.document.body.classList.contains('linked') === true,
      'F01/2a generation 3 online sets linked once');
    check(liveMeters[0].includes('77 %') && !liveMeters[0].includes('11 %'),
      'F01/2a current sample is generation 3, not generation 1', liveMeters[0]);
    check(app.activePollTimers().length === 1 && app.tickCalls.length === 2,
      'F01/2a generation 3 schedules exactly one poll timer',
      'poll=' + app.activePollTimers().length + ' ticks=' + app.tickCalls.length);
    check(app.scheduler.errors.length === 0, 'F01/2a no timer callback errors',
      app.scheduler.errors.join(' | '));
  }

  // ================= F01: async race 2b =================
  section('F01 race 2b: generation 3 result first, then late generation 1 result');
  {
    const app = createApp();
    app.setLive(true);
    app.apply({ demo: { value: false } });
    await flush();
    const gen1 = app.tickCalls[0];
    app.apply({ demo: { value: true } });
    await flush();
    app.apply({ demo: { value: false } });
    await flush();
    const gen3 = app.tickCalls[1];
    app.resolveTick(gen3, { result: 'accept', cpu: 77 });
    await flush();
    const meters = app.meterOutputs();
    const lastGood = app.getEl('#live-last').textContent;
    const pollIds = app.activePollTimers().map(e => e.id);
    const timerCount = app.scheduler.all.length;
    const valuesNow = app.counters.values;
    check(app.getEl('#live-state').textContent === 'ONLINE' &&
      meters[0].includes('77 %'),
      'F01/2b generation 3 establishes current live state', meters[0]);

    app.resolveTick(gen1, { result: 'accept', cpu: 11 });
    await flush();
    check(JSON.stringify(app.meterOutputs()) === JSON.stringify(meters),
      'F01/2b late generation 1 result does not overwrite current values',
      app.meterOutputs()[0]);
    check(app.meterOutputs()[0].includes('77 %') &&
      !app.meterOutputs()[0].includes('11 %'),
      'F01/2b displayed CPU stays generation 3');
    check(app.getEl('#live-state').textContent === 'ONLINE' &&
      app.getEl('#live-last').textContent === lastGood,
      'F01/2b late generation 1 result does not rewrite status lines');
    check(app.activePollTimers().map(e => e.id).join(',') === pollIds.join(',') &&
      app.activePollTimers().length === 1,
      'F01/2b late generation 1 result starts no additional poll timer');
    check(app.scheduler.all.length === timerCount &&
      app.counters.values === valuesNow,
      'F01/2b late generation 1 result creates no timer and runs no diagnostics',
      'timers ' + timerCount + ' -> ' + app.scheduler.all.length);
    check(app.tickCalls.length === 2, 'F01/2b late generation 1 starts no request');
    check(app.scheduler.errors.length === 0, 'F01/2b no timer callback errors',
      app.scheduler.errors.join(' | '));
  }

  // ================= F01: async race 3 =================
  section('F01 race 3: DEMO -> OFFLINE -> late timer callback');
  {
    const app = createApp();
    app.apply({ demo: { value: true } });
    await flush();
    const pollTimer = app.activePollTimers()[0];
    check(!!pollTimer, 'F01/3 demo starts one poll timer');
    const demoTimerId = pollTimer.id;
    check(app.getEl('#mode').textContent === 'DEMO',
      'F01/3 demo mode shown before switch');

    app.apply({ demo: { value: false } });
    await flush();
    const offlineMeters = app.meterOutputs();
    const timerCount = app.scheduler.all.length;
    check(app.getMode() === 'offline' &&
      app.getEl('#mode').textContent === 'DEAKTIVIERT' &&
      app.getEl('#live-state').textContent === 'DEAKTIVIERT',
      'F01/3 offline switch shows DEAKTIVIERT');
    check(app.activePollTimers().length === 0 &&
      app.clearedPollTimers().some(e => e.id === demoTimerId),
      'F01/3 demo poll timer is cleared and inactive');
    check(JSON.stringify(app.getSample()) === '{}',
      'F01/3 offline switch clears the sample');

    const fired = app.scheduler.fireCleared(demoTimerId);
    await flush();
    check(fired, 'F01/3 late timer callback is available in cleared store');
    check(JSON.stringify(app.getSample()) === '{}',
      'F01/3 late timer callback does not write a sample');
    check(JSON.stringify(app.meterOutputs()) === JSON.stringify(offlineMeters),
      'F01/3 late timer callback does not overwrite displayed values');
    check(app.getEl('#mode').textContent === 'DEAKTIVIERT' &&
      app.getEl('#live-state').textContent === 'DEAKTIVIERT' &&
      app.getEl('#demo-chip').hidden === true,
      'F01/3 late timer callback keeps DEAKTIVIERT without demo markers');
    check(app.activePollTimers().length === 0 &&
      app.scheduler.all.length === timerCount,
      'F01/3 late timer callback starts no poll timer',
      'timers ' + timerCount + ' -> ' + app.scheduler.all.length);
    check(app.counters.tick === 0 && app.counters.loadKey === 0 &&
      app.counters.feedPoll === 0 && app.counters.fetch === 0,
      'F01/3 late timer callback calls no receiver, feed or network',
      JSON.stringify(app.counters));
    check(app.scheduler.errors.length === 0, 'F01/3 no timer callback errors',
      app.scheduler.errors.join(' | '));
  }

  // ================= F03: timer lifecycle =================
  section('F03 timer lifecycle: IDs, clearTimeout, time, active/cleared');
  {
    const app = createApp();
    app.apply({ demo: { value: true } });
    await flush();
    const ids = app.scheduler.all.map(e => e.id);
    check(ids.every((id, i) => i === 0 || id > ids[i - 1]),
      'F03 timer IDs are unique and strictly increasing', ids.join(','));
    check(new Set(ids).size === ids.length, 'F03 no duplicate timer IDs');
    const activeIds = app.scheduler.activeEntries().map(e => e.id);
    const clearedIds = app.scheduler.clearedEntries().map(e => e.id);
    check(activeIds.every(id => !clearedIds.includes(id)),
      'F03 active and cleared timers are separate stores');

    const pollTimer = app.activePollTimers()[0];
    const nowBefore = app.sandbox.performance.now();
    app.scheduler.advance(999);
    check(app.sandbox.performance.now() === nowBefore + 999,
      'F03 scheduler provides controllable time');
    check(!pollTimer.fired, 'F03 poll timer does not fire before its due time');
    app.scheduler.advance(1);
    await flush();
    check(pollTimer.fired === 1,
      'F03 poll timer fires exactly at its due time', 'fired=' + pollTimer.fired);
    check(app.activePollTimers().length === 1,
      'F03 fired poll timer schedules exactly one successor',
      'count=' + app.activePollTimers().length);
    check(app.scheduler.errors.length === 0, 'F03 no timer callback errors',
      app.scheduler.errors.join(' | '));
  }

  section('F03 repeated mode switches');
  {
    const app = createApp();
    let oldTimerIds = [];
    let okStructure = true, okOffline = true, okLate = true, okMeters = true;
    let detail = '';
    for (let i = 0; i < 5; i++) {
      app.apply({ demo: { value: true } });
      await flush();
      const active = app.activePollTimers();
      if (active.length !== 1) { okStructure = false; detail += 'on#' + i + ':poll=' + active.length + ';'; }
      const id = active[0] && active[0].id;
      oldTimerIds.push(id);
      if (app.getMode() !== 'demo') { okStructure = false; detail += 'on#' + i + ':mode;'; }
      app.apply({ demo: { value: false } });
      await flush();
      const demoOffMeters = JSON.stringify(app.meterOutputs());
      if (app.activePollTimers().length !== 0) {
        okOffline = false; detail += 'off#' + i + ':poll=' + app.activePollTimers().length + ';';
      }
      if (!app.clearedPollTimers().some(e => e.id === id)) {
        okOffline = false; detail += 'off#' + i + ':notcleared;';
      }
      const timerCount = app.scheduler.all.length;
      const fired = app.scheduler.fireCleared(id);
      await flush();
      if (!fired || app.activePollTimers().length !== 0 ||
        app.scheduler.all.length !== timerCount ||
        app.getEl('#mode').textContent !== 'DEAKTIVIERT') {
        okLate = false; detail += 'late#' + i + ';';
      }
      if (app.scheduler.all.length !== timerCount ||
        JSON.stringify(app.meterOutputs()) !== demoOffMeters) {
        okMeters = false; detail += 'meters#' + i + ';';
      }
    }
    check(okStructure, 'F03 repeated mode switches: one poll timer in demo, none offline', detail);
    check(okOffline, 'F03 repeated mode switches: every old poll timer is cleared', detail);
    check(okLate, 'F03 repeated mode switches: late callbacks never revive a poll loop', detail);
    check(okMeters, 'F03 repeated mode switches: late callbacks write no values', detail);
    check(app.counters.tick === 0 && app.counters.loadKey === 0 &&
      app.counters.feedPoll === 0 && app.counters.fetch === 0,
      'F03 repeated mode switches: no receiver, feed or network call',
      JSON.stringify(app.counters));
    check(app.scheduler.errors.length === 0, 'F03 repeated switches: no timer errors',
      app.scheduler.errors.join(' | '));
  }

  section('F03 pause and resume');
  {
    const app = createApp();
    app.apply({ demo: { value: true } });
    await flush();
    const firstPoll = app.activePollTimers()[0];
    check(!!firstPoll, 'F03 pause setup has one poll timer');
    app.listener.setPaused(true);
    await flush();
    check(app.activePollTimers().length === 0 &&
      app.scheduler.activeEntries().length === 0,
      'F03 pause clears poll and clock timers',
      'active=' + app.scheduler.activeEntries().map(e => e.kind).join(','));
    check(app.scheduler.clearedEntries().some(e => e.id === firstPoll.id),
      'F03 pause clears the poll timer through clearTimeout');
    check(JSON.stringify(app.getSample()) === '{}',
      'F03 pause clears the sample');
    const timerCount = app.scheduler.all.length;
    app.scheduler.fireCleared(firstPoll.id);
    await flush();
    check(app.activePollTimers().length === 0 &&
      app.scheduler.all.length === timerCount &&
      JSON.stringify(app.getSample()) === '{}',
      'F03 paused old poll callback cannot start a loop or write a sample');

    app.listener.setPaused(false);
    await flush();
    const resumed = app.activePollTimers();
    check(resumed.length === 1 && resumed[0].id !== firstPoll.id,
      'F03 resume starts exactly one new poll timer',
      'count=' + resumed.length);
    check(app.getEl('#mode').textContent === 'DEMO' &&
      JSON.stringify(app.getSample()) !== '{}',
      'F03 resume restores demo mode and synthetic sample');
    check(app.scheduler.errors.length === 0, 'F03 pause/resume: no timer errors',
      app.scheduler.errors.join(' | '));
  }

  section('F03 visibility changes');
  {
    const app = createApp();
    app.apply({ demo: { value: true } });
    await flush();
    const visiblePoll = app.activePollTimers()[0];
    check(!!visiblePoll, 'F03 visibility setup has one poll timer');
    app.sandbox.document.hidden = true;
    app.dispatchVisibility();
    await flush();
    check(app.activePollTimers().length === 0 &&
      JSON.stringify(app.getSample()) === '{}',
      'F03 hidden document stops polling and clears sample');
    check(app.scheduler.clearedEntries().some(e => e.id === visiblePoll.id),
      'F03 hidden document clears the poll timer');
    const timerCount = app.scheduler.all.length;
    app.scheduler.fireCleared(visiblePoll.id);
    await flush();
    check(app.activePollTimers().length === 0 &&
      app.scheduler.all.length === timerCount &&
      JSON.stringify(app.getSample()) === '{}',
      'F03 hidden old callback cannot revive the poll loop');

    app.sandbox.document.hidden = false;
    app.dispatchVisibility();
    await flush();
    const restored = app.activePollTimers();
    check(restored.length === 1 && restored[0].id !== visiblePoll.id,
      'F03 visible document restarts exactly one poll timer',
      'count=' + restored.length);
    check(JSON.stringify(app.getSample()) !== '{}',
      'F03 visible document produces synthetic sample again');
    check(app.scheduler.errors.length === 0, 'F03 visibility: no timer errors',
      app.scheduler.errors.join(' | '));
  }

  section('F03 no parallel poll loop and no revival across live/demo switches');
  {
    const app = createApp();
    app.setLive(true);
    let okOneLoop = true, okNoLate = true, detail = '';
    for (let i = 0; i < 4; i++) {
      app.apply({ demo: { value: false } });
      await flush();
      const pending = app.tickCalls.filter(c => !c.done);
      if (pending.length !== 1) { okOneLoop = false; detail += 'live' + i + ':pending=' + pending.length + ';'; }
      app.apply({ demo: { value: true } });
      await flush();
      const demoPoll = app.activePollTimers();
      if (demoPoll.length !== 1) { okOneLoop = false; detail += 'demo' + i + ':poll=' + demoPoll.length + ';'; }
      const id = demoPoll[0] && demoPoll[0].id;
      const pending2 = app.tickCalls.filter(c => !c.done);
      for (const call of pending2) app.resolveTick(call, { result: 'accept', cpu: 11 });
      await flush();
      const after = app.activePollTimers();
      if (after.length !== 1 || after[0].id !== id ||
        app.tickCalls.length !== i + 1 ||
        app.getEl('#live-state').textContent !== 'DEMO' ||
        app.sandbox.document.body.classList.contains('linked') === true) {
        okNoLate = false; detail += 'late' + i + ':poll=' + after.length + ' ticks=' + app.tickCalls.length + ';';
      }
      app.scheduler.advance(900);
      await flush();
      if (app.activePollTimers().length !== 1 ||
        app.tickCalls.length !== i + 1 ||
        app.getEl('#live-state').textContent !== 'DEMO') {
        okNoLate = false; detail += 'guard' + i + ';';
      }
    }
    check(okOneLoop, 'F03 live/demo cycles keep exactly one pending request or one poll timer', detail);
    check(okNoLate, 'F03 late results and expired guards never revive old generations', detail);
    check(app.scheduler.errors.length === 0, 'F03 live/demo cycles: no timer errors',
      app.scheduler.errors.join(' | '));
  }

  console.log('');
  console.log('SUMMARY: ' + pass + ' PASS, ' + failures.length + ' FAIL');
  if (failures.length) {
    console.log('FAILURES:');
    for (const failure of failures) console.log(' - ' + failure);
    process.exit(1);
  }
})().catch(error => {
  console.error('HARNESS ERROR: ' + (error && error.stack || error));
  process.exit(1);
});
