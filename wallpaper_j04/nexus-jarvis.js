'use strict';
// W01 JARVIS Visual Interface: purely visual demo states. This module has no
// connection, transport, socket, worker or access to a JARVIS application.
// The six states are shown only when the explicit demo property is on, always
// marked as DEMO.
const NexusJarvis = (() => {
  const STATES = [
    { id: 'OFFLINE', label: 'OFFLINE', hint: 'Demo · kein Dienst verbunden' },
    { id: 'STANDBY', label: 'STANDBY', hint: 'Demo · Bereitschaft' },
    { id: 'LISTENING', label: 'LISTENING', hint: 'Demo · Zuhören' },
    { id: 'THINKING', label: 'THINKING', hint: 'Demo · Verarbeitung' },
    { id: 'SPEAKING', label: 'SPEAKING', hint: 'Demo · Ausgabe' },
    { id: 'ERROR', label: 'ERROR', hint: 'Demo · Fehlerzustand' }
  ];
  const CYCLE_MS = 4500;
  let root = null, stateEl = null, hintEl = null;
  let enabled = false, paused = false, index = 0, timer = 0;

  function render() {
    if (!root) return;
    const s = STATES[index];
    root.dataset.state = s.id.toLowerCase();
    if (stateEl) stateEl.textContent = s.label;
    if (hintEl) hintEl.textContent = s.hint;
  }

  function clearTimer() {
    if (timer) { clearTimeout(timer); timer = 0; }
  }

  function schedule() {
    clearTimer();
    if (!enabled || paused) return;
    timer = setTimeout(() => {
      timer = 0;
      if (!enabled || paused) return;
      index = (index + 1) % STATES.length;
      render();
      schedule();
    }, CYCLE_MS);
  }

  function init(el) {
    root = el;
    if (!root) return;
    stateEl = root.querySelector('#nx-jarvis-state');
    hintEl = root.querySelector('#nx-jarvis-hint');
    render();
    root.hidden = !enabled;
  }

  function setEnabled(on) {
    const next = Boolean(on);
    if (next === enabled) return;
    enabled = next;
    if (root) root.hidden = !enabled;
    document.body.classList.toggle('nx-jarvis-demo', enabled);
    if (enabled) {
      index = 0;
      render();
      schedule();
    } else {
      clearTimer();
    }
  }

  function setPaused(value) {
    const next = Boolean(value);
    if (next === paused) return;
    paused = next;
    if (paused) clearTimer();
    else if (enabled) schedule();
  }

  return {
    init,
    setEnabled,
    setPaused,
    states: () => STATES.map(s => s.id),
    state: () => enabled ? STATES[index].id : null,
    enabled: () => enabled,
    isDemoOnly: () => true
  };
})();
