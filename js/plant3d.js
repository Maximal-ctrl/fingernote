// Anlagenplan in 3D mit Simulation (wie eine Mini-Digitalzwilling-Ansicht):
// Förderer (Rollen/Gurt/Kurve), Roboter, Maschinen, Stationen, Schaltschrank, Bedienpult, Schutzzaun, Lichtgitter,
// Lichtschranken, Abschieber, Paletten, Behälter, Signalsäulen. Teile laufen über die Bänder, der Roboter greift sie,
// Stationen bearbeiten sie. Mit verknüpftem Stromlaufplan: Motoren laufen, wenn ihr Schütz anzieht; Lichtschranken
// melden sich im Stromlaufplan; Taster werden im Bedienfeld gedrückt.
import { el, isDarkUI, snap3D, safeFileName } from './util.js';
import { getSym, partBox, allSymbols, PLANT_CATEGORIES, symIcon } from './schem-symbols.js';
import { FupRuntime, plantIO, openFupEditor, plantAutoFup } from './fup.js';
import * as store from './store.js';
import { toast } from './ui.js';
import { canvasRecorder } from './rec3d.js';

let THREE = null, OrbitControls = null;
async function load() {
  if (THREE) return;
  THREE = await import('../lib/three.module.min.js');
  ({ OrbitControls } = await import('../lib/OrbitControls.js'));
}

const H_CONV = 800; // Förderhöhe (mm)
const GRAV_TILT = 2.5 * Math.PI / 180; // Gefälle der Schwerkraft-Rollenbahn

export async function openPlant3D(sheet, scale, meta = {}) {
  await load();
  const k = 1 / (scale || 50);
  const R = (v) => v / k;
  const nb = meta.nb || {};

  // ------------------------------------------------ Oberfläche
  const root = el('div', { class: 'c3d-root p3d' });
  const stage = el('div', { class: 'c3d-stage' });
  const info = el('span', { class: 'c3d-info' });
  const card = el('div', { class: 'c3d-card glass', hidden: true });
  const side = el('div', { class: 'p3d-side glass' });
  const sigPanel = el('div', { class: 'p3d-sig glass', hidden: true, role: 'status', 'aria-label': 'Signale der Anlage' });
  const kpiPanel = el('div', { class: 'p3d-sig p3d-kpi glass', hidden: true, role: 'status', 'aria-label': 'Kennzahlen der Anlage' });
  const logPanel = el('div', { class: 'p3d-sig p3d-log glass', hidden: true, role: 'log', 'aria-label': 'Meldungen der Anlage' });
  // Kennzahlen: Inhalt wird laufend neu aufgebaut, die Bericht-Taste bleibt stehen (sonst gehen Klicks verloren)
  const kpiBody = el('div');
  kpiPanel.append(kpiBody, el('div', { class: 'p3d-cardbtns' }, el('button', { class: 'ctx-btn', type: 'button', onclick: () => shiftReport() }, '⤓ Schichtbericht (CSV)')));
  const dock = el('div', { class: 'p3d-dock' }, kpiPanel, logPanel, sigPanel);
  const ctrl = el('div', { class: 'p3d-ctrl glass', hidden: true });
  const btn = (t, fn, on, cls = '') => { const b = el('button', { class: `c3d-btn ${on ? 'on' : ''} ${cls}`, type: 'button' }, t); b.addEventListener('click', () => fn(b)); return b; };
  let orbitBtn = null, logBtn = null, walkBtn = null; // Rundflug: Kamera kreist langsam um die Szene, bis man selbst dreht
  const toggleBtn = (t, init, fn) => { let v = init; const b = btn(t, () => { v = !v; b.classList.toggle('on', v); fn(v); }, init); return b; };
  const simBtn = btn('▶ Simulation', () => (running ? stopSim() : startSim()), false, 'primary');
  const placeBtn = btn('＋ Bauteil setzen', () => togglePalette());
  const palette = el('div', { class: 'p3d-pal glass', hidden: true });
  const viewSeg = el('div', { class: 'c3d-seg views' }, ...[['iso', 'Isometrie'], ['front', 'Vorne'], ['top', 'Oben']].map(([k, l]) => {
    const b = el('button', { class: 'c3d-btn' + (k === 'iso' ? ' on' : ''), type: 'button' }, l);
    b.addEventListener('click', () => { viewSeg.querySelectorAll('.c3d-btn').forEach((x) => x.classList.toggle('on', x === b)); view(k); });
    return b;
  }));
  const closeBtn = el('button', { class: 'c3d-close', type: 'button', 'aria-label': 'Schließen', title: 'Schließen', html: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>' });
  closeBtn.addEventListener('click', () => close());
  // Simulationstempo: ½× zum genauen Hinsehen, 2×/4× für lange Abläufe
  let recBtn = null, tourBtn = null;
  const TEMPOS = [1, 2, 4, 0.5];
  let tempo = 1;
  const faultBtn = el('button', { class: 'c3d-btn', type: 'button', title: 'Störung auslösen und Fehler suchen (Training)' }, '⚠ Störung');
  faultBtn.addEventListener('click', () => faultClick());
  const modeBtn = el('button', { class: 'c3d-btn', type: 'button', title: 'Betriebsart umschalten: Automatik ↔ Hand (Einrichten)' }, 'Automatik');
  modeBtn.addEventListener('click', () => {
    manual = !manual; jog.clear();
    modeBtn.textContent = manual ? '✋ Hand' : 'Automatik'; modeBtn.classList.toggle('on', manual); logMsg('info', manual ? 'Betriebsart Hand (Einrichten)' : 'Betriebsart Automatik');
    toast(manual ? 'Handbetrieb: Alles steht. Bauteil antippen → in der Infokarte tippen (Förderer, Abschieber, Stopper, Weiche …).' : 'Automatikbetrieb', { ms: 4000 });
  });
  const tempoBtn = el('button', { class: 'c3d-btn', type: 'button', title: 'Simulationstempo' }, 'Tempo 1×');
  tempoBtn.addEventListener('click', () => { tempo = TEMPOS[(TEMPOS.indexOf(tempo) + 1) % TEMPOS.length]; tempoBtn.textContent = `Tempo ${tempo === 0.5 ? '½' : tempo}×`; tempoBtn.classList.toggle('on', tempo !== 1); });
  // „Ansicht“-Menü: Darstellungsschalter gebündelt, damit die Leiste schlicht bleibt
  const viewMenu = el('div', { class: 'c3d-menu glass', hidden: true, role: 'menu' },
      toggleBtn('Beschriftung', true, (v) => { labels.visible = v; }),
      toggleBtn('Liste', true, (v) => { side.hidden = !v; }),
      (orbitBtn = toggleBtn('Rundflug', false, (v) => { controls.autoRotate = v; controls.autoRotateSpeed = 0.9; })),
      (walkBtn = toggleBtn('🚶 Rundgang', false, (v) => setWalk(v))),
      (tourBtn = toggleBtn('🎥 Kamerafahrt', false, (v) => setTour(v))),
      toggleBtn('Materialfluss', false, (v) => { trailGrp.visible = v; if (!v) trailGrp.clear(); }),
      toggleBtn('Halle', true, (v) => { hall.visible = v; }),
      toggleBtn('🌙 Nacht', false, (v) => setNight(v)),
      toggleBtn('🔊 Ton', false, (v) => setSound(v)),
      toggleBtn('Schatten', true, (v) => { renderer.shadowMap.enabled = v; scene.traverse((o) => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => { m.needsUpdate = true; }); } }); }));
  const viewBtn = btn('Ansicht ▾', () => {
    viewMenu.hidden = !viewMenu.hidden; viewBtn.classList.toggle('on', !viewMenu.hidden);
    if (!viewMenu.hidden) { const r = viewBtn.getBoundingClientRect(); viewMenu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 240))}px`; viewMenu.style.top = `${r.bottom + 6}px`; }
  });
  const moreMenu = el('div', { class: 'c3d-menu glass', hidden: true, role: 'menu' });
  const moreBtn = btn('Mehr ▾', () => {
    moreMenu.hidden = !moreMenu.hidden; moreBtn.classList.toggle('on', !moreMenu.hidden);
    if (!moreMenu.hidden) { const r = moreBtn.getBoundingClientRect(); moreMenu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - moreMenu.offsetWidth - 8))}px`; moreMenu.style.top = `${r.bottom + 6}px`; }
  });
  const onDocDown = (e) => {
    if (!viewMenu.hidden && !viewMenu.contains(e.target) && !viewBtn.contains(e.target)) { viewMenu.hidden = true; viewBtn.classList.remove('on'); }
    if (!moreMenu.hidden && !moreMenu.contains(e.target) && !moreBtn.contains(e.target)) { moreMenu.hidden = true; moreBtn.classList.remove('on'); }
  };
  document.addEventListener('pointerdown', onDocDown, true);
  root.append(el('div', { class: 'c3d-bar glass' },
    el('div', { class: 'c3d-row' },
      closeBtn,
      el('div', { class: 'c3d-title' }, el('b', null, meta.title || 'Anlage 3D'), info),
      el('span', { class: 'c3d-sp' }),
      viewSeg, simBtn, meta.onUndo ? el('button', { class: 'c3d-btn', type: 'button', title: 'Letzte Änderung am Anlagenplan rückgängig machen', 'aria-label': 'Rückgängig', onclick: () => reopen(() => meta.onUndo()) }, '↶') : null, placeBtn),
    el('div', { class: 'c3d-row sub' },
      viewBtn,
      tempoBtn,
      modeBtn,
      btn('✓ Prüfen', () => plantCheck()),
      nb.linkCab ? btn('Schrank öffnen', () => openCabinet()) : null,
      moreBtn)), stage, side, ctrl, dock, palette, card, viewMenu,
  (moreMenu.append(
    toggleBtn('Signale', false, (v) => { sigPanel.hidden = !v; renderSignals(); }),
    (logBtn = toggleBtn('Meldungen', false, (v) => { logPanel.hidden = !v; renderLog(); })),
    toggleBtn('Kennzahlen', false, (v) => { kpiPanel.hidden = !v; renderKpi(); }),
    faultBtn,
    btn('↺ Simulation zurücksetzen', () => resetSim()),
    btn('FUP-Logik', () => editFup()),
    btn('📷 Foto', () => photo()),
    (recBtn = btn('🎬 Video', () => rec && rec.toggle()))), moreMenu),
  el('div', { class: 'c3d-hint' }, 'Ziehen = drehen · zwei Finger / Mausrad = zoomen · Bauteil antippen = Infos · Schutztür antippen = öffnen/schließen'));
  document.body.append(root);
  requestAnimationFrame(() => root.classList.add('show'));

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // weiche Schatten + filmische Tonwerte → wirkt deutlich räumlicher
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  stage.append(renderer.domElement);
  const scene = new THREE.Scene();
  const DARK = isDarkUI(); // dunkles Design: dunkle Halle statt heller Fläche
  scene.background = new THREE.Color(DARK ? 0x15161b : 0xf3f4f7);
  const camera = new THREE.PerspectiveCamera(38, 1, 50, 200000);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.45); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(6000, 12000, 8000); scene.add(sun);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 20; sun.shadow.radius = 4;
  scene.add(sun.target);
  const fillL = new THREE.DirectionalLight(0xffffff, 0.5); fillL.position.set(-8000, 4000, -6000); scene.add(fillL);

  const mats = new Map();
  /** Lackfarbe aus dem Wert der Lackierkabine („rot“, „blau“, „grün“, „gelb“, „schwarz“, „weiß“) */
  const coatColor = (v) => { const s = String(v || '').toLowerCase(); return /blau/.test(s) ? 0x1e63d6 : /grün|gruen/.test(s) ? 0x2e9d4a : /gelb/.test(s) ? 0xf2c200 : /schwarz/.test(s) ? 0x24262b : /weiß|weiss/.test(s) ? 0xf4f5f7 : 0xc62828; };
  const mat = (color, o = {}) => {
    const key = color + JSON.stringify(o);
    if (!o.unique && mats.has(key)) return mats.get(key);
    const m = new THREE.MeshStandardMaterial({ color, roughness: o.r ?? 0.55, metalness: o.m ?? 0.1, transparent: o.op != null, opacity: o.op ?? 1, emissive: o.em ?? 0, emissiveIntensity: o.ei ?? 1, side: o.ds ? THREE.DoubleSide : THREE.FrontSide });
    if (!o.unique) mats.set(key, m);
    return m;
  };
  // Rollen mit Längsstreifen (Drehung sichtbar) und Gurt mit Querrillen (Laufrichtung sichtbar)
  const texOf = (wd, ht, draw) => { const cv = document.createElement('canvas'); cv.width = wd; cv.height = ht; draw(cv.getContext('2d'), wd, ht); const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t; };
  const rollMat = new THREE.MeshStandardMaterial({ map: texOf(64, 8, (c, w2, h2) => { c.fillStyle = '#c9ced5'; c.fillRect(0, 0, w2, h2); c.fillStyle = '#8d939b'; c.fillRect(0, 0, 6, h2); c.fillRect(32, 0, 3, h2); }), metalness: 0.65, roughness: 0.28 });
  const beltTexBase = texOf(64, 8, (c, w2, h2) => { c.fillStyle = '#26292f'; c.fillRect(0, 0, w2, h2); c.fillStyle = '#34383f'; for (let x = 0; x < w2; x += 16) c.fillRect(x, 0, 5, h2); });
  const box = (w, h, d, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(Math.max(1, w), Math.max(1, h), Math.max(1, d)), m); o.position.set(x, y, z); return o; };
  const cyl = (r, len, m, seg = 20, r2) => new THREE.Mesh(new THREE.CylinderGeometry(r2 ?? r, r, len, seg), m);
  /** Getriebemotor seitlich an der Antriebswelle: Getriebe (grau) + Motor mit Kühlrippen (anthrazit) */
  const gearMotor = (g, x, y, z) => {
    const gm = mat(0x6b7480, { m: 0.5, r: 0.4 }), mm = mat(0x3a3f47, { m: 0.4, r: 0.5 });
    g.add(box(150, 170, 110, gm, x, y, z + 55));
    const mo = cyl(65, 260, mm, 20); mo.position.set(x, y - 150, z + 55); g.add(mo);
    for (let i = 0; i < 4; i++) { const f = cyl(72, 10, mm, 20); f.position.set(x, y - 70 - i * 50, z + 55); g.add(f); }
    g.add(box(70, 60, 70, mat(0x2b2f36), x + 90, y - 150, z + 55));
  };

  // ------------------------------------------------ Plan auswerten
  const parts = (sheet.parts || []).filter((p) => getSym(p.type)?.kind === 'cab');
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of parts) { const b = partBox(p); x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1); }
  for (const w of sheet.walls || []) for (let i = 0; i < w.pts.length; i += 2) { x0 = Math.min(x0, w.pts[i]); x1 = Math.max(x1, w.pts[i]); y0 = Math.min(y0, w.pts[i + 1]); y1 = Math.max(y1, w.pts[i + 1]); }
  if (x0 === Infinity) { x0 = 0; y0 = 0; x1 = 200; y1 = 140; }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const X = (sx) => R(sx - cx), Z = (sy) => R(sy - cy);
  const SW = R(x1 - x0) + 4000, SD = R(y1 - y0) + 4000;
  { const S2 = Math.max(SW, SD) * 0.6, sc = sun.shadow.camera; sc.left = -S2; sc.right = S2; sc.top = S2; sc.bottom = -S2; sc.near = 100; sc.far = 60000; sun.position.set(S2 * 0.5, Math.max(9000, S2 * 1.6), S2 * 0.7); sc.updateProjectionMatrix(); }

  // Boden mit Raster und Sicherheitsmarkierung
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(SW, SD), mat(DARK ? 0x3a3d45 : 0xd5d8dd, { r: 0.95 }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const grid = new THREE.GridHelper(Math.max(SW, SD), Math.round(Math.max(SW, SD) / 1000), DARK ? 0x50545e : 0xb8bcc3, DARK ? 0x464a53 : 0xc6c9cf);
  grid.position.y = 1; scene.add(grid);
  // gelbe Bodenmarkierung (Verkehrsweg-Begrenzung) mit Abstand um die Anlage
  if (parts.length) {
    const tape = mat(0xf2c500, { r: 0.7 }), pad = 700, ax = X(x0) - pad, bx = X(x1) + pad, az = Z(y0) - pad, bz = Z(y1) + pad, T = 70;
    for (const [w2, d2, x2, z2] of [[bx - ax, T, (ax + bx) / 2, az], [bx - ax, T, (ax + bx) / 2, bz], [T, bz - az, ax, (az + bz) / 2], [T, bz - az, bx, (az + bz) / 2]]) { const m = box(w2, 3, d2, tape, x2, 3, z2); m.receiveShadow = true; scene.add(m); }
  }

  // Hallenwände/Linien aus dem Plan
  for (const w of sheet.walls || []) {
    if (w.kind && w.kind !== 'wall') continue;
    for (let i = 0; i + 2 < w.pts.length; i += 2) {
      const ax = X(w.pts[i]), az = Z(w.pts[i + 1]), bx = X(w.pts[i + 2]), bz = Z(w.pts[i + 3]);
      const len = Math.hypot(bx - ax, bz - az);
      const m = box(len, 2500, Math.max(150, R(w.t || 2.4)), mat(0xe9eaed, { r: 0.9 }), (ax + bx) / 2, 1250, (az + bz) / 2);
      m.rotation.y = -Math.atan2(bz - az, bx - ax);
      scene.add(m);
    }
  }

  // Halle: Rückwände mit Betonsockel, Trapezblech und Fensterband, Stahlstützen; Wände blenden sich aus, wenn die Kamera dahinter steht
  const hall = new THREE.Group(); scene.add(hall);
  const steelD0h = mat(0x5f6670, { m: 0.6, r: 0.4 });
  const hallWalls = [];
  {
    const HH = 6500, gap = 2600;
    const sheetTex = texOf(256, 512, (c, w2, h2) => {
      const g2 = c.createLinearGradient(0, 0, w2, 0);
      for (let i = 0; i <= 8; i++) g2.addColorStop(i / 8, i % 2 ? (DARK ? '#3a3e47' : '#dfe2e7') : (DARK ? '#30343c' : '#cdd1d8'));
      c.fillStyle = g2; c.fillRect(0, 0, w2, h2);
    });
    const winTex = texOf(256, 64, (c, w2, h2) => {
      c.fillStyle = DARK ? '#2a3a4f' : '#bcd6ef'; c.fillRect(0, 0, w2, h2);
      c.fillStyle = DARK ? '#3b4f69' : '#e4f0fb'; c.fillRect(0, 0, w2, h2 * 0.35);
      c.fillStyle = '#5b6370'; for (let x = 0; x < w2; x += 64) c.fillRect(x, 0, 6, h2); c.fillRect(0, h2 - 5, w2, 5); c.fillRect(0, 0, w2, 4);
    });
    const concrete = mat(DARK ? 0x4a4d55 : 0xb4b7bd, { r: 0.95 }), colM = mat(0x41576f, { m: 0.4, r: 0.45 });
    const wall = (len, axis, pos) => {
      const g = new THREE.Group();
      const st = sheetTex.clone(); st.needsUpdate = true; st.repeat.set(len / 1200, 1);
      const sm = new THREE.MeshStandardMaterial({ map: st, roughness: 0.75, metalness: 0.15 });
      const wt = winTex.clone(); wt.needsUpdate = true; wt.repeat.set(len / 1500, 1);
      const wm = new THREE.MeshStandardMaterial({ map: wt, roughness: 0.15, metalness: 0.2, emissive: DARK ? 0x0e1726 : 0x30465c, emissiveIntensity: 0.35 });
      g.add(box(len, 1100, 200, concrete, 0, 550, 0));
      g.add(box(len, 2300, 80, sm, 0, 1100 + 1150, 40));
      g.add(box(len, 1100, 60, wm, 0, 3400 + 550, 40));
      g.add(box(len, HH - 4500, 80, sm, 0, 4500 + (HH - 4500) / 2, 40));
      g.add(box(len, 120, 140, mat(0x8a909a, { m: 0.5 }), 0, 4500, 70));
      for (let x = -len / 2; x <= len / 2 + 1; x += 6000) { g.add(box(300, HH + 300, 300, colM, x, (HH + 300) / 2, 220)); g.add(box(420, 30, 420, steelD0, x, 15, 220)); }
      if (axis === 'x') g.rotation.y = Math.PI / 2;
      g.position.copy(pos); hall.add(g); hallWalls.push({ g, axis, at: axis === 'z' ? pos.z : pos.x });
    };
    const steelD0 = steelD0h;
    const hx0 = -SW / 2 - gap, hz0 = -SD / 2 - gap, HW = SW + gap * 2, HD = SD + gap * 2;
    wall(HW, 'z', new THREE.Vector3(0, 0, hz0));
    wall(HD, 'x', new THREE.Vector3(hx0, 0, 0));
    // Hallenboden (Beschichtung) um die Anlagenfläche herum
    const hf = new THREE.Mesh(new THREE.PlaneGeometry(HW + 4000, HD + 4000), mat(DARK ? 0x2f3238 : 0xc4c8ce, { r: 0.8 }));
    hf.rotation.x = -Math.PI / 2; hf.position.set(2000 - 0, -2, 2000); hf.userData.hallFloor = true; hall.add(hf);
  }
  // Hallenbeleuchtung: Lichtbänder unter dem Dach; nachts leuchten sie und werfen Licht auf die Anlage
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xf4f6fa, emissive: 0xfff3dd, emissiveIntensity: 0.15, roughness: 0.4 });
  const nightLights = [];
  {
    const nx = Math.max(1, Math.min(4, Math.round(SW / 5000))), nz = Math.max(1, Math.min(3, Math.round(SD / 5000)));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const x = -SW / 2 + (SW / nx) * (i + 0.5), z = -SD / 2 + (SD / nz) * (j + 0.5);
      const f = new THREE.Group(); f.position.set(x, 6200, z); hall.add(f);
      f.add(box(2600, 60, 260, mat(0x8a909a, { m: 0.5 }), 0, 30, 0), box(2400, 20, 200, lampMat, 0, -10, 0));
      for (const dx of [-1000, 1000]) f.add(box(8, 900, 8, steelD0h, dx, 480, 0));
      if (nightLights.length < 8) { const L = new THREE.PointLight(0xffe9c8, 0, 14000, 2); L.position.set(x, 5600, z); scene.add(L); nightLights.push(L); }
    }
  }
  let night = false;
  function setNight(v) {
    night = v;
    scene.background = new THREE.Color(v ? 0x07090d : DARK ? 0x15161b : 0xf3f4f7);
    hemi.intensity = v ? 0.1 : 1.45; sun.intensity = v ? 0.08 : 2.2; fillL.intensity = v ? 0.05 : 0.5;
    lampMat.emissiveIntensity = v ? 2.4 : 0.15;
    for (const L of nightLights) L.intensity = v ? 1.2e7 : 0;
    renderer.toneMappingExposure = v ? 1.0 : 1.05;
  }
  // Materialfluss: jedes Werkstück zieht eine Spur in seiner Farbe (letzte ~12 s), so sieht man Wege, Abzweige und Staus
  const trailGrp = new THREE.Group(); trailGrp.visible = false; scene.add(trailGrp);
  let trailT = 0;
  const TRAIL_N = 120;
  function trailTick() {
    if (simT - trailT < 0.08) return; trailT = simT;
    for (const w of wps) {
      if (!w.trail) {
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 3), 3)); geo.setDrawRange(0, 0);
        const c = (w.m.material && w.m.material.color) ? w.m.material.color.clone() : new THREE.Color(0x6a5cff);
        w.trail = { n: 0, line: new THREE.Points(geo, new THREE.PointsMaterial({ color: c, size: 240, sizeAttenuation: true, transparent: true, opacity: 0.8, depthWrite: false })) };
        w.trail.line.frustumCulled = false; trailGrp.add(w.trail.line);
      }
      const T = w.trail;
      if (!T.line.parent) trailGrp.add(T.line);
      if (w.state === 'stacked' || w.state === 'done') continue;
      const a = T.line.geometry.attributes.position.array, P = w.m.position;
      if (T.n >= TRAIL_N) { a.copyWithin(0, 3); T.n = TRAIL_N - 1; }
      a[T.n * 3] = P.x; a[T.n * 3 + 1] = P.y + 90; a[T.n * 3 + 2] = P.z; T.n++;
      T.line.geometry.setDrawRange(0, T.n); T.line.geometry.attributes.position.needsUpdate = true;
    }
  }
  const hallCull = () => { for (const w of hallWalls) w.g.visible = (w.axis === 'z' ? camera.position.z : camera.position.x) > w.at + 400; };

  // ------------------------------------------------ Bausteine für Modelle
  /** Raster des Hochregallagers (Fächer, Ebenen, Gasse) aus der Grundfläche */
  function rackLayout(w, h) {
    const x0 = -w / 2 + 480, x1 = w / 2 - 60, cols = Math.max(2, Math.floor((x1 - x0) / 320)), levels = 4;
    const zIn = 190, zOut = Math.max(zIn + 240, h / 2 - 30);
    return { x0, x1, cols, dx: (x1 - x0) / cols, levels, zIn, zOut, H: 260 + (levels - 1) * 380 + 300, yOf: (l) => 260 + l * 380, slots: cols * levels * 2, xIn: (-w / 2 + x0) / 2 };
  }
  const steel = mat(0x9aa0a8, { m: 0.55, r: 0.35 });
  const steelD = mat(0x6c717a, { m: 0.5, r: 0.4 });
  const yellow = mat(0xf2c500, { r: 0.45 });
  const orange = mat(0xf08c00, { r: 0.45 });
  const dark = mat(0x2b2f36, { r: 0.6 });
  const legs = (g, w, h, top) => { for (const x of [-w / 2 + 60, w / 2 - 60, ...(w > 2200 ? [0] : [])]) for (const z of [-h / 2 + 30, h / 2 - 30]) g.add(box(50, top, 50, steelD, x, top / 2, z)); };

  const models = {
    conv(p, w, h) {
      const g = new THREE.Group(); legs(g, w, h, H_CONV - 60);
      g.add(box(w, 120, 40, steel, 0, H_CONV - 20, -h / 2 + 20), box(w, 120, 40, steel, 0, H_CONV - 20, h / 2 - 20));
      const rollers = [];
      for (let x = -w / 2 + 50; x < w / 2; x += 100) { const r = cyl(25, h - 80, rollMat, 14); r.rotation.x = Math.PI / 2; r.position.set(x, H_CONV - 25, 0); g.add(r); rollers.push(r); }
      if (p.type === 'pl_conv_grav') {
        // Schwerkraftbahn: kein Antrieb, gelber Endanschlag, leicht geneigt (Teile rollen von selbst)
        g.add(box(40, 140, h - 40, yellow, w / 2 - 20, H_CONV + 50, 0));
        g.rotation.z = -GRAV_TILT; g.position.y = -(w / 2) * Math.sin(GRAV_TILT); g.userData.rollers = rollers; return g;
      }
      gearMotor(g, w / 2 - 110, H_CONV - 25, h / 2);
      g.userData.rollers = rollers;
      return g;
    },
    belt(p, w, h) {
      const g = new THREE.Group(); legs(g, w, h, H_CONV - 60);
      g.add(box(w, 120, 30, steel, 0, H_CONV - 30, -h / 2 + 15), box(w, 120, 30, steel, 0, H_CONV - 30, h / 2 - 15));
      const bt = beltTexBase.clone(); bt.needsUpdate = true; bt.repeat.set((w - 40) / 120, 1);
      g.add(box(w - 40, 16, h - 70, new THREE.MeshStandardMaterial({ map: bt, roughness: 0.85, metalness: 0.05 }), 0, H_CONV - 8, 0));
      g.userData.beltTex = bt;
      for (const x of [-w / 2 + 30, w / 2 - 30]) { const d = cyl(60, h - 70, steel, 20); d.rotation.x = Math.PI / 2; d.position.set(x, H_CONV - 60, 0); g.add(d); }
      gearMotor(g, w / 2 - 30, H_CONV - 60, h / 2 - 30);
      return g;
    },
    curve(p, w, h) {
      const g = new THREE.Group();
      const c = [-w / 2, h / 2], rI = w / 2, rO = w * 13 / 14;
      const rm = rollMat, rollers = [];
      for (let i = 0; i < 10; i++) {
        const a = (270 + (i + 0.5) * 9) * Math.PI / 180;
        const r = cyl(22, rO - rI - 60, rm, 12); r.rotation.z = Math.PI / 2; r.rotation.y = -a;
        const rm2 = (rI + rO) / 2;
        r.position.set(c[0] + Math.cos(a) * rm2, H_CONV - 25, c[1] + Math.sin(a) * rm2);
        g.add(r); rollers.push(r);
        if (i % 3 === 0) for (const rr of [rI + 30, rO - 30]) g.add(box(50, H_CONV - 60, 50, steelD, c[0] + Math.cos(a) * rr, (H_CONV - 60) / 2, c[1] + Math.sin(a) * rr));
      }
      for (const rr of [rI, rO]) {
        const pts = []; for (let i = 0; i <= 16; i++) { const a = (270 + i * 5.625) * Math.PI / 180; pts.push(new THREE.Vector3(c[0] + Math.cos(a) * rr, H_CONV - 15, c[1] + Math.sin(a) * rr)); }
        g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 25, 6), steel));
      }
      g.userData.rollers = rollers; g.userData.curveRoll = true;
      return g;
    },
    robot(p, w) {
      const g = new THREE.Group();
      g.add(box(w * 0.9, 120, w * 0.9, dark, 0, 60, 0));
      const base = cyl(w * 0.34, 350, orange, 28); base.position.y = 295; g.add(base);
      const turret = new THREE.Group(); turret.position.y = 470; g.add(turret);
      turret.add(box(420, 300, 380, orange, 0, 150, 0));
      const shoulder = new THREE.Group(); shoulder.position.set(0, 280, 0); turret.add(shoulder);
      const up = box(220, 1100, 220, orange, 0, 550, 0); shoulder.add(up);
      const elbow = new THREE.Group(); elbow.position.set(0, 1100, 0); shoulder.add(elbow);
      const ec = cyl(150, 280, dark, 20); ec.rotation.x = Math.PI / 2; elbow.add(ec);
      const fore = box(1200, 180, 180, orange, 600, 0, 0); elbow.add(fore);
      const wrist = new THREE.Group(); wrist.position.set(1200, 0, 0); elbow.add(wrist);
      wrist.add(box(120, 160, 160, dark, 60, 0, 0));
      const grip = new THREE.Group(); grip.position.set(150, 0, 0); wrist.add(grip);
      grip.add(box(60, 200, 60, steel, 0, -80, 0), box(30, 120, 30, steelD, 0, -200, -50), box(30, 120, 30, steelD, 0, -200, 50));
      g.userData.rig = { turret, shoulder, elbow, wrist, grip, L1: 1100, L2: 1350, base: 750 };
      return g;
    },
    rctrl(p, w, h) { const g = new THREE.Group(); g.add(box(w, 1400, h, dark, 0, 700, 0)); g.add(box(w * 0.85, 1100, 10, mat(0xc62828), 0, 760, h / 2 + 5)); g.add(box(60, 200, 30, steelD, w * 0.3, 760, h / 2 + 20)); return g; },
    machine(p, w, h) {
      const g = new THREE.Group();
      g.add(box(w * 0.72, 2300, h * 0.7, mat(0xb9bec6, { m: 0.3 }), 0, 1150, 0));
      g.add(box(w * 0.5, 400, h * 0.5, steelD, 0, 2500, 0));
      // gelbes Schutzgitter
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(box(80, 2600, 80, yellow, sx * w / 2 * 0.95, 1300, sz * h / 2 * 0.95));
      for (const z of [-1, 1]) g.add(box(w * 0.95, 80, 80, yellow, 0, 2600, z * h / 2 * 0.95), box(w * 0.95, 80, 80, yellow, 0, 1200, z * h / 2 * 0.95));
      for (const x of [-1, 1]) g.add(box(80, 80, h * 0.95, yellow, x * w / 2 * 0.95, 2600, 0));
      const win = box(w * 0.4, 700, 20, mat(0x9fc6e8, { op: 0.45, r: 0.1 }), 0, 1300, h * 0.35 + 10); g.add(win);
      const lamp = box(200, 60, 60, mat(0x4caf50, { em: 0x2e7d32, ei: 0.2, unique: true }), w * 0.25, 2350, h * 0.35); g.add(lamp);
      g.userData.lamp = lamp;
      return g;
    },
    station(p, w, h) {
      const g = new THREE.Group();
      g.add(box(w, 850, h, steelD, 0, 425, 0));
      g.add(box(w * 0.7, 30, h * 0.6, mat(0x7cbf7c), 0, 865, 0));
      const head = new THREE.Group(); head.position.set(0, 1500, 0); g.add(head);
      head.add(box(300, 400, 300, mat(0x3d8f3d), 0, 0, 0));
      const sp = cyl(40, 300, steel, 12); sp.position.y = -350; head.add(sp);
      g.add(box(120, 1500, 120, steelD, -w / 2 + 100, 1100, 0));
      g.userData.spindle = sp; g.userData.head = head;
      return g;
    },
    cabinet(p, w, h) {
      const g = new THREE.Group();
      g.add(box(w, 2000, h, mat(0xcfd2d7, { m: 0.25 }), 0, 1100, 0), box(w, 100, h, dark, 0, 50, 0));
      g.add(box(w - 30, 1900, 8, mat(0xc4c7cc, { m: 0.25 }), 0, 1100, h / 2 + 4));
      g.add(box(30, 160, 30, dark, w / 2 - 60, 1100, h / 2 + 20));
      // Tür: Hauptschalter (gelbes Schild, roter Drehgriff) und Leuchtmelder (weiß = Betrieb, rot = Störung, grün = Motoren)
      const fz = h / 2 + 8;
      g.add(box(180, 180, 10, mat(0xf2c500, { r: 0.5 }), -w / 4, 1350, fz + 4));
      const hd = box(150, 34, 40, mat(0xd32f2f, { r: 0.4 }), -w / 4, 1350, fz + 28); hd.rotation.z = Math.PI / 2; g.add(hd);
      const lamps = [], cols = [0xffffff, 0xe53935, 0x4caf50, 0x4caf50, 0x4caf50, 0x4caf50, 0x4caf50, 0x4caf50];
      cols.forEach((c, i) => {
        const x = -w / 2 + 110 + (i % 4) * ((w - 220) / 3), y = 1760 - Math.floor(i / 4) * 140;
        const ring = cyl(36, 14, dark, 16); ring.rotation.x = Math.PI / 2; ring.position.set(x, y, fz + 6); g.add(ring);
        const l = cyl(26, 22, mat(c, { em: c, ei: 0.04, unique: true }), 16); l.rotation.x = Math.PI / 2; l.position.set(x, y, fz + 16); g.add(l); lamps.push(l);
        l.userData.ring = ring; l.userData.on = new THREE.Color(c); l.userData.off = new THREE.Color(c).multiplyScalar(0.3);
      });
      g.userData.lamps = lamps;
      return g;
    },
    panel(p, w, h) {
      const g = new THREE.Group();
      g.add(box(160, 900, 160, steelD, 0, 450, 0));
      const top = box(w, 60, h, mat(0xcfd2d7), 0, 950, 0); top.rotation.x = 0.35; g.add(top);
      [[0x4caf50, -150, 'start'], [0xe53935, 0, 'stop'], [0xf2c500, 150, 'quit']].forEach(([c, x, k]) => { const b = cyl(38, 40, mat(c, { unique: true, em: c, ei: 0.05 }), 18); b.position.set(x, 1000, 10); b.rotation.x = 0.35; b.userData.btn = k; g.add(b); });
      return g;
    },
    fence(p, w) {
      const g = new THREE.Group();
      const n = Math.max(1, Math.round(w / 1000));
      for (let i = 0; i <= n; i++) g.add(box(60, 2000, 60, yellow, -w / 2 + (w / n) * i, 1000, 0));
      g.add(box(w, 1700, 8, mat(0x6c717a, { op: 0.35, r: 0.8, ds: true }), 0, 1050, 0));
      for (let y = 300; y <= 1900; y += 200) g.add(box(w, 6, 10, steelD, 0, y, 0));
      return g;
    },
    gate(p, w) {
      const g = new THREE.Group();
      g.add(box(60, 2000, 60, yellow, -w / 2, 1000, 0), box(60, 2000, 60, yellow, w / 2, 1000, 0));
      const leaf = new THREE.Group(); leaf.position.set(-w / 2 + 30, 0, 0); g.add(leaf);
      leaf.add(box(w - 60, 1700, 10, mat(0xe53935, { op: 0.55, ds: true }), (w - 60) / 2, 1050, 0));
      leaf.add(box(w - 60, 40, 40, mat(0xe53935), (w - 60) / 2, 1900, 0), box(40, 1700, 40, mat(0xe53935), w - 80, 1050, 0));
      g.userData.leaf = leaf;
      return g;
    },
    curtain(p, w) {
      const g = new THREE.Group();
      for (const x of [-w / 2 + 40, w / 2 - 40]) g.add(box(60, 1600, 60, yellow, x, 800, 0), box(80, 40, 80, dark, x, 20, 0));
      const beams = new THREE.Group(); g.add(beams);
      for (let y = 300; y <= 1500; y += 150) beams.add(box(w - 120, 6, 6, mat(0xff5252, { em: 0xff0000, ei: 0.6, unique: true }), 0, y, 0));
      g.userData.beams = beams;
      return g;
    },
    barrier(p, w) {
      const g = new THREE.Group();
      for (const x of [-w / 2 + 30, w / 2 - 30]) g.add(box(40, H_CONV + 150, 40, steelD, x, (H_CONV + 150) / 2, 0), box(60, 60, 60, dark, x, H_CONV + 100, 0));
      const beam = box(w - 60, 8, 8, mat(0x4caf50, { em: 0x2e7d32, ei: 0.6, unique: true }), 0, H_CONV + 100, 0); g.add(beam);
      g.userData.beam = beam;
      return g;
    },
    pusher(p, w, h) {
      const g = new THREE.Group();
      g.add(box(80, H_CONV + 100, 80, steelD, -w / 2 + 40, (H_CONV + 100) / 2, 0));
      const body = cyl(55, w * 0.7, steel, 18); body.rotation.z = Math.PI / 2; body.position.set(-w * 0.1, H_CONV + 80, 0); g.add(body);
      const rod = new THREE.Group(); rod.position.set(w * 0.25, H_CONV + 80, 0); g.add(rod);
      const r = cyl(18, 200, mat(0xdfe3e8, { m: 0.8, r: 0.2 }), 12); r.rotation.z = Math.PI / 2; r.position.x = 100; rod.add(r);
      rod.add(box(40, 160, h * 0.9, dark, 200, 0, 0));
      g.userData.rod = rod;
      return g;
    },
    pallet(p, w, h) { const g = new THREE.Group(); for (const z of [-h / 2 + 50, 0, h / 2 - 50]) g.add(box(w, 100, 100, mat(0xb88a52), 0, 50, z)); for (let i = 0; i < 7; i++) g.add(box(w, 22, h / 8, mat(0xd9b27c), 0, 111, -h / 2 + h / 14 + (h / 7) * i)); return g; },
    chute(p, w, h) {
      // Rutsche: schiefe Ebene vom Förderer (oben, links) zum Behälter (unten, rechts), mit Seitenwangen
      const g = new THREE.Group();
      const yTop = H_CONV - 20, yBot = 380, th = Math.atan2(yTop - yBot, w);
      const len = Math.hypot(w, yTop - yBot);
      const plate = box(len, 12, h - 40, mat(0xc8ccd2, { m: 0.75, r: 0.22 }), 0, (yTop + yBot) / 2, 0); plate.rotation.z = -th; g.add(plate);
      for (const z of [-h / 2 + 10, h / 2 - 10]) { const s2 = box(len, 110, 16, steel, 0, (yTop + yBot) / 2 + 50, z); s2.rotation.z = -th; g.add(s2); }
      for (const [x, y] of [[-w / 2 + 60, yTop], [w / 2 - 60, yBot]]) for (const z of [-h / 2 + 30, h / 2 - 30]) g.add(box(40, y - 10, 40, steelD, x, (y - 10) / 2, z));
      g.userData.slope = { yTop, yBot, th };
      return g;
    },
    agv(p, w, h) {
      // Fahrerloses Transportfahrzeug: Fahrweg mit Bodenmarkierung, Fahrzeug mit Rollenaufbau in Förderhöhe
      const g = new THREE.Group(), tape = mat(0xf2c500, { r: 0.7 }), blk = mat(0x22252b, { r: 0.7 });
      for (const z of [-h / 2 + 20, h / 2 - 20]) g.add(box(w, 2, 40, tape, 0, 1, z));
      for (const x of [-w / 2 + 430, w / 2 - 430]) for (let i = -3; i <= 3; i++) g.add(box(60, 2.5, 90, i % 2 ? blk : tape, x + 420, 1.2, i * 90));
      const veh = new THREE.Group(), body = mat(0xe8eaee, { m: 0.2, r: 0.45 }), orange = mat(0xf28c28, { r: 0.5 });
      veh.add(box(820, 260, 620, body, 0, 170, 0), box(830, 40, 630, orange, 0, 60, 0));
      for (const x of [-300, 300]) for (const z of [-260, 260]) { const wh = cyl(70, 50, dark, 16); wh.rotation.x = Math.PI / 2; wh.position.set(x, 70, z); veh.add(wh); }
      veh.add(box(700, H_CONV - 340, 520, mat(0x9aa0a8, { m: 0.5, r: 0.4 }), 0, 300 + (H_CONV - 340) / 2, 0));
      veh.add(box(800, 30, 600, steelD, 0, H_CONV - 30, 0));
      for (let i = 0; i < 9; i++) { const r = cyl(24, 560, steel, 12); r.rotation.x = Math.PI / 2; r.position.set(-360 + i * 90, H_CONV - 10, 0); veh.add(r); }
      const scan = cyl(40, 60, dark, 16); scan.position.set(440, 200, 0); veh.add(scan);
      const field = new THREE.Mesh(new THREE.CircleGeometry(900, 32, -Math.PI / 3, Math.PI * 2 / 3), new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.12, depthWrite: false }));
      field.rotation.x = -Math.PI / 2; field.position.set(440, 4, 0); veh.add(field);
      const lamp = cyl(36, 50, mat(0xf59e0b, { em: 0xf59e0b, ei: 0.05, unique: true }), 14); lamp.position.set(-360, H_CONV + 30, 260); veh.add(lamp);
      veh.position.x = -w / 2 + 430;
      g.add(veh);
      g.userData.veh = veh; g.userData.lamp = lamp; g.userData.field = field;
      return g;
    },
    rack(p, w, h) {
      // Hochregallager, doppelseitig: Regalfächer links und rechts einer Gasse, Regalbediengerät fährt in der Gasse
      const g = new THREE.Group(), L = rackLayout(w, h);
      const up = mat(0x2b5fae, { m: 0.3, r: 0.5 }), beam = mat(0xf28c28, { r: 0.5 }), board = mat(0xc9ced6, { m: 0.4, r: 0.45 }), yel = mat(0xf2c500, { r: 0.45 });
      for (const sd of [-1, 1]) {
        for (let c = 0; c <= L.cols; c++) for (const zz of [L.zIn, L.zOut]) g.add(box(40, L.H, 40, up, L.x0 + c * L.dx, L.H / 2, sd * zz));
        for (let l = 0; l < L.levels; l++) {
          const y = L.yOf(l);
          g.add(box(L.x1 - L.x0, 20, L.zOut - L.zIn, board, (L.x0 + L.x1) / 2, y - 10, sd * (L.zIn + L.zOut) / 2));
          for (const zz of [L.zIn, L.zOut]) g.add(box(L.x1 - L.x0, 40, 30, beam, (L.x0 + L.x1) / 2, y - 30, sd * zz));
        }
      }
      // Übergabeplatz am Eingang + Fahrschiene unten und oben
      g.add(box(L.x0 + w / 2 - 40, 110, 360, mat(0x7d838c, { m: 0.4, r: 0.4 }), (-w / 2 + L.x0) / 2, 55, 0));
      g.add(box(w, 30, 70, steelD, 0, 15, 0), box(w, 40, 70, steelD, 0, L.H + 40, 0));
      for (const x of [-w / 2 + 30, w / 2 - 30]) g.add(box(50, L.H + 60, 50, steelD, x, (L.H + 60) / 2, 0));
      // Regalbediengerät: Mast (fährt in x), Hubwagen (y), Teleskopgabel (z)
      const mast = new THREE.Group();
      mast.add(box(90, L.H, 90, yel, -170, L.H / 2, 0), box(300, 60, 140, yel, -100, 40, 0), box(300, 50, 140, yel, -100, L.H - 10, 0));
      const car = new THREE.Group(); car.add(box(120, 160, 200, dark, -150, 40, 0));
      const fork = new THREE.Group(); fork.add(box(230, 22, 240, steel, 0, -11, 0)); car.add(fork);
      mast.add(car); g.add(mast);
      const lamp = cyl(36, 50, mat(0xf59e0b, { em: 0xf59e0b, ei: 0.05, unique: true }), 14); lamp.position.set(-170, L.H + 30, 0); mast.add(lamp);
      g.userData.mast = mast; g.userData.car = car; g.userData.fork = fork; g.userData.lamp = lamp;
      return g;
    },
    bin(p, w, h) {
      const g = new THREE.Group(); const m = mat(0x3a63ad, { r: 0.5 });
      g.add(box(w, 30, h, m, 0, 15, 0), box(w, 400, 20, m, 0, 200, h / 2), box(w, 400, 20, m, 0, 200, -h / 2), box(20, 400, h, m, w / 2, 200, 0), box(20, 400, h, m, -w / 2, 200, 0));
      return g;
    },
    lift(p, w, h) { const g = new THREE.Group(); g.add(box(w, 80, h, steelD, 0, 40, 0)); const t = box(w, 60, h, mat(0xc9ccd2), 0, H_CONV - 30, 0); g.add(t); g.add(box(40, H_CONV - 100, 40, steel, 0, (H_CONV - 100) / 2 + 60, 0)); g.userData.table = t; return g; },
    source(p, w, h) {
      const g = new THREE.Group(); g.add(box(w, H_CONV + 200, h, mat(0xb9bec6, { m: 0.3 }), 0, (H_CONV + 200) / 2, 0));
      g.add(box(w * 0.8, 600, h * 0.8, mat(0x9aa0a8, { op: 0.6 }), 0, H_CONV + 500, 0));
      return g;
    },
    tower(p) {
      const g = new THREE.Group(); g.add(cyl(30, 1800, steelD, 12)); g.children[0].position.y = 900;
      const lamps = {};
      [['g', 0x4caf50, 1850], ['y', 0xffd34d, 1950], ['r', 0xe53935, 2050]].forEach(([k2, c, y]) => { const l = cyl(55, 95, mat(c, { em: c, ei: 0.05, unique: true, op: 0.92 }), 20); l.position.y = y; g.add(l); lamps[k2] = l; });
      g.userData.lamps = lamps;
      return g;
    },
    drill(p, w, h) {
      const g = new THREE.Group();
      g.add(box(120, 2000, 120, steelD, -w / 2 + 70, 1000, 0));
      g.add(box(w * 0.75, 120, 160, steelD, -w / 2 + 70 + w * 0.36, 1950, 0));
      const head = new THREE.Group(); head.position.set(60, 1700, 0); g.add(head);
      head.add(box(260, 320, 260, mat(0x3b82f6, { r: 0.45 }), 0, 0, 0));
      const chuck = cyl(45, 90, dark, 16); chuck.position.y = -205; head.add(chuck);
      const bit = cyl(14, 260, mat(0xdfe3e8, { m: 0.9, r: 0.2 }), 10); bit.position.y = -380; head.add(bit);
      g.userData.head = head; g.userData.bit = bit;
      return g;
    },
    turntable(p, w, h) {
      // Drehtisch: Säule mit Drehantrieb, darauf ein drehbarer Rollentisch
      const g = new THREE.Group();
      g.add(cyl(w * 0.18, H_CONV - 160, steelD, 24)); g.children[g.children.length - 1].position.y = (H_CONV - 160) / 2;
      const ring = cyl(w * 0.42, 60, steel, 40); ring.position.y = H_CONV - 130; g.add(ring);
      const top = new THREE.Group(); top.position.y = H_CONV; g.add(top);
      top.add(box(w - 60, 60, 40, steel, 0, -20, -h / 2 + 50), box(w - 60, 60, 40, steel, 0, -20, h / 2 - 50));
      const rollers = [];
      for (let x = -w / 2 + 80; x < w / 2 - 40; x += 100) { const r = cyl(25, h - 140, rollMat, 14); r.rotation.x = Math.PI / 2; r.position.set(x, -25, 0); top.add(r); rollers.push(r); }
      g.userData.top = top; g.userData.rollers = rollers;
      return g;
    },
    gantry(p, w, h) {
      // Portal-Umsetzer: zwei Stützen, Querträger mit Linearachse, Schlitten mit Hubzylinder und Parallelgreifer
      const g = new THREE.Group(); const top = H_CONV + 1300;
      for (const x of [-w / 2 + 60, w / 2 - 60]) for (const z of [-h / 2 + 40, h / 2 - 40]) g.add(box(80, top, 80, steelD, x, top / 2, z));
      for (const x of [-w / 2 + 60, w / 2 - 60]) g.add(box(80, 100, h, steelD, x, top - 50, 0));
      g.add(box(w, 140, 160, steel, 0, top + 70, 0));
      g.add(box(w - 200, 30, 40, mat(0x2b2f36, { m: 0.5 }), 0, top + 10, 90));
      const car = new THREE.Group(); car.position.set(-w / 2 + 300, top, 0); g.add(car);
      car.add(box(260, 200, 240, mat(0xf08c00, { r: 0.45 }), 0, 60, 0));
      car.add(box(120, 120, 120, dark, 0, 220, 0));
      const z = new THREE.Group(); car.add(z);
      const rod = cyl(30, 700, mat(0xdfe3e8, { m: 0.9, r: 0.2 }), 12); rod.position.y = -350; z.add(rod);
      const hand = new THREE.Group(); hand.position.y = -720; z.add(hand);
      hand.add(box(220, 70, 120, dark, 0, 0, 0));
      const fa = box(30, 140, 100, steelD, -120, -90, 0), fb = box(30, 140, 100, steelD, 120, -90, 0); hand.add(fa, fb);
      g.userData.car = car; g.userData.zax = z; g.userData.fingers = [fa, fb]; g.userData.top = top;
      return g;
    },
    labeler(p, w, h) {
      // Etikettierer: Portal mit Etikettenrolle, Spender und pneumatischem Stempel, der das Etikett von oben aufdrückt
      const g = new THREE.Group(); const top = H_CONV + 800;
      for (const z of [-h / 2 + 30, h / 2 - 30]) g.add(box(50, top, 50, steelD, 0, top / 2, z));
      g.add(box(90, 70, h, steel, 0, top + 35, 0));
      g.add(box(260, 240, 220, mat(0xe8e4da, { r: 0.6 }), 0, top - 90, -h / 4));
      const roll = cyl(85, 70, mat(0xffffff, { r: 0.7 }), 24); roll.rotation.x = Math.PI / 2; roll.position.set(0, top + 140, -h / 4); g.add(roll);
      const core = cyl(30, 76, steelD, 12); core.rotation.x = Math.PI / 2; core.position.copy(roll.position); g.add(core);
      const stamp = new THREE.Group(); stamp.position.set(0, top - 60, 0); g.add(stamp);
      stamp.add(cyl(18, 380, mat(0xdfe3e8, { m: 0.9, r: 0.2 }), 10)); stamp.children[0].position.y = -190;
      stamp.add(box(150, 50, 150, mat(0xf08c00, { r: 0.45 }), 0, -400, 0));
      g.userData.stamp = stamp; g.userData.roll = roll; g.userData.top = top;
      return g;
    },
    scale(p, w, h) {
      // Kontrollwaage: Wägezelle unter dem Förderer, Anzeige-Terminal auf einer Säule neben dem Band
      const g = new THREE.Group();
      g.add(box(w * 0.7, 120, h * 0.55, mat(0x9aa0a8, { m: 0.5, r: 0.35 }), 0, H_CONV - 230, 0));
      g.add(box(w * 0.5, 30, h * 0.4, steelD, 0, H_CONV - 155, 0));
      const pz = -h / 2 + 60;
      g.add(box(60, 1350, 60, steelD, 0, 675, pz));
      g.add(box(300, 190, 90, mat(0x3d424d, { r: 0.5 }), 0, 1420, pz));
      const cv = document.createElement('canvas'); cv.width = 256; cv.height = 112;
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(250, 110), new THREE.MeshBasicMaterial({ map: tex }));
      scr.position.set(0, 1425, pz + 46); g.add(scr);
      g.userData.disp = { cv, tex, last: null };
      return g;
    },
    diverter(p, w, h) {
      // Weiche: Schwenkklappe am Bandrand; Drehantrieb auf einer Säule schwenkt die Klappe schräg über das Band
      const g = new THREE.Group(); const px = -w / 2 + 60, pz = -h / 2 + 40;
      g.add(box(90, H_CONV + 260, 90, steelD, px, (H_CONV + 260) / 2, pz - 60));
      g.add(box(170, 150, 170, mat(0x3d424d, { r: 0.5 }), px, H_CONV + 300, pz - 60));
      const arm = new THREE.Group(); arm.position.set(px, H_CONV + 95, pz); g.add(arm);
      const shaft = cyl(28, 260, mat(0xdfe3e8, { m: 0.9, r: 0.2 }), 12); shaft.position.y = 90; arm.add(shaft);
      arm.add(box(640, 130, 22, mat(0xf08c00, { r: 0.45 }), 320, 0, 0));
      arm.add(box(620, 30, 26, mat(0x2b2f36, { r: 0.8 }), 330, -50, 0)); // Gummileiste unten
      g.userData.arm = arm;
      return g;
    },
    colorsens(p, w, h) {
      // Farbsensor: Haltewinkel am Bandrand, Sensorkopf über der Bandmitte, weißes Messlicht auf dem Teil
      const g = new THREE.Group(); const pz = -h / 2 + 40, top = H_CONV + 420;
      g.add(box(50, top, 50, steelD, 0, top / 2, pz));
      g.add(box(40, 40, -pz + 20, steel, 0, top - 20, pz / 2));
      g.add(box(90, 120, 70, mat(0x3d424d, { r: 0.5 }), 0, top - 90, 0));
      const led = cyl(16, 10, mat(0xffffff, { em: 0xffffff, ei: 0.3, unique: true }), 14); led.position.set(0, top - 155, 0); g.add(led);
      const spot = new THREE.Mesh(new THREE.ConeGeometry(55, top - 160 - H_CONV - 160, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
      spot.position.set(0, (top - 160 + H_CONV + 160) / 2, 0); spot.visible = false; g.add(spot);
      g.userData.led = led; g.userData.spot = spot;
      return g;
    },
    oven(p, w, h) {
      // Durchlaufofen: isoliertes Gehäuse über dem Band, Heizstäbe innen (glühen bei Betrieb), Schaulöcher, Abzug
      const g = new THREE.Group(); const top = H_CONV + 650, shell = mat(0x8d949e, { m: 0.45, r: 0.45 }), ins = mat(0x5a3a2e, { r: 0.95 });
      for (const z of [-h / 2 + 50, h / 2 - 50]) { g.add(box(w, top - H_CONV + 380, 100, shell, 0, (top + H_CONV - 380) / 2, z)); g.add(box(w - 80, top - H_CONV - 40, 20, ins, 0, (top + H_CONV) / 2, z - Math.sign(z) * 60)); }
      g.add(box(w, 120, h, shell, 0, top + 60, 0));
      for (const x of [-w / 2 + 40, w / 2 - 40]) g.add(box(80, top - H_CONV, h - 200, mat(0x6b5a4e, { r: 0.9, op: 0.25 }), x, (top + H_CONV) / 2 + 60, 0)); // Lamellenvorhang
      const glow = mat(0x7a1d08, { em: 0xff4a12, ei: 0.05, unique: true });
      for (let x = -w / 2 + 160; x < w / 2 - 120; x += 200) { const r = cyl(18, h - 260, glow, 10); r.rotation.x = Math.PI / 2; r.position.set(x, top - 70, 0); g.add(r); }
      const ex = cyl(90, 500, mat(0x7d838c, { m: 0.6, r: 0.35 }), 18); ex.position.set(w / 2 - 200, top + 370, 0); g.add(ex);
      const disp = box(220, 160, 30, mat(0x2b2f36), -w / 2 + 180, top - 150, h / 2 + 15); g.add(disp);
      const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(190, 95), new THREE.MeshBasicMaterial({ map: tex })); scr.position.set(-w / 2 + 180, top - 150, h / 2 + 31); g.add(scr);
      g.userData.glow = glow; g.userData.disp = { cv, tex, last: '' };
      return g;
    },
    welder(p, w, h) {
      // Schweißstation: Portal mit Linearachse, Brenner fährt die Naht ab; Funkenflug + flackerndes Licht beim Schweißen
      const g = new THREE.Group(); const top = H_CONV + 900, frame = mat(0x2f6f4f, { r: 0.5 });
      for (const x of [-w / 2 + 30, w / 2 - 30]) for (const z of [-h / 2 + 30, h / 2 - 30]) g.add(box(60, top, 60, frame, x, top / 2, z));
      for (const z of [-h / 2 + 30, h / 2 - 30]) g.add(box(w, 60, 60, frame, 0, top, z));
      // Schweißvorhang (rot, halbtransparent) an den Seiten
      const cur = mat(0xc0392b, { op: 0.35, r: 0.6 });
      for (const z of [-h / 2 + 30, h / 2 - 30]) g.add(box(w - 80, top - H_CONV - 150, 6, cur, 0, (top + H_CONV) / 2 + 40, z));
      g.add(box(80, 70, h, steel, 0, top - 60, 0)); // Achse quer
      const sled = new THREE.Group(); sled.position.y = top - 60;
      sled.add(box(140, 120, 140, dark, 0, 0, 0));
      const torch = new THREE.Group();
      torch.add(box(40, 380, 40, mat(0x3d424d, { m: 0.5, r: 0.4 }), 0, -250, 0));
      const tip = cyl(16, 90, mat(0xb08d57, { m: 0.8, r: 0.3 }), 10, 8); tip.position.y = -485; torch.add(tip);
      torch.rotation.x = 0.35; sled.add(torch); g.add(sled);
      const spark = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(60 * 3), 3)),
        new THREE.PointsMaterial({ color: 0xffc46b, size: 48, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      spark.frustumCulled = false; g.add(spark);
      const glow = new THREE.PointLight(0x9fd3ff, 0, 2600, 2); glow.position.set(0, H_CONV + 200, 0); g.add(glow);
      g.userData.sled = sled; g.userData.spark = spark; g.userData.glow = glow; g.userData.top = top;
      return g;
    },
    packer(p, w, h) {
      // Verpackungsstation: Portal mit Hubschlitten, Kartonmagazin seitlich, Karton schwebt über dem Teil
      const g = new THREE.Group(); const top = H_CONV + 820, card = mat(0xc49a6c, { r: 0.85 });
      for (const x of [-w / 2 + 30, w / 2 - 30]) for (const z of [-h / 2 + 30, h / 2 - 30]) g.add(box(60, top, 60, steelD, x, top / 2, z));
      for (const z of [-h / 2 + 30, h / 2 - 30]) g.add(box(w, 60, 60, steelD, 0, top, z));
      g.add(box(80, 60, h, steelD, 0, top, 0));
      // Magazin mit flach gestapelten Kartons (seitlich, außerhalb des Bandes)
      g.add(box(340, 20, 320, steel, -w / 2 + 210, H_CONV + 120, h / 2 + 200));
      for (let i = 0; i < 6; i++) g.add(box(300, 22, 280, card, -w / 2 + 210, H_CONV + 145 + i * 24, h / 2 + 200));
      for (const x of [-w / 2 + 50, -w / 2 + 370]) g.add(box(30, H_CONV + 300, 30, steelD, x, (H_CONV + 300) / 2, h / 2 + 200));
      // Hubschlitten mit Saugplatte und Karton
      const slide = new THREE.Group();
      slide.add(box(60, 360, 60, steel, 0, 180, 0));
      slide.add(box(280, 20, 280, dark, 0, 0, 0));
      const carton = new THREE.Group();
      carton.add(box(250, 200, 250, card, 0, -110, 0));
      carton.add(box(256, 4, 60, mat(0xe8d9b5, { r: 0.6 }), 0, -8, 0));
      slide.add(carton);
      slide.position.y = top - 420;
      g.add(slide);
      const lamp = cyl(40, 60, mat(0x22c55e, { em: 0x22c55e, ei: 0.05, unique: true }), 16); lamp.position.set(w / 2 - 110, top + 60, h / 2 - 60); g.add(lamp);
      g.userData.slide = slide; g.userData.carton = carton; g.userData.lamp = lamp; g.userData.top = top;
      return g;
    },
    painter(p, w, h) {
      // Lackierkabine: Tunnel aus Profilrahmen mit Sichtscheiben, oben Absaugung, innen zwei Sprühdüsen
      const g = new THREE.Group(); const top = H_CONV + 760, glass = mat(0xbcd4ee, { op: 0.28, r: 0.1 });
      for (const x of [-w / 2 + 30, w / 2 - 30]) for (const z of [-h / 2 + 30, h / 2 - 30]) g.add(box(60, top, 60, steelD, x, top / 2, z));
      for (const z of [-h / 2 + 30, h / 2 - 30]) { g.add(box(w, 60, 60, steelD, 0, top, z)); g.add(box(w - 60, top - H_CONV - 120, 8, glass, 0, (top + H_CONV) / 2 + 30, z)); }
      g.add(box(w, 40, h, mat(0x9aa0a8, { m: 0.4, r: 0.4 }), 0, top + 40, 0));
      g.add(box(w * 0.45, 260, h * 0.45, mat(0x7d838c, { m: 0.5, r: 0.4 }), 0, top + 190, 0)); // Absaugung
      const coat = coatColor(p.val);
      g.add(box(160, 220, 160, mat(coat, { r: 0.35 }), w / 2 - 110, top + 170, -h / 2 + 110)); // Lackbehälter
      const mist = [];
      for (const z of [-h / 2 + 120, h / 2 - 120]) {
        const n = cyl(28, 120, dark, 10); n.rotation.x = Math.PI / 2; n.position.set(0, H_CONV + 260, z); g.add(n);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(130, Math.abs(z) - 40, 18, 1, true), new THREE.MeshBasicMaterial({ color: coat, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
        cone.rotation.x = z < 0 ? -Math.PI / 2 : Math.PI / 2; cone.position.set(0, H_CONV + 200, z / 2); g.add(cone); mist.push(cone);
      }
      const lamp = cyl(40, 60, mat(0xff8a00, { em: 0xff8a00, ei: 0.05, unique: true }), 16); lamp.position.set(-w / 2 + 110, top + 90, h / 2 - 110); g.add(lamp);
      g.userData.mist = mist; g.userData.lamp = lamp;
      return g;
    },
    camera(p, w, h) {
      // Kamera-Prüfstation: Portal über dem Förderer, Kamera mit Ringlicht blickt senkrecht nach unten
      const g = new THREE.Group(); const top = H_CONV + 900;
      for (const z of [-h / 2 + 30, h / 2 - 30]) g.add(box(50, top, 50, steelD, 0, top / 2, z));
      g.add(box(90, 70, h, steel, 0, top + 35, 0));
      g.add(box(150, 200, 150, dark, 0, top - 100, 0));
      const lens = cyl(45, 60, mat(0x111318, { m: 0.6, r: 0.15 }), 18); lens.position.y = top - 230; g.add(lens);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(90, 14, 10, 32), mat(0xffffff, { em: 0xdbe9ff, ei: 0.15, unique: true }));
      ring.rotation.x = Math.PI / 2; ring.position.y = top - 250; g.add(ring);
      const lamp = box(60, 60, 60, mat(0x9aa0a8, { em: 0x000000, ei: 0, unique: true }), 0, top + 100, h / 2 - 30); g.add(lamp);
      g.userData.ring = ring; g.userData.lamp = lamp;
      return g;
    },
    stopper(p, w, h) {
      // Stopper: Pneumatikzylinder unter dem Förderer, gelber Anschlag fährt zwischen den Rollen hoch
      const g = new THREE.Group();
      const c = cyl(45, 300, steel, 16); c.position.y = H_CONV - 260; g.add(c);
      const bolt = box(40, 140, h * 0.75, yellow, 0, H_CONV + 60, 0); g.add(bolt);
      g.userData.bolt = bolt;
      return g;
    },
    limit(p, w, h) {
      const g = new THREE.Group();
      g.add(box(60, H_CONV + 60, 60, steelD, 0, (H_CONV + 60) / 2, 0));
      g.add(box(w, 90, h, yellow, 0, H_CONV + 100, 0));
      const arm = new THREE.Group(); arm.position.set(w / 2 - 10, H_CONV + 120, 0); g.add(arm);
      arm.add(box(110, 14, 14, steel, 55, 0, 0)); const roll = cyl(22, 24, dark, 14); roll.rotation.x = Math.PI / 2; roll.position.x = 110; arm.add(roll);
      g.userData.arm = arm;
      return g;
    },
    prox(p, w) {
      const g = new THREE.Group();
      g.add(box(50, H_CONV + 80, 50, steelD, 0, (H_CONV + 80) / 2, 0));
      const s2 = cyl(w * 0.3, 120, mat(0xc9ccd2, { m: 0.7, r: 0.3 }), 16); s2.rotation.z = Math.PI / 2; s2.position.set(60, H_CONV + 100, 0); g.add(s2);
      const led = box(14, 14, 14, mat(0xf08c00, { em: 0xf08c00, ei: 0.05, unique: true }), 0, H_CONV + 150, 0); g.add(led);
      g.userData.led = led;
      return g;
    },
    estop(p) { const g = new THREE.Group(); g.add(box(160, 1000, 160, yellow, 0, 500, 0)); const m = cyl(60, 60, mat(0xe53935), 20, 50); m.position.y = 1040; g.add(m); return g; },
  };

  // ------------------------------------------------ Szene aufbauen
  const items = [];
  const labels = new THREE.Group();
  scene.add(labels);
  const labelSprite = (text, sub) => {
    const cv = document.createElement('canvas'); const c = cv.getContext('2d');
    c.font = '600 34px -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
    const tw = Math.max(c.measureText(text).width, sub ? c.measureText(sub).width * 0.8 : 0) + 30;
    cv.width = tw; cv.height = sub ? 92 : 56;
    c.fillStyle = 'rgba(255,255,255,.92)'; c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = 2;
    c.beginPath(); c.roundRect ? c.roundRect(1, 1, tw - 2, cv.height - 2, 10) : c.rect(1, 1, tw - 2, cv.height - 2); c.fill(); c.stroke();
    c.fillStyle = '#16161a'; c.font = '600 34px -apple-system, "Segoe UI", Roboto, Arial, sans-serif'; c.textBaseline = 'middle'; c.fillText(text, 15, 30);
    if (sub) { c.fillStyle = '#555'; c.font = '28px -apple-system, "Segoe UI", Roboto, Arial, sans-serif'; c.fillText(sub, 15, 68); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false }));
    s.scale.set(cv.width * 2.4, cv.height * 2.4, 1); s.userData.base = s.scale.clone();
    s.renderOrder = 10;
    return s;
  };
  for (const p of parts) {
    const sym = getSym(p.type);
    const b = partBox(p);
    // Abmessungen in Bauteil-Achsen (vor der Drehung)
    const rot = (p.rot || 0) % 4;
    const bw = R(b.x1 - b.x0), bh = R(b.y1 - b.y0);
    // echte Gerätemaße (die Zeichnungs-Umrandung kann z. B. bei Kurven größer sein)
    const useSym = sym.cw && sym.ch;
    const w = useSym ? R(sym.cw * (p.k || k)) : rot % 2 ? bh : bw, h = useSym ? R(sym.ch * (p.k || k)) : rot % 2 ? bw : bh;
    const fam = sym.model || 'box';
    const make = models[fam];
    const inner = make ? make(p, w, h) : (() => { const g = new THREE.Group(); g.add(box(w, 1000, h, mat(0xcfd2d7), 0, 500, 0)); return g; })();
    const g = new THREE.Group();
    g.add(inner);
    if (p.mir) inner.scale.x = -1;
    g.position.set(useSym ? X(p.x) : X((b.x0 + b.x1) / 2), 0, useSym ? Z(p.y) : Z((b.y0 + b.y1) / 2));
    g.rotation.y = -rot * Math.PI / 2;
    g.userData = { part: p, sym, fam, inner };
    scene.add(g);
    const height = new THREE.Box3().setFromObject(g).max.y;
    const lab = labelSprite(`${p.ref ? p.ref + ' ' : ''}${sym.name.replace(/\s*\(.*\)$/, '')}`, p.val || '');
    lab.position.set(g.position.x, height + 250, g.position.z);
    labels.add(lab);
    items.push({ p, sym, fam, g, inner, w, h, rot, mir: !!p.mir, lab, visible: true });
  }
  info.textContent = `${items.length} Bauteile · Fläche ${(SW / 1000).toFixed(1).replace('.', ',')} × ${(SD / 1000).toFixed(1).replace('.', ',')} m`;

  // Bauteilliste mit Haken (ein-/ausblenden)
  const renderList = () => {
    side.replaceChildren(el('div', { class: 'p3d-h' }, 'Bauteile'), ...items.map((it) => {
      const c = el('input', { type: 'checkbox' }); c.checked = it.visible;
      c.addEventListener('change', () => { it.visible = c.checked; it.g.visible = c.checked; it.lab.visible = c.checked; });
      const row = el('label', { class: 'p3d-row' }, c, el('span', null, `${it.p.ref ? it.p.ref + ' ' : ''}${it.sym.name}`));
      row.addEventListener('dblclick', () => { focusOn(it); showCard(it); });
      return row;
    }));
  };
  renderList();

  // ------------------------------------------------ Geometrie-Helfer für die Simulation
  const local = (it, x, z) => {
    // Weltpunkt -> lokale Bauteilkoordinaten (vor Spiegelung)
    const dx = x - it.g.position.x, dz = z - it.g.position.z;
    const a = it.g.rotation.y;
    let lx = dx * Math.cos(a) - dz * Math.sin(a), lz = dx * Math.sin(a) + dz * Math.cos(a);
    if (it.mir) lx = -lx;
    return [lx, lz];
  };
  const world = (it, lx, lz) => {
    if (it.mir) lx = -lx;
    const a = it.g.rotation.y;
    return [it.g.position.x + lx * Math.cos(a) + lz * Math.sin(a), it.g.position.z - lx * Math.sin(a) + lz * Math.cos(a)];
  };
  const convs = items.filter((it) => ['conv', 'belt', 'curve'].includes(it.fam));
  // Bandgeschwindigkeit aus dem Wert des Förderers (z. B. „0,5 m/s“ oder „20 m/min“), sonst 0,35 m/s
  for (const c of convs) {
    c.grav = c.p.type === 'pl_conv_grav';
    const m = String(c.p.val || '').replace(',', '.').match(/([\d.]+)\s*m\s*\/\s*(s|min)/i);
    c.speed = m ? Math.max(50, Math.min(2000, parseFloat(m[1]) * 1000 / (m[2].toLowerCase() === 'min' ? 60 : 1))) : 350;
  }
  /** Position auf einem Förderer: {s (0..len), len} oder null */
  const onConv = (it, x, z, tol = 40) => {
    const [lx, lz] = local(it, x, z);
    if (it.fam === 'curve') {
      const c = [-it.w / 2, it.h / 2], rI = it.w / 2, rO = it.w * 13 / 14;
      const dx = lx - c[0], dz = lz - c[1], r = Math.hypot(dx, dz);
      let a = Math.atan2(dz, dx) * 180 / Math.PI; if (a < 0) a += 360;
      if (r < rI - tol || r > rO + tol || a < 270 - 3 || a > 360 + 0.01) return null;
      const rm = (rI + rO) / 2, len = rm * Math.PI / 2;
      return { s: ((a - 270) / 90) * len, len };
    }
    if (Math.abs(lz) > it.h / 2 + tol || lx < -it.w / 2 - tol || lx > it.w / 2 + tol) return null;
    return { s: lx + it.w / 2, len: it.w };
  };
  const posOn = (it, s) => {
    if (it.fam === 'curve') {
      const c = [-it.w / 2, it.h / 2], rm = (it.w / 2 + it.w * 13 / 14) / 2, len = rm * Math.PI / 2;
      const a = (270 + (s / len) * 90) * Math.PI / 180;
      return world(it, c[0] + Math.cos(a) * rm, c[1] + Math.sin(a) * rm);
    }
    return world(it, -it.w / 2 + s, 0);
  };
  const convLen = (it) => (it.fam === 'curve' ? ((it.w / 2 + it.w * 13 / 14) / 2) * Math.PI / 2 : it.w);

  // ------------------------------------------------ Simulation
  let running = false, simT = 0, produced = 0, spawnT = 0;
  let takt = 4.5;   // Taktzeit der Teilezuführung in s (live in der Infokarte der Zuführung einstellbar)
  const wps = []; // Werkstücke
  // Werkstück: Quader 220 × 160 × 220 mm mit gerundeten Kanten (Fase) statt scharfkantigem Würfel
  const wpGeo = (() => {
    const r = 18, h = 220 - 2 * 10, sh = new THREE.Shape();
    const a = h / 2 - r;
    sh.moveTo(-a, -h / 2); sh.lineTo(a, -h / 2); sh.quadraticCurveTo(h / 2, -h / 2, h / 2, -a); sh.lineTo(h / 2, a); sh.quadraticCurveTo(h / 2, h / 2, a, h / 2);
    sh.lineTo(-a, h / 2); sh.quadraticCurveTo(-h / 2, h / 2, -h / 2, a); sh.lineTo(-h / 2, -a); sh.quadraticCurveTo(-h / 2, -h / 2, -a, -h / 2);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 160 - 20, bevelEnabled: true, bevelThickness: 10, bevelSize: 10, bevelSegments: 3, curveSegments: 4 });
    g.rotateX(-Math.PI / 2); g.center(); g.computeVertexNormals();
    return g;
  })();
  const wpCyl = new THREE.CylinderGeometry(105, 105, 160, 32);
  const wpMats = [mat(0x4a90e2), mat(0xe57373), mat(0x81c784), mat(0xffb74d)];
  const WP_COLS = ['blau', 'rot', 'grün', 'orange'];
  const nokMat = mat(0x6b2b2b, { r: 0.8 }), okMat = mat(0x4caf50, { em: 0x2e7d32, ei: 0.4 });
  let sch = null; // verknüpfter Stromlaufplan
  const robots = items.filter((it) => it.fam === 'robot').map((it) => ({ it, rig: it.inner.userData.rig, state: 'idle', t: 0, from: null, to: null, carry: null, pose: null, wait: 0 }));
  const stations = items.filter((it) => ['station', 'machine'].includes(it.fam)).map((it) => ({ it, wp: null, t: 0 }));
  const pushers = items.filter((it) => it.fam === 'pusher').map((it) => ({ it, ext: 0, cool: 0, pos: 0 }));
  const drills = items.filter((it) => it.fam === 'drill').map((it) => ({ it, pos: 0, conv: null, s: 0, hold: null, auto: false, n: 0 }));
  const lifts = items.filter((it) => it.fam === 'lift').map((it) => ({ it, pos: 0 }));
  const limits = items.filter((it) => it.fam === 'limit' || it.fam === 'prox');
  const panels = items.filter((it) => it.fam === 'panel');
  const estops = items.filter((it) => it.fam === 'estop').map((it) => ({ it, on: false }));
  const panelSch = new Map(); // Pult-Taster → Stromlaufplan (zuletzt übertragener Zustand)
  const pressed = new Map(); // `${id}:start` → true (Pult-Taster gedrückt)
  let fupRt = nb.fup && nb.fup.blocks && nb.fup.blocks.length ? new FupRuntime(nb.fup) : null;
  const sigVals = new Map();
  const fupOn = (it, k) => (fupRt && fupRt.controls(`${it.p.id}:${k}`) ? !!fupRt.out.get(`${it.p.id}:${k}`) : null);
  /** Stellglied: FUP hat Vorrang, sonst Spule/Ventil mit gleicher BMK im verknüpften Stromlaufplan, sonst null (Automatik) */
  const actOn = (it, k) => { if (manual) return jogOn(it, k); const f = fupOn(it, k); if (f !== null) return f; if (sch && it.p.ref) { const on = sch.sim.loadOn(it.p.ref); if (on !== null) return on; } return null; };
  const estopActive = () => estops.some((e) => e.on);
  // Betriebsart Hand (Einrichten): Antriebe nur, solange getippt wird; Stellglieder per Knopf in der Infokarte
  let manual = false;
  const jog = new Map(); // `${id}:${k}` → true
  const jogOn = (it, k) => !!jog.get(`${it.p.id}:${k}`);
  const feedPrev = new Map();
  const sensors = items.filter((it) => ['barrier', 'curtain'].includes(it.fam));
  const gates = items.filter((it) => it.fam === 'gate').map((it) => ({ it, open: false, ang: 0 }));
  const towers = items.filter((it) => it.fam === 'tower');
  const sources = items.filter((it) => it.fam === 'source');
  // gespeicherter Takt der Zuführung („Wert“, z. B. „Zylinder · Takt 3 s“)
  { const m = sources.map((q) => String(q.p.val || '').match(/takt\s*([\d.,]+)/i)).find(Boolean); if (m) takt = Math.max(1.5, Math.min(12, parseFloat(m[1].replace(',', '.')) || 4.5)); }
  const srcVal = (form, t) => [form === 'Quader' ? '' : form, Math.abs(t - 4.5) > 0.01 ? `Takt ${String(t).replace('.', ',')} s` : ''].filter(Boolean).join(' · ');
  const sinks = items.filter((it) => ['pallet', 'bin', 'rack'].includes(it.fam)).map((it) => ({ it, n: 0, bad: 0 }));
  // Fahrerlose Transportfahrzeuge: x = Position längs des Fahrwegs, v = Geschwindigkeit (Trapezprofil)
  const agvs = items.filter((it) => it.fam === 'agv').map((it) => ({ it, x: -it.w / 2 + 430, v: 0, ph: 'wait', load: null, n: 0, t: 0, ux: 0 }));
  const agvUnder = (x, z) => agvs.find((a) => { if (a.ph !== 'wait' || a.load) return false; const [lx, lz] = local(a.it, x, z); return Math.abs(lx - a.x) < 470 && Math.abs(lz) < 320; });
  const racks = sinks.filter((q) => q.it.fam === 'rack').map((q) => { const L = rackLayout(q.it.w, q.it.h); q.rk = { L, q: [], cur: null, ph: 'idle', x: L.xIn, y: 90, z: 0, full: false }; return q; });
  // Zähler-Plakette über jedem Behälter / jeder Palette (Anzahl, davon Ausschuss)
  const badgeDraw = (sk) => {
    const B = sk.badge, c = B.cv.getContext('2d'); c.clearRect(0, 0, 160, 160);
    c.fillStyle = sk.bad && sk.bad === sk.n ? '#c62828' : '#1f2937'; c.globalAlpha = 0.9;
    c.beginPath(); c.arc(80, 70, 62, 0, Math.PI * 2); c.fill(); c.globalAlpha = 1;
    c.strokeStyle = sk.bad && sk.bad === sk.n ? '#ffb4a8' : '#4caf50'; c.lineWidth = 7; c.beginPath(); c.arc(80, 70, 58, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, sk.n / 24)); c.stroke();
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '700 54px -apple-system, "Segoe UI", Roboto, Arial, sans-serif'; c.fillText(String(sk.n), 80, 66);
    c.font = '600 20px -apple-system, "Segoe UI", Roboto, Arial, sans-serif'; c.fillStyle = '#cfd3da'; c.fillText(sk.bad ? `${sk.bad} n. i. O.` : 'Teile', 80, 104);
    B.tex.needsUpdate = true; B.s.visible = sk.n > 0;
  };
  for (const sk of sinks) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 160;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sp.scale.set(640, 640, 1); sp.renderOrder = 11; sp.position.set(sk.it.g.position.x, (sk.it.fam === 'bin' ? 700 : 600) + 450, sk.it.g.position.z); scene.add(sp);
    sk.badge = { cv, tex, s: sp }; badgeDraw(sk);
  }
  const chutes = items.filter((it) => it.fam === 'chute');
  const turns = items.filter((it) => it.fam === 'turntable').map((it) => ({ it, wp: null, ph: 'idle', ang: 0, from: 0, to: 0, t: 0, out: null }));
  const turnAt = (x, z, pad = 0) => turns.find((q) => { const [lx, lz] = local(q.it, x, z); return Math.abs(lx) < q.it.w / 2 + pad && Math.abs(lz) < q.it.h / 2 + pad; });
  const cams = items.filter((it) => it.fam === 'camera').map((it) => ({ it, flash: 0, last: null, n: 0 }));
  const stoppers = items.filter((it) => it.fam === 'stopper').map((it) => ({ it, open: 0, wait: 0, pos: 0, conv: null, s: 0 }));
  const gantries = items.filter((it) => it.fam === 'gantry').map((it) => ({ it, ph: 'idle', x: -it.w / 2 + 300, zd: 0, t: 0, wp: null, grip: 0 }));
  const labelers = items.filter((it) => it.fam === 'labeler').map((it) => ({ it, pos: 0, cur: null, n: 0 }));
  const labelMat = mat(0xffffff, { r: 0.85 }), codeMat = mat(0x1d1d1f);
  const diverters = items.filter((it) => it.fam === 'diverter').map((it) => ({ it, pos: 0, k: 0, n: 0, cur: null }));
  const coatName = (v) => { const c = coatColor(v); return { 0x1e63d6: 'blau', 0x2e9d4a: 'grün', 0xf2c200: 'gelb', 0x24262b: 'schwarz', 0xf4f5f7: 'weiß' }[c] || 'rot'; };
  const colSens = items.filter((it) => it.fam === 'colorsens').map((it) => ({ it, cur: null, n: 0, hit: 0, last: null }));
  const ovens = items.filter((it) => it.fam === 'oven').map((it) => ({ it, T: 20, n: 0, cur: null }));
  const OVEN_SET = 860, T_ROOM = 20, tmpC = new THREE.Color();
  const welders = items.filter((it) => it.fam === 'welder').map((it) => ({ it, cur: null, n: 0, t: 0, done: false, sp: Array.from({ length: 60 }, () => ({ x: 0, y: -1e5, z: 0, vx: 0, vy: 0, vz: 0, life: 0 })) }));
  const seamMat = mat(0x3a2f28, { r: 0.4, m: 0.6 });
  const packers = items.filter((it) => it.fam === 'packer').map((it) => ({ it, cur: null, n: 0, t: 0, phase: 0 }));
  const cartonMat = mat(0xc49a6c, { r: 0.85 }), tapeMat = mat(0xe8d9b5, { r: 0.6 });
  const painters = items.filter((it) => it.fam === 'painter').map((it) => ({ it, cur: null, on: 0, n: 0, coat: mat(coatColor(it.p.val), { r: 0.25, m: 0.1 }) }));
  const scales = items.filter((it) => it.fam === 'scale').map((it) => ({ it, cur: null, shown: 0, n: 0 }));
  let nokCount = 0;
  const G = 9810; // Erdbeschleunigung in mm/s²
  let scrap = 0;   // Teile, die auf dem Boden gelandet sind
  /** Teil in Behälter / auf Palette ablegen (gestapelt) */
  const kpi = { tDown: 0, E: 0, P: 0, good: 0, air: 0, lead: [] };
  // Ausbringung über die Zeit: alle 5 s Simulationszeit die Zahl fertiger Teile (max. 10 min)
  const kpiHist = []; let kpiHistT = 0;
  // Meldungen (Alarm-/Ereignisliste wie an einem Bedienpanel): neueste oben, max. 80 Einträge
  const logBuf = [];
  let logUnread = 0;
  function logMsg(level, text) {
    logBuf.unshift({ t: simT, level, text }); if (logBuf.length > 80) logBuf.pop();
    if (logPanel.hidden) { if (level !== 'info') { logUnread++; if (logBtn) logBtn.dataset.badge = String(logUnread); } } else renderLog();
  }
  function renderLog() {
    if (logPanel.hidden) return;
    logUnread = 0; if (logBtn) delete logBtn.dataset.badge;
    const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    logPanel.replaceChildren(el('div', { class: 'p3d-h' }, `Meldungen · ${logBuf.filter((q) => q.level !== 'info').length} Warnungen/Störungen`),
      ...(logBuf.length ? logBuf.slice(0, 40).map((q) => el('div', { class: `p3d-lg ${q.level}` }, el('time', null, mmss(q.t)), el('i'), el('span', null, q.text)))
        : [el('div', { class: 'p3d-lg info' }, el('span', null, 'Noch keine Meldungen – Simulation starten.'))]));
  }
  const stackInto = (sinkAt, w) => {
    thunk(sinkAt.it.fam === 'bin' ? 0.5 : 0.35);
    if (w.t0 != null && !w.lt) { w.lt = true; kpi.lead.push(simT - w.t0); if (kpi.lead.length > 2000) kpi.lead.shift(); } // Durchlaufzeit Zuführung → Ablage
    if (sinkAt.rk) { const [px, pz] = world(sinkAt.it, sinkAt.rk.L.xIn, 0); w.m.position.set(px, 190, pz); w.state = 'rackq'; sinkAt.n++; if (w.nok) sinkAt.bad++; else kpi.good++; badgeDraw(sinkAt); w.m.rotation.set(0, 0, 0); sinkAt.rk.q.push(w); return; }
    // voll (Behälter 3 Lagen, Palette 4 Lagen) → gegen einen leeren getauscht, Zählung läuft weiter
    const cap = sinkAt.it.fam === 'bin' ? 18 : 24;
    sinkAt.fill = sinkAt.fill || 0;
    if (sinkAt.fill >= cap) {
      for (const o of wps) if (o.state === 'stacked' && o.sk === sinkAt) o.state = 'done';
      sinkAt.fill = 0; sinkAt.swaps = (sinkAt.swaps || 0) + 1;
      logMsg('info', `${sinkAt.it.sym.name.replace(/\s*[\d×\s]+$/, '').replace(/\s*\/.*$/, '')} voll (${cap} Teile) – gegen leeren getauscht (${sinkAt.swaps}.)`);
    }
    w.state = 'stacked'; w.sk = sinkAt; sinkAt.n++; if (w.nok) sinkAt.bad++; else kpi.good++; badgeDraw(sinkAt);
    const i = sinkAt.fill++, per = 6;
    // Ablageraster an die Behältergröße anpassen (Teil 210 mm breit, Wand 20 mm) – nichts ragt durch die Wand
    const sx = Math.max(0, Math.min(300, sinkAt.it.w / 2 - 135)), sz = Math.max(0, Math.min(130, sinkAt.it.h / 2 - 135));
    const [lx, lz] = [((i % 3) - 1) * sx, ((Math.floor(i / 3) % 2) - 0.5) * 2 * sz];
    const [px, pz] = world(sinkAt.it, lx, lz);
    w.m.position.set(px, (sinkAt.it.fam === 'bin' ? 110 : 200) + Math.floor(i / per) * 165, pz);
    w.m.rotation.set(0, 0, 0);
  };
  const sinkUnder = (x, z, pad = 0) => sinks.find((q) => { const [lx, lz] = local(q.it, x, z), pd = pad + (q.rk ? 220 : 0); return Math.abs(lx) < q.it.w / 2 + pd && Math.abs(lz) < q.it.h / 2 + pd; });
  /** Teil wird frei beweglich (Schwerkraft, Aufprall, Reibung) */
  const release = (w, vx, vy, vz, push = 0) => { w.state = 'fall'; w.vel = new THREE.Vector3(vx, vy, vz); w.spin = push ? 0 : (Math.random() - 0.5) * 6; w.from = w.conv; w.push = push; w.conv = null; };

  async function loadSchematic() {
    if (!nb.linkSch) return null;
    try {
      const data = await store.loadNotebook(nb.linkSch);
      if (!data) return null;
      const { analyze } = await import('./schematic.js');
      const { Simulator } = await import('./sim.js');
      const sheets = data.pages.map((p) => p.sch).filter(Boolean);
      return { sim: new Simulator(sheets, analyze(sheets)), name: data.nb.name };
    } catch (e) { console.error(e); return null; }
  }
  function buildCtrl() {
    const secs = [];
    // Bedienpulte und Not-Halt der Anlage (für den FUP)
    if (panels.length || estops.length) {
      const btns = [];
      for (const pn of panels) for (const [k, l, cls] of [['start', 'Start', 'green'], ['stop', 'Stopp', 'red'], ['quit', 'Quittieren', 'yellow']]) {
        const b = el('button', { class: `p3d-cb ${cls}`, type: 'button' }, el('b', null, l), el('small', null, pn.p.ref || 'Bedienpult'));
        const key = `${pn.p.id}:${k}`;
        b.addEventListener('pointerdown', (e) => { e.preventDefault(); pressed.set(key, true); b.classList.add('on'); lightBtn(pn, k, true); });
        const up = () => { pressed.delete(key); b.classList.remove('on'); lightBtn(pn, k, false); };
        b.addEventListener('pointerup', up); b.addEventListener('pointerleave', () => { if (b.classList.contains('on')) up(); });
        btns.push(b);
      }
      for (const e2 of estops) {
        const b = el('button', { class: 'p3d-cb red', type: 'button' }, el('b', null, 'Not-Halt'), el('small', null, e2.it.p.ref || 'Not-Halt-Säule'));
        b.addEventListener('click', () => { e2.on = !e2.on; b.classList.toggle('on', e2.on); logMsg(e2.on ? 'err' : 'info', e2.on ? `Not-Halt ${e2.it.p.ref || ''} betätigt – alle Antriebe aus` : `Not-Halt ${e2.it.p.ref || ''} entriegelt`); });
        btns.push(b);
      }
      secs.push(el('div', { class: 'p3d-h' }, 'Bedienung (FUP)'), el('div', { class: 'p3d-btns' }, btns));
    }
    if (sch) {
      const list = sch.sim.controls();
      secs.push(el('div', { class: 'p3d-h', style: { marginTop: secs.length ? '12px' : '0' } }, `Stromlaufplan · ${sch.name}`), el('div', { class: 'p3d-btns' }, list.map((part) => {
        const sym = getSym(part.type);
        const momentary = ['pb_no', 'pb_nc'].includes(part.type);
        const b = el('button', { class: `p3d-cb ${/nc|estop/.test(part.type) ? 'red' : 'green'}`, type: 'button' }, el('b', null, part.ref), el('small', null, part.val && part.val.length <= 14 ? part.val : sym.name.replace(/\s*\(.*\)$/, '')));
        if (momentary) {
          b.addEventListener('pointerdown', (e) => { e.preventDefault(); sch.sim.press(part); b.classList.add('on'); });
          const up = () => { sch.sim.release(part); b.classList.remove('on'); };
          b.addEventListener('pointerup', up); b.addEventListener('pointerleave', () => { if (b.classList.contains('on')) up(); });
        } else b.addEventListener('click', () => { sch.sim.press(part); b.classList.toggle('on', sch.sim.actuated(part)); });
        return b;
      })), el('div', { class: 'p3d-motors' }));
    }
    if (fupRt) secs.push(el('div', { class: 'p3d-fupinfo' }, `FUP aktiv: ${fupRt.fup.blocks.length} Bausteine`));
    ctrl.hidden = !secs.length;
    ctrl.replaceChildren(...secs);
  }
  /** Pult-Taster in 3D leuchten lassen, solange gedrückt */
  function lightBtn(pn, k, on) {
    pn.inner.traverse((o) => { if (o.userData.btn === k) { o.material.emissiveIntensity = on ? 0.9 : 0.05; o.position.y = on ? 990 : 1000; } });
  }
  const motorsEl = () => ctrl.querySelector('.p3d-motors');

  const convRunning = (it) => {
    if (it.grav) return true; // ohne Antrieb: Schwerkraft wirkt immer
    if (it.fault) return false; // Störung: Motorschutz hat ausgelöst
    if (manual) return jogOn(it, 'run'); // Handbetrieb: nur beim Tippen
    if (gates.some((g) => g.open) || estopActive()) return false; // Schutztür offen / Not-Halt → Stillstand
    const f = fupOn(it, 'run'); if (f !== null) return f;
    if (sch && it.p.ref) { const on = sch.sim.loadOn(it.p.ref); if (on !== null) return on; }
    return true;
  };
  const spawnOn = (conv) => {
    if (wps.filter((w) => w.state !== 'stacked').length > 40) return;
    // Platz am Anfang?
    if (wps.some((w) => w.conv === conv && w.s < 300)) return;
    // Werkstückform aus dem Wert der nächsten Zuführung: „Zylinder“, „gemischt“ oder (Standard) Quader
    const [cx0, cz0] = posOn(conv, 0);
    const src = sources.find((q) => Math.hypot(q.g.position.x - cx0, q.g.position.z - cz0) < Math.max(q.w, q.h) + 900);
    const sv = String(src?.p.val || '').toLowerCase();
    const cylShape = /zyl|rund/.test(sv) || (/gemischt|misch/.test(sv) && produced % 2 === 1);
    const m = new THREE.Mesh(cylShape ? wpCyl : wpGeo, wpMats[produced % wpMats.length]);
    const [wx, wz] = posOn(conv, 110);
    m.position.set(wx, H_CONV + 80, wz);
    m.castShadow = true; m.receiveShadow = true;
    scene.add(m);
    wps.push({ m, conv, s: 110, state: 'conv', id: produced, t0: simT, cyl: cylShape, col: WP_COLS[produced % WP_COLS.length] });
    produced++;
  };
  const startConvs = () => {
    // Förderer ohne Vorgänger und Förderer an einer Zuführung bekommen neue Teile
    const out = [];
    for (const c of convs) {
      const [sx, sz] = posOn(c, 0);
      const fed = convs.some((o) => o !== c && (() => { const q = onConv(o, sx - 0, sz - 0, 60); return q && q.s > q.len - 150; })());
      const nearSrc = sources.some((s) => Math.hypot(s.g.position.x - sx, s.g.position.z - sz) < Math.max(s.w, s.h) + 400);
      if (nearSrc || (!fed && !sources.length)) out.push(c);
    }
    return out;
  };
  let feeders = [];

  /** Sensor- und Tasterzustände für den FUP sammeln. */
  function readSignals() {
    const near = (it, r) => wps.some((w) => w.state !== 'stacked' && w.state !== 'done' && Math.hypot(w.m.position.x - it.g.position.x, w.m.position.z - it.g.position.z) < r);
    for (const pn of panels) for (const k of ['start', 'stop', 'quit']) sigVals.set(`${pn.p.id}:${k}`, !!pressed.get(`${pn.p.id}:${k}`));
    for (const e of estops) sigVals.set(`${e.it.p.id}:pressed`, e.on);
    for (const sn of sensors) sigVals.set(`${sn.p.id}:occ`, !!sn.hit);
    for (const c of convs) sigVals.set(`${c.p.id}:end`, wps.some((w) => w.conv === c && w.state === 'conv' && w.s > convLen(c) - 260));
    for (const ps of pushers) { sigVals.set(`${ps.it.p.id}:in`, ps.pos < 0.03); sigVals.set(`${ps.it.p.id}:out`, ps.pos > 0.97); }
    for (const d of drills) { sigVals.set(`${d.it.p.id}:up`, d.pos < 0.03); sigVals.set(`${d.it.p.id}:down`, d.pos > 0.97); sigVals.set(`${d.it.p.id}:part`, !!d.under); }
    for (const l of lifts) { sigVals.set(`${l.it.p.id}:top`, l.pos > 0.97); sigVals.set(`${l.it.p.id}:bottom`, l.pos < 0.03); }
    for (const g of gates) sigVals.set(`${g.it.p.id}:closed`, !g.open);
    for (const st of stations) sigVals.set(`${st.it.p.id}:busy`, !!(st.wp && st.t > 0));
    if (sch) for (const cs of colSens) if (cs.it.p.ref) { const m = !!(cs.cur && cs.cur.colOut); if (cs.ext !== m) { cs.ext = m; sch.sim.setExternal(cs.it.p.ref, m); } }
    if (sch) for (const cm of cams) if (cm.it.p.ref) { const nok = !!(cm.cur && cm.cur.nok); if (cm.ext !== nok) { cm.ext = nok; sch.sim.setExternal(cm.it.p.ref, nok); } }
    for (const cm of cams) { const id = cm.it.p.id; sigVals.set(`${id}:part`, !!cm.cur); sigVals.set(`${id}:ok`, !!(cm.cur && cm.cur.insp && !cm.cur.nok)); sigVals.set(`${id}:nok`, !!(cm.cur && cm.cur.nok)); }
    for (const sp of stoppers) sigVals.set(`${sp.it.p.id}:part`, !!sp.waiting);
    for (const ga of gantries) { const id = ga.it.p.id; sigVals.set(`${id}:part`, !!ga.avail); sigVals.set(`${id}:busy`, ga.ph !== 'idle'); sigVals.set(`${id}:home`, ga.ph === 'idle' && ga.zd < 0.02); }
    for (const dv of diverters) { sigVals.set(`${dv.it.p.id}:part`, !!dv.cur); sigVals.set(`${dv.it.p.id}:out`, dv.pos > 0.95); }
    for (const lb of labelers) { sigVals.set(`${lb.it.p.id}:part`, !!lb.cur); sigVals.set(`${lb.it.p.id}:done`, !!(lb.cur && lb.cur.labeled)); }
    for (const cs of colSens) { sigVals.set(`${cs.it.p.id}:part`, !!cs.cur); sigVals.set(`${cs.it.p.id}:match`, !!(cs.cur && cs.cur.colOut)); }
    for (const ov of ovens) { sigVals.set(`${ov.it.p.id}:part`, !!ov.cur); sigVals.set(`${ov.it.p.id}:hot`, ov.T > OVEN_SET - 40); }
    for (const a of agvs) { sigVals.set(`${a.it.p.id}:home`, a.ph === 'wait'); sigVals.set(`${a.it.p.id}:loaded`, !!a.load); sigVals.set(`${a.it.p.id}:moving`, a.v > 1); }
    for (const sk of racks) { sigVals.set(`${sk.it.p.id}:busy`, sk.rk.ph !== 'idle'); sigVals.set(`${sk.it.p.id}:full`, sk.n >= sk.rk.L.slots); }
    for (const wd of welders) { sigVals.set(`${wd.it.p.id}:part`, !!wd.cur); sigVals.set(`${wd.it.p.id}:done`, !!(wd.cur && wd.cur.welded)); }
    for (const pk of packers) { sigVals.set(`${pk.it.p.id}:part`, !!pk.cur); sigVals.set(`${pk.it.p.id}:done`, !!(pk.cur && pk.cur.packed)); }
    for (const pt of painters) { sigVals.set(`${pt.it.p.id}:part`, !!pt.cur); sigVals.set(`${pt.it.p.id}:done`, !!(pt.cur && pt.cur.painted)); }
    for (const sc of scales) { const id = sc.it.p.id, w = sc.cur; sigVals.set(`${id}:part`, !!w); sigVals.set(`${id}:ok`, !!(w && w.wInsp && !w.overW)); sigVals.set(`${id}:nok`, !!(w && w.overW)); }
    for (const tt of turns) { sigVals.set(`${tt.it.p.id}:part`, !!tt.wp); sigVals.set(`${tt.it.p.id}:turned`, Math.abs(Math.round(tt.ang / (Math.PI / 2))) % 2 === 1 && tt.ph !== 'rot'); }
    for (const lm of limits) {
      // Endlagenschalter: Teil in der Nähe oder ein Schieber/Bohrer in der Nähe steht in seiner Endlage
      let act = near(lm, lm.fam === 'prox' ? 320 : 260);
      const pz = pushers.find((q) => q.it.g.position.distanceTo(lm.g.position) < 1000); if (pz && pz.pos > 0.95) act = true;
      const dz = drills.find((q) => q.it.g.position.distanceTo(lm.g.position) < 1000); if (dz && dz.pos > 0.95) act = true;
      if (sch && lm.p.ref && lm.act !== act) sch.sim.setExternal(lm.p.ref, act); // Kontakt gleicher BMK im Stromlaufplan
      lm.act = act;
      sigVals.set(`${lm.p.id}:act`, act);
      const ud = lm.inner.userData;
      if (ud.arm) ud.arm.rotation.z = act ? -0.5 : 0;
      if (ud.led) ud.led.material.emissiveIntensity = act ? 1.4 : 0.05;
    }
  }

  function stepSim(dt) {
    simT += dt;
    if (simT - kpiHistT >= 5) { kpiHistT = simT; kpiHist.push(sinks.reduce((a2, q) => a2 + q.n, 0)); if (kpiHist.length > 120) kpiHist.shift(); }
    // Kennzahlen: Stillstand durch Störung/Not-Halt/Schutztür, Energie der Antriebe (Leistung grob nach Last)
    if (fault || estopActive() || gates.some((g) => g.open) || (sch && sch.sim.tripped.size)) kpi.tDown += dt;
    let P = 0;
    for (const c of convs) if (!c.grav && convRunning(c)) P += 150 + 35 * wps.filter((w) => w.conv === c && w.state === 'conv').length;
    for (const rb of robots) P += rb.state === 'idle' ? 250 : 1400;
    for (const ga of gantries) P += ga.ph === 'idle' ? 60 : 450;
    for (const tt of turns) P += tt.ph === 'idle' ? 0 : 180;
    // Bearbeitungsstationen und Logistik (grobe Richtwerte: Lichtbogen, Heizregister, Fahrantriebe)
    for (const ov of ovens) P += ov.T < OVEN_SET - 10 ? 6000 : 1800;
    for (const wd of welders) P += wd.cur && !wd.cur.welded ? 3500 : 40;
    for (const pk of packers) P += pk.cur ? 350 : 30;
    for (const pt of painters) P += pt.on > 0.1 ? 250 : 20;
    for (const d of drills) P += d.pos > 0.05 ? 750 : 0;
    for (const a2 of agvs) P += a2.ph === 'wait' ? 80 : 450;
    for (const q of racks) P += q.rk.ph === 'idle' ? 100 : 2200;
    kpi.P = P; kpi.E += P * dt;
    for (const c of convs) { if (c.qNow) c.qT = (c.qT || 0) + dt; c.qNow = false; } // Stauzeit je Förderer (Engpass-Analyse)
    // Druckluft: je voller Hub (aus/ein) das Zylindervolumen × absoluter Druck (6 bar Überdruck → 7 bar abs.) in Normlitern
    for (const [arr, nl] of [[pushers, 1.12], [stoppers, 0.12], [labelers, 0.25], [diverters, 0.4]]) for (const q of arr) {
      const end = q.pos > 0.97 ? 1 : q.pos < 0.03 ? 0 : q.airEnd;
      if (end !== q.airEnd) { if (q.airEnd != null) { kpi.air += nl; hiss(0.06 + nl * 0.15); } q.airEnd = end; }
    }
    if (sch) sch.sim.step(dt);
    readSignals();
    if (fupRt) fupRt.step(dt, (k) => !!sigVals.get(k));
    // Zuführung per FUP (steigende Flanke oder Dauer-1 alle 3 s)
    for (const src of sources) {
      const f = fupOn(src, 'feed');
      if (f === null) continue;
      const prev = feedPrev.get(src.p.id) || { v: false, t: 0 };
      prev.t -= dt;
      if (f && (!prev.v || prev.t <= 0)) { const c = feeders.find((q) => Math.hypot(posOn(q, 0)[0] - src.g.position.x, posOn(q, 0)[1] - src.g.position.z) < Math.max(src.w, src.h) + 600) || feeders[0]; if (c) spawnOn(c); prev.t = 3; }
      prev.v = f; feedPrev.set(src.p.id, prev);
    }
    const v = 350; // mm/s
    // Zuführen
    spawnT -= dt;
    if (spawnT <= 0) { spawnT = takt; for (const c of feeders) if (convRunning(c) && !sources.some((src) => fupOn(src, 'feed') !== null)) spawnOn(c); }
    // Förderer
    for (const w of wps) {
      if (w.state !== 'conv') continue;
      const c = w.conv;
      if (!convRunning(c) || w.jam) continue;
      let v = c.speed;
      const len = convLen(c);
      // Schwerkraftbahn: a = g · (sin θ − μ_R · cos θ), Rollwiderstand μ_R ≈ 0,02
      if (c.grav) { w.gv = Math.min(900, (w.gv || 120) + G * (Math.sin(GRAV_TILT) - 0.02 * Math.cos(GRAV_TILT)) * dt); v = w.gv; }
      let ns = w.s + v * dt;
      // Stau: Teil davor auf demselben Förderer
      const ahead = wps.filter((o) => o !== w && o.state === 'conv' && o.conv === c && o.s > w.s);
      if (ahead.some((o) => o.s - ns < 250)) { ns = Math.min(w.s, Math.min(...ahead.map((o) => o.s)) - 250); if (c.grav) w.gv = 0; c.qNow = true; }
      // Stopper oben → Teil bleibt davor stehen
      for (const sp of stoppers) if (sp.conv === c && sp.pos < 0.5 && w.s <= sp.s - 130 && ns > sp.s - 130) { ns = sp.s - 130; sp.waiting = w; }
      for (const pk of packers) if (pk.conv === c && !w.packed && w.s <= pk.s && ns > pk.s) ns = pk.s;
      for (const wd of welders) if (wd.conv === c && !w.welded && w.s <= wd.s && ns > wd.s) ns = wd.s;
      for (const d of drills) if (d.auto && d.conv === c && (!w.drilled || d.pos > 0.12) && w.s <= d.s && ns > d.s) { ns = d.s; d.hold = w; }
      if (ns > len - 110) {
        // Übergabe an den nächsten Förderer
        const [ex, ez] = posOn(c, len);
        const [dx, dz] = posOn(c, len - 10);
        const ux = (ex - dx) / 10, uz = (ez - dz) / 10;
        const nx = ex + ux * 120, nz = ez + uz * 120;
        const next = convs.find((o) => o !== c && onConv(o, nx, nz, 60));
        const tt = !next && turnAt(nx, nz, 60);
        if (tt) {
          if (tt.ph === 'idle' && !tt.wp) { tt.wp = w; tt.ph = 'in'; tt.dir = [ux, uz]; w.state = 'turn'; w.tt = tt; continue; }
          ns = len - 110; w.blocked = true; if (w.conv === c) w.s = Math.max(w.s, Math.min(ns, len - 110)); const [px2, pz2] = posOn(c, w.s); w.m.position.set(px2, H_CONV + 80, pz2); continue;
        }
        // FTS an der Ladestation: Teil rollt direkt auf das Fahrzeug – ist es unterwegs, wartet das Teil am Bandende
        const agvAt = !next && agvs.find((q) => { const [lx, lz] = local(q.it, nx, nz); return Math.abs(lx - (-q.it.w / 2 + 430)) < 600 && Math.abs(lz) < 400; });
        if (agvAt) {
          if (agvAt.ph === 'wait' && !agvAt.load) { agvAt.load = w; agvAt.t = 0; w.state = 'agv'; w.conv = null; continue; }
          ns = len - 110; w.blocked = true; w.s = Math.max(w.s, Math.min(ns, len - 110)); const [px2, pz2] = posOn(c, w.s); w.m.position.set(px2, H_CONV + 80, pz2); c.qNow = true; continue;
        }
        const sinkAt = !next && sinks.find((q) => { const [lx, lz] = local(q.it, nx, nz); return Math.abs(lx) < q.it.w / 2 + 500 && Math.abs(lz) < q.it.h / 2 + 500; });
        if (sinkAt) { stackInto(sinkAt, w); continue; }
        // Rutsche am Bandende: Teil gleitet mit Hangabtrieb hinunter
        const chute = !next && chutes.find((q) => { const [lx, lz] = local(q, nx, nz); return lx > -q.w / 2 - 350 && lx < q.w / 2 && Math.abs(lz) < q.h / 2 + 150; });
        if (chute) { w.state = 'chute'; w.ch = chute; w.s = 0; w.v = v; continue; }
        // kein Anschluss und kein Roboter zum Greifen → Teil kippt über die Bandkante und fällt
        // Portal-Umsetzer holt am Bandende ab → Teil staut dort statt herunterzufallen
        const gEnd = !next && gantries.some((ga) => { const [gx, gz] = world(ga.it, -ga.it.w / 2 + 300, 0); return Math.hypot(gx - ex, gz - ez) < 450; });
        if (!next && c.grav) { ns = len - 110; w.gv = 0; w.blocked = true; } // Endanschlag: Teile stauen sich als Puffer
        else if (!next && !gEnd && !robots.some((rb) => inReach(rb, ex, ez))) {  const [px, pz] = posOn(c, len - 110); w.m.position.set(px, H_CONV + 80, pz); release(w, ux * v, 0, uz * v); continue; }
        if (next) {
          const q = onConv(next, nx, nz, 60);
          if (!wps.some((o) => o.conv === next && o.state === 'conv' && Math.abs(o.s - q.s) < 250)) { w.conv = next; w.s = Math.max(0, q.s); w.blocked = false; }
          else { ns = len - 110; w.blocked = true; }
        } else { ns = len - 110; w.blocked = true; }
      } else w.blocked = false;
      if (w.conv === c) w.s = Math.max(w.s, ns);
      const [px, pz] = posOn(w.conv, w.s);
      w.m.position.set(px, w.conv.grav ? (H_CONV + 80) * Math.cos(GRAV_TILT) - w.s * Math.sin(GRAV_TILT) : H_CONV + 80, pz);
      w.m.rotation.z = w.conv.grav ? (w.conv.mir ? 1 : -1) * GRAV_TILT * Math.cos(w.conv.g.rotation.y) : 0;
      w.m.rotation.x = w.conv.grav ? (w.conv.mir ? 1 : -1) * GRAV_TILT * Math.sin(w.conv.g.rotation.y) : 0;
    }
    // Rollen drehen sich / Gurt läuft, solange der Förderer läuft (ω = v / r)
    for (const c of convs) {
      if (!convRunning(c)) continue;
      const ud = c.inner.userData;
      let v = c.speed;
      if (c.grav) { const on = wps.filter((w) => w.conv === c && w.state === 'conv'); v = on.length ? on.reduce((a, w) => a + (w.gv || 0), 0) / on.length : 0; }
      if (ud.rollers) for (const r of ud.rollers) r.rotateY(-dt * v / (ud.curveRoll ? 22 : 25));
      if (ud.beltTex) ud.beltTex.offset.x -= dt * v / 120;
    }
    // Drehtisch: Teil einziehen → um 90° drehen (Richtung, in der ein Förderer wartet) → ausschieben
    for (const tt of turns) {
      const it = tt.it, ud = it.inner.userData, c0 = it.g.position, w = tt.wp;
      const run = !estopActive() && !gates.some((g) => g.open);
      if (!w || !run) continue;
      const P = w.m.position;
      if (tt.ph === 'in') {
        const dx = c0.x - P.x, dz = c0.z - P.z, d = Math.hypot(dx, dz), st = v * dt;
        if (d > st) { P.x += dx / d * st; P.z += dz / d * st; ud.rollers.forEach((r) => r.rotateY(-dt * v / 25)); }
        else {
          P.x = c0.x; P.z = c0.z;
          // Ausgang wählen: links/rechts (90°) bevorzugt, sonst geradeaus
          const [ux, uz] = tt.dir, R = it.w / 2 + 160;
          const cand = [[-uz, ux, -1], [uz, -ux, 1], [ux, uz, 0]];
          const pick = cand.find(([ox, oz]) => convs.some((o) => onConv(o, c0.x + ox * R, c0.z + oz * R, 80))) || cand[0];
          tt.out = pick; tt.from = tt.ang; tt.to = tt.ang + pick[2] * Math.PI / 2; tt.t = 0; tt.ph = 'rot';
        }
      } else if (tt.ph === 'rot') {
        tt.t = Math.min(1, tt.t + dt / 1.4);
        const e = tt.t < 0.5 ? 2 * tt.t * tt.t : 1 - Math.pow(-2 * tt.t + 2, 2) / 2; // sanft anfahren und abbremsen
        const prev = tt.ang; tt.ang = tt.from + (tt.to - tt.from) * e;
        ud.top.rotation.y = tt.ang; w.m.rotation.y += tt.ang - prev;
        if (tt.t >= 1) tt.ph = 'out';
      } else if (tt.ph === 'out') {
        const [ox, oz] = tt.out, st = v * dt;
        P.x += ox * st; P.z += oz * st; ud.rollers.forEach((r) => r.rotateY(-dt * v / 25));
        const R = Math.hypot(P.x - c0.x, P.z - c0.z);
        if (R > it.w / 2 - 60) {
          const nx = P.x + ox * 120, nz = P.z + oz * 120;
          const next = convs.find((o) => onConv(o, nx, nz, 80));
          const sk = !next && sinkUnder(nx, nz, 500);
          if (next) {
            const q = onConv(next, nx, nz, 80);
            if (wps.some((o) => o !== w && o.conv === next && o.state === 'conv' && Math.abs(o.s - q.s) < 250)) { P.x -= ox * st; P.z -= oz * st; continue; }
            w.state = 'conv'; w.conv = next; w.s = Math.max(0, q.s);
          } else if (sk) stackInto(sk, w);
          else release(w, ox * v, 0, oz * v);
          tt.wp = null; tt.ph = 'idle'; w.tt = null;
        }
      }
    }
    // Stopper: hält Teile an; ohne FUP wird vereinzelt (Teil wartet 1,5 s, dann 0,8 s offen)
    for (const sp of stoppers) {
      const f = estopActive() ? false : actOn(sp.it, 'open');
      if (sp.waiting && !(sp.waiting.conv === sp.conv && sp.waiting.state === 'conv' && sp.waiting.s >= sp.s - 140)) sp.waiting = null;
      let open;
      if (f !== null) open = f;
      else {
        if (sp.open > 0) sp.open -= dt;
        else if (sp.waiting && convRunning(sp.conv)) { sp.wait += dt; if (sp.wait > 1.5) { sp.open = 0.8; sp.wait = 0; } }
        open = sp.open > 0;
      }
      sp.pos += Math.sign((open ? 1 : 0) - sp.pos) * Math.min(Math.abs((open ? 1 : 0) - sp.pos), dt * 5);
      sp.it.inner.userData.bolt.position.y = H_CONV + 60 - sp.pos * 160;
    }
    // Weiche: Klappe ausgeschwenkt → Teil läuft an der schrägen Klappe entlang und wird seitlich auf das Abzweigband geleitet
    // Automatik: Ausschuss (Kamera/Waage) ausschleusen, sonst abwechselnd auf beide Bänder verteilen
    for (const dv of diverters) {
      const it = dv.it, A = 0.9;
      const near = (w, a, b) => w.state === 'conv' && (() => { const [lx, lz] = local(it, w.m.position.x, w.m.position.z); return lx > a && lx < b && Math.abs(lz) < 320; })();
      dv.cur = wps.find((w) => near(w, -it.w / 2 - 40, it.w / 2)) || null;
      const next = wps.filter((w) => near(w, -it.w / 2 - 900, it.w / 2)).sort((a, b) => local(it, b.m.position.x, b.m.position.z)[0] - local(it, a.m.position.x, a.m.position.z)[0])[0];
      if (next && next.dvFor !== it.p.id) { next.dvFor = it.p.id; next.dvOut = dv.k++ % 2 === 1; }
      // mit Farbsensor: gesuchte Farbe (und Ausschuss) ausschleusen; mit Kamera/Waage: Ausschuss; sonst abwechselnd
      if (next && colSens.length) next.dvOut = !!(next.colOut || next.nok);
      else if (next && (cams.length || scales.length)) next.dvOut = !!next.nok;
      const f = estopActive() ? null : actOn(it, 'swing');
      const want = f !== null ? f : !!(next && next.dvOut && running);
      dv.pos += Math.sign((want ? 1 : 0) - dv.pos) * Math.min(Math.abs((want ? 1 : 0) - dv.pos), dt * 2.5);
      it.inner.userData.arm.rotation.y = -dv.pos * A;
      if (dv.cur && dv.pos > 0.8) {
        const [lx, lz] = local(it, dv.cur.m.position.x, dv.cur.m.position.z);
        // Kontakt mit der Klappe (Linie vom Drehpunkt unter dem Winkel A)
        const px = -it.w / 2 + 60, pz = -it.h / 2 + 40, t = (lx - px) * Math.cos(A) + (lz - pz) * Math.sin(A);
        const d = -(lx - px) * Math.sin(A) + (lz - pz) * Math.cos(A);
        if (t > 0 && t < 680 && d < 140) {
          const [ax, az] = world(it, 0, 0), [bx, bz] = world(it, Math.cos(A), Math.sin(A)), V = Math.max(500, (dv.cur.conv && dv.cur.conv.speed) || 350) * 1.3;
          dv.n++; release(dv.cur, (bx - ax) * V, 0, (bz - az) * V, 0.4);
        }
      }
    }
    // Etikettierer: Teil unter dem Stempel → Stempel fährt ab und drückt ein Etikett (mit Strichcode) auf
    for (const lb of labelers) {
      const it = lb.it, ud = it.inner.userData;
      lb.cur = wps.find((w) => w.state === 'conv' && (() => { const [lx, lz] = local(it, w.m.position.x, w.m.position.z); return Math.abs(lx) < 140 && Math.abs(lz) < it.h / 2 - 40; })()) || null;
      const f = estopActive() ? false : actOn(it, 'stamp');
      const want = f !== null ? f : !!(lb.cur && !lb.cur.labeled && running);
      lb.pos += Math.sign((want ? 1 : 0) - lb.pos) * Math.min(Math.abs((want ? 1 : 0) - lb.pos), dt * 6);
      ud.stamp.position.y = ud.top - 60 - lb.pos * (ud.top - 60 - 400 - (H_CONV + 80 + 80) - 25);
      if (lb.cur && lb.pos > 0.92 && !lb.cur.labeled) {
        lb.cur.labeled = true; lb.n++; ud.roll.rotation.y += 0.4;
        const lab = box(140, 3, 100, labelMat, 0, 82, 0); lb.cur.m.add(lab);
        for (let i = 0; i < 7; i++) lb.cur.m.add(box(i % 3 ? 5 : 9, 3.5, 50, codeMat, -45 + i * 13, 83, 10));
      }
    }
    // Farbsensor: erkennt die Farbe des Teils darunter; gesuchte Farbe (Wert, z. B. „rot“) → Teil wird markiert (für Weiche/FUP)
    for (const cs of colSens) {
      const it = cs.it, ud = it.inner.userData, want = String(it.p.val || 'rot').toLowerCase().trim();
      cs.cur = wps.find((w) => w.state === 'conv' && (() => { const [lx, lz] = local(it, w.m.position.x, w.m.position.z); return Math.abs(lx) < 110 && Math.abs(lz) < 300; })()) || null;
      const w = cs.cur;
      if (w && w.colSeen !== it.p.id) { w.colSeen = it.p.id; cs.n++; cs.last = w.col; w.colOut = w.col === want; if (w.colOut) cs.hit++; }
      ud.led.material.emissiveIntensity = w ? 1.6 : 0.3;
      ud.spot.visible = !!w;
    }
    // Durchlaufofen: Ofenraum heizt auf Solltemperatur; Teile erwärmen sich nach Newton (dT/dt = k·(T_Ofen − T)),
    // glühen ab ca. 500 °C sichtbar und kühlen außerhalb an der Luft wieder ab (Konvektion + Strahlung vereinfacht)
    for (const ov of ovens) {
      const it = ov.it, ud = it.inner.userData;
      const f = estopActive() ? false : actOn(it, 'heat');
      const on = f !== null ? f : running;
      ov.T += ((on ? OVEN_SET : T_ROOM) - ov.T) * Math.min(1, dt * (on ? 0.35 : 0.04));
      ud.glow.emissiveIntensity = Math.max(0.05, Math.min(2.2, (ov.T - 300) / 260));
      const inside = wps.filter((w) => w.state === 'conv' && (() => { const [lx, lz] = local(it, w.m.position.x, w.m.position.z); return Math.abs(lx) < it.w / 2 - 20 && Math.abs(lz) < it.h / 2 - 80; })());
      ov.cur = inside[0] || null;
      for (const w of inside) { w.inOven = it; w.T = (w.T ?? T_ROOM) + (ov.T - (w.T ?? T_ROOM)) * Math.min(1, dt * 0.75); if (w.T > 800 && !w.hardened) { w.hardened = true; ov.n++; } }
      const D = ud.disp, txt = `${Math.round(ov.T)} °C`;
      if (D.last !== txt) { D.last = txt; const c = D.cv.getContext('2d'); c.fillStyle = '#0b0f14'; c.fillRect(0, 0, 128, 64); c.fillStyle = ov.T > 800 ? '#ff8a3d' : '#7fd1a8'; c.font = 'bold 30px system-ui'; c.textAlign = 'center'; c.fillText(txt, 64, 44); D.tex.needsUpdate = true; }
    }
    if (ovens.length) for (const w of wps) {
      if (w.T == null) continue;
      if (!ovens.some((ov) => ov.cur && w.inOven === ov.it && ov.cur.conv === w.conv && w.state === 'conv' && (() => { const [lx, lz] = local(ov.it, w.m.position.x, w.m.position.z); return Math.abs(lx) < ov.it.w / 2 - 20 && Math.abs(lz) < ov.it.h / 2 - 80; })())) {
        const rad = 3e-12 * ((w.T + 273) ** 4 - 293 ** 4); // Strahlungsanteil
        w.T = Math.max(T_ROOM, w.T - ((w.T - T_ROOM) * 0.045 + rad) * dt);
      }
      // Glühfarbe: dunkelrot (≈ 550 °C) → kirschrot → orange (≈ 900 °C)
      const g = Math.max(0, Math.min(1, (w.T - 480) / 450));
      if (g > 0 || w.hotMat) {
        if (!w.hotMat) { w.hotMat = w.m.material.clone(); w.m.material = w.hotMat; }
        if (!w.baseCol) w.baseCol = w.hotMat.color.clone();
        w.hotMat.color.copy(w.baseCol).lerp(tmpC.setRGB(0.16, 0.13, 0.12), Math.min(1, g * 2.5)); // Zunder: Oberfläche dunkelt
        w.hotMat.emissive.setRGB(0.9, 0.12 + g * 0.3, g * 0.03); w.hotMat.emissiveIntensity = g * 0.85;
      }
    }
    // Verpackungsstation: Teil in der Mitte wird angehalten, Schlitten fährt ab und setzt den Karton auf
    // Schweißstation: Teil wird angehalten, Brenner fährt die Naht ab (2 s), Funken fliegen ballistisch und verglühen
    for (const wd of welders) {
      const it = wd.it, ud = it.inner.userData;
      const w = wd.conv ? wps.find((q) => q.state === 'conv' && q.conv === wd.conv && !q.welded && Math.abs(q.s - wd.s) < 5) || null : null;
      wd.cur = w || wps.find((q) => q.state === 'conv' && q.conv === wd.conv && Math.abs(q.s - wd.s) < 140) || null;
      const f = estopActive() ? false : actOn(it, 'weld');
      const on = (f !== null ? f && !!w : !!w && running) && !wd.done;
      if (on) wd.t += dt; else if (!w) { wd.t = 0; wd.done = false; }
      // Brenner: absenken, Naht quer über das Teil fahren, wieder hoch
      const T = wd.t, lowered = w ? Math.min(1, T / 0.3) : Math.max(0, (ud.sled.position.y - (ud.top - 60)) / -380);
      const zs = T > 0.3 ? -100 + Math.min(1, (T - 0.3) / 1.6) * 200 : -100;
      ud.sled.position.set(0, ud.top - 60 - (w ? lowered : 0) * 380, zs);
      const arc = on && T > 0.3 && T < 1.9;
      ud.glow.intensity = arc ? (3e6 + Math.random() * 4e6) : 0;
      ud.glow.position.set(0, H_CONV + 170, zs);
      // Funken: aus dem Lichtbogen ausstoßen, Schwerkraft, Lebensdauer ~0,6 s
      const pos = ud.spark.geometry.attributes.position;
      let alive = 0;
      for (let i = 0; i < wd.sp.length; i++) {
        const q = wd.sp[i];
        if (q.life <= 0 && arc && Math.random() < 0.5) { q.x = 0; q.y = H_CONV + 170; q.z = zs; const a = Math.random() * Math.PI * 2, v = 600 + Math.random() * 1400; q.vx = Math.cos(a) * v; q.vz = Math.sin(a) * v * 0.6; q.vy = 300 + Math.random() * 900; q.life = 0.3 + Math.random() * 0.5; }
        if (q.life > 0) { q.life -= dt; q.vy -= G * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; if (q.y < 0) { q.y = 0; q.vy *= -0.3; q.vx *= 0.5; q.vz *= 0.5; } alive++; }
        pos.setXYZ(i, q.x, q.life > 0 ? q.y : -1e5, q.z);
      }
      pos.needsUpdate = true; ud.spark.material.opacity = alive ? 0.95 : 0;
      if (w && T >= 1.9 && !wd.done) {
        wd.done = true; w.welded = true; wd.n++;
        const seam = new THREE.Mesh(new THREE.BoxGeometry(14, 6, 200), seamMat);
        // Naht quer zur Laufrichtung (lokales z der Station) – in Weltrichtung drehen
        seam.position.y = 82; seam.rotation.y = it.g.rotation.y - w.m.rotation.y; w.m.add(seam);
      }
      if (w && wd.done && T >= 2.2) { /* Teil gibt frei: welded=true lässt es weiterlaufen */ }
    }
    for (const pk of packers) {
      const it = pk.it, ud = it.inner.userData;
      const inside = wps.filter((w) => w.state === 'conv' && (() => { const [lx, lz] = local(it, w.m.position.x, w.m.position.z); return Math.abs(lx) < 160 && Math.abs(lz) < it.h / 2 - 60; })());
      const w = pk.conv ? wps.find((q) => q.state === 'conv' && q.conv === pk.conv && !q.packed && Math.abs(q.s - pk.s) < 5) || null : null;
      pk.cur = inside[0] || null;
      const f = estopActive() ? false : actOn(it, 'pack');
      const go = f !== null ? f && !!w : !!w && running;
      if (go || pk.done) pk.t += dt; else if (!w) pk.t = 0;
      // Weg: 0–0,6 s absenken, 0,6–0,9 s aufsetzen, dann leer zurück; Karton erscheint neu nach dem Hub
      const T = pk.t, down = T < 0.6 ? T / 0.6 : T < 0.9 ? 1 : Math.max(0, 1 - (T - 0.9) / 0.5);
      ud.slide.position.y = ud.top - 420 - down * (ud.top - 420 - (H_CONV + 215));
      ud.carton.visible = T < 0.9;
      ud.lamp.material.emissiveIntensity = w ? 1.4 : 0.05;
      if (w && T >= 0.9 && !pk.done) {
        w.packed = true; pk.n++; pk.done = true;
        const c = new THREE.Group();
        c.add(new THREE.Mesh(new THREE.BoxGeometry(250, 200, 250), cartonMat));
        const tp = new THREE.Mesh(new THREE.BoxGeometry(256, 4, 60), tapeMat); tp.position.y = 101; c.add(tp);
        c.position.y = 20; c.traverse((o) => { o.castShadow = true; });
        w.m.add(c);
      }
      if (T >= 1.4) { pk.t = 0; pk.done = false; }
    }
    // Lackierkabine: Teil im Tunnel → Düsen sprühen, nach ausreichender Sprühdauer ist das Teil beschichtet
    for (const pt of painters) {
      const it = pt.it, ud = it.inner.userData;
      const inside = wps.filter((w) => w.state === 'conv' && (() => { const [lx, lz] = local(it, w.m.position.x, w.m.position.z); return Math.abs(lx) < it.w / 2 - 40 && Math.abs(lz) < it.h / 2 - 60; })());
      pt.cur = inside[0] || null;
      const f = estopActive() ? false : actOn(it, 'spray');
      const spray = f !== null ? f : !!(inside.some((w) => !w.painted) && running);
      pt.on += ((spray ? 1 : 0) - pt.on) * Math.min(1, dt * 10);
      ud.mist.forEach((c, i) => { c.material.opacity = pt.on * (0.32 + 0.1 * Math.sin(simT * 31 + i * 2)); c.scale.x = c.scale.z = 0.9 + 0.12 * Math.sin(simT * 23 + i); });
      ud.lamp.material.emissiveIntensity = spray ? 1.4 : 0.05;
      if (spray) for (const w of inside) if (!w.painted) {
        w.coatT = (w.coatT || 0) + dt;
        if (w.coatT > 1.1) { w.painted = true; pt.n++; w.col = coatName(it.p.val); if (!w.nok) w.m.material = pt.coat; }
      }
    }
    // Kontrollwaage: Teil liegt auf → Anzeige schwingt auf das Gewicht ein (gedämpft); außerhalb 470–530 g = Ausschuss
    for (const sc of scales) {
      const it = sc.it, ud = it.inner.userData, D = ud.disp;
      sc.cur = wps.find((w) => w.state === 'conv' && (() => { const [lx, lz] = local(it, w.m.position.x, w.m.position.z); return Math.abs(lx) < 180 && Math.abs(lz) < 300; })()) || null;
      const w = sc.cur;
      if (w && w.grams == null) { const id = w.id ?? 0; w.grams = id % 7 === 5 ? 548 + (id % 3) * 9 : 488 + ((id * 37) % 31); }
      const target = w ? w.grams : 0;
      sc.shown += (target - sc.shown) * Math.min(1, dt * 7);
      if (w && Math.abs(sc.shown - target) < 3 && !w.wInsp) { w.wInsp = true; sc.n++; if (w.grams < 470 || w.grams > 530) { w.overW = true; if (!w.nok) { w.nok = true; nokCount++; w.m.material = nokMat; logMsg('warn', `Waage ${it.p.ref || ''}: Teil ${w.id + 1} ${w.grams} g außerhalb Toleranz → Ausschuss`); } } }
      const txt = `${Math.max(0, Math.round(sc.shown))} g`, st = w && w.wInsp ? (w.overW ? 'nok' : 'ok') : '';
      if (D.last !== txt + st) {
        D.last = txt + st; const c = D.cv.getContext('2d');
        c.fillStyle = '#0e2a1d'; c.fillRect(0, 0, 256, 112);
        c.fillStyle = '#7dffb0'; c.font = 'bold 54px monospace'; c.textAlign = 'right'; c.fillText(txt, 240, 66);
        c.font = 'bold 22px sans-serif'; c.textAlign = 'left'; c.fillStyle = st === 'nok' ? '#ff6b6b' : st === 'ok' ? '#7dffb0' : '#4c8a68';
        c.fillText(st === 'nok' ? 'AUSSCHUSS' : st === 'ok' ? 'i. O.' : 'bereit', 14, 100);
        D.tex.needsUpdate = true;
      }
    }
    // Kamera-Prüfstation: jedes Teil wird einmal geprüft; jedes 5. Teil ist Ausschuss (n. i. O.)
    for (const cm of cams) {
      const it = cm.it, ud = it.inner.userData;
      cm.cur = wps.find((w) => w.state === 'conv' && (() => { const [lx, lz] = local(it, w.m.position.x, w.m.position.z); return Math.abs(lx) < it.w / 2 && Math.abs(lz) < it.h / 2 - 40; })()) || null;
      const w = cm.cur;
      if (w && !w.insp) {
        const [lx] = local(it, w.m.position.x, w.m.position.z);
        if (Math.abs(lx) < 90) {
          w.insp = true; w.nok = (w.id ?? 0) % 5 === 3; cm.flash = 0.35; cm.last = w.nok; cm.n++;
          if (w.nok) { nokCount++; w.m.material = nokMat; logMsg('warn', `Kamera ${cm.it.p.ref || ''}: Teil ${w.id + 1} n. i. O. → Ausschuss`); }
          else { const tag = box(70, 4, 70, okMat, 0, 82, 0); w.m.add(tag); }
        }
      }
      cm.flash = Math.max(0, cm.flash - dt);
      ud.ring.material.emissiveIntensity = cm.flash > 0 ? 2.2 : (running ? 0.35 : 0.1);
      const lc = cm.last === null ? 0x9aa0a8 : cm.last ? 0xe53935 : 0x4caf50;
      ud.lamp.material.color.setHex(lc); ud.lamp.material.emissive.setHex(lc); ud.lamp.material.emissiveIntensity = cm.last === null ? 0 : 0.8;
    }
    // Abschieber: Teil vor dem Zylinder seitlich abschieben
    for (const ps of pushers) {
      const it = ps.it;
      const inFront = (w) => w.state === 'conv' && (() => { const [lx, lz] = local(it, w.m.position.x, w.m.position.z); return lx > it.w / 2 - 50 && lx < it.w / 2 + 700 && Math.abs(lz) < it.h; })();
      const dir = () => { const [ax, az] = world(it, 0, 0), [bx, bz] = world(it, 1, 0); return [bx - ax, bz - az]; };
      const f = estopActive() ? false : actOn(it, 'ext');
      if (f !== null) {
        // FUP: ausfahren solange 1, sonst einfahren; beim Ausfahren wird ein Teil davor abgeschoben
        const target = f ? 1 : 0;
        ps.pos += Math.sign(target - ps.pos) * Math.min(Math.abs(target - ps.pos), dt * 1.6);
        if (f && ps.pos > 0.25) { const w = wps.find(inFront); if (w) { const d = dir(); release(w, d[0] * 1500, 0, d[1] * 1500, 0.4); } }
        it.inner.userData.rod.position.x = it.w * 0.25 + ps.pos * 450;
        continue;
      }
      ps.cool -= dt;
      const target = wps.find((w) => inFront(w) && (!(cams.length || scales.length) || w.nok));
      if (target && ps.cool <= 0 && !estopActive()) { ps.ext = 1; ps.cool = 2; const d = dir(); release(target, d[0] * 1500, 0, d[1] * 1500, 0.4); }
      ps.ext = Math.max(0, ps.ext - dt * 0.8);
      ps.pos = Math.sin(Math.min(1, ps.ext) * Math.PI);
      it.inner.userData.rod.position.x = it.w * 0.25 + ps.pos * 450;
    }
    // Portal-Umsetzer: Teil am Abholplatz A greifen, anheben, zur Ablage B fahren, absenken, loslassen
    // (das Teil fällt dann physikalisch auf das, was darunter steht: Förderer, Behälter oder Boden)
    for (const ga of gantries) {
      const it = ga.it, ud = it.inner.userData, xA = -it.w / 2 + 300, xB = it.w / 2 - 300, Z = 410, V = 1400;
      const stop = estopActive() || manual || fupOn(it, 'hold') === true;
      const [ax, az] = world(it, xA, 0);
      ga.avail = wps.find((w) => w.state === 'conv' && Math.hypot(w.m.position.x - ax, w.m.position.z - az) < 300) || null;
      const toward = (tx, sp) => { const d = tx - ga.x; ga.x += Math.sign(d) * Math.min(Math.abs(d), sp * dt); return Math.abs(tx - ga.x) < 1; };
      const zTo = (t, sp) => { const d = t - ga.zd; ga.zd += Math.sign(d) * Math.min(Math.abs(d), sp * dt); return Math.abs(t - ga.zd) < 0.001; };
      if (!stop) {
        if (ga.ph === 'idle') { if (toward(xA, V) && zTo(0, 2.5) && ga.avail && running) { ga.wp = ga.avail; ga.wp.state = 'held'; ga.wp.conv = null; ga.ph = 'down'; } }
        else if (ga.ph === 'down') { if (zTo(1, 2.2)) { ga.grip += dt * 4; if (ga.grip >= 1) { ga.grip = 1; ga.ph = 'up'; } } }
        else if (ga.ph === 'up') { if (zTo(0, 2.2)) ga.ph = 'move'; }
        else if (ga.ph === 'move') { if (toward(xB, V)) ga.ph = 'drop'; }
        else if (ga.ph === 'drop') { if (zTo(0.75, 2.2)) { ga.grip -= dt * 4; if (ga.grip <= 0) { ga.grip = 0; if (ga.wp) { ga.wp.conv = null; release(ga.wp, 0, 0, 0, 0); ga.wp.spin = 0; } ga.wp = null; ga.ph = 'back'; } } }
        else if (ga.ph === 'back') { if (zTo(0, 2.2) && toward(xA, V)) ga.ph = 'idle'; }
      }
      ud.car.position.x = ga.x;
      ud.zax.position.y = -ga.zd * Z;
      const f = 150 - ga.grip * 25; ud.fingers[0].position.x = -f; ud.fingers[1].position.x = f;
      if (ga.wp && ga.ph !== 'down') {
        const [wx, wz] = world(it, ga.x, 0);
        ga.wp.m.position.set(wx, ud.top - 810 - ga.zd * Z, wz);
      } else if (ga.wp && ga.ph === 'down') {
        const [wx, wz] = world(it, ga.x, 0); ga.wp.m.position.x += (wx - ga.wp.m.position.x) * Math.min(1, dt * 8); ga.wp.m.position.z += (wz - ga.wp.m.position.z) * Math.min(1, dt * 8);
      }
    }
    // Bohrer: per FUP „Bohren“ → Spindel dreht, Kopf fährt ab; Teil darunter wird gebohrt
    for (const d of drills) {
      const it = d.it, ud = it.inner.userData;
      const f = actOn(it, 'on'); d.auto = f === null && !!d.conv;
      if (d.hold && !(d.hold.state === 'conv' && d.hold.conv === d.conv && Math.abs(d.hold.s - d.s) < 5)) d.hold = null;
      const on = estopActive() ? false : f !== null ? f : !!(d.hold && !d.hold.drilled && running);
      const [bx, bz] = world(it, 60, 0);
      const under = wps.find((w) => (w.state === 'conv' || w.state === 'held') && Math.hypot(w.m.position.x - bx, w.m.position.z - bz) < 230);
      d.under = under || null;
      const target = on ? 1 : 0;
      d.pos += Math.sign(target - d.pos) * Math.min(Math.abs(target - d.pos), dt * (on ? 0.7 : 1.4));
      ud.head.position.y = 1700 - d.pos * 520;
      if (on) ud.bit.rotation.y += dt * 40;
      if (under && d.pos > 0.95 && !under.drilled) {
        under.drilled = true; under.processed = true; d.n++;
        const hole = cyl(40, 6, mat(0x1d1d1f), 14); hole.position.y = 82; under.m.add(hole);
      }
    }
    // Hubtisch
    for (const l of lifts) { const f = actOn(l.it, 'up'); if (f === null) continue; l.pos += Math.sign((f ? 1 : 0) - l.pos) * Math.min(Math.abs((f ? 1 : 0) - l.pos), dt * 0.8); l.it.inner.userData.table.position.y = H_CONV - 30 - (1 - l.pos) * 400; }
    // ---- Physik: Rutsche (Hangabtrieb minus Gleitreibung) und freier Fall (Schwerkraft, Aufprall, Reibung)
    const MU_CHUTE = 0.18, MU_FLOOR = 0.55, BOUNCE = 0.28;
    for (const w of wps) if (w.state === 'chute') {
      const q = w.ch, sl = q.inner.userData.slope;
      w.v = Math.min(2500, w.v + G * (Math.sin(sl.th) - MU_CHUTE * Math.cos(sl.th)) * dt);
      w.s += w.v * dt;
      // Stoß auf ein Teil weiter unten auf derselben Rutsche: nicht durchdringen, Geschwindigkeit angleichen (unelastisch)
      const ahead = wps.filter((o) => o !== w && o.state === 'chute' && o.ch === q && o.s > w.s - w.v * dt);
      for (const o of ahead) if (w.s > o.s - 230) { w.s = o.s - 230; const vm = (w.v + o.v) / 2; w.v = Math.min(w.v, vm); o.v = Math.max(o.v, vm); }
      const L = q.w / Math.cos(sl.th);
      const lx = -q.w / 2 + Math.min(w.s, L) * Math.cos(sl.th);
      const [px, pz] = world(q, lx, 0);
      w.m.position.set(px, sl.yTop - Math.min(w.s, L) * Math.sin(sl.th) + 85, pz);
      w.m.rotation.set(0, -q.g.rotation.y, -sl.th * (q.mir ? -1 : 1));
      if (w.s >= L) { const [ax, az] = world(q, 0, 0), [bx, bz] = world(q, 1, 0); release(w, (bx - ax) * w.v * Math.cos(sl.th), -w.v * Math.sin(sl.th), (bz - az) * w.v * Math.cos(sl.th)); w.spin = 0; }
    }
    for (const w of wps) if (w.state === 'fall') {
      const P = w.m.position;
      // Auflage: solange das Teil noch über einem Förderer liegt, trägt dieser es (Kippkante)
      // ein anderer Förderer (z. B. seitlich beim Abschieben) hat Vorrang vor dem Herkunftsband
      const belt = convs.find((c) => c !== w.from && onConv(c, P.x, P.z, -60)) || (w.from && onConv(w.from, P.x, P.z, -60) ? w.from : null);
      const onBelt = !!belt;
      w.vel.y -= G * dt;
      P.addScaledVector(w.vel, dt);
      const av = onBelt ? null : agvUnder(P.x, P.z);
      const sk = av ? null : sinkUnder(P.x, P.z, -40);
      let floorY = onBelt || av ? H_CONV + 80 : sk ? (sk.it.fam === 'bin' ? 110 : 200) : 80;
      // liegt schon ein Teil am Boden darunter? → darauf landen (Haufen statt Durchdringen)
      if (!onBelt && !sk && !av) {
        const pileAt = () => { let y = 80; for (const o of wps) if (o !== w && o.state === 'floor' && Math.abs(o.m.position.x - P.x) < 200 && Math.abs(o.m.position.z - P.z) < 200) y = Math.max(y, o.m.position.y + 160); return y; };
        floorY = pileAt();
        // höher als zwei Lagen kippt das Teil seitlich vom Haufen herunter
        for (let n = 0; n < 4 && floorY > 300 && P.y <= floorY; n++) { const a = Math.random() * Math.PI * 2; P.x += Math.cos(a) * 230; P.z += Math.sin(a) * 230; floorY = pileAt(); }
      }
      if (!onBelt) { w.m.rotation.x += w.spin * dt; w.m.rotation.z += w.spin * 0.6 * dt; }
      if (P.y <= floorY) {
        P.y = floorY;
        if (sk && !onBelt) { stackInto(sk, w); continue; }
        if (av) { av.load = w; w.state = 'agv'; w.vel.set(0, 0, 0); w.m.rotation.set(0, 0, 0); av.t = 0; continue; }
        if (onBelt) {
          w.vel.y = 0;
          // auf einem fremden Förderer: Rollenreibung bremst die Querbewegung, danach übernimmt das Band das Teil
          if (belt !== w.from) {
            w.push = (w.push || 0) - dt;
            if (w.push <= 0) {
              const sp = Math.hypot(w.vel.x, w.vel.z), dv = 0.35 * G * dt;
              if (sp <= Math.max(dv, 120)) {
                const q = onConv(belt, P.x, P.z, 0);
                if (q) { w.state = 'conv'; w.conv = belt; w.s = Math.max(0, q.s); w.from = null; w.m.rotation.set(0, 0, 0); P.y = H_CONV + 80; }
              } else { w.vel.x *= (sp - dv) / sp; w.vel.z *= (sp - dv) / sp; }
            }
          }
          continue;
        }
        if (w.vel.y < -700) { w.vel.y = -w.vel.y * BOUNCE; w.vel.x *= 0.6; w.vel.z *= 0.6; w.spin *= 0.5; }
        else {
          // rutscht aus: Gleitreibung bremst mit μ·g
          w.vel.y = 0;
          const sp = Math.hypot(w.vel.x, w.vel.z), dv = MU_FLOOR * G * dt;
          if (sp <= dv) { w.state = 'floor'; w.t = 0; scrap++; logMsg('err', `Teil ${w.id + 1} ist auf den Hallenboden gefallen`); w.m.rotation.set(0, w.m.rotation.y, 0); }
          else { w.vel.x *= (sp - dv) / sp; w.vel.z *= (sp - dv) / sp; }
        }
      }
    }
    // FTS: wartet an der Ladestation, fährt beladen mit Anfahr-/Bremsrampe zur Abgabe, Rollen schieben das Teil ab, leer zurück
    for (const a of agvs) {
      const it = a.it, ud = it.inner.userData, A = 600, VMAX = 1100, xL = -it.w / 2 + 430, xU = it.w / 2 - 430;
      const stop = estopActive() || !running;
      const drive = (to) => {
        const d = to - a.x, dist = Math.abs(d);
        const vCap = Math.sqrt(2 * A * dist);
        a.v = stop ? Math.max(0, a.v - 2 * A * dt) : Math.min(VMAX, vCap, a.v + A * dt);
        const st = Math.min(dist, a.v * dt); a.x += Math.sign(d) * st;
        return dist - st < 1;
      };
      if (a.ph === 'wait' && a.load) { a.t += dt; if (a.t > 0.6 && !stop) a.ph = 'go'; }
      else if (a.ph === 'go') { if (drive(xU)) { a.v = 0; a.ph = 'unload'; a.ux = 0; } }
      else if (a.ph === 'unload' && !stop) {
        a.ux += 600 * dt;
        if (a.ux > 470) { const w = a.load; const [x1, z1] = world(it, a.x + 520, 0), [x0, z0] = world(it, a.x, 0); const L2 = Math.hypot(x1 - x0, z1 - z0) || 1; w.m.position.set(x1, H_CONV + 80, z1); release(w, (x1 - x0) / L2 * 600, 0, (z1 - z0) / L2 * 600, 0.3); a.load = null; a.n++; a.ph = 'back'; }
      }
      else if (a.ph === 'back') { if (drive(xL)) { a.v = 0; a.ph = 'wait'; a.t = 0; } }
      ud.veh.position.x = a.x;
      ud.lamp.material.emissiveIntensity = a.v > 1 ? (Math.sin(simT * 12) > 0 ? 1.6 : 0.1) : 0.05;
      ud.field.material.color.setHex(stop && a.ph !== 'wait' ? 0xef4444 : 0x22c55e);
      if (a.load) { const [px, pz] = world(it, a.x + (a.ph === 'unload' ? a.ux : 0), 0); a.load.m.position.set(px, H_CONV + 80, pz); }
    }
    // Hochregallager: Regalbediengerät holt Teile vom Übergabeplatz und lagert sie Fach für Fach ein
    for (const sk of racks) {
      const R2 = sk.rk, L = R2.L, it = sk.it, ud = it.inner.userData;
      const move = (key, to, v) => { const d = to - R2[key], st = v * dt; if (Math.abs(d) <= st) { R2[key] = to; return true; } R2[key] += Math.sign(d) * st; return false; };
      const sp = estopActive() ? 0 : 1;
      if (R2.ph === 'idle' && R2.q.length) { R2.cur = R2.q.shift(); R2.ph = 'toPick'; }
      if (sp && R2.ph === 'toPick') { const a = move('x', L.xIn, 1500), b = move('y', 90, 900), c = move('z', 0, 700); if (a && b && c) R2.ph = 'lift'; }
      else if (sp && R2.ph === 'lift') { if (move('y', 190 - 80 + 30, 500)) {
        const i = R2.slot = sk.n - R2.q.length - 1, per = L.cols * L.levels, k2 = i % L.slots;
        if (i >= L.slots && !R2.full) { R2.full = true; logMsg('warn', `Hochregallager ${it.p.ref || ''} voll (${L.slots} Fächer) – Teile werden doppelt belegt`.replace('  ', ' ')); }
        const side = k2 < per ? 1 : -1, j = k2 % per;
        R2.tx = L.x0 + (j % L.cols + 0.5) * L.dx; R2.ty = L.yOf(Math.floor(j / L.cols)) + 15; R2.tz = side * (L.zIn + L.zOut) / 2;
        R2.ph = 'toSlot'; } }
      else if (sp && R2.ph === 'toSlot') { const c = move('z', 0, 700); const a = c && move('x', R2.tx, 1500), b = move('y', R2.ty, 900); if (a && b && c) R2.ph = 'put'; }
      else if (sp && R2.ph === 'put') { if (move('z', R2.tz, 600) && move('y', R2.ty - 25, 200)) { const w = R2.cur; w.state = 'stacked'; const [px, pz] = world(it, R2.tx, R2.tz); w.m.position.set(px, R2.ty - 15 + 80, pz); R2.cur = null; R2.ph = 'back'; } }
      else if (sp && R2.ph === 'back') { if (move('z', 0, 700)) R2.ph = 'idle'; }
      ud.mast.position.x = R2.x; ud.car.position.y = R2.y; ud.fork.position.z = R2.z;
      ud.lamp.material.emissiveIntensity = R2.ph !== 'idle' ? 1.4 : 0.05;
      if (R2.cur && ['toSlot', 'put'].includes(R2.ph) || (R2.cur && R2.ph === 'lift' && R2.y >= 190 - 80)) { const [px, pz] = world(it, R2.x, R2.z); R2.cur.m.position.set(px, R2.y + 80, pz); }
    }
    // am Boden liegende Teile nach einer Weile wegräumen
    for (const w of wps) if (w.state === 'floor') { w.t += dt; if (w.t > 25) w.state = 'done'; }
    // Roboter
    for (const rb of robots) stepRobot(rb, dt);
    // Stationen
    for (const st of stations) {
      const ud = st.it.inner.userData;
      if (st.wp && st.t > 0) {
        st.t -= dt;
        if (ud.spindle) ud.spindle.rotation.y += dt * 30;
        if (ud.head) ud.head.position.y = 1500 - Math.sin(Math.min(1, (3 - st.t) / 3) * Math.PI) * 300;
        if (ud.lamp) { ud.lamp.material.color.setHex(0xffd34d); ud.lamp.material.emissive.setHex(0xffb300); ud.lamp.material.emissiveIntensity = 0.7; }
      } else if (ud.lamp) { ud.lamp.material.color.setHex(0x4caf50); ud.lamp.material.emissive.setHex(0x2e7d32); ud.lamp.material.emissiveIntensity = running ? 0.6 : 0.1; }
    }
    // Sensoren (Lichtschranke / Lichtgitter)
    for (const sn of sensors) {
      let hit = wps.some((w) => w.state !== 'done' && (() => { const [lx, lz] = local(sn, w.m.position.x, w.m.position.z); return Math.abs(lx) < sn.w / 2 && Math.abs(lz) < 200; })());
      if (sn.dirty) hit = true; // verschmutzte Optik: Strahl dauerhaft unterbrochen
      const ud = sn.inner.userData;
      if (ud.beam) { ud.beam.material.color.setHex(hit ? 0xff5252 : 0x4caf50); ud.beam.material.emissive.setHex(hit ? 0xff0000 : 0x2e7d32); }
      if (ud.beams) ud.beams.children.forEach((b) => b.material.emissiveIntensity = hit ? 1.4 : 0.6);
      sn.hit = hit;
      if (sch && sn.p.ref) sch.sim.setExternal(sn.p.ref, hit);
    }
    // Pult-Taster Start/Stopp betätigen die Taster „EIN“/„AUS“ im verknüpften Stromlaufplan
    if (sch) for (const pn of panels) for (const [k, type, re] of [['start', 'pb_no', /^(EIN|START)$/i], ['stop', 'pb_nc', /^(AUS|STOPP?)$/i]]) {
      const key = `${pn.p.id}:${k}`, on = !!pressed.get(key), was = !!panelSch.get(key);
      if (on === was) continue;
      panelSch.set(key, on);
      const tgt = sch.sim.parts.map((x) => x.part).find((q) => q.type === type && re.test((q.val || '').trim()));
      if (tgt) (on ? sch.sim.press(tgt) : sch.sim.release(tgt));
    }
    // Not-Halt-Säulen mit gleichem BMK im Stromlaufplan betätigen
    if (sch) for (const e of estops) if (e.it.p.ref) sch.sim.setExternal(e.it.p.ref, e.on);
    // Schutztüren
    for (const g of gates) {
      g.ang += ((g.open ? 1.6 : 0) - g.ang) * Math.min(1, dt * 4);
      g.it.inner.userData.leaf.rotation.y = -g.ang;
      if (sch && g.it.p.ref) sch.sim.setExternal(g.it.p.ref, g.open);
    }
    // Abgearbeitete Teile entfernen
    for (let i = wps.length - 1; i >= 0; i--) if (wps[i].state === 'done') { scene.remove(wps[i].m); wps.splice(i, 1); }
    const stacked = wps.filter((w) => w.state === 'stacked');
    if (stacked.length > 160) { const old = stacked[0]; scene.remove(old.m); wps.splice(wps.indexOf(old), 1); } // Sicherheitsgrenze (Behälter tauschen sonst selbst)
    updateTowers();
    updateStatus();
  }

  // ---- Roboter: einfache Pick-&-Place-Logik mit Gelenkanimation (2-Gelenk-IK)
  function poseFor(rb, x, y, z) {
    const base = rb.it.g.position;
    const dx = x - base.x, dz = z - base.z;
    const yaw = Math.atan2(-dz, dx);
    const L1 = rb.rig.L1, L2 = 1200;
    const rx = Math.hypot(dx, dz) - 150, ry = y + 300 - rb.rig.base;
    const d = Math.min(L1 + L2 - 1, Math.max(250, Math.hypot(rx, ry)));
    const cl = (v) => Math.max(-1, Math.min(1, v));
    const t1 = Math.atan2(ry, rx) + Math.acos(cl((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
    const g = Math.acos(cl((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2)));
    const psi = t1 - (Math.PI - g);
    return { yaw, sz: t1 - Math.PI / 2, ez: psi - t1 + Math.PI / 2 };
  }
  function applyPose(rb, ps) {
    rb.rig.turret.rotation.y = ps.yaw - rb.it.g.rotation.y;
    rb.rig.shoulder.rotation.z = ps.sz;
    rb.rig.elbow.rotation.z = ps.ez;
    rb.rig.wrist.rotation.z = -(ps.sz + ps.ez);
  }
  const homePose = (rb) => { const b = rb.it.g.position, a = rb.pose ? rb.pose.yaw : -rb.it.g.rotation.y; return { ...poseFor(rb, b.x + Math.cos(a) * 1300, 1500, b.z - Math.sin(a) * 1300), yaw: a }; };
  const reach = 2700;
  const inReach = (rb, x, z) => Math.hypot(x - rb.it.g.position.x, z - rb.it.g.position.z) < reach;
  function gripWorld(rb) { const v = new THREE.Vector3(); rb.rig.grip.getWorldPosition(v); return v; }
  function stepRobot(rb, dt) {
    const lerp = (a, b, t) => a + (b - a) * t;
    if (rb.state === 'idle') {
      rb.wait -= dt;
      if (rb.wait > 0 || manual) return; // Handbetrieb: Roboter startet keine neuen Aufträge
      // 1) fertiges Teil aus einer Station holen
      const done = stations.find((s) => s.wp && s.t <= 0 && inReach(rb, s.it.g.position.x, s.it.g.position.z));
      const blocked = wps.find((w) => w.state === 'conv' && w.blocked && inReach(rb, w.m.position.x, w.m.position.z));
      let src = null;
      if (done) src = { wp: done.wp, station: done, pos: done.wp.m.position.clone() };
      else if (blocked) src = { wp: blocked, pos: blocked.m.position.clone() };
      if (!src) return;
      // Ziel bestimmen
      let dst = null;
      if (!src.station) {
        const freeSt = stations.find((s) => !s.wp && inReach(rb, s.it.g.position.x, s.it.g.position.z));
        if (freeSt) dst = { station: freeSt, pos: new THREE.Vector3(freeSt.it.g.position.x, freeSt.it.fam === 'machine' ? 1200 : 960, freeSt.it.g.position.z) };
      }
      if (!dst && src.wp.processed && !src.station) {
        const sink = sinks.find((s) => inReach(rb, s.it.g.position.x, s.it.g.position.z));
        if (sink) dst = { sink, pos: new THREE.Vector3(sink.it.g.position.x, 350, sink.it.g.position.z) };
      }
      if (!dst) {
        const fromConv = src.wp.conv;
        const nextConv = convs.find((c) => c !== fromConv && (() => { const [sx, sz] = posOn(c, 150); return inReach(rb, sx, sz) && !wps.some((o) => o.conv === c && o.state === 'conv' && o.s < 450); })() && !feeders.includes(c));
        if (nextConv) { const [sx, sz] = posOn(nextConv, 150); dst = { conv: nextConv, pos: new THREE.Vector3(sx, H_CONV + 80, sz) }; }
        else {
          const sink = sinks.find((s) => inReach(rb, s.it.g.position.x, s.it.g.position.z));
          if (sink) dst = { sink, pos: new THREE.Vector3(sink.it.g.position.x, 350, sink.it.g.position.z) };
        }
      }
      if (!dst) { rb.wait = 0.5; return; }
      src.wp.state = 'reserved';
      if (src.station) src.station.wp = null;
      rb.job = { src, dst };
      rb.state = 'toPick'; rb.t = 0; rb.from = { ...rb.pose }; rb.to = poseFor(rb, src.pos.x, src.pos.y + 120, src.pos.z);
    } else {
      rb.t += dt / 1.1;
      const t = Math.min(1, rb.t), e = t * t * (3 - 2 * t);
      let dy = rb.to.yaw - rb.from.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
      rb.pose = { yaw: rb.from.yaw + dy * e, sz: lerp(rb.from.sz, rb.to.sz, e), ez: lerp(rb.from.ez, rb.to.ez, e) };
      applyPose(rb, rb.pose);
      if (rb.carry) { const gp = gripWorld(rb); rb.carry.m.position.set(gp.x, gp.y - 300, gp.z); }
      if (t >= 1) {
        if (rb.state === 'toPick') {
          rb.carry = rb.job.src.wp; rb.carry.state = 'held';
          rb.state = 'toPlace'; rb.t = 0; rb.from = { ...rb.pose };
          const d = rb.job.dst.pos; rb.to = poseFor(rb, d.x, d.y + 300, d.z);
        } else if (rb.state === 'toPlace') {
          const w = rb.carry, d = rb.job.dst;
          rb.carry = null;
          if (d.station) { d.station.wp = w; d.station.t = 3; w.processed = true; w.state = 'station'; w.m.position.copy(d.pos).add(new THREE.Vector3(0, 80, 0)); }
          else if (d.conv) { w.state = 'conv'; w.conv = d.conv; w.s = 150; w.blocked = false; }
          else stackInto(d.sink, w); // sichtbar lagenweise auf Palette/Behälter stapeln (zählt als Gut-/Ausschussteil)
          rb.state = 'home'; rb.t = 0; rb.from = { ...rb.pose }; rb.to = homePose(rb);
        } else { rb.state = 'idle'; rb.wait = 0.2; }
      }
    }
  }
  function updateTowers() {
    const stop = !running || gates.some((g) => g.open) || (sch && sch.sim.short) || estopActive();
    const blocked = wps.some((w) => w.blocked);
    // Leuchtmelder an der Schaltschranktür
    const drives = convs.filter((c) => !c.grav && c.p.ref).sort((a, b) => a.p.ref.localeCompare(b.p.ref, 'de', { numeric: true }));
    const err = !!fault || estopActive() || gates.some((g) => g.open) || !!(sch && (sch.sim.short || sch.sim.tripped.size));
    const blink = Math.floor(performance.now() / 400) % 2 === 0;
    for (const cb of items.filter((it) => it.fam === 'cabinet')) {
      const L = cb.inner.userData.lamps; if (!L) continue;
      const set = (l, on) => { l.material.emissiveIntensity = on ? 1.6 : 0; l.material.color.copy(on ? l.userData.on : l.userData.off); };
      set(L[0], running && !estopActive());
      set(L[1], err && blink);
      for (let i = 2; i < L.length; i++) { const c = drives[i - 2]; L[i].visible = L[i].userData.ring.visible = !!c; if (c) set(L[i], running && convRunning(c)); }
    }
    for (const t of towers) {
      const L = t.inner.userData.lamps;
      const fg = fupOn(t, 'g'), fy = fupOn(t, 'y'), fr = fupOn(t, 'r');
      if (fg !== null || fy !== null || fr !== null) { L.g.material.emissiveIntensity = fg ? 1.2 : 0.05; L.y.material.emissiveIntensity = fy ? 1.2 : 0.05; L.r.material.emissiveIntensity = fr || estopActive() ? 1.2 : 0.05; continue; }
      L.g.material.emissiveIntensity = !stop && !blocked ? 1.2 : 0.05;
      L.y.material.emissiveIntensity = !stop && blocked ? 1.2 : 0.05;
      L.r.material.emissiveIntensity = stop ? 1.2 : 0.05;
    }
  }
  // Live-Signale: alle Sensoren/Taster (Eingänge) und Antriebe – grün = 1
  let sigT = 0;
  // Zeitverlauf: je Signal die letzten 20 s (alle 0,25 s ein Wert) als Impulsdiagramm
  const sigHist = new Map(), HIST = 80;
  let sigLast = 0;
  let sigIO = null;
  function renderSignals() {
    sigIO = plantIO(parts);
    const rows = [];
    for (const c of convs) rows.push([`${c.p.ref || 'Förderer'}: läuft`, running && convRunning(c), 'Antrieb']);
    for (const sg of sigIO.signals) rows.push([sg.label, !!sigVals.get(sg.key), 'Eingang']);
    // in Simulationszeit abtasten (unabhängig von der Bildrate; bei Tempo 2× entsprechend schneller)
    if (running) { let n = 0; while (simT - sigLast >= 0.25 && n++ < 8) { sigLast += 0.25; for (const [l, on] of rows) { const h = sigHist.get(l) || []; h.push(on ? 1 : 0); if (h.length > HIST) h.shift(); sigHist.set(l, h); } } if (simT - sigLast >= 0.25) sigLast = simT; }
    if (sigPanel.hidden) return;
    if (!rows.length) { sigPanel.replaceChildren(el('div', { class: 'p3d-h' }, 'Signale'), el('div', { class: 'muted' }, 'Keine Sensoren oder Antriebe im Plan.')); return; }
    const trace = (h) => {
      if (!h || !h.length) return '';
      const W = 96, dx = W / HIST, x0 = W - h.length * dx, y = (v) => (v ? 2 : 12);
      let d = `M${x0.toFixed(1)} ${y(h[0])}`;
      h.forEach((v, i) => { const x = (x0 + i * dx).toFixed(1); if (i && v !== h[i - 1]) d += `L${x} ${y(h[i - 1])}L${x} ${y(v)}`; });
      d += `L${W} ${y(h[h.length - 1])}`;
      return `<svg viewBox="0 0 ${W} 14" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`;
    };
    sigPanel.replaceChildren(el('div', { class: 'p3d-h' }, `Signale · ${rows.filter((r) => r[1]).length} von ${rows.length} aktiv`, el('small', null, ' · Verlauf 20 s')),
      ...rows.map(([l, on, k]) => el('div', { class: `p3d-sg ${on ? 'on' : ''}`, title: k }, el('i'), el('span', null, l), el('em', { html: trace(sigHist.get(l)) }), el('b', null, on ? '1' : '0'))));
  }
  function updateStatus() {
    const nowT = performance.now(); if (nowT - sigT >= 200) { sigT = nowT; renderSignals(); renderKpi(); }
    const done = sinks.reduce((s, q) => s + q.n, 0);
    info.textContent = `${running ? '● läuft' : '■ gestoppt'} · ${simT.toFixed(0)} s · ${wps.filter((w) => w.state !== 'stacked' && w.state !== 'floor').length} Teile unterwegs · ${done} fertig abgelegt${simT > 10 && done ? ` (${(done / simT * 60).toFixed(1).replace('.', ',')} Teile/min)` : ''}${nokCount ? ` · ${nokCount} Ausschuss` : ''}${scrap ? ` · ${scrap} heruntergefallen` : ''}${gates.some((g) => g.open) ? ' · Schutztür offen!' : ''}${fault ? ' · ⚠ Störung' : ''}${follow ? ` · Kamera folgt Teil ${follow.id + 1}` : ''}${manual ? ' · ✋ Handbetrieb' : ''}`;
    const me = motorsEl();
    if (me && sch) {
      const ms = items.filter((it) => it.p.ref && sch.sim.loadOn(it.p.ref) !== null);
      me.replaceChildren(...ms.map((it) => el('span', { class: `p3d-m ${sch.sim.loadOn(it.p.ref) ? 'on' : ''}` }, it.p.ref)));
    }
  }
  async function startSim() {
    if (!sch && nb.linkSch) { sch = await loadSchematic(); buildCtrl(); }
    feeders = startConvs();
    running = true; simBtn.textContent = '■ Stopp'; simBtn.classList.add('on'); logMsg('info', 'Simulation gestartet');
    if (!feeders.length && convs.length) feeders = [convs[0]];
  }
  function stopSim() { if (running) logMsg('info', 'Simulation gestoppt'); running = false; simBtn.textContent = '▶ Simulation'; simBtn.classList.remove('on'); updateTowers(); updateStatus(); }
  // ------------------------------------------------ Störungen (Fehlersuche üben)
  const FAULTS = {
    motor: { name: 'Motorschutz ausgelöst (Überlast)', why: 'Der Antrieb war überlastet; der Motorschutzschalter hat abgeschaltet. Das Band steht, Teile davor stauen sich.', fix: 'Motorschutz zurücksetzen' },
    sensor: { name: 'Optik verschmutzt', why: 'Der Lichtstrahl ist dauerhaft unterbrochen – der Sensor meldet immer „Teil da“ (im Signal-Verlauf als Dauer-1 zu sehen).', fix: 'Optik reinigen' },
    jam: { name: 'Teil verklemmt', why: 'Ein Werkstück hat sich zwischen Rollen und Seitenführung verkantet; nachfolgende Teile stauen sich dahinter.', fix: 'Teil lösen' },
  };
  let fault = null;
  function faultClick() {
    if (!running) { toast('Erst die Simulation starten – dann eine Störung auslösen.'); return; }
    if (fault) {
      // Auflösung: Kamera auf die Ursache, Infokarte zeigen
      focusOn(fault.it); showCard(fault.it); return;
    }
    const cand = [];
    for (const c of convs) if (!c.grav && convRunning(c) && wps.some((w) => w.conv === c)) cand.push(() => {
      c.fault = true;
      // verknüpfter Stromlaufplan: Motor blockiert → Strom steigt → Motorschutzschalter löst dort nach einigen Sekunden aus
      const blk = sch && c.p.ref ? sch.sim.parts.filter((x) => (x.part.ref || '').trim() === c.p.ref.trim() && /^motor/.test(x.part.type)).map((x) => x.part.id) : [];
      for (const id of blk) sch.sim.blocked.set(id, 0);
      return { kind: 'motor', it: c, blk, trBefore: sch ? new Set(sch.sim.tripped) : null };
    });
    for (const sn of sensors) if (sn.fam === 'barrier') cand.push(() => { sn.dirty = true; return { kind: 'sensor', it: sn }; });
    for (const w of wps) if (w.state === 'conv' && !w.conv.grav && w.s > 300 && w.s < convLen(w.conv) - 400) cand.push(() => { w.jam = true; w.m.rotation.y = 0.32; return { kind: 'jam', it: w.conv, w }; });
    if (!cand.length) { toast('Noch keine passende Stelle – kurz warten, bis Teile unterwegs sind.'); return; }
    fault = cand[Math.floor(Math.random() * cand.length)]();
    fault.t0 = simT; logMsg('err', `Störung: ${FAULTS[fault.kind].name}${fault.it && fault.it.p && fault.it.p.ref ? ' an ' + fault.it.p.ref : ''}`);
    faultBtn.textContent = '⚠ Lösung zeigen'; faultBtn.classList.add('on');
    toast('Störung ausgelöst! Finde die Ursache: Anlage beobachten, Signale ansehen, verdächtige Bauteile antippen.', { ms: 5000 });
  }
  function fixFault(silent = false) {
    if (!fault) return;
    const { kind, it, w } = fault;
    if (!silent) logMsg('info', `Störung behoben (${FAULTS[kind].name}) nach ${Math.round(simT - fault.t0)} s`);
    if (kind === 'motor') {
      it.fault = false;
      if (sch && fault.blk) {
        for (const id of fault.blk) sch.sim.blocked.delete(id);
        for (const id of [...sch.sim.tripped]) if (!fault.trBefore.has(id)) { sch.sim.tripped.delete(id); sch.sim.events.push('Motorschutz zurückgesetzt'); }
        sch.sim.step(0); buildCtrl();
      }
    }
    if (kind === 'sensor') it.dirty = false;
    if (kind === 'jam' && w) { w.jam = false; w.m.rotation.y = 0; }
    if (!silent) toast(`Störung behoben nach ${Math.round(simT - fault.t0)} s – die Anlage läuft weiter.`);
    fault = null;
    faultBtn.textContent = '⚠ Störung'; faultBtn.classList.remove('on');
  }
  // ------------------------------------------------ Kennzahlen (OEE = Verfügbarkeit × Leistung × Qualität)
  function renderKpi() {
    if (kpiPanel.hidden) return;
    const done = sinks.reduce((a, q) => a + q.n, 0), up = Math.max(0, simT - kpi.tDown);
    const A = simT > 0 ? up / simT : 1;
    const ideal = up / takt * Math.max(1, feeders.length);
    const L = ideal > 0.5 ? Math.min(1, done / ideal) : 0;
    const Q = done + scrap ? kpi.good / (done + scrap) : 1;
    const pct = (v) => `${Math.round(v * 100)} %`;
    const bar = (lab, v, hint) => el('div', { class: 'p3d-kbar' }, el('span', null, lab), el('i', null, el('u', { style: `width:${Math.round(v * 100)}%` })), el('b', null, pct(v)), hint ? el('small', null, hint) : null);
    const kwh = kpi.E / 3.6e6;
    kpiBody.replaceChildren(
      el('div', { class: 'p3d-h' }, 'Kennzahlen', el('small', null, ` · ${simT.toFixed(0)} s Laufzeit`)),
      el('div', { class: 'p3d-oee' }, el('b', null, simT > 5 ? pct(A * L * Q) : '–'), el('span', null, 'OEE (Gesamtanlageneffektivität)')),
      sparkKpi(),
      bar('Verfügbarkeit', A, `${kpi.tDown.toFixed(0)} s Stillstand`),
      bar('Leistung', L, `${done} von ${Math.round(ideal)} möglichen Teilen (Takt ${takt.toFixed(1).replace('.', ',')} s)`),
      bar('Qualität', Q, `${kpi.good} gut · ${nokCount} Ausschuss · ${scrap} heruntergefallen`),
      el('div', { class: 'p3d-kline' }, `Leistungsaufnahme ≈ ${(kpi.P / 1000).toFixed(2).replace('.', ',')} kW · Energie ${(kwh * 1000).toFixed(1).replace('.', ',')} Wh${kpi.good ? ` · ${(kwh * 1000 / kpi.good).toFixed(2).replace('.', ',')} Wh je Gutteil` : ''}`),
      kpi.lead.length ? (() => { const a = kpi.lead, avg = a.reduce((x, y) => x + y, 0) / a.length, f = (v) => v.toFixed(1).replace('.', ','); return el('div', { class: 'p3d-kline' }, `Durchlaufzeit je Teil Ø ${f(avg)} s (kürzeste ${f(Math.min(...a))} s · längste ${f(Math.max(...a))} s)`); })() : null,
      (() => { const b = convs.filter((c) => (c.qT || 0) > 0).sort((a, b2) => b2.qT - a.qT)[0]; if (!b || simT < 10 || b.qT / simT < 0.05) return el('div', { class: 'p3d-kline' }, 'Engpass: keiner – alle Förderer laufen frei'); return el('div', { class: 'p3d-kline warn' }, `Engpass: ${b.p.ref ? b.p.ref + ' ' : ''}${b.sym.name.replace(/\s*\(.*\)$/, '')} – Teile stauen sich ${Math.round(b.qT / simT * 100)} % der Zeit${b.grav ? ' (Pufferbahn: gewollt)' : ''}`); })(),
      kpi.air > 0 ? el('div', { class: 'p3d-kline' }, `Druckluft ≈ ${kpi.air.toFixed(1).replace('.', ',')} NL · ${(kpi.air / Math.max(1, simT) * 60).toFixed(1).replace('.', ',')} NL/min · Kosten ≈ ${(kpi.air / 1000 * 2.5).toFixed(3).replace('.', ',')} € (2,5 ct/m³)`) : '');
  }
  /** Schichtbericht als CSV (Semikolon, für Excel/Numbers): Kennzahlen, Behälter, Meldungen, Verlauf */
  async function shiftReport() {
    const title = (meta.title || 'Anlage').replace(/ – 3D$/, '');
    const done = sinks.reduce((a2, q) => a2 + q.n, 0), up = Math.max(0, simT - kpi.tDown);
    const A = simT > 0 ? up / simT : 1, ideal = up / takt * Math.max(1, feeders.length);
    const L = ideal > 0.5 ? Math.min(1, done / ideal) : 0, Q = done + scrap ? kpi.good / (done + scrap) : 1;
    const n = (v, d = 1) => Number(v).toFixed(d).replace('.', ',');
    const q = (t) => `"${String(t).replace(/"/g, '""')}"`;
    const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const rows = [
      ['Schichtbericht', title], ['Erstellt', new Date().toLocaleString('de-DE')], ['Laufzeit (s)', n(simT, 0)], [],
      ['Kennzahl', 'Wert'],
      ['OEE (%)', n(A * L * Q * 100)], ['Verfügbarkeit (%)', n(A * 100)], ['Leistung (%)', n(L * 100)], ['Qualität (%)', n(Q * 100)],
      ['Stillstand (s)', n(kpi.tDown, 0)], ['Fertige Teile', done], ['Gutteile', kpi.good], ['Ausschuss', nokCount], ['Heruntergefallen', scrap],
      ['Energie (Wh)', n(kpi.E / 3600)], ['Druckluft (NL)', n(kpi.air)], ['Durchlaufzeit Ø (s)', kpi.lead.length ? n(kpi.lead.reduce((x, y) => x + y, 0) / kpi.lead.length) : '–'], [],
      ['Ablage', 'Teile', 'davon n. i. O.', 'Wechsel (voll)'], ...sinks.map((sk) => [`${sk.it.p.ref || ''} ${sk.it.sym.name}`.trim(), sk.n, sk.bad || 0, sk.swaps || 0]), [],
      ['Förderer', 'Stauzeit (s)'], ...convs.map((c) => [`${c.p.ref || ''} ${c.sym.name}`.trim(), n(c.qT || 0, 0)]), [],
      ['Zeit (mm:ss)', 'Fertige Teile gesamt'], ...kpiHist.map((v, i) => [mmss((i + 1) * 5), v]), [],
      ['Zeit (mm:ss)', 'Art', 'Meldung'], ...logBuf.slice().reverse().map((m) => [mmss(m.t), { info: 'Info', warn: 'Warnung', err: 'Störung' }[m.level] || m.level, m.text]),
    ];
    const csv = '\ufeff' + rows.map((r) => r.map((c) => (typeof c === 'number' ? c : q(c))).join(';')).join('\r\n');
    const { offerFile } = await import('./editor-ui.js');
    offerFile(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${safeFileName(title)} – Schichtbericht.csv`, 'Schichtbericht');
  }
  /** Kleines Diagramm: fertige Teile pro Minute (gleitend über 30 s) */
  function sparkKpi() {
    if (kpiHist.length < 3) return el('div', { class: 'p3d-kline' }, 'Ausbringung: Verlauf erscheint nach ~15 s Laufzeit');
    const rate = kpiHist.map((v, i) => { const j = Math.max(0, i - 6); return i === j ? 0 : (v - kpiHist[j]) / ((i - j) * 5) * 60; });
    const max = Math.max(1, ...rate), W = 240, H = 46, n = rate.length;
    const pts = rate.map((v, i) => `${(i / (n - 1) * W).toFixed(1)},${(H - 3 - v / max * (H - 8)).toFixed(1)}`).join(' ');
    const svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="p3d-spark"><polygon points="0,${H} ${pts} ${W},${H}" fill="rgba(59,130,246,.18)"/><polyline points="${pts}" fill="none" stroke="#3b82f6" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
    const now = rate[n - 1];
    return el('div', { class: 'p3d-sparkbox' }, el('div', { class: 'p3d-sparkh' }, el('span', null, 'Ausbringung'), el('b', null, `${now.toFixed(1).replace('.', ',')} Teile/min`)), el('div', { html: svg }), el('small', null, `letzte ${Math.round((n - 1) * 5 / 60 * 10) / 10} min · Spitze ${max.toFixed(1).replace('.', ',')}/min`.replace('.', ',')));
  }
  function resetSim() {
    kpiHist.length = 0; kpiHistT = 0;
    logBuf.length = 0; logUnread = 0; if (logBtn) delete logBtn.dataset.badge; renderLog();
    Object.assign(kpi, { tDown: 0, E: 0, P: 0, good: 0, air: 0, lead: [] }); for (const c of convs) c.qT = 0; follow = null;
    sigHist.clear(); sigLast = 0; if (fault) fixFault(true);
    for (const w of wps) scene.remove(w.m);
    trailGrp.clear(); trailT = 0;
    wps.length = 0; produced = 0; simT = 0; spawnT = 0;
    for (const s of stations) { s.wp = null; s.t = 0; }
    for (const pk of packers) { pk.t = 0; pk.done = false; pk.n = 0; }
    for (const wd of welders) { wd.t = 0; wd.done = false; wd.n = 0; }
    for (const a of agvs) Object.assign(a, { x: -a.it.w / 2 + 430, v: 0, ph: 'wait', load: null, n: 0, t: 0 });
    for (const sk of racks) Object.assign(sk.rk, { q: [], cur: null, ph: 'idle', x: sk.rk.L.xIn, y: 90, z: 0, full: false });
    for (const s of sinks) { s.n = 0; s.bad = 0; s.fill = 0; s.swaps = 0; badgeDraw(s); }
    scrap = 0; nokCount = 0;
    for (const cm of cams) { cm.last = null; cm.n = 0; cm.cur = null; }
    for (const sp of stoppers) { sp.waiting = null; sp.open = 0; sp.wait = 0; }
    for (const tt of turns) { tt.wp = null; tt.ph = 'idle'; tt.ang = 0; tt.it.inner.userData.top.rotation.y = 0; }
    for (const rb of robots) { rb.state = 'idle'; rb.carry = null; rb.pose = homePose(rb); applyPose(rb, rb.pose); }
    if (sch) { const S = sch.sim.constructor; sch.sim = new S(sch.sim.sheets, sch.sim.A); buildCtrl(); }
    updateStatus();
  }
  for (const rb of robots) { rb.pose = null; rb.pose = homePose(rb); applyPose(rb, rb.pose); }
  // Stopper dem Förderer zuordnen, über dem er sitzt (Halteposition entlang der Förderstrecke)
  for (const sp of stoppers) for (const c of convs) { const q = onConv(c, sp.it.g.position.x, sp.it.g.position.z, 120); if (q) { sp.conv = c; sp.s = q.s; break; } }
  // Bohrer: Bohrposition auf dem Förderer darunter (im Automatikbetrieb hält das Teil dort an)
  for (const wd of welders) { const [bx, bz] = world(wd.it, 0, 0); for (const c of convs) { const q = onConv(c, bx, bz, 150); if (q) { wd.conv = c; wd.s = q.s; break; } } }
  for (const pk of packers) { const [bx, bz] = world(pk.it, 0, 0); for (const c of convs) { const q = onConv(c, bx, bz, 150); if (q) { pk.conv = c; pk.s = q.s; break; } } }
  for (const d of drills) { const [bx, bz] = world(d.it, 60, 0); for (const c of convs) { const q = onConv(c, bx, bz, 150); if (q) { d.conv = c; d.s = q.s; break; } } }

  // ------------------------------------------------ Schaltschrank öffnen (verknüpfter Aufbauplan)
  async function openCabinet() {
    if (!nb.linkCab) return;
    try {
      const data = await store.loadNotebook(nb.linkCab);
      if (!data) return;
      const { openCabinet3D } = await import('./cab3d.js');
      let wiring = null;
      if (data.nb.linkSch) {
        const sd = await store.loadNotebook(data.nb.linkSch);
        if (sd) { const { computeWiring } = await import('./cabwire.js'); try { wiring = computeWiring(data.pages[0].sch, sd.pages.map((p) => p.sch), 1 / (data.nb.cabScale || 5)); } catch (e) { /* */ } }
      }
      openCabinet3D(data.pages[0].sch, data.nb.cabScale || 5, { title: `${data.nb.name} – Innenleben`, wiring });
    } catch (e) { console.error(e); }
  }

  // ------------------------------------------------ Antippen
  const ray = new THREE.Raycaster();
  const pick = (cx2, cy2) => {
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((cx2 - r.left) / r.width) * 2 - 1, -((cy2 - r.top) / r.height) * 2 + 1), camera);
    const hits = ray.intersectObjects(items.filter((i) => i.visible).map((i) => i.g), true);
    // Werkstück angetippt? → Steckbrief mit „Verfolgen“
    const wh = ray.intersectObjects(wps.map((w) => w.m), true)[0];
    if (wh && (!hits.length || wh.distance <= hits[0].distance + 1)) { let m = wh.object; while (m && !wps.some((w) => w.m === m)) m = m.parent; const w = wps.find((q) => q.m === m); if (w) { showWp(w); return; } }
    if (!hits.length) { card.hidden = true; return; }
    let o = hits[0].object;
    while (o && !o.userData.part) o = o.parent;
    if (!o) return;
    showCard(items.find((i) => i.g === o));
  };
  // ------------------------------------------------ Werkstück-Steckbrief und Kamera-Verfolgung
  let follow = null;
  const showWp = (w) => {
    const where = { conv: `auf ${w.conv && w.conv.p.ref ? w.conv.p.ref + ' ' : ''}${w.conv ? w.conv.sym.name.replace(/\s*\(.*\)$/, '') : 'Förderer'}`, fall: 'fällt / rutscht', held: 'im Greifer', turn: 'auf dem Drehtisch', chute: 'auf der Rutsche', stacked: 'abgelegt im Behälter / auf der Palette', floor: 'auf dem Hallenboden (heruntergefallen)', station: 'in der Bearbeitungsstation', done: 'fertig' }[w.state] || w.state;
    const checks = [w.nok ? '✗ n. i. O. (Ausschuss)' : w.insp || w.wInsp ? '✓ geprüft i. O.' : null, w.grams != null ? `${w.grams} g` : null, w.labeled ? 'etikettiert' : null, w.painted ? 'lackiert' : null, w.packed ? 'verpackt' : null, w.welded ? 'geschweißt' : null, w.T != null ? `${Math.round(w.T)} °C${w.hardened ? ' · gehärtet' : ''}` : null, w.col ? `Farbe ${w.col}` : null, w.drilled ? 'gebohrt' : null].filter(Boolean);
    card.replaceChildren();
    card.innerHTML = `<b>Werkstück Nr. ${w.id + 1}</b><span>${w.cyl ? 'Zylinder Ø 210 × 160 mm' : 'Quader 210 × 210 × 160 mm'}</span><span>Zustand: ${where}${w.jam ? ' – verklemmt!' : ''}</span>${checks.length ? `<span>${checks.join(' · ')}</span>` : ''}<span>unterwegs seit ${Math.max(0, simT - (w.t0 || 0)).toFixed(0)} s</span>`;
    const fb = el('button', { class: 'ctx-btn primary', type: 'button' }, follow === w ? 'Nicht mehr verfolgen' : 'Kamera folgt dem Teil');
    fb.addEventListener('click', () => {
      follow = follow === w ? null : w; card.hidden = true;
      if (follow) { const off = camera.position.clone().sub(controls.target).normalize().multiplyScalar(2600); controls.target.copy(w.m.position); camera.position.copy(w.m.position).add(off); }
    });
    card.append(el('div', { class: 'p3d-cardbtns' }, fb));
    card.hidden = false;
  };
  const showCard = (it) => {
    const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    if (it.fam === 'gate') { const g = gates.find((q) => q.it === it); g.open = !g.open; logMsg(g.open ? 'warn' : 'info', `Schutztür ${it.p.ref || ''} ${g.open ? 'geöffnet – Anlage steht' : 'geschlossen'}`); }
    if (it.fam === 'cabinet' && nb.linkCab) { openCabinet(); return; }
    let state = '';
    if (sch && it.p.ref) { const on = sch.sim.loadOn(it.p.ref); if (on !== null) state = on ? 'Ein (Schütz angezogen)' : 'Aus'; }
    if (it.fam === 'gate') state = gates.find((q) => q.it === it).open ? 'offen – Anlage steht' : 'geschlossen';
    if (['barrier', 'curtain'].includes(it.fam)) state = it.hit ? 'unterbrochen' : 'frei';
    if (it.fam === 'camera') { const cm = cams.find((q) => q.it === it); state = `${cm.n} geprüft · ${cm.last === null ? '–' : cm.last ? 'letztes Teil n. i. O.' : 'letztes Teil i. O.'}`; }
    if (it.fam === 'gantry') { const ga = gantries.find((q) => q.it === it); state = { idle: 'Grundstellung – wartet auf Teil', down: 'senkt ab und greift', up: 'hebt an', move: 'fährt zur Ablage', drop: 'legt ab', back: 'fährt zurück' }[ga.ph] || ga.ph; }
    if (it.fam === 'diverter') { const dv = diverters.find((q) => q.it === it); state = `${dv.n} Teile auf das Abzweigband geleitet · Klappe ${dv.pos > 0.5 ? 'ausgeschwenkt' : 'in Grundstellung'}`; }
    if (it.fam === 'cabinet') { const d = convs.filter((c) => !c.grav && c.p.ref).map((c) => c.p.ref).sort((a, b) => a.localeCompare(b, 'de', { numeric: true })).slice(0, 6); state = `Leuchtmelder an der Tür: weiß = Betrieb, rot blinkend = Störung${d.length ? `, grün = ${d.join(', ')} läuft` : ''}`; }
    if (it.fam === 'labeler') { const lb = labelers.find((q) => q.it === it); state = `${lb.n} Etiketten aufgebracht`; }
    if (it.fam === 'drill') { const d = drills.find((q) => q.it === it); state = `${d.n} Teile gebohrt · ${d.auto ? 'Automatik: Teil hält unter dem Bohrer, Spindel fährt ab' : d.conv ? 'gesteuert über FUP/Stromlaufplan' : 'steht über keinem Förderer'}`; }
    if (it.fam === 'colorsens') { const cs = colSens.find((q) => q.it === it); state = `sucht „${it.p.val || 'rot'}“ · ${cs.n} erkannt, davon ${cs.hit} Treffer · zuletzt ${cs.last || '–'} · Farbe im Plan unter „Wert“ (blau, rot, grün, orange, gelb …)`; }
    if (it.fam === 'oven') { const ov = ovens.find((q) => q.it === it); state = `Ofenraum ${Math.round(ov.T)} °C (Soll ${OVEN_SET} °C) · ${ov.n} Teile gehärtet (> 800 °C erreicht)`; }
    if (it.fam === 'agv') { const a = agvs.find((q) => q.it === it); state = `${a.n} Fahrten · ${({ wait: a.load ? 'beladen, fährt gleich los' : 'wartet an der Ladestation', go: 'fährt zur Abgabe', unload: 'Rollen schieben das Teil ab', back: 'fährt leer zurück' })[a.ph]} · ${(a.v / 1000).toFixed(2).replace('.', ',')} m/s (max. 1,1 m/s, Rampe 0,6 m/s²) · Sicherheitsscanner vorn`; }
    if (it.fam === 'rack') { const sk = racks.find((q) => q.it === it); state = `${sk.n} Teile eingelagert · ${sk.rk.L.slots} Fächer (${sk.rk.L.cols} × ${sk.rk.L.levels} je Seite) · ${sk.rk.q.length} warten · Regalbediengerät ${({ idle: 'bereit', toPick: 'fährt zum Übergabeplatz', lift: 'nimmt Teil auf', toSlot: 'fährt zum Fach', put: 'lagert ein', back: 'zieht Gabel zurück' })[sk.rk.ph]}`; }
    if (it.fam === 'welder') { const wd = welders.find((q) => q.it === it); state = `${wd.n} Teile geschweißt · Brenner fährt die Naht ab (≈ 1,6 s) · Funkenflug mit Schwerkraft`; }
    if (it.fam === 'packer') { const pk = packers.find((q) => q.it === it); state = `${pk.n} Teile verpackt · Karton 250 × 250 × 200 mm · Magazin seitlich`; }
    if (it.fam === 'painter') { const pt = painters.find((q) => q.it === it); state = `${pt.n} Teile lackiert · Farbe im Plan unter „Wert“ (rot, blau, grün, gelb, schwarz, weiß) · Düsen ${pt.on > 0.5 ? 'sprühen' : 'aus'}`; }
    if (it.fam === 'scale') { const sc = scales.find((q) => q.it === it); state = `${sc.n} Teile gewogen · Anzeige ${Math.round(sc.shown)} g · Toleranz 470–530 g`; }
    if (it.fam === 'source') state = `${produced} Werkstücke zugeführt – Takt und Form hier verstellen`;
    if (it.speed) state = `${state ? state + ' · ' : ''}Band läuft mit dem Regler unten (live) – dauerhaft im Plan unter „Wert“, z. B. 0,5 m/s`;
    if (it.fam === 'stopper') { const sp = stoppers.find((q) => q.it === it); state = sp.pos > 0.5 ? 'gesenkt (frei)' : sp.waiting ? 'oben – Teil wartet' : 'oben'; }
    const flt = fault && fault.it === it ? { ...FAULTS[fault.kind] } : null;
    if (flt && fault.blk && fault.blk.length) flt.why += ' Im verknüpften Stromlaufplan hat der Motorschutzschalter ausgelöst.';
    card.replaceChildren();
    card.innerHTML = `${flt ? `<div class="p3d-fault"><b>⚠ Gefunden: ${esc(flt.name)}</b><span>${esc(flt.why)}</span></div>` : ''}<b>${esc(it.p.ref || '')} ${esc(it.sym.name)}</b>${it.p.val ? `<span>${esc(it.p.val)}</span>` : ''}<span>${Math.round(it.w)} × ${Math.round(it.h)} mm</span>${state ? `<span>Zustand: ${esc(state)}</span>` : ''}${it.fam === 'cabinet' ? '<small>Tipp: Im Anlagenplan „Mehr → Schaltschrank-Aufbauplan verknüpfen“ – dann öffnet ein Antippen das Innenleben.</small>' : ''}`;
    if (flt) card.append(el('div', { class: 'p3d-cardbtns' }, el('button', { class: 'ctx-btn primary', onclick: () => { fixFault(); card.hidden = true; } }, flt.fix)));
    if (it.fam === 'source') {
      // Taktzeit der Zuführung live verstellen: alle x Sekunden ein neues Teil
      const cur = () => (/zyl|rund/i.test(it.p.val || '') ? 'Zylinder' : /misch/i.test(it.p.val || '') ? 'gemischt' : 'Quader');
      const fmt = () => `${takt.toFixed(1).replace('.', ',')} s`;
      const lab = el('span', { class: 'p3d-spdval' }, fmt());
      const rg = el('input', { type: 'range', min: '1.5', max: '12', step: '0.5', value: String(takt), class: 'p3d-spd', 'aria-label': 'Taktzeit der Zuführung' });
      rg.addEventListener('input', () => { takt = +rg.value; spawnT = Math.min(spawnT, takt); lab.textContent = fmt(); });
      rg.addEventListener('change', () => { const nv = srcVal(cur(), takt); if (meta.onEdit) meta.onEdit(it.p.id, 'val', nv); it.p.val = nv; });
      card.append(el('label', { class: 'p3d-spdrow' }, el('span', {}, 'Takt'), rg, lab));
      // Werkstückform live umschalten (wird als „Wert“ im Plan gespeichert)
      const seg = el('div', { class: 'p3d-formseg' }, el('span', {}, 'Form'), ...['Quader', 'Zylinder', 'gemischt'].map((v) => el('button', { class: `ctx-btn ${cur() === v ? 'primary' : ''}`, type: 'button', onclick: () => {
        const nv = srcVal(v, takt);
        if (meta.onEdit) meta.onEdit(it.p.id, 'val', nv); // erst speichern (Rückgängig kennt den alten Wert), dann live übernehmen
        it.p.val = nv;
        seg.querySelectorAll('button').forEach((b) => b.classList.toggle('primary', b.textContent === v));
      } }, v)));
      card.append(seg);
    }
    if (it.speed) {
      // Fördergeschwindigkeit live verstellen und im Plan speichern
      const lab = el('span', { class: 'p3d-spdval' }, `${(it.speed / 1000).toFixed(2).replace('.', ',')} m/s`);
      const rg = el('input', { type: 'range', min: '50', max: '2000', step: '50', value: String(it.speed), class: 'p3d-spd', 'aria-label': 'Fördergeschwindigkeit' });
      rg.addEventListener('input', () => { it.speed = +rg.value; lab.textContent = `${(it.speed / 1000).toFixed(2).replace('.', ',')} m/s`; });
      // beim Loslassen dauerhaft im Plan speichern (Wert „0,5 m/s“, anderer Text im Wert bleibt erhalten)
      rg.addEventListener('change', () => {
        const nv = spdVal(it, it.speed);
        if (meta.onEdit) meta.onEdit(it.p.id, 'val', nv); it.p.val = nv;
      });
      card.append(el('label', { class: 'p3d-spdrow' }, el('span', {}, 'Geschwindigkeit'), rg, lab));
    }
    // Handbetrieb: Tipp-Tasten (halten = aktiv) bzw. Schalter für dieses Bauteil
    const JOG = { conv: [['run', '▶ Tippen (halten)']], belt: [['run', '▶ Tippen (halten)']], curve: [['run', '▶ Tippen (halten)']], pusher: [['ext', 'Ausfahren (halten)']], stopper: [['open', 'Senken (halten)']], labeler: [['stamp', 'Stempel ab (halten)']], painter: [['spray', 'Sprühen (halten)']], oven: [['heat', 'Heizen (halten)']], drill: [['on', 'Bohren (halten)']], diverter: [['swing', 'Klappe schwenken', true]], lift: [['up', 'Heben (halten)']] }[it.fam];
    if (manual && JOG && !it.grav) {
      card.append(el('div', { class: 'p3d-cardbtns' }, JOG.map(([k, lab, latch]) => {
        const key = `${it.p.id}:${k}`, b = el('button', { class: `ctx-btn ${jog.get(key) ? 'on' : ''}`, type: 'button' }, lab);
        if (latch) b.addEventListener('click', () => { jog.set(key, !jog.get(key)); b.classList.toggle('on', !!jog.get(key)); });
        else {
          const on = (e) => { e.preventDefault(); jog.set(key, true); b.classList.add('on'); };
          const off = () => { jog.delete(key); b.classList.remove('on'); };
          b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
        }
        return b;
      })));
    } else if (!manual && JOG && running && !it.grav) card.append(el('small', null, 'Tipp: Betriebsart „Hand“ wählen, um dieses Teil einzeln zu bewegen.'));
    if (meta.onEdit) {
      const row = el('div', { class: 'p3d-cardbtns' },
        el('button', { class: 'ctx-btn', onclick: () => startMove(it) }, 'Verschieben'),
        el('button', { class: 'ctx-btn', title: 'Kopie anfügen (Förderer: am Ausgang weiter)', onclick: () => reopen(() => meta.onEdit(it.p.id, 'dup')) }, 'Duplizieren'),
        el('button', { class: 'ctx-btn', onclick: () => reopen(() => meta.onEdit(it.p.id, 'rot')) }, 'Drehen'),
        el('button', { class: 'ctx-btn', onclick: () => reopen(() => meta.onEdit(it.p.id, 'props')) }, 'Eigenschaften'),
        el('button', { class: 'ctx-btn danger', onclick: () => reopen(() => meta.onEdit(it.p.id, 'del')) }, 'Löschen'));
      card.append(row);
    }
    card.hidden = false;
  };
  let downAt = null, heldBtn = null;
  const ndc = (cx2, cy2) => { const r = renderer.domElement.getBoundingClientRect(); return new THREE.Vector2(((cx2 - r.left) / r.width) * 2 - 1, -((cy2 - r.top) / r.height) * 2 + 1); };
  renderer.domElement.addEventListener('pointerdown', (e) => {
    downAt = [e.clientX, e.clientY, performance.now()];
    // Taster am 3D-Bedienpult drücken (solange gehalten)
    ray.setFromCamera(ndc(e.clientX, e.clientY), camera);
    const hit = ray.intersectObjects(panels.map((p2) => p2.g), true)[0];
    if (hit && hit.object.userData.btn) {
      let o = hit.object; while (o && !o.userData.part) o = o.parent;
      const pn = panels.find((q) => q.g === o);
      if (pn) { heldBtn = { pn, k: hit.object.userData.btn }; pressed.set(`${pn.p.id}:${heldBtn.k}`, true); lightBtn(pn, heldBtn.k, true); controls.enabled = false; }
    }
  });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (heldBtn) { pressed.delete(`${heldBtn.pn.p.id}:${heldBtn.k}`); lightBtn(heldBtn.pn, heldBtn.k, false); heldBtn = null; controls.enabled = true; downAt = null; return; }
    if (downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 6 && performance.now() - downAt[2] < 500) {
      if (moveIt) moveTo(e.clientX, e.clientY); else if (placeType) placeAt(e.clientX, e.clientY); else pick(e.clientX, e.clientY);
    }
    downAt = null;
  });
  // Vorschau beim Setzen: halbtransparente Grundfläche folgt dem Zeiger über den Hallenboden
  const ghost = new THREE.Group();
  const ghostFill = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.28, depthWrite: false }));
  ghostFill.rotation.x = -Math.PI / 2;
  const ghostEdge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1)), new THREE.LineBasicMaterial({ color: 0x2563eb }));
  ghostEdge.rotation.x = -Math.PI / 2;
  ghost.add(ghostFill, ghostEdge); ghost.position.y = 6; ghost.visible = false; ghost.renderOrder = 5;
  scene.add(ghost);
  // Verschieben: Bauteil antippen → „Verschieben“ → Zielpunkt auf dem Boden antippen (dockt dort an Nachbarn an)
  let moveIt = null;
  function startMove(it) {
    moveIt = it;
    card.replaceChildren(el('b', null, `${it.p.ref || ''} ${it.sym.name} verschieben`.trim()), el('span', null, 'Jetzt auf den Hallenboden tippen – dort wird das Bauteil abgesetzt und dockt an benachbarte Förderer an.'),
      el('div', { class: 'p3d-cardbtns' }, el('button', { class: 'ctx-btn', onclick: () => { moveIt = null; ghost.visible = false; card.hidden = true; } }, 'Abbrechen')));
    card.hidden = false;
  }
  function moveTo(cx2, cy2) {
    const it = moveIt; moveIt = null; ghost.visible = false;
    ray.setFromCamera(ndc(cx2, cy2), camera);
    const hit = ray.intersectObject(floor, false)[0];
    if (!hit || !meta.onEdit) return;
    reopen(() => meta.onEdit(it.p.id, 'move', cx + hit.point.x * k, cy + hit.point.z * k));
  }
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (moveIt) {
      ray.setFromCamera(ndc(e.clientX, e.clientY), camera);
      const hit = ray.intersectObject(floor, false)[0];
      if (!hit) { ghost.visible = false; return; }
      const rr = moveIt.g.rotation.y, c2 = Math.abs(Math.cos(rr)) > 0.5;
      ghost.scale.set(c2 ? moveIt.w : moveIt.h, 1, c2 ? moveIt.h : moveIt.w); ghost.position.set(hit.point.x, 6, hit.point.z); ghost.visible = true;
      return;
    }
    if (!placeType) { ghost.visible = false; return; }
    ray.setFromCamera(ndc(e.clientX, e.clientY), camera);
    const hit = ray.intersectObject(floor, false)[0];
    if (!hit) { ghost.visible = false; return; }
    const sym = getSym(placeType) || {};
    const gw = Math.max(200, R((sym.cw || 20) * k)), gd = Math.max(200, R((sym.ch || 20) * k));
    ghost.scale.set(gw, 1, gd);
    ghost.position.set(hit.point.x, 6, hit.point.z);
    ghost.visible = true;
  });
  renderer.domElement.addEventListener('pointerleave', () => { ghost.visible = false; });

  // ------------------------------------------------ FUP bearbeiten (mit Live-Anzeige)
  async function editFup() {
    const io = plantIO(parts);
    const r = await openFupEditor({ fup: nb.fup, signals: io.signals, actions: io.actions, title: `FUP-Steuerung · ${nb.name || 'Anlage'}`, live: () => (running ? fupRt : null), auto: () => plantAutoFup(parts) });
    if (!r) return;
    nb.fup = r;
    fupRt = r.blocks.length ? new FupRuntime(r) : null;
    meta.onFupSave && meta.onFupSave(r);
    buildCtrl();
  }

  // ------------------------------------------------ Bauteile in 3D setzen (auf den Hallenboden)
  let placeType = null;
  function togglePalette(show = palette.hidden) {
    palette.hidden = !show;
    placeBtn.classList.toggle('on', show);
    // Bauteilliste solange ausblenden (sonst überdeckt die Palette sie)
    if (show) { if (side.dataset.prev == null) side.dataset.prev = side.hidden ? '1' : ''; side.hidden = true; } else if (side.dataset.prev != null) { side.hidden = side.dataset.prev === '1'; delete side.dataset.prev; }
    if (!show) { placeType = null; ghost.visible = false; return; }
    const all = allSymbols();
    palette.replaceChildren(el('div', { class: 'p3d-h' }, 'Bauteil wählen, dann auf den Boden tippen'),
      ...PLANT_CATEGORIES.filter((c) => c !== 'Eigene Bauteile').map((cat) => el('div', null, el('div', { class: 'p3d-sub' }, cat.replace('Anlage – ', '')),
        el('div', { class: 'p3d-chips' }, Object.entries(all).filter(([, v]) => v.cat === cat).map(([k, v]) => {
          const b = el('button', { class: `p3d-chip ${placeType === k ? 'on' : ''}`, type: 'button' }, symIcon(k), v.name.replace(/\s*\(.*\)$/, ''));
          b.addEventListener('click', () => { placeType = placeType === k ? null : k; palette.querySelectorAll('.p3d-chip').forEach((x) => x.classList.toggle('on', x === b && !!placeType)); });
          return b;
        })))));
  }
  function placeAt(cx2, cy2) {
    if (!meta.onPlace) return;
    ray.setFromCamera(ndc(cx2, cy2), camera);
    const hit = ray.intersectObject(floor, false)[0];
    if (!hit) return;
    const sx = cx + hit.point.x * k, sy = cy + hit.point.z * k;
    reopen(() => meta.onPlace(placeType, sx, sy), { place: placeType });
  }
  /** Ansicht neu aufbauen (nach Änderungen im Plan) – Kamera bleibt erhalten */
  async function reopen(change, extra = {}) {
    const cam = { pos: camera.position.toArray(), tgt: controls.target.toArray() };
    await change();
    close();
    meta.reopen && meta.reopen({ cam, ...extra });
  }

  // ------------------------------------------------ Kamera
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.addEventListener('start', () => { if (controls.autoRotate) { controls.autoRotate = false; orbitBtn && orbitBtn.click(); } if (tour && tourBtn) tourBtn.click(); });
  controls.enableDamping = true; controls.dampingFactor = 0.1; controls.screenSpacePanning = true;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.target.set(0, 600, 0);
  const span = Math.max(SW, SD);
  function view(kind) {
    if (walking && walkBtn) walkBtn.click(); // Rundgang beenden, dann normale Ansicht
    const t = controls.target;
    // Hochformat (Handy): weiter zurück, damit die ganze Anlage ins schmale Bild passt
    const sr = stage.getBoundingClientRect(), asp = sr.width / Math.max(1, sr.height);
    const sp = span * (asp < 1.3 ? Math.min(1.9, Math.pow(1.3 / Math.max(0.3, asp), 0.7)) : 1);
    if (kind === 'front') camera.position.set(t.x, t.y + sp * 0.25, t.z + sp * 0.95);
    else if (kind === 'top') camera.position.set(t.x, t.y + sp * 1.2, t.z + 10);
    else camera.position.set(t.x + sp * 0.6, t.y + sp * 0.55, t.z + sp * 0.7);
    camera.lookAt(t); controls.update();
  }
  /** Anlage prüfen: offene Bandenden, Stationen ohne Förderer, Überschneidungen, Not-Halt – Einträge antippen springt zum Bauteil */
  // Wert-Text mit neuer Bandgeschwindigkeit (anderer Text im Wert bleibt erhalten)
  function spdVal(it, v) {
    const sp = `${(v / 1000).toFixed(2).replace(/0$/, '').replace('.', ',')} m/s`, old = String(it.p.val || '');
    return /[\d.,]+\s*m\s*\/\s*(s|min)/i.test(old) ? old.replace(/[\d.,]+\s*m\s*\/\s*(s|min)/i, sp) : [old, sp].filter(Boolean).join(' · ');
  }
  function plantCheck() {
    const out = []; // [Stufe, Bauteil, Text]
    const nm = (it) => `${it.p.ref ? it.p.ref + ' ' : ''}${it.sym.name.replace(/\s*\(.*\)$/, '')}`;
    for (const c of convs) {
      if (c.grav) continue;
      const len = convLen(c), [ex, ez] = posOn(c, len), [dx, dz] = posOn(c, len - 10);
      const ux = (ex - dx) / 10, uz = (ez - dz) / 10, nx = ex + ux * 120, nz = ez + uz * 120;
      const ok = convs.some((o) => o !== c && onConv(o, nx, nz, 60)) || turnAt(nx, nz, 60)
        || agvs.some((q) => { const [lx, lz] = local(q.it, nx, nz); return Math.abs(lx - (-q.it.w / 2 + 430)) < 600 && Math.abs(lz) < 400; })
        || sinks.some((q) => { const [lx, lz] = local(q.it, nx, nz); return Math.abs(lx) < q.it.w / 2 + 500 && Math.abs(lz) < q.it.h / 2 + 500; })
        || chutes.some((q) => { const [lx, lz] = local(q, nx, nz); return lx > -q.w / 2 - 350 && lx < q.w / 2 && Math.abs(lz) < q.h / 2 + 150; })
        || gantries.some((ga) => { const [gx, gz] = world(ga.it, -ga.it.w / 2 + 300, 0); return Math.hypot(gx - ex, gz - ez) < 450; })
        || robots.some((rb) => inReach(rb, ex, ez));
      const nxt = convs.find((o) => o !== c && !o.grav && onConv(o, nx, nz, 60));
      if (nxt && nxt.speed < c.speed * 0.7) out.push(['warn', nxt, `Langsamer als das Band davor (${(nxt.speed / 1000).toFixed(2).replace('.', ',')} statt ${(c.speed / 1000).toFixed(2).replace('.', ',')} m/s) – an der Übergabe staut es sich.`,
        meta.onEdit ? ['Geschwindigkeit angleichen', () => reopen(() => meta.onEdit(nxt.p.id, 'val', spdVal(nxt, c.speed)), { check: true })] : null]);
      // Lücke zu einem Förderer kurz dahinter → diesen heranschieben statt einen Behälter dazwischenzusetzen
      let gap = null;
      if (!ok) for (let d2 = 150; d2 <= 1200 && !gap; d2 += 50) { const o = convs.find((q) => q !== c && q.fam !== 'curve' && onConv(q, ex + ux * d2, ez + uz * d2, 60)); if (o) gap = o; }
      if (!ok && gap && meta.onEdit) {
        const [sx0, sz0] = posOn(gap, 0), nx2 = gap.g.position.x + (ex - sx0), nz2 = gap.g.position.z + (ez - sz0);
        out.push(['err', c, `Lücke zu ${nm(gap)} – Teile fallen dazwischen herunter.`, ['Förderer heranschieben', () => reopen(() => meta.onEdit(gap.p.id, 'move', cx + nx2 * k, cy + nz2 * k), { check: true })]]);
        continue;
      }
      if (!ok) out.push(['err', c, 'Bandende offen – Teile fallen herunter. Förderer, Behälter, Rutsche oder Roboter anschließen.',
        meta.onPlace ? ['Behälter anhängen', () => reopen(() => meta.onPlace('pl_bin', cx + (ex + ux * 520) * k, cy + (ez + uz * 520) * k), { check: true })] : null]);
    }
    const over = ['drill', 'welder', 'packer', 'painter', 'labeler', 'camera', 'scale', 'oven', 'stopper', 'diverter'];
    for (const it of items) if (over.includes(it.fam)) {
      const [bx, bz] = world(it, 0, 0);
      if (convs.some((c) => onConv(c, bx, bz, 150))) continue;
      // nächster freier Punkt auf einem geraden Förderer (Mitte des Bandes, nicht am Rand)
      let best = null;
      for (const c of convs) if (c.fam !== 'curve') for (let s2 = 400; s2 <= convLen(c) - 400; s2 += 100) { const [px, pz] = posOn(c, s2), d = Math.hypot(px - bx, pz - bz); if (!best || d < best.d) best = { d, px, pz }; }
      out.push(['err', it, 'Steht nicht über einem Förderer – die Station bekommt keine Teile.',
        best && meta.onEdit ? ['Auf den nächsten Förderer setzen', () => reopen(() => meta.onEdit(it.p.id, 'move', cx + best.px * k, cy + best.pz * k), { check: true })] : null]);
    }
    const solid = ['conv', 'belt', 'curve', 'bin', 'pallet', 'rack', 'agv', 'source', 'turntable', 'cabinet', 'panel'];
    const box = (it) => { const sw = it.rot % 2 ? it.h : it.w, sh = it.rot % 2 ? it.w : it.h, x = it.g.position.x, z = it.g.position.z, m = 60; return [x - sw / 2 + m, x + sw / 2 - m, z - sh / 2 + m, z + sh / 2 - m]; };
    const so = items.filter((it) => solid.includes(it.fam));
    for (let i = 0; i < so.length; i++) for (let j = i + 1; j < so.length; j++) {
      const a = box(so[i]), b = box(so[j]);
      if (a[0] < b[1] && b[0] < a[1] && a[2] < b[3] && b[2] < a[3]) out.push(['warn', so[i], `Überschneidet sich mit ${nm(so[j])}.`]);
    }
    if (!estops.length) {
      const ref = sources[0] || convs[0];
      out.push(['warn', null, 'Kein Not-Halt in der Anlage.', ref && meta.onPlace ? ['Not-Halt-Säule setzen', () => reopen(() => meta.onPlace('pl_estop', cx + (ref.g.position.x - ref.w / 2 - 600) * k, cy + ref.g.position.z * k), { check: true })] : null]);
    }
    for (const rb of robots) {
      const any = convs.some((c) => { const [x0, z0] = posOn(c, 0), [x1, z1] = posOn(c, convLen(c)); return inReach(rb, x0, z0) || inReach(rb, x1, z1); })
        || sinks.some((q) => inReach(rb, q.it.g.position.x, q.it.g.position.z)) || stations.some((q) => inReach(rb, q.it.g.position.x, q.it.g.position.z));
      if (!any) out.push(['warn', rb.it, `Erreicht nichts – kein Förderer, keine Station und keine Ablage im Arbeitsbereich (${(reach / 1000).toFixed(1).replace('.', ',')} m).`]);
    }
    if (robots.length && !gates.length && !items.some((it) => ['fence', 'curtain'].includes(it.fam))) out.push(['warn', robots[0].it, 'Roboter ohne Schutzzaun oder Lichtvorhang.']);
    if (!sinks.length && !chutes.length && !agvs.length && !convs.some((c) => c.grav)) out.push(['warn', null, 'Keine Ablage (Behälter, Palette, Lager) – fertige Teile haben kein Ziel.']);
    card.replaceChildren(el('b', null, out.length ? `Anlage prüfen – ${out.length} Hinweis${out.length > 1 ? 'e' : ''}` : 'Anlage prüfen'),
      out.length ? el('div', { class: 'p3d-chk' }, out.map(([lv, it, t, fix]) => {
        const r = el('div', { class: `p3d-chkrow ${lv} ${it ? 'go' : ''}` }, el('i', null, lv === 'err' ? '✕' : '!'), el('span', null, it ? el('b', null, nm(it)) : null, it ? ' – ' : '', t,
          fix ? el('button', { class: 'ctx-btn primary', type: 'button', onclick: (e) => { e.stopPropagation(); fix[1](); } }, fix[0]) : null));
        if (it) r.addEventListener('click', () => { focusOn(it); });
        return r;
      })) : el('span', null, '✓ Keine Auffälligkeiten: alle Bandenden angeschlossen, Stationen sitzen auf Förderern, nichts überschneidet sich.'));
    card.hidden = false;
  }
  // ------------------------------------------------ Ton (rein synthetisch per WebAudio, keine Audiodateien)
  // Motorbrummen je laufendem Antrieb, Rollgeräusch je Teil, Lichtbogen-Knistern beim Schweißen, dumpfer Schlag beim Ablegen
  let snd = null;
  // Videoaufnahme der Ansicht (Canvas → MP4/WebM)
  const rec = canvasRecorder(renderer.domElement, `${safeFileName((meta.title || 'Anlage').replace(/ – 3D$/, ''))} – Video`, (on) => { recBtn.textContent = on ? '■ Stopp' : '🎬 Video'; recBtn.classList.toggle('rec', on); });
  function setSound(on) {
    if (!on) { if (snd) { try { snd.ctx.close(); } catch { /* schon zu */ } snd = null; } return; }
    if (snd) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { toast('Ton wird von diesem Browser nicht unterstützt.'); return; }
    const ctx = new AC(), master = ctx.createGain(); master.gain.value = 0.6; master.connect(ctx.destination);
    const hum = ctx.createOscillator(); hum.type = 'sawtooth'; hum.frequency.value = 50;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160;
    const humG = ctx.createGain(); humG.gain.value = 0; hum.connect(lp).connect(humG).connect(master); hum.start();
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource(); noise.buffer = nb; noise.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 0.8;
    const rollG = ctx.createGain(); rollG.gain.value = 0; noise.connect(bp).connect(rollG).connect(master);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2600;
    const weldG = ctx.createGain(); weldG.gain.value = 0; noise.connect(hp).connect(weldG).connect(master);
    noise.start();
    snd = { ctx, master, humG, rollG, weldG, nb };
  }
  function soundStep() {
    if (!snd) return;
    const t = snd.ctx.currentTime, on = running && !estopActive();
    const nRun = on ? convs.filter((c) => !c.grav && convRunning(c)).length : 0;
    snd.humG.gain.setTargetAtTime(Math.min(0.22, nRun * 0.035) * (tempo > 1 ? 1.2 : 1), t, 0.25);
    snd.rollG.gain.setTargetAtTime(on ? Math.min(0.1, wps.filter((w) => w.state === 'conv' && w.conv && convRunning(w.conv)).length * 0.012) : 0, t, 0.2);
    const arc = on && welders.some((wd) => wd.cur && !wd.cur.welded);
    snd.weldG.gain.setTargetAtTime(arc ? 0.04 + Math.random() * 0.14 : 0, t, 0.02);
  }
  /** Entlüften eines Pneumatikzylinders: kurzes, hohes Zischen */
  function hiss(vol = 0.12) {
    if (!snd) return;
    const { ctx } = snd, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = snd.nb;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 3200;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    src.connect(f).connect(g).connect(snd.master); src.start(t, Math.random()); src.stop(t + 0.32);
  }
  function thunk(vol = 0.4) {
    if (!snd) return;
    const { ctx } = snd, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = snd.nb;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    src.connect(f).connect(g).connect(snd.master); src.start(t, Math.random()); src.stop(t + 0.18);
  }
  // ------------------------------------------------ Kamerafahrt: gleitet dem Materialfluss nach (Förderer in Flussrichtung), kreist dabei langsam
  let tour = null;
  function tourPath() {
    // Kette: Förderer an der Zuführung (sonst ohne Vorgänger) → jeweils der anschließende Förderer
    const nextOf = (c) => { const len = convLen(c), [ex, ez] = posOn(c, len), [dx, dz] = posOn(c, len - 10), nx = ex + (ex - dx) * 12, nz = ez + (ez - dz) * 12; return convs.find((o) => o !== c && onConv(o, nx, nz, 60)); };
    const hasPrev = new Set(convs.map(nextOf).filter(Boolean));
    const starts = convs.filter((c) => !hasPrev.has(c));
    const first = starts.find((c) => sources.some((q) => { const [x, z] = posOn(c, 0); return Math.hypot(q.g.position.x - x, q.g.position.z - z) < 1500; })) || starts[0] || convs[0];
    const pts = [], seen = new Set();
    for (let c = first; c && !seen.has(c); c = nextOf(c)) { seen.add(c); const len = convLen(c); for (let s2 = 0; s2 <= len; s2 += Math.max(250, len / 6)) { const [x, z] = posOn(c, s2); pts.push(new THREE.Vector3(x, 900, z)); } }
    // Ende: Ablage/Roboter in der Nähe des letzten Punkts mitnehmen
    const last = pts[pts.length - 1];
    if (last) { const near = items.filter((it) => ['bin', 'pallet', 'rack', 'agv', 'robot'].includes(it.fam)).sort((a, b) => a.g.position.distanceTo(last) - b.g.position.distanceTo(last))[0]; if (near && near.g.position.distanceTo(last) < 4500) pts.push(new THREE.Vector3(near.g.position.x, 900, near.g.position.z)); }
    return pts;
  }
  function setTour(on) {
    root.classList.toggle('touring', !!on);
    if (!on) { tour = null; tourCap.hidden = true; return; }
    if (walking && walkBtn) walkBtn.click();
    if (controls.autoRotate && orbitBtn) orbitBtn.click();
    const pts = tourPath();
    if (pts.length < 2) { toast('Für die Kamerafahrt fehlt eine Förderstrecke.'); tourBtn && tourBtn.click(); return; }
    let L = 0; const acc = [0]; for (let i = 1; i < pts.length; i++) { L += pts[i].distanceTo(pts[i - 1]); acc.push(L); }
    tour = { pts, acc, L, d: 0, t: 0 };
    toast('Kamerafahrt – ziehen beendet sie. Tipp: dazu „🎬 Video“ aufnehmen.', { ms: 3500 });
  }
  function tourStep(dt) {
    if (!tour) return;
    tour.t += dt; tour.d = (tour.d + dt * 900) % (tour.L + 1);
    const i = Math.max(1, tour.acc.findIndex((a) => a >= tour.d)), a = tour.acc[i - 1], b = tour.acc[i] ?? tour.L, u = b > a ? (tour.d - a) / (b - a) : 0;
    const p = tour.pts[i - 1].clone().lerp(tour.pts[Math.min(i, tour.pts.length - 1)], u);
    const ang = 0.9 + Math.sin(tour.t * 0.12) * 0.7, dist = 4200, h = 2300 + Math.sin(tour.t * 0.2) * 500;
    const cam = new THREE.Vector3(p.x + Math.cos(ang) * dist, h, p.z + Math.sin(ang) * dist);
    controls.target.lerp(p, Math.min(1, dt * 2.5)); camera.position.lerp(cam, Math.min(1, dt * 1.5));
    // Bauchbinde: Station/Bauteil, an dem die Kamera gerade vorbeifährt
    let best = null, bd = 1500;
    for (const it of items) if (!['conv', 'belt', 'curve', 'fence', 'estop', 'tower', 'prox', 'limit', 'barrier', 'colorsens'].includes(it.fam)) { const d2 = Math.hypot(it.g.position.x - p.x, it.g.position.z - p.z); if (d2 < bd) { bd = d2; best = it; } }
    const txt = best ? `${best.p.ref ? best.p.ref + ' · ' : ''}${best.sym.name.replace(/\s*\(.*\)$/, '')}` : '';
    if (txt !== tour.cap) { tour.cap = txt; tourCap.textContent = txt; tourCap.hidden = !txt; tourCap.classList.remove('in'); void tourCap.offsetWidth; tourCap.classList.add('in'); }
  }
  function focusOn(it) {
    // auf die tatsächliche Größe des Modells schauen (hohe Teile wie Schaltschrank, Roboter ganz im Bild)
    const bb = new THREE.Box3().setFromObject(it.g), c = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
    controls.target.copy(c);
    const d = Math.max(1700, Math.max(sz.x, sz.y, sz.z) * 1.9);
    camera.position.copy(c).add(new THREE.Vector3(d * 0.55, d * 0.4, d * 0.75));
    controls.update();
  }
  async function photo() {
    const title = meta.title || 'Anlage 3D';
    const blob = await snap3D(renderer, scene, camera, title, getComputedStyle(root).backgroundColor || '#eef0f4');
    if (!blob) return;
    const { offerFile } = await import('./editor-ui.js');
    offerFile(blob, `${safeFileName(title)} – Foto.png`, 'Foto der 3D-Ansicht');
  }
  const resize = () => {
    const r = stage.getBoundingClientRect();
    renderer.setSize(r.width, r.height, false);
    renderer.domElement.style.width = r.width + 'px'; renderer.domElement.style.height = r.height + 'px';
    camera.aspect = r.width / Math.max(1, r.height);
    // Bildmitte unter die schwebende Werkzeugleiste schieben, damit nichts verdeckt wird
    const bar = root.querySelector('.c3d-bar'), off = bar ? Math.max(0, Math.min(r.height * 0.3, bar.getBoundingClientRect().bottom - r.top)) : 0;
    if (off > 4) camera.setViewOffset(r.width, r.height, 0, -off / 2, r.width, r.height); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    // Seitenleiste und Bedienfeld unter der (auf dem Handy höheren) Werkzeugleiste beginnen lassen
    if (bar) root.style.setProperty('--barb', `${Math.round(bar.getBoundingClientRect().bottom - root.getBoundingClientRect().top + 10)}px`);
  };
  if (window.ResizeObserver) { const bar0 = root.querySelector('.c3d-bar'); if (bar0) new ResizeObserver(() => resize()).observe(bar0); }
  // ------------------------------------------------ Rundgang: auf Augenhöhe (1,65 m) durch die Halle gehen
  let walking = false, walkSave = null;
  const walkKeys = new Set();
  const walkPad = el('div', { class: 'p3d-walk', hidden: true });
  const padBtn = (k, lab, aria) => {
    const b = el('button', { class: 'p3d-walkbtn', type: 'button', 'aria-label': aria }, lab);
    const on = (e) => { e.preventDefault(); walkKeys.add(k); b.classList.add('on'); }, off = () => { walkKeys.delete(k); b.classList.remove('on'); };
    b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
    return b;
  };
  walkPad.append(el('span'), padBtn('f', '▲', 'Vorwärts'), el('span'), padBtn('l', '◀', 'Links drehen'), padBtn('b', '▼', 'Rückwärts'), padBtn('r', '▶', 'Rechts drehen'));
  stage.append(walkPad);
  const tourCap = el('div', { class: 'p3d-tourcap', hidden: true, 'aria-live': 'polite' }); stage.append(tourCap);
  function setWalk(v) {
    walking = v; walkPad.hidden = !v; walkKeys.clear();
    if (v) {
      if (controls.autoRotate && orbitBtn) orbitBtn.click();
      walkSave = { pos: camera.position.clone(), tgt: controls.target.clone() };
      const t = controls.target, dir = tmpV.set(camera.position.x - t.x, 0, camera.position.z - t.z);
      if (dir.lengthSq() < 1) dir.set(0, 0, 1);
      dir.normalize();
      const cl = (a2, h) => Math.max(-h / 2 + 600, Math.min(h / 2 - 600, a2));
      const start = new THREE.Vector3(cl(t.x + dir.x * span * 0.42, SW), 1650, cl(t.z + dir.z * span * 0.42, SD));
      camera.position.copy(start);
      controls.target.set(start.x - dir.x * 60, 1640, start.z - dir.z * 60);
      controls.enableZoom = false; controls.enablePan = false; controls.minPolarAngle = Math.PI * 0.3; controls.maxPolarAngle = Math.PI * 0.7;
      toast('Rundgang: ziehen = umsehen · Pfeile (oder W A S D) = gehen und drehen', { ms: 3500 });
    } else {
      controls.enableZoom = true; controls.enablePan = true; controls.minPolarAngle = 0; controls.maxPolarAngle = Math.PI * 0.495;
      if (walkSave) { camera.position.copy(walkSave.pos); controls.target.copy(walkSave.tgt); }
    }
    controls.update();
  }
  const walkStep = (dt) => {
    if (!walking || !walkKeys.size) return;
    const fwd = new THREE.Vector3(controls.target.x - camera.position.x, 0, controls.target.z - camera.position.z).normalize();
    const mv = (walkKeys.has('f') ? 1 : 0) - (walkKeys.has('b') ? 1 : 0), turn = (walkKeys.has('l') ? 1 : 0) - (walkKeys.has('r') ? 1 : 0);
    if (turn) { const off = controls.target.clone().sub(camera.position); off.applyAxisAngle(new THREE.Vector3(0, 1, 0), turn * 1.3 * dt); controls.target.copy(camera.position).add(off); }
    if (mv) {
      const step = fwd.multiplyScalar(mv * 1500 * dt), lim = (a, h) => Math.max(-h / 2 + 400, Math.min(h / 2 - 400, a));
      const nx = lim(camera.position.x + step.x, SW), nz = lim(camera.position.z + step.z, SD);
      const d = new THREE.Vector3(nx - camera.position.x, 0, nz - camera.position.z);
      camera.position.add(d); controls.target.add(d);
    }
  };
  const WALK_KEYS = { w: 'f', arrowup: 'f', s: 'b', arrowdown: 'b', a: 'l', arrowleft: 'l', d: 'r', arrowright: 'r' };
  const onKeyUp = (e) => { const k = WALK_KEYS[e.key.toLowerCase()]; if (k) walkKeys.delete(k); };
  document.addEventListener('keyup', onKeyUp);
  const tmpV = new THREE.Vector3();
  let anim = true, last = performance.now(), lastAct = performance.now(), idleN = 0;
  // Ruhe-Modus: steht alles still und niemand bedient, nur noch ca. 8 Bilder/s zeichnen (iPad: Akku und Wärme)
  const poke = () => { lastAct = performance.now(); };
  for (const ev of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'input', 'click']) root.addEventListener(ev, poke, { passive: true, capture: true });
  controls.addEventListener('change', poke);
  const loop = (now) => {
    if (!anim) return;
    const busy = running || follow || walking || tour || sch || (rec && rec.on) || now - lastAct < 2000;
    if (!busy && (++idleN % 8)) { last = now; requestAnimationFrame(loop); return; }
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (running) { if (tempo < 1) stepSim(dt * tempo); else for (let i = 0; i < tempo; i++) stepSim(dt); }
    if (running && trailGrp.visible) trailTick();
    else if (sch) { sch.sim.step(dt); updateStatus(); }
    // Beschriftungen bei Nahansicht verkleinern (gleichbleibend gut lesbar statt bildfüllend)
    if (labels.visible) for (const it of items) { const l = it.lab; if (!l || !l.userData.base) continue; const wp = l.getWorldPosition(tmpV); const f = Math.max(0.3, Math.min(1.3, camera.position.distanceTo(wp) / 7000)); l.scale.copy(l.userData.base).multiplyScalar(f); }
    // Kamera folgt einem Werkstück (gedämpft, Blickwinkel bleibt)
    if (follow) {
      if (!wps.includes(follow)) follow = null;
      else { const d = tmpV.copy(follow.m.position).sub(controls.target).multiplyScalar(Math.min(1, dt * 4)); controls.target.add(d); camera.position.add(d); }
    }
    walkStep(dt);
    tourStep(dt);
    soundStep();
    controls.update(); if (hall.visible) hallCull(); renderer.render(scene, camera);
    requestAnimationFrame(loop);
  };
  window.addEventListener('resize', resize);
  const onKey = (e) => { if (walking && WALK_KEYS[e.key.toLowerCase()] && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) { e.preventDefault(); walkKeys.add(WALK_KEYS[e.key.toLowerCase()]); return; } if (e.key === 'Escape' && tour && tourBtn) { tourBtn.click(); return; } if (e.key === 'Escape') close(); if (e.key === ' ') { e.preventDefault(); running ? stopSim() : startSim(); } };
  document.addEventListener('keydown', onKey);
  setTimeout(async () => {
    // Schatten: alle Modelle werfen und empfangen Schatten, der Boden nur empfangen
    scene.traverse((o) => { if (o.isMesh) { o.castShadow = o !== floor; o.receiveShadow = true; } });
    hall.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    resize(); view('iso');
    if (meta.cam) { camera.position.fromArray(meta.cam.pos); controls.target.fromArray(meta.cam.tgt); controls.update(); }
    if (meta.check) plantCheck();
    if (meta.place) { togglePalette(true); placeType = meta.place; palette.querySelectorAll('.p3d-chip').forEach((x) => x.classList.toggle('on', x.textContent === getSym(meta.place).name.replace(/\s*\(.*\)$/, ''))); }
    if (nb.linkSch) sch = await loadSchematic();
    buildCtrl();
    updateTowers(); updateStatus();
    requestAnimationFrame(loop);
  }, 30);

  function close() {
    anim = false;
    setSound(false);
    if (rec) rec.dispose();
    window.removeEventListener('resize', resize);
    document.removeEventListener('keydown', onKey); document.removeEventListener('keyup', onKeyUp); document.removeEventListener('pointerdown', onDocDown, true);
    controls.dispose();
    scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of ms) { if (m.map) m.map.dispose(); m.dispose(); }
    });
    renderer.dispose();
    root.classList.remove('show');
    setTimeout(() => root.remove(), 180);
  }
  const wpScreen = (i) => { const w = wps.filter((q) => q.state === 'conv')[i]; if (!w) return null; const v = w.m.position.clone().project(camera), r = renderer.domElement.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; };
  return { close, api: { startSim, stopSim, wpScreen, following: () => (follow ? follow.id : null), state: () => ({ running, simT, wps: wps.length, done: sinks.reduce((s, q) => s + q.n, 0), robots: robots.map((r) => r.state), stations: stations.map((s) => !!s.wp), sensors: sensors.map((s) => !!s.hit), parts: wps.map((w) => [w.state, Math.round(w.m.position.x), Math.round(w.m.position.y), Math.round(w.m.position.z)]) }), sch: () => sch } };
}
