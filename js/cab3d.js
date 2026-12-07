// 3D-Ansicht des Schaltschrank-Aufbauplans.
// • Gehäuse mit Sockel, Rahmen, Tür (mit Türbauteilen, Öffnungswinkel), Außenteile an Seitenwänden/Dach/Boden
//   (CEE-/Schutzkontakt-Steckdosen, Steckverbinder, Kabelverschraubungen, Lüfter, Signalsäule)
// • Montageplatte, Hutschienen (TS35-Profil), offene Schlitzkanäle mit Deckel
// • Geräte als Modelle je Bauart (Reiheneinbaugeräte mit Frontbuckel und Kipphebel, Schütze, Klemmen mit
//   Push-in-Hebeln, SPS, Netzteile, Switch, Sicherheitsrelais, Platinen …) mit Frontansicht als Textur
// • Verdrahtung: aus dem verknüpften Stromlaufplan über die Kanäle geführt (sonst Schema-Verdrahtung),
//   Biegeradius einstellbar, Leitung/Gerät antippen = Infos
// three.js wird erst beim Öffnen geladen (lib/three.module.min.js, MIT-Lizenz).
import { el, snap3D, safeFileName, isDarkUI } from './util.js';
import { canvasRecorder } from './rec3d.js';
import { toast } from './ui.js';
import { getSym, partBox, drawSymbol, allSymbols, CABINET_CATEGORIES, symIcon, termLayout, isTerm } from './schem-symbols.js';

const DEPTH = [
  [/^cab_(mcb|rcd|rcbo|spd|timer|impulse|stair|bell)/, 70], [/^cab_main$/, 75], [/^cab_meter/, 65], [/^cab_socket/, 60],
  [/^cab_(contactor|aux)/, 95], [/^cab_mpcb/, 100], [/^cab_ovl/, 85], [/^cab_coupler/, 75],
  [/^cab_(psu|smps)/, 115], [/^cab_term/, 48], [/^cab_holder/, 40], [/^cab_(logo|1214|1212|sm1200|et200|io_rem)/, 75],
  [/^cab_(1511|sm1500|pm1500)/, 130], [/^cab_rpi/, 30], [/^cab_(board|relay8)/, 25], [/^cab_switch/, 105], [/^cab_safety/, 115],
];
const depthOf = (type) => { const sy = getSym(type); if (sy && sy.depth) return sy.depth; for (const [re, d] of DEPTH) if (re.test(type)) return d; return 70; };

/** Bauart für das 3D-Modell */
function familyOf(p, sym) {
  const t = p.type;
  if (sym.model) return sym.model;
  if (/^cab_door_btn|^cab_door_sel|^cab_door_key|^cab_door_pot|^cab_door_buzzer/.test(t)) return 'dbtn';
  if (/^cab_door_lamp/.test(t)) return 'dlamp';
  if (/^cab_door_estop/.test(t)) return 'estop';
  if (/^cab_door_main/.test(t)) return 'mainsw';
  if (/^cab_door_label/.test(t)) return 'label';
  if (/^cab_hmi/.test(t)) return 'hmi';
  if (/^cab_fan/.test(t)) return 'fan';
  if (/^cab_(contactor|aux|mpcb|ovl)/.test(t)) return 'contactor';
  if (/^cab_term|^cab_holder|^cab_coupler/.test(t)) return 'term';
  if (/^cab_(rpi|board|relay8)/.test(t)) return 'pcb';
  if (/^cab_smps/.test(t)) return 'psu';
  if (/^cab_(1511|sm1500|pm1500)/.test(t)) return 'plc1500';
  if (sym.din) return 'din';
  return 'box';
}

/** Stift, der Schaltzeichen-Operationen auf eine Canvas-Textur zeichnet (Koordinaten in mm). */
class TexPen {
  constructor(ctx) { this.c = ctx; this.lw = 0.4; }
  line(x1, y1, x2, y2, color, dash) { const c = this.c; c.strokeStyle = color; c.lineWidth = this.lw; c.setLineDash(dash ? [1.2, 1] : []); c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); c.setLineDash([]); }
  poly(pts, close, fill, stroke, lw) {
    const c = this.c; c.beginPath(); c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    if (close) c.closePath();
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw || this.lw; c.stroke(); }
  }
  circle(cx, cy, r, fill, stroke) { const c = this.c; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = this.lw; c.stroke(); } }
  text(x, y, s, size, align, color, base = 'alphabetic', bold) {
    const c = this.c; c.font = `${bold ? '700 ' : ''}${size}px -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
    c.textAlign = align || 'left'; c.textBaseline = base; c.fillStyle = color; c.fillText(s, x, y);
  }
}

let THREE = null, OrbitControls = null;
async function load() {
  if (THREE) return;
  THREE = await import('../lib/three.module.min.js');
  ({ OrbitControls } = await import('../lib/OrbitControls.js'));
}

/**
 * sheet: Blatt des Aufbauplans; scale: Maßstab (5 = 1:5); meta: { title, wiring }
 */
export async function openCabinet3D(sheet, scale, meta = {}) {
  await load();
  const k = 1 / (scale || 5);
  const R = (v) => v / k;

  // ------------------------------------------------ Oberfläche
  const root = el('div', { class: 'c3d-root' });
  const stage = el('div', { class: 'c3d-stage' });
  const info = el('span', { class: 'c3d-info' });
  const card = el('div', { class: 'c3d-card glass', hidden: true });
  const btn = (t, fn, on) => { const b = el('button', { class: `c3d-btn ${on ? 'on' : ''}`, type: 'button' }, t); b.addEventListener('click', () => fn(b)); return b; };
  let orbitBtn = null, recBtn = null, tourBtn = null, clackOn = true; // Rundflug: Kamera kreist langsam um die Szene, bis man selbst dreht
  const toggleBtn = (t, init, fn) => { let v = init; const b = btn(t, () => { v = !v; b.classList.toggle('on', v); fn(v); }, init); return b; };
  const bend = el('input', { type: 'range', min: '4', max: '15', step: '1', value: '10', class: 'c3d-range' });
  const bendLab = el('span', { class: 'c3d-lab' }, '10 × d');
  const doorAng = el('input', { type: 'range', min: '0', max: '115', step: '1', value: '0', class: 'c3d-range' });
  const placeBtn = btn('＋ Gerät setzen', () => togglePalette());
  const simBtn = meta.makeSim ? btn('Simulation ▶', () => toggleSim()) : null;
  const palette = el('div', { class: 'p3d-pal glass', hidden: true });
  const doorWrap = el('label', { class: 'c3d-slider', hidden: true }, el('span', { class: 'c3d-lab' }, 'Öffnung'), doorAng);
  const doorSeg = el('div', { class: 'c3d-seg' }, el('span', { class: 'c3d-lab' }, 'Tür'), ...[['none', 'aus'], ['closed', 'zu'], ['open', 'offen']].map(([v, l]) => {
    const b = el('button', { class: 'c3d-btn', type: 'button', dataset: { door: v } }, l);
    b.addEventListener('click', () => setDoorMode(v));
    return b;
  }));
  // Ansichten als Segment (aktive Ansicht markiert)
  const viewSeg = el('div', { class: 'c3d-seg views' }, ...[['iso', 'Isometrie'], ['front', 'Vorne'], ['top', 'Oben'], ['side', 'Seite']].map(([k, l]) => {
    const b = el('button', { class: 'c3d-btn' + (k === 'iso' ? ' on' : ''), type: 'button', dataset: { view: k } }, l);
    b.addEventListener('click', () => { viewSeg.querySelectorAll('.c3d-btn').forEach((x) => x.classList.toggle('on', x === b)); view(k); });
    return b;
  }));
  const closeBtn = el('button', { class: 'c3d-close', type: 'button', 'aria-label': 'Schließen', title: 'Schließen', html: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>' });
  closeBtn.addEventListener('click', () => close());
  // „Ansicht“-Menü: Darstellungsschalter gebündelt, damit die Leiste schlicht bleibt
  const viewMenu = el('div', { class: 'c3d-menu glass', hidden: true, role: 'menu' },
      toggleBtn('Verdrahtung', true, (v) => { wireGroup.visible = v; }),
      toggleBtn('Kanaldeckel', false, (v) => { lids.visible = v; }),
      toggleBtn('Gehäuse', true, (v) => { housing.visible = v; outside.visible = v; room.visible = v; }),
      toggleBtn('Füllgrad', false, (v) => { fillGrp.visible = v; if (v) { const f = meta.wiring && meta.wiring.fill ? [...meta.wiring.fill.values()] : []; showCard(f.length ? `<b>Kanal-Füllgrad</b><span>${f.length} Kanäle · max. ${Math.max(...f.map((q) => q.pct))} % · grün ≤ 50 %, gelb ≤ 70 %, rot = zu voll (Reserve für Nachrüstung fehlt)</span>` : '<b>Kanal-Füllgrad</b><span>Erst einen Stromlaufplan verknüpfen – dann wird die Belegung jedes Kanals berechnet.</span>'); } }),
      (orbitBtn = toggleBtn('Rundflug', false, (v) => { controls.autoRotate = v; controls.autoRotateSpeed = 0.9; })),
      (tourBtn = toggleBtn('🎥 Kamerafahrt', false, (v) => setTour(v))),
      toggleBtn('Wärmebild', false, (v) => thermal(v)),
      toggleBtn('🔊 Schützklacken', true, (v) => { clackOn = v; }));
  const viewBtn = btn('Ansicht ▾', () => {
    viewMenu.hidden = !viewMenu.hidden; viewBtn.classList.toggle('on', !viewMenu.hidden);
    if (!viewMenu.hidden) { const r = viewBtn.getBoundingClientRect(); viewMenu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 240))}px`; viewMenu.style.top = `${r.bottom + 6}px`; }
  });
  // „Mehr ▾“: seltener Gebrauchtes (Wärme, Material, Foto, Video, Biegeradius) – die Leiste bleibt schlicht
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
      el('div', { class: 'c3d-title' }, el('b', null, meta.title || 'Schaltschrank 3D'), info),
      el('span', { class: 'c3d-sp' }),
      viewSeg, simBtn, meta.onUndo ? el('button', { class: 'c3d-btn', type: 'button', title: 'Letzte Änderung am Aufbauplan rückgängig machen', 'aria-label': 'Rückgängig', onclick: () => reopen(() => meta.onUndo()) }, '↶') : null, placeBtn),
    el('div', { class: 'c3d-row sub' },
      viewBtn,
      btn('✓ Prüfen', () => cabCheck()),
      btn('🔧 Aufbau', () => assemble()),
      meta.makeSim ? toggleBtn('Prüfer', false, (v) => probeMode(v)) : null,
      el('span', { class: 'c3d-sep' }),
      doorSeg, doorWrap,
      moreBtn)), stage, palette, card, viewMenu,
  (moreMenu.append(
    btn('Wärme', () => heatCard()),
    btn('Material', () => materialCard()),
    btn('📷 Foto', () => photo()),
    (recBtn = btn('🎬 Video', () => rec && rec.toggle())),
    el('label', { class: 'c3d-slider' }, el('span', { class: 'c3d-lab' }, 'Biegeradius'), bend, bendLab)), moreMenu),
  el('div', { class: 'c3d-hint' }, 'Ziehen = drehen · zwei Finger / Mausrad = zoomen · zwei Finger ziehen = verschieben · Leitung oder Gerät antippen = Infos'));
  document.body.append(root);
  requestAnimationFrame(() => root.classList.add('show'));

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = false;
  stage.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = null; // durchsichtig: Verlauf der Oberfläche scheint durch
  const camera = new THREE.PerspectiveCamera(35, 1, 5, 30000);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.5));
  const sun = new THREE.DirectionalLight(0xffffff, 1.7); sun.position.set(700, 1000, 1600); scene.add(sun);
  const fillL = new THREE.DirectionalLight(0xffffff, 0.6); fillL.position.set(-900, -300, 900); scene.add(fillL);

  const matCache = new Map();
  const mat = (color, o = {}) => {
    const key = color + JSON.stringify(o);
    if (!o.unique && matCache.has(key)) return matCache.get(key);
    const m = new THREE.MeshStandardMaterial({ color, roughness: o.r ?? 0.6, metalness: o.m ?? 0.05, transparent: o.op != null, opacity: o.op ?? 1, emissive: o.em ?? 0x000000, emissiveIntensity: o.ei ?? 1 });
    if (!o.unique) matCache.set(key, m);
    return m;
  };
  const geoBox = (w, h, d) => new THREE.BoxGeometry(Math.max(0.1, w), Math.max(0.1, h), Math.max(0.1, d));
  const box = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(geoBox(w, h, d), m); o.position.set(x, y, z); return o; };
  const cyl = (r, len, m, seg = 24, r2) => new THREE.Mesh(new THREE.CylinderGeometry(r2 ?? r, r, len, seg), m);

  // ------------------------------------------------ Plan auswerten
  const walls = sheet.walls || [];
  const allParts = (sheet.parts || []).filter((p) => getSym(p.type)?.kind === 'cab');
  const TL3 = termLayout(allParts);
  let px0 = Infinity, py0 = Infinity, px1 = -Infinity, py1 = -Infinity;
  const plates = walls.filter((w) => w.kind === 'plate');
  for (const w of plates) { px0 = Math.min(px0, w.pts[0], w.pts[2]); px1 = Math.max(px1, w.pts[0], w.pts[2]); py0 = Math.min(py0, w.pts[1], w.pts[3]); py1 = Math.max(py1, w.pts[1], w.pts[3]); }
  if (!plates.length) {
    const add = (x, y) => { px0 = Math.min(px0, x); px1 = Math.max(px1, x); py0 = Math.min(py0, y); py1 = Math.max(py1, y); };
    for (const w of walls) { add(w.pts[0], w.pts[1]); add(w.pts[2], w.pts[3]); }
    for (const p of allParts) { const b = partBox(p); add(b.x0, b.y0); add(b.x1, b.y1); }
    if (px0 === Infinity) { px0 = 0; py0 = 0; px1 = 600 * k; py1 = 800 * k; }
    const m = 25 * k; px0 -= m; py0 -= m; px1 += m; py1 += m;
  }
  const cx = (px0 + px1) / 2, cy = (py0 + py1) / 2;
  const X = (sx) => R(sx - cx), Y = (sy) => -R(sy - cy);
  const PW = R(px1 - px0), PH = R(py1 - py0);
  const mountOf = (p) => p.mount || getSym(p.type).mount || 'plate';
  const inner = allParts.filter((p) => mountOf(p) === 'plate');
  const maxDev = inner.reduce((m, p) => Math.max(m, depthOf(p.type)), 0);
  // Unterlage: Montageplatte im Schrank oder frei aufgebaut (Lochblech, Prüfbrett) – dann ohne Gehäuse und Tür
  const base = (plates[0] && plates[0].base) || 'plate', openBase = base !== 'plate';
  const baseLabel = { plate: 'Montageplatte', perf: 'Lochblech', board: 'Prüfbrett' }[base] || 'Montageplatte';
  const box3 = openBase ? null : meta.box || null;
  const HW = box3 ? box3.w : openBase ? Math.round(PW + 100) : Math.round((PW + 50) / 50) * 50, HH = box3 ? box3.h : openBase ? Math.round(PH + 60) : Math.round((PH + 50) / 50) * 50;
  const HD = box3 ? box3.d : Math.max(200, Math.ceil((maxDev + 7.5 + 70) / 50) * 50);
  const T = 2;
  const zBack = -12 - T, zFront = HD - 12 - T; // Rückwand / Vorderkante

  // Aufstellfläche: runder Boden, der weich in den Hintergrund ausläuft, mit Kontaktschatten unter dem Sockel
  const room = new THREE.Group(); scene.add(room);
  {
    const dk = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const c = cv.getContext('2d');
    const g = c.createRadialGradient(128, 128, 10, 128, 128, 128);
    const rgb = dk ? '64,68,78' : '205,209,216';
    for (let i = 0; i <= 10; i++) { const t = i / 10; g.addColorStop(t, `rgba(${rgb},${(0.75 * (1 - t * t)).toFixed(3)})`); }
    c.fillStyle = g; c.fillRect(0, 0, 256, 256);
    const ft = new THREE.CanvasTexture(cv); ft.colorSpace = THREE.SRGBColorSpace;
    const R0 = Math.max(HW, HD) * 2.2;
    const fl = new THREE.Mesh(new THREE.CircleGeometry(R0, 64), new THREE.MeshBasicMaterial({ map: ft, transparent: true, depthWrite: false }));
    fl.rotation.x = -Math.PI / 2; fl.position.set(0, -HH / 2 - 101, zBack + HD / 2); room.add(fl);
    const sv = document.createElement('canvas'); sv.width = sv.height = 128; const s2 = sv.getContext('2d');
    const g2 = s2.createRadialGradient(64, 64, 4, 64, 64, 64); g2.addColorStop(0, 'rgba(0,0,0,0.45)'); g2.addColorStop(0.55, 'rgba(0,0,0,0.18)'); g2.addColorStop(1, 'rgba(0,0,0,0)');
    s2.fillStyle = g2; s2.fillRect(0, 0, 128, 128);
    const st = new THREE.CanvasTexture(sv);
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(HW * 1.5, HD * 1.9), new THREE.MeshBasicMaterial({ map: st, transparent: true, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.set(0, -HH / 2 - 100, zBack + HD / 2); room.add(sh);
  }

  // ------------------------------------------------ Gehäuse
  const housing = new THREE.Group();
  scene.add(housing);
  const hm = mat(0xcfd2d7, { r: 0.5, m: 0.25 });
  housing.add(box(HW, HH, T, hm, 0, 0, zBack + T / 2));
  housing.add(box(T, HH, HD, hm, -HW / 2 + T / 2, 0, zBack + HD / 2));
  housing.add(box(T, HH, HD, hm, HW / 2 - T / 2, 0, zBack + HD / 2));
  housing.add(box(HW, T, HD, hm, 0, HH / 2 - T / 2, zBack + HD / 2));
  housing.add(box(HW, T, HD, hm, 0, -HH / 2 + T / 2, zBack + HD / 2));
  { const pm = mat(0x2b2e34, { r: 0.85 }); const py = -HH / 2 - 50;
    housing.add(box(HW - 20, 100, 12, pm, 0, py, zBack + HD - 16), box(HW - 20, 100, 12, pm, 0, py, zBack + 16), box(12, 100, HD - 20, pm, -HW / 2 + 16, py, zBack + HD / 2), box(12, 100, HD - 20, pm, HW / 2 - 16, py, zBack + HD / 2)); }
  const fr = mat(0xbcc0c6, { r: 0.45, m: 0.3 });
  for (const [w, h, x, y] of [[HW, 22, 0, HH / 2 - 11], [HW, 22, 0, -HH / 2 + 11], [22, HH, -HW / 2 + 11, 0], [22, HH, HW / 2 - 11, 0]]) housing.add(box(w, h, 8, fr, x, y, zFront - 4));
  // Erdungsbolzen
  for (const [x, y] of [[-HW / 2 + 30, -HH / 2 + 30], [HW / 2 - 30, -HH / 2 + 30]]) { const b = cyl(4, 14, mat(0xb08d57, { m: 0.8, r: 0.3 })); b.rotation.x = Math.PI / 2; b.position.set(x, y, zBack + T + 7); housing.add(b); }

  // Gruppenschild: Text quer, schwarz auf weiß (bzw. gelb)
  const signTex = (p, w, h) => {
    const cv = document.createElement('canvas'); cv.width = Math.round(w * 8); cv.height = Math.round(h * 8);
    const c = cv.getContext('2d'); const sym = getSym(p.type);
    const card = (sym.ops.find((o) => o[0] === 'b' && o[5] && /^#(ffd34d|f6a04d)/.test(o[5])) || [])[5] || '#ffffff';
    c.fillStyle = card; c.fillRect(0, 0, cv.width, cv.height);
    c.strokeStyle = '#3d424d'; c.lineWidth = 4; c.strokeRect(2, 2, cv.width - 4, cv.height - 4);
    const t = p.ref || p.val || '';
    c.fillStyle = '#111'; c.font = `700 ${Math.round(cv.height * 0.55)}px -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, cv.width / 2, cv.height * (p.val && p.ref ? 0.38 : 0.52));
    if (p.val && p.ref) { c.font = `600 ${Math.round(cv.height * 0.26)}px -apple-system, "Segoe UI", Roboto, Arial, sans-serif`; c.fillText(p.val, cv.width / 2, cv.height * 0.8); }
    const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; texCache.push(tx); return tx;
  };
  // ------------------------------------------------ Texturen der Gerätefront
  const texCache = [];
  const frontTex = (p, w, h, label = true) => {
    const ppm = Math.min(9, 1400 / Math.max(w, h));
    const cv = document.createElement('canvas');
    cv.width = Math.max(16, Math.round(w * ppm)); cv.height = Math.max(16, Math.round(h * ppm));
    const c = cv.getContext('2d');
    c.fillStyle = '#eef0f3'; c.fillRect(0, 0, cv.width, cv.height);
    c.setTransform(ppm, 0, 0, ppm, (w / 2) * ppm, (h / 2) * ppm);
    try { drawSymbol(new TexPen(c), { ...p, x: 0, y: 0, k: 1, mir: false }, '#3d424d'); } catch (e) { /* */ }
    if (label && p.ref) {
      const fs = Math.max(3, Math.min(8, (w / Math.max(3, p.ref.length)) * 1.3));
      c.font = `700 ${fs}px -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      const tw = c.measureText(p.ref).width + 2;
      const ly = -h / 2 + Math.min(h * 0.12, 9);
      c.fillStyle = 'rgba(255,255,255,.95)'; c.fillRect(-tw / 2, ly - fs * 0.7, tw, fs * 1.4);
      c.strokeStyle = '#9aa0a8'; c.lineWidth = 0.2; c.strokeRect(-tw / 2, ly - fs * 0.7, tw, fs * 1.4);
      c.fillStyle = '#111'; c.fillText(p.ref, 0, ly);
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    texCache.push(t);
    return t;
  };
  /** Quader mit Textur nur auf der Vorderseite (+z) */
  const frontBox = (w, h, d, tex, side, x, y, z) => {
    const fm = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 });
    const m = new THREE.Mesh(geoBox(w, h, d), [side, side, side, side, fm, side]);
    m.position.set(x, y, z);
    return m;
  };

  // ------------------------------------------------ Gerätemodelle (Ursprung: Mitte, z = 0 = Montagefläche)
  const body = mat(0xe8eaee, { r: 0.55 });
  const bodyDark = mat(0x3b4048, { r: 0.5 });
  const screw = mat(0x9da3ab, { m: 0.7, r: 0.35 });
  const hole = mat(0x2b2f36, { r: 0.9 });
  const orange = mat(0xf08c00, { r: 0.5 });
  const lever = mat(0x2b2f36, { r: 0.4 });
  const fanRotors = [];
  function modelDevice(p, sym, w, h, d) {
    const g = new THREE.Group();
    const fam = familyOf(p, sym);
    const tex = frontTex(isTerm(p, sym) ? { ...p, ref: TL3.num.get(p.id) || '' } : p, w, h);
    const tex2 = () => tex;
    const poles = sym.din ? Math.max(1, Math.round(w / 17.5)) : Math.max(1, Math.round(w / 12));
    if (fam === 'din') {
      const dr = d * 0.62, hh = Math.min(h * 0.5, 45);
      // hinterer Körper mit Schultern, Frontbuckel mit Textur
      g.add(box(w, h, dr, body, 0, 0, dr / 2));
      const tcv = tex2();
      tcv.repeat.set(1, hh / h); tcv.offset.set(0, (1 - hh / h) / 2);
      g.add(frontBox(w * 0.98, hh, d - dr, tcv, body, 0, 0, dr + (d - dr) / 2));
      // Schraubklemmen auf den Schultern (oben/unten)
      for (let i = 0; i < poles; i++) {
        const x = -w / 2 + (w / poles) * (i + 0.5);
        for (const s of [1, -1]) {
          g.add(box(Math.min(8, w / poles * 0.6), 6, 1, hole, x, s * (h / 2 - 9), dr + 0.4));
          const sc = cyl(2.2, 2, screw, 12); sc.rotation.x = Math.PI / 2; sc.position.set(x, s * (h / 2 - 17), dr + 0.8); g.add(sc);
        }
      }
      // Kipphebel
      if (/mcb|rcd|rcbo|main$|impulse/.test(p.type)) {
        const lw = Math.min(7, w * 0.35);
        const lv = box(lw, 12, 9, /rcd|rcbo/.test(p.type) ? mat(0x1f5eff, { r: 0.4 }) : lever, 0, 4, d + 3);
        lv.rotation.x = -0.35;
        g.add(lv);
        if (/rcd|rcbo/.test(p.type)) g.add(box(5, 5, 3, mat(0xe9c46a), w / 2 - 6, -14, d + 1.5));
      }
      // Zeitrelais / Zähler: Drehknopf bzw. Display
      if (/timer|stair/.test(p.type)) { const kn = cyl(4, 5, mat(0x1f5eff)); kn.rotation.x = Math.PI / 2; kn.position.set(0, -8, d + 2.5); g.add(kn); }
      if (/plc|logo|1214|1212|sm1200/.test(fam + p.type)) {
        for (let i = 0; i < poles; i++) g.add(box(Math.min(12, w / poles * 0.8), 6, 7, mat(0x8a8f98), -w / 2 + (w / poles) * (i + 0.5), h / 2 - 7, dr + 3.5), box(Math.min(12, w / poles * 0.8), 6, 7, mat(0x8a8f98), -w / 2 + (w / poles) * (i + 0.5), -h / 2 + 7, dr + 3.5));
      }
    } else if (fam === 'contactor') {
      const dr = d * 0.55;
      g.add(box(w, h, dr, body, 0, 0, dr / 2));
      g.add(frontBox(w * 0.92, h * 0.72, d - dr, tex, body, 0, 0, dr + (d - dr) / 2));
      for (let i = 0; i < 3; i++) {
        const x = -w / 2 + (w / 3) * (i + 0.5);
        for (const s of [1, -1]) { const sc = cyl(2.4, 2, screw, 12); sc.rotation.x = Math.PI / 2; sc.position.set(x, s * (h / 2 - 6), dr + 1); g.add(sc); g.add(box(7, 6, 1, hole, x, s * (h / 2 - 11), dr + 0.4)); }
      }
      if (/mpcb/.test(p.type)) { const kn = box(10, 22, 12, mat(0x2b2f36), 0, 5, d + 6); g.add(kn); }
    } else if (fam === 'term') {
      const tm = sym.tcolor ? mat(parseInt(sym.tcolor.slice(1), 16)) : /pe/.test(p.type) ? mat(0x2e9e47) : /_n$/.test(p.type) ? mat(0x3e7bd6) : /holder/.test(p.type) ? mat(0x7ed321) : /fuse/.test(p.type) ? mat(0x9aa0a8) : mat(0xc9ccd2);
      // Klemme: schmal, vorne abgeschrägt (Stufenprofil)
      g.add(box(w * 0.98, h, d * 0.55, tm, 0, 0, d * 0.275));
      g.add(box(w * 0.98, h * 0.62, d * 0.45, tm, 0, 0, d * 0.55 + d * 0.225));
      const isPE = sym.tcolor ? sym.tcolor === '#2e9e47' : /pe/.test(p.type);
      if (isPE) for (const y of [-7, 9]) g.add(box(w * 0.99, 5, d * 0.46, mat(0xf2d43a), 0, y, d * 0.775));
      if (sym.tcolor ? sym.term : !/holder|end/.test(p.type)) {
        const n = p.type === 'cab_term_bridge' ? 10 : 1;
        for (let i = 0; i < n; i++) {
          const x = -w / 2 + (w / n) * (i + 0.5);
          g.add(box(Math.min(3.6, w / n * 0.7), 6, 5, orange, x, h * 0.36, d * 0.55 + 2.5), box(Math.min(3.6, w / n * 0.7), 6, 5, orange, x, -h * 0.36, d * 0.55 + 2.5));
          g.add(box(w / n * 0.8, 6, 0.6, hole, x, h * 0.25, d + 0.1));
        }
        // Bezeichnungsschild
        g.add(frontBox(w * 0.9, Math.min(10, h * 0.18), 1, tex, mat(0xffffff), 0, 0, d + 0.5));
      }
      if (/fuse/.test(p.type)) g.add(box(w * 0.9, h * 0.38, 6, mat(0x2b2f36), 0, -2, d + 3));
    } else if (fam === 'sign') {
      // Endhalter/Trennplatte mit Schilderträger: Gruppenbezeichnung oben quer lesbar
      const tm = mat(parseInt((sym.tcolor || '#8a8f98').slice(1), 16), { r: 0.55 });
      if (!sym.overlay) { g.add(box(w * 0.98, h, d * 0.55, tm, 0, 0, d * 0.275)); g.add(box(w * 0.98, h * 0.5, d * 0.4, tm, 0, -h * 0.1, d * 0.75)); }
      const sw = Math.max(18, (String(p.ref || p.val || '').length + 1) * 6), sh = 12;
      const st = signTex(p, sw, sh);
      const card = frontBox(sw, sh, 1.2, st, mat(0xffffff), 0, h / 2 - sh / 2 - 2, d + 3);
      card.rotation.x = -0.35; g.add(card);
      g.add(box(Math.min(w, 4), 6, 6, tm, 0, h / 2 - sh / 2 - 2, d - 1));
    } else if (fam === 'plc' || fam === 'plc1500') {
      const dk = fam === 'plc1500';
      const bm = dk ? mat(0x3b4048, { r: 0.45 }) : mat(0xdde0e4, { r: 0.5 });
      g.add(box(w, h, d * 0.85, bm, 0, 0, d * 0.425));
      g.add(frontBox(w * 0.96, h * 0.92, d * 0.15, tex, bm, 0, 0, d * 0.85 + d * 0.075));
      // Klemmleisten mit orangen Push-in-Hebeln
      const n = Math.max(2, Math.round(w / 6));
      for (const s of [1, -1]) {
        g.add(box(w * 0.92, 10, 10, mat(dk ? 0x2b2f36 : 0x9aa0a8), 0, s * (h / 2 - 9), d * 0.85 + 4));
        for (let i = 0; i < n; i++) g.add(box(Math.min(3.2, w / n * 0.6), 4, 3, orange, -w * 0.44 + (w * 0.88 / n) * (i + 0.5), s * (h / 2 - 9), d * 0.85 + 10));
      }
      // LED-Reihe
      for (let i = 0; i < Math.min(16, Math.round(w / 5)); i++) g.add(box(2, 2, 1, mat(i % 3 ? 0x9be3a9 : 0x2ec05a, { em: i % 3 ? 0x000000 : 0x1c8a3a, ei: 0.8 }), -w / 2 + 4 + i * 4.5, h / 2 - 22, d + 0.5));
    } else if (fam === 'psu') {
      g.add(frontBox(w, h, d, tex, mat(0xc9cdd3, { m: 0.4, r: 0.4 }), 0, 0, d / 2));
    } else if (fam === 'switch') {
      g.add(frontBox(w, h, d, tex, mat(0xc9ccd2, { r: 0.5 }), 0, 0, d / 2));
      for (let i = 0; i < 8; i++) g.add(box(11, 9, 6, hole, -12 + (i % 2) * 13 * 1.0 - 0.5, 15 - Math.floor(i / 2) * 7.5 - 0, d - 2.6));
    } else if (fam === 'safety') {
      g.add(frontBox(w, h, d, tex, mat(0xf2c500, { r: 0.45 }), 0, 0, d / 2));
    } else if (fam === 'pcb') {
      // Platine auf Abstandsbolzen
      for (const [x, y] of [[-w / 2 + 4, -h / 2 + 4], [w / 2 - 4, -h / 2 + 4], [-w / 2 + 4, h / 2 - 4], [w / 2 - 4, h / 2 - 4]]) { const s = cyl(2, 10, screw, 8); s.rotation.x = Math.PI / 2; s.position.set(x, y, 5); g.add(s); }
      g.add(frontBox(w, h, 1.6, tex, mat(/relay8/.test(p.type) ? 0x1d4fa0 : 0x2f8a46), 0, 0, 10.8));
      if (/relay8/.test(p.type)) for (let i = 0; i < 8; i++) g.add(box(14, 18, 15, mat(0x2a6bd6, { r: 0.4 }), -w / 2 + 8 + i * (w - 16) / 7, 4, 19));
      if (/rpi/.test(p.type)) { g.add(box(21, 16, 14, screw, w / 2 - 12, -8, 18)); g.add(box(21, 16, 14, screw, w / 2 - 12, 10, 18)); g.add(box(16, 16, 2, mat(0x3a3f47), -20, 2, 12.6)); }
    } else {
      g.add(frontBox(w, h, d, tex, body, 0, 0, d / 2));
    }
    g.userData = { part: p, sym, kind: 'device' };
    return g;
  }

  /** Teile an Tür/außen: +z zeigt nach außen */
  function modelOutside(p, sym, w, h) {
    const g = new THREE.Group();
    const fam = familyOf(p, sym);
    const tex = frontTex(p, w, h, false);
    const bezel = mat(0x1d1d1f, { r: 0.4 });
    const colorOf = (t) => (/red|estop/.test(t) ? 0xe53935 : /lamp/.test(t) ? 0xffd34d : /sel|key|pot|buzzer/.test(t) ? 0x3d424d : 0x4caf50);
    if (fam === 'dbtn' || fam === 'dlamp') {
      const r1 = cyl(14, 5, mat(0xc9ccd2, { m: 0.6, r: 0.3 }), 28); r1.rotation.x = Math.PI / 2; r1.position.z = 2.5; g.add(r1);
      const r2 = cyl(12, 4, bezel, 28); r2.rotation.x = Math.PI / 2; r2.position.z = 6; g.add(r2);
      const c = sym.tcolor ? parseInt(sym.tcolor.slice(1), 16) : colorOf(p.type);
      const cap = cyl(10, fam === 'dlamp' ? 8 : 5, mat(c, { r: fam === 'dlamp' ? 0.2 : 0.45, em: fam === 'dlamp' ? c : 0x000000, ei: 0.35, op: fam === 'dlamp' ? 0.9 : undefined }), 28);
      cap.rotation.x = Math.PI / 2; cap.position.z = 10; g.add(cap);
      if (/sel|key/.test(p.type)) g.add(box(4, 16, 6, mat(0x2b2f36), 0, 0, 14));
      if (/pot/.test(p.type)) { const kn = cyl(8, 10, mat(0x2b2f36), 20); kn.rotation.x = Math.PI / 2; kn.position.z = 13; g.add(kn); }
    } else if (fam === 'estop') {
      g.add(box(w, h, 2, mat(0xffd34d), 0, 0, 1));
      const ring = cyl(15, 6, bezel, 28); ring.rotation.x = Math.PI / 2; ring.position.z = 5; g.add(ring);
      const mush = cyl(20, 12, mat(0xe53935, { r: 0.35 }), 32, 18); mush.rotation.x = Math.PI / 2; mush.position.z = 14; g.add(mush);
    } else if (fam === 'mainsw') {
      g.add(box(w, h, 3, mat(0xffd34d), 0, 0, 1.5));
      const hub = cyl(16, 10, mat(0xe53935), 28); hub.rotation.x = Math.PI / 2; hub.position.z = 8; g.add(hub);
      g.add(box(12, h * 0.75, 16, mat(0xe53935, { r: 0.4 }), 0, 0, 16));
    } else if (fam === 'hmi') {
      g.add(box(w, h, 8, mat(0x2f333a), 0, 0, 4));
      const scr = new THREE.Mesh(geoBox(w * 0.89, h * 0.76, 1), new THREE.MeshStandardMaterial({ color: 0x9fc6e8, emissive: 0x3b6e99, emissiveIntensity: 0.6, roughness: 0.2 }));
      scr.position.set(0, h * 0.05, 8.6); g.add(scr);
    } else if (fam === 'fan') {
      // Rahmen mit Lamellengitter, dahinter dreht sich der Rotor (sichtbar zwischen den Lamellen)
      const fr = mat(0xd9dce1), r0 = Math.min(w, h) * 0.4;
      g.add(box(w, h, 3, mat(0x2b2f36), 0, 0, 1.5));
      g.add(box(w, (h - 2 * r0) / 2, 16, fr, 0, (h + 2 * r0) / 4, 8), box(w, (h - 2 * r0) / 2, 16, fr, 0, -(h + 2 * r0) / 4, 8));
      g.add(box((w - 2 * r0) / 2, 2 * r0, 16, fr, (w + 2 * r0) / 4, 0, 8), box((w - 2 * r0) / 2, 2 * r0, 16, fr, -(w + 2 * r0) / 4, 0, 8));
      const rotor = new THREE.Group(), bm = mat(0x3a3f47, { r: 0.5 });
      const hub = cyl(r0 * 0.28, 8, bm, 18); hub.rotation.x = Math.PI / 2; rotor.add(hub);
      for (let i = 0; i < 5; i++) { const b = box(r0 * 0.95, r0 * 0.32, 2, bm, r0 * 0.5, 0, 0); b.rotation.x = 0.35; const arm = new THREE.Group(); arm.add(b); arm.rotation.z = i * Math.PI * 2 / 5; rotor.add(arm); }
      rotor.position.z = 7; g.add(rotor); fanRotors.push(rotor);
      for (let i = -4; i <= 4; i++) g.add(box(w * 0.8, 3, 4, mat(0xbfc3c9), 0, i * 11, 15));
    } else if (fam === 'cee') {
      const c = p.type.includes('16_3') ? 0x1f6fd6 : 0xd62828;
      g.add(box(w, h, 40, mat(c, { r: 0.45 }), 0, 0, 20));
      const sock = cyl(w * 0.34, 30, mat(c, { r: 0.5 }), 28); sock.rotation.x = Math.PI / 2; sock.position.set(0, -4, 52); g.add(sock);
      const lid = box(w * 0.75, w * 0.72, 4, mat(c, { r: 0.4 }), 0, -4 + w * 0.36, 70);
      lid.rotation.x = -0.9; lid.position.y += 12; lid.position.z -= 4; g.add(lid);
    } else if (fam === 'schuko') {
      g.add(box(w, h, 36, mat(0x8a8f98), 0, 0, 18));
      const lid = cyl(w * 0.36, 6, mat(0x6c717a), 28); lid.rotation.x = Math.PI / 2; lid.position.z = 39; g.add(lid);
    } else if (fam === 'harting') {
      g.add(box(w, h, 30, mat(0x9aa0a8, { m: 0.4, r: 0.4 }), 0, 0, 15));
      g.add(box(w * 0.66, h * 0.66, 30, mat(0x6c717a), 0, 0, 45));
      for (const s of [1, -1]) g.add(box(8, 30, 10, mat(0x2b2f36), s * (w / 2 - 2), 0, 36));
    } else if (fam === 'gland') {
      const r = w / 2;
      const nut = cyl(r, 8, mat(0x3d424d, { r: 0.5 }), 6); nut.rotation.x = Math.PI / 2; nut.position.z = 4; g.add(nut);
      const dome = cyl(r * 0.85, 14, mat(0x2b2f36, { r: 0.5 }), 20, r * 0.6); dome.rotation.x = Math.PI / 2; dome.position.z = 15; g.add(dome);
      const cable = cyl(r * 0.45, 140, mat(0x1d1d1f, { r: 0.7 }), 16); cable.rotation.x = Math.PI / 2; cable.position.z = 90; g.add(cable);
    } else if (fam === 'tower') {
      const base = cyl(20, 20, mat(0x3d424d), 24); base.rotation.x = Math.PI / 2; base.position.z = 10; g.add(base);
      [[0x4caf50, 20], [0xffd34d, 48], [0xe53935, 76]].forEach(([c, z]) => { const s = cyl(19, 26, mat(c, { r: 0.25, em: c, ei: 0.25, op: 0.9 }), 24); s.rotation.x = Math.PI / 2; s.position.z = z + 13; g.add(s); });
      const cap = cyl(19, 6, mat(0x3d424d), 24); cap.rotation.x = Math.PI / 2; cap.position.z = 105; g.add(cap);
    } else if (fam === 'label') {
      g.add(frontBox(w, h, 1, frontTex(p, w, h, true), mat(0xffffff), 0, 0, 0.5));
    } else {
      g.add(frontBox(w, h, 30, tex, body, 0, 0, 15));
    }
    g.userData = { part: p, sym, kind: 'device' };
    return g;
  }

  // ------------------------------------------------ Montageplatte, Schienen, Kanäle
  let plateMat = mat(0xd9dce1, { r: 0.42, m: 0.45 });
  let plateT = 3;
  const plateFor = (wmm, hmm) => {
    if (base === 'perf') {
      // Lochblech: echte Löcher (Alpha-Maske) Ø 6,5 mm im Raster 20 mm
      const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c = cv.getContext('2d');
      c.fillStyle = '#fff'; c.fillRect(0, 0, 64, 64); c.fillStyle = '#000'; c.beginPath(); c.arc(32, 32, 10.4, 0, 7); c.fill();
      const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(wmm / 20, hmm / 20);
      return new THREE.MeshStandardMaterial({ color: 0xc9cdd3, roughness: 0.5, metalness: 0.35, alphaMap: t, alphaTest: 0.5, side: THREE.DoubleSide });
    }
    if (base === 'board') {
      const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256; const c = cv.getContext('2d');
      c.fillStyle = '#d9b47c'; c.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 46; i++) { c.strokeStyle = `rgba(${120 + (i * 37) % 40},${80 + (i * 17) % 30},40,${0.12 + (i % 5) * 0.04})`; c.lineWidth = 1 + (i % 3); c.beginPath(); const y = (i * 5.7) % 256; c.moveTo(0, y); c.bezierCurveTo(80, y + 6 * Math.sin(i), 170, y - 6 * Math.cos(i), 256, y + 2); c.stroke(); }
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(wmm / 500, hmm / 500);
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.82, metalness: 0 });
    }
    return plateMat;
  };
  if (base === 'board') plateT = 18;
  const plateMeshes = [];
  if (plates.length) {
    for (const w of plates) {
      const x0 = Math.min(w.pts[0], w.pts[2]), x1 = Math.max(w.pts[0], w.pts[2]), y0 = Math.min(w.pts[1], w.pts[3]), y1 = Math.max(w.pts[1], w.pts[3]);
      const pm = box(R(x1 - x0), R(y1 - y0), plateT, plateFor(R(x1 - x0), R(y1 - y0)), X((x0 + x1) / 2), Y((y0 + y1) / 2), -plateT / 2); pm.userData.surface = 'plate'; scene.add(pm); plateMeshes.push(pm);
    }
    if (openBase) {
      // Standfüße hinter der Platte bis zum Boden
      const sm = base === 'board' ? mat(0xa77d4e, { r: 0.8 }) : mat(0x4b5059, { r: 0.45, m: 0.55 });
      const yb = Y(py1), fy = -HH / 2 - 100;
      for (const sx of [-1, 1]) {
        const fx = sx * (PW / 2 - Math.min(90, PW * 0.18));
        scene.add(box(30, yb - fy + 40, 25, sm, fx, (yb + 40 + fy) / 2, -plateT - 12.5));
        scene.add(box(45, 18, 320, sm, fx, fy + 9, 60));
      }
    }
  } else { const pm = box(PW, PH, 3, plateMat, 0, 0, -1.5); pm.userData.surface = 'plate'; scene.add(pm); plateMeshes.push(pm); }
  const railMat = mat(0xc3c8cf, { r: 0.3, m: 0.75 });
  const railDark = mat(0x8f959e, { r: 0.4, m: 0.6 });
  const ductMat = mat(0x9aa0a8, { r: 0.75 });
  const lidMat = mat(0xa7adb5, { r: 0.65 });
  const lids = new THREE.Group(); lids.visible = false;
  const fillGrp = new THREE.Group(); fillGrp.visible = false;
  scene.add(lids); scene.add(fillGrp);
  const ducts = [], asmRails = [], asmDucts = [];
  for (const w of walls) {
    if (w.kind !== 'rail' && w.kind !== 'duct') continue;
    const [ax, ay, bx, by] = w.pts;
    const horiz = Math.abs(ay - by) <= Math.abs(ax - bx);
    const len = R(horiz ? Math.abs(bx - ax) : Math.abs(by - ay));
    const wid = R(w.t || 7);
    const mx = X((ax + bx) / 2), my = Y((ay + by) / 2);
    const gw = horiz ? len : wid, gh = horiz ? wid : len;
    if (w.kind === 'rail') {
      const dep = w.h || (wid > 20 ? 7.5 : 5.5);
      // Hutprofil: Steg vorne mit Langlöchern (angedeutet), zwei Seitenwände, Füße
      const rg = new THREE.Group();
      rg.add(box(gw, gh * 0.72, 1.2, railMat, 0, 0, dep - 0.6));
      const e = (horiz ? gh : gw) * 0.36;
      if (horiz) { rg.add(box(gw, 1, dep, railDark, 0, e, dep / 2), box(gw, 1, dep, railDark, 0, -e, dep / 2), box(gw, gh * 0.14, 1, railMat, 0, gh * 0.43, 0.5), box(gw, gh * 0.14, 1, railMat, 0, -gh * 0.43, 0.5)); }
      else { rg.add(box(1, gh, dep, railDark, e, 0, dep / 2), box(1, gh, dep, railDark, -e, 0, dep / 2), box(gw * 0.14, gh, 1, railMat, gw * 0.43, 0, 0.5), box(gw * 0.14, gh, 1, railMat, -gw * 0.43, 0, 0.5)); }
      for (let d = 12.5; d < len - 7; d += 25) rg.add(box(horiz ? 15 : 5.2, horiz ? 5.2 : 15, 1.4, hole, horiz ? -len / 2 + d : 0, horiz ? 0 : -len / 2 + d, dep - 0.55));
      rg.position.set(mx, my, 0);
      scene.add(rg); asmRails.push({ g: rg, horiz, len });
    } else {
      const dep = w.h || (wid <= 30 ? 40 : 60);
      const g = new THREE.Group();
      g.add(box(gw, gh, 2, ductMat, 0, 0, 1));
      const fingers = Math.max(2, Math.floor(len / 12.5));
      for (let i = 0; i < fingers; i++) {
        const t = -len / 2 + (i + 0.5) * (len / fingers);
        const fl = len / fingers - 4.2;
        if (horiz) { g.add(box(fl, 2, dep, ductMat, t, gh / 2 - 1, dep / 2), box(fl, 2, dep, ductMat, t, -gh / 2 + 1, dep / 2)); }
        else { g.add(box(2, fl, dep, ductMat, gw / 2 - 1, t, dep / 2), box(2, fl, dep, ductMat, -gw / 2 + 1, t, dep / 2)); }
      }
      g.position.set(mx, my, 0);
      scene.add(g); asmDucts.push({ g, horiz, len });
      { const lid = box(gw + 1.5, gh + 1.5, 2, lidMat, mx, my, dep + 1); lid.userData.z0 = dep + 1; lids.add(lid); }
      // Füllgrad-Anzeige (Belegung aus der Verdrahtung): grün ≤ 50 %, gelb ≤ 70 %, rot darüber
      const fl = meta.wiring && meta.wiring.fill && meta.wiring.fill.get(w.id);
      if (fl) {
        const col = fl.pct > 70 ? 0xef4444 : fl.pct > 50 ? 0xf59e0b : 0x22c55e;
        const fm = box(gw - 4, gh - 4, 1, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55 }), mx, my, 2.6);
        fm.userData = { kind: 'fill', pct: fl.pct, n: fl.n }; fillGrp.add(fm);
      }
      ducts.push({ id: w.id, horiz, x0: mx - gw / 2, x1: mx + gw / 2, y0: my - gh / 2, y1: my + gh / 2, cx: mx, cy: my, dep });
    }
  }

  // ------------------------------------------------ Geräte innen
  const pickables = [];
  const devices = [];
  const railList = walls.filter((r) => r.kind === 'rail' && Math.abs(r.pts[1] - r.pts[3]) < 0.01);
  const railYs = railList.map((r) => r.pts[1]);
  for (const p of inner) {
    const sym = getSym(p.type);
    const b = partBox(p);
    const w = R(b.x1 - b.x0), h = R(b.y1 - b.y0);
    const onRail = railList.find((r) => Math.abs(r.pts[1] - p.y) < 0.01);
    const base = (onRail ? (onRail.h || ((onRail.t || 7) / k > 20 ? 7.5 : 5.5)) : 0) + (sym.overlay && !sym.sign ? 42 : 0);
    const d = depthOf(p.type);
    const g = modelDevice(p, sym, w, h, d);
    g.position.set(X((b.x0 + b.x1) / 2), Y((b.y0 + b.y1) / 2), base);
    scene.add(g);
    pickables.push(g);
    devices.push({ g, base, p, sym, x0: g.position.x - w / 2, x1: g.position.x + w / 2, y0: g.position.y - h / 2, y1: g.position.y + h / 2, z: base + d, w, h, din: sym.din });
  }

  // ------------------------------------------------ Tür und Außenteile
  const door = new THREE.Group();
  door.visible = false;
  const doorPivot = new THREE.Group();
  doorPivot.position.set(-HW / 2, 0, zFront + 2);
  doorPivot.add(door);
  scene.add(doorPivot);
  const dW = HW, dH = HH;
  door.add(box(dW, dH, 3, mat(0xcfd2d7, { r: 0.45, m: 0.25 }), dW / 2, 0, 1.5));
  door.add(box(dW - 30, dH - 30, 14, mat(0xc4c7cc, { r: 0.5, m: 0.2 }), dW / 2, 0, -8)); // Türversteifung innen
  const handle = new THREE.Group();
  handle.add(box(24, 120, 10, mat(0x2b2f36, { r: 0.35 }), 0, 0, 8), box(14, 60, 18, mat(0x3d424d), 0, -18, 16));
  handle.position.set(dW - 45, 0, 3); door.add(handle);
  const outside = new THREE.Group();
  scene.add(outside);
  const used = { right: [], left: [], top: [], bottom: [] };
  for (const p of allParts) {
    const m = mountOf(p);
    if (m === 'plate') continue;
    const sym = getSym(p.type);
    const b = partBox(p);
    const w = R(b.x1 - b.x0), h = R(b.y1 - b.y0);
    const g = modelOutside(p, sym, w, h);
    const px = X((b.x0 + b.x1) / 2), py = Y((b.y0 + b.y1) / 2);
    if (m === 'door') {
      g.position.set(px + HW / 2, py, 3);
      door.add(g);
    } else {
      // Außenwand: gleiche Höhe (bzw. Breite) wie auf dem Plan, über die Tiefe verteilt
      const list = used[m] || [];
      const along = m === 'top' || m === 'bottom' ? px : py;
      const clash = list.filter((q) => Math.abs(q - along) < (m === 'top' || m === 'bottom' ? w : h) * 0.9).length;
      list.push(along);
      const zz = zBack + HD * 0.55 - clash * Math.max(w, h) * 1.15;
      if (m === 'right') { g.position.set(HW / 2, py, zz); g.rotation.y = Math.PI / 2; }
      else if (m === 'left') { g.position.set(-HW / 2, py, zz); g.rotation.y = -Math.PI / 2; }
      else if (m === 'top') { g.position.set(px, HH / 2, zz); g.rotation.x = -Math.PI / 2; }
      else if (m === 'bottom') { g.position.set(px, -HH / 2 - 100, zz); g.rotation.x = Math.PI / 2; }
      outside.add(g);
    }
    pickables.push(g);
  }
  /** Fläche → Lage am Schrank (Blickrichtung beim Bestücken: von dort, wo man steht) */
  function mountFace(face, G) {
    const holder = new THREE.Group();
    holder.add(G);
    if (face === 'door-out') { holder.position.set(HW / 2, 0, 3); door.add(holder); return; }
    if (face === 'door-in') { holder.position.set(HW / 2, 0, -15); holder.rotation.y = Math.PI; door.add(holder); return; }
    if (face === 'right-out') { holder.position.set(HW / 2, 0, zMid); holder.rotation.y = Math.PI / 2; }
    else if (face === 'right-in') { holder.position.set(HW / 2 - T, 0, zMid); holder.rotation.y = -Math.PI / 2; }
    else if (face === 'left-out') { holder.position.set(-HW / 2, 0, zMid); holder.rotation.y = -Math.PI / 2; }
    else if (face === 'left-in') { holder.position.set(-HW / 2 + T, 0, zMid); holder.rotation.y = Math.PI / 2; }
    else if (face === 'top-out') { holder.position.set(0, HH / 2, zMid); holder.rotation.x = -Math.PI / 2; }
    else if (face === 'bottom-in') { holder.position.set(0, -HH / 2 + T, zMid); holder.rotation.x = -Math.PI / 2; }
    else if (face === 'top-in' || face === 'bottom-out') { holder.position.set(0, face === 'top-in' ? HH / 2 - T : -HH / 2, zMid); holder.rotation.x = Math.PI / 2; G.rotation.z = Math.PI; }
    (face.endsWith('-out') ? outside : housing).add(holder);
  }
  // ---- Flächen-Blätter: Tür innen/außen, Seitenwände, Dach, Boden (innen/außen)
  const T2 = T;
  const zMid = zBack + HD / 2;
  const faceSheets = (meta.sheets || []).filter((sh) => sh.meta && sh.meta.mount && sh.meta.mount !== 'plate');
  for (const fs of faceSheets) {
    const face = fs.meta.mount;
    const outer = face.endsWith('-out');
    // Bezugspunkt: Mitte des Flächenumrisses
    const ref = (fs.walls || []).find((w) => w.kind === 'plate');
    let fx = 100, fy = 100;
    if (ref) { fx = (ref.pts[0] + ref.pts[2]) / 2; fy = (ref.pts[1] + ref.pts[3]) / 2; }
    else if (fs.parts.length) { let a = Infinity, b2 = Infinity, c2 = -Infinity, d2 = -Infinity; for (const p of fs.parts) { const bb = partBox(p); a = Math.min(a, bb.x0); b2 = Math.min(b2, bb.y0); c2 = Math.max(c2, bb.x1); d2 = Math.max(d2, bb.y1); } fx = (a + c2) / 2; fy = (b2 + d2) / 2; }
    const U = (sx) => R(sx - fx), V = (sy) => -R(sy - fy);
    const G = new THREE.Group();
    // Schienen und Kanäle auf der Fläche
    for (const w of fs.walls || []) {
      if (w.kind !== 'rail' && w.kind !== 'duct') continue;
      const [ax, ay, bx, by] = w.pts;
      const horiz = Math.abs(ay - by) <= Math.abs(ax - bx);
      const len = R(horiz ? Math.abs(bx - ax) : Math.abs(by - ay)), wid = R(w.t || 7);
      const gw = horiz ? len : wid, gh = horiz ? wid : len;
      const mx = U((ax + bx) / 2), my = V((ay + by) / 2);
      if (w.kind === 'rail') { G.add(box(gw, gh * 0.72, 1.2, railMat, mx, my, 6.9)); G.add(box(gw, gh, 1, railDark, mx, my, 0.5)); }
      else { const dep = wid <= 30 ? 40 : 60; G.add(box(gw, gh, 2, ductMat, mx, my, 1)); for (const sgn of [1, -1]) G.add(box(horiz ? gw : 2, horiz ? 2 : gh, dep, ductMat, horiz ? mx : mx + sgn * (gw / 2 - 1), horiz ? my + sgn * (gh / 2 - 1) : my, dep / 2)); }
    }
    const fRails = (fs.walls || []).filter((r) => r.kind === 'rail' && Math.abs(r.pts[1] - r.pts[3]) < 0.01).map((r) => r.pts[1]);
    for (const p of fs.parts) {
      const sym = getSym(p.type);
      if (!sym || sym.kind !== 'cab') continue;
      const bb = partBox(p);
      const w = R(bb.x1 - bb.x0), h = R(bb.y1 - bb.y0);
      const devLike = (sym.mount || 'plate') === 'plate';
      const g = devLike ? modelDevice(p, sym, w, h, depthOf(p.type)) : modelOutside(p, sym, w, h);
      g.position.set(U((bb.x0 + bb.x1) / 2), V((bb.y0 + bb.y1) / 2), devLike && fRails.some((y) => Math.abs(y - p.y) < 0.01) ? 7.5 : 0);
      g.userData.face = face;
      G.add(g);
      pickables.push(g);
    }
    mountFace(face, G);
  }
  // Setz-Flächen (unsichtbar) für alle Flächen – zum Bestücken direkt in 3D
  const surfaces = [];
  const surfMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  for (const f of ['door-out', 'door-in', 'left-out', 'left-in', 'right-out', 'right-in', 'top-out', 'top-in', 'bottom-out', 'bottom-in']) {
    const [fw, fh] = f.startsWith('door') ? [HW, HH] : f.startsWith('left') || f.startsWith('right') ? [HD, HH] : [HW, HD];
    const G = new THREE.Group();
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), surfMat);
    pl.position.z = 0.8; pl.userData.surface = f;
    G.add(pl);
    mountFace(f, G);
    surfaces.push(pl);
  }
  // LED-Schrankleuchte mit Türkontakt: geht an, sobald die Tür geöffnet wird (Punktlicht + leuchtender Streifen)
  const cabLights = devices.filter((d) => d.p.type === 'cab_light').map((d) => {
    const cx2 = (d.x0 + d.x1) / 2, L = new THREE.PointLight(0xfff1d6, 0, 1400, 2);
    L.position.set(cx2, d.y0 - 30, d.z + 60); scene.add(L);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(Math.max(20, (d.x1 - d.x0) * 0.88), 5, 4), new THREE.MeshStandardMaterial({ color: 0xfffbe8, emissive: 0xfff1c8, emissiveIntensity: 0 }));
    strip.position.set(cx2, (d.y0 + d.y1) / 2 - 4, d.z + 2); scene.add(strip);
    return { L, strip };
  });
  // Tür zeigen, sobald Türbauteile vorhanden sind
  const hasDoorParts = !openBase && (allParts.some((p) => mountOf(p) === 'door') || (meta.sheets || []).some((sh) => sh.meta && /^door/.test(sh.meta.mount || '') && (sh.parts || []).length > 0));
  setDoorMode(hasDoorParts ? 'open' : 'none');
  if (openBase) { housing.visible = false; outside.visible = false; doorSeg.hidden = true; doorWrap.hidden = true; viewMenu.querySelectorAll('button').forEach((b) => { if (/Gehäuse/.test(b.textContent)) b.hidden = true; }); }
  if (meta.face && meta.face.startsWith('door')) setDoorMode('open');
  function setDoor(deg) {
    doorPivot.rotation.y = -deg * Math.PI / 180;
    const on = !door.visible || deg > 12;
    for (const c of cabLights) { c.L.intensity = on ? 1.2e5 : 0; c.strip.material.emissiveIntensity = on ? 1.6 : 0; }
  }
  doorAng.addEventListener('input', () => setDoor(+doorAng.value));
  function setDoorMode(m) {
    door.visible = m !== 'none';
    if (m === 'none') setDoor(+doorAng.value);
    doorWrap.hidden = m !== 'open';
    doorSeg.querySelectorAll('[data-door]').forEach((b) => b.classList.toggle('on', b.dataset.door === m));
    if (m === 'closed') { doorAng.value = '0'; setDoor(0); }
    if (m === 'open') { if (+doorAng.value < 10) doorAng.value = '105'; setDoor(+doorAng.value); }
  }

  // ------------------------------------------------ Verdrahtung
  const wireGroup = new THREE.Group();
  scene.add(wireGroup);
  const wireMats = new Map();
  const wmat = (hex) => { if (!wireMats.has(hex)) wireMats.set(hex, mat(new THREE.Color(hex).getHex(), { r: 0.42 })); return wireMats.get(hex); };
  const DIA = 3; // Außendurchmesser der Ader in mm
  const markerGeo = new THREE.CylinderGeometry(2.4, 2.4, 7, 12), markerMat = mat(0xf7f7f5, { r: 0.5 });
  const W = meta.wiring;
  let wireCount = 0;
  /** Polylinie mit gerundeten Ecken (Biegeradius) als Rohr. */
  function tube(points0, radiusFactor, material, data) {
    const r0 = radiusFactor * DIA;
    // doppelte Punkte entfernen – sonst wird eine Ecke übersprungen und die Ader läuft schräg quer durch den Schrank
    const points = points0.filter((p, i) => i === 0 || p.distanceTo(points0[i - 1]) > 0.01);
    if (points.length < 2) points.push(points0[points0.length - 1].clone().add(new THREE.Vector3(0, 0.02, 0)));
    const path = new THREE.CurvePath();
    let prev = points[0];
    for (let i = 1; i < points.length - 1; i++) {
      const a = points[i - 1], b = points[i], c = points[i + 1];
      const ab = b.clone().sub(a), bc = c.clone().sub(b);
      const la = ab.length(), lc = bc.length();
      if (la < 0.01 || lc < 0.01) continue;
      const r = Math.min(r0, la / 2, lc / 2);
      const p1 = b.clone().sub(ab.normalize().multiplyScalar(r)), p2 = b.clone().add(bc.normalize().multiplyScalar(r));
      if (prev.distanceTo(p1) > 0.01) path.add(new THREE.LineCurve3(prev.clone(), p1));
      path.add(new THREE.QuadraticBezierCurve3(p1, b.clone(), p2));
      prev = p2;
    }
    path.add(new THREE.LineCurve3(prev.clone(), points[points.length - 1].clone()));
    const segs = Math.min(400, Math.max(16, Math.round(path.getLength() / 6)));
    const m = new THREE.Mesh(new THREE.TubeGeometry(path, segs, DIA / 2, 7, false), material);
    m.userData = data;
    return m;
  }
  function buildWires() {
    for (const c of [...wireGroup.children]) { wireGroup.remove(c); if (!c.userData.marker) c.geometry.dispose(); }
    const rf = +bend.value;
    wireCount = 0;
    if (W && W.wires.length) {
      // Geroutete Leitungen aus dem Stromlaufplan
      const ductAt = (x, y) => ducts.find((d) => x >= d.x0 - 1 && x <= d.x1 + 1 && y >= d.y0 - 1 && y <= d.y1 + 1);
      W.wires.forEach((w, wi) => {
        const pts = [];
        for (let i = 0; i < w.pts.length; i += 2) pts.push([X(w.pts[i]), Y(w.pts[i + 1])]);
        const devZ = (x, y) => { const d = devices.find((q) => x >= q.x0 - 2 && x <= q.x1 + 2 && y >= q.y0 - 2 && y <= q.y1 + 2); return d ? Math.max(20, d.z * 0.55) : 30; };
        const lane = ((wi % 7) - 3) * 2.2;
        const v = [];
        pts.forEach(([x, y], i) => {
          const dd = ductAt(x, y);
          const z = dd && i > 0 && i < pts.length - 1 ? dd.dep * 0.45 + lane : devZ(x, y);
          if (i === 0 || i === pts.length - 1) {
            // vom Geräteanschluss senkrecht nach vorne/hinten in den Kanal
            v.push(new THREE.Vector3(x, y + (i === 0 ? 0 : 0), z));
          } else v.push(new THREE.Vector3(x, y, z));
        });
        // Anschlussstück: vom Klemmpunkt kurz geradeaus, dann in den Kanal
        if (v.length >= 2) {
          const s = v[0], n1 = v[1];
          const dir = Math.sign(n1.y - s.y) || 1;
          v.splice(1, 0, new THREE.Vector3(s.x, s.y + dir * 12, s.z));
          const e = v[v.length - 1], n2 = v[v.length - 2];
          const dir2 = Math.sign(n2.y - e.y) || 1;
          v.splice(v.length - 1, 0, new THREE.Vector3(e.x, e.y + dir2 * 12, e.z));
        }
        const m = tube(v, rf, wmat(w.color), { kind: 'wire', w });
        wireGroup.add(m);
        // Aderkennzeichnung: weiße Markierungshülse an beiden Enden (wie Aufsteckmarkierer)
        if (W.wires.length < 400 && v.length >= 2) for (const [a, b] of [[v[0], v[1]], [v[v.length - 1], v[v.length - 2]]]) {
          const d = b.clone().sub(a); const L = d.length(); if (L < 0.5) continue; d.normalize();
          const mk = new THREE.Mesh(markerGeo, markerMat); mk.position.copy(a).addScaledVector(d, Math.min(7, L * 0.6));
          mk.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d); mk.userData = { kind: 'wire', w, marker: true }; wireGroup.add(mk);
        }
        wireCount++;
      });
    } else {
      // Schema-Verdrahtung: von den Klemmen in den nächsten Kanal
      const power = (d) => /cab_(mcb|rcd|rcbo|main|mpcb|contactor|ovl|spd)/.test(d.p.type);
      for (const d of devices) {
        if (/^cab_(holder|rpi|switch)/.test(d.p.type)) continue;
        const n = d.din ? Math.max(1, Math.round(d.w / 17.5)) : Math.max(1, Math.min(8, Math.round(d.w / 12)));
        for (const side of [1, -1]) {
          const edgeY = side > 0 ? d.y1 : d.y0;
          let duct = null, best = Infinity;
          for (const c of ducts) {
            if (!c.horiz || c.x1 < d.x0 || c.x0 > d.x1) continue;
            const dist = side > 0 ? c.y0 - edgeY : edgeY - c.y1;
            if (dist > -1 && dist < 260 && dist < best) { best = dist; duct = c; }
          }
          if (!duct) continue;
          for (let i = 0; i < n; i++) {
            const x = d.x0 + (d.w / n) * (i + 0.5);
            let color = '#1d3fa0';
            if (/^cab_term_pe/.test(d.p.type)) color = '#2e9e3e';
            else if (/_n$/.test(d.p.type)) color = '#4aa3ff';
            else if (power(d)) color = '#1d1d1f';
            else if (/^cab_(psu|smps)/.test(d.p.type)) color = i % 2 ? '#1d3fa0' : '#d62828';
            const zt = Math.max(12, d.z * 0.55);
            const yEntry = side > 0 ? duct.y0 : duct.y1;
            const v = [
              new THREE.Vector3(x, edgeY - side * 8, zt), new THREE.Vector3(x, edgeY + side * 8, zt),
              new THREE.Vector3(x, yEntry + side * 3, duct.dep * 0.5), new THREE.Vector3(x + (i - n / 2) * 1.5, duct.cy, duct.dep * 0.4),
              new THREE.Vector3(x + (i - n / 2) * 1.5 + 40 * (i % 2 ? 1 : -1), duct.cy, duct.dep * 0.35),
            ];
            wireGroup.add(tube(v, rf, wmat(color), { kind: 'wire', w: { net: 'Schema', from: d.p.ref || d.sym.name, to: 'Kanal', colorName: '', len: 0, demo: true } }));
            wireCount++;
          }
        }
      }
    }
    info.textContent = openBase ? `${baseLabel} ${Math.round(PW)} × ${Math.round(PH)} mm (frei, ohne Gehäuse) · ${devices.length} Geräte · ${wireCount} Leitungen` : `Gehäuse ${HW} × ${HH} × ${HD} mm · Platte ${Math.round(PW)} × ${Math.round(PH)} mm · ${devices.length} Geräte · ${wireCount} ${W && W.wires.length ? 'Leitungen (antippen)' : 'Leitungen (Schema – Stromlaufplan verknüpfen für echte Verdrahtung)'}`;
  }
  bend.addEventListener('input', () => { bendLab.textContent = `${bend.value} × d`; buildWires(); });
  buildWires();

  // ------------------------------------------------ Simulation (verknüpfter Stromlaufplan)
  let sim = null, simTimer = 0, simLast = 0;
  const LAMP_RGB = (v) => (/rot|\brd\b|red/i.test(v) ? 0xef4444 : /grün|gruen|\bgn\b|green/i.test(v) ? 0x22c55e : /blau|\bbu\b|blue/i.test(v) ? 0x3b82f6 : /weiß|weiss|\bwh\b|white/i.test(v) ? 0xf1f5f9 : 0xffd60a);
  function simParts(ref) { return sim ? sim.parts.filter((x) => (x.part.ref || '').trim() === (ref || '').trim()) : []; }
  function overlay(g, key, make) { if (!g.userData[key]) { g.userData[key] = make(); g.add(g.userData[key]); } return g.userData[key]; }
  const glowMats = new Map();
  function simVisuals() {
    // stromführende Leitungen leuchten (Stromfluss aus der Simulation des verknüpften Stromlaufplans)
    const flow = sim && sim.flowNets ? sim.flowNets() : null;
    for (const m of wireGroup.children) {
      const w = m.userData && m.userData.w; if (!w || m.userData.marker) continue;
      if (!m.userData.mat0) m.userData.mat0 = m.material;
      const live = !!(flow && w.net && flow.has(w.net));
      if (live) {
        const c = m.userData.mat0.color.getHex();
        if (!glowMats.has(c)) glowMats.set(c, new THREE.MeshStandardMaterial({ color: c, roughness: 0.35, emissive: new THREE.Color(c).lerp(new THREE.Color(0xffd34d), 0.45), emissiveIntensity: 0.9 }));
        m.material = glowMats.get(c);
      } else m.material = m.userData.mat0;
    }
    for (const g of pickables) {
      const p = g.userData.part, sym = g.userData.sym;
      if (!p || !p.ref) continue;
      const fam = familyOf(p, sym);
      const on = sim ? sim.loadOn(p.ref) : null;
      const box0 = partBox(p), w = R(box0.x1 - box0.x0), h = R(box0.y1 - box0.y0);
      if (fam === 'dlamp' || fam === 'tower') {
        const sp = simParts(p.ref).find((x) => x.part.val);
        const col = LAMP_RGB(`${p.val || ''} ${sp ? sp.part.val : ''}`);
        const glow = overlay(g, 'glow', () => { const m = new THREE.Mesh(new THREE.SphereGeometry(Math.min(w, h) * (fam === 'tower' ? 0.6 : 0.34), 20, 14), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75 })); m.position.z = fam === 'tower' ? 60 : 26; return m; });
        glow.visible = !!on;
      } else if (on !== null && ['contactor', 'din', 'box'].includes(fam)) {
        // Schaltstellungsanzeige: grün = Spule angezogen
        const ind = overlay(g, 'ind', () => { const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(8, w * 0.7), 9, 3), new THREE.MeshBasicMaterial({ color: 0x22c55e })); m.position.set(0, h * 0.3, depthOf(p.type) + 2); return m; });
        ind.visible = !!on;
        // hörbares Klacken beim Anziehen/Abfallen (nur bei echtem Zustandswechsel)
        if (sim && g.userData.wasOn !== undefined && g.userData.wasOn !== !!on && fam === 'contactor') clack(!!on);
        g.userData.wasOn = !!on;
      }
      if (fam === 'dbtn' || fam === 'estop') {
        const act = simParts(p.ref).some((x) => sim && sim.actuated(x.part));
        g.position.z = g.userData.z0 ?? (g.userData.z0 = g.position.z);
        if (act) g.position.z = g.userData.z0 - 3;
      }
    }
  }
  const testApi = { // für Tests/Fehlersuche
    sim: () => sim,
    nets: () => [...new Set(wireGroup.children.map((m) => m.userData.w && m.userData.w.net).filter(Boolean))],
    wireAt: (net) => {
      const m = wireGroup.children.find((q) => q.userData.w && q.userData.w.net === net && !q.userData.marker); if (!m) return null;
      m.geometry.computeBoundingSphere(); const v = m.geometry.boundingSphere.center.clone(); m.localToWorld(v); v.project(camera);
      const r = renderer.domElement.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height];
    },
  };
  window.fingernoteCab = testApi;
  // Schütz-Klacken (synthetisch per WebAudio): Anziehen = kräftiger Doppelschlag, Abfallen = heller und leiser
  let actx = null;
  function clack(pull) {
    if (!actx || !clackOn) return;
    const t = actx.currentTime, n = Math.floor(actx.sampleRate * 0.04), b = actx.createBuffer(1, n, actx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (n * (pull ? 0.18 : 0.1)));
    for (const [dt, v] of pull ? [[0, 0.5], [0.012, 0.25]] : [[0, 0.22]]) {
      const src = actx.createBufferSource(); src.buffer = b;
      const f = actx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = pull ? 1800 : 3200; f.Q.value = 1.2;
      const g = actx.createGain(); g.gain.value = v;
      src.connect(f).connect(g).connect(actx.destination); src.start(t + dt);
    }
  }
  async function toggleSim() {
    if (!actx && (window.AudioContext || window.webkitAudioContext)) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { actx = null; } }
    if (sim) {
      clearInterval(simTimer); sim = null; simVisuals();
      simBtn.textContent = 'Simulation ▶'; simBtn.classList.remove('on'); info.textContent = '';
      return;
    }
    sim = await meta.makeSim();
    if (!sim) return;
    simBtn.textContent = 'Simulation ■'; simBtn.classList.add('on');
    simLast = performance.now();
    simTimer = setInterval(() => {
      const now = performance.now(); sim.step(Math.min(0.5, (now - simLast) / 1000)); simLast = now;
      simVisuals();
      const on = sim.summary();
      info.textContent = on.length ? `Ein: ${on.join(', ')}` : 'Simulation: Taster an der Tür antippen';
    }, 100);
    setDoorMode('closed'); view('front');
    showCard('<b>Simulation läuft</b><span>Taster, Not-Halt und Schalter an der Tür antippen. Leuchtmelder leuchten, Schütze zeigen grün, wenn sie angezogen haben, und stromführende Leitungen leuchten auf.</span>');
  }

  // ------------------------------------------------ Antippen: Infos
  const ray = new THREE.Raycaster();
  let hl = null; // hervorgehobene Leitungen (ganzes Potential): [{ m, mat }]
  const ghostMat = new THREE.MeshStandardMaterial({ color: 0xb9bec6, transparent: true, opacity: 0.18, depthWrite: false });
  const unHl = () => { if (hl) { for (const q of hl) q.m.material = q.mat; hl = null; } };
  // ------------------------------------------------ Wärmebilanz (vereinfacht nach DIN EN 60890 / IEC TR 60890)
  // Verlustleistung der Geräte → Übertemperatur ΔT = P / (k · A_eff), Stahlblech k ≈ 5,5 W/(m²·K), Wandmontage
  const LOSS = { cab_contactor: 2.5, cab_aux: 1.2, cab_mpcb: 6, cab_ovl: 2.5, cab_mcb1: 2.2, cab_mcb3: 6.6, cab_rcd2: 3, cab_rcd4: 5, cab_rcbo: 3, cab_main: 4, cab_spd: 0.5,
    cab_timer: 1.5, cab_coupler: 0.8, cab_impulse: 1, cab_stair: 1, cab_psu: 12, cab_bell: 3, cab_meter: 2, cab_logo: 3, cab_logo_dm: 1.5, cab_1214: 12, cab_1212: 10, cab_sm1200: 2.5,
    cab_1511: 6, cab_sm1500: 2.5, cab_pm1500: 9, cab_et200: 3, cab_term: 0.3, cab_term_pe: 0, cab_term_n: 0.3, cab_term_fuse: 1, cab_term_2: 0.5, cab_smps: 30, cab_smps_s: 8,
    cab_rpi: 6, cab_board: 8, cab_relay8: 4, cab_switch: 5, cab_safety: 3, cab_coupler_pi: 0.6, cab_io_rem: 3, cab_vfd: 30, cab_soft: 12, cab_thermo: 0.2, cab_neozed: 6, cab_hmi: 8, cab_heater: 0, cab_light: 0, cab_holder: 0, cab_term_end: 0,
    cab_phase: 1.2, cab_ct: 0.5, cab_rev: 3, cab_mccb: 18, cab_iolink: 4, cab_ups: 9, cab_dist: 0.4 };
  // Wärmebild: Geräte nach Verlustleistung einfärben (blau = kühl, gelb = warm, rot = heiß)
  const heatMats = new Map();
  function thermal(on) {
    for (const g of pickables) {
      const p = g.userData.part; if (!p || mountOf(p) !== 'plate') continue;
      const v = LOSS[p.type] ?? 1, t = Math.min(1, v / 15);
      const c = new THREE.Color(0x3b82f6).lerp(new THREE.Color(0xfacc15), Math.min(1, t * 2)).lerp(new THREE.Color(0xef4444), Math.max(0, t * 2 - 1));
      const key = c.getHex();
      if (!heatMats.has(key)) heatMats.set(key, new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.35 + t * 0.5, roughness: 0.6 }));
      g.traverse((o) => {
        if (!o.isMesh) return;
        if (on) { if (!o.userData.matTh) o.userData.matTh = o.material; o.material = heatMats.get(key); }
        else if (o.userData.matTh) { o.material = o.userData.matTh; delete o.userData.matTh; }
      });
    }
    wireGroup.visible = !on ? true : wireGroup.visible;
    if (on) heatCard();
  }
  // ------------------------------------------------ Materialliste: Leitungsbedarf je Farbe/Querschnitt, Aderendhülsen, Kanal, Hutschiene, Geräte
  function materialCard() {
    const lenOf = (w) => { const [ax, ay, bx, by] = w.pts; return R(Math.max(Math.abs(bx - ax), Math.abs(by - ay))); };
    const railM = walls.filter((w) => w.kind === 'rail').reduce((a, w) => a + lenOf(w), 0) / 1000;
    const ductM = walls.filter((w) => w.kind === 'duct').reduce((a, w) => a + lenOf(w), 0) / 1000;
    const wires = (W && W.wires ? W.wires : []).filter((w) => !w.demo);
    const byKind = new Map();
    // Aderleitung: bis 1 mm² H05V-K (300/500 V), darüber H07V-K (450/750 V)
    for (const w of wires) { const q = w.mm2 || 1.5; const k = `${q <= 1 ? 'H05V-K' : 'H07V-K'} ${String(q).replace('.', ',')} mm² ${w.colorName || ''}`.trim(); byKind.set(k, (byKind.get(k) || 0) + (w.len || 0)); }
    const devs = new Map();
    for (const p of allParts) { const n = getSym(p.type).name.replace(/\s*\(.*\)$/, ''); devs.set(n, (devs.get(n) || 0) + 1); }
    const m = (v) => v.toFixed(1).replace('.', ',');
    const rows = [['Position', 'Menge', 'Einheit']];
    for (const [k, mm] of [...byKind].sort((a, b) => b[1] - a[1])) rows.push([`Aderleitung ${k} (inkl. 15 % Zuschlag)`, m(mm / 1000 * 1.15), 'm']);
    if (wires.length) rows.push(['Aderendhülsen (2 je Ader)', String(wires.length * 2), 'Stk.']);
    if (ductM) rows.push(['Verdrahtungskanal', m(ductM), 'm']);
    if (railM) rows.push(['Tragschiene (Hutschiene)', m(railM), 'm']);
    for (const [n, c] of [...devs].sort((a, b) => b[1] - a[1])) rows.push([n, String(c), 'Stk.']);
    const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    showCard(`<b>Materialliste</b><div class="c3d-mat">${rows.slice(1).map((r) => `<span>${esc(r[0])}</span><b>${esc(r[1])} ${r[2]}</b>`).join('')}</div>${wires.length ? '' : '<small>Leitungen erscheinen, sobald ein Stromlaufplan verknüpft ist.</small>'}`);
    const dl = el('button', { class: 'ctx-btn', type: 'button' }, 'Als CSV teilen');
    dl.addEventListener('click', async () => {
      const csv = '\ufeff' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
      const { offerFile } = await import('./editor-ui.js');
      offerFile(new Blob([csv], { type: 'text/csv' }), `${(meta.title || 'Schaltschrank').replace(/[\\/:*?"<>|]/g, '-')} – Material.csv`, 'Materialliste ist fertig');
    });
    card.append(el('div', { class: 'p3d-cardbtns' }, dl));
  }
  let heatAmb = 35;   // Umgebungstemperatur für die Wärmebilanz (in der Karte einstellbar)
  function heatCard() {
    if (openBase) { showCard(`<b>Wärme</b><span>${baseLabel} ist frei aufgebaut – ohne Gehäuse staut sich keine Wärme. Die Wärmebilanz gilt nur für geschlossene Schaltschränke.</span>`); return; }
    const parts = allParts.filter((p) => mountOf(p) === 'plate');
    let P = 0; const top = [];
    for (const p of parts) { const v = LOSS[p.type] ?? 1; P += v; if (v >= 5) top.push([p.ref || getSym(p.type).name, v]); }
    const Wm = HW / 1000, Hm = HH / 1000, Dm = HD / 1000;
    const A = 1.4 * Wm * (Hm + Dm) + 1.8 * Dm * Hm; // Wandmontage: Rückwand trägt nicht bei
    const dT = P / (5.5 * A), amb = heatAmb, inside = amb + dT, max = 55;
    const fan = allParts.some((p) => ['cab_fan', 'cab_fan_out'].includes(p.type)), heat = allParts.some((p) => p.type === 'cab_heater');
    const flow = dT > max - amb ? 3.1 * P / Math.max(1, max - amb - 5) : 0, sizeNeed = Math.max(0, P - 5.5 * A * Math.max(0, max - amb)); // Lüfter: V = f · P / ΔT_zul (f ≈ 3,1 m³·K/Wh auf Meereshöhe)
    const ok = inside <= max;
    top.sort((a, b) => b[1] - a[1]);
    showCard(`<b>Wärmebilanz Schaltschrank</b>
      <div class="muted" style="font-size:12px;margin:2px 0 8px">Vereinfacht nach IEC TR 60890 · Wandmontage · Umgebung ${amb} °C</div>
      <div style="line-height:1.5">Verlustleistung ≈ <strong>${P.toFixed(0)} W</strong> (${parts.length} Geräte)<br>
      Wirksame Oberfläche ≈ ${A.toFixed(2).replace('.', ',')} m²<br>
      Übertemperatur ≈ <strong>${dT.toFixed(1).replace('.', ',')} K</strong> → innen ca. <strong style="color:${ok ? '#16a34a' : '#dc2626'}">${inside.toFixed(0)} °C</strong> (zulässig ≈ ${max} °C)</div>
      ${top.length ? `<div style="margin-top:6px;font-size:12px">Größte Wärmequellen: ${top.slice(0, 4).map(([r, v]) => `${r} ${v} W`).join(' · ')}</div>` : ''}
      <div style="margin-top:8px;font-size:13px">${ok ? (fan ? 'Gut – der Filterlüfter wäre nicht nötig.' : 'Gut – natürliche Konvektion reicht aus.') : fan ? `Filterlüfter vorhanden – Luftstrom mind. ${flow.toFixed(0)} m³/h wählen.` : `Zu warm – Filterlüfter mit mind. ${flow.toFixed(0)} m³/h oder größeres Gehäuse einplanen.`}
      ${heat ? '<br>Heizung vorhanden: verhindert Kondenswasser bei Kälte (mit Thermostat regeln).' : ''}</div>`);
    // Umgebungstemperatur verstellen → Bilanz rechnet sofort neu
    const lab = el('span', { class: 'p3d-spdval' }, `${amb} °C`);
    const rg = el('input', { type: 'range', min: '15', max: '50', step: '1', value: String(amb), class: 'p3d-spd', 'aria-label': 'Umgebungstemperatur' });
    rg.addEventListener('input', () => { lab.textContent = `${rg.value} °C`; });
    rg.addEventListener('change', () => { heatAmb = +rg.value; heatCard(); });
    card.append(el('label', { class: 'p3d-spdrow' }, el('span', {}, 'Umgebung'), rg, lab));
    if (sizeNeed > 0) card.append(el('div', { class: 'muted', style: 'font-size:12px;margin-top:4px' }, `Kühlgerät alternativ: Nutzkühlleistung ≈ ${Math.ceil(sizeNeed / 50) * 50} W`));
  }
  const showCard = (html) => { card.innerHTML = html; card.hidden = false; };
  /** Schrank prüfen: Überschneidungen, Geräte neben der Hutschiene / außerhalb der Platte, volle Kanäle, Wärme */
  function cabCheck() {
    const out = []; // [Stufe, Gerät|null, Text]
    const nm = (d) => `${d.p.ref ? d.p.ref + ' ' : ''}${d.sym.name.replace(/\s*\(.*\)$/, '')}`;
    const ds = devices.filter((d) => d.g && d.g.parent), e = 0.6;
    // Behebung: Gerät verschieben (der Aufbauplan dockt an die Schiene an und sucht einen freien Platz)
    const mv = (d, sx, sy, label) => (meta.onEdit ? [label, () => reopen(() => meta.onEdit(d.p.id, 'move', cx + sx * k, cy - sy * k), { check: true })] : null);
    const rails = walls.filter((r) => r.kind === 'rail' && Math.abs(r.pts[1] - r.pts[3]) < 0.01).map((r) => ({ y: Y(r.pts[1]), x0: Math.min(X(r.pts[0]), X(r.pts[2])), x1: Math.max(X(r.pts[0]), X(r.pts[2])) }));
    for (let i = 0; i < ds.length; i++) for (let j = i + 1; j < ds.length; j++) {
      const a = ds[i], b = ds[j];
      if (a.sym.overlay || b.sym.overlay) continue; // Brücken, Aufsteckschilder, Kammschienen sitzen auf anderen Geräten
      if (a.x0 + e < b.x1 && b.x0 + e < a.x1 && a.y0 + e < b.y1 && b.y0 + e < a.y1) out.push(['err', a, `Überschneidet sich mit ${nm(b)}.`, mv(b, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, `${b.p.ref || 'Gerät'} auf freien Platz`)]);
    }
    for (const d of ds) {
      if (d.din && !d.sym.overlay && !/Aufsteck/.test(d.sym.name) && !rails.some((r) => d.y0 - e <= r.y && r.y <= d.y1 + e && d.x0 < r.x1 && r.x0 < d.x1)) {
        const cxd = (d.x0 + d.x1) / 2, cyd = (d.y0 + d.y1) / 2, r = rails.slice().sort((a2, b2) => Math.abs(a2.y - cyd) - Math.abs(b2.y - cyd))[0];
        out.push(['warn', d, 'Hutschienengerät sitzt nicht auf einer Hutschiene.', r ? mv(d, Math.max(r.x0 + (d.x1 - d.x0) / 2, Math.min(r.x1 - (d.x1 - d.x0) / 2, cxd)), r.y, 'Auf die nächste Hutschiene setzen') : null]);
      }
      for (const du of ducts) if (d.x0 + e < du.x1 && du.x0 + e < d.x1 && d.y0 + e < du.y1 && du.y0 + e < d.y1) { out.push(['err', d, 'Liegt auf einem Kabelkanal.']); break; }
      if (plateMeshes.length && !plateMeshes.some((pm) => { const bb = new THREE.Box3().setFromObject(pm); return d.x0 >= bb.min.x - e && d.x1 <= bb.max.x + e && d.y0 >= bb.min.y - e && d.y1 <= bb.max.y + e; })) out.push(['err', d, 'Ragt über die Montageplatte hinaus.']);
    }
    // Betriebsmittelkennzeichen: fehlend oder doppelt (Klemmen -X… dürfen sich wiederholen)
    const refs = new Map();
    for (const d of ds) {
      const r = String(d.p.ref || '').trim();
      if (!r && (d.sym.overlay || /Zubehör|Schilder|Abschluss|Endhalter|Brücken|Beschriftung|Kabelverschraub|Schienen|Erden/.test(d.sym.sub || ''))) continue;
      if (!r) { if (!/klemm|kanal|schiene|duct|rail|endhalter|abdeck|brücke|querverbind|schild|beschrift|trennplatte|zubehör/i.test(d.sym.name + ' ' + d.p.type)) out.push(['warn', d, 'Ohne Betriebsmittelkennzeichen (z. B. -K1) – im Plan unter „Eigenschaften“ eintragen.']); continue; }
      if (/^-?X/i.test(r) || /klemm/i.test(d.sym.name)) continue;
      if (refs.has(r)) out.push(['warn', d, `Kennzeichen ${r} ist doppelt vergeben (auch ${refs.get(r).sym.name.replace(/\s*\(.*\)$/, '')}).`]); else refs.set(r, d);
    }
    // Platzreserve je Hutschiene (üblich: rund 20 % frei für spätere Erweiterungen)
    rails.forEach((r, ri) => {
      const L = r.x1 - r.x0; if (L < 1) return;
      const used = ds.filter((d) => !d.sym.overlay && d.y0 - e <= r.y && r.y <= d.y1 + e && d.x0 < r.x1 && r.x0 < d.x1).reduce((a2, d) => a2 + Math.min(d.x1, r.x1) - Math.max(d.x0, r.x0), 0);
      const pct = Math.round(used / L * 100);
      if (pct > 80) out.push(['warn', null, `Hutschiene ${ri + 1} ist zu ${Math.min(100, pct)} % belegt – weniger als 20 % Reserve für Erweiterungen.`]);
    });
    const fill = meta.wiring && meta.wiring.fill ? [...meta.wiring.fill.values()] : [];
    const full = fill.filter((f) => f.pct > 70);
    if (full.length) out.push(['warn', null, `${full.length} Kabelkanal${full.length > 1 ? 'kanäle' : ''} über 70 % gefüllt (max. ${Math.max(...full.map((f) => f.pct))} %) – Reserve für Nachrüstung fehlt.`.replace('Kabelkanalkanäle', 'Kabelkanäle')]);
    // Wärme wie in „Wärme“: vereinfachte Bilanz nach IEC TR 60890
    const P = allParts.filter((p) => mountOf(p) === 'plate').reduce((a2, p) => a2 + (LOSS[p.type] ?? 1), 0);
    const Wm = HW / 1000, Hm = HH / 1000, Dm = HD / 1000, A = 1.4 * Wm * (Hm + Dm) + 1.8 * Dm * Hm, inside = heatAmb + P / (5.5 * A);
    if (inside > 55) out.push(['err', null, `Zu warm: innen ca. ${inside.toFixed(0)} °C bei ${heatAmb} °C Umgebung – Filterlüfter oder Kühlgerät vorsehen (Details unter „Wärme“).`]);
    const lookAt = (d) => { const c = new THREE.Vector3((d.x0 + d.x1) / 2, (d.y0 + d.y1) / 2, d.z); const off = camera.position.clone().sub(controls.target).normalize().multiplyScalar(Math.max(320, (d.x1 - d.x0) * 4)); controls.target.copy(c); camera.position.copy(c).add(off); controls.update(); };
    card.replaceChildren(el('b', null, out.length ? `Schrank prüfen – ${out.length} Hinweis${out.length > 1 ? 'e' : ''}` : 'Schrank prüfen'),
      out.length ? el('div', { class: 'p3d-chk' }, out.map(([lv, d, t, fix]) => {
        const r = el('div', { class: `p3d-chkrow ${lv} ${d ? 'go' : ''}` }, el('i', null, lv === 'err' ? '✕' : '!'), el('span', null, d ? el('b', null, nm(d)) : null, d ? ' – ' : '', t,
          fix ? el('button', { class: 'ctx-btn primary', type: 'button', onclick: (ev) => { ev.stopPropagation(); fix[1](); } }, fix[0]) : null));
        if (d) r.addEventListener('click', () => lookAt(d));
        return r;
      })) : el('span', null, `✓ Keine Auffälligkeiten: ${ds.length} Geräte frei von Überschneidungen, auf Schiene bzw. Platte, Wärme im grünen Bereich (innen ca. ${inside.toFixed(0)} °C).`));
    card.hidden = false;
  }
  // ------------------------------------------------ Zweipoliger Spannungsprüfer: zwei Leitungen antippen → Spannung zwischen ihren Potentialen
  let probing = false, probeA = null;
  const tips = [0xe53935, 0x111318].map((c) => { const m = new THREE.Mesh(new THREE.SphereGeometry(5, 14, 10), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.3 })); m.visible = false; scene.add(m); return m; });
  async function probeMode(on) {
    probing = on; probeA = null; tips.forEach((t) => { t.visible = false; });
    if (!on) { card.hidden = true; return; }
    if (!sim) await toggleSim();
    wireGroup.visible = true;
    showCard('<b>Spannungsprüfer</b><span>Erste Leitung antippen (rote Messspitze), dann die zweite (schwarze). Gemessen wird wie mit einem zweipoligen Prüfer zwischen den beiden Potentialen.</span><small>Taster an der Tür betätigen und erneut messen – z. B. vor und hinter einem Kontakt.</small>');
  }
  function probeAt(w, pt) {
    const esc = (s2) => String(s2 ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    if (!w || !w.net || w.demo) { showCard('<b>Hier nicht messbar</b><span>Nur echte Leitungen aus dem verknüpften Stromlaufplan haben ein Potential.</span>'); return; }
    if (!probeA || probeA.done) {
      probeA = { net: w.net, name: w.id || w.net };
      tips[0].position.copy(pt); tips[0].visible = true; tips[1].visible = false;
      showCard(`<b>Rote Messspitze: ${esc(probeA.name)}</b><span>Potential ${esc(w.net)} – jetzt die zweite Leitung antippen.</span>`);
      return;
    }
    tips[1].position.copy(pt); tips[1].visible = true;
    const m = sim ? sim.measure(probeA.net, w.net) : { v: null, text: 'Simulation läuft nicht' };
    const big = m.v === null ? '–' : `${m.v} V`;
    showCard(`<div class="c3d-meter ${m.v ? 'live' : ''}"><b>${big}</b><span>${esc(m.text)}</span></div><span>${esc(probeA.name)} ↔ ${esc(w.id || w.net)}</span><small>Nächste Leitung antippen = neue Messung.</small>`);
    probeA.done = true;
  }
  const pick = (cx2, cy2) => {
    const r = renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((cx2 - r.left) / r.width) * 2 - 1, -((cy2 - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(v, camera);
    const objs = [...(wireGroup.visible ? wireGroup.children : []), ...pickables];
    const hits = ray.intersectObjects(objs, true);
    unHl();
    if (!hits.length) { card.hidden = true; return; }
    let o = hits[0].object;
    while (o && !o.userData.kind) o = o.parent;
    if (!o) { card.hidden = true; return; }
    if (probing) { if (o.userData.kind === 'wire') probeAt(o.userData.w, hits[0].point); else showCard('<b>Spannungsprüfer</b><span>Eine Leitung antippen – Geräte bedienen geht, wenn der Prüfer aus ist.</span>'); return; }
    if (sim && o.userData.kind === 'device' && o.userData.part && o.userData.part.ref) {
      const ctl = simParts(o.userData.part.ref).filter((x) => sim.operable(x.part));
      if (ctl.length) {
        for (const x of ctl) { sim.press(x.part); setTimeout(() => { if (sim) sim.release(x.part); }, 400); }
        simVisuals();
        showCard(`<b>${o.userData.part.ref} betätigt</b><span>${ctl.map((x) => x.sym.name).join(', ')}</span>`);
        return;
      }
    }
    const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    if (o.userData.kind === 'wire') {
      const w = o.userData.w;
      // ganzes Potential verfolgen: alle Leitungen desselben Netzes leuchten, der Rest wird blass
      const hot = mat(0xff9f1c, { em: 0xff7b00, ei: 0.6 }), hot2 = mat(0xffc46b, { em: 0xff9f1c, ei: 0.35 });
      const same = !w.demo && w.net ? wireGroup.children.filter((m) => m.userData.w && m.userData.w.net === w.net) : [o];
      hl = wireGroup.children.filter((m) => m.isMesh).map((m) => ({ m, mat: m.material }));
      for (const q of hl) q.m.material = q.m === o ? hot : same.includes(q.m) ? hot2 : ghostMat;
      const ends = [...new Set(same.filter((m) => !m.userData.marker).flatMap((m) => [m.userData.w.from, m.userData.w.to]).filter(Boolean))];
      const tot = same.filter((m) => !m.userData.marker).reduce((a, m) => a + (m.userData.w.len || 0), 0);
      showCard(w.demo ? `<b>Schema-Leitung</b><span>${esc(w.from)} → Kabelkanal</span><small>Für echte Leitungen: im Aufbauplan „Mehr → Stromlaufplan verknüpfen“.</small>`
        : `<b>Leitung ${esc(w.id || '')} · ${esc(w.net)}</b><span>${esc(w.from)} → ${esc(w.to)}</span><span>Farbe: ${esc(w.colorName)} · ${String(w.mm2).replace('.', ',')} mm² · ca. ${w.len} mm</span>`
          + (ends.length > 2 ? `<span>Potential ${esc(w.net)}: ${same.filter((m) => !m.userData.marker).length} Leitungen · ${(tot / 1000).toFixed(1).replace('.', ',')} m · verbindet ${ends.slice(0, 12).map(esc).join(', ')}${ends.length > 12 ? ' …' : ''}</span>` : '')
          + '<small>Hell = dieses Potential, blass = andere Leitungen. Leer antippen = alles wieder normal.</small>');
    } else {
      const p = o.userData.part, sym = o.userData.sym;
      setTimeout(() => {
        if (!meta.onEdit) return;
        card.append(el('div', { class: 'p3d-cardbtns' },
          mountOf(p) === 'plate' ? el('button', { class: 'ctx-btn', onclick: () => startMoveDev(p, sym) }, 'Verschieben') : null,
          el('button', { class: 'ctx-btn', onclick: () => reopen(() => meta.onEdit(p.id, 'rot')) }, 'Drehen'),
          el('button', { class: 'ctx-btn', onclick: () => reopen(() => meta.onEdit(p.id, 'props')) }, 'Eigenschaften'),
          el('button', { class: 'ctx-btn danger', onclick: () => reopen(() => meta.onEdit(p.id, 'del')) }, 'Löschen')));
      }, 0);
      showCard(`<b>${esc(p.ref || '')} ${esc(sym.name)}</b>${p.val ? `<span>${esc(p.val)}</span>` : ''}${p.note ? `<span>${esc(p.note)}</span>` : ''}<small>Einbauort: ${({ plate: 'Montageplatte', door: 'Tür', left: 'Seitenwand links', right: 'Seitenwand rechts', top: 'Dach', bottom: 'Boden', 'door-out': 'Tür außen', 'door-in': 'Tür innen', 'left-out': 'Seitenwand links außen', 'left-in': 'Seitenwand links innen', 'right-out': 'Seitenwand rechts außen', 'right-in': 'Seitenwand rechts innen', 'top-out': 'Dach außen', 'top-in': 'Dach innen', 'bottom-out': 'Boden außen', 'bottom-in': 'Boden innen' })[o.userData.face || mountOf(p)]}</small>`);
    }
  };
  let downAt = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY, performance.now()]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!downAt) return;
    const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]);
    if (moved < 6 && performance.now() - downAt[2] < 500) { if (moveDev) moveDevTo(e.clientX, e.clientY); else if (placeType) placeAt(e.clientX, e.clientY); else pick(e.clientX, e.clientY); }
    downAt = null;
  });
  // Vorschau beim Setzen: Umriss des Geräts liegt auf Platte, Tür oder Wand unter dem Zeiger
  const ghost = new THREE.Group();
  ghost.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.35, depthWrite: false, depthTest: false, side: THREE.DoubleSide })),
    new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1)), new THREE.LineBasicMaterial({ color: 0x2563eb, depthTest: false })));
  ghost.visible = false; ghost.renderOrder = 5;
  scene.add(ghost);
  const gN = new THREE.Vector3();
  // Gerät auf der Montageplatte verschieben: „Verschieben“ → Zielpunkt antippen → rastet auf der nächsten Hutschiene ein
  let moveDev = null;
  function startMoveDev(p, sym) {
    moveDev = { p, sym };
    card.replaceChildren(el('b', null, `${p.ref || ''} ${sym.name} verschieben`.trim()), el('span', null, 'Jetzt die Zielstelle auf der Montageplatte antippen – das Gerät rastet auf der nächsten Hutschiene ein.'),
      el('div', { class: 'p3d-cardbtns' }, el('button', { class: 'ctx-btn', onclick: () => { moveDev = null; ghost.visible = false; card.hidden = true; } }, 'Abbrechen')));
    card.hidden = false;
  }
  function moveDevTo(cx2, cy2) {
    const md = moveDev; moveDev = null; ghost.visible = false;
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((cx2 - r.left) / r.width) * 2 - 1, -((cy2 - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObjects(plateMeshes, false)[0];
    if (!hit) { showCard('<b>Daneben</b><span>Zum Verschieben auf die Montageplatte tippen.</span>'); return; }
    reopen(() => meta.onEdit(md.p.id, 'move', cx + hit.point.x * k, cy - hit.point.y * k));
  }
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (!placeType && !moveDev) { ghost.visible = false; return; }
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const targets = [...plateMeshes, ...surfaces.filter((sf) => { let o = sf; while (o) { if (!o.visible) return false; o = o.parent; } return true; })];
    const hit = ray.intersectObjects(moveDev ? plateMeshes : targets, false)[0];
    if (!hit || !hit.face) { ghost.visible = false; return; }
    const sym = moveDev ? moveDev.sym : getSym(placeType) || {};
    ghost.scale.set(Math.max(12, sym.cw || 40), Math.max(12, sym.ch || 40), 1);
    gN.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
    if (gN.dot(ray.ray.direction) > 0) gN.negate();
    ghost.position.copy(hit.point).addScaledVector(gN, 1.5);
    ghost.lookAt(ghost.position.clone().add(gN));
    ghost.visible = true;
  });
  renderer.domElement.addEventListener('pointerleave', () => { ghost.visible = false; });

  // ------------------------------------------------ Geräte direkt in 3D setzen
  let placeType = null;
  function togglePalette(show = palette.hidden) {
    palette.hidden = !show;
    placeBtn.classList.toggle('on', show);
    if (!show) { placeType = null; ghost.visible = false; return; }
    const all = allSymbols();
    // über 1000 Geräte: Suche + einklappbare Kategorien, Chips erst beim Aufklappen erzeugen
    const chip = ([k2, v]) => {
      const b = el('button', { class: `p3d-chip ${placeType === k2 ? 'on' : ''}`, type: 'button', dataset: { type: k2 }, title: v.name }, symIcon(k2), v.name.replace(/\s*\(.*\)$/, ''));
      b.addEventListener('click', () => { placeType = placeType === k2 ? null : k2; palette.querySelectorAll('.p3d-chip').forEach((x) => x.classList.toggle('on', x === b && !!placeType)); });
      return b;
    };
    const body = el('div');
    const search = el('input', { class: 'inp p3d-search', type: 'search', placeholder: 'Gerät suchen, z. B. C16, Schütz, Klemme 4' });
    const render = () => {
      const q = search.value.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean);
      body.replaceChildren();
      for (const cat of CABINET_CATEGORIES) {
        const list = Object.entries(all).filter(([k2, v]) => v.kind === 'cab' && v.cat === cat && !v.plant && (!q || words.every((w) => `${v.name} ${v.sub || ''} ${v.val || ''} ${k2}`.toLowerCase().includes(w))));
        if (!list.length) continue;
        const det = el('details', { class: 'p3d-cat' }, el('summary', { class: 'p3d-sub' }, `${cat.replace('Schaltschrank – ', '')} · ${list.length}`));
        const fill = () => { if (det.dataset.f) return; det.dataset.f = '1'; det.append(el('div', { class: 'p3d-chips' }, list.slice(0, 300).map(chip))); };
        det.addEventListener('toggle', () => { if (det.open) fill(); });
        if (q || cat === 'Schaltschrank') { det.open = true; fill(); }
        body.append(det);
      }
      if (!body.children.length) body.append(el('div', { class: 'p3d-sub' }, 'Nichts gefunden'));
    };
    let tmr = 0;
    search.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(render, 180); });
    palette.replaceChildren(el('div', { class: 'p3d-h' }, 'Gerät wählen, dann auf Montageplatte, Tür oder Wand tippen'), search, body);
    render();
  }
  function placeAt(cx2, cy2) {
    if (!meta.onPlace) return;
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((cx2 - r.left) / r.width) * 2 - 1, -((cy2 - r.top) / r.height) * 2 + 1), camera);
    const targets = [...plateMeshes, ...surfaces.filter((sf) => { let o = sf; while (o) { if (!o.visible) return false; o = o.parent; } return true; })];
    const hit = ray.intersectObjects(targets, false)[0];
    if (!hit) { showCard('<b>Daneben</b><span>Auf die Montageplatte, die Tür oder eine Wand tippen.</span>'); return; }
    const f = hit.object.userData.surface;
    const lp = hit.object.worldToLocal(hit.point.clone());
    if (f === 'plate') reopen(() => meta.onPlace(placeType, 'plate', cx + hit.point.x * k, cy - hit.point.y * k), { place: placeType });
    else reopen(() => meta.onPlace(placeType, f, null, null, lp.x, lp.y), { place: placeType });
  }
  async function reopen(change, extra = {}) {
    const cam = { pos: camera.position.toArray(), tgt: controls.target.toArray() };
    const dm = door.visible ? (doorPivot.rotation.y === 0 ? 'closed' : 'open') : 'none';
    await change();
    close();
    meta.reopen && meta.reopen({ cam, door: dm, doorAng: +doorAng.value, ...extra });
  }

  // ------------------------------------------------ Kamera
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.addEventListener('start', () => { if (controls.autoRotate) { controls.autoRotate = false; orbitBtn && orbitBtn.click(); } if (tour && tourBtn) tourBtn.click(); });
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.screenSpacePanning = true;
  controls.target.set(0, 0, HD * 0.3);
  const dist0 = Math.max(HW, HH) * 1.9;
  function view(kind) {
    const t = controls.target;
    // Hochformat (Handy): Schrank breiter als das Bild → weiter zurück
    const sr = renderer.domElement.getBoundingClientRect(), asp = sr.width / Math.max(1, sr.height);
    const dist = dist0 * (asp > 0 && asp < 1 ? Math.min(1.8, Math.pow(1 / asp, 0.75)) : 1);
    if (kind === 'front') camera.position.set(t.x, t.y, t.z + dist * 1.2);
    else if (kind === 'top') camera.position.set(t.x, t.y + dist, t.z + 2);
    else if (kind === 'side') camera.position.set(t.x + dist, t.y + dist * 0.1, t.z + dist * 0.25);
    else camera.position.set(t.x + dist * 0.55, t.y + dist * 0.35, t.z + dist * 0.85);
    camera.lookAt(t);
    controls.update();
  }
  // Videoaufnahme: Hintergrund ist sonst durchsichtig (im Video schwarz) → während der Aufnahme deckend füllen
  const rec = canvasRecorder(renderer.domElement, `${safeFileName((meta.title || 'Schaltschrank').replace(/ – 3D$/, ''))} – Video`, (on) => {
    recBtn.textContent = on ? '■ Stopp' : '🎬 Video'; recBtn.classList.toggle('rec', on);
    if (on) renderer.setClearColor(new THREE.Color(isDarkUI() ? 0x15161b : 0xeef0f4), 1); else renderer.setClearColor(0x000000, 0);
  });
  async function photo() {
    const title = meta.title || 'Schaltschrank 3D';
    const blob = await snap3D(renderer, scene, camera, title, getComputedStyle(root).backgroundColor || '#eef0f4');
    if (!blob) return;
    const { offerFile } = await import('./editor-ui.js');
    offerFile(blob, `${safeFileName(title)} – Foto.png`, 'Foto der 3D-Ansicht');
  }
  const resize = () => {
    const r = stage.getBoundingClientRect();
    renderer.setSize(r.width, r.height, false);
    renderer.domElement.style.width = r.width + 'px';
    renderer.domElement.style.height = r.height + 'px';
    camera.aspect = r.width / Math.max(1, r.height);
    // Bildmitte unter die schwebende Werkzeugleiste schieben, damit nichts verdeckt wird
    const bar = root.querySelector('.c3d-bar'), off = bar ? Math.max(0, Math.min(r.height * 0.3, bar.getBoundingClientRect().bottom - r.top)) : 0;
    if (off > 4) camera.setViewOffset(r.width, r.height, 0, -off / 2, r.width, r.height); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  };
  let anim = true;
  const stopSim = () => { if (sim) { clearInterval(simTimer); sim = null; } };
  // Montage-Film in Arbeitsschritten wie in der Werkstatt:
  // 1 Kabelkanäle aufschrauben · 2 Hutschienen einlegen · 3 Geräte aufschnappen (oben einhängen, unten einrasten)
  // 4 Verdrahten · 5 Kanaldeckel aufsetzen · 6 Tür schließen – mit Bauchbinde je Schritt
  let asm = null;
  const asmCap = el('div', { class: 'p3d-tourcap asm', hidden: true, 'aria-live': 'polite' });
  stage.append(asmCap);
  const ease = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : 1 - Math.pow(1 - u, 3));
  function assemble() {
    if (asm) { asm.t = 1e9; return; } // nochmal tippen = überspringen
    const order = devices.filter((d) => d.g && d.g.parent).sort((a, b) => (b.y0 + b.y1) - (a.y0 + a.y1) || a.x0 - b.x0);
    if (!order.length && !asmDucts.length && !asmRails.length) { showCard(`<b>Aufbau</b><span>Noch nichts auf ${openBase ? 'der Unterlage' : 'der Montageplatte'}.</span>`); return; }
    if (tour && tourBtn) tourBtn.click();
    card.hidden = true;
    const ws = wireGroup.visible ? wireGroup.children.slice() : [];
    const per = (n, tot) => (n ? Math.min(0.35, tot / n) : 0);
    // Zeitplan der Schritte (Sekunden)
    const S = [];
    let t = 0.3;
    const step = (name, n, each, dur) => { const p = per(n, each); const s0 = t; t += n ? (n - 1) * p + dur + 0.35 : 0; if (n) S.push({ name, s0, p, dur, n }); return { s0, p, dur }; };
    const sD = step('Kabelkanäle aufschrauben', asmDucts.length, 2.2, 0.6);
    const sR = step('Hutschienen einlegen', asmRails.length, 1.8, 0.6);
    const sG = step('Geräte aufschnappen', order.length, 7, 0.7);
    const tW0 = t, tW = ws.length ? Math.min(5, Math.max(1.2, ws.length * 0.04)) : 0; if (ws.length) { S.push({ name: 'Verdrahten', s0: t }); t += tW + 0.3; }
    const tL0 = t, nL = lids.children.length; if (nL) { S.push({ name: 'Kanaldeckel aufsetzen', s0: t }); t += 1.4; }
    const tC0 = t, closeDoor = !openBase && hasDoorParts; if (closeDoor) { S.push({ name: 'Tür schließen', s0: t }); t += 1.6; }
    asm = { t: 0, last: performance.now(), order, ws, sD, sR, sG, tW0, tW, tL0, tC0, closeDoor, end: t + 0.2, S, cap: -1, lidsWas: lids.visible, clicked: new Set() };
    for (const c of ws) c.visible = false;
    for (const d of order) d.g.visible = false;
    for (const r of asmRails) r.g.visible = false;
    for (const r of asmDucts) r.g.visible = false;
    lids.visible = false;
    if (door.visible && +doorAng.value < 90) { doorAng.value = '110'; setDoor(110); }
    if (!actx && (window.AudioContext || window.webkitAudioContext)) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { actx = null; } }
    view('iso');
    toast('Montage läuft – „🔧 Aufbau“ nochmal tippen überspringt', { ms: 2500 });
  }
  function asmStep() {
    if (!asm) return;
    const A = asm, now = performance.now(), dt = Math.min(0.05, (now - A.last) / 1000); A.last = now; A.t += dt;
    const T = A.t;
    // Bauchbinde
    let ci = -1; A.S.forEach((x, i) => { if (T >= x.s0) ci = i; });
    if (ci !== A.cap && ci >= 0 && T < A.end) { A.cap = ci; asmCap.textContent = `${ci + 1} / ${A.S.length} · ${A.S[ci].name}`; asmCap.hidden = false; asmCap.classList.remove('in'); void asmCap.offsetWidth; asmCap.classList.add('in'); }
    // 1 Kanäle: kommen von vorne und werden angedrückt
    asmDucts.forEach((r, i) => { const u = ease((T - A.sD.s0 - i * A.sD.p) / A.sD.dur); r.g.visible = u > 0; r.g.position.z = (1 - u) * 260; });
    // 2 Hutschienen: werden seitlich eingeschoben
    asmRails.forEach((r, i) => { const u = ease((T - A.sR.s0 - i * A.sR.p) / A.sR.dur); r.g.visible = u > 0; r.g.userData.x0 ??= r.g.position.x; r.g.position.x = r.g.userData.x0 - (1 - u) * (r.horiz ? r.len * 0.6 : 0); r.g.position.z = (1 - u) * (r.horiz ? 30 : 200); });
    // 3 Geräte: von vorn anfahren, schräg oben einhängen, unten einrasten (Klick)
    A.order.forEach((d, i) => {
      const u = (T - A.sG.s0 - i * A.sG.p) / A.sG.dur;
      if (u <= 0) { d.g.visible = false; return; }
      d.g.visible = true;
      const a = ease(Math.min(1, u / 0.6)), b = ease(Math.max(0, (u - 0.6) / 0.4));
      d.g.position.z = d.base + (1 - a) * 300;
      d.g.rotation.x = d.din ? -0.38 * (1 - b) : 0;
      if (u >= 1 && !A.clicked.has(d)) { A.clicked.add(d); if (d.din) clack(false); }
      if (u >= 1) { d.g.rotation.x = 0; d.g.position.z = d.base; }
    });
    // 4 Leitungen nacheinander
    if (A.ws.length && T > A.tW0) { const n = Math.ceil(A.ws.length * Math.min(1, (T - A.tW0) / A.tW)); for (let i = 0; i < n; i++) A.ws[i].visible = true; }
    // 5 Kanaldeckel
    if (T > A.tL0 && lids.children.length) { lids.visible = true; const u = ease((T - A.tL0) / 1.1); for (const l of lids.children) l.position.z = l.userData.z0 + (1 - u) * 90; }
    // 6 Tür zu
    if (A.closeDoor && T > A.tC0) { const u = ease((T - A.tC0) / 1.4); const deg = 110 * (1 - u); doorAng.value = String(Math.round(deg)); setDoor(deg); }
    if (T > A.end) {
      for (const c of A.ws) c.visible = true;
      for (const d of A.order) { d.g.visible = true; d.g.rotation.x = 0; d.g.position.z = d.base; }
      for (const r of [...asmDucts, ...asmRails]) { r.g.visible = true; r.g.position.z = 0; if (r.g.userData.x0 != null) r.g.position.x = r.g.userData.x0; }
      for (const l of lids.children) l.position.z = l.userData.z0;
      // Deckel bleiben drauf – den Schalter im Ansicht-Menü mitziehen
      if (lids.children.length && !A.lidsWas) { lids.visible = false; const lb = [...viewMenu.querySelectorAll('button')].find((b) => /Kanaldeckel/.test(b.textContent)); if (lb) lb.click(); else lids.visible = true; } else lids.visible = A.lidsWas;
      asmCap.hidden = true;
      showCard(`<b>Aufbau fertig</b><span>${asmDucts.length} Kanäle, ${asmRails.length} Hutschienen, ${A.order.length} Geräte${A.ws.length ? `, ${A.ws.filter((c) => c.userData && c.userData.kind === 'wire' && !c.userData.marker).length} Leitungen` : ''}${A.closeDoor ? ' – Tür zu' : ''}.</span>`);
      asm = null;
    }
  }
  // ------------------------------------------------ Kamerafahrt: Gerät für Gerät, Reihe für Reihe von oben nach unten, mit Bauchbinde
  let tour = null;
  const tourCap = el('div', { class: 'p3d-tourcap', hidden: true, 'aria-live': 'polite' });
  stage.append(tourCap);
  function setTour(on) {
    root.classList.toggle('touring', !!on);
    if (!on) { tour = null; tourCap.hidden = true; return; }
    if (controls.autoRotate && orbitBtn) orbitBtn.click();
    card.hidden = true;
    const ds = devices.filter((d) => d.g && d.g.parent && d.g.visible !== false);
    if (!ds.length) { toast('Im Schrank sind noch keine Geräte.'); tourBtn && tourBtn.click(); return; }
    const row = (d) => Math.round(-(d.y0 + d.y1) / 2 / 60);
    ds.sort((a, b) => row(a) - row(b) || a.x0 - b.x0);
    if (door.visible && +doorAng.value < 90) { doorAng.value = '110'; setDoor(110); }
    tour = { ds, i: -1, t0: 0, last: performance.now() };
    toast('Kamerafahrt – ziehen beendet sie. Tipp: dazu „🎬 Video“ aufnehmen.', { ms: 3500 });
  }
  function tourStep() {
    if (!tour) return;
    const now = performance.now(), dt = Math.min(0.1, (now - tour.last) / 1000); tour.last = now;
    const DW = 2.4;
    if (tour.i < 0 || (now - tour.t0) / 1000 > DW) {
      tour.i = (tour.i + 1) % tour.ds.length; tour.t0 = now;
      const d = tour.ds[tour.i];
      tourCap.textContent = `${d.p.ref ? d.p.ref + ' · ' : ''}${d.sym.name.replace(/\s*\(.*\)$/, '')}`; tourCap.hidden = false;
      tourCap.classList.remove('in'); void tourCap.offsetWidth; tourCap.classList.add('in');
    }
    const d = tour.ds[tour.i], u = (now - tour.t0) / 1000 / DW;
    const c = new THREE.Vector3((d.x0 + d.x1) / 2, (d.y0 + d.y1) / 2, d.z);
    const span = Math.max(d.x1 - d.x0, d.y1 - d.y0), dist = Math.max(260, span * 3.2);
    const cam = new THREE.Vector3(c.x + dist * (0.35 - u * 0.5), c.y + dist * 0.28, c.z + dist);
    controls.target.lerp(c, Math.min(1, dt * 3)); camera.position.lerp(cam, Math.min(1, dt * 2.2));
  }
  // Ruhe-Modus: ohne Bedienung, Film, Kamerafahrt oder Simulation nur ca. 8 Bilder/s zeichnen (iPad: Akku und Wärme)
  let lastAct = performance.now(), idleN = 0;
  const poke = () => { lastAct = performance.now(); };
  for (const ev of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'input', 'click']) root.addEventListener(ev, poke, { passive: true, capture: true });
  controls.addEventListener('change', poke);
  const loop = () => {
    if (!anim) return;
    const busy = asm || tour || sim || controls.autoRotate || (rec && rec.on) || performance.now() - lastAct < 2000;
    if (!busy && (++idleN % 8)) { requestAnimationFrame(loop); return; }
    asmStep(); tourStep(); for (const r of fanRotors) r.rotation.z -= busy ? 0.35 : 2.8; controls.update(); renderer.render(scene, camera); requestAnimationFrame(loop);
  };
  window.addEventListener('resize', resize);
  const onKey = (e) => { if (e.key === 'Escape' && tour && tourBtn) { tourBtn.click(); return; } if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  setTimeout(() => {
    resize(); view('iso');
    if (meta.cam) { camera.position.fromArray(meta.cam.pos); controls.target.fromArray(meta.cam.tgt); controls.update(); }
    if (meta.door) { if (meta.doorAng != null) doorAng.value = String(meta.doorAng); setDoorMode(meta.door); }
    if (meta.check) cabCheck();
    if (meta.place) { togglePalette(true); placeType = meta.place; palette.querySelectorAll('.p3d-chip').forEach((x) => x.classList.toggle('on', x.dataset.type === meta.place)); }
    loop();
  }, 30);
  if (hasDoorParts && !meta.check) setTimeout(() => showCard('<b>Tür mit Bauteilen</b><span>Oben „Tür: zu / offen“ umschalten – bei „offen“ stellt der Regler den Öffnungswinkel ein.</span>'), 400);

  function close() {
    stopSim();
    anim = false;
    rec.dispose();
    if (actx) { try { actx.close(); } catch { /* egal */ } }
    window.removeEventListener('resize', resize);
    document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDocDown, true);
    controls.dispose();
    scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of ms) { if (m.map) m.map.dispose(); m.dispose(); }
    });
    for (const t of texCache) t.dispose();
    renderer.dispose();
    root.classList.remove('show');
    setTimeout(() => root.remove(), 180);
  }
  return { ...testApi, close, scene, toggleSim, sim: () => sim, pressRef: (ref) => { for (const x of simParts(ref).filter((q) => sim.operable(q.part))) { sim.press(x.part); setTimeout(() => sim && sim.release(x.part), 400); } }, stats: () => ({ devices: devices.length, wires: wireCount, ducts: ducts.length, outside: outside.children.length, door: door.children.length }) };
}
