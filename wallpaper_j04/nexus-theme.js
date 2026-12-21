'use strict';
// W01 Theme Manager: one FERRUM accent palette, background brightness and
// motion level. The J04 accent (--rgb) stays owned by script.js; this module
// publishes W01 variables and the resolved values for the render modules.
const NexusTheme = (() => {
  const THEMES = [
    ['Arctic Cyan', [54, 222, 255]],
    ['NORVAK Orange', [255, 133, 44]],
    ['Gaming Purple', [181, 117, 255]],
    ['Stealth Gray', [171, 188, 203]]
  ];
  const root = document.documentElement;
  const state = { rgb: '52,221,255', dim: 0.6, motion: 0.65, brightness: 1, name: 'Arctic Cyan' };

  function resolve(settings) {
    const index = Math.max(0, Math.min(3, Math.round(Number(settings.theme) || 0)));
    const [name, color] = THEMES[index];
    const custom = Boolean(settings.custom) && Array.isArray(settings.accent) && settings.accent.length === 3;
    const rgb = custom ? settings.accent : color;
    return { name: custom ? 'Individuell' : name, rgb };
  }

  function apply(settings) {
    const { name, rgb } = resolve(settings);
    state.rgb = rgb.map(n => Math.max(0, Math.min(255, Math.round(Number(n) || 0)))).join(',');
    state.name = name;
    state.dim = Math.max(0, Math.min(100, Number(settings.bgdim) || 0)) / 100;
    state.motion = Math.max(0, Math.min(100, Number(settings.motion) || 0)) / 100;
    state.brightness = Math.max(0.35, Math.min(1.25, (Number(settings.brightness) || 100) / 100));
    root.style.setProperty('--nx-accent', 'rgb(' + state.rgb + ')');
    root.style.setProperty('--nx-bg-dim', String(state.dim));
    root.style.setProperty('--nx-motion', String(state.motion));
    root.style.setProperty('--nx-bright', String(state.brightness));
    return state;
  }

  return {
    apply,
    resolve,
    accent: () => state.rgb,
    dim: () => state.dim,
    motion: () => state.motion,
    state: () => state
  };
})();
