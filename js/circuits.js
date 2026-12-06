// Schaltungsvorlagen (Grundschaltungen aus der Elektro-Fachkunde) – fertig gezeichnet und sofort simulierbar.
// Jede Vorlage liefert Bauteile, Leitungen und Texte für ein Blatt (A4 quer, 5-mm-Raster).
import { uid } from './util.js';
import { partPins } from './schem-symbols.js';

export function builder() {
  const parts = [], wires = [], texts = [];
  const P = (type, ref, x, y, val = '', o = {}) => { const p = { id: uid(), type, ref, x, y, rot: o.rot || 0, mir: false, val, note: '' }; if (o.fup) p.fup = o.fup; parts.push(p); return p; };
  const N = (name, x, y) => P('net', name, x, y);
  const W = (...pts) => wires.push({ id: uid(), pts });
  const T = (x, y, text, size = 3.2) => texts.push({ id: uid(), x, y, text, size });
  /** Netzname direkt an einen Anschluss setzen */
  /** Netzname an einen Anschluss – über ein kurzes Leitungsstück, nebeneinanderliegende Anschlüsse versetzt (keine Überlappung) */
  const at = (part, pin, name) => {
    const pp = partPins(part), q = pp.find((p) => p.name === pin);
    if (Math.abs(q.x - part.x) > Math.abs(q.y - part.y) * 1.2) { const d = q.x < part.x ? -5 : 5; W(q.x, q.y, q.x + d, q.y); N(name, q.x + d, q.y); return; }
    const row = pp.filter((o) => Math.abs(o.y - q.y) < 0.01).sort((a, b) => a.x - b.x);
    const k = row.indexOf(q), dir = q.y < part.y ? -1 : 1, len = 5 + (k % 2) * 5;
    W(q.x, q.y, q.x, q.y + dir * len); N(name, q.x, q.y + dir * len);
  };
  /**
   * Strompfad senkrecht: oben Potential, dann Bauteile (2 Anschlüsse, Raster 30 mm), unten Potential.
   * Eintrag: [typ, bmk, wert] oder { a: [..], par: [..] } für einen parallelen Kontakt (Selbsthaltung).
   */
  const path = (x, y0, top, items, bottom, pitch = 30) => {
    N(top, x, y0);
    let prev = y0;
    items.forEach((it, i) => {
      const cy = y0 + 15 + i * pitch;
      const a = Array.isArray(it) ? it : it.a;
      W(x, prev, x, cy - 10);
      P(a[0], a[1], x, cy, a[2] || '');
      if (!Array.isArray(it) && it.par) {
        const px = x + (it.dx || 20), b = it.par;
        P(b[0], b[1], px, cy, b[2] || '');
        W(x, cy - 15, px, cy - 15, px, cy - 10);
        W(px, cy + 10, px, cy + 15, x, cy + 15);
      }
      prev = cy + 10;
    });
    const yb = prev + (items.length ? 5 : 0);
    W(x, prev, x, yb + (items.length ? 0 : 10));
    N(bottom, x, yb + (items.length ? 0 : 10));
    return yb;
  };
  /** Drehstrom-Hauptstromkreis: L1–L3 → Motorschutz → Schütz(e) → Motor */
  const main3 = (x, y0, qref, kref, mref, motorType = 'motor3') => {
    const Q = P('mpcb', qref, x, y0 + 10, '6–10 A');
    at(Q, '1', 'L1'); at(Q, '3', 'L2'); at(Q, '5', 'L3');
    const K = P('main3', kref, x, y0 + 45);
    for (const dx of [-5, 0, 5]) W(x + dx, y0 + 20, x + dx, y0 + 35);
    const M = P(motorType, mref, x, y0 + 80);
    for (const dx of [-5, 0, 5]) W(x + dx, y0 + 55, x + dx, y0 + 70);
    return { Q, K, M };
  };
  return { parts, wires, texts, P, N, W, T, at, path, main3 };
}

export const CIRCUITS = [
  {
    id: 'selbsthaltung', name: 'Schützschaltung mit Selbsthaltung', cat: 'Schützschaltungen',
    desc: 'Drehstrommotor über Schütz -Q2: EIN mit -S2, AUS mit -S1. Der Hilfskontakt 13-14 hält das Schütz (Selbsthaltung), -P1 meldet „Motor läuft“.',
    build() {
      const b = builder();
      b.T(20, 15, 'Hauptstromkreis'); b.main3(40, 30, '-Q1', '-Q2', '-M1');
      b.T(110, 15, 'Steuerstromkreis 24 V DC');
      b.path(120, 30, '+24V', [['fuse', '-F1', '2 A'], ['pb_nc', '-S1', 'AUS'], { a: ['pb_no', '-S2', 'EIN'], par: ['no', '-Q2'] }, ['coil', '-Q2', '24 V DC']], '0V');
      b.path(180, 30, '+24V', [['no', '-Q2'], ['lamp', '-P1', 'grün']], '0V');
      return b;
    },
  },
  {
    id: 'motorschutzrelais', name: 'Selbsthaltung mit Motorschutzrelais (95-96)', cat: 'Schützschaltungen',
    desc: 'Klassischer Aufbau: Sicherungen -F1, Schütz -Q1, thermisches Überlastrelais -F2 im Hauptstromkreis. Der Öffner 95-96 von -F2 liegt im Steuerstromkreis – Motor antippen (blockieren): nach 4 s löst -F2 aus und -Q1 fällt ab.',
    build() {
      const b = builder();
      b.T(15, 15, 'Hauptstromkreis');
      const F = [-1, 0, 1].map((i) => b.P('fuse', '-F1', 30 + i * 6, 40, '16 A gG'));
      F.slice(1).forEach((f) => { f.noLabel = true; });
      F.forEach((f, i) => b.at(f, '1', ['L1', 'L2', 'L3'][i]));
      const K = b.P('main3', '-Q1', 30, 75);
      [-1, 0, 1].forEach((i) => b.W(30 + i * 6, 50, 30 + i * 6, 57, 30 + i * 5, 57, 30 + i * 5, 65));
      const O = [-1, 0, 1].map((i) => b.P('overload', '-F2', 30 + i * 6, 105, '7–10 A'));
      O.slice(1).forEach((o) => { o.noLabel = true; });
      [-1, 0, 1].forEach((i) => b.W(30 + i * 5, 85, 30 + i * 5, 90, 30 + i * 6, 90, 30 + i * 6, 95));
      const M = b.P('motor3', '-M1', 30, 140);
      [-1, 0, 1].forEach((i) => b.W(30 + i * 6, 115, 30 + i * 6, 122, 30 + i * 5, 122, 30 + i * 5, 130));
      void K; void O; void M;
      b.T(110, 15, 'Steuerstromkreis 24 V DC');
      b.path(120, 25, '+24V', [['fuse', '-F3', '2 A'], ['nc', '-F2'], ['pb_nc', '-S1', 'AUS'], { a: ['pb_no', '-S2', 'EIN'], par: ['no', '-Q1'] }, ['coil', '-Q1', '24 V DC']], '0V', 25);
      b.path(185, 25, '+24V', [['no', '-F2'], ['lamp', '-P1', 'rot']], '0V');
      b.T(175, 90, '-P1: Störung Überlast (97-98)', 2.4);
      return b;
    },
  },
  {
    id: 'tipp', name: 'Tipp- und Dauerbetrieb', cat: 'Schützschaltungen',
    desc: 'Mit -S3 tippen (läuft nur, solange gedrückt), mit -S2 Dauerbetrieb, -S1 AUS. Typische Einrichterschaltung.',
    build() {
      const b = builder();
      b.T(20, 15, 'Hauptstromkreis'); b.main3(40, 30, '-Q1', '-Q2', '-M1');
      b.T(110, 15, 'Steuerstromkreis 24 V DC');
      b.path(120, 30, '+24V', [['fuse', '-F1', '2 A'], ['pb_nc', '-S1', 'AUS']], 'a');
      b.path(160, 30, 'a', [{ a: ['pb_no', '-S2', 'DAUER'], par: ['no', '-K1'] }, ['coil', '-K1', 'Hilfsschütz']], '0V');
      b.path(220, 30, 'a', [{ a: ['pb_no', '-S3', 'TIPPEN'], par: ['no', '-K1'] }, ['coil', '-Q2', '24 V DC']], '0V');
      b.T(150, 150, 'DAUER: -K1 hält sich selbst und schaltet -Q2 · TIPPEN: -Q2 nur solange -S3 gedrückt', 2.4);
      return b;
    },
  },
  {
    id: 'wende', name: 'Wendeschaltung mit Schützverriegelung', cat: 'Schützschaltungen',
    desc: 'Rechtslauf -Q2 (Taster -S2), Linkslauf -Q3 (Taster -S3), AUS -S1. Die Öffner -Q3/-Q2 verriegeln gegenseitig – nie beide Schütze gleichzeitig (Kurzschluss!).',
    build() {
      const b = builder();
      b.T(18, 15, 'Hauptstromkreis');
      const Q = b.P('mpcb', '-Q1', 50, 40, '6–10 A'); b.at(Q, '1', 'L1'); b.at(Q, '3', 'L2'); b.at(Q, '5', 'L3');
      b.at(Q, '2', 'a1'); b.at(Q, '4', 'a2'); b.at(Q, '6', 'a3');
      const K1 = b.P('main3', '-Q2', 30, 85); b.at(K1, '1', 'a1'); b.at(K1, '3', 'a2'); b.at(K1, '5', 'a3'); b.at(K1, '2', 'U'); b.at(K1, '4', 'V'); b.at(K1, '6', 'W');
      const K2 = b.P('main3', '-Q3', 70, 85); b.at(K2, '1', 'a3'); b.at(K2, '3', 'a2'); b.at(K2, '5', 'a1'); b.at(K2, '2', 'U'); b.at(K2, '4', 'V'); b.at(K2, '6', 'W');
      const M = b.P('motor3', '-M1', 50, 135); b.at(M, 'U', 'U'); b.at(M, 'V', 'V'); b.at(M, 'W', 'W');
      b.T(60, 112, '-Q3 vertauscht L1 und L3', 2.4);
      b.T(110, 15, 'Steuerstromkreis 24 V DC');
      b.path(120, 30, '+24V', [['fuse', '-F1', '2 A'], ['pb_nc', '-S1', 'AUS']], 's');
      b.path(160, 30, 's', [{ a: ['pb_no', '-S2', 'RECHTS'], par: ['no', '-Q2'] }, ['nc', '-Q3'], ['coil', '-Q2', 'Rechts']], '0V');
      b.path(220, 30, 's', [{ a: ['pb_no', '-S3', 'LINKS'], par: ['no', '-Q3'] }, ['nc', '-Q2'], ['coil', '-Q3', 'Links']], '0V');
      return b;
    },
  },
  {
    id: 'sterndreieck', name: 'Stern-Dreieck-Anlauf (automatisch)', cat: 'Schützschaltungen',
    desc: 'Netzschütz -Q2 und Sternschütz -Q3 starten den Motor im Stern; nach der Zeit von -K4 (5 s) schaltet das Dreieckschütz -Q4 ein. -Q3/-Q4 sind gegenseitig verriegelt.',
    build() {
      const b = builder();
      b.T(15, 15, 'Hauptstromkreis');
      const Q = b.P('mpcb', '-Q1', 30, 40, '10 A'); b.at(Q, '1', 'L1'); b.at(Q, '3', 'L2'); b.at(Q, '5', 'L3');
      const K1 = b.P('main3', '-Q2', 30, 75);
      for (const dx of [-5, 0, 5]) b.W(30 + dx, 50, 30 + dx, 65);
      b.at(K1, '2', 'U1'); b.at(K1, '4', 'V1'); b.at(K1, '6', 'W1');
      const M = b.P('motor6', '-M1', 30, 125, '400 V Δ'); b.at(M, 'U1', 'U1'); b.at(M, 'V1', 'V1'); b.at(M, 'W1', 'W1'); b.at(M, 'W2', 'W2'); b.at(M, 'U2', 'U2'); b.at(M, 'V2', 'V2');
      const KD = b.P('main3', '-Q4', 60, 75); b.at(KD, '1', 'U1'); b.at(KD, '3', 'V1'); b.at(KD, '5', 'W1'); b.at(KD, '2', 'W2'); b.at(KD, '4', 'U2'); b.at(KD, '6', 'V2');
      const KY = b.P('main3', '-Q3', 90, 75); b.at(KY, '1', 'W2'); b.at(KY, '3', 'U2'); b.at(KY, '5', 'V2');
      b.W(85, 85, 95, 85);
      b.T(52, 105, 'Δ', 3); b.T(84, 95, 'Y (Sternpunkt)', 2.4);
      b.T(118, 15, 'Steuerstromkreis 24 V DC');
      b.path(125, 30, '+24V', [['fuse', '-F1', '2 A'], ['pb_nc', '-S1', 'AUS']], 'a');
      b.path(160, 30, 'a', [{ a: ['pb_no', '-S2', 'EIN'], par: ['no', '-Q2'] }, ['coil', '-Q2', 'Netz']], '0V');
      b.path(205, 30, 'a', [['no', '-Q2'], ['coil_on', '-K4', '5 s']], '0V');
      b.path(235, 30, 'a', [['no', '-Q2'], ['nc', '-K4'], ['nc', '-Q4'], ['coil', '-Q3', 'Stern']], '0V');
      b.path(265, 30, 'a', [['no', '-Q2'], ['no', '-K4'], ['nc', '-Q3'], ['coil', '-Q4', 'Dreieck']], '0V');
      return b;
    },
  },
  {
    id: 'folge', name: 'Folgeschaltung (M2 erst nach M1)', cat: 'Schützschaltungen',
    desc: 'Motor -M2 (Schütz -Q3) lässt sich erst einschalten, wenn -Q2 (Motor -M1) läuft – z. B. Förderband nach Brecher. AUS -S1 schaltet beide ab.',
    build() {
      const b = builder();
      b.T(15, 15, 'Hauptstromkreise');
      b.main3(30, 30, '-Q1', '-Q2', '-M1');
      b.main3(70, 30, '-Q4', '-Q3', '-M2');
      b.T(110, 15, 'Steuerstromkreis 24 V DC');
      b.path(120, 30, '+24V', [['fuse', '-F1', '2 A'], ['pb_nc', '-S1', 'AUS']], 'a');
      b.path(160, 30, 'a', [{ a: ['pb_no', '-S2', 'M1 EIN'], par: ['no', '-Q2'] }, ['coil', '-Q2', 'M1']], '0V');
      b.path(220, 30, 'a', [['no', '-Q2'], { a: ['pb_no', '-S3', 'M2 EIN'], par: ['no', '-Q3'] }, ['coil', '-Q3', 'M2']], '0V');
      return b;
    },
  },
  {
    id: 'treppenlicht', name: 'Treppenlichtschaltung', cat: 'Installationsschaltungen',
    desc: 'Taster -S1 (EG) oder -S2 (OG) starten den Treppenlichtzeitschalter -K1; die Leuchten gehen nach 10 s wieder aus.',
    build() {
      const b = builder();
      b.T(20, 15, 'Treppenlichtschaltung 230 V');
      b.path(40, 30, 'L', [['breaker', '-F1', 'B10']], 'l1');
      b.path(100, 30, 'l1', [{ a: ['pb_no', '-S1', 'EG'], par: ['pb_no', '-S2', 'OG'] }, ['staircase', '-K1', '10 s']], 'N');
      b.path(170, 30, 'l1', [['no', '-K1'], { a: ['lamp', '-E1', 'Flur'], par: ['lamp', '-E2', 'Treppe'] }], 'N');
      return b;
    },
  },
  {
    id: 'stromstoss', name: 'Stromstoßschaltung', cat: 'Installationsschaltungen',
    desc: 'Jeder Tastendruck an -S1 oder -S2 schaltet den Stromstoßschalter -K1 um: Licht an – Licht aus.',
    build() {
      const b = builder();
      b.T(20, 15, 'Stromstoßschaltung 230 V');
      b.path(40, 30, 'L', [['breaker', '-F1', 'B10']], 'l1');
      b.path(100, 30, 'l1', [{ a: ['pb_no', '-S1', 'Tür'], par: ['pb_no', '-S2', 'Bett'] }, ['impulse', '-K1']], 'N');
      b.path(170, 30, 'l1', [['no', '-K1'], ['lamp', '-E1', 'Deckenleuchte']], 'N');
      return b;
    },
  },
  {
    id: 'wechsel', name: 'Wechselschaltung', cat: 'Installationsschaltungen',
    desc: 'Eine Leuchte von zwei Stellen schalten: zwei Wechselschalter -S1/-S2 mit zwei „Korrespondierenden“ dazwischen.',
    build() {
      const b = builder();
      b.T(20, 15, 'Wechselschaltung 230 V');
      b.N('L', 60, 30); b.W(60, 30, 60, 35); b.P('breaker', '-F1', 60, 45, 'B10'); b.W(60, 55, 60, 160, 120, 160, 120, 150);
      b.P('switch_co', '-S1', 120, 140);
      b.W(115, 130, 115, 110); b.W(125, 130, 125, 110);
      b.P('switch_co', '-S2', 120, 100, '', { rot: 2 });
      b.W(120, 90, 120, 75); b.P('lamp', '-E1', 120, 65); b.W(120, 55, 120, 50); b.N('N', 120, 50);
      b.T(130, 122, 'Korrespondierende', 2.4);
      return b;
    },
  },
  {
    id: 'kreuz', name: 'Kreuzschaltung', cat: 'Installationsschaltungen',
    desc: 'Eine Leuchte von drei (oder mehr) Stellen: Wechselschalter am Anfang und Ende, Kreuzschalter -S2 dazwischen.',
    build() {
      const b = builder();
      b.T(20, 15, 'Kreuzschaltung 230 V');
      b.N('L', 60, 30); b.W(60, 30, 60, 35); b.P('breaker', '-F1', 60, 45, 'B10'); b.W(60, 55, 60, 165, 120, 165, 120, 155);
      b.P('switch_co', '-S1', 120, 145);
      b.W(115, 135, 115, 130); b.W(125, 135, 125, 130);
      b.P('switch_cross', '-S2', 120, 120);
      b.W(115, 110, 115, 100); b.W(125, 110, 125, 100);
      b.P('switch_co', '-S3', 120, 90, '', { rot: 2 });
      b.W(120, 80, 120, 70); b.P('lamp', '-E1', 120, 60); b.W(120, 50, 120, 45); b.N('N', 120, 45);
      return b;
    },
  },
  {
    id: 'logo', name: 'LOGO!: Selbsthaltung per Programm (FUP)', cat: 'SPS',
    desc: 'Taster an I1 (EIN) und I2 (AUS, Öffner – drahtbruchsicher) – das FUP-Programm (SR-Speicher) schaltet Q1 und damit das Schütz -Q2. Programm: Doppeltippen auf die LOGO! → „Programm (FUP)“.',
    build() {
      const b = builder();
      b.T(20, 15, 'LOGO! 24 RCE – Eingänge, Programm, Ausgänge');
      b.path(40, 30, '+24V', [['pb_no', '-S2', 'EIN']], 'i1');
      b.path(70, 30, '+24V', [['pb_nc', '-S1', 'AUS']], 'i2');
      const fup = {
        blocks: [
          { id: 'b1', type: 'in', x: 30, y: 40, p: { sig: 'in:I1' } },
          { id: 'b2', type: 'in', x: 30, y: 150, p: { sig: 'in:I2', neg: true } },
          { id: 'b3', type: 'sr', x: 230, y: 80, p: {} },
          { id: 'b4', type: 'out', x: 430, y: 80, p: { act: 'out:Q1.1' } },
          { id: 'b5', type: 'cmt', x: 230, y: 220, p: { text: 'AUS-Taster ist ein Öffner: I2 = 1 im Ruhezustand – negiert an R' } },
        ],
        links: [{ id: 'l1', from: 'b1', to: 'b3', port: 0 }, { id: 'l2', from: 'b2', to: 'b3', port: 1 }, { id: 'l3', from: 'b3', to: 'b4', port: 0 }],
      };
      const A = b.P('logo_24', '-A1', 150, 95, '', { fup });
      b.at(A, 'L+', '+24V'); b.at(A, 'M', '0V'); b.at(A, 'I1', 'i1'); b.at(A, 'I2', 'i2'); b.at(A, 'Q1.1', '+24V'); b.at(A, 'Q1.2', 'q1');
      b.path(220, 30, 'q1', [['coil', '-Q2', '24 V DC']], '0V');
      b.path(255, 30, '+24V', [['no', '-Q2'], ['lamp', '-P1', 'grün']], '0V');
      return b;
    },
  },
  {
    id: 'logo_schritt', name: 'LOGO!: Schrittkette Zylinder (aus – ein)', cat: 'SPS',
    desc: 'Ablaufsteuerung nach GRAFCET-Prinzip: S0 Grundstellung → Start (-S1) → S1 Zylinder fährt aus (-Y1) → Endlage vorn (-B2) → S2 fährt ein (-Y2) → Endlage hinten (-B1) → S0. Endschalter in der Simulation antippen.',
    build() {
      const b = builder();
      b.T(20, 15, 'LOGO! – Schrittkette mit Initialschritt und zwei Schritten');
      b.path(35, 30, '+24V', [['pb_no', '-S1', 'START']], 'i1');
      b.path(60, 30, '+24V', [['limit', '-B1', 'hinten']], 'i2');
      b.path(85, 30, '+24V', [['limit', '-B2', 'vorn']], 'i3');
      const L = (from, to, port) => ({ id: 'l' + from + to + port, from, to, port });
      const fup = {
        blocks: [
          { id: 'i1', type: 'in', x: 20, y: 300, p: { sig: 'in:I1' } },
          { id: 'i2', type: 'in', x: 20, y: 30, p: { sig: 'in:I2' } },
          { id: 'i3', type: 'in', x: 20, y: 420, p: { sig: 'in:I3' } },
          { id: 'and', type: 'and', x: 190, y: 30, p: { n: 2 } },
          { id: 's0', type: 'step0', x: 370, y: 30, p: {} },
          { id: 's1', type: 'step', x: 370, y: 220, p: {} },
          { id: 's2', type: 'step', x: 370, y: 410, p: {} },
          { id: 'q1', type: 'out', x: 560, y: 230, p: { act: 'out:Q1.1' } },
          { id: 'q2', type: 'out', x: 560, y: 420, p: { act: 'out:Q2.1' } },
          { id: 'c', type: 'cmt', x: 560, y: 30, p: { text: 'S0 Grundstellung · S1 ausfahren · S2 einfahren' } },
        ],
        links: [L('s2', 'and', 0), L('i2', 'and', 1), L('and', 's0', 0), L('s1', 's0', 1),
          L('s0', 's1', 0), L('i1', 's1', 1), L('s2', 's1', 2),
          L('s1', 's2', 0), L('i3', 's2', 1), L('s0', 's2', 2), L('s1', 'q1', 0), L('s2', 'q2', 0)],
      };
      const A = b.P('logo_24', '-A1', 160, 100, '', { fup });
      b.at(A, 'L+', '+24V'); b.at(A, 'M', '0V'); b.at(A, 'I1', 'i1'); b.at(A, 'I2', 'i2'); b.at(A, 'I3', 'i3');
      b.at(A, 'Q1.1', '+24V'); b.at(A, 'Q1.2', 'q1'); b.at(A, 'Q2.1', '+24V'); b.at(A, 'Q2.2', 'q2');
      b.path(225, 30, 'q1', [['valve', '-Y1', 'ausfahren']], '0V');
      b.path(255, 30, 'q2', [['valve', '-Y2', 'einfahren']], '0V');
      return b;
    },
  },
];
