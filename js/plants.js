// Beispielanlagen für den Anlagenplan – fertig angeordnet, sofort in 3D simulierbar.
// Koordinaten in Millimetern (Hallenboden); beim Einfügen in den Planmaßstab umgerechnet.

const L = (type, ref, x, y, rot = 0) => ({ type, ref, x, y, rot });

export const PLANTS = [
  {
    id: 'sort', name: 'Sortierlinie mit Kameraprüfung',
    desc: 'Zuführung → Stopper vereinzelt → Kamera prüft → Abschieber schleust Ausschuss über ein Seitenband aus.',
    parts: [
      L('pl_source', '', 2000, 2500), L('pl_conv_roll3', '-M1', 3900, 2500), L('pl_stopper', '-Y2', 2900, 2500), L('pl_camera', '-B1', 3700, 2500),
      L('pl_pusher', '-Y1', 4600, 2000, 1), L('pl_conv_roll', '-M3', 4600, 3800, 1), L('pl_bin', '', 4600, 5400),
      L('pl_conv_roll', '-M2', 6400, 2500), L('pl_bin', '', 7900, 2500),
      L('pl_tower', '-P1', 3700, 1600), L('pl_panel', '-S1', 2300, 4300), L('pl_estop', '-S2', 3300, 4300),
    ],
  },
  {
    id: 'turn', name: 'Drehtisch-Linie (90° umsetzen)',
    desc: 'Rollenförderer → Drehtisch dreht das Teil um 90° → Förderer → Behälter.',
    parts: [
      L('pl_source', '', 2000, 2500), L('pl_conv_roll3', '-M1', 3900, 2500), L('pl_turntable', '-M5', 5800, 2500),
      L('pl_conv_roll', '-M2', 5800, 3900, 1), L('pl_bin', '', 5800, 5500), L('pl_barrier', '-B1', 4900, 2500, 1),
    ],
  },
  {
    id: 'chute', name: 'Gurtband mit Rutsche',
    desc: 'Teile laufen über ein Gurtband, gleiten die Rutsche hinunter (Hangabtrieb, Reibung) und landen im Behälter.',
    parts: [
      L('pl_source', '', 2000, 2500), L('pl_conv_belt', '-M1', 3400, 2500), L('pl_chute', '', 5000, 2500), L('pl_bin', '', 6000, 2500),
      L('pl_prox', '-B2', 4200, 2150),
    ],
  },
  {
    id: 'robot', name: 'Roboterzelle mit Bearbeitung',
    desc: 'Band → Lichtschranke → Roboter legt in die Station, danach auf das Rückband zur Palette. Schutzzaun, Tür und Lichtgitter.',
    parts: [
      L('pl_source', '', 2000, 3000), L('pl_conv_belt', '-M1', 3400, 3000), L('pl_conv_roll', '-M2', 5400, 3000), L('pl_barrier', '-B1', 6000, 3000, 1),
      L('pl_robot', '-R1', 7000, 4100), L('pl_station', '-A2', 8400, 4100), L('pl_conv_roll3', '-M3', 6250, 5250, 2), L('pl_pallet', '', 4250, 5250),
      L('pl_robot_ctrl', '-A3', 8750, 5500), L('pl_cabinet', '-A1', 3000, 6500), L('pl_panel', '-S10', 4000, 6250), L('pl_tower', '-P5', 7500, 2750),
      L('pl_fence2', '', 7500, 2250), L('pl_fence2', '', 9500, 3250, 1), L('pl_gate', '-B5', 9500, 4750, 1), L('pl_fence2', '', 8500, 6250), L('pl_curtain', '-B6', 6500, 6250),
    ],
  },
];
