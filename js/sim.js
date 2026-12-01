// Simulation von Stromlaufplänen: Taster/Schalter antippen, Spulen ziehen an, Kontakte (gleiches BMK) schalten,
// Selbsthaltung/Verriegelung, Zeitrelais (an-/abfallverzögert), Stromstoß- und Treppenlichtschalter,
// Leuchten/Motoren/Melder zeigen ihren Zustand, Leitungen werden nach Potential eingefärbt,
// Kurzschlüsse lösen die Sicherung/den LS aus. Rein logisch (keine Ströme/Spannungen in Zahlen).
import { getSym, partPins, xf } from './schem-symbols.js';

// Potentiale aus Netznamen
export function potentialOf(name) {
  // Groß-/Kleinschreibung zählt: „L“, „N“, „M“ sind Potentiale, „l“/„m“ (z. B. Hilfsnetze) nicht
  const n = String(name || '').trim().replace(/\s+/g, '');
  if (!n) return null;
  if (/^(L1|L)$/.test(n)) return { sys: 'AC', ph: 'L1' };
  if (/^L2$/.test(n)) return { sys: 'AC', ph: 'L2' };
  if (/^L3$/.test(n)) return { sys: 'AC', ph: 'L3' };
  if (/^N$/.test(n)) return { sys: 'AC', ph: 'N' };
  if (/^(L\+|\+\d*(,\d+)?V?|[1-9]\d*V(DC)?|\+UB|P24|24V\+?)$/i.test(n) && n !== '0V') return { sys: 'DC', ph: '+' };
  if (/^(0V|0v|M|L-|-|GND|0)$/.test(n)) return { sys: 'DC', ph: '-' };
  return null;
}
const COLORS = { L1: '#8b4513', L2: '#1d1d1f', L3: '#7d7f86', N: '#1f5eff', '+': '#e5383b', '-': '#1f5eff' };
export const potColor = (p) => (p ? COLORS[p.ph] || '#e5383b' : null);

const MOMENTARY = new Set(['pb_no', 'pb_nc']);
const TOGGLE = new Set(['switch', 'limit', 'pressure', 'thermo', 'float', 'sensor', 'estop']);
const PROTECT = new Set(['fuse', 'breaker', 'mpcb', 'rcd', 'overload']);
const LOADS = new Set(['lamp', 'motor', 'motor3', 'buzzer', 'heater', 'bell', 'gong', 'speaker', 'fluor', 'led', 'voltmeter', 'block']);
const COILS = new Set(['coil', 'coil_on', 'coil_off', 'impulse', 'staircase']);

/** Verzögerungszeit aus dem Wert des Bauteils (z. B. „5 s“, „500 ms“, „2 min“). */
function delayOf(part, def = 3) {
  const m = String(part.val || '').replace(',', '.').match(/([\d.]+)\s*(ms|s|sek|min)?/i);
  if (!m) return def;
  const v = parseFloat(m[1]);
  const u = (m[2] || 's').toLowerCase();
  return u === 'ms' ? v / 1000 : u === 'min' ? v * 60 : v;
}

export class Simulator {
  constructor(sheets, A) {
    this.sheets = sheets;
    this.A = A;
    this.t = 0;
    this.user = new Map();     // part.id -> true (gedrückt / umgeschaltet)
    this.tripped = new Set();  // part.id ausgelöster Schutzorgane
    this.refOn = new Map();    // BMK -> betätigt
    this.coilState = new Map(); // part.id -> { on, since, latched, until, last }
    this.energized = new Set(); // part.id von Verbrauchern/Spulen mit Spannung
    this.netPot = new Map();    // Netzname -> Potential
    this.events = [];
    this.ext = new Map();      // BMK -> von außen betätigt
    // Anschluss → Netz
    this.pinNet = new Map();
    for (const n of A.nets) for (const q of n.pins) {
      if (!this.pinNet.has(q.part.id)) this.pinNet.set(q.part.id, []);
      this.pinNet.get(q.part.id)[q.pin.i] = n.name;
    }
    this.parts = sheets.flatMap((sh, s) => sh.parts.map((part) => ({ part, s, sym: getSym(part.type) }))).filter((x) => x.sym);
    // Not-Halt und Öffner-Schalter starten unbetätigt; Thermostate/Schwimmer: unbetätigt
    this.solve();
  }

  /** Ist das Bauteil (über Benutzer, Spule oder gleiches BMK) betätigt? */
  actuated(part) {
    if (this.user.get(part.id)) return true;
    const ref = (part.ref || '').trim();
    return !!(ref && (this.refOn.get(ref) || this.ext.get(ref)));
  }

  /** Von außen betätigt (z. B. Lichtschranke in der Anlagen-Simulation). */
  setExternal(ref, on) {
    const r = (ref || '').trim();
    if (!r || !!this.ext.get(r) === !!on) return false;
    if (on) this.ext.set(r, true); else this.ext.delete(r);
    return true;
  }

  /** Ist der Verbraucher (z. B. Motor -M1) mit diesem BMK eingeschaltet? null = nicht im Plan. */
  loadOn(ref) {
    const r = (ref || '').trim();
    const list = this.parts.filter((x) => (x.part.ref || '').trim() === r && (LOADS.has(x.part.type) || COILS.has(x.part.type)));
    if (!list.length) return null;
    return list.some((x) => this.energized.has(x.part.id));
  }

  /** Bedienbare Teile (Taster, Schalter …) für Bedienfelder außerhalb des Plans. */
  controls() {
    const seen = new Set();
    return this.parts.filter((x) => this.operable(x.part) && x.part.ref && !seen.has(x.part.ref) && seen.add(x.part.ref)).map((x) => x.part);
  }

  /** Leitende Verbindungen eines Bauteils als Paare von Anschlussnummern. */
  links(x) {
    const { part, sym } = x;
    const t = part.type, k = sym.kind;
    const act = this.actuated(part);
    if (PROTECT.has(t)) {
      if (this.tripped.has(part.id) || (t !== 'overload' && this.user.get(part.id))) return [];
      if (t === 'mpcb') return [[0, 1], [2, 3], [4, 5]];
      if (t === 'rcd') return [[0, 1], [2, 3]];
      return [[0, 1]];
    }
    if (t === 'main3') return act ? [[0, 1], [2, 3], [4, 5]] : [];
    if (k === 'no') return act ? [[0, 1]] : [];
    if (k === 'nc') return act ? [] : [[0, 1]];
    if (k === 'co') return act ? [[0, 2]] : [[0, 1]];
    if (t === 'sensor') return act ? [[0, 1]] : [];
    if (['terminal', 'plug', 'ammeter', 'inductor', 'resistor', 'ptc', 'ntc', 'ldr', 'meter'].includes(t)) return [[0, 1]];
    if (t === 'transformer') return [];
    return [];
  }

  /** Ein Rechenschritt: Netze verbinden, Potentiale bestimmen, Verbraucher/Spulen prüfen. */
  solve() {
    for (let iter = 0; iter < 40; iter++) {
      const parent = new Map();
      const find = (a) => { if (!parent.has(a)) parent.set(a, a); let r = a; while (parent.get(r) !== r) r = parent.get(r); parent.set(a, r); return r; };
      const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
      for (const n of this.A.nets) find(n.name);
      const srcPots = new Map(); // Gruppe -> Set von Potentialen
      const addPot = (net, pot) => { if (!net || !pot) return; const g = find(net); if (!srcPots.has(g)) srcPots.set(g, []); srcPots.get(g).push(pot); };
      for (const x of this.parts) {
        const pn = this.pinNet.get(x.part.id) || [];
        for (const [a, b] of this.links(x)) if (pn[a] && pn[b]) union(pn[a], pn[b]);
      }
      // Quellen: benannte Potentiale, Batterien, Netzteile
      for (const n of this.A.nets) addPot(n.name, potentialOf(n.name));
      for (const x of this.parts) {
        const pn = this.pinNet.get(x.part.id) || [];
        const t = x.part.type;
        if (['battery', 'dcsource', 'solar'].includes(t)) { addPot(pn[0], { sys: 'DC', ph: '+', src: x.part.id }); addPot(pn[1], { sys: 'DC', ph: '-', src: x.part.id }); }
        if (['acsource', 'generator'].includes(t)) { addPot(pn[0], { sys: 'AC', ph: 'L1' }); addPot(pn[1], { sys: 'AC', ph: 'N' }); }
        if (t === 'sitop') { addPot(pn[3], { sys: 'DC', ph: '+' }); addPot(pn[4], { sys: 'DC', ph: '+' }); addPot(pn[5], { sys: 'DC', ph: '-' }); addPot(pn[6], { sys: 'DC', ph: '-' }); }
        if (t === 'transformer' && this.energized.has(x.part.id)) { addPot(pn[2], { sys: 'AC2', ph: 'L1' }); addPot(pn[3], { sys: 'AC2', ph: 'N' }); }
      }
      const potOfNet = (net) => {
        if (!net) return null;
        const list = srcPots.get(find(net));
        return list && list.length ? list : null;
      };
      // Kurzschluss: verschiedene Potentiale in einer Gruppe
      let short = null;
      for (const [g, list] of srcPots) {
        const kinds = new Set(list.map((p) => p.sys + p.ph));
        if (kinds.size > 1 && !(kinds.size === 1)) { short = g; break; }
      }
      if (short) {
        // Schutzorgan auslösen, das an dieser Gruppe hängt (zuerst das nächstgelegene)
        const victim = this.parts.find((x) => PROTECT.has(x.part.type) && x.part.type !== 'overload' && !this.tripped.has(x.part.id) && (this.pinNet.get(x.part.id) || []).some((n) => n && find(n) === short));
        if (victim) {
          this.tripped.add(victim.part.id);
          this.events.push(`Kurzschluss – ${victim.part.ref || victim.sym.name} hat ausgelöst`);
          continue;
        }
        this.short = true;
      } else this.short = false;
      // Spannung an Verbrauchern/Spulen
      const energized = new Set();
      const live = (a, b) => {
        const pa = potOfNet(a), pb = potOfNet(b);
        if (!pa || !pb) return false;
        for (const p of pa) for (const q of pb) {
          if (p.sys !== q.sys) continue;
          if (p.ph !== q.ph) return true; // Außenleiter–N, L1–L2, +–0V
        }
        return false;
      };
      for (const x of this.parts) {
        const t = x.part.type, pn = this.pinNet.get(x.part.id) || [];
        if (t === 'motor3') {
          const ph = [0, 1, 2].map((i) => (potOfNet(pn[i]) || []).find((p) => p.sys === 'AC' && p.ph !== 'N'));
          if (ph.every(Boolean) && new Set(ph.map((p) => p.ph)).size === 3) energized.add(x.part.id);
          continue;
        }
        if (COILS.has(t) || LOADS.has(t) || t === 'transformer') {
          if (live(pn[0], pn[1])) energized.add(x.part.id);
        }
      }
      this.energized = energized;
      this.groupPot = (net) => { const l = potOfNet(net); return l ? l[0] : null; };
      // Spulen → BMK betätigt
      const before = JSON.stringify([...this.refOn]);
      this.updateCoils();
      if (JSON.stringify([...this.refOn]) === before) break;
    }
    // Leitungsfarben je Netz
    this.netPot = new Map();
    for (const n of this.A.nets) this.netPot.set(n.name, this.groupPot ? this.groupPot(n.name) : null);
  }

  updateCoils() {
    const refOn = new Map();
    for (const x of this.parts) {
      const t = x.part.type;
      if (!COILS.has(t)) continue;
      const ref = (x.part.ref || '').trim();
      const st = this.coilState.get(x.part.id) || { on: false, since: this.t, last: false, latched: false, until: 0 };
      const power = this.energized.has(x.part.id);
      if (power !== st.last) { st.since = this.t; st.last = power; if (power && t === 'impulse') st.latched = !st.latched; if (power && t === 'staircase') st.until = this.t + delayOf(x.part, 60); }
      const d = delayOf(x.part);
      if (t === 'coil') st.on = power;
      else if (t === 'coil_on') st.on = power && this.t - st.since >= d;
      else if (t === 'coil_off') st.on = power || (st.on && this.t - st.since < d);
      else if (t === 'impulse') st.on = st.latched;
      else if (t === 'staircase') st.on = power || this.t < st.until;
      this.coilState.set(x.part.id, st);
      if (ref && st.on) refOn.set(ref, true);
    }
    // Überlastrelais: ausgelöst → Hilfskontakte mit gleichem BMK betätigt
    for (const id of this.tripped) { const x = this.parts.find((q) => q.part.id === id); if (x && x.part.type === 'overload' && x.part.ref) refOn.set(x.part.ref.trim(), true); }
    this.refOn = refOn;
  }

  /** Zeit fortschreiben (Sekunden). */
  step(dt) {
    this.t += dt;
    this.solve();
  }

  /** Bauteil, das man in der Simulation bedienen kann? */
  operable(part) {
    const t = part.type;
    return MOMENTARY.has(t) || TOGGLE.has(t) || PROTECT.has(t);
  }

  press(part) {
    const t = part.type;
    if (MOMENTARY.has(t)) this.user.set(part.id, true);
    else if (PROTECT.has(t)) {
      if (this.tripped.has(part.id)) { this.tripped.delete(part.id); this.events.push(`${part.ref || 'Schutzorgan'} wieder eingeschaltet`); }
      else if (t === 'overload') { this.tripped.add(part.id); this.events.push(`${part.ref || 'Überlastrelais'} ausgelöst (Test)`); }
      else this.user.set(part.id, !this.user.get(part.id));
    } else if (TOGGLE.has(t)) this.user.set(part.id, !this.user.get(part.id));
    this.solve();
  }

  release(part) {
    if (MOMENTARY.has(part.type)) { this.user.delete(part.id); this.solve(); }
  }

  /** Zustand eines Bauteils für die Anzeige. */
  state(part) {
    const t = part.type;
    if (PROTECT.has(t)) return this.tripped.has(part.id) ? 'tripped' : this.user.get(part.id) ? 'off' : 'on';
    if (COILS.has(t)) return (this.coilState.get(part.id) || {}).on ? 'on' : this.energized.has(part.id) ? 'wait' : 'off';
    if (LOADS.has(t) || t === 'transformer') return this.energized.has(part.id) ? 'on' : 'off';
    if (this.operable(part)) return this.actuated(part) ? 'pressed' : 'off';
    const k = getSym(t)?.kind;
    if (['no', 'nc', 'co'].includes(k) || t === 'main3') return this.actuated(part) ? 'pressed' : 'off';
    return '';
  }

  /** Überlagerung auf das Blatt zeichnen (Canvas-Kontext in Blatt-mm). */
  draw(c, sheetIdx, scale) {
    const sh = this.sheets[sheetIdx];
    const lw = Math.max(0.6, 2.2 / scale);
    // Leitungen nach Potential
    const netOfPoint = new Map();
    for (const n of this.A.nets) for (const q of n.pins) if (q.s === sheetIdx) netOfPoint.set(`${Math.round(q.pin.x * 100)},${Math.round(q.pin.y * 100)}`, n.name);
    const wireNet = (w) => {
      // Netz über einen Anschluss am Leitungszug finden (Enden/Knicke)
      for (let i = 0; i < w.pts.length; i += 2) { const k = `${Math.round(w.pts[i] * 100)},${Math.round(w.pts[i + 1] * 100)}`; if (netOfPoint.has(k)) return netOfPoint.get(k); }
      return null;
    };
    // Netz zu Leitungen über verbundene Leitungen ausbreiten
    const wn = new Map();
    for (const w of sh.wires) { const n = wireNet(w); if (n) wn.set(w.id, n); }
    for (let pass = 0; pass < 6; pass++) {
      for (const w of sh.wires) {
        if (wn.has(w.id)) continue;
        for (const v of sh.wires) {
          if (!wn.has(v.id)) continue;
          const touch = w.pts.some((_, i) => i % 2 === 0 && v.pts.some((__, j) => j % 2 === 0 && Math.abs(w.pts[i] - v.pts[j]) < 0.01 && Math.abs(w.pts[i + 1] - v.pts[j + 1]) < 0.01));
          if (touch) { wn.set(w.id, wn.get(v.id)); break; }
        }
      }
    }
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (const w of sh.wires) {
      const pot = this.netPot.get(wn.get(w.id));
      if (!pot) continue;
      c.strokeStyle = potColor(pot); c.globalAlpha = 0.85; c.lineWidth = lw;
      c.beginPath(); c.moveTo(w.pts[0], w.pts[1]);
      for (let i = 2; i < w.pts.length; i += 2) c.lineTo(w.pts[i], w.pts[i + 1]);
      c.stroke();
    }
    c.globalAlpha = 1;
    // Bauteile
    for (const part of sh.parts) {
      const st = this.state(part);
      if (!st) continue;
      const sym = getSym(part.type);
      const pins = partPins(part);
      const cx = part.x, cy = part.y;
      if (part.type === 'lamp' || part.type === 'led' || part.type === 'fluor') {
        if (st === 'on') { c.fillStyle = 'rgba(255,214,10,.75)'; c.beginPath(); c.arc(cx, cy, 6.5, 0, 7); c.fill(); c.fillStyle = 'rgba(255,214,10,.25)'; c.beginPath(); c.arc(cx, cy, 10, 0, 7); c.fill(); }
      } else if (part.type === 'motor' || part.type === 'motor3') {
        if (st === 'on') {
          const a = (this.t * 4) % (Math.PI * 2);
          c.strokeStyle = '#139a52'; c.lineWidth = lw;
          c.beginPath(); c.arc(cx, cy, 8, a, a + 4.2); c.stroke();
          const ex = cx + Math.cos(a + 4.2) * 8, ey = cy + Math.sin(a + 4.2) * 8;
          c.fillStyle = '#139a52'; c.beginPath(); c.arc(ex, ey, 1.2, 0, 7); c.fill();
        }
      } else if (['buzzer', 'bell', 'gong', 'speaker'].includes(part.type)) {
        if (st === 'on') { c.strokeStyle = '#f08c00'; c.lineWidth = lw * 0.8; for (let r = 6; r <= 10; r += 2) { c.beginPath(); c.arc(cx, cy, r + ((this.t * 8) % 2), -0.6, 0.6); c.stroke(); } }
      } else if (['coil', 'coil_on', 'coil_off', 'impulse', 'staircase'].includes(part.type)) {
        if (st !== 'off') { c.fillStyle = st === 'on' ? 'rgba(19,154,82,.35)' : 'rgba(240,140,0,.35)'; c.fillRect(cx - 6, cy - 4, 12, 8); }
        if (st === 'wait') { c.fillStyle = '#f08c00'; c.font = '600 2.6px sans-serif'; c.textAlign = 'left'; c.fillText('⏱', cx + 7, cy - 4); }
      } else if (part.type === 'heater' && st === 'on') { c.fillStyle = 'rgba(229,56,59,.3)'; c.fillRect(cx - 3, cy - 6, 6, 12); }
      // Kontakte: geschlossen = grüner Balken, offen = grau
      const k = sym.kind;
      if (['no', 'nc', 'co'].includes(k) || PROTECT.has(part.type) || part.type === 'main3') {
        const x = this.parts.find((q) => q.part.id === part.id);
        const closed = x ? this.links(x) : [];
        c.lineWidth = lw * 1.4;
        for (const [a, b] of closed) { const A = pins[a], B = pins[b]; if (!A || !B) continue; c.strokeStyle = 'rgba(19,154,82,.85)'; c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y); c.stroke(); }
        if (st === 'pressed') { c.fillStyle = 'rgba(31,94,255,.9)'; c.beginPath(); c.arc(cx - 6, cy, 1.4, 0, 7); c.fill(); }
        if (st === 'tripped' || st === 'off' && PROTECT.has(part.type)) { c.strokeStyle = '#e5383b'; c.lineWidth = lw; c.beginPath(); c.moveTo(cx - 4, cy - 4); c.lineTo(cx + 4, cy + 4); c.moveTo(cx + 4, cy - 4); c.lineTo(cx - 4, cy + 4); c.stroke(); }
      }
      // Bedienbare Bauteile markieren
      if (this.operable(part)) {
        c.strokeStyle = 'rgba(31,94,255,.55)'; c.lineWidth = lw * 0.7; c.setLineDash([1.5, 1.2]);
        c.beginPath(); c.arc(cx, cy, 9, 0, 7); c.stroke(); c.setLineDash([]);
      }
    }
    void xf;
  }

  /** Kurzer Statustext. */
  summary() {
    const on = [];
    for (const x of this.parts) {
      const st = this.state(x.part);
      if (st === 'on' && (COILS.has(x.part.type) || ['motor', 'motor3', 'lamp'].includes(x.part.type))) on.push(x.part.ref || x.sym.name);
    }
    return on;
  }
}
