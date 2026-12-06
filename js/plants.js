// Beispielanlagen für den Anlagenplan – fertig angeordnet, sofort in 3D simulierbar.
// Koordinaten in Millimetern (Hallenboden); beim Einfügen in den Planmaßstab umgerechnet.

const L = (type, ref, x, y, rot = 0, val = '') => ({ type, ref, x, y, rot, val });

export const PLANTS = [
  {
    id: 'sort', name: 'Sortierlinie mit Kameraprüfung',
    desc: 'Zuführung → Stopper vereinzelt → Kamera prüft → Abschieber schleust Ausschuss über ein Seitenband aus, Gutteile bekommen ein Etikett.',
    parts: [
      L('pl_source', '', 2000, 2500), L('pl_conv_roll3', '-M1', 3900, 2500), L('pl_stopper', '-Y2', 2900, 2500), L('pl_camera', '-B1', 3700, 2500), L('pl_labeler', '-M4', 5150, 2500),
      L('pl_pusher', '-Y1', 4600, 2000, 1), L('pl_conv_roll', '-M3', 4600, 3800, 1), L('pl_bin', '', 4600, 5400),
      L('pl_conv_roll', '-M2', 6400, 2500), L('pl_bin', '', 7900, 2500),
      L('pl_tower', '-P1', 3700, 1600), L('pl_panel', '-S1', 2300, 4300), L('pl_estop', '-S2', 3300, 4300),
    ],
  },
  {
    id: 'turn', name: 'Drehtisch-Linie (90° umsetzen)',
    desc: 'Rollenförderer → Drehtisch dreht das Teil um 90° → Förderer → Behälter.',
    parts: [
      L('pl_source', '', 2000, 2500), L('pl_estop', '-S9', 1100, 2500), L('pl_conv_roll3', '-M1', 3900, 2500), L('pl_turntable', '-M5', 5800, 2500),
      L('pl_conv_roll', '-M2', 5800, 3900, 1), L('pl_bin', '', 5800, 5500), L('pl_barrier', '-B1', 4900, 2500, 1),
    ],
  },
  {
    id: 'gantry', name: 'Portal-Umsetzer zwischen zwei Bändern',
    desc: 'Band 1 staut am Ende → der Portal-Umsetzer greift das Teil, hebt es an, fährt quer hinüber und setzt es auf Band 2 ab → Behälter.',
    parts: [
      L('pl_source', '', 2000, 2500), L('pl_estop', '-S9', 1100, 2500), L('pl_conv_roll3', '-M1', 3900, 2500), L('pl_gantry', '-M3', 5100, 3400, 1),
      L('pl_conv_roll3', '-M2', 6400, 4300), L('pl_bin', '', 8400, 4300), L('pl_tower', '-P1', 5700, 1900),
    ],
  },
  {
    id: 'scale', name: 'Kontrollwaage mit Ausschleusung',
    desc: 'Teile werden im Durchlauf gewogen (Anzeige schwingt gedämpft ein). Gewicht außerhalb 470–530 g → Abschieber schleust aus.',
    parts: [
      L('pl_source', '', 2000, 2500), L('pl_estop', '-S9', 1100, 2500), L('pl_conv_roll3', '-M1', 3900, 2500), L('pl_scale', '-B3', 3300, 2500),
      L('pl_pusher', '-Y1', 4600, 2000, 1), L('pl_conv_roll', '-M3', 4600, 3800, 1), L('pl_bin', '', 4600, 5400),
      L('pl_conv_roll', '-M2', 6400, 2500), L('pl_bin', '', 7900, 2500),
    ],
  },
  {
    id: 'divert', name: 'Verteilweiche auf zwei Linien',
    desc: 'Die Schwenkklappe lenkt jedes zweite Teil schräg auf das Abzweigband; die anderen laufen geradeaus weiter. Mit Kamera/Waage in der Linie schleust sie stattdessen den Ausschuss aus.',
    parts: [
      L('pl_source', '', 2000, 2500), L('pl_estop', '-S9', 1100, 2500), L('pl_conv_roll3', '-M1', 3900, 2500), L('pl_diverter', '-M4', 4600, 2500),
      L('pl_conv_roll', '-M3', 4900, 3800, 1), L('pl_bin', '', 4900, 5400), L('pl_conv_roll', '-M2', 6400, 2500), L('pl_bin', '', 7900, 2500),
    ],
  },
  {
    id: 'paint', name: 'Lackierlinie mit Trocknungsstrecke',
    desc: 'Teile laufen durch die Lackierkabine (Düsen sprühen nur, wenn ein Teil im Tunnel ist), dann über eine lange Strecke zum Abtrocknen in den Behälter. Farbe im Plan unter „Wert“ der Kabine.',
    parts: [
      L('pl_source', '', 2000, 2500), L('pl_estop', '-S9', 1100, 2500), L('pl_conv_roll3', '-M1', 3900, 2500), L('pl_painter', '-M6', 4300, 2500, 0, 'blau'), L('pl_conv_roll3', '-M2', 6900, 2500), L('pl_bin', '', 8900, 2500),
      L('pl_barrier', '-B1', 3300, 2500, 1), L('pl_tower', '-P1', 4300, 1700),
    ],
  },
  {
    id: 'full', name: 'Komplette Fertigungslinie',
    desc: 'Vereinzeln → Bohren → Lackieren → Kamera prüft → Weiche schleust Ausschuss aus → Etikett → Behälter. Mit Signalsäule, Pult, Not-Halt und Schaltschrank – alles verknüpft.',
    parts: [
      L('pl_source', '', 2000, 2500), L('pl_conv_roll3', '-M1', 3900, 2500), L('pl_stopper', '-Y1', 2800, 2500), L('pl_drill', '-M5', 3500, 2500), L('pl_painter', '-M6', 4750, 2500, 0, 'rot'),
      L('pl_conv_roll3', '-M2', 6900, 2500), L('pl_camera', '-B1', 5900, 2500), L('pl_diverter', '-M4', 6600, 2500), L('pl_conv_roll', '-M3', 6900, 3800, 1), L('pl_bin', '', 6900, 5400),
      L('pl_labeler', '-M7', 7900, 2500), L('pl_conv_roll', '-M8', 9400, 2500), L('pl_bin', '', 10900, 2500),
      L('pl_tower', '-P1', 5900, 1600), L('pl_panel', '-S1', 3000, 4300), L('pl_estop', '-S2', 4000, 4300), L('pl_cabinet', '-A1', 2600, 5600),
    ],
  },
  {
    id: 'color', name: 'Farbsortierung mit Farbsensor',
    desc: 'Der Farbsensor erkennt die Farbe jedes Teils; die Weiche schleust alle roten Teile auf das Abzweigband, die übrigen laufen geradeaus. Gesuchte Farbe im Plan unter „Wert“ des Sensors ändern.',
    parts: [
      L('pl_source', '', 2000, 2500), L('pl_estop', '-S9', 1100, 2500), L('pl_conv_roll3', '-M1', 3900, 2500), L('pl_colorsens', '-B4', 3500, 2500, 0, 'rot'), L('pl_diverter', '-M4', 4600, 2500),
      L('pl_conv_roll', '-M3', 4900, 3800, 1), L('pl_bin', '', 4900, 5400), L('pl_conv_roll', '-M2', 6400, 2500), L('pl_bin', '', 7900, 2500),
    ],
  },
  {
    id: 'oven', name: 'Härterei: Durchlaufofen mit Abkühlstrecke',
    desc: 'Der Ofen heizt auf 860 °C; die Teile erwärmen sich im Durchlauf (Newton’sches Gesetz), glühen sichtbar und kühlen auf der langen Strecke ab. Teil antippen zeigt seine Temperatur.',
    parts: [
      L('pl_source', '', 2000, 2500), L('pl_estop', '-S9', 1100, 2500), L('pl_conv_roll3', '-M1', 3900, 2500), L('pl_oven', '-E1', 4400, 2500), L('pl_conv_roll3', '-M2', 6900, 2500), L('pl_conv_roll', '-M3', 9400, 2500), L('pl_bin', '', 10900, 2500),
      L('pl_tower', '-P1', 4400, 1600),
    ],
  },
  {
    id: 'pack', name: 'Schweißen und Verpacken',
    desc: 'Zuerst fährt der Schweißbrenner die Naht ab (Funkenflug, Lichtbogen), dann hält die Verpackungsstation jedes Teil kurz an, der Greifer holt einen Karton aus dem Magazin und stülpt ihn über das Teil. Verpackte Teile laufen in den Behälter.',
    parts: [
      L('pl_source', '', 2000, 2500), L('pl_estop', '-S9', 1100, 2500), L('pl_conv_roll3', '-M1', 3900, 2500), L('pl_welder', '-M10', 3100, 2500), L('pl_packer', '-M9', 4500, 2500), L('pl_conv_roll', '-M2', 6400, 2500), L('pl_bin', '', 7900, 2500),
      L('pl_tower', '-P1', 4500, 1600),
    ],
  },
  {
    id: 'store', name: 'Hochregallager mit Regalbediengerät',
    desc: 'Teile laufen auf den Übergabeplatz, das Regalbediengerät nimmt sie mit der Teleskopgabel auf und lagert sie Fach für Fach ein – links und rechts der Gasse, Ebene für Ebene.',
    parts: [
      L('pl_source', '', 2000, 2500), L('pl_estop', '-S9', 1100, 2500), L('pl_conv_roll3', '-M1', 3900, 2500), L('pl_conv_roll', '-M2', 6400, 2500), L('pl_rack', '-U1', 8680, 2500),
      L('pl_tower', '-P1', 6400, 1700),
    ],
  },
  {
    id: 'agv', name: 'FTS: Fahrerloses Transportfahrzeug',
    desc: 'Das FTS übernimmt jedes Teil am Bandende, fährt mit Anfahr- und Bremsrampe (0,6 m/s²) zur Abgabe und schiebt es mit seinen Rollen auf das nächste Band. Not-Halt bremst sofort, das Schutzfeld wird rot.',
    parts: [
      L('pl_source', '', 2000, 2500), L('pl_conv_roll3', '-M1', 3900, 2500), L('pl_agv', '-T1', 7480, 2500), L('pl_conv_roll', '-M2', 10480, 2500), L('pl_bin', '', 11960, 2500),
      L('pl_estop', '-S2', 6200, 3800),
    ],
  },
  {
    id: 'buffer', name: 'Pufferstrecke (Schwerkraft-Rollenbahn)',
    desc: 'Angetriebenes Band übergibt auf eine geneigte Rollenbahn ohne Antrieb: Teile rollen durch die Hangabtriebskraft (minus Rollwiderstand) und stauen sich am Endanschlag.',
    parts: [
      L('pl_source', '', 2000, 2500), L('pl_estop', '-S9', 1100, 2500), L('pl_conv_roll3', '-M1', 3900, 2500), L('pl_conv_grav', '', 6900, 2500), L('pl_tower', '-P1', 6900, 1900),
    ],
  },
  {
    id: 'chute', name: 'Gurtband mit Rutsche',
    desc: 'Quader und Zylinder (Zuführung „gemischt“) laufen mit 0,5 m/s über ein Gurtband, gleiten die Rutsche hinunter (Hangabtrieb, Reibung) und landen im Behälter.',
    parts: [
      L('pl_source', '', 2000, 2500, 0, 'gemischt'), L('pl_estop', '-S9', 1100, 2500), L('pl_conv_belt', '-M1', 3400, 2500, 0, '0,5 m/s'), L('pl_chute', '', 5000, 2500), L('pl_bin', '', 6000, 2500),
      L('pl_prox', '-B2', 4200, 2150),
    ],
  },
  {
    id: 'robot', name: 'Roboterzelle mit Bearbeitung',
    desc: 'Band → Lichtschranke → Roboter legt in die Station, danach auf das Rückband zur Palette. Schutzzaun, Tür und Lichtgitter.',
    parts: [
      L('pl_source', '', 2000, 3000), L('pl_estop', '-S9', 1100, 3000), L('pl_conv_belt', '-M1', 3400, 3000), L('pl_conv_roll', '-M2', 5400, 3000), L('pl_barrier', '-B1', 6000, 3000, 1),
      L('pl_robot', '-R1', 7000, 4100), L('pl_station', '-A2', 8400, 4100), L('pl_conv_roll3', '-M3', 6250, 5250, 2), L('pl_pallet', '', 4250, 5250),
      L('pl_robot_ctrl', '-A3', 8750, 5500), L('pl_cabinet', '-A1', 3000, 6500), L('pl_panel', '-S10', 4000, 6250), L('pl_tower', '-P5', 7500, 2750),
      L('pl_fence2', '', 7500, 2250), L('pl_fence2', '', 9500, 3250, 1), L('pl_gate', '-B5', 9500, 4750, 1), L('pl_fence2', '', 8500, 6250), L('pl_curtain', '-B6', 6500, 6250),
    ],
  },
];

/**
 * Stromlaufplan aus einem Anlagenplan erzeugen: je Fördermotor Motorschutzschalter + Schütz,
 * Steuerstromkreis mit Not-Halt, Schutztür, AUS/EIN (Selbsthaltung -K1) und je ein Schütz pro Motor,
 * Sensoren als Positionsschalter mit Meldeleuchte. Gleiche BMK → in der 3D-Simulation automatisch gekoppelt.
 */
export async function plantToSchematic(parts, getSym) {
  // Ergebnis: Blätter + die vergebenen Bedien-BMK (für den Hinweis)
  const { builder } = await import('./circuits.js');
  const fam = (p) => getSym(p.type)?.model;
  const refs = (list) => [...new Set(list.map((p) => (p.ref || '').trim()).filter(Boolean))];
  const motors = refs(parts.filter((p) => ['conv', 'belt', 'curve'].includes(fam(p)) && p.type !== 'pl_conv_grav')).sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
  const estops = refs(parts.filter((p) => fam(p) === 'estop'));
  const gates = refs(parts.filter((p) => fam(p) === 'gate'));
  const sensors = parts.filter((p) => ['barrier', 'curtain', 'prox', 'limit', 'camera', 'colorsens'].includes(fam(p)) && (p.ref || '').trim());
  const sheets = [];
  const PER = 7;
  // freie BMK vergeben (die Anlage nutzt z. B. -S1 schon für das Pult)
  const used = new Set(parts.map((p) => (p.ref || '').trim()).filter(Boolean));
  const free = (pre, from = 1) => { let n = from; while (used.has(`-${pre}${n}`)) n++; used.add(`-${pre}${n}`); return `-${pre}${n}`; };
  const X1 = free('X'), F1 = free('F'), S0 = estops.length ? null : free('S'), SA = free('S'), SE = free('S'), K1 = free('K'), P1 = free('P');
  const qm = motors.map(() => [free('Q', 11), null]); qm.forEach((q) => { q[1] = free('Q', 21); });
  // Hauptstromkreise
  for (let s = 0; s * PER < Math.max(1, motors.length); s++) {
    const b = builder(), chunk = motors.slice(s * PER, s * PER + PER);
    b.T(15, 15, 'Hauptstromkreis – Fördermotoren 400 V');
    chunk.forEach((m, i) => {
      // Abgang: Motorschutz → Schütz → Klemmen -X1 (Feldgrenze) → Motor
      const n = s * PER + i, x = 45 + i * 45, y0 = 30;
      const Q = b.P('mpcb', qm[n][0], x, y0 + 10, '6–10 A'); b.at(Q, '1', 'L1'); b.at(Q, '3', 'L2'); b.at(Q, '5', 'L3');
      b.P('main3', qm[n][1], x, y0 + 45);
      for (const dx of [-5, 0, 5]) b.W(x + dx, y0 + 20, x + dx, y0 + 35);
      [-5, 0, 5].forEach((dx, j) => { const t = b.P('terminal', X1, x + dx, y0 + 75, String(n * 3 + j + 1)); if (j) t.noLabel = true; b.W(x + dx, y0 + 55, x + dx, y0 + 70); b.W(x + dx, y0 + 80, x + dx, y0 + 90); });
      b.P('motor3', m, x, y0 + 100);
    });
    if (!chunk.length) b.T(30, 40, 'Keine Förderer mit BMK (z. B. -M1) im Anlagenplan.', 3);
    sheets.push({ title: `Hauptstromkreis${motors.length > PER ? ' ' + (s + 1) : ''}`, b });
  }
  // Steuerstromkreis
  const b = builder();
  b.T(15, 15, 'Steuerstromkreis 24 V DC – Anlage EIN/AUS');
  const chain = [['fuse', F1, '2 A'], ...(estops.length ? estops : [S0]).map((r) => ['estop', r, 'NOT-HALT']), ...gates.map((r) => ['nc', r, 'Schutztür']),
    ['pb_nc', SA, 'AUS'], { a: ['pb_no', SE, 'EIN'], par: ['no', K1] }, ['coil', K1, 'Anlage EIN']];
  b.path(50, 30, '+24V', chain, '0V', chain.length > 6 ? 22 : 26);
  b.path(100, 30, '+24V', [['no', K1], ['lamp', P1, 'grün']], '0V');
  b.T(89, 100, `${P1}: Anlage läuft`, 2.4);
  motors.slice(0, 8).forEach((m, i) => { b.path(130 + i * 30, 30, '+24V', [['no', K1], ['coil', qm[i][1], m]], '0V'); });
  b.T(20, 205, `EIN mit ${SE}, AUS mit ${SA}.${gates.length ? ` Schutztür offen (${gates.join(', ')}) → ${K1} fällt ab, alle Förderer stehen.` : ''} Not-Halt trennt sofort.`, 2.4);
  sheets.push({ title: 'Steuerstromkreis', b });
  // Sensoren
  if (sensors.length) {
    const c = builder();
    c.T(15, 15, 'Sensoren 24 V DC – Meldung je Sensor');
    sensors.slice(0, 10).forEach((p, i) => { c.path(45 + i * 30, 30, '+24V', [['limit', p.ref.trim(), getSym(p.type).name.replace(/\s*\(.*\)$/, '')], ['lamp', free('P', 10 + i + 1), 'gelb']], '0V'); });
    sheets.push({ title: 'Sensoren', b: c });
  }
  sheets.on = SE; sheets.off = SA;
  return sheets;
}
