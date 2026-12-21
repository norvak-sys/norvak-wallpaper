'use strict';
// GH02-C module-level timing check: active demo source vs offline baseline.
// Node built-ins only. This is not a renderer or GPU measurement.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const APP = path.resolve(__dirname, '../../../wallpaper_j04');
const read = name => fs.readFileSync(path.join(APP, name), 'utf8');
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(read('demo-source.js'), sandbox, { filename: 'demo-source.js' });
const Demo = vm.runInContext('J04Demo', sandbox);

const TICKS = 200000; // 200000 ticks at 1000 ms = about 55.5 hours
const t0 = 1800000000000;

function measure(label, fn) {
  const before = process.memoryUsage();
  const cpu0 = process.cpuUsage();
  const h0 = process.hrtime.bigint();
  let sink = 0;
  fn(v => { sink += v; });
  const h1 = process.hrtime.bigint();
  const cpu = process.cpuUsage(cpu0);
  const after = process.memoryUsage();
  const wallMs = Number(h1 - h0) / 1e6;
  const cpuMs = (cpu.user + cpu.system) / 1000;
  const result = {
    label,
    ticks: TICKS,
    wallMs: +wallMs.toFixed(3),
    cpuMs: +cpuMs.toFixed(3),
    cpuPerTickUs: +((cpu.user + cpu.system) / TICKS).toFixed(4),
    rssBeforeMb: +(before.rss / 1048576).toFixed(2),
    rssAfterMb: +(after.rss / 1048576).toFixed(2),
    rssDeltaKb: +((after.rss - before.rss) / 1024).toFixed(1),
    heapUsedBeforeMb: +(before.heapUsed / 1048576).toFixed(2),
    heapUsedAfterMb: +(after.heapUsed / 1048576).toFixed(2),
    sink
  };
  return result;
}

const baseline = measure('offline baseline (empty tick loop)', add => {
  for (let i = 0; i < TICKS; i++) add(0);
});
const demo = measure('demo sample per tick (1000 ms cadence)', add => {
  const src = Demo.createSource({ seed: 0x4a3034 });
  for (let i = 0; i < TICKS; i++) {
    const s = src.sample(t0 + i * 1000);
    add(s.cpu + s.gpu);
  }
});

const out = {
  date: new Date().toISOString(),
  node: process.version,
  platform: process.platform + ' ' + process.arch,
  note: 'Module-level Node timing only. No DOM, renderer, Wallpaper Engine or GPU measurement.',
  ticks: TICKS,
  baseline,
  demo,
  cpuPerTickDeltaUs: +(demo.cpuPerTickUs - baseline.cpuPerTickUs).toFixed(4),
  cpuPerHourActiveMs: +((demo.cpuMs - baseline.cpuMs) * 3600 / TICKS).toFixed(3)
};
console.log(JSON.stringify(out, null, 2));
