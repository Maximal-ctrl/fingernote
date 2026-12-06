// Simulation von Stromlaufplänen: Taster/Schalter antippen, Spulen ziehen an, Kontakte (gleiches BMK) schalten,
// Selbsthaltung/Verriegelung, Zeitrelais (an-/abfallverzögert), Stromstoß- und Treppenlichtschalter,
// Leuchten/Motoren/Melder zeigen ihren Zustand, Leitungen werden nach Potential eingefärbt,
// Kurzschlüsse lösen die Sicherung/den LS aus. Rein logisch (keine Ströme/Spannungen in Zahlen).
import { getSym, partPins, xf } from './schem-symbols.js';
import { FupRuntime } from './fup.js';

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
const TOGGLE = new Set(['switch', 'switch_co', 'switch_cross', 'limit', 'pressure', 'thermo', 'float', 'sensor', 'estop', 'sensor3', 'sensor3_opt', 'twilight', 'keysw', 'clocksw', 'water']);
const MOTION = new Set(['motion']);
const PROTECT = new Set(['fuse', 'breaker', 'mpcb', 'rcd', 'overload']);
const EARTHABLE = new Set(['lamp', 'motor', 'motor3', 'motor6', 'heater', 'fluor', 'pump', 'fan', 'motor_brake']);
const LOADS = new Set(['lamp', 'motor', 'motor3', 'buzzer', 'heater', 'bell', 'gong', 'speaker', 'fluor', 'led', 'voltmeter', 'block', 'valve', 'brake', 'pump', 'fan', 'motor_brake']);
const THREE_PH = new Set(['motor3', 'motor_brake']);
const COILS = new Set(['coil', 'coil_on', 'coil_off', 'impulse', 'staircase', 'flasher']);

/** Simulationsrolle: eingebaute Typen direkt, Bauteile der erweiterten Bibliothek über ihr Feld „sim“ (z. B. 'pb_no', 'lamp'). */
export const simType = (part) => { const s = getSym(part.type); return (s && s.sim) || part.type; };

/** LOGO!-Stil: Relaisausgänge als Kontaktpaare Qn.1/Qn.2 (alle Q-Anschlüsse enden auf .1 oder .2). */
export const pairStyle = (pins) => { const q = pins.filter((n) => /^Q/.test(n)); return q.length > 0 && q.every((n) => /\.[12]$/.test(n)); };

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
    this.blocked = new Map();  // Motor-part.id -> Zeit seit Blockierung (Überlast-Übung)
    this.refOn = new Map();    // BMK -> betätigt
    this.coilState = new Map(); // part.id -> { on, since, latched, until, last }
    this.energized = new Set(); // part.id von Verbrauchern/Spulen mit Spannung
    this.netPot = new Map();    // Netzname -> Potential
    this.events = [];
    this.ext = new Map();      // BMK -> von außen betätigt
    this.faults = new Map();   // part.id -> 'open' | 'stuck' | 'dead' (Fehlersuche)
    // Anschluss → Netz
    this.pinNet = new Map();
    for (const n of A.nets) for (const q of n.pins) {
      if (!this.pinNet.has(q.part.id)) this.pinNet.set(q.part.id, []);
      this.pinNet.get(q.part.id)[q.pin.i] = n.name;
    }
    this.parts = sheets.flatMap((sh, s) => sh.parts.map((part) => ({ part, s, sym: getSym(part.type) }))).filter((x) => x.sym);
    // SPS mit FUP-Programm
    this.plc = new Map();
    for (const x of this.parts) if (x.sym.kind === 'plc' && x.part.fup && x.part.fup.blocks && x.part.fup.blocks.length) this.plc.set(x.part.id, { rt: new FupRuntime(x.part.fup), out: new Set(), ins: new Set(), powered: false });
    // Not-Halt und Öffner-Schalter starten unbetätigt; Thermostate/Schwimmer: unbetätigt
    this.solve();
    this.step(0);
  }

  /** Ist das Bauteil (über Benutzer, Spule oder gleiches BMK) betätigt? */
  actuated(part) {
    if (this.user.get(part.id)) return true;
    if (this.motion && this.t < (this.motion.get(part.id) || 0)) return true;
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
    const list = this.parts.filter((x) => (x.part.ref || '').trim() === r && (LOADS.has(simType(x.part)) || COILS.has(simType(x.part))));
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
    const t = simType(part), k = sym.kind;
    const act = this.actuated(part);
    const fault = this.faults.get(part.id);
    if (fault === 'open') return [];
    if (fault === 'stuck' && ['no', 'nc'].includes(k)) return [[0, 1]];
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
    if (k === 'cross') return act ? [[0, 3], [1, 2]] : [[0, 2], [1, 3]];
    if (t === 'sensor') return act ? [[0, 1]] : [];
    if (['terminal', 'plug', 'ammeter', 'inductor', 'resistor', 'ptc', 'ntc', 'ldr', 'meter'].includes(t)) return [[0, 1]];
    if (t === 'transformer') return [];
    if (k === 'plc') return this.plcLinks(x);
    return [];
  }

  // ------------------------------------------------ SPS (LOGO!/S7) mit FUP-Programm
  /** Relaisausgänge: Qn.1–Qn.2 bzw. 1L/2L–Qx leiten, wenn der Ausgang gesetzt ist. */
  plcLinks(x) {
    const st = this.plc && this.plc.get(x.part.id);
    if (!st || !st.out.size) return [];
    const pins = x.sym.pins.map((p) => p[2]);
    const out = [];
    for (const q of st.out) {
      if (pairStyle(pins)) { out.push([pins.indexOf(q), pins.indexOf(q.replace(/\.1$/, '.2'))]); continue; }
      // Relaismodul mit gemeinsamer Wurzel (1L für die erste, 2L für die zweite Hälfte)
      const qs = pins.filter((n) => /^Q/.test(n));
      const iq = pins.indexOf(q);
      if (pins.includes('1L')) out.push([pins.indexOf(qs.indexOf(q) < qs.length / 2 || !pins.includes('2L') ? '1L' : '2L'), iq]);
    }
    return out;
  }

  /** SPS-Programme auswerten (nach jedem Rechenschritt). Gibt true zurück, wenn sich Ausgänge geändert haben. */
  runPlcs(dt) {
    if (!this.plc) return false;
    let changed = false;
    for (const [id, st] of this.plc) {
      const x = this.parts.find((q) => q.part.id === id);
      if (!x) continue;
      const pn = this.pinNet.get(id) || [];
      const pins = x.sym.pins.map((p) => p[2]);
      const pot = (name) => { const i = pins.indexOf(name); return i >= 0 && this.groupPot ? this.groupPot(pn[i]) : null; };
      const hot = (p) => p && (p.ph === '+' || /^L/.test(p.ph));
      // Versorgung: L+/M (24 V) oder L1/N (230 V)
      const a = pot('L+') || pot('L1') || pot('L'), b = pot('M') || pot('N');
      st.powered = !!(a && b && hot(a) && !hot(b));
      const ins = new Set();
      if (st.powered) pins.forEach((n, i) => { if (/^(I|DI|AI)/.test(n) && hot(this.groupPot(pn[i]))) ins.add(n); });
      st.ins = ins;
      st.rt.step(dt, (key) => ins.has(key.replace(/^in:/, '')));
      const out = new Set();
      if (st.powered) for (const n of pins) if (/^(Q|DQ)/.test(n) && !(pairStyle(pins) && /\.2$/.test(n)) && st.rt.out.get('out:' + n)) out.add(n);
      if ([...out].join() !== [...st.out].join()) { st.out = out; changed = true; }
    }
    return changed;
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
        const t = simType(x.part);
        if (['battery', 'dcsource', 'solar'].includes(t)) { addPot(pn[0], { sys: 'DC', ph: '+', src: x.part.id }); addPot(pn[1], { sys: 'DC', ph: '-', src: x.part.id }); }
        if (['acsource', 'generator'].includes(t)) { addPot(pn[0], { sys: 'AC', ph: 'L1' }); addPot(pn[1], { sys: 'AC', ph: 'N' }); }
        if (t === 'sitop') { addPot(pn[3], { sys: 'DC', ph: '+' }); addPot(pn[4], { sys: 'DC', ph: '+' }); addPot(pn[5], { sys: 'DC', ph: '-' }); addPot(pn[6], { sys: 'DC', ph: '-' }); }
        if (t === 'transformer' && this.energized.has(x.part.id)) { addPot(pn[2], { sys: 'AC2', ph: 'L1' }); addPot(pn[3], { sys: 'AC2', ph: 'N' }); }
        // 3-Leiter-Sensoren (PNP): betätigt und versorgt → Schaltausgang BK führt +24 V
        if ((t === 'sensor3' || t === 'sensor3_opt') && this.actuated(x.part) && this.sensorPowered && this.sensorPowered.has(x.part.id)) addPot(pn[2], { sys: 'DC', ph: '+' });
        // Frequenzumrichter / Sanftanlasser: Netz da und Freigabe (DI1/IN) → Ausgang U/V/W dreiphasig
        if ((t === 'vfd' || t === 'softstart') && this.driveOn && this.driveOn.has(x.part.id)) { addPot(pn[3], { sys: 'AC', ph: 'L1', drv: x.part.id }); addPot(pn[4], { sys: 'AC', ph: 'L2', drv: x.part.id }); addPot(pn[5], { sys: 'AC', ph: 'L3', drv: x.part.id }); }
        // SPS-Transistorausgänge (z. B. S7-1200 DC/DC/DC): gesetzter Ausgang liefert +24 V
        if (x.sym.kind === 'plc' && this.plc && this.plc.get(x.part.id)) {
          const st = this.plc.get(x.part.id), pins = x.sym.pins.map((p) => p[2]);
          if (!pairStyle(pins) && !pins.includes('1L')) for (const q of st.out) addPot(pn[pins.indexOf(q)], { sys: 'DC', ph: '+' });
        }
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
        const victim = this.parts.find((x) => PROTECT.has(simType(x.part)) && simType(x.part) !== 'overload' && !this.tripped.has(x.part.id) && (this.pinNet.get(x.part.id) || []).some((n) => n && find(n) === short));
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
      const phaseOf = (net) => (potOfNet(net) || []).find((p) => p.sys === 'AC' && p.ph !== 'N');
      const three = (a, b, c) => { const ph = [a, b, c].map(phaseOf); return ph.every(Boolean) && new Set(ph.map((p) => p.ph)).size === 3; };
      const sensorPowered = new Set(), driveOn = new Set();
      this.motorMode = this.motorMode || new Map();
      this.motorDir = this.motorDir || new Map();
      // Drehrichtung aus der Phasenfolge an U/V/W: L1-L2-L3 (zyklisch) = Rechtslauf, vertauscht = Linkslauf
      const dirOf = (a, b, c) => { const i = [a, b, c].map((n) => ({ L1: 0, L2: 1, L3: 2 })[(phaseOf(n) || {}).ph]); return i.some((v) => v == null) ? null : (i[1] - i[0] + 3) % 3 === 1 ? 'R' : 'L'; };
      for (const x of this.parts) {
        const t = simType(x.part), pn = this.pinNet.get(x.part.id) || [];
        if (this.faults.get(x.part.id) === 'dead') continue;
        if (THREE_PH.has(t)) {
          if (three(pn[0], pn[1], pn[2])) { energized.add(x.part.id); this.motorDir.set(x.part.id, dirOf(pn[0], pn[1], pn[2])); }
          continue;
        }
        if (t === 'motor6') {
          // Stern: U2/V2/W2 miteinander verbunden (ohne Spannung) – Dreieck: U2/V2/W2 an den Außenleitern
          if (three(pn[0], pn[1], pn[2])) {
            this.motorDir.set(x.part.id, dirOf(pn[0], pn[1], pn[2]));
            const sameGroup = pn[3] && pn[4] && pn[5] && find(pn[3]) === find(pn[4]) && find(pn[4]) === find(pn[5]);
            if (sameGroup && !phaseOf(pn[3])) { energized.add(x.part.id); this.motorMode.set(x.part.id, 'Y'); }
            else if (three(pn[3], pn[4], pn[5])) { energized.add(x.part.id); this.motorMode.set(x.part.id, 'Δ'); }
            else this.motorMode.delete(x.part.id);
          } else this.motorMode.delete(x.part.id);
          continue;
        }
        if (t === 'sensor3' || t === 'sensor3_opt') { if (live(pn[0], pn[1])) sensorPowered.add(x.part.id); continue; }
        if (t === 'vfd' || t === 'softstart') {
          const en = (potOfNet(pn[6]) || []).some((p) => p.ph === '+' || (p.sys === 'AC' && p.ph !== 'N'));
          if (three(pn[0], pn[1], pn[2]) && en) driveOn.add(x.part.id);
          continue;
        }
        if (t === 'signal3') { for (const [i, k] of [[0, 'rt'], [1, 'ge'], [2, 'gn']]) if (live(pn[i], pn[3])) energized.add(x.part.id + ':' + k); continue; }
        if (COILS.has(t) || LOADS.has(t) || t === 'transformer') {
          if (live(pn[0], pn[1])) energized.add(x.part.id);
        }
      }
      this.energized = energized;
      this.groupPot = (net) => { const l = potOfNet(net); return l ? l[0] : null; };
      // Sensor-/Umrichterzustand für den nächsten Durchlauf (Quellen hängen davon ab)
      const srcKey = [...sensorPowered].join() + '|' + [...driveOn].join();
      const srcChanged = srcKey !== this.srcKey;
      this.sensorPowered = sensorPowered; this.driveOn = driveOn; this.srcKey = srcKey;
      // Spulen → BMK betätigt
      const before = JSON.stringify([...this.refOn]);
      this.updateCoils();
      if (JSON.stringify([...this.refOn]) === before && !srcChanged) break;
    }
    // Leitungsfarben je Netz
    this.netPot = new Map();
    for (const n of this.A.nets) this.netPot.set(n.name, this.groupPot ? this.groupPot(n.name) : null);
  }

  updateCoils() {
    const refOn = new Map();
    for (const x of this.parts) {
      const t = simType(x.part);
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
      else if (t === 'flasher') st.on = power && Math.floor((this.t - st.since) / Math.max(0.2, d) + 1e-6) % 2 === 0;
      this.coilState.set(x.part.id, st);
      if (ref && st.on) refOn.set(ref, true);
    }
    // Überlastrelais: ausgelöst → Hilfskontakte mit gleichem BMK betätigt
    for (const id of this.tripped) { const x = this.parts.find((q) => q.part.id === id); if (x && simType(x.part) === 'overload' && x.part.ref) refOn.set(x.part.ref.trim(), true); }
    this.refOn = refOn;
  }

  /** Motor blockieren/freigeben (Überlast-Übung) */
  toggleBlock(part) {
    if (this.blocked.has(part.id)) { this.blocked.delete(part.id); this.events.push(`${part.ref || 'Motor'} läuft wieder frei`); }
    else { this.blocked.set(part.id, 0); this.events.push(`${part.ref || 'Motor'} blockiert – Strom steigt auf ein Vielfaches`); }
    this.solve();
  }
  /** Netze auf dem Weg von einem Verbraucher zur Quelle (für das Auslösen des richtigen Schutzorgans) */
  feedNets(id) {
    const adj = new Map();
    const edge = (a, b) => { if (!a || !b || a === b) return; (adj.get(a) || adj.set(a, new Set()).get(a)).add(b); (adj.get(b) || adj.set(b, new Set()).get(b)).add(a); };
    for (const x of this.parts) { const pn = this.pinNet.get(x.part.id) || []; for (const [a, b] of this.links(x)) edge(pn[a], pn[b]); }
    const out = new Set();
    for (const start of this.pinNet.get(id) || []) {
      if (!start) continue;
      const prev = new Map([[start, null]]), q = [start];
      while (q.length) { const n = q.shift(); out.add(n); if (potentialOf(n)) break; for (const m of adj.get(n) || []) if (!prev.has(m)) { prev.set(m, n); q.push(m); } }
    }
    return out;
  }

  /** Zeit fortschreiben (Sekunden). */
  step(dt) {
    this.t += dt;
    // blockierter Motor: nach einigen Sekunden löst das speisende Überlastrelais / der Motorschutzschalter aus
    for (const [id, t0] of this.blocked) {
      if (!this.energized.has(id)) { this.blocked.set(id, 0); continue; }
      const t1 = t0 + dt; this.blocked.set(id, t1);
      if (t1 >= 4) {
        const nets = this.feedNets(id);
        const prot = this.parts.find((x) => ['overload', 'mpcb'].includes(simType(x.part)) && !this.tripped.has(x.part.id) && (this.pinNet.get(x.part.id) || []).some((n) => nets.has(n) && !potentialOf(n)));
        const m = this.parts.find((x) => x.part.id === id);
        if (prot) { this.tripped.add(prot.part.id); this.events.push(`${prot.part.ref || prot.sym.name} hat ausgelöst – Überlast an ${m ? m.part.ref || 'Motor' : 'Motor'}`); }
        else this.events.push(`Achtung: ${m ? m.part.ref || 'Motor' : 'Motor'} blockiert, aber kein Überlastschutz im Plan!`);
        this.blocked.set(id, -1e9);
      }
    }
    this.solve();
    // Körperschluss (Fehlersuche): eingeschalteter Verbraucher mit Fehler zum Gehäuse → FI löst aus, sonst das Überstrom-Schutzorgan
    for (const [id, kind] of this.faults) {
      if (kind !== 'earth' || !this.energized.has(id)) continue;
      const nets = this.feedNets(id);
      const on = (x) => !this.tripped.has(x.part.id) && (this.pinNet.get(x.part.id) || []).some((n) => nets.has(n) && !potentialOf(n));
      const prot = this.parts.find((x) => simType(x.part) === 'rcd' && on(x)) || this.parts.find((x) => ['breaker', 'mpcb', 'fuse'].includes(simType(x.part)) && on(x));
      const m = this.parts.find((x) => x.part.id === id), mr = m ? m.part.ref || m.sym.name : 'Verbraucher';
      if (prot) {
        this.tripped.add(prot.part.id);
        this.events.push(simType(prot.part) === 'rcd' ? `${prot.part.ref || 'FI'} hat ausgelöst – Fehlerstrom über PE an ${mr}` : `${prot.part.ref || prot.sym.name} hat ausgelöst – Körperschluss an ${mr} (Kurzschluss gegen PE)`);
        this.solve();
      } else if (!this.earthWarned) { this.earthWarned = true; this.events.push(`Gefahr: Körperschluss an ${mr} – kein Schutzorgan schaltet ab!`); }
    }
    // SPS-Zyklus: Eingänge lesen → Programm → Ausgänge schreiben → Schaltung neu rechnen
    for (let i = 0; i < 3 && this.runPlcs(i ? 0 : dt); i++) this.solve();
  }

  // ------------------------------------------------ Stromfluss (für die Animation)
  /** Netze, über die Strom zu eingeschalteten Verbrauchern fließt: Weg von jedem Verbraucheranschluss zur nächsten Quelle */
  flowNets() {
    const key = [...this.energized].join() + '|' + [...this.refOn.keys()].join() + '|' + [...this.user].join();
    if (this.flowKey === key) return this.flowSet;
    const adj = new Map();
    const edge = (a, b) => { if (!a || !b || a === b) return; (adj.get(a) || adj.set(a, new Set()).get(a)).add(b); (adj.get(b) || adj.set(b, new Set()).get(b)).add(a); };
    for (const x of this.parts) {
      const pn = this.pinNet.get(x.part.id) || [];
      for (const [a, b] of this.links(x)) edge(pn[a], pn[b]);
    }
    const isSrc = (n) => !!potentialOf(n);
    const flow = new Set();
    const walk = (start) => {
      if (!start) return;
      if (isSrc(start)) { flow.add(start); return; }
      const prev = new Map([[start, null]]); const q = [start];
      while (q.length) {
        const n = q.shift();
        if (isSrc(n)) { for (let c = n; c; c = prev.get(c)) flow.add(c); return; }
        for (const m of adj.get(n) || []) if (!prev.has(m)) { prev.set(m, n); q.push(m); }
      }
    };
    for (const id of this.energized) {
      if (String(id).includes(':')) continue;
      const x = this.parts.find((q) => q.part.id === id); if (!x) continue;
      const pn = this.pinNet.get(id) || [];
      const n = THREE_PH.has(simType(x.part)) || simType(x.part) === 'motor6' ? 3 : Math.min(2, x.sym.pins.length);
      for (let i = 0; i < n; i++) walk(pn[i]);
    }
    this.flowKey = key; this.flowSet = flow;
    return flow;
  }

  // ------------------------------------------------ Fehlersuche
  /** Mögliche Fehler im Plan: [{part, kind, text}] */
  faultCandidates() {
    const out = [];
    for (const x of this.parts) {
      const t = simType(x.part), k = x.sym.kind, r = x.part.ref || x.sym.name;
      if (k === 'no') { out.push({ part: x.part, kind: 'open', text: `${r}: Schließer schließt nicht (Kontakt abgebrannt)` }); out.push({ part: x.part, kind: 'stuck', text: `${r}: Schließer verschweißt (bleibt geschlossen)` }); }
      else if (k === 'nc') { out.push({ part: x.part, kind: 'open', text: `${r}: Öffner unterbrochen` }); out.push({ part: x.part, kind: 'stuck', text: `${r}: Öffner öffnet nicht (verschweißt)` }); }
      else if (COILS.has(t)) out.push({ part: x.part, kind: 'dead', text: `${r}: Spule unterbrochen (zieht nicht an)` });
      else if (LOADS.has(t) || t === 'motor6') out.push({ part: x.part, kind: 'dead', text: `${r}: ${x.sym.name} defekt` });
      else if (t === 'terminal') out.push({ part: x.part, kind: 'open', text: `${r}: Klemme lose / Leiter nicht angeklemmt` });
      else if (t === 'fuse') out.push({ part: x.part, kind: 'open', text: `${r}: Sicherung durchgebrannt` });
      else if (['breaker', 'overload'].includes(t)) out.push({ part: x.part, kind: 'open', text: `${r}: ${x.sym.name} schaltet nicht durch` });
      const dc = (this.pinNet.get(x.part.id) || []).some((n) => { const g = n && this.groupPot ? this.groupPot(n) : null; return g && g.sys === 'DC'; });
      if (EARTHABLE.has(t) && !dc && this.parts.some((q) => ['rcd', 'breaker', 'mpcb', 'fuse'].includes(simType(q.part)))) out.push({ part: x.part, kind: 'earth', text: `${r}: Körperschluss – Isolationsfehler zum Gehäuse (Schutzleiter)` });
    }
    return out;
  }
  /** Zufälligen Fehler einbauen; liefert die Beschreibung (für die Auflösung) */
  injectRandomFault() {
    const c = this.faultCandidates();
    if (!c.length) return null;
    const f = c[Math.floor(Math.random() * c.length)];
    this.faults.clear();
    this.faults.set(f.part.id, f.kind);
    this.fault = f;
    this.step(0);
    return f;
  }
  clearFaults() { this.faults.clear(); this.fault = null; this.earthWarned = false; this.step(0); }

  /** Spannung zwischen zwei Netzen wie mit einem Zweipol-Spannungsprüfer */
  measure(a, b) {
    const pa = this.groupPot ? this.groupPot(a) : null, pb = this.groupPot ? this.groupPot(b) : null;
    if (!pa || !pb) return { v: 0, text: '0 V' + (!pa && !pb ? ' (beide Punkte ohne Spannung)' : ' (ein Messpunkt ohne Potential)') };
    if (pa.sys !== pb.sys) return { v: null, text: 'nicht messbar (AC gegen DC)' };
    if (pa.ph === pb.ph) return { v: 0, text: '0 V (gleiches Potential)' };
    if (pa.sys === 'DC') return { v: 24, text: '24 V DC' };
    if (pa.ph === 'N' || pb.ph === 'N') return { v: 230, text: '230 V AC (Außenleiter gegen N)' };
    return { v: 400, text: '400 V AC (Außenleiter gegen Außenleiter)' };
  }

  /** Bauteil, das man in der Simulation bedienen kann? */
  operable(part) {
    const t = simType(part);
    return MOMENTARY.has(t) || TOGGLE.has(t) || PROTECT.has(t) || MOTION.has(t);
  }

  press(part) {
    const t = simType(part);
    if (MOMENTARY.has(t)) this.user.set(part.id, true);
    else if (MOTION.has(t)) {
      // Bewegung erkannt: Kontakt schließt für die eingestellte Nachlaufzeit (erneute Bewegung verlängert)
      if (!this.motion) this.motion = new Map();
      this.motion.set(part.id, this.t + delayOf(part, 10));
      this.events.push(`${part.ref || 'Bewegungsmelder'}: Bewegung erkannt – ${delayOf(part, 10)} s Nachlauf`);
    } else if (PROTECT.has(t)) {
      if (this.tripped.has(part.id)) { this.tripped.delete(part.id); this.events.push(`${part.ref || 'Schutzorgan'} wieder eingeschaltet`); }
      else if (t === 'overload') { this.tripped.add(part.id); this.events.push(`${part.ref || 'Überlastrelais'} ausgelöst (Test)`); }
      else if (t === 'rcd') { this.tripped.add(part.id); this.events.push(`${part.ref || 'FI'}: Prüftaste „T“ gedrückt – FI hat ausgelöst (erneut antippen = einschalten)`); }
      else this.user.set(part.id, !this.user.get(part.id));
    } else if (TOGGLE.has(t)) this.user.set(part.id, !this.user.get(part.id));
    this.step(0);
  }

  release(part) {
    if (MOMENTARY.has(simType(part))) { this.user.delete(part.id); this.step(0); }
  }

  /** Zustand eines Bauteils für die Anzeige. */
  state(part) {
    const t = simType(part);
    if (PROTECT.has(t)) return this.tripped.has(part.id) ? 'tripped' : this.user.get(part.id) ? 'off' : 'on';
    if (COILS.has(t)) return (this.coilState.get(part.id) || {}).on ? 'on' : this.energized.has(part.id) ? 'wait' : 'off';
    if (LOADS.has(t) || t === 'transformer' || t === 'motor6') return this.energized.has(part.id) ? 'on' : 'off';
    if (t === 'signal3' || t === 'vfd' || t === 'softstart' || (this.plc && this.plc.has(part.id))) return 'dev';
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
    // Stromfluss: laufende Striche auf den Leitungen, die einen eingeschalteten Verbraucher speisen
    if (this.showFlow !== false) {
      const flow = this.flowNets();
      const dash = Math.max(1.2, 5 / scale);
      c.save();
      c.setLineDash([dash, dash * 1.6]);
      c.lineDashOffset = -((performance.now() / 60) % (dash * 2.6));
      c.strokeStyle = '#ffffff'; c.globalAlpha = 0.9; c.lineWidth = lw * 0.45;
      for (const w of sh.wires) {
        if (!flow.has(wn.get(w.id))) continue;
        c.beginPath(); c.moveTo(w.pts[0], w.pts[1]);
        for (let i = 2; i < w.pts.length; i += 2) c.lineTo(w.pts[i], w.pts[i + 1]);
        c.stroke();
      }
      c.restore();
    }
    c.globalAlpha = 1;
    // Bauteile
    for (const part of sh.parts) {
      const st = this.state(part);
      if (!st) continue;
      const sym = getSym(part.type);
      const pins = partPins(part);
      const cx = part.x, cy = part.y;
      if (simType(part) === 'lamp' || simType(part) === 'led' || simType(part) === 'fluor') {
        if (st === 'on') {
          // Farbe aus dem Wert (z. B. „rot“, „grün“, „RD“, „GN“) – sonst gelb
          const v = String(part.val || '').toLowerCase();
          const rgb = /rot|\brd\b|red/.test(v) ? '239,68,68' : /grün|gruen|\bgn\b|green/.test(v) ? '34,197,94' : /blau|\bbu\b|blue/.test(v) ? '59,130,246' : /weiß|weiss|\bwh\b|white/.test(v) ? '230,230,240' : '255,214,10';
          c.fillStyle = `rgba(${rgb},.78)`; c.beginPath(); c.arc(cx, cy, 6.5, 0, 7); c.fill(); c.fillStyle = `rgba(${rgb},.25)`; c.beginPath(); c.arc(cx, cy, 10, 0, 7); c.fill();
        }
      } else if (['motor', 'motor3', 'motor6', 'motor_brake', 'pump', 'fan'].includes(simType(part))) {
        if (this.blocked.has(part.id)) {
          const my = cy;
          c.strokeStyle = '#e5383b'; c.lineWidth = lw; c.setLineDash([1.2, 0.8]); c.beginPath(); c.arc(cx, my, 8.5, 0, 7); c.stroke(); c.setLineDash([]);
          c.fillStyle = '#e5383b'; c.font = '700 3.2px sans-serif'; c.textAlign = 'left';
          const t1 = this.blocked.get(part.id);
          c.fillText(st === 'on' && t1 >= 0 ? `blockiert · ${Math.max(0, 4 - t1).toFixed(1).replace('.', ',')} s` : 'blockiert', cx + 10, my - 6);
        } else if (st === 'on') {
          const my = simType(part) === 'motor' || simType(part) === 'pump' || simType(part) === 'fan' ? cy : cy + 2;
          const dir = this.motorDir && this.motorDir.get(part.id);
          const sg = dir === 'L' ? -1 : 1;
          const a = (sg * this.t * 4) % (Math.PI * 2);
          c.strokeStyle = '#139a52'; c.lineWidth = lw;
          c.beginPath(); c.arc(cx, my, 8.5, a, a + sg * 4.2, sg < 0); c.stroke();
          const ex = cx + Math.cos(a + sg * 4.2) * 8.5, ey = my + Math.sin(a + sg * 4.2) * 8.5;
          c.fillStyle = '#139a52'; c.beginPath(); c.arc(ex, ey, 1.2, 0, 7); c.fill();
          const mode = this.motorMode && this.motorMode.get(part.id);
          const lab = [mode ? (mode === 'Y' ? 'Stern Y' : 'Dreieck Δ') : '', dir ? (dir === 'R' ? 'Rechtslauf ↻' : 'Linkslauf ↺') : ''].filter(Boolean);
          c.fillStyle = '#139a52'; c.font = '700 3.2px sans-serif'; c.textAlign = 'left';
          lab.forEach((t2, i) => c.fillText(t2, cx + 10, my - 6 + i * 4));
        }
      } else if (simType(part) === 'valve' || simType(part) === 'brake') {
        if (st === 'on') { c.fillStyle = 'rgba(31,94,255,.35)'; c.fillRect(cx - 5, cy - 3, 10, 6); }
      } else if (simType(part) === 'signal3') {
        [['rt', -8, '#ef4444'], ['ge', -2, '#facc15'], ['gn', 4, '#22c55e']].forEach(([kk, dy, col]) => { if (this.energized.has(part.id + ':' + kk)) { c.fillStyle = col; c.globalAlpha = 0.9; c.fillRect(cx - 9, cy + dy - 1, 18, 8); c.globalAlpha = 1; } });
      } else if ((simType(part) === 'vfd' || simType(part) === 'softstart') && this.driveOn && this.driveOn.has(part.id)) {
        c.fillStyle = 'rgba(19,154,82,.25)'; c.fillRect(cx - 10, cy - 12, 20, 24);
        c.fillStyle = '#139a52'; c.font = '700 2.8px sans-serif'; c.textAlign = 'left'; c.fillText('RUN', cx + 11, cy - 10);
      } else if (['buzzer', 'bell', 'gong', 'speaker'].includes(simType(part))) {
        if (st === 'on') { c.strokeStyle = '#f08c00'; c.lineWidth = lw * 0.8; for (let r = 6; r <= 10; r += 2) { c.beginPath(); c.arc(cx, cy, r + ((this.t * 8) % 2), -0.6, 0.6); c.stroke(); } }
      } else if (['coil', 'coil_on', 'coil_off', 'impulse', 'staircase', 'flasher'].includes(simType(part))) {
        if (st !== 'off') { c.fillStyle = st === 'on' ? 'rgba(19,154,82,.35)' : 'rgba(240,140,0,.35)'; c.fillRect(cx - 6, cy - 4, 12, 8); }
        // Restzeit bei Zeitrelais (anzugverzögert: bis EIN; abfallverzögert/Treppenlicht: bis AUS)
        const t = simType(part), cs = this.coilState.get(part.id);
        let rest = 0;
        if (cs && t === 'coil_on' && cs.last && !cs.on) rest = delayOf(part) - (this.t - cs.since);
        else if (cs && t === 'coil_off' && !cs.last && cs.on) rest = delayOf(part) - (this.t - cs.since);
        else if (cs && t === 'staircase' && cs.on && !cs.last) rest = cs.until - this.t;
        if (rest > 0.05) { c.fillStyle = '#f08c00'; c.font = '700 2.8px sans-serif'; c.textAlign = 'left'; c.fillText(`⏱ ${rest.toFixed(1).replace('.', ',')} s`, cx + 7, cy - 4); }
        else if (st === 'wait') { c.fillStyle = '#f08c00'; c.font = '600 2.6px sans-serif'; c.textAlign = 'left'; c.fillText('⏱', cx + 7, cy - 4); }
      } else if (simType(part) === 'heater' && st === 'on') { c.fillStyle = 'rgba(229,56,59,.3)'; c.fillRect(cx - 3, cy - 6, 6, 12); }
      // Kontakte: geschlossen = grüner Balken, offen = grau
      const k = sym.kind;
      if (['no', 'nc', 'co'].includes(k) || PROTECT.has(simType(part)) || simType(part) === 'main3') {
        const x = this.parts.find((q) => q.part.id === part.id);
        const closed = x ? this.links(x) : [];
        c.lineWidth = lw * 1.4;
        for (const [a, b] of closed) { const A = pins[a], B = pins[b]; if (!A || !B) continue; c.strokeStyle = 'rgba(19,154,82,.85)'; c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y); c.stroke(); }
        if (this.motion && this.t < (this.motion.get(part.id) || 0)) { c.fillStyle = '#f08c00'; c.font = '700 2.8px sans-serif'; c.textAlign = 'left'; c.fillText(`⏱ ${(this.motion.get(part.id) - this.t).toFixed(1).replace('.', ',')} s`, cx + 4, cy - 7); }
        if (st === 'pressed') { c.fillStyle = 'rgba(31,94,255,.9)'; c.beginPath(); c.arc(cx - 6, cy, 1.4, 0, 7); c.fill(); }
        if (st === 'tripped' || st === 'off' && PROTECT.has(simType(part))) { c.strokeStyle = '#e5383b'; c.lineWidth = lw; c.beginPath(); c.moveTo(cx - 4, cy - 4); c.lineTo(cx + 4, cy + 4); c.moveTo(cx + 4, cy - 4); c.lineTo(cx - 4, cy + 4); c.stroke(); }
      }
      // SPS: Status-LEDs an den Ein-/Ausgängen, „RUN“ bei Versorgung
      const pst = this.plc && this.plc.get(part.id);
      if (pst) {
        for (const pin of pins) {
          const on = pst.ins.has(pin.name) || pst.out.has(pin.name);
          if (!/^(I|DI|AI|Q|DQ)/.test(pin.name || '')) continue;
          c.fillStyle = on ? '#22c55e' : 'rgba(120,120,120,.35)';
          c.beginPath(); c.arc(pin.x, pin.y, 1.1, 0, 7); c.fill();
        }
        const b0 = pins.reduce((m, q) => ({ x: Math.min(m.x, q.x), y: Math.min(m.y, q.y) }), { x: Infinity, y: Infinity });
        c.fillStyle = pst.powered ? '#16a34a' : '#9ca3af'; c.font = '700 2.6px sans-serif'; c.textAlign = 'left';
        c.fillText(pst.powered ? 'RUN' : 'STOP', part.x - 4, b0.y - 2);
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
  /** Signale für den Zeitverlauf: Bedienelemente (betätigt), Spulen und Verbraucher (an) – je BMK einmal */
  traceSignals() {
    const out = new Map();
    for (const x of this.parts) {
      const t = simType(x.part), r = (x.part.ref || '').trim();
      if (!r) continue;
      if (this.operable(x.part)) { const k = `in:${r}`; const v = !!this.actuated(x.part); out.set(k, { key: k, label: r, sub: x.part.val || x.sym.name, on: (out.get(k)?.on) || v, kind: 0 }); }
      else if (COILS.has(t) || LOADS.has(t) || t === 'motor6') { const k = `out:${r}`; const v = this.state(x.part) === 'on'; out.set(k, { key: k, label: r, sub: x.part.val || x.sym.name, on: (out.get(k)?.on) || v, kind: COILS.has(t) ? 1 : 2 }); }
    }
    return [...out.values()].sort((a, b) => a.kind - b.kind || a.label.localeCompare(b.label, 'de', { numeric: true })).slice(0, 16);
  }

  summary() {
    const on = [];
    for (const x of this.parts) {
      const st = this.state(x.part);
      if (st === 'on' && (COILS.has(simType(x.part)) || ['motor', 'motor3', 'motor6', 'motor_brake', 'lamp', 'valve', 'pump', 'fan'].includes(simType(x.part)))) on.push((x.part.ref || x.sym.name) + (simType(x.part) === 'motor6' && this.motorMode.get(x.part.id) ? ` (${this.motorMode.get(x.part.id)})` : '') + (this.motorDir && this.motorDir.get(x.part.id) ? (this.motorDir.get(x.part.id) === 'R' ? ' ↻' : ' ↺') : ''));
    }
    return on;
  }
}
