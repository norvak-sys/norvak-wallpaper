'use strict';
// W01 Background Renderer: Canvas 2D, one full-viewport layer, cached
// gradients, reused buffers and no allocation inside the draw loop.
// GAMING and static mode draw a single calm frame. No network, no images.
const NexusBackground = (() => {
  const MOTES = 22;
  const motes = new Float32Array(MOTES * 5); // x, y, speed, size, phase
  let seed = 0x46b2a1;
  function rnd() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < MOTES; i++) {
    motes[i * 5] = rnd();
    motes[i * 5 + 1] = rnd();
    motes[i * 5 + 2] = 0.2 + rnd() * 0.8;
    motes[i * 5 + 3] = 1 + Math.round(rnd() * 1.4);
    motes[i * 5 + 4] = rnd() * Math.PI * 2;
  }

  let canvas = null, ctx = null, w = 0, h = 0, key = '';
  let gradLarge = null, gradSmall = null;

  function rgba(rgb, a) { return 'rgba(' + rgb + ',' + a + ')'; }

  function buildGradients(accent) {
    if (!ctx || !w || !h) return;
    const k = w + 'x' + h + '|' + accent;
    if (k === key) return;
    key = k;
    const rLarge = Math.max(w, h) * 0.46;
    gradLarge = ctx.createRadialGradient(0, 0, 0, 0, 0, rLarge);
    gradLarge.addColorStop(0, rgba(accent, 0.55));
    gradLarge.addColorStop(0.42, rgba(accent, 0.18));
    gradLarge.addColorStop(1, rgba(accent, 0));
    const rSmall = Math.min(w, h) * 0.38;
    gradSmall = ctx.createRadialGradient(0, 0, 0, 0, 0, rSmall);
    gradSmall.addColorStop(0, rgba(accent, 0.5));
    gradSmall.addColorStop(0.55, rgba(accent, 0.12));
    gradSmall.addColorStop(1, rgba(accent, 0));
  }

  function glow(x, y, scale, alpha, gradient) {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = gradient;
    const r = gradient === gradLarge ? Math.max(w, h) * 0.46 : Math.min(w, h) * 0.38;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  }

  function drawMotes(t, motion, accent, base, boost) {
    ctx.fillStyle = rgba(accent, 0.5);
    for (let i = 0; i < MOTES; i++) {
      const o = i * 5;
      const x = ((motes[o] + t * motes[o + 2] * motion * 0.0035) % 1 + 1) % 1;
      const y = ((motes[o + 1] + Math.sin(t * 0.09 + motes[o + 4]) * 0.012) % 1 + 1) % 1;
      ctx.globalAlpha = Math.min(0.55, base * (0.35 + 0.65 * motes[o + 2]) * (1 + boost));
      const s = motes[o + 3];
      ctx.fillRect(x * w, y * h, s, s);
    }
    ctx.globalAlpha = 1;
  }

  function render(view) {
    if (!ctx || !canvas) return;
    const { time, preset, accent, dim, motion, bass, level, perfmode } = view;
    const t = motion > 0 ? time : 0;
    const m = Math.max(0, Math.min(1, motion));
    const perf = perfmode === 1 ? 0.62 : 1;
    const aBase = (0.05 + 0.33 * dim) * perf;
    buildGradients(accent);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);

    if (preset === 'gaming') {
      glow(w * 0.5, h * 0.5, 1.05, aBase * 0.34, gradLarge);
      return;
    }

    if (preset === 'ambient') {
      const x1 = w * (0.42 + 0.1 * Math.cos(t * 0.045 * m));
      const y1 = h * (0.44 + 0.08 * Math.sin(t * 0.037 * m));
      glow(x1, y1, 1.25, aBase * 0.6, gradLarge);
      const x2 = w * (0.62 + 0.12 * Math.sin(t * 0.03 * m + 1.2));
      const y2 = h * (0.6 + 0.07 * Math.cos(t * 0.026 * m));
      glow(x2, y2, 1.1, aBase * 0.42, gradSmall);
      ctx.globalAlpha = aBase * 0.5;
      ctx.fillStyle = rgba(accent, 0.4);
      ctx.fillRect(w * 0.08, h * 0.5, w * 0.84, 1);
      ctx.globalAlpha = 1;
      return;
    }

    if (preset === 'spectrum') {
      const pulse = Math.min(1.4, bass * 1.3 + level * 0.45);
      glow(w * 0.5, h * 0.5, 1.16 + pulse * 0.42, aBase * (1.05 + pulse * 1.35), gradLarge);
      const x1 = w * (0.2 + 0.04 * Math.sin(t * 0.07 * m));
      const y1 = h * (0.28 + 0.05 * Math.cos(t * 0.05 * m));
      glow(x1, y1, 0.9 + bass * 0.18, aBase * (0.45 + bass * 0.5), gradSmall);
      const x2 = w * (0.8 + 0.04 * Math.cos(t * 0.06 * m));
      const y2 = h * (0.72 + 0.05 * Math.sin(t * 0.045 * m + 0.8));
      glow(x2, y2, 0.9 + bass * 0.18, aBase * (0.45 + bass * 0.5), gradSmall);
      drawMotes(t, m, accent, aBase, bass * 0.8);
      return;
    }

    // COMMAND: quiet engineering grid sweep and moving signal motes.
    const drift = 0.03 * Math.sin(t * 0.035 * m);
    glow(w * (0.5 + drift), h * 0.48, 1.08, aBase * 0.82, gradLarge);
    glow(w * 0.78, h * 0.2, 0.72, aBase * 0.3, gradSmall);
    const sweep = ((t * 0.018 * (0.35 + 0.65 * m)) % 1) * h;
    ctx.globalAlpha = Math.min(0.4, aBase * 0.65);
    ctx.fillStyle = rgba(accent, 0.55);
    ctx.fillRect(0, sweep, w, 1);
    ctx.fillRect(0, sweep + 10, w, 1);
    ctx.globalAlpha = 1;
    drawMotes(t, m, accent, aBase, 0);
  }

  function resize(nextW, nextH, dpr) {
    if (!canvas) return;
    canvas.width = Math.max(1, Math.round(nextW * dpr));
    canvas.height = Math.max(1, Math.round(nextH * dpr));
    ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    w = nextW; h = nextH; key = '';
  }

  function init(el) {
    canvas = el;
    return canvas && canvas.getContext('2d') ? true : false;
  }

  return { init, resize, render };
})();
