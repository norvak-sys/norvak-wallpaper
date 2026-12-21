'use strict';
// W01 Preset Manager: COMMAND, SPECTRUM, AMBIENT, GAMING.
// Automatic GAMING is allowed only with a verified gaming signal from the
// validated telemetry payload (gaming === 1), never from process or window
// heuristics.
const NexusPresets = (() => {
  const LIST = [
    { id: 'command', label: 'COMMAND', index: 0 },
    { id: 'spectrum', label: 'SPECTRUM', index: 1 },
    { id: 'ambient', label: 'AMBIENT', index: 2 },
    { id: 'gaming', label: 'GAMING', index: 3 }
  ];
  let current = 'command';

  function resolve(settings, verifiedGaming) {
    let index = Math.max(0, Math.min(LIST.length - 1, Math.round(Number(settings.preset) || 0)));
    let auto = false;
    if (settings.autogaming && verifiedGaming && index !== 3) {
      index = 3;
      auto = true;
    }
    const entry = LIST[index];
    return { id: entry.id, label: entry.label, index: entry.index, auto };
  }

  function apply(id, auto) {
    current = id;
    document.body.dataset.preset = id;
    document.body.classList.toggle('nx-auto-gaming', Boolean(auto));
    return current;
  }

  return { LIST, resolve, apply, current: () => current };
})();
