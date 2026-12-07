// Symbolbibliothek für Stromlaufpläne (an IEC 60617 / DIN EN 60617 angelehnt).
// Koordinaten in Millimetern, Ursprung = Mitte, Anschlüsse liegen im 5-mm-Raster.
// Zeichenbefehle:
//  ['l', x1,y1,x2,y2]            Linie
//  ['d', x1,y1,x2,y2]            gestrichelte Linie (Wirkverbindung)
//  ['r', x,y,w,h, fill]          Rechteck
//  ['c', cx,cy,r, fill]          Kreis
//  ['a', cx,cy,r, a0,a1]         Bogen (Grad, im Uhrzeigersinn)
//  ['p', [x,y,...], close, fill] Linienzug
//  ['t', x,y, text, size]        Text (wird nie gedreht)
import { cabinetCatalog, CAB_EXTRA_CATS } from './cabparts.js';

function arrow(x1, y1, x2, y2, s = 1.6) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const p = (ang) => [x2 - s * Math.cos(a + ang), y2 - s * Math.sin(a + ang)];
  const [ax, ay] = p(0.45), [bx, by] = p(-0.45);
  return [['l', x1, y1, x2, y2], ['p', [x2, y2, ax, ay, bx, by], true, true]];
}

const V = (top = 10) => [['l', 0, -top, 0, -5], ['l', 0, 5, 0, top]]; // senkrechte Anschlüsse
const pinsV = [[0, -10, '1'], [0, 10, '2']];
const pinsH = [[-10, 0, '1'], [10, 0, '2']];

const NO = [['l', 0, -10, 0, -5], ['l', 0, 10, 0, 5], ['l', 0, 5, -4.5, -5.5]];
const NC = [['l', 0, -10, 0, -5], ['l', 0, -5, 3.5, -5], ['l', 0, 10, 0, 5], ['l', 0, 5, 4.5, -6.5]];
const pushL = [['d', -2.3, 0, -9, 0], ['l', -9, -2.5, -9, 2.5], ['l', -9, -2.5, -10.5, -2.5], ['l', -9, 2.5, -10.5, 2.5]];

export const SYMBOLS = {
  // ---------- Passiv
  resistor: { name: 'Widerstand', cat: 'Passiv', prefix: 'R', val: '1 kΩ', pins: pinsH, ops: [['l', -10, 0, -6, 0], ['r', -6, -2, 12, 4], ['l', 6, 0, 10, 0]] },
  poti: { name: 'Potentiometer', cat: 'Passiv', prefix: 'R', val: '10 kΩ', pins: [[-10, 0, '1'], [10, 0, '3'], [0, -10, '2']],
    ops: [['l', -10, 0, -6, 0], ['r', -6, -2, 12, 4], ['l', 6, 0, 10, 0], ['l', 0, -10, 0, -4.2], ['p', [0, -2.2, -1.3, -4.4, 1.3, -4.4], true, true]] },
  capacitor: { name: 'Kondensator', cat: 'Passiv', prefix: 'C', val: '100 nF', pins: pinsH, ops: [['l', -10, 0, -1.5, 0], ['l', -1.5, -4, -1.5, 4], ['l', 1.5, -4, 1.5, 4], ['l', 1.5, 0, 10, 0]] },
  elko: { name: 'Elektrolytkondensator', cat: 'Passiv', prefix: 'C', val: '100 µF', pins: [[-10, 0, '+'], [10, 0, '−']],
    ops: [['l', -10, 0, -1.5, 0], ['l', -1.5, -4, -1.5, 4], ['r', 1, -4, 1.3, 8, true], ['l', 2.3, 0, 10, 0], ['t', -4.5, -4, '+', 3]] },
  inductor: { name: 'Spule / Drossel', cat: 'Passiv', prefix: 'L', val: '10 mH', pins: pinsH,
    ops: [['l', -10, 0, -8, 0], ['a', -6, 0, 2, 180, 360], ['a', -2, 0, 2, 180, 360], ['a', 2, 0, 2, 180, 360], ['a', 6, 0, 2, 180, 360], ['l', 8, 0, 10, 0]] },

  // ---------- Halbleiter
  diode: { name: 'Diode', cat: 'Halbleiter', prefix: 'V', val: '1N4007', pins: [[-10, 0, 'A'], [10, 0, 'K']],
    ops: [['l', -10, 0, -3, 0], ['p', [-3, -3.5, -3, 3.5, 3, 0], true, false], ['l', 3, -3.5, 3, 3.5], ['l', 3, 0, 10, 0]] },
  led: { name: 'Leuchtdiode (LED)', cat: 'Halbleiter', prefix: 'P', val: 'rot', pins: [[-10, 0, 'A'], [10, 0, 'K']],
    ops: [['l', -10, 0, -3, 0], ['p', [-3, -3.5, -3, 3.5, 3, 0], true, false], ['l', 3, -3.5, 3, 3.5], ['l', 3, 0, 10, 0], ...arrow(0, -4, 3, -7.5), ...arrow(2.8, -2.6, 5.8, -6.1)] },
  zener: { name: 'Z-Diode', cat: 'Halbleiter', prefix: 'V', val: '5,1 V', pins: [[-10, 0, 'A'], [10, 0, 'K']],
    ops: [['l', -10, 0, -3, 0], ['p', [-3, -3.5, -3, 3.5, 3, 0], true, false], ['p', [1.6, 4.3, 3, 3.5, 3, -3.5, 4.4, -4.3]], ['l', 3, 0, 10, 0]] },
  npn: { name: 'Transistor NPN', cat: 'Halbleiter', prefix: 'V', val: 'BC547', pins: [[-10, 0, 'B'], [5, -10, 'C'], [5, 10, 'E']],
    ops: [['c', 1.5, 0, 6.5], ['l', -10, 0, -2, 0], ['l', -2, -4, -2, 4], ['l', -2, -2, 5, -6], ['l', 5, -6, 5, -10], ['l', 5, 6, 5, 10], ...arrow(-2, 2, 5, 6)] },
  pnp: { name: 'Transistor PNP', cat: 'Halbleiter', prefix: 'V', val: 'BC557', pins: [[-10, 0, 'B'], [5, -10, 'E'], [5, 10, 'C']],
    ops: [['c', 1.5, 0, 6.5], ['l', -10, 0, -2, 0], ['l', -2, -4, -2, 4], ['l', 5, -10, 5, -6], ...arrow(5, -6, -1.6, -2.2), ['l', -2, 2, 5, 6], ['l', 5, 6, 5, 10]] },
  nmos: { name: 'MOSFET N-Kanal', cat: 'Halbleiter', prefix: 'V', val: 'IRLZ44N', pins: [[-10, 0, 'G'], [5, -10, 'D'], [5, 10, 'S']],
    ops: [['l', -10, 0, -3, 0], ['l', -3, -4, -3, 4], ['l', -1.5, -5, -1.5, -2.5], ['l', -1.5, -1, -1.5, 1], ['l', -1.5, 2.5, -1.5, 5],
      ['l', -1.5, -4, 5, -4], ['l', 5, -4, 5, -10], ['l', -1.5, 4, 5, 4], ['l', 5, 4, 5, 10], ['l', 5, 0, 5, 4], ...arrow(5, 0, -1.3, 0)] },
  opamp: { name: 'Operationsverstärker', cat: 'Halbleiter', prefix: 'N', val: 'LM358', pins: [[-15, -5, '−'], [-15, 5, '+'], [15, 0, 'A']],
    ops: [['p', [-10, -10, -10, 10, 10, 0], true, false], ['l', -15, -5, -10, -5], ['l', -15, 5, -10, 5], ['l', 10, 0, 15, 0], ['t', -7.5, -5, '−', 3.5], ['t', -7.5, 5, '+', 3.5]] },

  // ---------- Quellen & Erde
  battery: { name: 'Batterie / Akku', cat: 'Quellen & Erde', prefix: 'G', val: '9 V', pins: [[0, -10, '+'], [0, 10, '−']],
    ops: [['l', 0, -10, 0, -1.5], ['l', -5, -1.5, 5, -1.5], ['l', -2.5, 1.5, 2.5, 1.5], ['l', 0, 1.5, 0, 10], ['t', 4, -4.5, '+', 3]] },
  dcsource: { name: 'Gleichspannungsquelle', cat: 'Quellen & Erde', prefix: 'G', val: '24 V DC', pins: [[0, -10, '+'], [0, 10, '−']],
    ops: [['l', 0, -10, 0, -6], ['c', 0, 0, 6], ['l', 0, 6, 0, 10], ['l', -3, -1, 3, -1], ['l', -3, 1.3, 3, 1.3], ['t', 4.5, -7, '+', 3]] },
  acsource: { name: 'Wechselspannungsquelle', cat: 'Quellen & Erde', prefix: 'G', val: '230 V AC', pins: [[0, -10, '1'], [0, 10, '2']],
    ops: [['l', 0, -10, 0, -6], ['c', 0, 0, 6], ['l', 0, 6, 0, 10], ['a', -1.5, 0, 1.5, 180, 360], ['a', 1.5, 0, 1.5, 0, 180]] },
  gnd: { name: 'Masse (0 V)', cat: 'Quellen & Erde', prefix: '', val: '', kind: 'gnd', net: 'GND', pins: [[0, -5, '']],
    ops: [['l', 0, -5, 0, 0], ['l', -5, 0, 5, 0], ['l', -3, 1.6, 3, 1.6], ['l', -1.2, 3.2, 1.2, 3.2]] },
  pe: { name: 'Schutzleiter (PE)', cat: 'Quellen & Erde', prefix: '', val: '', kind: 'gnd', net: 'PE', pins: [[0, -10, '']],
    ops: [['l', 0, -10, 0, -1], ['c', 0, 1.2, 5.5], ['l', -3.5, -1, 3.5, -1], ['l', -2.2, 1, 2.2, 1], ['l', -1, 3, 1, 3]] },

  // ---------- Kontakte & Schalter
  no: { name: 'Schließer', cat: 'Kontakte & Schalter', prefix: 'K', val: '', kind: 'no', pins: pinsV, ops: NO },
  nc: { name: 'Öffner', cat: 'Kontakte & Schalter', prefix: 'K', val: '', kind: 'nc', pins: pinsV, ops: NC },
  co: { name: 'Wechsler', cat: 'Kontakte & Schalter', prefix: 'K', val: '', kind: 'co', pins: [[0, 10, 'C'], [5, -10, 'Ö'], [-5, -10, 'S']],
    ops: [['l', 0, 10, 0, 5], ['l', 5, -10, 5, -5], ['l', 5, -5, 2, -5], ['l', -5, -10, -5, -5], ['l', 0, 5, 3, -6.5]] },
  switch_co: { name: 'Wechselschalter (rastend)', cat: 'Kontakte & Schalter', prefix: 'S', val: '', kind: 'co', own: true, pins: [[0, 10, 'C'], [5, -10, 'Ö'], [-5, -10, 'S']],
    ops: [['l', 0, 10, 0, 5], ['l', 5, -10, 5, -5], ['l', 5, -5, 2, -5], ['l', -5, -10, -5, -5], ['l', 0, 5, 3, -6.5], ['d', 1.5, -0.7, -8, -0.7], ['l', -8, -0.7, -9.5, -0.7], ['l', -9.5, -0.7, -9.5, 2.3], ['l', -9.5, 2.3, -11, 2.3]] },
  switch_cross: { name: 'Kreuzschalter (Stromlaufplan)', cat: 'Kontakte & Schalter', prefix: 'S', val: '', kind: 'cross', own: true, pins: [[-5, -10, '1'], [5, -10, '2'], [-5, 10, '3'], [5, 10, '4']],
    ops: [['l', -5, -10, -5, -5], ['l', 5, -10, 5, -5], ['l', -5, 10, -5, 5], ['l', 5, 10, 5, 5], ['l', -5, 5, -7, -5], ['l', 5, 5, 3, -5], ['d', -5, -5, 5, 5], ['d', 5, -5, -5, 5], ['d', -6, 0, -11, 0], ['l', -11, -2.5, -11, 2.5]] },
  pb_no: { name: 'Taster (Schließer)', cat: 'Kontakte & Schalter', prefix: 'S', val: '', kind: 'no', own: true, pins: pinsV, ops: [...NO, ...pushL] },
  pb_nc: { name: 'Taster (Öffner)', cat: 'Kontakte & Schalter', prefix: 'S', val: '', kind: 'nc', own: true, pins: pinsV,
    ops: [...NC, ['d', 2.4, -0.8, -9, -0.8], ['l', -9, -3.3, -9, 1.7], ['l', -9, -3.3, -10.5, -3.3], ['l', -9, 1.7, -10.5, 1.7]] },
  switch: { name: 'Schalter (Drehen, rastend)', cat: 'Kontakte & Schalter', prefix: 'S', val: '', kind: 'no', own: true, pins: pinsV,
    ops: [...NO, ['d', -2.3, 0, -8, 0], ['l', -8, 0, -9.5, 0], ['l', -9.5, 0, -9.5, 3], ['l', -9.5, 3, -11, 3]] },
  breaker: { name: 'Leitungsschutzschalter', cat: 'Kontakte & Schalter', prefix: 'F', val: 'B16', kind: 'no', own: true, pins: pinsV,
    // Leistungsschalter-Funktion (×) am Festkontakt, thermischer (Bimetall) und magnetischer (I>) Auslöser über Wirklinie
    ops: [...NO, ['l', -1.4, -6.4, 1.4, -3.6], ['l', -1.4, -3.6, 1.4, -6.4], ['d', -2.4, 0, -7.5, 0], ['d', -7.5, -3.5, -7.5, 3.5],
      ['r', -13, -6, 5, 5], ['p', [-12.2, -2, -10.5, -2, -10.5, -5, -8.8, -5]], ['r', -13, 1, 5, 5], ['t', -10.5, 3.5, 'I>', 1.9]] },
  main: { name: 'Hauptkontakt (Schütz)', cat: 'Kontakte & Schalter', prefix: 'Q', val: '', kind: 'no', pins: pinsV,
    ops: [...NO, ['a', 0, -3.8, 1.25, 90, 270]] },

  // ---------- Relais & Schutz
  coil: { name: 'Relais-/Schützspule', cat: 'Relais & Schutz', prefix: 'K', val: '24 V DC', kind: 'coil', pins: [[0, -10, 'A1'], [0, 10, 'A2']],
    ops: [['l', 0, -10, 0, -3.5], ['r', -6, -3.5, 12, 7], ['l', 0, 3.5, 0, 10]] },
  coil_on: { name: 'Zeitrelais (anzugverzögert)', cat: 'Relais & Schutz', prefix: 'K', val: '5 s', kind: 'coil', pins: [[0, -10, 'A1'], [0, 10, 'A2']],
    ops: [['l', 0, -10, 0, -3.5], ['r', -6, -3.5, 12, 7], ['r', -6, -3.5, 3.5, 7, false], ['l', -6, -3.5, -2.5, 3.5], ['l', -6, 3.5, -2.5, -3.5], ['l', 0, 3.5, 0, 10]] },
  overload: { name: 'Motorschutz (thermisch)', cat: 'Relais & Schutz', prefix: 'F', val: '', pins: pinsV,
    ops: [['l', 0, -10, 0, -6], ['r', -4, -6, 8, 12], ['p', [0, -6, 0, -2.5, 2.5, -2.5, 2.5, 2.5, 0, 2.5, 0, 6]], ['l', 0, 6, 0, 10]] },
  fuse: { name: 'Sicherung', cat: 'Relais & Schutz', prefix: 'F', val: '10 A', pins: pinsV, ops: [['l', 0, -10, 0, 10], ['r', -2.5, -6, 5, 12]] },

  // ---------- Verbraucher & Melder
  lamp: { name: 'Leuchte / Meldeleuchte', cat: 'Verbraucher & Melder', prefix: 'P', val: '', pins: pinsV,
    ops: [...V(10), ['c', 0, 0, 5], ['l', -3.5, -3.5, 3.5, 3.5], ['l', -3.5, 3.5, 3.5, -3.5]] },
  motor: { name: 'Motor', cat: 'Verbraucher & Melder', prefix: 'M', val: '230 V', pins: pinsV, ops: [['l', 0, -10, 0, -7], ['c', 0, 0, 7], ['l', 0, 7, 0, 10], ['t', 0, 0, 'M', 5.5]] },
  motor3: { name: 'Drehstrommotor', cat: 'Verbraucher & Melder', prefix: 'M', val: '400 V', pins: [[-5, -10, 'U'], [0, -10, 'V'], [5, -10, 'W']],
    ops: [['l', -5, -10, -4.2, -4.4], ['l', 0, -10, 0, -5], ['l', 5, -10, 4.2, -4.4], ['c', 0, 2, 7], ['t', 0, 0.6, 'M', 5], ['t', 0, 5.4, '3~', 3]] },
  buzzer: { name: 'Summer / Hupe', cat: 'Verbraucher & Melder', prefix: 'P', val: '', pins: pinsV, ops: [['l', 3.5, -5.5, 3.5, 5.5], ['a', 3.5, 0, 5.5, 90, 270], ['p', [0, -10, 0, -8, -6, -8, -6, -3, -1.11, -3]], ['p', [0, 10, 0, 8, -6, 8, -6, 3, -1.11, 3]]] },
  transformer: { name: 'Transformator', cat: 'Verbraucher & Melder', prefix: 'T', val: '230/24 V', pins: [[-5, -15, '1'], [5, -15, '2'], [-5, 15, '3'], [5, 15, '4']],
    ops: [['c', 0, -3.5, 6], ['c', 0, 3.5, 6], ['l', -5, -15, -3, -8.7], ['l', 5, -15, 3, -8.7], ['l', -5, 15, -3, 8.7], ['l', 5, 15, 3, 8.7]] },
  voltmeter: { name: 'Spannungsmesser', cat: 'Verbraucher & Melder', prefix: 'P', val: '', pins: pinsV, ops: [['l', 0, -10, 0, -6], ['c', 0, 0, 6], ['l', 0, 6, 0, 10], ['t', 0, 0, 'V', 5]] },
  ammeter: { name: 'Strommesser', cat: 'Verbraucher & Melder', prefix: 'P', val: '', pins: pinsV, ops: [['l', 0, -10, 0, -6], ['c', 0, 0, 6], ['l', 0, 6, 0, 10], ['t', 0, 0, 'A', 5]] },
  heater: { name: 'Heizung', cat: 'Verbraucher & Melder', prefix: 'E', val: '2 kW', pins: pinsV, ops: [['l', 0, -10, 0, -6], ['r', -3, -6, 6, 12], ['l', -3, -2, 3, -2], ['l', -3, 2, 3, 2], ['l', 0, 6, 0, 10]] },

  // ---------- Verbindungen
  terminal: { name: 'Klemme', cat: 'Verbindungen', prefix: 'X', val: '', pins: [[0, -5, '1'], [0, 5, '2']], ops: [['l', 0, -5, 0, -1.5], ['c', 0, 0, 1.5], ['l', 0, 1.5, 0, 5]] },
  net: { name: 'Potential / Netzname', cat: 'Verbindungen', prefix: '', val: '', kind: 'net', pins: [[0, 0, '']], ops: [['c', 0, 0, 0.8, true]] },
  sensor: { name: 'Sensor / Näherungsschalter', cat: 'Verbindungen', prefix: 'B', val: '', pins: pinsV,
    // näherungsempfindlicher Schalter (Schließer): Raute mit zwei Strichen = Betätigung durch Annähern
    ops: [...NO, ['d', -2.4, 0, -8.5, 0], ['p', [-12, -3.5, -8.5, 0, -12, 3.5, -15.5, 0], true, false], ['l', -13.4, -2.1, -13.4, 2.1], ['l', -10.6, -2.1, -10.6, 2.1]] },
  block: { name: 'Baugruppe (allgemein)', cat: 'Verbindungen', prefix: 'A', val: 'Steuerung', pins: [[-15, -5, '1'], [-15, 5, '2'], [15, -5, '3'], [15, 5, '4']],
    ops: [['r', -10, -10, 20, 20], ['l', -15, -5, -10, -5], ['l', -15, 5, -10, 5], ['l', 10, -5, 15, -5], ['l', 10, 5, 15, 5]] },
};

// ---------------------------------------------------------------- Erweiterung (Fachkunde-Elektrotechnik-Umfang)
// Weitere Schaltglieder/Relais für die Hausinstallation (Simulation: Bewegung, Dämmerung, Schlüssel, Blinken)
Object.assign(SYMBOLS, {
  motion: { name: 'Bewegungsmelder (Kontakt)', cat: 'Kontakte & Schalter', prefix: 'B', val: '10 s', kind: 'no', own: true, pins: pinsV,
    // Schließer, betätigt durch Bewegungssensor (Kästchen mit Wellen = berührungslose Erfassung)
    ops: [...NO, ['d', -2.3, 0, -8.5, 0], ['r', -15.5, -3.5, 7, 7], ['a', -13.2, 0, 1.6, -60, 60], ['a', -13.2, 0, 3, -50, 50]] },
  twilight: { name: 'Dämmerungsschalter (Kontakt)', cat: 'Kontakte & Schalter', prefix: 'B', val: 'lx', kind: 'no', own: true, pins: pinsV,
    // Schließer, betätigt durch Helligkeit (Lichtpfeile auf das Kästchen)
    ops: [...NO, ['d', -2.3, 0, -8.5, 0], ['r', -15.5, -3.5, 7, 7], ['t', -12, 0.2, 'lx', 2.6], ['l', -19, -7, -16, -4.2], ['p', [-17.4, -4.4, -16, -4.2, -16.2, -5.6]], ['l', -17, -8, -14, -5.2], ['p', [-15.4, -5.4, -14, -5.2, -14.2, -6.6]]] },
  keysw: { name: 'Schlüsselschalter', cat: 'Kontakte & Schalter', prefix: 'S', val: '', kind: 'no', own: true, pins: pinsV,
    // Schließer, Betätigung durch Schlüssel (EN 60617-02-13)
    ops: [...NO, ['d', -2.3, 0, -8.5, 0], ['c', -12.5, 0, 2.2], ['l', -10.3, 0, -8.5, 0], ['l', -9.6, 0, -9.6, 1.8], ['l', -8.8, 0, -8.8, 1.2]] },
  clocksw: { name: 'Zeitschaltuhr (Kontakt)', cat: 'Kontakte & Schalter', prefix: 'K', val: '', kind: 'no', own: true, pins: pinsV,
    // Schließer, betätigt durch Uhrwerk (Uhrsymbol)
    ops: [...NO, ['d', -2.3, 0, -8.5, 0], ['c', -12, 0, 3.5], ['l', -12, 0, -12, -2.4], ['l', -12, 0, -10.3, 1]] },
  water: { name: 'Wassermelder (Kontakt)', cat: 'Kontakte & Schalter', prefix: 'B', val: '', kind: 'no', own: true, pins: pinsV,
    // Schließer, betätigt durch Feuchtigkeit (Wellen im Kästchen)
    ops: [...NO, ['d', -2.3, 0, -8.5, 0], ['r', -15.5, -3.5, 7, 7], ['p', [-14.6, -1, -13.6, -2, -12.6, -1, -11.6, -2, -10.6, -1, -9.4, -2]], ['p', [-14.6, 1.8, -13.6, 0.8, -12.6, 1.8, -11.6, 0.8, -10.6, 1.8, -9.4, 0.8]]] },
  flasher: { name: 'Blinkrelais / Taktgeber', cat: 'Relais & Schutz', prefix: 'K', val: '1 s', kind: 'coil', pins: [[0, -10, 'A1'], [0, 10, 'A2']],
    // Spule mit Taktsymbol (Rechteckschwingung)
    ops: [['l', 0, -10, 0, -3.5], ['r', -6, -3.5, 12, 7], ['p', [-4.5, 1.5, -2.5, 1.5, -2.5, -1.5, 0, -1.5, 0, 1.5, 2.5, 1.5, 2.5, -1.5, 4.5, -1.5]], ['l', 0, 3.5, 0, 10]] },
});

const pinsV15 = [[0, -15, '1'], [0, 15, '2']];
Object.assign(SYMBOLS, {
  estop: { name: 'Not-Halt (Pilztaster)', cat: 'Kontakte & Schalter', prefix: 'S', val: '', kind: 'nc', own: true, pins: pinsV,
    ops: [...NC, ['d', 2.4, -0.8, -2.2, -0.8], ['d', -6.2, -0.8, -8, -0.8], ['a', -9.5, -0.8, 2.6, 90, 270], ['l', -9.5, -3.4, -9.5, 1.8],
      ['c', -4.2, -4.6, 2], ['l', -5.4, -4.6, -3, -4.6], ['p', [-3.8, -5.4, -3, -4.6, -3.8, -3.8]], // Zwangsöffnung
      ['l', -6.2, -0.8, -5.2, 0.4], ['l', -5.2, 0.4, -4.2, -0.8], ['l', -4.2, -0.8, -2.2, -0.8]] }, // Verrastung
  limit: { name: 'Positionsschalter (Endschalter)', cat: 'Kontakte & Schalter', prefix: 'B', val: '', kind: 'no', own: true, pins: pinsV,
    ops: [...NO, ['p', [-2.8, -1.6, -4.4, -0.4, -2.3, -0.4], false]] }, // DIN EN 60617-07-08-01: Dreieck am Schaltstück
  pressure: { name: 'Druckschalter', cat: 'Kontakte & Schalter', prefix: 'B', val: 'p', kind: 'no', own: true, pins: pinsV,
    ops: [...NO, ['d', -2.3, 0, -7, 0], ['r', -11, -2.5, 4, 5], ['t', -9, 0, 'p', 2.6]] },
  thermo: { name: 'Temperaturschalter (Thermostat)', cat: 'Kontakte & Schalter', prefix: 'B', val: 'ϑ', kind: 'nc', own: true, pins: pinsV,
    ops: [...NC, ['d', 2.4, -0.8, -6.5, -0.8], ['t', -9, -0.8, 'ϑ', 4]] }, // temperaturabhängig: ϑ am Schaltglied (EN 60617-07-09)
  float: { name: 'Schwimmerschalter', cat: 'Kontakte & Schalter', prefix: 'B', val: '', kind: 'no', own: true, pins: pinsV,
    ops: [...NO, ['d', -2.3, 0, -7, 0], ['c', -9.5, 0, 2.5]] },
  main3: { name: 'Hauptkontakte 3-polig (Schütz)', cat: 'Kontakte & Schalter', prefix: 'Q', val: '', kind: 'no', pins: [[-5, -10, '1'], [-5, 10, '2'], [0, -10, '3'], [0, 10, '4'], [5, -10, '5'], [5, 10, '6']],
    ops: [-5, 0, 5].flatMap((x) => [['l', x, -10, x, -5], ['l', x, 10, x, 5], ['l', x, 5, x - 3.5, -5.5], ['a', x, -3.9, 1.1, 90, 270]]).concat([['d', -6.8, 0, 3.2, 0]]) },
  mpcb: { name: 'Motorschutzschalter 3-polig', cat: 'Relais & Schutz', prefix: 'Q', val: '', pins: [[-5, -10, '1'], [-5, 10, '2'], [0, -10, '3'], [0, 10, '4'], [5, -10, '5'], [5, 10, '6']],
    ops: [-5, 0, 5].flatMap((x) => [['l', x, -10, x, -5], ['l', x, 10, x, 5], ['l', x, 5, x - 3.5, -5.5], ['l', x - 1.2, -6.2, x + 1.2, -3.8], ['l', x - 1.2, -3.8, x + 1.2, -6.2]]).concat([
      ['d', -13, 0, 3.2, 0], // Wirklinie
      ['l', -13, 0, -14.5, 0], ['l', -14.5, 0, -14.5, 3], ['l', -14.5, 3, -16, 3], // Drehantrieb (EN 60617-02-13-04)
      ['d', 3.2, 0, 8.5, 0], ['d', 8.5, -4, 8.5, 4], ['d', 8.5, -4, 10, -4], ['d', 8.5, 4, 10, 4],
      ['r', 10, -7, 6, 6], ['p', [11, -2.5, 13, -2.5, 13, -5.5, 15, -5.5]], // thermischer Auslöser (Bimetall)
      ['r', 10, 1, 6, 6], ['t', 13, 4, 'I>', 2.1]]) }, // magnetischer Auslöser
  rcd: { name: 'Fehlerstromschutzschalter (RCD)', cat: 'Relais & Schutz', prefix: 'F', val: '30 mA', pins: [[-5, -15, 'L'], [-5, 15, 'L'], [5, -15, 'N'], [5, 15, 'N']],
    // Schaltkontakte (ohne Kurzschluss-Abschaltvermögen), Summenstromwandler um L und N, Auslöser IΔ (DIN EN 61008 / Tabellenbuch)
    ops: [-5, 5].flatMap((x) => [['l', x, -15, x, -5], ['l', x, 15, x, 5], ['l', x, 5, x - 3.5, -5.5]]).concat([
      ['d', -10, 0, 2.6, 0], ['p', [8.0, 9.0, 7.73, 9.57, 6.93, 10.1, 5.66, 10.56, 4.0, 10.91, 2.07, 11.13, 0.0, 11.2, -2.07, 11.13, -4.0, 10.91, -5.66, 10.56, -6.93, 10.1, -7.73, 9.57, -8.0, 9.0, -7.73, 8.43, -6.93, 7.9, -5.66, 7.44, -4.0, 7.09, -2.07, 6.87, -0.0, 6.8, 2.07, 6.87, 4.0, 7.09, 5.66, 7.44, 6.93, 7.9, 7.73, 8.43, 8.0, 9.0], true], ['r', -16, -3, 6, 6], ['t', -13, 0, 'IΔ', 2.1], ['d', -8, 9, -13, 9], ['d', -13, 9, -13, 3]]) },
  coil_off: { name: 'Zeitrelais (abfallverzögert)', cat: 'Relais & Schutz', prefix: 'K', val: '5 s', kind: 'coil', pins: [[0, -10, 'A1'], [0, 10, 'A2']],
    ops: [['l', 0, -10, 0, -3.5], ['r', -6, -3.5, 12, 7], ['r', -6, -3.5, 3.5, 7, true], ['l', 0, 3.5, 0, 10]] },
  impulse: { name: 'Stromstoßschalter (Spule)', cat: 'Relais & Schutz', prefix: 'K', val: '', kind: 'coil', pins: [[0, -10, 'A1'], [0, 10, 'A2']],
    ops: [['l', 0, -10, 0, -3.5], ['r', -6, -3.5, 12, 7], ['p', [-4, 1.8, 0, 1.8, 0, -1.8, 4, -1.8]], ['l', 0, 3.5, 0, 10]] }, // Stromstoßrelais: Kippstufe im Antrieb
  staircase: { name: 'Treppenlichtzeitschalter', cat: 'Relais & Schutz', prefix: 'K', val: '3 min', kind: 'coil', pins: [[0, -10, 'A1'], [0, 10, 'A2']],
    ops: [['l', 0, -10, 0, -3.5], ['r', -6, -3.5, 12, 7], ['c', 0, 0, 2.4], ['l', 0, 0, 0, -1.6], ['l', 0, 0, 1.2, 0.6], ['l', 0, 3.5, 0, 10]] },
  surge: { name: 'Überspannungsschutz', cat: 'Relais & Schutz', prefix: 'F', val: '', pins: pinsV,
    ops: [['l', 0, -10, 0, -5], ['r', -2.5, -5, 5, 10], ['l', 0, -5, 0, 0.5], ['p', [-1.4, -0.5, 1.4, -0.5, 0, 2.2], true, true], ['l', 0, 5, 0, 10]] },
  meter: { name: 'Elektrizitätszähler (kWh)', cat: 'Verbraucher & Melder', prefix: 'P', val: 'kWh', pins: pinsV, ops: [['l', 0, -10, 0, -5], ['r', -6, -5, 12, 10], ['l', -6, -1.5, 6, -1.5], ['t', 0, 1.8, 'Wh', 2.8], ['l', 0, 5, 0, 10]] },
  bell: { name: 'Klingel / Wecker', cat: 'Verbraucher & Melder', prefix: 'P', val: '', pins: pinsV, ops: [['l', -2, -5.5, -2, 5.5], ['a', -2, 0, 5.5, -90, 90], ['p', [0, -10, 0, -8, -6, -8, -6, -3, -2, -3]], ['p', [0, 10, 0, 8, -6, 8, -6, 3, -2, 3]]] },
  gong: { name: 'Gong', cat: 'Verbraucher & Melder', prefix: 'P', val: '', pins: pinsV, ops: [['l', -2, -5.5, -2, 5.5], ['a', -2, 0, 5.5, -90, 90], ['l', -2, 0, 3.5, 0], ['p', [0, -10, 0, -8, -6, -8, -6, -3, -2, -3]], ['p', [0, 10, 0, 8, -6, 8, -6, 3, -2, 3]]] },
  speaker: { name: 'Lautsprecher', cat: 'Verbraucher & Melder', prefix: 'B', val: '8 Ω', pins: [[0, -10, '1'], [0, 10, '2']],
    ops: [['l', 0, -10, 0, -3], ['l', 0, 3, 0, 10], ['r', -2, -3, 3, 6], ['p', [1, -3, 5.5, -6.5, 5.5, 6.5, 1, 3]]] },
  fluor: { name: 'Leuchtstofflampe', cat: 'Verbraucher & Melder', prefix: 'E', val: '', pins: pinsV, ops: [['l', 0, -10, 0, -8], ['l', 0, 8, 0, 10], ['l', -1.5, -8, 1.5, -8], ['l', -1.5, 8, 1.5, 8], ['l', -1.5, -8, -1.5, 8], ['l', 1.5, -8, 1.5, 8]] },
  generator: { name: 'Generator', cat: 'Quellen & Erde', prefix: 'G', val: '', pins: pinsV, ops: [['l', 0, -10, 0, -7], ['c', 0, 0, 7], ['l', 0, 7, 0, 10], ['t', 0, 0, 'G', 5.5]] },
  solar: { name: 'Solarzelle / PV-Modul', cat: 'Quellen & Erde', prefix: 'G', val: '', pins: [[0, -10, '+'], [0, 10, '−']],
    ops: [['l', 0, -10, 0, -1.5], ['l', -5, -1.5, 5, -1.5], ['l', -2.5, 1.5, 2.5, 1.5], ['l', 0, 1.5, 0, 10], ...arrow(-9, -8, -5.5, -4.5), ...arrow(-9, -4, -5.5, -0.5)] },
  ptc: { name: 'Kaltleiter (PTC)', cat: 'Passiv', prefix: 'R', val: '', pins: pinsH, ops: [['l', -10, 0, -6, 0], ['r', -6, -2, 12, 4], ['l', 6, 0, 10, 0], ['p', [-7, 5, -4, 5, 6, -5]], ['t', 7.5, 4.5, '+ϑ', 2.4]] },
  ntc: { name: 'Heißleiter (NTC)', cat: 'Passiv', prefix: 'R', val: '', pins: pinsH, ops: [['l', -10, 0, -6, 0], ['r', -6, -2, 12, 4], ['l', 6, 0, 10, 0], ['p', [-7, 5, -4, 5, 6, -5]], ['t', 7.5, 4.5, '−ϑ', 2.4]] },
  ldr: { name: 'Fotowiderstand (LDR)', cat: 'Passiv', prefix: 'R', val: '', pins: pinsH, ops: [['l', -10, 0, -6, 0], ['r', -6, -2, 12, 4], ['l', 6, 0, 10, 0], ...arrow(-5, -8, -2, -3), ...arrow(-1, -8, 2, -3)] },
  varcap: { name: 'Drehkondensator', cat: 'Passiv', prefix: 'C', val: '', pins: pinsH, ops: [['l', -10, 0, -1.5, 0], ['l', -1.5, -4, -1.5, 4], ['l', 1.5, -4, 1.5, 4], ['l', 1.5, 0, 10, 0], ...arrow(-5, 5, 5, -5)] },
  photodiode: { name: 'Fotodiode', cat: 'Halbleiter', prefix: 'V', val: '', pins: [[-10, 0, 'A'], [10, 0, 'K']],
    ops: [['l', -10, 0, -3, 0], ['p', [-3, -3.5, -3, 3.5, 3, 0], true, false], ['l', 3, -3.5, 3, 3.5], ['l', 3, 0, 10, 0], ...arrow(4, -8, 1, -4.5), ...arrow(7, -6.5, 4, -3)] },
  thyristor: { name: 'Thyristor', cat: 'Halbleiter', prefix: 'V', val: '', pins: [[-10, 0, 'A'], [10, 0, 'K'], [5, 10, 'G']],
    ops: [['l', -10, 0, -3, 0], ['p', [-3, -3.5, -3, 3.5, 3, 0], true, false], ['l', 3, -3.5, 3, 3.5], ['l', 3, 0, 10, 0], ['l', 3, 2, 5, 5], ['l', 5, 5, 5, 10]] },
  triac: { name: 'Triac', cat: 'Halbleiter', prefix: 'V', val: '', pins: [[0, -10, 'A1'], [0, 10, 'A2'], [-10, 5, 'G']],
    ops: [['l', 0, -10, 0, -4], ['l', 0, 4, 0, 10], ['l', -5, -4, 5, -4], ['l', -5, 4, 5, 4], ['p', [-5, -4, -2.5, 4, 0, -4], true, false], ['p', [0, 4, 2.5, -4, 5, 4], true, false], ['l', -2.5, 3, -6, 5], ['l', -6, 5, -10, 5]] },
  diac: { name: 'Diac', cat: 'Halbleiter', prefix: 'V', val: '', pins: pinsV,
    ops: [['l', 0, -10, 0, -4], ['l', 0, 4, 0, 10], ['l', -5, -4, 5, -4], ['l', -5, 4, 5, 4], ['p', [-5, -4, -2.5, 4, 0, -4], true, false], ['p', [0, 4, 2.5, -4, 5, 4], true, false]] },
  bridge: { name: 'Brückengleichrichter', cat: 'Halbleiter', prefix: 'V', val: '', pins: [[0, -15, '~'], [0, 15, '~'], [-15, 0, '−'], [15, 0, '+']],
    ops: [['p', [0, -10, 10, 0, 0, 10, -10, 0], true, false], ['l', 0, -15, 0, -10], ['l', 0, 15, 0, 10], ['l', -15, 0, -10, 0], ['l', 15, 0, 10, 0], ['p', [-4.79, -1.96, -8.04, -5.21, -3.59, -6.41], true, true], ['l', -1.96, -4.79, -5.21, -8.04], ['p', [-8.04, 5.21, -4.79, 1.96, -3.59, 6.41], true, true], ['l', -5.21, 8.04, -1.96, 4.79], ['p', [1.96, -4.79, 5.21, -8.04, 6.41, -3.59], true, true], ['l', 4.79, -1.96, 8.04, -5.21], ['p', [5.21, 8.04, 1.96, 4.79, 6.41, 3.59], true, true], ['l', 8.04, 5.21, 4.79, 1.96], ['t', 13, -2.5, '+', 2.4], ['t', -13, -2.5, '−', 2.4]] },
  opto: { name: 'Optokoppler', cat: 'Halbleiter', prefix: 'U', val: '', pins: [[-15, -5, 'A'], [-15, 5, 'K'], [15, -5, 'C'], [15, 5, 'E']],
    ops: [['r', -10, -10, 20, 20], ['l', -15, -5, -6, -5], ['l', -15, 5, -6, 5], ['l', -6, -5, -6, -2], ['l', -6, 5, -6, 2], ['p', [-8.5, -2, -3.5, -2, -6, 2], true, false], ['l', -8.5, 2, -3.5, 2], ...arrow(-2, 0, 2, 0),
      ['l', 4, -3, 4, 3], ['l', 4, -1, 9, -5], ['l', 9, -5, 15, -5], ['l', 4, 1, 9, 5], ['p', [8, 4.2, 6.32, 3.75, 7.18, 2.65], true, true], ['l', 9, 5, 15, 5]] },
  plc_in: { name: 'SPS-Eingang', cat: 'Verbindungen', prefix: 'A', val: 'E0.0', pins: [[0, -10, 'I']], ops: [['l', 0, -10, 0, -4], ['r', -6, -4, 12, 7], ['t', 0, -0.5, 'E', 3]] },
  plc_out: { name: 'SPS-Ausgang', cat: 'Verbindungen', prefix: 'A', val: 'A0.0', pins: [[0, 10, 'Q']], ops: [['r', -6, -3, 12, 7], ['l', 0, 4, 0, 10], ['t', 0, 0.5, 'A', 3]] },
  plug: { name: 'Steckverbindung', cat: 'Verbindungen', prefix: 'X', val: '', pins: pinsV, ops: [['l', 0, -10, 0, -2], ['p', [-2, -2, 0, 0.5, 2, -2]], ['a', 0, 2.5, 2.2, 180, 360], ['l', 0, 2.5, 0, 10]] },
  ...installSymbols(),
  ...siemensSymbols(),
  ...cabinetSymbols(),
  ...cabinetCatalog(cab),
  ...plantSymbols(),
  ...driveSymbols(),
});

/** SPS-Baugruppe als Kasten mit Anschlüssen (Bezeichnungen nach Siemens-Klemmenbelegung). */
function plc(name, { w = 40, left = [], right = [], top = [], bottom = [], title = name, sub = '', cat = 'Siemens SPS', prefix = 'A', val = '' }) {
  const off = top.length ? 2 : 1; // Platz für die oberen Anschlussnamen
  const n = Math.max(left.length, right.length, 2) + off - 1;
  let h = (n + 1) * 5 + (bottom.length ? 5 : 0); if (h % 10) h += 5;
  const x0 = -w / 2, y0 = -h / 2, x1 = w / 2, y1 = h / 2;
  const ops = [['r', x0, y0, w, h, '#f4f6f8'], ['b', x0 + 0.4, y0 + 0.4, w - 0.8, 3.2, '#009999']];
  const pins = [];
  left.forEach((t, i) => { const y = y0 + 5 * (i + off); pins.push([x0 - 5, y, t]); ops.push(['l', x0 - 5, y, x0, y], ['t', x0 + 1, y, t, 2, 'left']); });
  right.forEach((t, i) => { const y = y0 + 5 * (i + off); pins.push([x1 + 5, y, t]); ops.push(['l', x1, y, x1 + 5, y], ['t', x1 - 1, y, t, 2, 'right']); });
  top.forEach((t, i) => { const x = x0 + 5 * (i + 1) + (w > 20 ? 5 : 0); pins.push([x, y0 - 5, t]); ops.push(['l', x, y0 - 5, x, y0], ['t', x, y0 + 5.6, t, 1.9]); });
  bottom.forEach((t, i) => { const x = x0 + 5 * (i + 1) + (w > 20 ? 5 : 0); pins.push([x, y1 + 5, t]); ops.push(['l', x, y1, x, y1 + 5], ['t', x, y1 - 2, t, 1.9]); });
  ops.push(['t', 0, y1 - (bottom.length ? 6.5 : 4), title, 2.6], sub ? ['t', 0, y1 - (bottom.length ? 9.5 : 7), sub, 2] : null);
  return { name, cat, prefix, val, kind: 'plc', pins, ops: ops.filter(Boolean) };
}

function siemensSymbols() {
  const I = (p, a, b) => Array.from({ length: b - a + 1 }, (_, i) => `${p}${a + i}`);
  const B = (byte, n, p = 'I') => Array.from({ length: n }, (_, i) => `${p}${byte}.${i}`);
  const relQ = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => [`Q${a + i}.1`, `Q${a + i}.2`]).flat();
  return {
    logo_24: plc('LOGO! 12/24 RCE', { w: 40, top: ['L+', 'M'], left: I('I', 1, 8), right: relQ(1, 4), title: 'LOGO! 12/24RCE', val: '6ED1052-1MD08-0BA1' }),
    logo_230: plc('LOGO! 230 RCE', { w: 40, top: ['L1', 'N'], left: I('I', 1, 8), right: relQ(1, 4), title: 'LOGO! 230RCE', val: '6ED1052-1FB08-0BA1' }),
    logo_dm8: plc('LOGO! DM8 24R (Erweiterung)', { w: 30, top: ['L+', 'M'], left: I('I', 9, 12), right: relQ(5, 8), title: 'LOGO! DM8' }),
    logo_am2: plc('LOGO! AM2 (Analog)', { w: 30, top: ['L+', 'M'], left: ['M1', 'I1', 'U1', 'M2', 'I2', 'U2'], title: 'LOGO! AM2' }),
    s7_1214: plc('S7-1200 CPU 1214C DC/DC/DC', { w: 50, top: ['L+', 'M', 'PE'], left: ['1M', ...B(0, 8), ...B(1, 6)], right: ['3L+', '3M', ...B(0, 8, 'Q'), ...B(1, 2, 'Q')], bottom: ['2M', 'AI0', 'AI1'], title: 'CPU 1214C', sub: 'DC/DC/DC', val: '6ES7214-1AG40-0XB0' }),
    s7_1212: plc('S7-1200 CPU 1212C DC/DC/DC', { w: 40, top: ['L+', 'M', 'PE'], left: ['1M', ...B(0, 8)], right: ['3L+', '3M', ...B(0, 6, 'Q')], bottom: ['2M', 'AI0', 'AI1'], title: 'CPU 1212C', sub: 'DC/DC/DC' }),
    s7_sm1221: plc('S7-1200 SM 1221 DI 8', { w: 30, left: ['1M', ...B(2, 8)], title: 'SM 1221', sub: 'DI 8×24VDC', val: '6ES7221-1BF32-0XB0' }),
    s7_sm1222: plc('S7-1200 SM 1222 DQ 8 Relais', { w: 30, right: ['1L', ...B(2, 4, 'Q'), '2L', ...['Q2.4', 'Q2.5', 'Q2.6', 'Q2.7']], title: 'SM 1222', sub: 'DQ 8×Relais', val: '6ES7222-1HF32-0XB0' }),
    s7_sm1231: plc('S7-1200 SM 1231 AI 4', { w: 30, top: ['L+', 'M'], left: ['0+', '0−', '1+', '1−', '2+', '2−', '3+', '3−'], title: 'SM 1231', sub: 'AI 4' }),
    s7_sm1232: plc('S7-1200 SM 1232 AQ 2', { w: 30, top: ['L+', 'M'], right: ['0M', '0', '1M', '1'], title: 'SM 1232', sub: 'AQ 2' }),
    s7_1511: plc('S7-1500 CPU 1511-1 PN', { w: 30, top: ['L+', 'M'], right: ['X1 P1', 'X1 P2'], title: 'CPU 1511-1', sub: 'PN', val: '6ES7511-1AK02-0AB0' }),
    s7_di16: plc('S7-1500 DI 16×24VDC', { w: 30, top: ['L+', 'M'], left: Array.from({ length: 16 }, (_, i) => `DI${i}`), title: 'DI 16', sub: '24VDC' }),
    s7_dq16: plc('S7-1500 DQ 16×24VDC/0,5A', { w: 30, top: ['L+', 'M'], right: Array.from({ length: 16 }, (_, i) => `DQ${i}`), title: 'DQ 16', sub: '24VDC/0,5A' }),
    s7_ai8: plc('S7-1500 AI 8×U/I', { w: 30, top: ['L+', 'M'], left: Array.from({ length: 8 }, (_, i) => `AI${i}`), title: 'AI 8', sub: 'U/I' }),
    sitop: plc('SITOP Stromversorgung 24 V', { w: 30, prefix: 'T', left: ['L', 'N', 'PE'], right: ['+24V', '+24V', '0V', '0V'], title: 'SITOP', sub: '24 V DC' }),
    s7_et200: plc('ET 200SP Interfacemodul', { w: 30, top: ['L+', 'M'], right: ['X1 P1', 'X1 P2'], title: 'ET 200SP', sub: 'IM 155-6 PN' }),
  };
}

/** Geräte für den Schaltschrank-Aufbauplan: maßstäbliche Frontansicht in Millimetern. */
export function cab(name, w, h, prefix, o = {}) {
  const x0 = -w / 2, y0 = -h / 2;
  const ops = [['r', x0, y0, w, h, o.fill || '#eef0f3']];
  // leichte Kante rechts/unten – wirkt plastischer
  if (w >= 10 && h >= 10 && !o.flat) ops.push(['b', x0 + w - 1.1, y0 + 0.6, 0.6, h - 1.2, 'rgba(0,0,0,.07)'], ['b', x0 + 0.6, y0 + h - 1.1, w - 1.2, 0.6, 'rgba(0,0,0,.07)']);
  let labY = o.labY ?? null;
  if (o.din) {
    // Anschlussreihen oben/unten mit Schrauben (Schlitz) je Pol und Klemmenbezeichnung
    const poles = o.poles || Math.max(1, Math.round(w / 17.5));
    ops.push(['b', x0 + 0.5, y0 + 0.5, w - 1, 11, '#dde1e7'], ['b', x0 + 0.5, h / 2 - 11.5, w - 1, 11, '#dde1e7']);
    const nums = o.nums || (o.lever || o.test ? defaultNums(poles, o.npole) : null);
    for (let i = 0; i < poles; i++) {
      const cx = x0 + (w / poles) * (i + 0.5);
      if (w / poles >= 8) {
        ops.push(['c', cx, y0 + 6, 2.2, '#ffffff'], ['l', cx - 1.5, y0 + 6 + 0.9, cx + 1.5, y0 + 6 - 0.9], ['c', cx, h / 2 - 6, 2.2, '#ffffff'], ['l', cx - 1.5, h / 2 - 6 + 0.9, cx + 1.5, h / 2 - 6 - 0.9]);
        if (nums && w / poles >= 11) ops.push(['t', cx + 4.4, y0 + 6.2, nums[0][i], 2, 'center', '#5a6170'], ['t', cx + 4.4, h / 2 - 5.8, nums[1][i], 2, 'center', '#5a6170']);
      }
    }
  }
  if (o.din && h >= 80) {
    // Frontbuckel (45 mm hohe Abdeckung) – typisch für Reiheneinbaugeräte, oben ein Schildfeld für das BMK
    ops.push(['r', x0 + 0.6, -22.5, w - 1.2, 45, o.hump || '#f6f7f9']);
    if (w >= 12 && !o.noLabel) { ops.push(['b', x0 + 1.4, -21.8, w - 2.8, 9.4, '#ffffff']); labY = labY ?? -17.1; }
  }
  if (o.lever) {
    const lw = Math.min(6, w * 0.32);
    ops.push(['r', -lw / 2, -10, lw, 14, o.leverC || '#2b2f36'], ['b', -lw / 2 + 0.6, -9, lw - 1.2, 3, '#4a505a']);
    if (w >= 15) ops.push(['t', 0, 7.6, 'I', 2.2]);
  }
  if (o.test) ops.push(['r', x0 + w - 7, 12, 5, 5, '#e9c46a'], ['t', x0 + w - 4.5, 19.5, 'T', 2]);
  if (o.pushin) {
    for (let i = 0; i < o.pushin; i++) {
      const cx = x0 + (w / o.pushin) * (i + 0.5), pw = Math.min(3.6, (w / o.pushin) * 0.7);
      ops.push(['b', cx - pw / 2, y0 + 2, pw, 5, o.pushC || '#f08c00'], ['b', cx - pw / 2, h / 2 - 7, pw, 5, o.pushC || '#f08c00']);
    }
  }
  if (o.leds) for (let i = 0; i < o.leds; i++) ops.push(['c', x0 + 4 + (i % 12) * 4, y0 + (o.ledY ?? 14) + Math.floor(i / 12) * 4, 1.1, i % 3 === 0 ? '#2ec05a' : '#9be3a9']);
  if (o.window) ops.push(['r', x0 + w * 0.2, y0 + h * 0.3, w * 0.6, h * 0.25, '#ffffff'], ['l', x0 + w * 0.25, y0 + h * 0.37, x0 + w * 0.75, y0 + h * 0.37], ['l', x0 + w * 0.25, y0 + h * 0.43, x0 + w * 0.6, y0 + h * 0.43]);
  if (o.siemens) ops.push(['b', x0 + 0.5, y0 + h * 0.17, w - 1, 2.5, o.stripe || '#009999']);
  if (o.stripe && !o.siemens) ops.push(['b', x0 + 0.5, y0 + h * 0.17, w - 1, 2.5, o.stripe]);
  if (o.color) ops.push(['b', x0 + 0.5, y0 + 0.5, w - 1, h - 1, o.color]);
  if (o.extra) ops.push(...o.extra);
  return {
    name, cat: o.cat || 'Schaltschrank', prefix, val: o.val || '', kind: 'cab', pins: [], ops, cw: w, ch: h, din: !!o.din || h <= 100, model: o.model || '', mount: o.mount || 'plate',
    ...(labY != null ? { labY } : {}), ...(o.sub ? { sub: o.sub } : {}), ...(o.depth ? { depth: o.depth } : {}), ...(o.term ? { term: true } : {}), ...(o.sign ? { sign: true } : {}),
    ...(o.overlay ? { overlay: true } : {}), ...(o.tcolor ? { tcolor: o.tcolor } : {}), ...(o.tags ? { tags: o.tags } : {}), ...(o.leverC ? { leverC: o.leverC } : {}),
  };
}
/** Klemmenbezeichnung von Schutz- und Schaltgeräten: oben 1 3 5 (N), unten 2 4 6 (N) */
function defaultNums(poles, npole) {
  const top = [], bot = [];
  for (let i = 0; i < poles; i++) {
    if (npole && i === poles - 1) { top.push('N'); bot.push('N'); continue; }
    top.push(String(2 * i + 1)); bot.push(String(2 * i + 2));
  }
  return [top, bot];
}

function cabinetSymbols() {
  const S = 'Schaltschrank', P = 'Schaltschrank – SPS', D = 'Schaltschrank – Tür & Klemmen';
  return {
    cab_mcb1: cab('Leitungsschutzschalter 1-polig', 17.5, 90, 'F', { din: true, lever: true, poles: 1, val: 'B16' }),
    cab_mcb3: cab('Leitungsschutzschalter 3-polig', 52.5, 90, 'F', { din: true, lever: true, poles: 3, val: 'B16' }),
    cab_rcd2: cab('Fehlerstromschutzschalter 2-polig', 35, 90, 'F', { din: true, npole: true, lever: true, test: true, poles: 2, val: '40 A / 30 mA' }),
    cab_rcd4: cab('Fehlerstromschutzschalter 4-polig', 70, 90, 'F', { din: true, npole: true, lever: true, test: true, poles: 4, val: '40 A / 30 mA' }),
    cab_rcbo: cab('FI/LS-Schalter 1+N', 35, 90, 'F', { din: true, npole: true, lever: true, test: true, poles: 2, val: 'B16 / 30 mA' }),
    cab_main: cab('Hauptschalter / Lasttrennschalter 3-polig', 52.5, 90, 'Q', { din: true, lever: true, poles: 3, val: '63 A' }),
    cab_spd: cab('Überspannungsschutz 4-polig', 70, 90, 'F', { din: true, poles: 4, window: true, val: 'Typ 2' }),
    cab_contactor: cab('Schütz (3RT2 Baugröße S00)', 45, 57.5, 'Q', { window: true, siemens: true, val: '24 V DC' }),
    cab_aux: cab('Hilfsschütz (3RH2)', 45, 57.5, 'K', { window: true, siemens: true }),
    cab_mpcb: cab('Motorschutzschalter (3RV2)', 45, 97, 'Q', { lever: true, siemens: true, val: '7–10 A' }),
    cab_ovl: cab('Überlastrelais (3RU2)', 45, 70, 'F', { window: true, siemens: true }),
    cab_phase: cab('Phasenüberwachungsrelais (Drehfeld, Ausfall)', 22.5, 90, 'K', { din: true, poles: 2, window: true, leds: 2, ledY: 18, val: '3 × 400 V' }),
    cab_ct: cab('Stromwandler (Aufsteck) 100/5 A', 60, 70, 'T', { fill: '#2b2f36', val: '100/5 A', extra: [['c', 0, -6, 18, '#16161a'], ['c', 0, -6, 13, '#c9ccd2'], ['b', -24, 22, 48, 8, '#555b65']] }),
    cab_rev: cab('Kompakt-Wendestarter 22,5 mm', 22.5, 140, 'Q', { din: true, poles: 3, window: true, leds: 3, ledY: 26, val: '0,09–2,2 kW' }),
    cab_mccb: cab('Kompaktleistungsschalter 3-polig', 105, 160, 'Q', { lever: true, fill: '#3d424d', val: '160 A', extra: [['b', -40, -60, 80, 30, '#2b2f36'], ['r', -8, -10, 16, 34, '#f2f3f5'], ['b', -45, 52, 90, 10, '#e53935']] }),
    cab_iolink: cab('IO-Link-Master 8 Ports', 60, 150, 'A', { cat: P, fill: '#2b2f36', leds: 8, ledY: 20, val: 'PROFINET', extra: [...[-48, -18, 12, 42].flatMap((y) => [['c', -14, y, 8, '#9aa0a8'], ['c', 14, y, 8, '#9aa0a8']])] }),
    cab_ups: cab('USV-Modul 24 V DC (mit Pufferakku)', 70, 90, 'T', { din: true, poles: 3, window: true, val: '24 V / 10 A' }),
    cab_dist: cab('Potentialverteiler 2 × 7 Anschlüsse', 45, 70, 'X', { din: true, fill: '#e9ecf1', extra: [['b', -20, -26, 40, 22, '#3e7bd6'], ['b', -20, 4, 40, 22, '#d62828']] }),
    cab_timer: cab('Zeitrelais', 17.5, 90, 'K', { din: true, poles: 1, window: true }),
    cab_coupler: cab('Koppelrelais', 6.2, 90, 'K', { color: '#e6e8ec' }),
    cab_impulse: cab('Stromstoßschalter', 17.5, 90, 'K', { din: true, poles: 1, lever: true }),
    cab_stair: cab('Treppenlichtzeitschalter', 17.5, 90, 'K', { din: true, poles: 1, window: true }),
    cab_vfd: cab('Frequenzumrichter (Wandmontage)', 72, 180, 'T', { fill: '#3a3f47', val: '0,75 kW', extra: [['b', -32, -82, 64, 30, '#2b2f36'], ['b', -26, -77, 52, 16, '#7fd1a8'], ['t', 0, -67, '50.0 Hz', 5, 'center', '#0b3b25'], ['c', -16, -40, 5, '#e2e5ea'], ['c', 0, -40, 5, '#2ec05a'], ['c', 16, -40, 5, '#e53935'], ...[-10, -2, 6, 14, 22, 30, 38, 46].map((y) => ['b', -28, y, 56, 3, '#2b2f36']), ['b', -32, 66, 64, 14, '#555b65'], ...[-24, -12, 0, 12, 24].map((x) => ['c', x, 73, 2.2, '#c9ccd2'])] }),
    cab_soft: cab('Sanftanlasser', 45, 100, 'T', { din: true, poles: 3, fill: '#e6e9ee', val: '7,5 kW', extra: [['c', -8, -2, 5, '#ffffff'], ['l', -8, -2, -6, -6], ['c', 10, -2, 5, '#ffffff'], ['l', 10, -2, 12, -6], ['c', -12, 14, 1.4, '#2ec05a'], ['c', -6, 14, 1.4, '#f2c500']] }),
    cab_heater: cab('Schaltschrankheizung', 60, 110, 'E', { fill: '#3d424d', val: '50 W', extra: [...[-40, -28, -16, -4, 8, 20, 32].map((y) => ['b', -26, y, 52, 6, '#555b65']), ['b', -26, 44, 52, 8, '#e53935']] }),
    cab_thermo: cab('Thermostat (Schrankklima)', 35, 90, 'B', { din: true, poles: 2, fill: '#f2f3f5', val: '5–60 °C', extra: [['c', 0, 0, 11, '#e53935'], ['c', 0, 0, 8, '#ffffff'], ['l', 0, 0, 0, -7], ['t', 0, 16, '°C', 3, 'center', '#3d424d']] }),
    cab_light: cab('LED-Schrankleuchte mit Türkontakt', 300, 30, 'E', { fill: '#f6f7f9', extra: [['b', -140, -9, 280, 18, '#fffbe8'], ['b', 142, -10, 6, 20, '#3d424d']] }),
    cab_neozed: cab('NEOZED-Sicherungssockel D02 3-polig', 81, 90, 'F', { din: true, poles: 3, fill: '#e9ecf1', val: '35 A', extra: [-27, 0, 27].flatMap((x) => [['c', x, 0, 11, '#c9ccd2'], ['c', x, 0, 6, '#9aa0a8']]) }),
    cab_psu: cab('Netzteil 24 V DC', 52.5, 90, 'T', { din: true, poles: 3, window: true, val: '24 V / 5 A' }),
    cab_bell: cab('Klingeltransformator', 35, 90, 'T', { din: true, poles: 2 }),
    cab_meter: cab('Energiezähler (4 TE)', 70, 90, 'P', { din: true, poles: 4, window: true }),
    cab_socket: cab('Steckdose für Hutschiene', 45, 90, 'X', { din: true, poles: 1, extra: [['c', 0, 0, 12, '#ffffff'], ['c', -4, 0, 1.6, true], ['c', 4, 0, 1.6, true]] }),
    cab_logo: cab('LOGO! Basismodul', 71.5, 90, 'A', { cat: P, din: true, poles: 4, siemens: true, window: true, val: 'LOGO! 12/24RCE' }),
    cab_logo_dm: cab('LOGO! Erweiterung DM8', 36, 90, 'A', { cat: P, din: true, poles: 2, siemens: true }),
    cab_1214: cab('S7-1200 CPU 1214C', 110, 100, 'A', { cat: P, din: true, poles: 6, siemens: true, window: true, leds: 14, ledY: 30, val: 'CPU 1214C DC/DC/DC', model: 'plc' }),
    cab_1212: cab('S7-1200 CPU 1212C', 90, 100, 'A', { cat: P, din: true, poles: 5, siemens: true, window: true, leds: 10, ledY: 30, model: 'plc' }),
    cab_sm1200: cab('S7-1200 Signalmodul', 45, 100, 'A', { cat: P, din: true, poles: 2, siemens: true, leds: 8, ledY: 30, model: 'plc' }),
    cab_1511: cab('S7-1500 CPU 1511', 35, 147, 'A', { cat: P, siemens: true, window: true, fill: '#3b4048', leds: 3, ledY: 8, model: 'plc1500' }),
    cab_sm1500: cab('S7-1500 Signalmodul', 35, 147, 'A', { cat: P, siemens: true, fill: '#3b4048', leds: 6, ledY: 10, model: 'plc1500' }),
    cab_pm1500: cab('S7-1500 Stromversorgung PM', 50, 147, 'T', { cat: P, siemens: true, fill: '#3b4048', model: 'plc1500' }),
    cab_et200: cab('ET 200SP Interfacemodul', 50, 117, 'A', { cat: P, siemens: true, fill: '#d8dbe0', leds: 6, ledY: 12, pushin: 4, model: 'plc' }),
    cab_term: cab('Durchgangsklemme 2,5 mm²', 5.2, 56, 'X', { term: true, cat: D, color: '#c9ccd2', pushin: 1, model: 'term' }),
    cab_term_pe: cab('Schutzleiterklemme (PE)', 5.2, 56, 'X', { term: true, cat: D, extra: [['b', -2.1, -27.5, 4.2, 55, '#2e9e47'], ['b', -2.1, -10, 4.2, 6, '#f2d43a'], ['b', -2.1, 6, 4.2, 6, '#f2d43a']] }),
    cab_term_n: cab('N-Klemme', 5.2, 56, 'X', { term: true, cat: D, color: '#3e7bd6', pushin: 1, model: 'term' }),
    cab_term_end: cab('Endhalter', 9, 40, 'X', { cat: D, color: '#8a8f98' }),
    cab_door_btn: cab('Befehlsgerät ⌀22 (Taster)', 30, 30, 'S', { cat: D, mount: 'door', fill: '#ffffff', extra: [['c', 0, 0, 11, '#16161a'], ['c', 0, 0, 8.5, '#4caf50']] }),
    cab_door_lamp: cab('Leuchtmelder ⌀22', 30, 30, 'P', { cat: D, mount: 'door', fill: '#ffffff', extra: [['c', 0, 0, 11, '#16161a'], ['c', 0, 0, 8.5, '#ffd34d']] }),
    cab_door_estop: cab('Not-Halt ⌀40', 50, 50, 'S', { cat: D, mount: 'door', fill: '#ffd34d', extra: [['c', 0, 0, 20, '#e53935']] }),
    cab_door_main: cab('Hauptschalter (Tür)', 64, 64, 'Q', { cat: D, mount: 'door', fill: '#ffd34d', extra: [['r', -6, -24, 12, 48, '#e53935']] }),
    cab_smps: cab('Schaltnetzteil offen (z. B. 350 W)', 215, 115, 'T', { cat: S, fill: '#c9cdd3', extra: [
      ...Array.from({ length: 9 }, (_, i) => ['c', -95 + i * 8, -40, 1.4, '#9aa0a8']), ...Array.from({ length: 9 }, (_, i) => ['c', -95 + i * 8, -30, 1.4, '#9aa0a8']),
      ['c', 40, -15, 24, '#d9dce1'], ['c', 40, -15, 8, '#3d424d'], ...[-20, -10, 0, 10, 20].map((d) => ['l', 40 - 22, -15 + d, 40 + 22, -15 + d]),
      ['b', -107, 30, 18, 26, '#2a7c3c'], ['b', 60, 40, 22, 12, '#ffd34d'], ['t', 71, 46, '!', 6]] }),
    cab_smps_s: cab('Schaltnetzteil klein (gelocht)', 99, 97, 'T', { cat: S, fill: '#d0d4d9', extra: [
      ...Array.from({ length: 64 }, (_, i) => ['c', -38 + (i % 8) * 10 + (Math.floor(i / 8) % 2) * 5, -38 + Math.floor(i / 8) * 10, 2.6, '#aab0b8']), ['c', 30, 25, 6, '#e8d54a']] }),
    cab_rpi: cab('Raspberry Pi (mit Hutschienenhalter)', 85, 56, 'A', { cat: P, fill: '#2f8a46', extra: [
      ['b', -42.5, -27, 50, 5, '#d4a53a'], ['r', -28, -10, 16, 16, '#3a3f47'], ['r', 22, -22, 21, 16, '#c7ccd3'], ['r', 22, 2, 21, 16, '#c7ccd3'], ['r', 28, -8, 15, 12, '#c7ccd3'], ['b', -42.5, 22, 8, 5, '#c7ccd3']] }),
    cab_board: cab('Steuerplatine / Mainboard', 110, 85, 'A', { cat: P, fill: '#1f2329', extra: [
      ...Array.from({ length: 8 }, (_, i) => ['b', -48 + i * 11, -38, 8, 10, '#d63a3a']), ['r', -10, -10, 20, 20, '#3a3f47'], ['b', -50, 20, 100, 6, '#e8a33a'], ['b', -50, 30, 100, 6, '#3a7bd5']] }),
    cab_relay8: cab('Relaiskarte 8-Kanal', 138, 56, 'K', { cat: P, fill: '#1d4fa0', extra: Array.from({ length: 8 }, (_, i) => ['b', -64 + i * 16.5, -18, 14, 18, '#2a6bd6']) }),
    cab_holder: cab('Hutschienen-Endhalter', 10, 45, 'X', { cat: D, color: '#7ed321' }),
    // ---- neu: Netzwerk, Sicherheit, Klemmen
    cab_switch: cab('Industrial-Ethernet-Switch 8 Ports', 60, 115, 'K', { cat: P, fill: '#c9ccd2', model: 'switch', extra: [
      ...Array.from({ length: 8 }, (_, i) => ['r', -24 + (i % 2) * 26, -30 + Math.floor(i / 2) * 15, 22, 12, '#2b2f36']), ['b', -28, -50, 56, 10, '#d62828'], ['t', 0, -45, 'ETHERNET', 3.5, 'center', '#ffffff']] }),
    cab_safety: cab('Sicherheitsrelais (Not-Halt-Schaltgerät)', 22.5, 100, 'K', { cat: S, fill: '#f2c500', din: false, model: 'safety', pushin: 2, leds: 4, ledY: 22, extra: [['r', -9, -8, 18, 22, '#3d424d'], ['t', 0, 3, 'SAFE', 3, 'center', '#ffffff']] }),
    cab_coupler_pi: cab('Relaismodul Push-in 6,2 mm', 6.2, 96, 'K', { cat: S, fill: '#d9dce1', pushin: 1, leds: 1, ledY: 30, model: 'term' }),
    cab_term_fuse: cab('Sicherungsklemme 5×20', 8.2, 75, 'F', { term: true, cat: D, fill: '#9aa0a8', model: 'term', extra: [['r', -3.5, -14, 7, 28, '#2b2f36']] }),
    cab_term_2: cab('Doppelstockklemme 2,5 mm²', 5.2, 70, 'X', { term: true, cat: D, color: '#c9ccd2', pushin: 1, model: 'term', extra: [['b', -2.6, -3, 5.2, 6, '#ffffff']] }),
    cab_term_bridge: cab('Klemmenblock mit Brücke (10 Klemmen)', 52, 56, 'X', { cat: D, fill: '#c9ccd2', model: 'term', pushin: 10, extra: [['b', -24, -3, 48, 3, '#d62828']] }),
    cab_io_rem: cab('Remote-I/O-Modul (Push-in)', 12.5, 120, 'A', { cat: P, fill: '#d9dce1', pushin: 2, leds: 3, ledY: 12, model: 'plc' }),
    // ---- Tür
    cab_door_btn_red: cab('Taster rot (AUS) ⌀22', 30, 30, 'S', { cat: D, mount: 'door', fill: '#ffffff', extra: [['c', 0, 0, 11, '#16161a'], ['c', 0, 0, 8.5, '#e53935']] }),
    cab_door_sel: cab('Wahlschalter ⌀22 (0–I)', 30, 30, 'S', { cat: D, mount: 'door', fill: '#ffffff', extra: [['c', 0, 0, 11, '#16161a'], ['r', -2.5, -8, 5, 16, '#2b2f36']] }),
    cab_door_key: cab('Schlüsselschalter ⌀22', 30, 30, 'S', { cat: D, mount: 'door', fill: '#ffffff', extra: [['c', 0, 0, 11, '#16161a'], ['c', 0, 0, 7, '#c9ccd2'], ['r', -1, -4, 2, 8, '#2b2f36']] }),
    cab_door_pot: cab('Sollwertsteller (Poti) ⌀22', 30, 30, 'R', { cat: D, mount: 'door', fill: '#ffffff', extra: [['c', 0, 0, 11, '#16161a'], ['c', 0, 0, 8, '#3d424d'], ['l', 0, 0, 0, -8]] }),
    cab_door_buzzer: cab('Summer ⌀22', 30, 30, 'P', { cat: D, mount: 'door', fill: '#ffffff', extra: [['c', 0, 0, 11, '#16161a'], ['c', 0, 0, 8, '#3d424d'], ...[-4, 0, 4].map((x) => ['c', x, 0, 1, '#9aa0a8'])] }),
    cab_door_label: cab('Bezeichnungsschild', 50, 15, 'X', { cat: D, mount: 'door', fill: '#ffffff' }),
    cab_door_tower: cab('Signalsäule (rot/gelb/grün)', 40, 40, 'P', { cat: 'Schaltschrank – Außen', mount: 'top', fill: '#3d424d', model: 'tower', extra: [['c', 0, 0, 17, '#e53935'], ['c', 0, 0, 12, '#ffd34d'], ['c', 0, 0, 7, '#4caf50']] }),
    // ---- außen am Schrank
    cab_cee16_5: cab('CEE-Anbausteckdose 16 A 5-pol. 400 V', 75, 90, 'X', { cat: 'Schaltschrank – Außen', mount: 'right', fill: '#d62828', model: 'cee', val: '16 A 400 V', extra: [['c', 0, 6, 26, '#b71c1c'], ...[[0, -6], [-10, 2], [10, 2], [-6, 16], [6, 16]].map(([x, y]) => ['c', x, y + 2, 2.4, '#2b2f36'])] }),
    cab_cee32_5: cab('CEE-Anbausteckdose 32 A 5-pol. 400 V', 90, 105, 'X', { cat: 'Schaltschrank – Außen', mount: 'right', fill: '#d62828', model: 'cee', val: '32 A 400 V', extra: [['c', 0, 6, 32, '#b71c1c'], ...[[0, -8], [-13, 2], [13, 2], [-8, 20], [8, 20]].map(([x, y]) => ['c', x, y + 2, 3, '#2b2f36'])] }),
    cab_cee16_3: cab('CEE-Anbausteckdose 16 A 3-pol. 230 V', 70, 85, 'X', { cat: 'Schaltschrank – Außen', mount: 'right', fill: '#1f6fd6', model: 'cee', val: '16 A 230 V', extra: [['c', 0, 6, 24, '#1556ad'], ...[[0, -6], [-9, 10], [9, 10]].map(([x, y]) => ['c', x, y + 2, 2.4, '#2b2f36'])] }),
    cab_cee_inlet: cab('CEE-Anbaustecker 16 A 5-pol. (Einspeisung)', 75, 90, 'X', { cat: 'Schaltschrank – Außen', mount: 'right', fill: '#d62828', model: 'cee', val: 'Einspeisung', extra: [['c', 0, 6, 26, '#7f1010'], ...[[0, -6], [-10, 2], [10, 2], [-6, 16], [6, 16]].map(([x, y]) => ['c', x, y + 2, 2, '#e0e0e0'])] }),
    cab_schuko_out: cab('Schutzkontakt-Anbausteckdose 230 V', 70, 70, 'X', { cat: 'Schaltschrank – Außen', mount: 'right', fill: '#8a8f98', model: 'schuko', extra: [['c', 0, 0, 24, '#6c717a'], ['c', -9, 0, 2.4, '#2b2f36'], ['c', 9, 0, 2.4, '#2b2f36']] }),
    cab_harting: cab('Industriesteckverbinder 16-pol. (Anbaugehäuse)', 60, 95, 'X', { cat: 'Schaltschrank – Außen', mount: 'right', fill: '#9aa0a8', model: 'harting', extra: [['r', -20, -32, 40, 64, '#6c717a'], ['r', -27, -8, 6, 16, '#2b2f36'], ['r', 21, -8, 6, 16, '#2b2f36']] }),
    cab_m12: cab('M12-Einbaubuchse (Sensor/Bus)', 20, 20, 'X', { cat: 'Schaltschrank – Außen', mount: 'right', fill: '#c9ccd2', model: 'gland', extra: [['c', 0, 0, 8, '#9aa0a8'], ['c', 0, 0, 4, '#2b2f36']] }),
    cab_gland_m20: cab('Kabelverschraubung M20', 30, 30, 'X', { cat: 'Schaltschrank – Außen', mount: 'bottom', fill: '#3d424d', model: 'gland', extra: [['c', 0, 0, 12, '#5a6068'], ['c', 0, 0, 5, '#1d1d1f']] }),
    cab_gland_m25: cab('Kabelverschraubung M25', 36, 36, 'X', { cat: 'Schaltschrank – Außen', mount: 'bottom', fill: '#3d424d', model: 'gland', extra: [['c', 0, 0, 15, '#5a6068'], ['c', 0, 0, 7, '#1d1d1f']] }),
    cab_gland_m32: cab('Kabelverschraubung M32', 44, 44, 'X', { cat: 'Schaltschrank – Außen', mount: 'bottom', fill: '#3d424d', model: 'gland', extra: [['c', 0, 0, 19, '#5a6068'], ['c', 0, 0, 9, '#1d1d1f']] }),
    cab_fan_out: cab('Lüfter mit Filter (Seitenwand)', 120, 120, 'M', { cat: 'Schaltschrank – Außen', mount: 'left', fill: '#d9dce1', model: 'fan', extra: [['c', 0, 0, 45, '#ffffff'], ...[-30, -15, 0, 15, 30].map((y) => ['l', -45, y, 45, y])] }),
    cab_main_side: cab('Hauptschalter (Seitenwand)', 64, 64, 'Q', { cat: 'Schaltschrank – Außen', mount: 'right', fill: '#ffd34d', model: 'mainsw', extra: [['r', -6, -24, 12, 48, '#e53935']] }),
    cab_hmi: cab('Bedienpanel (HMI 7")', 214, 158, 'A', { cat: D, mount: 'door', fill: '#2f333a', extra: [['b', -95, -66, 190, 120, '#7fb2d9']] }),
    cab_fan: cab('Filterlüfter', 120, 120, 'M', { cat: D, mount: 'door', fill: '#d9dce1', extra: [['c', 0, 0, 45, '#ffffff'], ...[-30, -15, 0, 15, 30].map((y) => ['l', -45, y, 45, y])] }),
  };
}

/** Symbole für Installationspläne (Grundriss, nach DIN EN 60617-11). Anschluss in der Mitte. */
/** Anlagenplan (Draufsicht in echten mm): Fördertechnik, Roboter, Maschinen, Sicherheit. 3D-Modell über „model“. */
/** Antriebe, Ventile, 3-Leiter-Sensoren, Umrichter – auch in der Simulation nutzbar. */
function driveSymbols() {
  const V = 'Verbraucher & Melder', A = 'Antriebe & Ventile', B = 'Sensoren';
  const motorBody = [['c', 0, 2, 7], ['t', 0, 0.6, 'M', 5], ['t', 0, 5.4, '3~', 3]];
  return {
    motor6: { name: 'Drehstrommotor 6 Klemmen (Stern-Dreieck)', cat: A, prefix: 'M', val: '400 V', pins: [[-5, -10, 'U1'], [0, -10, 'V1'], [5, -10, 'W1'], [-5, 15, 'W2'], [0, 15, 'U2'], [5, 15, 'V2']],
      ops: [['l', -5, -10, -4.2, -4.4], ['l', 0, -10, 0, -5], ['l', 5, -10, 4.2, -4.4], ...motorBody, ['l', -5, 15, -4.2, 7.4], ['l', 0, 15, 0, 9], ['l', 5, 15, 4.2, 7.4]] },
    motor_brake: { name: 'Drehstrommotor mit Bremse', cat: A, prefix: 'M', val: '400 V', pins: [[-5, -10, 'U'], [0, -10, 'V'], [5, -10, 'W']],
      ops: [['l', -5, -10, -4.2, -4.4], ['l', 0, -10, 0, -5], ['l', 5, -10, 4.2, -4.4], ...motorBody, ['d', 7, 2, 10, 2], ['p', [10, 2, 17, 2, 15.6, -1, 11.4, -1], true]] }, // Bremse (EN 60617-02-12-20) über Wirklinie
    valve: { name: 'Magnetventil (Spule)', cat: A, prefix: 'MB', val: '24 V DC', pins: [[0, -10, '1'], [0, 10, '2']],
      ops: [['l', 0, -10, 0, -3], ['r', -5, -3, 10, 6], ['l', -5, 3, 5, -3], ['l', 0, 3, 0, 10], ['r', 6, -4, 8, 8], ['p', [7, 2, 10, -2, 13, 2], false, false]] },
    brake: { name: 'Bremse (elektromagnetisch betätigt)', cat: A, prefix: 'MB', val: '', pins: [[0, -10, '1'], [0, 10, '2']],
      // Antrieb (Spule) mit Wirklinie zur Bremse (Trapez, DIN EN 60617-02-12-20)
      ops: [['l', 0, -10, 0, -3], ['r', -5, -3, 10, 6], ['l', 0, 3, 0, 10], ['d', 5, 0, 8, 0], ['p', [8, 1.5, 15, 1.5, 13.6, -1.5, 9.4, -1.5], true]] },
    pump: { name: 'Pumpe (Motor)', cat: A, prefix: 'M', val: '', pins: [[0, -10, '1'], [0, 10, '2']],
      ops: [['l', 0, -10, 0, -6], ['c', 0, 0, 6], ['p', [-3, 4, 0, -5, 3, 4], true, false], ['l', 0, 6, 0, 10]] },
    fan: { name: 'Lüfter', cat: A, prefix: 'M', val: '', pins: [[0, -10, '1'], [0, 10, '2']],
      ops: [['l', 0, -10, 0, -6], ['c', 0, 0, 6], ['p', [-4, -2.6, 0, 0, -4, 2.6], true, true], ['p', [4, -2.6, 0, 0, 4, 2.6], true, true], ['c', 0, 0, 0.7, true], ['l', 0, 6, 0, 10]] },
    vfd: { name: 'Frequenzumrichter', cat: A, prefix: 'T', val: '0,75 kW', pins: [[-5, -15, 'L1'], [0, -15, 'L2'], [5, -15, 'L3'], [-5, 15, 'U'], [0, 15, 'V'], [5, 15, 'W'], [-15, 0, 'DI1']],
      ops: [['r', -10, -12, 20, 24], ['l', -5, -15, -5, -12], ['l', 0, -15, 0, -12], ['l', 5, -15, 5, -12], ['l', -5, 12, -5, 15], ['l', 0, 12, 0, 15], ['l', 5, 12, 5, 15], ['l', -15, 0, -10, 0], ['l', -10, 12, 10, -12], ['t', -4, -5, '~', 4], ['t', 4, 5, '~', 4], ['t', -7, 2.5, 'DI1', 2, 'left']] },
    softstart: { name: 'Sanftanlasser', cat: A, prefix: 'T', val: '', pins: [[-5, -15, 'L1'], [0, -15, 'L2'], [5, -15, 'L3'], [-5, 15, 'T1'], [0, 15, 'T2'], [5, 15, 'T3'], [-15, 0, 'IN']],
      // DIN EN 60617-07-14-08: Anlasser (Kasten mit V-Linie) mit Thyristoren, stetig veränderbar (Pfeil)
      ops: [['r', -10, -12, 20, 24], ['l', -10, -12, 0, -6], ['l', 0, -6, 10, -12], ['l', -5, -15, -5, -12], ['l', 0, -15, 0, -12], ['l', 5, -15, 5, -12], ['l', -5, 12, -5, 15], ['l', 0, 12, 0, 15], ['l', 5, 12, 5, 15], ['l', -15, 0, -10, 0],
        ['l', -7, 3, 7, 3], ['p', [-3, 0, -3, 6, 2, 3], true], ['l', 2, 0, 2, 6], ['l', 2, 6, 3.5, 8], ...arrow(-6, 9, 6, -3, 1.4), ['t', -9, -2.5, 'IN', 1.8, 'left']] },
    sensor3: { name: 'Näherungsschalter PNP (3-Leiter)', cat: B, prefix: 'B', val: '24 V DC', pins: [[0, -10, 'BN'], [0, 10, 'BU'], [10, 0, 'BK']],
      ops: [['l', 0, -10, 0, -5], ['r', -5, -5, 10, 10], ['p', [0, -3.5, 3.5, 0, 0, 3.5, -3.5, 0], true, false], ['l', -1.2, -2, -1.2, 2], ['l', 1.2, -2, 1.2, 2], ['l', 0, 5, 0, 10], ['l', 5, 0, 10, 0], ['t', -7, -3, '+', 2.6], ['t', -7, 7, '−', 2.6]] },
    sensor3_opt: { name: 'Lichtschranke PNP (3-Leiter)', cat: B, prefix: 'B', val: '24 V DC', pins: [[0, -10, 'BN'], [0, 10, 'BU'], [10, 0, 'BK']],
      ops: [['l', 0, -10, 0, -5], ['r', -5, -5, 10, 10], ['l', -3, -2, 2, -2], ['l', -3, 2, 2, 2], ['p', [2, -3, 3.5, -2, 2, -1], true, true], ['p', [2, 1, 3.5, 2, 2, 3], true, true], ['l', 0, 5, 0, 10], ['l', 5, 0, 10, 0]] },
    signal3: { name: 'Signalsäule (rot/gelb/grün)', cat: V, prefix: 'P', val: '24 V DC', pins: [[-5, -15, 'rt'], [0, -15, 'ge'], [5, -15, 'gn'], [0, 15, 'M']],
      ops: [['r', -7, -11, 14, 6, '#ef4444'], ['r', -7, -5, 14, 6, '#facc15'], ['r', -7, 1, 14, 6, '#22c55e'], ['r', -4, 7, 8, 4], ['l', -5, -15, -5, -11], ['l', 0, -15, 0, -11], ['l', 5, -15, 5, -11], ['l', 0, 11, 0, 15]] },
  };
}

function plantSymbols() {
  const F = 'Anlage – Fördertechnik', M = 'Anlage – Maschinen & Roboter', S = 'Anlage – Sicherheit & Bedienung';
  const arrow = (len) => [['l', -len * 0.18, 0, len * 0.18, 0], ['p', [len * 0.18, 0, len * 0.1, -len * 0.05, len * 0.1, len * 0.05], true, true]];
  const rollers = (w, h, step = 100) => Array.from({ length: Math.floor(w / step) }, (_, i) => ['l', -w / 2 + step * (i + 0.5), -h / 2 + 40, -w / 2 + step * (i + 0.5), h / 2 - 40, '#9aa0a8']);
  const P = (name, w, h, prefix, o) => ({ ...cab(name, w, h, prefix, { ...o, mount: 'floor' }), din: false, plant: true });
  return {
    pl_conv_roll: P('Rollenförderer 2000 × 600', 2000, 600, 'M', { cat: F, model: 'conv', fill: '#e9ecf1', extra: [['b', -1000, -300, 2000, 40, '#7d838c'], ['b', -1000, 260, 2000, 40, '#7d838c'], ...rollers(2000, 600).map((o) => ['b', o[1] - 15, o[2], 30, o[4] - o[2], '#c3c8cf']), ...arrow(2000)] }),
    pl_conv_grav: P('Schwerkraft-Rollenbahn 3000 × 600 (Gefälle, ohne Antrieb)', 3000, 600, 'M', { cat: F, model: 'conv', fill: '#eef0e6', extra: [['b', -1500, -300, 3000, 40, '#a3a88f'], ['b', -1500, 260, 3000, 40, '#a3a88f'], ...rollers(3000, 600).map((o) => ['b', o[1] - 15, o[2], 30, o[4] - o[2], '#d4d7c6']), ['b', 1440, -260, 60, 520, '#f2c500'], ['t', 0, 120, 'Gefälle 2,5° ↘', 110, 'center', '#5b5f48'], ...arrow(3000)] }),
    pl_conv_roll3: P('Rollenförderer 3000 × 600', 3000, 600, 'M', { cat: F, model: 'conv', fill: '#e9ecf1', extra: [['b', -1500, -300, 3000, 40, '#7d838c'], ['b', -1500, 260, 3000, 40, '#7d838c'], ...rollers(3000, 600).map((o) => ['b', o[1] - 15, o[2], 30, o[4] - o[2], '#c3c8cf']), ...arrow(3000)] }),
    pl_conv_belt: P('Gurtförderer 2000 × 500', 2000, 500, 'M', { cat: F, model: 'belt', fill: '#3d424d', extra: [['b', -1000, -250, 2000, 30, '#7d838c'], ['b', -1000, 220, 2000, 30, '#7d838c'], ['b', -980, -200, 1960, 400, '#2b2f36'], ...arrow(2000).map((o) => (o[0] === 'l' ? [...o.slice(0, 5)] : o))] }),
    pl_conv_curve: P('Kurvenrollenförderer 90°', 1400, 1400, 'M', { cat: F, model: 'curve', fill: '#ffffff', extra: [['a', -700, 700, 1300, 270, 360], ['a', -700, 700, 700, 270, 360], ...Array.from({ length: 8 }, (_, i) => { const a = (270 + (i + 0.5) * 11.25) * Math.PI / 180; return ['l', -700 + Math.cos(a) * 740, 700 + Math.sin(a) * 740, -700 + Math.cos(a) * 1260, 700 + Math.sin(a) * 1260, '#9aa0a8']; })] }),
    pl_source: P('Teilezuführung / Magazin', 800, 800, 'A', { cat: F, model: 'source', fill: '#d9dce1', extra: [['r', -300, -300, 600, 600, '#c3c8cf'], ['t', 0, 0, 'Zuführung', 90, 'center', '#3d424d']] }),
    pl_chute: P('Rutsche 1200 × 600 (Gefälle)', 1200, 600, '', { cat: F, model: 'chute', fill: '#e3e6ea', extra: [['b', -600, -300, 1200, 30, '#7d838c'], ['b', -600, 270, 1200, 30, '#7d838c'], ...Array.from({ length: 5 }, (_, i) => ['l', -500 + i * 230, 240, -380 + i * 230, -240, '#b8bdc4']), ...arrow(1200)] }),
    pl_turntable: P('Drehtisch 90° (Umsetzer)', 800, 800, 'M', { cat: F, model: 'turntable', fill: '#e9ecf1', extra: [['c', 0, 0, 390, '#c3c8cf'], ['b', -300, -300, 600, 600, '#dfe3e8'], ...Array.from({ length: 6 }, (_, i) => ['b', -270 + i * 100, -280, 30, 560, '#9aa0a8']), ['a', 0, 0, 200, 300, 30]] }),
    pl_pallet: P('Palette 1200 × 800', 1200, 800, '', { cat: F, model: 'pallet', fill: '#d9b27c', extra: Array.from({ length: 5 }, (_, i) => ['b', -600, -400 + i * 170, 1200, 100, '#c49a5f']) }),
    pl_agv: P('Fahrerloses Transportfahrzeug (FTS) mit Fahrweg', 4000, 900, '', { cat: F, model: 'agv', fill: '#f7f7f4', extra: [['b', -2000, -450, 4000, 40, '#f2c500'], ['b', -2000, 410, 4000, 40, '#f2c500'], ['b', -1980, -310, 820, 620, '#e8eaee'], ['b', -1980, -310, 820, 60, '#f28c28'], ['t', 300, 60, 'FTS →', 170, 'center', '#6b7280']] }),
    pl_rack: P('Hochregallager mit Regalbediengerät', 2400, 1100, '', { cat: F, model: 'rack', fill: '#e8edf5', extra: [['b', -1200, -550, 2400, 340, '#2b5fae'], ['b', -1200, 210, 2400, 340, '#2b5fae'], ['b', -720, -170, 1920, 340, '#eef1f5'], ['b', -560, -90, 140, 180, '#f2c500'], ['t', 300, 60, 'HRL', 140, 'center', '#1e3a8a']] }),
    pl_bin: P('Behälter / Ablage', 800, 600, '', { cat: F, model: 'bin', fill: '#4a7bd0', extra: [['r', -360, -260, 720, 520, '#3a63ad']] }),
    pl_lift: P('Hubtisch 1200 × 800', 1200, 800, 'M', { cat: F, model: 'lift', fill: '#c9ccd2', extra: [['l', -600, -400, 600, 400], ['l', -600, 400, 600, -400]] }),
    pl_robot: P('Industrieroboter (6-Achs)', 1000, 1000, 'R', { cat: M, model: 'robot', fill: '#ffffff', extra: [['c', 0, 0, 480, '#f08c00'], ['c', 0, 0, 260, '#d97a00'], ['b', -90, -480, 180, 520, '#f08c00'], ['t', 0, 300, 'Roboter', 110, 'center', '#3d424d']] }),
    pl_robot_ctrl: P('Robotersteuerung', 720, 700, 'A', { cat: M, model: 'rctrl', fill: '#2b2f36', extra: [['b', -340, -330, 680, 120, '#c62828'], ['t', 0, 120, 'RC', 160, 'center', '#ffffff']] }),
    pl_machine: P('Werkzeugmaschine / Presse', 2500, 2000, 'A', { cat: M, model: 'machine', fill: '#c9ccd2', extra: [['r', -900, -700, 1800, 1400, '#a9aeb6'], ['b', -1250, -1000, 2500, 120, '#f2c500'], ['b', -1250, 880, 2500, 120, '#f2c500'], ['t', 0, 0, 'Maschine', 200, 'center', '#3d424d']] }),
    pl_station: P('Bearbeitungsstation (z. B. Entgraten)', 1200, 1000, 'A', { cat: M, model: 'station', fill: '#9fd29f', extra: [['r', -400, -300, 800, 600, '#7cbf7c'], ['c', 0, 0, 150, '#3d424d']] }),
    pl_cabinet: P('Schaltschrank (+A1)', 800, 400, 'A', { cat: M, model: 'cabinet', fill: '#cfd2d7', extra: [['b', -400, 150, 800, 50, '#9aa0a8'], ['t', 0, -20, '+A1', 150, 'center', '#3d424d']] }),
    pl_panel: P('Bedienpult', 800, 500, 'S', { cat: S, model: 'panel', fill: '#cfd2d7', extra: [['r', -300, -180, 600, 300, '#9aa0a8'], ['c', -150, 0, 50, '#4caf50'], ['c', 0, 0, 50, '#e53935'], ['c', 150, 0, 60, '#f2c500']] }),
    pl_fence2: P('Schutzzaun 2000 mm', 2000, 60, '', { cat: S, model: 'fence', fill: '#f2c500' }),
    pl_fence1: P('Schutzzaun 1000 mm', 1000, 60, '', { cat: S, model: 'fence', fill: '#f2c500' }),
    pl_gate: P('Schutztür 1000 mm (mit Türschalter)', 1000, 60, 'B', { cat: S, model: 'gate', fill: '#e53935' }),
    pl_curtain: P('Lichtgitter (Sender + Empfänger)', 1000, 80, 'B', { cat: S, model: 'curtain', fill: '#f2c500', extra: [['b', -500, -40, 80, 80, '#3d424d'], ['b', 420, -40, 80, 80, '#3d424d'], ['l', -420, 0, 420, 0, '#e53935']] }),
    pl_barrier: P('Lichtschranke (über Förderer)', 800, 60, 'B', { cat: S, model: 'barrier', fill: '#ffffff', extra: [['b', -400, -30, 60, 60, '#3d424d'], ['b', 340, -30, 60, 60, '#3d424d'], ['d', -340, 0, 340, 0]] }),
    pl_pusher: P('Abschieber (Pneumatikzylinder)', 600, 200, 'M', { cat: F, model: 'pusher', fill: '#c3c8cf', extra: [['r', -300, -60, 420, 120, '#9aa0a8'], ['b', 120, -20, 120, 40, '#7d838c'], ['b', 240, -90, 60, 180, '#3d424d']] }),
    pl_diverter: P('Weiche / Schwenkklappe (über Förderer)', 600, 700, 'M', { cat: F, model: 'diverter', fill: '#f1f3f6', extra: [['b', -300, -350, 120, 100, '#3d424d'], ['b', -240, -315, 520, 30, '#c3c8cf'], ['p', [-252, -288, -228, -312, -58, -118, -82, -94], true, '#f08c00'], ['c', -240, -300, 40, '#f08c00'], ['t', 60, 260, 'Weiche', 90, 'center', '#3d424d']] }),
    pl_drill: P('Bohrstation (über dem Förderer)', 700, 700, 'M', { cat: M, model: 'drill', fill: '#e6f0ff', extra: [['r', -330, -330, 120, 660, '#9aa0a8'], ['c', 60, 0, 150, '#3b82f6'], ['c', 60, 0, 40, '#1d1d1f'], ['t', 60, 250, 'Bohrer', 90, 'center', '#1e3a8a']] }),
    pl_camera: P('Prüfstation Kamera (über Förderer)', 600, 800, 'B', { cat: M, model: 'camera', fill: '#eef1f5', extra: [['b', -300, -400, 600, 60, '#3d424d'], ['b', -300, 340, 600, 60, '#3d424d'], ['b', -60, -340, 120, 680, '#7d838c'], ['c', 0, 0, 110, '#1d1d1f'], ['c', 0, 0, 55, '#4a90e2']] }),
    pl_gantry: P('Portal-Umsetzer (Greifer, Linearachse)', 2400, 700, 'M', { cat: F, model: 'gantry', fill: '#f1f3f6', extra: [['b', -1200, -350, 120, 700, '#7d838c'], ['b', 1080, -350, 120, 700, '#7d838c'], ['b', -1200, -60, 2400, 120, '#9aa0a8'], ['b', -980, -130, 200, 260, '#f08c00'], ['c', -900, 0, 50, '#3d424d'], ['c', 900, 0, 50, '#ffffff'], ['t', 0, 230, 'A  →  B', 110, 'center', '#3d424d']] }),
    pl_labeler: P('Etikettierer (über Förderer)', 600, 800, 'M', { cat: M, model: 'labeler', fill: '#f4f1ea', extra: [['b', -300, -400, 600, 60, '#3d424d'], ['b', -300, 340, 600, 60, '#3d424d'], ['b', -60, -340, 120, 680, '#7d838c'], ['c', 0, -180, 90, '#ffffff'], ['c', 0, -180, 35, '#9aa0a8'], ['b', -70, 40, 140, 140, '#f08c00']] }),
    pl_colorsens: P('Farbsensor (über Förderer)', 300, 700, 'B', { cat: M, model: 'colorsens', fill: '#f1f3f6', extra: [['b', -40, -350, 80, 80, '#3d424d'], ['b', -20, -270, 40, 270, '#9aa0a8'], ['b', -60, -40, 120, 80, '#3d424d'], ['c', 0, 0, 22, '#ffffff'], ['c', 0, 0, 10, '#e53935']] }),
    pl_oven: P('Durchlaufofen (Härten, über Förderer)', 1400, 900, 'M', { cat: M, model: 'oven', fill: '#f3ece6', extra: [['b', -700, -450, 1400, 70, '#3d424d'], ['b', -700, 380, 1400, 70, '#3d424d'], ['b', -620, -330, 1240, 660, '#5a3a2e'], ...[-450, -250, -50, 150, 350].map((x) => ['b', x, -300, 60, 600, '#e8590c']), ['t', 0, 260, 'Ofen', 120, 'center', '#ffffff']] }),
    pl_painter: P('Lackierkabine (Tunnel über Förderer)', 1000, 800, 'M', { cat: M, model: 'painter', fill: '#eef3fa', extra: [['b', -500, -400, 1000, 60, '#3d424d'], ['b', -500, 340, 1000, 60, '#3d424d'], ['b', -440, -300, 880, 600, '#dbe7f5'], ['c', -220, -60, 70, '#e53935'], ['c', 220, -60, 70, '#e53935'], ['t', 0, 220, 'Lack', 110, 'center', '#1e3a8a']] }),
    pl_welder: P('Schweißstation (Portal über Förderer)', 1000, 900, 'M', { cat: M, model: 'welder', fill: '#eef5f0', extra: [['b', -500, -450, 1000, 70, '#2f6f4f'], ['b', -500, 380, 1000, 70, '#2f6f4f'], ['b', -440, -300, 880, 600, '#f6d5cf'], ['c', 0, 0, 90, '#ffb020'], ['t', 0, 260, 'Schweißen', 90, 'center', '#2f6f4f']] }),
    pl_packer: P('Verpackungsstation (Karton über Förderer)', 1200, 900, 'M', { cat: M, model: 'packer', fill: '#f5efe6', extra: [['b', -600, -450, 1200, 70, '#3d424d'], ['b', -600, 380, 1200, 70, '#3d424d'], ['b', -260, -220, 520, 440, '#c49a6c'], ['b', -260, -30, 520, 60, '#e8d9b5'], ['t', 0, 330, 'Pack', 110, 'center', '#6b4a2b']] }),
    pl_scale: P('Kontrollwaage (im Förderer)', 600, 900, 'B', { cat: M, model: 'scale', fill: '#eef1f5', extra: [['b', -300, -300, 600, 600, '#dfe3e8'], ['b', -120, -450, 240, 140, '#3d424d'], ['b', -90, -425, 180, 70, '#7fd1a8'], ['t', 0, 0, 'kg', 120, 'center', '#3d424d']] }),
    pl_stopper: P('Stopper / Vereinzeler (pneumatisch)', 200, 600, 'M', { cat: F, model: 'stopper', fill: '#c3c8cf', extra: [['r', -60, -300, 120, 600, '#9aa0a8'], ['b', -30, -260, 60, 520, '#f2c500']] }),
    pl_limit: P('Endlagenschalter (Rollenhebel)', 120, 80, 'B', { cat: S, model: 'limit', fill: '#f2c500', extra: [['l', 0, -40, 50, -90], ['c', 50, -90, 16, '#3d424d']] }),
    pl_prox: P('Induktiver Sensor', 100, 100, 'B', { cat: S, model: 'prox', fill: '#c9ccd2', extra: [['c', 0, 0, 40, '#3d424d'], ['c', 0, 0, 18, '#f08c00']] }),
    pl_tower: P('Signalsäule', 150, 150, 'P', { cat: S, model: 'tower', fill: '#3d424d', extra: [['c', 0, 0, 65, '#e53935'], ['c', 0, 0, 45, '#ffd34d'], ['c', 0, 0, 25, '#4caf50']] }),
    pl_estop: P('Not-Halt-Säule', 300, 300, 'S', { cat: S, model: 'estop', fill: '#ffd34d', extra: [['c', 0, 0, 110, '#e53935']] }),
  };
}

function installSymbols() {
  const I = 'Installation';
  const R = 'Installation – Raum';
  const c0 = [[0, 0, '']];
  const sw = (ops) => [['c', 0, 0, 1.6, 'w'], ...ops];
  const SOCK = [['a', 0, 0, 4, 180, 360], ['l', 0, -4, 0, -7.5]];
  const box = (t, w = 9, h = 6) => [['r', -w / 2, -h / 2, w, h, 'w'], ['t', 0, 0, t, 2.6]];
  return {
    // Steckdosen nach EN 60617-11 (11-13-01 … 11-13-04): Halbkreis mit Anschlussstrich am Scheitel (zur Wand),
    // Schutzkontakt = Querstrich am Scheitel, Mehrfachsteckdose = Schrägstrich mit Anzahl
    i_socket: { name: 'Schutzkontaktsteckdose', cat: I, prefix: 'X', val: '', pins: c0, ops: [...SOCK, ['l', -4, -4, 4, -4]] },
    i_socket_plain: { name: 'Steckdose (ohne Schutzkontakt)', cat: I, prefix: 'X', val: '', pins: c0, ops: [...SOCK] },
    i_socket2: { name: 'Steckdose 2-fach (Schutzkontakt)', cat: I, prefix: 'X', val: '', pins: c0, ops: [...SOCK, ['l', -4, -4, 4, -4], ['l', 3.6, -4.6, 0.6, -1.8], ['t', 5.4, -4.6, '2', 2.6]] },
    i_socket3: { name: 'Steckdose 3-fach (Schutzkontakt)', cat: I, prefix: 'X', val: '', pins: c0, ops: [...SOCK, ['l', -4, -4, 4, -4], ['l', 3.6, -4.6, 0.6, -1.8], ['t', 5.4, -4.6, '3', 2.6]] },
    i_cee: { name: 'Drehstromsteckdose (CEE)', cat: I, prefix: 'X', val: '400 V', pins: c0, ops: [...SOCK, ['l', -4, -4, 4, -4], ['l', 3.6, -4.6, 0.6, -1.8], ['t', 5.4, -4.6, '3~', 2.4]] },
    i_stove: { name: 'Herdanschlussdose', cat: I, prefix: 'X', val: '', pins: c0, ops: [['r', -4, -2.5, 8, 5, 'w'], ['l', -2.5, 1.5, -1, -1.5], ['l', -0.5, 1.5, 1, -1.5], ['l', 1.5, 1.5, 3, -1.5]] },
    i_off: { name: 'Ausschalter', cat: I, prefix: 'S', val: '', pins: c0, ops: sw([['l', 1.1, -1.1, 5, -5], ['l', 5, -5, 6.2, -3.8]]) },
    i_series: { name: 'Serienschalter', cat: I, prefix: 'S', val: '', pins: c0, ops: sw([['l', 1.1, -1.1, 5, -5], ['l', 5, -5, 6.2, -3.8], ['l', 3.5, -3.5, 4.7, -2.3]]) },
    i_twoway: { name: 'Wechselschalter', cat: I, prefix: 'S', val: '', pins: c0, ops: sw([['l', 1.1, -1.1, 5, -5], ['l', 5, -5, 6.2, -3.8], ['l', -1.1, 1.1, -5, 5], ['l', -5, 5, -6.2, 3.8]]) },
    // Kreuzschalter (EN 60617-11): vier Schaltarme, Fahnen spiegelbildlich zur senkrechten Achse (Wechselschalter + Spiegelbild)
    i_cross: { name: 'Kreuzschalter', cat: I, prefix: 'S', val: '', pins: c0, ops: sw([['l', 1.1, -1.1, 5, -5], ['l', 5, -5, 6.2, -3.8], ['l', -1.1, 1.1, -5, 5], ['l', -5, 5, -6.2, 3.8], ['l', -1.1, -1.1, -5, -5], ['l', -5, -5, -6.2, -3.8], ['l', 1.1, 1.1, 5, 5], ['l', 5, 5, 6.2, 3.8]]) },
    // Taster (EN 60617-11): zwei konzentrische Kreise
    i_button: { name: 'Taster', cat: I, prefix: 'S', val: '', pins: c0, ops: [['c', 0, 0, 2.2, 'w'], ['c', 0, 0, 1.25, false]] },
    // Dimmer (EN 60617-11): Schaltarm mit Keil (Stellbereich)
    i_dimmer: { name: 'Dimmer', cat: I, prefix: 'S', val: '', pins: c0, ops: sw([['l', 1.1, -1.1, 5, -5], ['p', [0.6, -1.9, 4.6, -1.9, 4.6, -3.9], true, true]]) },
    i_motion: { name: 'Bewegungsmelder', cat: I, prefix: 'B', val: '', pins: c0, ops: [['a', 0, 0, 3.5, 180, 360], ['l', -3.5, 0, 3.5, 0], ['a', 0, 0, 5.5, 210, 330]] },
    i_lamp: { name: 'Leuchte (Decke)', cat: I, prefix: 'E', val: '', pins: c0, ops: [['c', 0, 0, 3.5, 'w'], ['l', -2.5, -2.5, 2.5, 2.5], ['l', -2.5, 2.5, 2.5, -2.5]] },
    i_wall: { name: 'Wandleuchte', cat: I, prefix: 'E', val: '', pins: c0, ops: [['c', 0, 0, 3.5, 'w'], ['l', -2.5, -2.5, 2.5, 2.5], ['l', -2.5, 2.5, 2.5, -2.5], ['l', -4.5, 4, 4.5, 4]] },
    i_fluor: { name: 'Leuchtstoffleuchte', cat: I, prefix: 'E', val: '', pins: c0, ops: [['l', -7, 0, 7, 0], ['l', -7, -3, -7, 3], ['l', 7, -3, 7, 3]] }, // DIN EN 60617-11-15-04
    i_junction: { name: 'Abzweigdose', cat: I, prefix: 'X', val: '', pins: c0, ops: [['c', 0, 0, 1.8, 'w'], ['c', 0, 0, 0.7, true]] },
    i_dist: { name: 'Verteiler / Unterverteilung', cat: I, prefix: 'X', val: 'UV', pins: c0, ops: [['r', -6, -3, 12, 6, 'w'], ['p', [-6, -3, 6, -3, 6, 3], true, true]] },
    i_meter: { name: 'Zählerplatz', cat: I, prefix: 'P', val: '', pins: c0, ops: box('Wh') },
    i_smoke: { name: 'Rauchwarnmelder', cat: I, prefix: 'B', val: '', pins: c0, ops: [['r', -3.5, -3.5, 7, 7, 'w'], ['t', 0, 0, 'RM', 2.4]] },
    i_lan: { name: 'Netzwerkdose (LAN)', cat: I, prefix: 'X', val: '', pins: c0, ops: [['l', 0, -4, 0, 0], ['l', -3.5, 0, 3.5, 0], ['l', -3.5, 0, -3.5, 3.5], ['l', 3.5, 0, 3.5, 3.5], ['t', 4.6, -2.2, 'LAN', 2.8, 'left']] },
    i_tv: { name: 'Antennendose (TV/SAT)', cat: I, prefix: 'X', val: '', pins: c0, ops: [['l', 0, -4, 0, 0], ['l', -3.5, 0, 3.5, 0], ['l', -3.5, 0, -3.5, 3.5], ['l', 3.5, 0, 3.5, 3.5], ['t', 4.6, -2.2, 'TV', 2.8, 'left']] },
    i_phone: { name: 'Telefondose (TAE)', cat: I, prefix: 'X', val: '', pins: c0, ops: [['l', 0, -4, 0, 0], ['l', -3.5, 0, 3.5, 0], ['l', -3.5, 0, -3.5, 3.5], ['l', 3.5, 0, 3.5, 3.5], ['t', 4.6, -2.2, 'TP', 2.8, 'left']] },
    i_bell: { name: 'Klingel', cat: I, prefix: 'P', val: '', pins: c0, ops: [['a', 0, 0.5, 3.5, 180, 360], ['l', -3.5, 0.5, 3.5, 0.5], ['l', -1.6, 0.5, -1.6, 2.8], ['l', 1.6, 0.5, 1.6, 2.8]] },
    i_door: { name: 'Türöffner', cat: I, prefix: 'Y', val: '', pins: c0, ops: [['r', -5.5, -1.8, 7, 3.6, 'w'], ['a', -3.6, 0.6, 0.9, 180, 360], ['a', -1.8, 0.6, 0.9, 180, 360], ['p', [1.5, -1.8, 5, 1.8, 1.5, 1.8], true, 'w']] },
    i_intercom: { name: 'Türsprechstelle (Wechselsprechstelle)', cat: I, prefix: 'P', val: '', pins: c0, ops: [['r', -4.5, -3, 9, 6, 'w'], ['r', -3.6, -0.7, 0.9, 1.4], ['p', [-2.7, -0.7, -0.9, -2.2, -0.9, 2.2, -2.7, 0.7], true, false], ['l', 0.6, 0, 3.6, 0], ['p', [0.4, 0, 1.4, -0.5, 1.4, 0.5], true, true], ['p', [3.8, 0, 2.8, -0.5, 2.8, 0.5], true, true]] },
    i_thermostat: { name: 'Raumthermostat', cat: I, prefix: 'B', val: '', pins: c0, ops: [['c', 0, 0, 3, 'w'], ['t', 0, 0, 'ϑ', 3]] },
    i_heater: { name: 'Heizgerät / Durchlauferhitzer', cat: I, prefix: 'E', val: '', pins: c0, ops: box('DLE', 10, 5) },
    i_washer: { name: 'Waschmaschine', cat: I, prefix: 'X', val: '', pins: c0, ops: [['r', -4, -4, 8, 8, 'w'], ['c', 0, 0, 2.5]] },
    i_fan: { name: 'Lüfter', cat: I, prefix: 'M', val: '', pins: c0, ops: [['r', -3.5, -3.5, 7, 7, 'w'], ['p', [0.0, 0.0, -0.1, 0.29, -0.38, 0.53, -0.8, 0.69, -1.3, 0.75, -1.8, 0.69, -2.22, 0.53, -2.5, 0.29, -2.6, 0.0, -2.5, -0.29, -2.22, -0.53, -1.8, -0.69, -1.3, -0.75, -0.8, -0.69, -0.38, -0.53, -0.1, -0.29], true, false], ['p', [2.6, 0.0, 2.5, 0.29, 2.22, 0.53, 1.8, 0.69, 1.3, 0.75, 0.8, 0.69, 0.38, 0.53, 0.1, 0.29, 0.0, 0.0, 0.1, -0.29, 0.38, -0.53, 0.8, -0.69, 1.3, -0.75, 1.8, -0.69, 2.22, -0.53, 2.5, -0.29], true, false]] },
    i_shutter: { name: 'Rollladenschalter', cat: I, prefix: 'S', val: '', pins: c0, ops: sw([['l', 1.1, -1.1, 5, -5], ...arrow(4, 0, 4, -4, 1), ...arrow(6, -4, 6, 0, 1)]) },
    r_door: { name: 'Tür', cat: R, prefix: '', val: '', kind: 'deco', pins: [], ops: [['l', -5, 0, -5, -10], ['a', -5, 0, 10, 270, 360], ['l', -6, 0, -4, 0], ['l', 4, 0, 6, 0]] },
    r_window: { name: 'Fenster', cat: R, prefix: '', val: '', kind: 'deco', pins: [], ops: [['r', -10, -1.2, 20, 2.4, 'w'], ['l', -10, 0, 10, 0]] },
    r_stairs: { name: 'Treppe', cat: R, prefix: '', val: '', kind: 'deco', pins: [], ops: [['r', -5, -10, 10, 20], ...[-6, -2, 2, 6].map((y) => ['l', -5, y, 5, y]), ...arrow(0, 8, 0, -8, 1.5)] },
    r_north: { name: 'Nordpfeil', cat: R, prefix: '', val: '', kind: 'deco', pins: [], ops: [['c', 0, 0, 5], ['p', [0, -5, 2, 2, 0, 0.5, -2, 2], true, true], ['t', 0, -7.5, 'N', 3]] },
  };
}

export const CATEGORIES = ['Eigene Bauteile', 'Kontakte & Schalter', 'Relais & Schutz', 'Verbraucher & Melder', 'Antriebe & Ventile', 'Sensoren', 'Quellen & Erde', 'Verbindungen', 'Siemens SPS', 'Passiv', 'Halbleiter', 'Installation', 'Installation – Raum'];
export const CABINET_CATEGORIES = ['Eigene Bauteile', 'Allgemeine Bauteile', 'Schaltschrank', 'Schaltschrank – SPS', 'Schaltschrank – Tür & Klemmen', 'Schaltschrank – Außen', ...CAB_EXTRA_CATS.filter((c) => c !== 'Allgemeine Bauteile')];
export const PLANT_CATEGORIES = ['Eigene Bauteile', 'Anlage – Fördertechnik', 'Anlage – Maschinen & Roboter', 'Anlage – Sicherheit & Bedienung'];
export const INSTALL_CATEGORIES = ['Eigene Bauteile', 'Installation', 'Installation – Raum', 'Verbraucher & Melder', 'Relais & Schutz', 'Kontakte & Schalter', 'Verbindungen', 'Quellen & Erde', 'Passiv', 'Halbleiter'];

// ---------------------------------------------------------------- Eigene Bauteile
const CUSTOM = {};
/** Fundstelle in DIN EN 60617 (Teil-Abschnitt-Nr.) für geprüfte Schaltzeichen */
export const NORM = {"no": "07-02-02", "nc": "07-02-03", "co": "07-02-04", "pb_no": "07-07-02", "main": "07-13-02", "breaker": "07-13-05", "coil": "07-15-01", "coil_off": "07-15-07", "coil_on": "07-15-08", "fuse": "07-21-01", "lamp": "08-10-01", "bell": "08-10-06", "meter": "08-04-03", "voltmeter": "08-02-01", "motor3": "06-08-01", "transformer": "06-09-01", "inductor": "04-03-01", "resistor": "04-01-01", "heater": "04-01-12", "poti": "04-01-07", "capacitor": "04-02-01", "elko": "04-02-05", "diode": "05-03-01", "led": "05-03-02", "zener": "05-03-06", "thyristor": "05-04-05", "triac": "05-04-11", "diac": "05-04-03", "pnp": "05-05-01", "battery": "06-15-01", "terminal": "03-02-02", "plug": "03-03-11", "i_socket_plain": "11-13-01", "i_socket": "11-13-04", "i_socket2": "11-13-02", "i_off": "11-14-01", "i_series": "11-14-05", "i_twoway": "11-14-06", "i_cross": "11-14-07", "i_dimmer": "11-14-08", "i_button": "11-14-10", "i_lamp": "11-15-03", "i_fluor": "11-15-04", "i_junction": "11-12-04", "i_intercom": "11-16-05", "i_door": "11-16-04", "i_phone": "11-13-09", "i_tv": "11-13-09", "i_lan": "11-13-09", "i_fan": "11-16-02", "estop": "07-07-06", "surge": "07-22-03", "buzzer": "08-10-10", "gong": "08-10-08", "mpcb": "07-21-06", "overload": "07-26-03", "sensor": "07-20-02", "sensor3": "07-19-02", "limit": "07-08-01", "thermo": "07-09-01", "switch": "07-06-02"};
export function getSym(type) { return SYMBOLS[type] || CUSTOM[type] || null; }
export function registerCustom(list) { for (const c of list || []) if (c && c.id) CUSTOM[c.id] = { ...c, cat: c.ext ? 'Erweiterte Bibliothek' : 'Eigene Bauteile', custom: true }; }
export function unregisterCustom(id) { delete CUSTOM[id]; }
export function allSymbols() { return { ...SYMBOLS, ...CUSTOM }; }

/** Punkt eines Bauteils in Blattkoordinaten (Drehung in 90°-Schritten, Spiegeln an der senkrechten Achse). */
export function xf(part, x, y) {
  const k = part.k || 1;
  x *= k; y *= k;
  if (part.mir) x = -x;
  for (let i = 0; i < (part.rot || 0) % 4; i++) { const t = x; x = -y; y = t; }
  return [part.x + x, part.y + y];
}

export function partPins(part) {
  const sym = getSym(part.type);
  if (!sym) return [];
  return sym.pins.map(([x, y, name], i) => { const [px, py] = xf(part, x, y); return { x: px, y: py, name, i }; });
}

/** Umriss in Blattkoordinaten. */
export function partBox(part) {
  const sym = getSym(part.type);
  if (!sym) return { x0: part.x - 5, y0: part.y - 5, x1: part.x + 5, y1: part.y + 5 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { const [a, b] = xf(part, x, y); x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); };
  for (const op of sym.ops) {
    if (op[0] === 'l' || op[0] === 'd') { add(op[1], op[2]); add(op[3], op[4]); }
    else if (op[0] === 'r') { add(op[1], op[2]); add(op[1] + op[3], op[2] + op[4]); }
    else if (op[0] === 'c' || op[0] === 'a') { add(op[1] - op[3], op[2] - op[3]); add(op[1] + op[3], op[2] + op[3]); }
    else if (op[0] === 'b') { add(op[1], op[2]); add(op[1] + op[3], op[2] + op[4]); }
    else if (op[0] === 'p') for (let i = 0; i < op[1].length; i += 2) add(op[1][i], op[1][i + 1]);
    else if (op[0] === 't') add(op[1], op[2]);
  }
  if (sym.kind === 'net') { x1 = Math.max(x1, part.x + 4 + (part.ref || '').length * 2.2); y0 = Math.min(y0, part.y - 3); }
  return { x0, y0, x1, y1 };
}

/** Senkrechter Strompfad (Anschlüsse oben/unten) → Beschriftung rechts daneben. */
export function isVertical(part) {
  const p = partPins(part);
  if (p.length < 2) return false;
  return Math.abs(p[0].x - p[p.length - 1].x) < Math.abs(p[0].y - p[p.length - 1].y);
}

/** Kleines Vorschaubild eines Bauteils (Canvas 34 × 24) – für Paletten in den 3D-Ansichten. */
export function symIcon(type) {
  const sym = getSym(type);
  const cv = document.createElement('canvas'), W = 34, H = 24, dpr = 2; cv.width = W * dpr; cv.height = H * dpr; cv.className = 'p3d-ico';
  if (!sym) return cv;
  const c = cv.getContext('2d'); c.scale(dpr, dpr);
  const sc = Math.min((W - 4) / (sym.cw || 100), (H - 4) / (sym.ch || 100));
  c.translate(W / 2, H / 2);
  const st = (col) => { c.strokeStyle = col; c.lineWidth = 0.8; c.stroke(); };
  const pen = {
    line(x1, y1, x2, y2, col) { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); st(col); },
    poly(pts, close, fill, stroke) { c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); if (close) c.closePath(); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) st(stroke); },
    circle(x, y, r, fill, stroke) { c.beginPath(); c.arc(x, y, Math.max(0.4, r), 0, Math.PI * 2); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) st(stroke); },
    text() {},
  };
  try { drawSymbol(pen, { type, x: 0, y: 0, rot: 0, k: sc }, '#3d424d'); } catch { /* Symbol ohne Zeichnung */ }
  return cv;
}

/** Zeichnet ein Bauteil mit einem „Stift“ (Canvas oder SVG). */
export function drawSymbol(pen, part, color) {
  const sym = getSym(part.type);
  if (!sym) return;
  const T = (x, y) => xf(part, x, y);
  const k = part.k || 1;
  const F = (f) => (!f ? null : f === 'w' ? '#ffffff' : typeof f === 'string' && f[0] === '#' ? f : color);
  for (const op of sym.ops) {
    switch (op[0]) {
      case 'l': pen.line(...T(op[1], op[2]), ...T(op[3], op[4]), color); break;
      case 'd': pen.line(...T(op[1], op[2]), ...T(op[3], op[4]), color, true); break;
      case 'r': {
        const pts = [...T(op[1], op[2]), ...T(op[1] + op[3], op[2]), ...T(op[1] + op[3], op[2] + op[4]), ...T(op[1], op[2] + op[4])];
        pen.poly(pts, true, F(op[5]), color);
        break;
      }
      case 'b': { // gefülltes Rechteck ohne Rand (Farbflächen)
        const pts = [...T(op[1], op[2]), ...T(op[1] + op[3], op[2]), ...T(op[1] + op[3], op[2] + op[4]), ...T(op[1], op[2] + op[4])];
        pen.poly(pts, true, op[5] || '#dddddd', null);
        break;
      }
      case 'c': pen.circle(...T(op[1], op[2]), op[3] * k, F(op[4]), color); break;
      case 'a': {
        const pts = [];
        const n = 12;
        for (let i = 0; i <= n; i++) {
          const a = ((op[4] + ((op[5] - op[4]) * i) / n) * Math.PI) / 180;
          pts.push(...T(op[1] + Math.cos(a) * op[3], op[2] + Math.sin(a) * op[3]));
        }
        pen.poly(pts, false, null, color);
        break;
      }
      case 'p': {
        const pts = [];
        for (let i = 0; i < op[1].length; i += 2) pts.push(...T(op[1][i], op[1][i + 1]));
        pen.poly(pts, !!op[2], F(op[3]), color);
        break;
      }
      case 't': pen.text(...T(op[1], op[2]), op[3], (op[4] || 3) * k, op[5] || 'center', op[6] || color, 'middle', false, !!op[7]); break;
      default: break;
    }
  }
}

/**
 * Klemmleisten auswerten: Klemmen je Hutschienen-Reihe von links nach rechts, Gruppenschilder (Endhalter mit Schild)
 * beginnen einen neuen Abschnitt. Liefert die Klemmennummer je Klemme (fortlaufend je Leistenname, p.num überschreibt)
 * und die Abschnitte { name, sub, sign, x0, x1, y0, terms } zum Zeichnen der Klammern.
 */
export function isTerm(p, sy = getSym(p.type)) { return !!sy && (sy.term || (/^cab_term(_|$)/.test(p.type) && !/^cab_term_end$/.test(p.type))); }
export function termLayout(parts) {
  const rows = new Map();
  for (const p of parts) {
    const sy = getSym(p.type);
    if (!sy || sy.kind !== 'cab' || (p.mount || sy.mount || 'plate') !== 'plate') continue;
    const r = Math.round(p.y * 2);
    if (!rows.has(r)) rows.set(r, []);
    rows.get(r).push({ p, sy, b: partBox(p) });
  }
  const num = new Map(), sections = [], counter = new Map();
  for (const row of rows.values()) {
    row.sort((a, b) => a.b.x0 - b.b.x0 || (a.sy.sign ? -1 : 1));
    let cur = null;
    for (const { p, sy, b } of row) {
      if (sy.sign) {
        cur = { name: (p.ref || p.val || '').trim(), sub: p.ref && p.val ? p.val : '', sign: p, x0: b.x0, x1: b.x1, y0: b.y0, terms: [], row: p.y };
        sections.push(cur);
        continue;
      }
      if (isTerm(p, sy)) {
        const nm = cur && cur.sign ? cur.name : (p.ref || '').trim();
        if (!cur || (!cur.sign && cur.name !== nm)) { cur = { name: nm, sub: '', sign: null, x0: b.x0, x1: b.x1, y0: b.y0, terms: [], row: p.y }; sections.push(cur); }
        let n = (counter.get(cur.name) || 0) + 1;
        if (p.num && /^\d+$/.test(String(p.num))) n = +p.num;
        counter.set(cur.name, n);
        num.set(p.id, p.num ? String(p.num) : String(n));
        cur.terms.push(p); cur.x1 = Math.max(cur.x1, b.x1); cur.y0 = Math.min(cur.y0, b.y0);
        continue;
      }
      if (sy.overlay) continue; // Brücken/Markierer unterbrechen die Leiste nicht
      cur = null; // anderes Gerät / Endhalter: Abschnitt endet
    }
  }
  return { num, sections };
}
