'use strict';
// J04: one visible state for the live panel. No transport, no DOM.
// The six user-facing states are fixed. Link states map onto them here.
const STATUS = {
  off: { code: 'off', label: 'DEAKTIVIERT', hint: 'Live-Daten sind aus.' },
  waiting: { code: 'waiting', label: 'WARTE AUF DATEN', hint: 'Noch kein gültiger Rahmen.' },
  online: { code: 'online', label: 'ONLINE', hint: 'Daten sind frisch.' },
  stale: { code: 'stale', label: 'DATEN VERALTET', hint: 'Der letzte Rahmen ist zu alt.' },
  lost: { code: 'lost', label: 'VERBINDUNG UNTERBROCHEN', hint: 'Die Quelle antwortet nicht.' },
  invalid: { code: 'invalid', label: 'UNGÜLTIGE DATEN', hint: 'Der Rahmen wurde abgelehnt.' }
};

// Link status.state values (reactor.js) -> one of the six states.
const MAP = {
  'aus': 'off',
  'warten': 'waiting',
  'kein Transport': 'waiting',
  'verbunden': 'online',
  'Daten veraltet': 'stale',
  'Core nicht gestartet': 'lost',
  'Core antwortet nicht': 'lost',
  'Verbindung verloren': 'lost',
  'keine Verbindung': 'lost',
  'Zugriff verweigert': 'lost',
  'Daten abgelehnt': 'invalid'
};

function statusView(state) {
  return STATUS[MAP[state] || 'waiting'];
}

// The six states stay six. A key that fails the code anchor only replaces the
// label of the invalid state: no extra row, no extra colour.
const KEY_UNTRUSTED = {
  code: 'invalid',
  label: 'SCHLUESSEL NICHT VERTRAUT',
  hint: 'Der öffentliche Schlüssel passt nicht zum Fingerabdruck im Code.'
};

function keyView(keyState) {
  return keyState === 'untrusted' ? KEY_UNTRUSTED : null;
}

// Wall-clock time of the last accepted frame, or a dash.
function lastGoodText(lastGood, wall) {
  if (!Number.isFinite(lastGood)) return 'Zuletzt gültig: —';
  const d = new Date(wall - (wall - lastGood));
  const p = n => String(n).padStart(2, '0');
  return 'Zuletzt gültig: ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

if (typeof module !== 'undefined') module.exports = { STATUS, statusView, keyView, KEY_UNTRUSTED, lastGoodText };
if (typeof window !== 'undefined') window.J04Status = { STATUS, statusView, keyView, KEY_UNTRUSTED, lastGoodText };
