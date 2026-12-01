// 3D-Ansicht des Schaltschrank-Aufbauplans: Gehäuse, Montageplatte, Hutschienen, Kabelkanäle und Geräte
// in echten Maßen, mit Verdrahtung zu den Kanälen. Drehen, zoomen, Ansichten (Isometrie / Vorne / Oben), Tür.
// three.js wird erst beim Öffnen geladen (lib/three.module.min.js, MIT-Lizenz).
import { el } from './util.js';
import { getSym, partBox, drawSymbol } from './schem-symbols.js';

// Einbautiefen typischer Geräte (mm, ab Hutschiene)
const DEPTH = [
  [/^cab_(mcb|rcd|rcbo|spd|timer|impulse|stair|bell)/, 70], [/^cab_main/, 75], [/^cab_meter/, 65],
  [/^cab_(contactor|aux)/, 95], [/^cab_mpcb/, 100], [/^cab_ovl/, 85], [/^cab_coupler/, 75],
  [/^cab_(psu|smps)/, 115], [/^cab_term/, 45], [/^cab_holder/, 40], [/^cab_(logo|1214|1212|sm1200|et200)/, 75],
  [/^cab_(1511|sm1500|pm1500)/, 130], [/^cab_rpi/, 30], [/^cab_(board|relay8)/, 25], [/^cab_door/, 40], [/^cab_hmi/, 50], [/^cab_fan/, 60],
];
const depthOf = (type) => { for (const [re, d] of DEPTH) if (re.test(type)) return d; return 70; };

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
 * sheet: Blattdaten des Aufbauplans (parts, walls), scale: Maßstab (z. B. 5 für 1:5), meta: { title }
 */
export async function openCabinet3D(sheet, scale, meta = {}) {
  await load();
  const k = 1 / (scale || 5); // Blatt-mm je echtem mm
  const R = (v) => v / k;      // Blatt → echt

  // ------------------------------------------------ Szene
  const root = el('div', { class: 'c3d-root' });
  const stage = el('div', { class: 'c3d-stage' });
  const info = el('span', { class: 'c3d-info' });
  const btn = (t, fn, on) => { const b = el('button', { class: `c3d-btn ${on ? 'on' : ''}`, type: 'button' }, t); b.addEventListener('click', () => fn(b)); return b; };
  const toggleBtn = (t, init, fn) => { let v = init; const b = btn(t, () => { v = !v; b.classList.toggle('on', v); fn(v); }, init); return b; };
  root.append(el('div', { class: 'c3d-bar glass' },
    el('b', null, meta.title || 'Schaltschrank 3D'), info,
    el('span', { class: 'c3d-sp' }),
    btn('Isometrie', () => view('iso')), btn('Vorne', () => view('front')), btn('Oben', () => view('top')), btn('Seite', () => view('side')),
    el('span', { class: 'c3d-sep' }),
    toggleBtn('Verdrahtung', true, (v) => { wires.visible = v; render(); }),
    toggleBtn('Kanaldeckel', true, (v) => { lids.visible = v; render(); }),
    toggleBtn('Beschriftung', true, (v) => { labels.forEach((m) => { m.material.map = v ? m.userData.mapL : m.userData.map; m.material.needsUpdate = true; }); render(); }),
    toggleBtn('Tür', false, (v) => { door.visible = v; render(); }),
    el('span', { class: 'c3d-sep' }),
    btn('Schließen', () => close())), stage,
  el('div', { class: 'c3d-hint' }, 'Ziehen = drehen · zwei Finger / Mausrad = zoomen · zwei Finger ziehen bzw. Rechtsklick = verschieben'));
  document.body.append(root);
  requestAnimationFrame(() => root.classList.add('show'));

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  stage.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xeef0f4);
  const camera = new THREE.PerspectiveCamera(35, 1, 5, 20000);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(600, 900, 1400); scene.add(sun);
  const fill = new THREE.DirectionalLight(0xffffff, 0.6); fill.position.set(-900, -300, 800); scene.add(fill);

  const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: o.r ?? 0.6, metalness: o.m ?? 0.1, transparent: o.op != null, opacity: o.op ?? 1 });
  const box = (w, h, d, material, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); m.position.set(x, y, z); return m; };

  // ------------------------------------------------ Geometrie aus dem Plan
  const walls = sheet.walls || [];
  const parts = (sheet.parts || []).filter((p) => getSym(p.type)?.kind === 'cab');
  let px0 = Infinity, py0 = Infinity, px1 = -Infinity, py1 = -Infinity;
  const plates = walls.filter((w) => w.kind === 'plate');
  for (const w of plates) { px0 = Math.min(px0, w.pts[0], w.pts[2]); px1 = Math.max(px1, w.pts[0], w.pts[2]); py0 = Math.min(py0, w.pts[1], w.pts[3]); py1 = Math.max(py1, w.pts[1], w.pts[3]); }
  if (!plates.length) {
    // ohne Montageplatte: um alle Teile herum
    const add = (x, y) => { px0 = Math.min(px0, x); px1 = Math.max(px1, x); py0 = Math.min(py0, y); py1 = Math.max(py1, y); };
    for (const w of walls) { add(w.pts[0], w.pts[1]); add(w.pts[2], w.pts[3]); }
    for (const p of parts) { const b = partBox(p); add(b.x0, b.y0); add(b.x1, b.y1); }
    if (px0 === Infinity) { px0 = 0; py0 = 0; px1 = 600 * k; py1 = 800 * k; }
    const m = 25 * k; px0 -= m; py0 -= m; px1 += m; py1 += m;
  }
  // Ursprung = Plattenmitte; x nach rechts, y nach oben, z aus der Platte heraus
  const cx = (px0 + px1) / 2, cy = (py0 + py1) / 2;
  const X = (sx) => R(sx - cx), Y = (sy) => -R(sy - cy);
  const PW = R(px1 - px0), PH = R(py1 - py0);
  const maxDev = parts.reduce((m, p) => Math.max(m, depthOf(p.type)), 0);
  const HW = Math.round((PW + 50) / 50) * 50, HH = Math.round((PH + 50) / 50) * 50;
  const HD = Math.max(200, Math.ceil((maxDev + 7.5 + 60) / 50) * 50);
  info.textContent = `Platte ${Math.round(PW)} × ${Math.round(PH)} mm · Gehäuse ${HW} × ${HH} × ${HD} mm · ${parts.length} Geräte`;

  // Gehäuse (vorne offen)
  const housing = new THREE.Group();
  const hm = mat(0xc9ccd2, { r: 0.55, m: 0.25 });
  const T = 2;
  housing.add(box(HW, HH, T, hm, 0, 0, -12 - T / 2));
  housing.add(box(T, HH, HD, hm, -HW / 2, 0, HD / 2 - 12 - T));
  housing.add(box(T, HH, HD, hm, HW / 2, 0, HD / 2 - 12 - T));
  housing.add(box(HW, T, HD, hm, 0, HH / 2, HD / 2 - 12 - T));
  housing.add(box(HW, T, HD, hm, 0, -HH / 2, HD / 2 - 12 - T));
  // Sockel
  housing.add(box(HW, 100, HD, mat(0x2b2e34, { r: 0.8 }), 0, -HH / 2 - 50, HD / 2 - 12 - T));
  // Rahmen vorne
  const fr = mat(0xb3b7be, { r: 0.5, m: 0.3 });
  for (const [w, h, x, y] of [[HW, 20, 0, HH / 2 - 10], [HW, 20, 0, -HH / 2 + 10], [20, HH, -HW / 2 + 10, 0], [20, HH, HW / 2 - 10, 0]]) housing.add(box(w, h, 6, fr, x, y, HD - 12 - T - 3));
  scene.add(housing);

  // Tür (zum Ein-/Ausblenden), leicht geöffnet
  const door = new THREE.Group();
  const dpan = box(HW, HH, 3, mat(0xc9ccd2, { r: 0.5, m: 0.25 }), HW / 2, 0, 0);
  door.add(dpan);
  door.add(box(12, 110, 18, mat(0x30343b, { r: 0.4 }), HW - 45, 0, 10));
  door.position.set(-HW / 2, 0, HD - 12 - T + 2);
  door.rotation.y = -Math.PI * 0.62;
  door.visible = false;
  scene.add(door);

  // Montageplatte (verzinkt)
  const plateMat = mat(0xd8dbe0, { r: 0.45, m: 0.45 });
  if (plates.length) {
    for (const w of plates) {
      const x0 = Math.min(w.pts[0], w.pts[2]), x1 = Math.max(w.pts[0], w.pts[2]), y0 = Math.min(w.pts[1], w.pts[3]), y1 = Math.max(w.pts[1], w.pts[3]);
      scene.add(box(R(x1 - x0), R(y1 - y0), 3, plateMat, X((x0 + x1) / 2), Y((y0 + y1) / 2), -1.5));
    }
  } else scene.add(box(PW, PH, 3, plateMat, 0, 0, -1.5));

  // Hutschienen (TS35 / TS15) und Kabelkanäle
  const railMat = mat(0xb9bec6, { r: 0.35, m: 0.7 });
  const railDark = mat(0x8f959e, { r: 0.4, m: 0.6 });
  const ductMat = mat(0x8e949c, { r: 0.7 });
  const lidMat = mat(0x9da3ab, { r: 0.65 });
  const lids = new THREE.Group();
  scene.add(lids);
  const ducts = [];
  for (const w of walls) {
    if (w.kind !== 'rail' && w.kind !== 'duct') continue;
    const [ax, ay, bx, by] = w.pts;
    const horiz = Math.abs(ay - by) <= Math.abs(ax - bx);
    const len = R(horiz ? Math.abs(bx - ax) : Math.abs(by - ay));
    const wid = R(w.t || 7);
    const mx = X((ax + bx) / 2), my = Y((ay + by) / 2);
    const gw = horiz ? len : wid, gh = horiz ? wid : len;
    if (w.kind === 'rail') {
      const dep = wid > 20 ? 7.5 : 5.5;
      scene.add(box(gw, gh, 1.5, railMat, mx, my, dep - 0.75));
      // Profil: zwei Stege zur Platte
      const e = wid * 0.28;
      if (horiz) { scene.add(box(gw, 1.2, dep, railDark, mx, my + e, dep / 2)); scene.add(box(gw, 1.2, dep, railDark, mx, my - e, dep / 2)); }
      else { scene.add(box(1.2, gh, dep, railDark, mx + e, my, dep / 2)); scene.add(box(1.2, gh, dep, railDark, mx - e, my, dep / 2)); }
    } else {
      const dep = wid <= 30 ? 40 : 60; // Kanalhöhe
      const g = new THREE.Group();
      // U-Profil mit Schlitzen (Finger)
      const wallT = 2;
      g.add(box(gw, gh, 2, ductMat, 0, 0, 1));
      const fingers = Math.max(2, Math.floor(len / 12.5));
      for (let i = 0; i < fingers; i++) {
        const t = -len / 2 + (i + 0.5) * (len / fingers);
        const fl = len / fingers - 4;
        if (horiz) { g.add(box(fl, wallT, dep, ductMat, t, gh / 2 - 1, dep / 2)); g.add(box(fl, wallT, dep, ductMat, t, -gh / 2 + 1, dep / 2)); }
        else { g.add(box(wallT, fl, dep, ductMat, gw / 2 - 1, t, dep / 2)); g.add(box(wallT, fl, dep, ductMat, -gw / 2 + 1, t, dep / 2)); }
      }
      g.position.set(mx, my, 0);
      scene.add(g);
      const lid = box(gw + 1, gh + 1, 2, lidMat, mx, my, dep + 1);
      lids.add(lid);
      ducts.push({ horiz, x0: mx - gw / 2, x1: mx + gw / 2, y0: my - gh / 2, y1: my + gh / 2, cx: mx, cy: my, dep });
    }
  }

  // Geräte mit Frontansicht als Textur
  const labels = [];
  const devMat = mat(0xe9ebef, { r: 0.55 });
  const devices = [];
  for (const p of parts) {
    const sym = getSym(p.type);
    const b = partBox(p);
    const w = R(b.x1 - b.x0), h = R(b.y1 - b.y0);
    const onRail = walls.some((r) => r.kind === 'rail' && Math.abs(r.pts[1] - r.pts[3]) < 0.01 && Math.abs(r.pts[1] - p.y) < 0.01);
    const base = onRail ? 7.5 : 0;
    const d = depthOf(p.type);
    const pxPerMm = Math.min(8, 1024 / Math.max(w, h));
    const tex = (withLabel) => {
      const cv = document.createElement('canvas');
      cv.width = Math.max(16, Math.round(w * pxPerMm)); cv.height = Math.max(16, Math.round(h * pxPerMm));
      const c = cv.getContext('2d');
      c.fillStyle = '#eef0f3'; c.fillRect(0, 0, cv.width, cv.height);
      c.setTransform(pxPerMm, 0, 0, pxPerMm, (w / 2) * pxPerMm, (h / 2) * pxPerMm);
      const q = { ...p, x: 0, y: 0, k: 1 };
      try { drawSymbol(new TexPen(c), q, '#3d424d'); } catch (e) { /* */ }
      if (withLabel && p.ref) {
        const fs = Math.max(3, Math.min(9, w / Math.max(3, p.ref.length) * 1.3));
        c.font = `700 ${fs}px -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
        c.textAlign = 'center'; c.textBaseline = 'middle';
        const tw = c.measureText(p.ref).width + 2;
        c.fillStyle = 'rgba(255,255,255,.92)'; c.fillRect(-tw / 2, -h / 2 + h * 0.3 - fs * 0.7, tw, fs * 1.4);
        c.fillStyle = '#111'; c.fillText(p.ref, 0, -h / 2 + h * 0.3);
      }
      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    };
    const map = tex(false), mapL = tex(true);
    const front = new THREE.MeshStandardMaterial({ map: mapL, roughness: 0.6 });
    front.userData = {};
    const mats = [devMat, devMat, devMat, devMat, front, devMat];
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats);
    const fakeLabel = { material: front, userData: { map, mapL } };
    labels.push(fakeLabel);
    m.position.set(X((b.x0 + b.x1) / 2), Y((b.y0 + b.y1) / 2), base + d / 2);
    scene.add(m);
    devices.push({ p, sym, x0: m.position.x - w / 2, x1: m.position.x + w / 2, y0: m.position.y - h / 2, y1: m.position.y + h / 2, z: base + d, w, h, din: sym.din });
  }

  // Verdrahtung: von den Klemmen oben/unten zum nächsten Kabelkanal
  const wires = new THREE.Group();
  scene.add(wires);
  const wireMats = {
    blue: mat(0x1f3f9e, { r: 0.45 }), dblue: mat(0x2a4fb8, { r: 0.45 }), brown: mat(0x7a4a24, { r: 0.45 }), black: mat(0x1c1c1f, { r: 0.45 }),
    grey: mat(0x8a8d93, { r: 0.45 }), gn: mat(0x3aa646, { r: 0.45 }), red: mat(0xc8342f, { r: 0.45 }),
  };
  const power = (d) => /^(F|Q)$/.test(d.sym.prefix || '') && /cab_(mcb|rcd|rcbo|main|mpcb|contactor|ovl|spd)/.test(d.p.type);
  for (const d of devices) {
    if (/^cab_(holder|door|hmi|fan|rpi)/.test(d.p.type)) continue;
    const n = d.din ? Math.max(1, Math.round(d.w / 17.5)) : Math.max(1, Math.min(8, Math.round(d.w / 12)));
    for (const side of [1, -1]) {
      const edgeY = side > 0 ? d.y1 : d.y0;
      // nächster waagerechter Kanal in dieser Richtung
      let duct = null, best = Infinity;
      for (const c of ducts) {
        if (!c.horiz || c.x1 < d.x0 || c.x0 > d.x1) continue;
        const dist = side > 0 ? c.y0 - edgeY : edgeY - c.y1;
        if (dist > -1 && dist < 260 && dist < best) { best = dist; duct = c; }
      }
      if (!duct) continue;
      for (let i = 0; i < n; i++) {
        const x = d.x0 + (d.w / n) * (i + 0.5);
        let m = wireMats.dblue;
        if (/^cab_term_pe/.test(d.p.type)) m = wireMats.gn;
        else if (power(d)) m = [wireMats.brown, wireMats.black, wireMats.grey, wireMats.blue][i % 4];
        else if (/^cab_(psu|smps)/.test(d.p.type)) m = i % 2 ? wireMats.blue : wireMats.red;
        const zt = Math.max(10, d.z - 14);
        const yTerm = edgeY - side * 6;
        const yEntry = side > 0 ? duct.y0 : duct.y1;
        const pts = [
          new THREE.Vector3(x, yTerm, zt),
          new THREE.Vector3(x, edgeY + side * 6, zt - 4),
          new THREE.Vector3(x, edgeY + side * Math.max(10, best * 0.5), Math.min(zt, duct.dep * 0.9)),
          new THREE.Vector3(x, yEntry + side * 2, duct.dep * 0.55),
          new THREE.Vector3(x + (i - n / 2) * 0.8, duct.cy, duct.dep * 0.4),
        ];
        const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
        wires.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 1.3, 6, false), m));
      }
    }
  }

  // ------------------------------------------------ Kamera, Bedienung
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.screenSpacePanning = true;
  controls.target.set(0, 0, HD * 0.35);
  controls.addEventListener('change', () => render());
  const dist = Math.max(HW, HH) * 1.9;
  function view(kind) {
    const t = controls.target;
    if (kind === 'front') camera.position.set(t.x, t.y, t.z + dist * 1.05);
    else if (kind === 'top') camera.position.set(t.x, t.y + dist, t.z + 2);
    else if (kind === 'side') camera.position.set(t.x + dist, t.y + dist * 0.1, t.z + dist * 0.2);
    else camera.position.set(t.x + dist * 0.55, t.y + dist * 0.35, t.z + dist * 0.85);
    camera.lookAt(t);
    controls.update();
    render();
  }
  const resize = () => {
    const r = stage.getBoundingClientRect();
    renderer.setSize(r.width, r.height, false);
    renderer.domElement.style.width = r.width + 'px';
    renderer.domElement.style.height = r.height + 'px';
    camera.aspect = r.width / Math.max(1, r.height);
    camera.updateProjectionMatrix();
    render();
  };
  let raf = 0;
  function render() {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; controls.update(); renderer.render(scene, camera); });
  }
  // Dämpfung nachlaufen lassen
  let anim = true;
  const loop = () => { if (!anim) return; controls.update(); renderer.render(scene, camera); requestAnimationFrame(loop); };
  window.addEventListener('resize', resize);
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  setTimeout(() => { resize(); view('iso'); loop(); }, 30);

  function close() {
    anim = false;
    window.removeEventListener('resize', resize);
    document.removeEventListener('keydown', onKey);
    controls.dispose();
    scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of ms) { if (m.map) m.map.dispose(); m.dispose(); }
    });
    for (const l of labels) { l.userData.map.dispose(); l.userData.mapL.dispose(); }
    renderer.dispose();
    root.classList.remove('show');
    setTimeout(() => root.remove(), 180);
  }
  return { close, scene, renderer, stats: { parts: parts.length, wires: wires.children.length, ducts: ducts.length } };
}
