'use strict';
// W01 Telemetry Widgets: four compact ring gauges (CPU, GPU, RAM, VRAM).
// Values come only from the validated J04 display projection. Missing, stale
// or unavailable values stay a dash. The widgets never calculate or invent
// hardware values and never bypass J04 data validation.
const NexusTelemetry = (() => {
  const ARC = 2 * Math.PI * 25 * 0.75; // 270 degree arc, r = 25
  const CIRC = 2 * Math.PI * 25;
  const ORDER = ['cpu', 'gpu', 'ram', 'vram'];
  const LABELS = { cpu: 'CPU', gpu: 'GPU', ram: 'RAM', vram: 'VRAM' };
  const keys = ORDER.map(k => 'show' + k);
  let getSettings = null, container = null, gauges = [], last = null;
  const shown = [null, null, null, null];

  function build(target) {
    container = target;
    if (!container || gauges.length) return;
    for (const key of ORDER) {
      const node = document.createElement('div');
      node.className = 'nx-gauge';
      node.dataset.key = key;
      node.innerHTML =
        '<svg viewBox="0 0 64 64" aria-hidden="true">' +
        '<circle class="nx-ring-bg" cx="32" cy="32" r="25"></circle>' +
        '<circle class="nx-ring-val" cx="32" cy="32" r="25"></circle>' +
        '</svg>' +
        '<div class="nx-gauge-copy"><span>' + LABELS[key] + '</span><b>—</b></div>';
      container.appendChild(node);
      gauges.push({
        node,
        label: node.querySelector('span'),
        value: node.querySelector('b'),
        ring: node.querySelector('.nx-ring-val')
      });
    }
  }

  function clampPct(v) {
    return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null;
  }

  function read(payload) {
    const out = [null, null, null, null];
    if (!payload) return out;
    if (payload.cells) {
      ORDER.forEach((key, i) => {
        const cell = payload.cells[key];
        if (!cell || !Number.isFinite(cell.pct)) return;
        if (typeof cell.text === 'string' && (/^—/.test(cell.text) || cell.text === 'keine Datenquelle')) return;
        out[i] = clampPct(cell.pct);
      });
      return out;
    }
    const s = payload.sample;
    if (!s) return out;
    out[0] = clampPct(Number(s.cpu));
    out[1] = clampPct(Number(s.gpu));
    for (let i = 2; i < 4; i++) {
      const key = ORDER[i];
      const used = Number(s[key]), total = Number(s[key + 'Total']);
      if (Number.isFinite(used) && Number.isFinite(total) && total > 0) {
        out[i] = clampPct(100 * used / total);
      }
    }
    return out;
  }

  function update(payload) {
    last = payload;
    if (!container || !gauges.length) return;
    const s = getSettings ? getSettings() : null;
    const master = !s || s.showwidgets !== false;
    let visibleCount = 0;
    const values = read(payload);
    for (let i = 0; i < gauges.length; i++) {
      const g = gauges[i];
      const visible = master && (!s || s[keys[i]] !== false);
      if (g.node.hidden !== !visible) g.node.hidden = !visible;
      if (visible) visibleCount++;
      const pct = values[i];
      const text = pct == null ? '—' : Math.round(pct) + ' %';
      if (shown[i] !== pct) {
        shown[i] = pct;
        g.value.textContent = text;
        g.ring.style.strokeDasharray = (pct == null ? 0 : ARC * pct / 100).toFixed(2) + ' ' + CIRC.toFixed(2);
      }
      g.node.classList.toggle('nx-stale', pct == null);
    }
    container.hidden = visibleCount === 0;
  }

  function refresh() { if (last !== null || gauges.length) update(last); }

  function init(target, settingsFn) {
    getSettings = settingsFn || null;
    build(target);
    update(last);
  }

  return { init, update, refresh, read };
})();
