// Erweiterte Geräte-Bibliothek für den Schaltschrank-Aufbauplan (über 1000 Geräte).
// Herstellerneutrale Bezeichnungen, Maße in mm (Frontansicht). Die Geräte werden aus Baureihen erzeugt:
// Schutzgeräte, Schütze, Relais, Stromversorgung, Klemmen mit Gruppenschildern, SPS/E-A, Netzwerk,
// Antriebe, Messen, Tür, Klima, Verteilung, Außen und allgemeine Bauteile.

export const CAB_EXTRA_CATS = [
  'Allgemeine Bauteile', 'Schutzgeräte', 'Schütze & Motorschutz', 'Relais & Überwachung', 'Stromversorgung',
  'Klemmen & Schilder', 'SPS & E/A', 'Netzwerk & Kommunikation', 'Antriebe', 'Messen & Zählen',
  'Tür: Befehls- & Meldegeräte', 'Klima & Licht', 'Verteilung & Schienen', 'Außen: Einführung & Stecker',
];

const de = (v) => String(v).replace('.', ',');
const key = (s) => s.toLowerCase().replace(/[äöüß]/g, (c) => ({ ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' })[c]).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

const COL = { grau: '#c9ccd2', blau: '#3e7bd6', orange: '#f08c00', rot: '#d62828', schwarz: '#2b2f36', gelb: '#f2c500', grün: '#2e9e47', weiß: '#f4f5f7', braun: '#8b5a2b', violett: '#7d4fb8' };

/** Liefert { typ: Symbol } – cab ist die Gerätefabrik aus schem-symbols.js */
export function cabinetCatalog(cab) {
  const S = {};
  const add = (k, sym) => { const id = 'cab_x_' + key(k); if (!S[id]) S[id] = sym; return id; };

  // ------------------------------------------------------------------ Allgemeine Bauteile
  {
    const C = 'Allgemeine Bauteile';
    for (const te of [1, 2, 3, 4, 6, 8, 12]) add(`rg ${te}te`, cab(`Reiheneinbaugerät allgemein ${te} TE`, te * 17.5, 90, 'A', { cat: C, sub: 'Reiheneinbaugeräte', din: true, poles: te, window: te >= 2, val: `${te} TE` }));
    for (const te of [1, 2, 3, 4, 6, 9, 12]) add(`hutschienengehaeuse ${te}te`, cab(`Hutschienengehäuse leer ${te} TE`, te * 17.5, 90, 'A', { cat: C, sub: 'Reiheneinbaugeräte', din: true, poles: te, fill: '#e3e6ea', hump: '#eceef1', noLabel: false }));
    for (const te of [1, 2, 6, 12]) add(`abdeckstreifen ${te}te`, cab(`Blindabdeckung ${te} TE`, te * 17.5, 45, 'A', { cat: C, sub: 'Reiheneinbaugeräte', fill: '#f2f3f5', noLabel: true, overlay: false }));
    for (const [w, h] of [[30, 30], [50, 50], [50, 100], [75, 75], [100, 100], [100, 150], [150, 150], [150, 200], [200, 300], [300, 400]]) add(`geraet ${w}x${h}`, cab(`Gerät allgemein ${w} × ${h} mm`, w, h, 'A', { cat: C, sub: 'Kästen & Geräte', window: w >= 50, val: `${w} × ${h}` }));
    for (const [w, h, n] of [[50, 80, 'Lochrasterplatine'], [100, 160, 'Europaplatine'], [160, 233, 'Doppel-Europaplatine'], [70, 50, 'Kleinplatine']]) add(`platine ${w}x${h}`, cab(`${n} ${w} × ${h} mm (mit Hutschienenhalter)`, w, h, 'A', { cat: C, sub: 'Platinen', model: 'pcb', fill: '#2f8a46', extra: [...Array.from({ length: 6 }, (_, i) => ['b', -w / 2 + 6 + i * (w - 12) / 6, -h / 2 + 5, (w - 12) / 8, 3, '#d4a53a']), ['r', -w * 0.15, -h * 0.1, w * 0.3, h * 0.2, '#2b2f36']] }));
    for (const [w, h] of [[80, 75], [100, 100], [150, 110]]) add(`klemmenkasten ${w}x${h}`, cab(`Abzweigkasten ${w} × ${h} mm`, w, h, 'X', { cat: C, sub: 'Kästen & Geräte', fill: '#9aa0a8', extra: [['c', -w / 2 + 6, -h / 2 + 6, 2, '#ffffff'], ['c', w / 2 - 6, -h / 2 + 6, 2, '#ffffff'], ['c', -w / 2 + 6, h / 2 - 6, 2, '#ffffff'], ['c', w / 2 - 6, h / 2 - 6, 2, '#ffffff']] }));
    for (const [w, h] of [[30, 15], [50, 15], [60, 30], [90, 30], [120, 40]]) add(`schild ${w}x${h}`, cab(`Beschriftungsschild ${w} × ${h} mm`, w, h, 'A', { cat: C, sub: 'Schilder & Hinweise', fill: '#ffffff', model: 'label', noLabel: true }));
    for (const [n, c] of [['Warnung elektrische Spannung', '#ffd34d'], ['Achtung Fremdspannung', '#ffd34d'], ['Schutzleiter-Anschluss', '#2e9e47']]) add(`hinweis ${n}`, cab(`Hinweisschild ${n}`, 50, 44, 'A', { cat: C, sub: 'Schilder & Hinweise', fill: '#ffffff', model: 'label', extra: [['p', [-20, 18, 0, -18, 20, 18], true, c], ['t', 0, 9, c === '#2e9e47' ? '⏚' : '⚡', 14, 'center', '#16161a']] }));
    for (const [w, h, n] of [[230, 320, 'A4'], [320, 450, 'A3']]) add(`plantasche ${n}`, cab(`Schaltplantasche ${n}`, w, h, 'A', { cat: C, sub: 'Zubehör', mount: 'door', fill: '#3d424d', extra: [['b', -w / 2 + 8, -h / 2 + 30, w - 16, h - 40, '#555b65']] }));
    for (const [n, w, h] of [['Kabelbinder-Sockel', 20, 20], ['Kabelhalter', 25, 15], ['Montagewinkel', 40, 40], ['Abstandsbolzen M4', 8, 8], ['Erdungsband 300 mm', 20, 300], ['Kabelbaumhalter', 30, 30]]) add(`zub ${n}`, cab(n, w, h, 'A', { cat: C, sub: 'Zubehör', fill: '#9aa0a8', noLabel: true, overlay: false }));
    for (const n of [3, 4, 6]) add(`steckdosenleiste ${n}`, cab(`Steckdosenleiste ${n}-fach (Schrankeinbau)`, 52 * n, 48, 'X', { cat: C, sub: 'Kästen & Geräte', fill: '#e9ecf1', extra: Array.from({ length: n }, (_, i) => ['c', -26 * n + 26 + i * 52, 0, 17, '#ffffff']) }));
  }

  // ------------------------------------------------------------------ Schutzgeräte
  {
    const C = 'Schutzgeräte';
    const POL = [['1', 1, 17.5, '1-polig'], ['1N', 2, 35, '1+N'], ['2', 2, 35, '2-polig'], ['3', 3, 52.5, '3-polig'], ['3N', 4, 70, '3+N'], ['4', 4, 70, '4-polig']];
    const IS = [2, 4, 6, 10, 13, 16, 20, 25, 32, 40, 50, 63];
    for (const ch of ['B', 'C']) for (const I of IS) for (const [pk, poles, w, pn] of POL) add(`mcb ${ch}${I} ${pk}`, cab(`LS-Schalter ${ch}${I} ${pn}`, w, 90, 'F', { cat: C, sub: `Leitungsschutzschalter ${ch}`, din: true, lever: true, poles, npole: pk.endsWith('N'), val: `${ch}${I}`, depth: 70 }));
    for (const ch of ['D', 'K', 'Z']) for (const I of ch === 'D' ? IS : [0.5, 1, 2, 4, 6, 10, 16, 20, 25, 32]) for (const [pk, poles, w, pn] of POL.filter((x) => ['1', '3'].includes(x[0]))) add(`mcb ${ch}${I} ${pk}`, cab(`LS-Schalter ${ch}${de(I)} ${pn}`, w, 90, 'F', { cat: C, sub: `Leitungsschutzschalter ${ch}`, din: true, lever: true, poles, val: `${ch}${de(I)}`, depth: 70 }));
    for (const p of [2, 4]) for (const I of [25, 40, 63, 80, 100]) for (const mA of [30, 100, 300, 500]) for (const t of ['A', 'F', 'B']) {
      if (t === 'B' && I < 40) continue;
      add(`rcd ${p}p ${I} ${mA} ${t}`, cab(`FI-Schutzschalter ${p}-polig ${I} A / ${mA} mA Typ ${t}`, p === 2 ? 35 : (t === 'B' ? 105 : 70), 90, 'F', { cat: C, sub: `FI-Schutzschalter Typ ${t}`, din: true, lever: true, leverC: '#1f5eff', test: true, poles: p === 2 ? 2 : 4, npole: true, val: `${I} A / ${mA} mA ${t}`, depth: 75 }));
    }
    for (const ch of ['B', 'C']) for (const I of [6, 10, 13, 16, 20, 25, 32, 40]) for (const t of ['A', 'F']) add(`rcbo ${ch}${I} ${t}`, cab(`FI/LS-Schalter ${ch}${I} / 30 mA Typ ${t} 1+N`, 35, 90, 'F', { cat: C, sub: 'FI/LS-Schalter', din: true, lever: true, leverC: '#1f5eff', test: true, poles: 2, npole: true, val: `${ch}${I}/30mA ${t}` }));
    for (const ch of ['B', 'C']) for (const I of [10, 13, 16, 20]) add(`rcbo kompakt ${ch}${I}`, cab(`FI/LS-Schalter kompakt 1 TE ${ch}${I}`, 17.5, 90, 'F', { cat: C, sub: 'FI/LS-Schalter', din: true, lever: true, leverC: '#1f5eff', test: true, poles: 1, val: `${ch}${I}/30mA` }));
    for (const ch of ['B', 'C']) for (const I of [10, 13, 16, 20]) add(`afdd ${ch}${I}`, cab(`Brandschutzschalter (AFDD) mit LS ${ch}${I}`, 35, 90, 'F', { cat: C, sub: 'Brandschutzschalter', din: true, lever: true, poles: 2, npole: true, test: true, leds: 1, ledY: 20, val: `AFDD ${ch}${I}` }));
    for (const [t, d] of [['1', 'Blitzstrom-Ableiter Typ 1'], ['1+2', 'Kombi-Ableiter Typ 1+2'], ['2', 'Überspannungsableiter Typ 2'], ['3', 'Überspannungsableiter Typ 3']]) for (const [pk, p] of [['1N', 2], ['3', 3], ['3N', 4], ['4', 4]]) add(`spd ${t} ${pk}`, cab(`${d} ${pk === '1N' ? '1+N' : pk === '3N' ? '3+N' : pk + '-polig'}`, p * (t === '1' ? 35 : 17.5), 90, 'F', { cat: C, sub: 'Überspannungsschutz', din: true, poles: p, window: true, fill: '#eef0f3', stripe: t.startsWith('1') ? '#d62828' : '#f08c00', val: `Typ ${t}` }));
    for (const n of ['24 V DC 2-adrig', '24 V DC 4-adrig', 'Ethernet RJ45', 'Koax/Antenne', 'Messleitung 4–20 mA']) add(`spd data ${n}`, cab(`Überspannungsschutz ${n}`, 17.5, 90, 'F', { cat: C, sub: 'Überspannungsschutz', din: true, poles: 1, window: true, stripe: '#f08c00', val: n.split(' ')[0] }));
    for (const g of ['D01', 'D02']) for (const p of [1, 3]) add(`neozed ${g} ${p}`, cab(`NEOZED-Sicherungssockel ${g} ${p}-polig`, p * 27, 90, 'F', { cat: C, sub: 'Sicherungen', din: true, poles: p, fill: '#e9ecf1', val: g === 'D01' ? '16 A' : '63 A', extra: Array.from({ length: p }, (_, i) => ['c', -p * 13.5 + 13.5 + i * 27, 0, 11, '#c9ccd2']) }));
    for (const [sz, w] of [['8×32', 17.5], ['10×38', 17.5], ['14×51', 26], ['22×58', 35]]) for (const p of [1, 2, 3, 4]) add(`zyl ${sz} ${p}`, cab(`Zylindersicherungs-Trenner ${sz} ${p}-polig`, w * p, 90, 'F', { cat: C, sub: 'Sicherungen', din: true, poles: p, fill: '#3d424d', hump: '#4a505a', val: sz, extra: Array.from({ length: p }, (_, i) => ['r', -w * p / 2 + w * i + w * 0.2, -14, w * 0.6, 28, '#2b2f36']) }));
    for (const [g, w, h] of [['000', 106, 150], ['00', 106, 160], ['1', 185, 230], ['2', 185, 260], ['3', 210, 280]]) add(`nh trenner ${g}`, cab(`NH-Sicherungslasttrennschalter Gr. ${g}`, w, h, 'Q', { cat: C, sub: 'Sicherungen', fill: '#2b2f36', val: `NH${g}`, depth: 150, extra: [-1, 0, 1].map((i) => ['r', i * w * 0.3 - w * 0.1, -h * 0.3, w * 0.2, h * 0.6, '#c9ccd2']) }));
    for (const g of ['00', '1', '2']) add(`nh leiste ${g}`, cab(`NH-Sicherungsleiste Gr. ${g} (185 mm-System)`, 50, g === '00' ? 240 : 360, 'Q', { cat: C, sub: 'Sicherungen', fill: '#2b2f36', val: `NH${g}` }));
    for (const p of [3, 4]) for (const I of [16, 20, 25, 32, 40, 63, 80, 100, 125]) add(`lts ${p} ${I}`, cab(`Lasttrennschalter ${p}-polig ${I} A`, p * 17.5, 90, 'Q', { cat: C, sub: 'Lasttrennschalter', din: true, lever: true, poles: p, leverC: '#d62828', val: `${I} A` }));
    for (const I of [0.5, 1, 2, 3, 4, 6, 8, 10, 16]) add(`gss ${I}`, cab(`Geräteschutzschalter 1-polig ${de(I)} A`, 12.5, 75, 'F', { cat: C, sub: 'Geräteschutz', fill: '#2b2f36', val: `${de(I)} A`, extra: [['r', -3, -8, 6, 12, '#e53935']] }));
    for (const ch of [1, 2, 4, 8]) add(`esi ${ch}`, cab(`Elektronische Sicherung ${ch}-kanalig 24 V DC`, ch <= 2 ? 12.5 : 45, 90, 'F', { cat: C, sub: 'Geräteschutz', fill: '#d9dce1', leds: ch, ledY: 20, pushin: ch + 1, val: `${ch} × 1–10 A` }));
    for (const I of [63, 100, 125, 160, 250, 400, 630]) for (const p of [3, 4]) add(`mccb ${I} ${p}`, cab(`Leistungsschalter ${p}-polig ${I} A`, (I <= 160 ? 35 : I <= 250 ? 35 : 47) * p, I <= 160 ? 130 : I <= 250 ? 160 : 260, 'Q', { cat: C, sub: 'Leistungsschalter', fill: '#3d424d', val: `${I} A`, depth: 110, extra: [['r', -8, -14, 16, 30, '#f2f3f5'], ['b', -p * 15, 30, p * 30, 8, '#e53935']] }));
    for (const r of ['0,1–0,16', '0,16–0,25', '0,25–0,4', '0,4–0,63', '0,63–1', '1–1,6', '1,4–2', '1,8–2,5', '2,2–3,2', '2,8–4', '3,5–5', '4,5–6,3', '5,5–8', '7–10', '9–12,5', '11–16', '14–20', '17–22', '20–25', '23–28', '27–32', '30–36', '34–40', '45–52', '57–65', '70–80']) {
      const big = parseFloat(r.replace(',', '.')) >= 30;
      add(`mss ${r}`, cab(`Motorschutzschalter ${r} A`, big ? 55 : 45, big ? 140 : 97, 'Q', { cat: 'Schütze & Motorschutz', sub: 'Motorschutzschalter', lever: true, stripe: '#3a5fbf', val: `${r} A`, depth: 100, model: 'contactor' }));
    }
  }

  // ------------------------------------------------------------------ Schütze & Motorschutz
  {
    const C = 'Schütze & Motorschutz';
    const SZ = (kw) => (kw <= 5.5 ? [45, 57.5, 'S00', 95] : kw <= 18.5 ? [45, 85, 'S0', 105] : kw <= 37 ? [55, 125, 'S2', 130] : kw <= 55 ? [70, 140, 'S3', 150] : [120, 170, 'S6', 170]);
    for (const kw of [3, 4, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75, 90, 110, 132]) for (const coil of ['24 V DC', '230 V AC', '24 V AC', '110 V AC']) {
      const [w, h, s, d] = SZ(kw);
      add(`schuetz ${kw} ${coil}`, cab(`Leistungsschütz ${de(kw)} kW (${s}) Spule ${coil}`, w, h, 'Q', { cat: C, sub: `Leistungsschütze ${s}`, window: true, stripe: '#3a5fbf', val: coil, depth: d, model: 'contactor' }));
    }
    for (const I of [20, 25, 40, 63]) for (const c of ['2S', '4S', '2S2Ö']) for (const coil of ['230 V AC', '24 V AC/DC']) add(`inst schuetz ${I} ${c} ${coil}`, cab(`Installationsschütz ${I} A ${c} ${coil}`, I <= 25 && c === '2S' ? 17.5 : I <= 25 ? 35 : 52.5, 90, 'Q', { cat: C, sub: 'Installationsschütze', din: true, poles: I <= 25 && c === '2S' ? 1 : I <= 25 ? 2 : 3, window: true, val: `${I} A ${c}` }));
    for (const c of ['4S', '3S1Ö', '2S2Ö', '1S3Ö', '4S4Ö']) for (const coil of ['24 V DC', '230 V AC']) add(`hilfsschuetz ${c} ${coil}`, cab(`Hilfsschütz ${c} Spule ${coil}`, 45, c === '4S4Ö' ? 85 : 57.5, 'K', { cat: C, sub: 'Hilfsschütze', window: true, stripe: '#3a5fbf', val: coil, model: 'contactor' }));
    for (const kw of [3, 4, 5.5, 7.5, 11, 15]) for (const coil of ['24 V DC', '230 V AC']) add(`wende ${kw} ${coil}`, cab(`Wendeschützkombination ${de(kw)} kW ${coil}`, 90, kw <= 5.5 ? 57.5 : 85, 'Q', { cat: C, sub: 'Wende- & Stern-Dreieck', window: true, stripe: '#3a5fbf', val: coil, model: 'contactor', extra: [['l', 0, -20, 0, 20]] }));
    for (const kw of [7.5, 11, 15, 22, 30, 45]) add(`sterndreieck ${kw}`, cab(`Stern-Dreieck-Kombination ${de(kw)} kW`, 135, kw <= 15 ? 85 : 125, 'Q', { cat: C, sub: 'Wende- & Stern-Dreieck', window: true, stripe: '#3a5fbf', val: 'Y-Δ', model: 'contactor', extra: [['l', -22.5, -30, -22.5, 30], ['l', 22.5, -30, 22.5, 30]] }));
    for (const r of ['0,11–0,16', '0,28–0,4', '0,7–1', '1,1–1,6', '1,8–2,5', '2,8–4', '3,5–5', '5,5–8', '7–10', '9–12,5', '11–16', '14–20', '17–22', '20–25', '28–40', '36–50', '47–63', '57–75', '70–90', '80–100']) add(`overload ${r}`, cab(`Überlastrelais ${r} A`, 45, 70, 'F', { cat: C, sub: 'Überlastrelais', window: true, stripe: '#3a5fbf', val: `${r} A`, model: 'contactor', extra: [['c', 12, 18, 4, '#1f5eff']] }));
    for (const c of ['1S1Ö frontseitig', '2S2Ö frontseitig', '1S1Ö seitlich', '2S seitlich', '2Ö seitlich', 'RC-Glied', 'Varistor', 'Diode']) add(`hilfsblock ${c}`, cab(`${/RC|Varistor|Diode/.test(c) ? 'Überspannungsbegrenzer' : 'Hilfsschalterblock'} ${c}`, /seitlich/.test(c) ? 9 : 45, /seitlich/.test(c) ? 57.5 : 30, 'K', { cat: C, sub: 'Zubehör Schütze', fill: '#e3e6ea', overlay: /front|RC|Varistor|Diode/.test(c), val: c }));
    for (const [n, w] of [['Direktstarter 0,18–3 A', 22.5], ['Direktstarter 1,5–12 A', 22.5], ['Wendestarter 0,18–3 A', 22.5], ['Wendestarter 1,5–12 A', 22.5], ['Direktstarter Hybrid 7,5 kW', 45], ['Sicherheits-Motorstarter 3 kW', 45]]) add(`starter ${n}`, cab(`Motorstarter ${n}`, w, 140, 'Q', { cat: C, sub: 'Motorstarter', din: true, poles: 3, window: true, leds: 3, ledY: 26, val: n.split(' ').slice(-2).join(' ') }));
  }

  // ------------------------------------------------------------------ Relais & Überwachung
  {
    const C = 'Relais & Überwachung';
    for (const coil of ['24 V DC', '24 V AC/DC', '120 V AC', '230 V AC']) for (const t of ['1 Wechsler', 'Halbleiter']) add(`koppel62 ${coil} ${t}`, cab(`Koppelrelais 6,2 mm ${t} ${coil}`, 6.2, 92, 'K', { cat: C, sub: 'Koppelrelais', fill: '#d9dce1', pushin: 1, leds: 1, ledY: 28, model: 'term', depth: 85, tcolor: '#d9dce1', val: coil }));
    for (const coil of ['24 V DC', '230 V AC']) for (const t of ['2 Wechsler', '1 Wechsler 16 A']) add(`koppel125 ${coil} ${t}`, cab(`Koppelrelais 12,5 mm ${t} ${coil}`, 12.5, 92, 'K', { cat: C, sub: 'Koppelrelais', fill: '#d9dce1', pushin: 2, leds: 1, ledY: 28, model: 'term', depth: 85, tcolor: '#d9dce1', val: coil }));
    for (const w of ['2 W', '3 W', '4 W']) for (const coil of ['12 V DC', '24 V DC', '24 V AC', '230 V AC']) add(`industrierelais ${w} ${coil}`, cab(`Industrierelais ${w.replace('W', 'Wechsler')} steckbar ${coil}`, w === '2 W' ? 27 : 38, 75, 'K', { cat: C, sub: 'Industrierelais mit Sockel', fill: '#e8eaee', depth: 80, extra: [['r', -10, -28, 20, 40, '#c6d4ef'], ['c', 0, 20, 2, '#e53935']], val: coil }));
    for (const f of ['Ansprechverzögert', 'Rückfallverzögert', 'Multifunktion', 'Taktgeber', 'Stern-Dreieck', 'Einschaltwischend']) for (const w of [17.5, 22.5]) add(`zeitrelais ${f} ${w}`, cab(`Zeitrelais ${f} ${de(w)} mm`, w, 90, 'K', { cat: C, sub: 'Zeitrelais', din: true, poles: 1, fill: '#eef0f3', val: '24–240 V AC/DC', extra: [['c', 0, -2, 5, '#1f5eff'], ['l', 0, -2, 0, -6]] }));
    for (const f of ['Spannung 1-phasig', 'Spannung 3-phasig', 'Strom', 'Phasenfolge & -ausfall', 'Isolationswächter', 'Thermistor (PTC)', 'Füllstand', 'Leistungsfaktor cos φ', 'Frequenz', 'Drehzahl', 'Asymmetrie', 'Wirkleistung']) for (const u of ['24 V', '230 V']) add(`wächter ${f} ${u}`, cab(`Überwachungsrelais ${f} (${u})`, 22.5, 90, 'K', { cat: C, sub: 'Überwachungsrelais', din: true, poles: 2, fill: '#eef0f3', leds: 2, ledY: 18, val: f.split(' ')[0], extra: [['c', -4, 6, 3.5, '#ffffff'], ['c', 5, 6, 3.5, '#ffffff']] }));
    for (const [f, w] of [['Not-Halt 2 Freigaben', 22.5], ['Not-Halt 3 Freigaben', 22.5], ['Schutztür', 22.5], ['Lichtgitter', 22.5], ['Zweihand', 22.5], ['Stillstandswächter', 45], ['Drehzahlwächter', 45], ['Erweiterungsmodul 4 Kontakte', 22.5], ['Sicherheitssteuerung Basis', 45], ['Sicherheitssteuerung E/A-Erweiterung', 22.5], ['Zeitverzögert (Stopp 1)', 22.5], ['Muting', 45]]) add(`sicherheit ${f}`, cab(`Sicherheitsrelais ${f}`, w, 100, 'K', { cat: C, sub: 'Sicherheitstechnik', fill: '#f2c500', model: 'safety', pushin: Math.round(w / 6), leds: 4, ledY: 22, depth: 115, extra: [['r', -w / 2 + 3, -8, w - 6, 18, '#3d424d'], ['t', 0, 1, 'SAFE', Math.min(3, w / 7), 'center', '#ffffff']] }));
    for (const c of ['1S', '2S', '1S1Ö']) for (const u of ['230 V AC', '24 V AC/DC']) add(`stromstoss ${c} ${u}`, cab(`Stromstoßschalter ${c} ${u}`, 17.5, 90, 'K', { cat: C, sub: 'Gebäudetechnik', din: true, poles: 1, lever: true, val: c }));
    for (const n of ['Treppenlichtzeitschalter', 'Treppenlicht mit Vorwarnung', 'Dämmerungsschalter', 'Dämmerungsschalter mit Uhr', 'Zeitschaltuhr analog', 'Zeitschaltuhr digital 1 Kanal', 'Zeitschaltuhr digital 2 Kanäle', 'Jahreszeitschaltuhr', 'Dimmer universal', 'Lastabwurfrelais']) add(`geb ${n}`, cab(n, /2 Kanäle|Jahres|analog/.test(n) ? 35 : 17.5, 90, 'K', { cat: C, sub: 'Gebäudetechnik', din: true, poles: /2 Kanäle|Jahres|analog/.test(n) ? 2 : 1, window: true }));
    for (const [a, b] of [['0–10 V', '4–20 mA'], ['4–20 mA', '0–10 V'], ['4–20 mA', '4–20 mA'], ['0–10 V', '0–10 V'], ['Pt100', '4–20 mA'], ['Thermoelement K', '4–20 mA'], ['Frequenz', '0–10 V'], ['Potentiometer', '4–20 mA']]) add(`wandler ${a} ${b}`, cab(`Signalwandler ${a} → ${b}`, 6.2, 92, 'A', { cat: C, sub: 'Signalwandler', fill: '#d9dce1', pushin: 1, leds: 1, ledY: 28, model: 'term', depth: 85, tcolor: '#e3e6ea', val: `${a}→${b}` }));
    for (const n of ['Optokoppler 24 V DC Eingang', 'Optokoppler 5 V TTL Ausgang', 'Relaisausgangsmodul 8-fach', 'Relaisausgangsmodul 16-fach', 'Diodenmodul 8-fach', 'Halbleiterrelais 1-phasig 25 A', 'Halbleiterrelais 3-phasig 25 A']) add(`koppel ${n}`, cab(n, /16-fach/.test(n) ? 160 : /8-fach/.test(n) ? 85 : /3-phasig/.test(n) ? 67.5 : /1-phasig/.test(n) ? 22.5 : 6.2, 92, 'K', { cat: C, sub: 'Koppelebenen', fill: /Halbleiter/.test(n) ? '#3d424d' : '#d9dce1', leds: /fach/.test(n) ? Math.min(16, parseInt(n.match(/(\d+)-fach/)?.[1] || 1)) : 1, ledY: 28, pushin: /fach/.test(n) ? 8 : 1 }));
  }

  // ------------------------------------------------------------------ Stromversorgung
  {
    const C = 'Stromversorgung';
    const W = (A) => (A <= 0.6 ? 18 : A <= 1.3 ? 22.5 : A <= 2.5 ? 32 : A <= 5 ? 40 : A <= 10 ? 50 : A <= 20 ? 70 : 110);
    for (const A of [0.6, 1.3, 2.5, 3.8, 5, 7.5, 10, 20, 40]) add(`nt24 ${A}`, cab(`Netzteil 24 V DC ${de(A)} A (1-phasig)`, W(A), 125, 'T', { cat: C, sub: 'Netzteile 24 V', fill: '#c9cdd3', model: 'psu', depth: 115, leds: 1, ledY: 16, val: `24 V / ${de(A)} A`, extra: [['c', W(A) / 2 - 6, -40, 2.4, '#ffffff'], ...Array.from({ length: 5 }, (_, i) => ['b', -W(A) / 2 + 4, -10 + i * 6, W(A) - 8, 2.5, '#aab0b8'])] }));
    for (const A of [5, 10, 20, 40]) add(`nt24 3ph ${A}`, cab(`Netzteil 24 V DC ${A} A (3-phasig)`, W(A) + 10, 125, 'T', { cat: C, sub: 'Netzteile 24 V', fill: '#c9cdd3', model: 'psu', depth: 125, leds: 1, ledY: 16, val: `24 V / ${A} A 3~` }));
    for (const [U, list] of [[5, [2, 4]], [12, [1, 2.5, 5, 10]], [15, [2, 4]], [48, [2.5, 5, 10, 20]]]) for (const A of list) add(`nt${U} ${A}`, cab(`Netzteil ${U} V DC ${de(A)} A`, W(A * U / 24), 125, 'T', { cat: C, sub: 'Netzteile andere Spannungen', fill: '#c9cdd3', model: 'psu', depth: 115, leds: 1, ledY: 16, val: `${U} V / ${de(A)} A` }));
    for (const A of [10, 20, 40]) add(`redundanz ${A}`, cab(`Redundanzmodul 24 V ${A} A`, A <= 20 ? 32 : 46, 125, 'T', { cat: C, sub: 'Puffer & USV', fill: '#c9cdd3', model: 'psu', depth: 115, leds: 2, ledY: 16 }));
    for (const A of [5, 10, 20, 40]) add(`usv ${A}`, cab(`DC-USV 24 V ${A} A`, A <= 10 ? 32 : 60, 125, 'T', { cat: C, sub: 'Puffer & USV', fill: '#c9cdd3', model: 'psu', depth: 120, leds: 3, ledY: 16, val: `${A} A` }));
    for (const Ah of [1.2, 3.2, 7, 12]) add(`akku ${Ah}`, cab(`Akkumodul 24 V ${de(Ah)} Ah`, Ah <= 3.2 ? 120 : 190, Ah <= 3.2 ? 100 : 160, 'G', { cat: C, sub: 'Puffer & USV', fill: '#3d424d', val: `${de(Ah)} Ah`, depth: 100 }));
    for (const n of ['Puffermodul (Kondensator) 20 A', 'Selektivmodul 4 Kanäle', 'Selektivmodul 8 Kanäle', 'Diagnosemodul']) add(`nt zub ${n}`, cab(n, /8/.test(n) ? 46 : 32, 125, 'T', { cat: C, sub: 'Puffer & USV', fill: '#c9cdd3', model: 'psu', depth: 115, leds: /Kanäle/.test(n) ? parseInt(n.match(/(\d) Kanäle/)[1]) : 2, ledY: 16 }));
    for (const VA of [63, 100, 160, 250, 400, 630, 1000]) { const w = Math.round(60 + Math.sqrt(VA) * 3.2); add(`trafo ${VA}`, cab(`Steuertransformator ${VA} VA 400/230 V`, w, Math.round(w * 0.85), 'T', { cat: C, sub: 'Transformatoren', fill: '#4a505a', val: `${VA} VA`, depth: Math.round(w * 0.9), extra: [['r', -w * 0.35, -w * 0.3, w * 0.7, w * 0.6, '#b87333'], ['b', -w / 2 + 3, w * 0.33, w - 6, 6, '#2b2f36']] })); }
    for (const VA of [8, 16, 24, 40, 63]) add(`trafo din ${VA}`, cab(`Sicherheitstransformator ${VA} VA (Hutschiene)`, VA <= 16 ? 52.5 : 70, 90, 'T', { cat: C, sub: 'Transformatoren', din: true, poles: VA <= 16 ? 3 : 4, val: `${VA} VA` }));
    for (const n of ['DC/DC 24 V → 12 V 3 A', 'DC/DC 24 V → 5 V 3 A', 'DC/DC 24 V → 24 V galv. getrennt', 'DC/DC 12 V → 24 V 2 A']) add(`dcdc ${n}`, cab(`Wandler ${n}`, 22.5, 100, 'T', { cat: C, sub: 'Wandler', fill: '#c9cdd3', model: 'psu', depth: 100, leds: 1, ledY: 16 }));
  }

  // ------------------------------------------------------------------ Klemmen & Schilder
  {
    const C = 'Klemmen & Schilder';
    const SIZES = [[1.5, 4.2, 48], [2.5, 5.2, 56], [4, 6.2, 60], [6, 8.2, 66], [10, 10.2, 72], [16, 12.2, 80], [35, 16, 90], [50, 20, 100], [95, 25, 120]];
    const TECH = [['push', 'Push-in'], ['zug', 'Zugfeder'], ['schraub', 'Schraub']];
    // Klemmen-Zeichnung: Anschlüsse oben/unten, Beschriftungsfeld in der Mitte
    const termOps = (w, h, tech, col, o = {}) => {
      const ops = [];
      const lev = col === COL.orange ? '#ffffff' : '#f08c00';
      const conn = (y) => {
        if (tech === 'push') ops.push(['b', -Math.min(1.8, w * 0.35), y - 3, Math.min(3.6, w * 0.7), 5, lev], ['c', 0, y + (y < 0 ? 5.5 : -5.5), Math.min(1.4, w * 0.25), '#2b2f36']);
        else if (tech === 'zug') ops.push(['b', -w * 0.3, y - 2.5, w * 0.6, 4, '#ffffff'], ['c', 0, y + (y < 0 ? 5.5 : -5.5), Math.min(1.4, w * 0.25), '#2b2f36']);
        else ops.push(['c', 0, y, Math.min(2.2, w * 0.4), '#e8eaee'], ['l', -Math.min(1.5, w * 0.3), y, Math.min(1.5, w * 0.3), y]);
      };
      if (o.levels === 2) { conn(-h / 2 + 5); conn(-h / 2 + 14); conn(h / 2 - 5); conn(h / 2 - 14); }
      else if (o.levels === 3) { for (const y of [-h / 2 + 5, -h / 2 + 13, -h / 2 + 21, h / 2 - 5, h / 2 - 13, h / 2 - 21]) conn(y); }
      else { conn(-h / 2 + 5); conn(h / 2 - 5); }
      if (o.pe) ops.push(['b', -w / 2 + 0.6, -h * 0.18 - 3, w - 1.2, 3, '#f2d43a'], ['b', -w / 2 + 0.6, h * 0.18, w - 1.2, 3, '#f2d43a']);
      if (o.fuse) ops.push(['r', -w * 0.42, -h * 0.22, w * 0.84, h * 0.44, '#2b2f36']);
      if (o.knife) ops.push(['r', -w * 0.35, -4, w * 0.7, 8, '#f08c00']);
      if (o.led) ops.push(['c', 0, h * 0.28, Math.min(1.2, w * 0.2), '#e53935']);
      ops.push(['b', -w / 2 + 0.5, -2.8, w - 1, 5.6, '#ffffff']); // Klemmenmarkierer
      return ops;
    };
    const term = (k, name, w, h, tech, col, o = {}) => add(k, cab(name, w, h, 'X', { cat: C, sub: o.sub || 'Durchgangsklemmen', term: true, model: 'term', fill: col, tcolor: col, flat: true, depth: o.depth || 47 + h / 6, noLabel: true, extra: termOps(w, h, tech, col, o) }));
    for (const [mm, w, h] of SIZES) for (const [tk, tn] of TECH) for (const [cn, col] of Object.entries(COL).filter(([n]) => ['grau', 'blau', 'orange', 'rot', 'schwarz'].includes(n))) {
      if (mm >= 35 && tk === 'zug') continue;
      term(`kl ${mm} ${tk} ${cn}`, `Durchgangsklemme ${de(mm)} mm² ${tn} ${cn}`, w, h, tk, col, { sub: `Durchgangsklemmen ${tn}` });
    }
    for (const [mm, w, h] of SIZES) for (const [tk, tn] of TECH) term(`pe ${mm} ${tk}`, `Schutzleiterklemme PE ${de(mm)} mm² ${tn}`, w, h, tk, COL.grün, { pe: true, sub: 'Schutzleiterklemmen (PE)' });
    for (const [mm, w, h] of SIZES.slice(0, 5)) for (const [tk, tn] of TECH) term(`n trenn ${mm} ${tk}`, `N-Trennklemme ${de(mm)} mm² ${tn}`, w, h + 8, tk, COL.blau, { knife: true, sub: 'N-Trennklemmen' });
    for (const [mm, w, h] of SIZES.slice(0, 4)) for (const [tk, tn] of TECH) for (const [cn, col] of [['grau', COL.grau], ['blau', COL.blau]]) term(`doppel ${mm} ${tk} ${cn}`, `Doppelstockklemme ${de(mm)} mm² ${tn} ${cn}`, w, h + 14, tk, col, { levels: 2, sub: 'Mehrstockklemmen' });
    for (const [mm, w, h] of SIZES.slice(0, 3)) term(`doppel pe ${mm}`, `Doppelstockklemme mit PE ${de(mm)} mm²`, w, h + 14, 'push', COL.grün, { levels: 2, pe: true, sub: 'Mehrstockklemmen' });
    for (const [mm, w, h] of SIZES.slice(1, 3)) for (const [tk, tn] of TECH) term(`dreistock ${mm} ${tk}`, `Installations-Dreistockklemme L/N/PE ${de(mm)} mm² ${tn}`, w + 1, h + 28, tk, COL.grau, { levels: 3, sub: 'Mehrstockklemmen' });
    for (const n of ['Initiatorklemme 3-Leiter mit LED', 'Aktorklemme mit LED', 'Sensor-/Aktorklemme 4-Leiter']) term(`init ${n}`, n, 6.2, 92, 'push', COL.grau, { levels: 3, led: true, sub: 'Mehrstockklemmen' });
    for (const [mm, w, h] of SIZES.slice(0, 4)) for (const n of ['Messertrennklemme', 'Schiebetrennklemme', 'Trennstecker-Klemme']) term(`trenn ${n} ${mm}`, `${n} ${de(mm)} mm²`, w, h + 10, 'push', COL.grau, { knife: true, sub: 'Trennklemmen' });
    for (const [f, w] of [['5×20', 8.2], ['6,3×32', 10.2]]) for (const led of ['ohne LED', 'LED 24 V', 'LED 230 V']) term(`sich ${f} ${led}`, `Sicherungsklemme ${f} ${led}`, w, 80, 'push', COL.schwarz, { fuse: true, led: led !== 'ohne LED', sub: 'Sicherungs- & Bauteilklemmen' });
    for (const n of ['Diodenklemme 1N4007', 'Diodenklemme Freilauf', 'Bauteilklemme Widerstand', 'Bauteilklemme LED', 'Prüfklemme mit Buchse', 'Wandlerklemme (Strommessung)', 'Thermoelementklemme', 'Schirmanschlussklemme', 'Steckbare Klemme 2-polig', 'Leergehäuse für Bauteile']) term(`bauteil ${n}`, n, 6.2, 70, /Schraub|Wandler/.test(n) ? 'schraub' : 'push', /Schirm/.test(n) ? '#9aa0a8' : COL.grau, { led: /LED/.test(n), sub: 'Sicherungs- & Bauteilklemmen' });
    for (const [mm, w, h] of SIZES.slice(0, 5)) for (const L of [3, 4]) term(`mehrleiter ${mm} ${L}`, `${L}-Leiter-Durchgangsklemme ${de(mm)} mm²`, w, h + 14, 'push', COL.grau, { levels: 2, sub: 'Durchgangsklemmen Push-in' });
    // Abschluss, Trennung, Brücken (Zubehör sitzt teils auf den Klemmen → kein Überschneidungsfehler)
    for (const [mm, w, h] of SIZES) add(`abschluss ${mm}`, cab(`Abschlussdeckel für ${de(mm)} mm²`, 2.2, h, 'X', { cat: C, sub: 'Abschluss & Trennung', fill: '#b9bec6', flat: true, model: 'term', tcolor: '#b9bec6', depth: 47 + h / 6, noLabel: true }));
    for (const n of ['Trennplatte', 'Trennplatte orange (Fremdspannung)', 'Trennplatte groß']) add(`trennplatte ${n}`, cab(n, 2, /groß/.test(n) ? 90 : 70, 'X', { cat: C, sub: 'Abschluss & Trennung', fill: /orange/.test(n) ? '#f08c00' : '#9aa0a8', flat: true, model: 'term', tcolor: /orange/.test(n) ? '#f08c00' : '#9aa0a8', depth: 60, noLabel: true }));
    for (const n of ['Schraub-Endhalter', 'Schnell-Endhalter (schraublos)', 'Endhalter breit', 'Endhalter für TS15']) add(`endhalter ${n}`, cab(n, /breit/.test(n) ? 10 : 9, /TS15/.test(n) ? 28 : 40, 'X', { cat: C, sub: 'Endhalter & Gruppenschilder', fill: '#8a8f98', model: 'term', tcolor: '#8a8f98', depth: 50, noLabel: true, extra: [['c', 0, 8, 1.6, '#c9ccd2']] }));
    // Gruppenschilder: Endhalter mit Schilderträger – unterteilen die Klemmleiste in Abschnitte (Text = BMK, z. B. -X1)
    const sign = (k, name, w, h, o = {}) => add(k, cab(name, w, h, 'X', { cat: C, sub: 'Endhalter & Gruppenschilder', sign: true, model: 'sign', fill: o.fill || '#8a8f98', tcolor: o.fill || '#8a8f98', depth: o.depth || 62, flat: true, noLabel: true, overlay: !!o.overlay, val: o.val || '', extra: [['b', -w / 2 + 0.7, -h / 2 + 3, w - 1.4, h - 9, o.card || '#ffffff']] }));
    sign('gruppenschild endhalter', 'Endhalter mit Gruppenschild', 9, 44);
    sign('gruppenschild endhalter gross', 'Endhalter mit großem Gruppenschild', 10, 60);
    sign('gruppenschild endhalter gelb', 'Endhalter mit Gruppenschild gelb (Fremdspannung)', 9, 44, { card: '#ffd34d' });
    sign('gruppenschild endhalter orange', 'Endhalter mit Gruppenschild orange', 9, 44, { card: '#f6a04d' });
    sign('gruppenschild trennplatte', 'Trennplatte mit Gruppenschild', 3, 70, { fill: '#9aa0a8' });
    sign('gruppenschild aufsteck', 'Gruppenschild zum Aufstecken (auf Klemme)', 5.2, 22, { overlay: true, fill: '#ffffff', card: '#ffffff', depth: 75 });
    sign('gruppenschild klemmleiste', 'Schilderträger für Klemmleiste (Gruppenbezeichnung)', 9, 50, { fill: '#6c717a' });
    for (const n of [2, 3, 4, 5, 10]) for (const [mm, w] of SIZES.slice(0, 4).map((x) => [x[0], x[1]])) add(`querverbinder ${n} ${mm}`, cab(`Querverbinder ${n}-polig für ${de(mm)} mm²`, n * w, 6, 'X', { cat: C, sub: 'Brücken', fill: '#d62828', overlay: true, flat: true, noLabel: true, depth: 8 }));
    for (const n of [10, 20, 50]) add(`markierer ${n}`, cab(`Klemmenmarkierer-Streifen (${n} Stück)`, n * 5.2, 6, 'X', { cat: C, sub: 'Beschriftung', fill: '#ffffff', overlay: true, flat: true, noLabel: true, depth: 3 }));
  }

  // ------------------------------------------------------------------ SPS & E/A
  {
    const C = 'SPS & E/A';
    for (const [io, w] of [['8 DI / 4 DO', 70], ['8 DI / 6 DO', 90], ['14 DI / 10 DO', 110], ['24 DI / 16 DO', 150]]) for (const v of ['DC/DC/DC', 'AC/DC/Relais']) add(`cpu kompakt ${io} ${v}`, cab(`Kompakt-SPS ${io} ${v}`, w, 100, 'A', { cat: C, sub: 'SPS-CPU', din: true, poles: Math.round(w / 18), window: true, leds: Math.min(24, parseInt(io) + parseInt(io.split('/ ')[1])), ledY: 30, stripe: '#2b7bb9', model: 'plc', val: v }));
    for (const n of ['klein', 'mittel', 'groß', 'Sicherheits-CPU', 'mit Display', 'Redundanz']) add(`cpu modular ${n}`, cab(`Modulare SPS-CPU ${n}`, 35, 147, 'A', { cat: C, sub: 'SPS-CPU', fill: '#3b4048', model: 'plc1500', leds: 3, ledY: 8, window: true, stripe: n.includes('Sicherheit') ? '#f2c500' : '#2b7bb9' }));
    for (const n of ['12/24 RC', '24 RC', '230 RC', '24 C', '12/24 RCE mit Display', '230 RCE mit Display']) add(`logik ${n}`, cab(`Logikmodul ${n}`, 71.5, 90, 'A', { cat: C, sub: 'Kleinsteuerungen', din: true, poles: 4, window: /Display/.test(n), stripe: '#2b7bb9', val: n }));
    for (const n of ['DI 8', 'DQ 4 Relais', 'DQ 8', 'AI 2', 'AQ 2', 'AM 2 Pt100']) add(`logik erw ${n}`, cab(`Logikmodul-Erweiterung ${n}`, 36, 90, 'A', { cat: C, sub: 'Kleinsteuerungen', din: true, poles: 2, stripe: '#2b7bb9', val: n }));
    const mods = [];
    for (const n of [8, 16, 32]) mods.push([`DI ${n} × 24 V DC`, n], [`DQ ${n} × 24 V DC 0,5 A`, n]);
    for (const n of [8, 16]) mods.push([`DQ ${n} × Relais`, n], [`DI ${n} × 230 V AC`, n]);
    for (const n of [2, 4, 8]) mods.push([`AI ${n} × U/I`, n], [`AI ${n} × RTD (Pt100)`, n], [`AI ${n} × Thermoelement`, n], [`AQ ${n} × U/I`, n]);
    mods.push(['Zählermodul 2 Kanäle', 2], ['Positioniermodul (Schrittmotor)', 2], ['Wägemodul', 2], ['Kommunikation RS485/Modbus RTU', 2], ['Kommunikation CANopen', 2], ['Kommunikation PROFIBUS DP', 2], ['IO-Link-Master 4 Ports', 4], ['IO-Link-Master 8 Ports', 8], ['Sicherheits-DI 8', 8], ['Sicherheits-DQ 4', 4]);
    for (const [n, ch] of mods) {
      add(`sps modul ${n}`, cab(`SPS-Modul ${n}`, ch >= 32 ? 45 : 35, 147, 'A', { cat: C, sub: 'SPS-Module (Hutschiene)', fill: '#3b4048', model: 'plc1500', leds: Math.min(32, ch), ledY: 10, stripe: /Sicherheit/.test(n) ? '#f2c500' : '#2b7bb9', val: n.split(' ').slice(0, 2).join(' ') }));
      add(`kompakt modul ${n}`, cab(`Erweiterungsmodul Kompakt-SPS ${n}`, ch >= 16 ? 45 : 30, 100, 'A', { cat: C, sub: 'Erweiterungen Kompakt-SPS', din: true, poles: 2, leds: Math.min(16, ch), ledY: 30, stripe: '#2b7bb9', model: 'plc', val: n.split(' ').slice(0, 2).join(' ') }));
    }
    for (const n of ['PROFINET', 'EtherNet/IP', 'EtherCAT', 'Modbus TCP', 'CANopen', 'PROFIBUS']) add(`koppler ${n}`, cab(`Buskoppler ${n}`, 50, 100, 'A', { cat: C, sub: 'Dezentrale E/A (Busklemmen)', fill: '#d8dbe0', leds: 6, ledY: 12, pushin: 4, model: 'plc', val: n, extra: [['r', -12, 20, 10, 9, '#2b2f36'], ['r', 2, 20, 10, 9, '#2b2f36']] }));
    for (const [n, ch] of [['DI 2', 2], ['DI 4', 4], ['DI 8', 8], ['DI 16', 16], ['DO 2', 2], ['DO 4', 4], ['DO 8', 8], ['DO 16', 16], ['AI 2', 2], ['AI 4', 4], ['AI 8', 8], ['AO 2', 2], ['AO 4', 4], ['Relais 2', 2], ['Relais 4', 4], ['Pt100 2', 2], ['Zähler 1', 1], ['Einspeisung 24 V', 2], ['Potentialverteiler', 4], ['Endklemme', 0]]) add(`busklemme ${n}`, cab(`Busklemme ${n}`, ch >= 16 ? 24 : 12, 100, 'A', { cat: C, sub: 'Dezentrale E/A (Busklemmen)', fill: /Einspeisung/.test(n) ? '#e9d48a' : /AI|AO|Pt/.test(n) ? '#d9e4f5' : '#d9dce1', leds: Math.min(8, ch), ledY: 10, pushin: Math.max(1, Math.round(ch / 4)), model: 'plc', depth: 70, val: n }));
    for (const [n, w, h] of [['4,3"', 140, 116], ['7"', 214, 158], ['9"', 274, 190], ['10,1"', 276, 193], ['12"', 310, 248], ['15"', 415, 310], ['19"', 483, 337], ['21,5"', 560, 380]]) add(`hmi ${n}`, cab(`Bedienpanel ${n} Touch`, w, h, 'A', { cat: C, sub: 'Bedienpanels (Tür)', mount: 'door', fill: '#2f333a', model: 'hmi', extra: [['b', -w / 2 + 8, -h / 2 + 8, w - 16, h - 26, '#7fb2d9']] }));
  }

  // ------------------------------------------------------------------ Netzwerk & Kommunikation
  {
    const C = 'Netzwerk & Kommunikation';
    const sw = (k, n, ports, w) => add(k, cab(n, w, 115, 'K', { cat: C, sub: 'Switches', fill: '#c9ccd2', model: 'switch', leds: ports, ledY: 10, extra: Array.from({ length: ports }, (_, i) => ['r', -w / 2 + 4 + (i % Math.max(1, Math.floor((w - 8) / 13))) * 13, -30 + Math.floor(i / Math.max(1, Math.floor((w - 8) / 13))) * 14, 11, 11, '#2b2f36']) }));
    for (const p of [5, 8, 16]) sw(`switch unmanaged ${p}`, `Ethernet-Switch unmanaged ${p} Ports`, p, p <= 5 ? 35 : p <= 8 ? 45 : 75);
    for (const p of [8, 10, 16, 24]) sw(`switch managed ${p}`, `Ethernet-Switch managed ${p} Ports`, p, p <= 10 ? 60 : 110);
    for (const p of [4, 8]) sw(`switch poe ${p}`, `PoE-Switch ${p} Ports`, p, p <= 4 ? 45 : 75);
    for (const n of ['Industrie-Router', 'Firewall/VPN-Router', 'Fernwartungs-Router', 'Mobilfunk-Router 4G', 'Mobilfunk-Router 5G', 'WLAN-Access-Point', 'WLAN-Client', 'Gateway Modbus RTU ↔ TCP', 'Gateway PROFINET ↔ Modbus', 'Gateway CAN ↔ Ethernet', 'Serieller Geräteserver RS232/485', 'USB-Hub 4 Ports', 'Bluetooth-Modul', 'GPS-Zeitgeber', 'Ethernet-Extender (2-Draht)']) add(`netz ${n}`, cab(n, /Router|Firewall|Gateway/.test(n) ? 45 : 35, 115, 'K', { cat: C, sub: /Gateway|Server/.test(n) ? 'Gateways' : 'Router & Funk', fill: '#d9dce1', model: 'switch', leds: 4, ledY: 12, extra: [['r', -10, 20, 9, 9, '#2b2f36'], ['r', 1, 20, 9, 9, '#2b2f36'], ...(/Funk|WLAN|Mobil|Bluetooth|GPS/.test(n) ? [['l', 0, -57, 0, -70]] : [])] }));
    for (const n of ['LWL SC Multimode', 'LWL ST Multimode', 'LWL LC Singlemode', 'LWL SFP']) add(`medienkonverter ${n}`, cab(`Medienkonverter Ethernet ↔ ${n}`, 30, 115, 'K', { cat: C, sub: 'Lichtwellenleiter', fill: '#d9dce1', model: 'switch', leds: 3, ledY: 12 }));
    for (const n of [6, 12]) add(`lwl spleiss ${n}`, cab(`LWL-Spleißbox ${n} Fasern (Hutschiene)`, n === 6 ? 70 : 110, 100, 'K', { cat: C, sub: 'Lichtwellenleiter', fill: '#3d424d' }));
    for (const n of [1, 6, 12]) add(`patch ${n}`, cab(`Patchfeld RJ45 ${n}-fach (Hutschiene)`, n === 1 ? 17.5 : n * 15, 60, 'X', { cat: C, sub: 'Verkabelung', fill: '#3d424d', extra: Array.from({ length: n }, (_, i) => ['r', -n * 7.5 + 2 + i * 15, -6, 11, 11, '#16161a']) }));
    for (const n of ['RJ45-Durchgangsklemme', 'Feldbus-Abschlusswiderstand', 'Ethernet-Überspannungsschutz', 'Busverteiler RS485']) add(`netz zub ${n}`, cab(n, 17.5, 70, 'X', { cat: C, sub: 'Verkabelung', din: true, poles: 1, fill: '#d9dce1' }));
  }

  // ------------------------------------------------------------------ Antriebe
  {
    const C = 'Antriebe';
    const fu = (k, n, kw, ph) => { const w = kw <= 0.75 ? 70 : kw <= 2.2 ? 90 : kw <= 7.5 ? 140 : kw <= 22 ? 185 : 275; const h = Math.round(w * 2.1); add(k, cab(n, w, h, 'T', { cat: C, sub: `Frequenzumrichter ${ph}`, fill: '#3a3f47', val: `${de(kw)} kW`, depth: Math.round(w * 1.1), extra: [['b', -w * 0.4, -h * 0.44, w * 0.8, h * 0.15, '#2b2f36'], ['b', -w * 0.32, -h * 0.42, w * 0.64, h * 0.08, '#7fd1a8'], ['t', 0, -h * 0.38, '50.0 Hz', Math.max(3, w * 0.07), 'center', '#0b3b25'], ...Array.from({ length: 6 }, (_, i) => ['b', -w * 0.38, -h * 0.05 + i * h * 0.05, w * 0.76, h * 0.018, '#2b2f36'])] })); };
    for (const kw of [0.25, 0.37, 0.55, 0.75, 1.1, 1.5, 2.2]) fu(`fu1 ${kw}`, `Frequenzumrichter 1~230 V ${de(kw)} kW`, kw, '1-phasig');
    for (const kw of [0.37, 0.55, 0.75, 1.1, 1.5, 2.2, 3, 4, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45]) fu(`fu3 ${kw}`, `Frequenzumrichter 3~400 V ${de(kw)} kW`, kw, '3-phasig');
    for (const kw of [0.1, 0.2, 0.4, 0.75, 1.5, 3, 5]) add(`servo ${kw}`, cab(`Servoverstärker ${de(kw)} kW`, kw <= 0.75 ? 45 : 70, 170, 'T', { cat: C, sub: 'Servo & Schrittmotor', fill: '#2b2f36', leds: 2, ledY: 12, depth: 170, val: `${de(kw)} kW`, extra: [['b', -15, -70, 30, 12, '#7fd1a8']] }));
    for (const n of ['Schrittmotor-Endstufe 2 A', 'Schrittmotor-Endstufe 6 A', 'DC-Motorsteller 24 V 10 A', 'DC-Motorsteller 230 V 2 kW', 'Bremsgleichrichter', 'Bremsmodul', 'Positioniersteuerung 1 Achse']) add(`antrieb ${n}`, cab(n, /2 kW|Positionier/.test(n) ? 70 : 35, 120, 'T', { cat: C, sub: 'Servo & Schrittmotor', fill: '#3a3f47', leds: 2, ledY: 12, depth: 110 }));
    for (const kw of [3, 5.5, 7.5, 11, 15, 22, 30, 45, 55, 75]) add(`sanft ${kw}`, cab(`Sanftanlasser ${de(kw)} kW`, kw <= 15 ? 45 : kw <= 30 ? 55 : 95, kw <= 15 ? 100 : 160, 'T', { cat: C, sub: 'Sanftanlasser', din: kw <= 15, poles: 3, fill: '#e6e9ee', val: `${de(kw)} kW`, depth: 140, extra: [['c', -8, -2, 5, '#ffffff'], ['c', 10, -2, 5, '#ffffff'], ['c', -12, 14, 1.4, '#2ec05a']] }));
    for (const t of ['Netzdrossel', 'Motordrossel', 'EMV-Netzfilter', 'Sinusfilter']) for (const I of [4, 10, 16, 25, 40]) add(`${t} ${I}`, cab(`${t} ${I} A`, t === 'EMV-Netzfilter' ? 45 : 60 + I * 1.2, t === 'EMV-Netzfilter' ? 160 : 70 + I, t === 'EMV-Netzfilter' ? 'Z' : 'R', { cat: C, sub: 'Drosseln & Filter', fill: t === 'EMV-Netzfilter' ? '#c9cdd3' : '#4a505a', val: `${I} A`, depth: 100, extra: t === 'EMV-Netzfilter' ? [] : [['r', -20, -15, 40, 30, '#b87333']] }));
    for (const W of [100, 200, 500, 1000, 2000]) add(`bremswid ${W}`, cab(`Bremswiderstand ${W} W`, W <= 200 ? 40 : 80, W <= 200 ? 200 : 330, 'R', { cat: C, sub: 'Drosseln & Filter', fill: '#9aa0a8', val: `${W} W`, depth: 70, extra: Array.from({ length: 8 }, (_, i) => ['b', -14, -80 + i * 20, 28, 6, '#6c717a']) }));
  }

  // ------------------------------------------------------------------ Messen & Zählen
  {
    const C = 'Messen & Zählen';
    for (const [n, te] of [['Wechselstromzähler 1 TE 32 A', 1], ['Wechselstromzähler 2 TE 45 A', 2], ['Drehstromzähler direkt 65 A', 4], ['Drehstromzähler direkt 80 A', 4], ['Drehstromzähler direkt 100 A', 6], ['Drehstromzähler Wandler …/5 A', 4], ['Drehstromzähler MID mit Modbus', 4], ['Drehstromzähler mit M-Bus', 4], ['Drehstromzähler mit S0-Ausgang', 4], ['Zweirichtungszähler (PV)', 4]]) add(`zaehler ${n}`, cab(`Energiezähler ${n}`, te * 17.5, 90, 'P', { cat: C, sub: 'Energiezähler', din: true, poles: te, window: true, val: n.split(' ').pop() }));
    for (const [n, fn] of [['Amperemeter', 'A'], ['Voltmeter', 'V'], ['Frequenzmeter', 'Hz']]) for (const s of [48, 72, 96]) add(`analog ${n} ${s}`, cab(`${n} analog ${s} × ${s}`, s, s, 'P', { cat: C, sub: 'Schalttafel-Messgeräte (Tür)', mount: 'door', fill: '#16161a', model: 'label', extra: [['b', -s / 2 + 4, -s / 2 + 4, s - 8, s - 8, '#ffffff'], ['a', 0, s * 0.25, s * 0.38, 210, 330], ['l', 0, s * 0.25, s * 0.18, -s * 0.05], ['t', 0, s * 0.12, fn, s * 0.12]] }));
    for (const [n, w, h] of [['Digitalanzeige Spannung', 48, 24], ['Digitalanzeige Strom', 48, 24], ['Prozessanzeige 4–20 mA', 96, 48], ['Temperaturanzeige', 48, 24], ['Netzanalysator', 96, 96], ['Multifunktionsmessgerät', 96, 96]]) add(`digital ${n}`, cab(`${n} ${w} × ${h}`, w, h, 'P', { cat: C, sub: 'Schalttafel-Messgeräte (Tür)', mount: 'door', fill: '#2b2f36', model: 'label', extra: [['b', -w / 2 + 4, -h / 2 + 4, w - 8, h * 0.55, '#1f3d2a'], ['t', 0, -h / 2 + 4 + h * 0.27, '230.0', h * 0.28, 'center', '#7CFC9A']] }));
    for (const [n, s] of [['Temperaturregler', 48], ['Temperaturregler', 96], ['Prozessregler', 48], ['Zähler/Zeitrelais digital', 48], ['Betriebsstundenzähler', 48]]) add(`regler ${n} ${s}`, cab(`${n} ${s} × ${s}`, s, s, 'K', { cat: C, sub: 'Regler & Zähler (Tür)', mount: 'door', fill: '#2b2f36', model: 'label', extra: [['b', -s / 2 + 4, -s / 2 + 4, s - 8, s * 0.4, '#3a0f0f'], ['t', 0, -s / 2 + 4 + s * 0.2, '25.0', s * 0.22, 'center', '#ff5a5a']] }));
    for (const n of ['Betriebsstundenzähler (Hutschiene)', 'Impulszähler (Hutschiene)', 'Messumformer Strom', 'Messumformer Spannung', 'Messumformer Leistung', 'Isolationsmessgerät', 'Differenzstrom-Überwachung (RCM)']) add(`mess din ${n}`, cab(n, /Leistung|RCM|Isolation/.test(n) ? 35 : 17.5, 90, 'P', { cat: C, sub: 'Messumformer', din: true, poles: /Leistung|RCM|Isolation/.test(n) ? 2 : 1, window: true }));
    for (const I of [50, 100, 150, 200, 250, 400, 600, 1000]) add(`wandler ${I}`, cab(`Stromwandler ${I}/5 A`, I <= 250 ? 60 : 80, I <= 250 ? 70 : 90, 'T', { cat: C, sub: 'Stromwandler', fill: '#2b2f36', val: `${I}/5 A`, extra: [['c', 0, -6, 18, '#16161a'], ['c', 0, -6, 13, '#c9ccd2']] }));
  }

  // ------------------------------------------------------------------ Tür: Befehls- & Meldegeräte (⌀22)
  {
    const C = 'Tür: Befehls- & Meldegeräte';
    const btn = (k, n, col, o = {}) => add(k, cab(n, 30, 30, o.p || 'S', { cat: C, sub: o.sub, mount: 'door', fill: '#ffffff', model: o.model || 'dbtn', tcolor: col, val: o.val || '', extra: [['c', 0, 0, 11, '#16161a'], ['c', 0, 0, 8.5, col], ...(o.extra || [])] }));
    const C2 = { grün: '#4caf50', rot: '#e53935', gelb: '#ffd34d', blau: '#1f6fd6', weiß: '#f4f5f7', schwarz: '#2b2f36' };
    for (const [cn, col] of Object.entries(C2)) for (const f of ['flach', 'hoch', 'beleuchtet']) btn(`taster ${cn} ${f}`, `Drucktaster ${cn} ${f} ⌀22`, col, { sub: 'Drucktaster', val: cn });
    for (const [cn, col] of [['rot', C2.rot], ['schwarz', C2.schwarz], ['gelb', C2.gelb]]) btn(`pilz ${cn}`, `Pilzdrucktaster ${cn} ⌀40`, col, { sub: 'Drucktaster', extra: [['c', 0, 0, 13, col]] });
    for (const [cn, col] of Object.entries({ ...C2, orange: '#f08c00', klar: '#e9eef5' })) btn(`leuchtmelder ${cn}`, `Leuchtmelder ${cn} ⌀22 (LED 24 V)`, col, { sub: 'Leuchtmelder', model: 'dlamp', p: 'P', val: cn });
    btn('doppeltaster ein aus', 'Doppeldrucktaster I/0 ⌀22', '#4caf50', { sub: 'Drucktaster', extra: [['b', -8, -1, 16, 9, '#e53935']] });
    btn('doppeltaster leuchte', 'Doppeldrucktaster mit Leuchtmelder', '#4caf50', { sub: 'Drucktaster', extra: [['c', 0, 0, 3, '#ffd34d']] });
    for (const st of ['2 Stellungen rastend', '2 Stellungen tastend', '3 Stellungen rastend', '3 Stellungen tastend']) btn(`wahl sel ${st}`, `Wahlschalter ${st} ⌀22`, '#2b2f36', { sub: 'Wahl- & Schlüsselschalter', extra: [['r', -2.5, -8, 5, 16, '#16161a']] });
    for (const st of ['2 Stellungen', '3 Stellungen']) btn(`schluessel key ${st}`, `Schlüsselschalter ${st} ⌀22`, '#c9ccd2', { sub: 'Wahl- & Schlüsselschalter', extra: [['r', -1, -4, 2, 8, '#2b2f36']] });
    for (const n of ['mit Schutzkragen', 'ohne Kragen', 'beleuchtet', 'Drehentriegelung', 'Zugentriegelung']) add(`nothalt ${n}`, cab(`Not-Halt-Taster ⌀22 ${n}`, 44, 44, 'S', { cat: C, sub: 'Not-Halt', mount: 'door', fill: '#ffd34d', model: 'estop', extra: [['c', 0, 0, 18, '#e53935']] }));
    for (const n of ['Gelbes Schild ⌀60', 'Gelbes Schild ⌀90 NOT-HALT']) add(`nothalt schild ${n}`, cab(`Not-Halt-Schild ${n}`, /90/.test(n) ? 90 : 60, /90/.test(n) ? 90 : 60, 'S', { cat: C, sub: 'Not-Halt', mount: 'door', fill: '#ffd34d', model: 'label' }));
    btn('poti 1k', 'Potentiometer 1 kΩ ⌀22', '#3d424d', { p: 'R', sub: 'Sonstige', extra: [['l', 0, 0, 0, -8]] });
    btn('poti 10k', 'Potentiometer 10 kΩ ⌀22', '#3d424d', { p: 'R', sub: 'Sonstige', extra: [['l', 0, 0, 0, -8]] });
    for (const n of ['2 Richtungen', '4 Richtungen']) btn(`joystick ${n}`, `Kreuzschalter (Joystick) ${n}`, '#2b2f36', { sub: 'Sonstige', extra: [['c', 0, 0, 3, '#16161a']] });
    for (const n of ['Dauerton', 'Intervallton', 'Hupe 24 V']) btn(`summer buzzer ${n}`, `Summer ${n} ⌀22`, '#3d424d', { p: 'P', sub: 'Sonstige', extra: [-4, 0, 4].map((x) => ['c', x, 0, 1, '#9aa0a8']) });
    btn('blindstopfen', 'Blindstopfen ⌀22', '#c9ccd2', { sub: 'Sonstige' });
    for (const [w, h] of [[27, 18], [30, 10], [50, 15], [60, 30], [90, 30]]) add(`tuerschild ${w}x${h}`, cab(`Bezeichnungsschild Tür ${w} × ${h} mm`, w, h, 'A', { cat: C, sub: 'Schilder', mount: 'door', fill: '#ffffff', model: 'label', noLabel: true }));
    for (const [w, h] of [[200, 150], [300, 250], [400, 300]]) add(`sichtfenster ${w}`, cab(`Sichtfenster ${w} × ${h} mm`, w, h, 'A', { cat: C, sub: 'Türausbau', mount: 'door', fill: '#cfe1f0', noLabel: true }));
    for (const n of ['Service-Steckdose Schutzkontakt', 'Service-Schnittstelle RJ45 + USB', 'Service-Schnittstelle RJ45 + Steckdose']) add(`service ${n}`, cab(n, 70, 105, 'X', { cat: C, sub: 'Türausbau', mount: 'door', fill: '#3d424d', extra: [['r', -25, -40, 50, 50, '#2b2f36'], ['c', 0, 30, 10, '#6c717a']] }));
    for (const n of ['Hauptschalter Tür 25 A', 'Hauptschalter Tür 63 A', 'Hauptschalter Tür 125 A', 'Not-Aus-Hauptschalter rot/gelb', 'Reparaturschalter grau/schwarz']) add(`hauptschalter ${n}`, cab(n, /125/.test(n) ? 90 : 64, /125/.test(n) ? 90 : 64, 'Q', { cat: C, sub: 'Hauptschalter', mount: 'door', fill: /grau/.test(n) ? '#9aa0a8' : '#ffd34d', model: 'mainsw', extra: [['r', -6, -24, 12, 48, /grau/.test(n) ? '#2b2f36' : '#e53935']] }));
  }

  // ------------------------------------------------------------------ Klima & Licht
  {
    const C = 'Klima & Licht';
    for (const s of [92, 120, 150, 204, 255, 323]) for (const u of ['24 V DC', '230 V AC']) add(`filterluefter ${s} ${u}`, cab(`Filterlüfter ${s} × ${s} mm ${u}`, s, s, 'M', { cat: C, sub: 'Lüfter & Filter', mount: 'door', fill: '#d9dce1', model: 'fan', val: u, extra: [['c', 0, 0, s * 0.37, '#ffffff'], ...[-0.25, -0.12, 0, 0.12, 0.25].map((y) => ['l', -s * 0.37, y * s, s * 0.37, y * s])] }));
    for (const s of [92, 120, 150, 204, 255, 323]) add(`austrittsfilter ${s}`, cab(`Austrittsfilter ${s} × ${s} mm`, s, s, 'M', { cat: C, sub: 'Lüfter & Filter', mount: 'door', fill: '#d9dce1', model: 'fan', extra: [-0.25, -0.12, 0, 0.12, 0.25].map((y) => ['l', -s * 0.37, y * s, s * 0.37, y * s]) }));
    for (const W of [10, 20, 50, 100, 150, 200, 400]) add(`heizung ${W}`, cab(`Schaltschrankheizung ${W} W`, W <= 20 ? 40 : 60, W <= 20 ? 80 : W <= 100 ? 110 : 160, 'E', { cat: C, sub: 'Heizen & Regeln', fill: '#3d424d', val: `${W} W`, depth: 60, extra: Array.from({ length: 5 }, (_, i) => ['b', -16, -30 + i * 12, 32, 6, '#555b65']) }));
    for (const W of [250, 400]) add(`heizluefter ${W}`, cab(`Heizlüfter ${W} W`, 90, 150, 'E', { cat: C, sub: 'Heizen & Regeln', fill: '#3d424d', val: `${W} W`, depth: 110, extra: [['c', 0, -20, 30, '#2b2f36']] }));
    for (const n of ['Thermostat Öffner (Heizen)', 'Thermostat Schließer (Kühlen)', 'Doppelthermostat', 'Hygrostat', 'Hygrotherm (Temperatur + Feuchte)', 'Elektronischer Klimaregler']) add(`klima ${n}`, cab(n, /Doppel|Hygrotherm|Klima/.test(n) ? 50 : 35, 90, 'B', { cat: C, sub: 'Heizen & Regeln', din: true, poles: 2, fill: '#f2f3f5', extra: [['c', 0, 0, 10, /Öffner/.test(n) ? '#e53935' : /Schließer/.test(n) ? '#1f6fd6' : '#9aa0a8'], ['c', 0, 0, 7, '#ffffff']] }));
    for (const W of [300, 500, 1000, 1500, 2000]) add(`kuehlgeraet ${W}`, cab(`Kühlgerät ${W} W (Wand-/Türanbau)`, W <= 500 ? 280 : 400, W <= 500 ? 550 : 950, 'E', { cat: C, sub: 'Kühlen', mount: 'door', fill: '#d9dce1', model: 'fan', val: `${W} W`, extra: [['b', -100, -200, 200, 120, '#c9ccd2'], ['b', -100, 50, 200, 120, '#c9ccd2']] }));
    add('waermetauscher luft wasser', cab('Luft/Wasser-Wärmetauscher 1 kW', 400, 900, 'E', { cat: C, sub: 'Kühlen', mount: 'door', fill: '#d9dce1', model: 'fan' }));
    for (const L of [150, 300, 450, 600, 900]) for (const u of ['230 V', '24 V']) add(`leuchte ${L} ${u}`, cab(`LED-Schrankleuchte ${L} mm ${u}`, L, 30, 'E', { cat: C, sub: 'Schrankbeleuchtung', fill: '#f6f7f9', val: u, depth: 35, extra: [['b', -L / 2 + 10, -9, L - 20, 18, '#fffbe8']] }));
    for (const n of ['Türpositionsschalter', 'Leuchte mit Bewegungsmelder', 'Leuchte mit Steckdose']) add(`licht zub ${n}`, cab(n, /Steckdose/.test(n) ? 120 : 40, 40, 'S', { cat: C, sub: 'Schrankbeleuchtung', fill: '#f6f7f9' }));
  }

  // ------------------------------------------------------------------ Verteilung & Schienen
  {
    const C = 'Verteilung & Schienen';
    for (const [p, n] of [['1', '1-polig'], ['1N', '1+N'], ['3', '3-polig'], ['3N', '3+N']]) for (const te of [12, 57]) add(`kamm ${p} ${te}`, cab(`Phasenschiene (Kammschiene) ${n} ${te} TE`, te * 17.5, 12, 'W', { cat: C, sub: 'Phasenschienen', fill: '#e8b84a', overlay: true, flat: true, noLabel: true, depth: 75 }));
    for (const [n, w] of [['12 × 5 mm', 12], ['20 × 5 mm', 20], ['30 × 10 mm', 30]]) for (const L of [300, 600]) add(`cu ${n} ${L}`, cab(`Kupfer-Sammelschiene ${n}, ${L} mm`, L, w, 'W', { cat: C, sub: 'Sammelschienen 60 mm', fill: '#d08a4a', flat: true, depth: 40, noLabel: true }));
    for (const p of [3, 4]) add(`ss halter ${p}`, cab(`Sammelschienenhalter 60 mm ${p}-polig`, 40, p === 3 ? 150 : 210, 'W', { cat: C, sub: 'Sammelschienen 60 mm', fill: '#2b2f36', depth: 40 }));
    for (const I of [16, 25, 32, 63, 125]) add(`ss adapter ${I}`, cab(`Sammelschienen-Geräteadapter ${I} A`, 45, 200, 'W', { cat: C, sub: 'Sammelschienen 60 mm', fill: '#3d424d', val: `${I} A`, depth: 60 }));
    for (const [n, col] of [['N', '#3e7bd6'], ['PE', '#2e9e47']]) for (const k of [6, 12, 18, 24]) add(`schiene ${n} ${k}`, cab(`${n}-Klemmschiene ${k} Anschlüsse`, k * 9 + 20, 20, 'X', { cat: C, sub: 'N-/PE-Schienen', fill: col, val: n, depth: 35, extra: Array.from({ length: k }, (_, i) => ['c', -k * 4.5 + 4.5 + i * 9, 0, 3, '#c9ccd2']) }));
    for (const n of ['N/PE-Hauptklemme 35 mm²', 'N/PE-Hauptklemme 95 mm²', 'Hauptleitungsabzweigklemme 25 mm²', 'Hauptleitungsabzweigklemme 50 mm²']) add(`haupt ${n}`, cab(n, 45, 70, 'X', { cat: C, sub: 'Verteilerblöcke', din: true, poles: 2, fill: '#d9dce1' }));
    for (const [n, w] of [['Potentialverteiler 1-polig 7 Anschl.', 22.5], ['Potentialverteiler 2 × 7', 45], ['Potentialverteiler 4 × 7', 90], ['Verteilerblock 4-polig 80 A', 70], ['Verteilerblock 4-polig 125 A', 90], ['Verteilerblock 1-polig 160 A', 35]]) add(`verteiler ${n}`, cab(n, w, 70, 'X', { cat: C, sub: 'Verteilerblöcke', din: true, poles: Math.round(w / 22.5), fill: '#e9ecf1' }));
    for (const L of [300, 500, 1000]) add(`erdschiene ${L}`, cab(`Erdungsschiene ${L} mm`, L, 15, 'X', { cat: C, sub: 'Erden & Schirmen', fill: '#2e9e47', flat: true, depth: 30, extra: Array.from({ length: Math.floor(L / 25) }, (_, i) => ['c', -L / 2 + 12.5 + i * 25, 0, 2.5, '#f2d43a']) }));
    for (const L of [300, 500, 1000]) add(`schirmschiene ${L}`, cab(`Schirmsammelschiene 10 × 3 mm, ${L} mm`, L, 10, 'X', { cat: C, sub: 'Erden & Schirmen', fill: '#c9ccd2', flat: true, depth: 50, noLabel: true }));
    for (const d of ['3–8', '4–13', '10–20', '15–32']) add(`schirmklemme ${d}`, cab(`Schirmanschlussklemme ⌀ ${d} mm`, 14, 18, 'X', { cat: C, sub: 'Erden & Schirmen', fill: '#9aa0a8', overlay: true, flat: true, noLabel: true, depth: 60 }));
  }

  // ------------------------------------------------------------------ Außen: Einführung & Stecker
  {
    const C = 'Außen: Einführung & Stecker';
    for (const m of [12, 16, 20, 25, 32, 40, 50, 63]) for (const [t, col] of [['Kunststoff', '#3d424d'], ['Messing vernickelt', '#b9bec6'], ['EMV', '#c9ccd2']]) add(`kv m${m} ${t}`, cab(`Kabelverschraubung M${m} ${t}`, m + 8, m + 8, 'X', { cat: C, sub: 'Kabelverschraubungen', mount: 'bottom', fill: col, model: 'gland', noLabel: true, extra: [['c', 0, 0, m * 0.45, '#5a6068'], ['c', 0, 0, m * 0.2, '#1d1d1f']] }));
    for (const m of [12, 16, 20, 25, 32, 40]) add(`stopfen m${m}`, cab(`Blindstopfen M${m}`, m + 6, m + 6, 'X', { cat: C, sub: 'Kabelverschraubungen', mount: 'bottom', fill: '#3d424d', model: 'gland', noLabel: true }));
    for (const n of ['Kabeleinführungsplatte 24 Kabel', 'Kabeleinführungsleiste geteilt', 'Kabeldurchführung Membran 10 ×']) add(`einf ${n}`, cab(n, /Leiste/.test(n) ? 160 : 120, 45, 'X', { cat: C, sub: 'Kabeleinführung', mount: 'bottom', fill: '#3d424d', extra: Array.from({ length: 6 }, (_, i) => ['c', -50 + i * 20, 0, 6, '#16161a']) }));
    for (const p of [6, 10, 16, 24, 32, 48]) add(`stecker ${p}`, cab(`Industriesteckverbinder ${p}-polig (Anbaugehäuse)`, p <= 10 ? 50 : p <= 24 ? 60 : 80, p <= 10 ? 70 : p <= 24 ? 95 : 125, 'X', { cat: C, sub: 'Steckverbinder', mount: 'right', fill: '#9aa0a8', model: 'harting', val: `${p}-pol.` }));
    for (const n of ['M8 4-polig', 'M12 4-polig', 'M12 8-polig', 'M12 Ethernet D-codiert', 'M23 12-polig', 'RJ45 Durchführung', 'USB-Durchführung', 'SUB-D 9 Durchführung']) add(`rund ${n}`, cab(`Einbaubuchse ${n}`, /M23|RJ45|USB|SUB/.test(n) ? 30 : 20, /M23|RJ45|USB|SUB/.test(n) ? 30 : 20, 'X', { cat: C, sub: 'Steckverbinder', mount: 'right', fill: '#c9ccd2', model: 'gland', noLabel: true }));
    for (const [n, col, w, h] of [['CEE 16 A 3-pol. 230 V', '#1f6fd6', 70, 85], ['CEE 16 A 5-pol. 400 V', '#d62828', 75, 90], ['CEE 32 A 5-pol. 400 V', '#d62828', 90, 105], ['CEE 63 A 5-pol. 400 V', '#d62828', 115, 140], ['CEE 16 A 4-pol. 400 V', '#d62828', 75, 90], ['CEE 32 A 3-pol. 230 V', '#1f6fd6', 85, 100]]) for (const t of ['Steckdose', 'Stecker (Einspeisung)']) add(`cee ${n} ${t}`, cab(`Anbau-${t} ${n}`, w, h, 'X', { cat: C, sub: 'CEE & Schutzkontakt', mount: 'right', fill: col, model: 'cee', val: n.split(' ').slice(1, 3).join(' '), extra: [['c', 0, 6, w * 0.35, t === 'Steckdose' ? '#b71c1c' : '#7f1010']] }));
    for (const n of ['Schutzkontakt-Steckdose grau', 'Schutzkontakt-Steckdose rot (USV)', 'Schutzkontakt-Steckdose mit FI']) add(`schuko ${n}`, cab(`Anbau-${n}`, 70, 70, 'X', { cat: C, sub: 'CEE & Schutzkontakt', mount: 'right', fill: /rot/.test(n) ? '#d62828' : '#8a8f98', model: 'schuko' }));
    for (const st of [1, 2, 3, 4, 5]) add(`signalsaeule ${st}`, cab(`Signalsäule ${st}-stufig`, 40, 40, 'P', { cat: C, sub: 'Signalgeräte', mount: 'top', fill: '#3d424d', model: 'tower', extra: [['c', 0, 0, 17, '#e53935'], ['c', 0, 0, 12, '#ffd34d'], ['c', 0, 0, 7, '#4caf50']] }));
    for (const n of ['Blitzleuchte orange', 'Blitzleuchte rot', 'Rundumleuchte gelb', 'Hupe 105 dB', 'Sirene mit Blitz']) add(`signal ${n}`, cab(n, 60, 60, 'P', { cat: C, sub: 'Signalgeräte', mount: 'top', fill: '#3d424d', model: 'tower', extra: [['c', 0, 0, 22, /rot|Sirene/.test(n) ? '#e53935' : /gelb/.test(n) ? '#ffd34d' : '#f08c00']] }));
    for (const n of ['Antenne 4G/5G', 'Antenne WLAN', 'Antenne GPS']) add(`antenne ${n}`, cab(n, 40, 40, 'A', { cat: C, sub: 'Signalgeräte', mount: 'top', fill: '#2b2f36', model: 'gland' }));
    for (const s of [120, 150, 204, 255]) add(`dachluefter ${s}`, cab(`Dachlüfter ${s} mm`, s * 1.6, s * 1.6, 'M', { cat: C, sub: 'Lüfter außen', mount: 'top', fill: '#d9dce1', model: 'fan' }));
  }
  return S;
}
