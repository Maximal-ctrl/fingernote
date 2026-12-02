// Erweiterte Bauteil-Bibliothek: über 8000 Schaltzeichen aus der QElectroTech-Elementsammlung
// (© QElectroTech-Team, Lizenz CC BY 3.0 – https://creativecommons.org/licenses/by/3.0/).
// Die Elemente wurden in das FingerNote-Symbolformat umgerechnet (lib/qet/*.json) und werden erst bei Bedarf geladen.
import { el, escapeHtml } from './util.js';
import { dialog } from './ui.js';

const BASE = 'lib/qet/';
export const QET_CREDIT = 'Schaltzeichen der erweiterten Bibliothek: QElectroTech-Elementsammlung (© QElectroTech-Team), Lizenz CC BY 3.0 (creativecommons.org/licenses/by/3.0), umgewandelt für FingerNote.';
let indexP = null;
const chunks = new Map();

/** Verzeichnis laden: { folders: [{id, name, items: [[id, name, pfad, en]]}], count } */
export function loadIndex() {
  if (!indexP) indexP = fetch(BASE + 'index.json').then((r) => { if (!r.ok) throw new Error('Bibliothek nicht erreichbar'); return r.json(); }).catch((e) => { indexP = null; throw e; });
  return indexP;
}

function loadChunk(folder) {
  if (!chunks.has(folder)) chunks.set(folder, fetch(BASE + folder + '.json').then((r) => { if (!r.ok) throw new Error('Ordner nicht erreichbar'); return r.json(); }).catch((e) => { chunks.delete(folder); throw e; }));
  return chunks.get(folder);
}

/** Vollständige Definition eines Elements (für registerCustom) */
export async function getDef(folder, id) {
  const c = await loadChunk(folder);
  const d = c[id];
  if (!d) return null;
  return { ...d, id, ext: 'qet', val: '' };
}

const norm = (s) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
const SYN = {
  schuetz: 'contactor schuetz relais spule', lampe: 'leuchte lamp meldeleuchte', taster: 'taster drucktaster push', motor: 'motor',
  sicherung: 'sicherung fuse leitungsschutz', klemme: 'klemme terminal reihenklemme', schalter: 'schalter switch', sensor: 'sensor naeherung initiator',
  ventil: 'ventil valve', zylinder: 'zylinder cylinder', pumpe: 'pumpe pump', trafo: 'transformator trafo', stecker: 'stecker steckdose plug',
};

/** Suche im Verzeichnis. Liefert [{folder, id, name, path}] */
export async function search(q, limit = 60, folderId = null, onlySim = false) {
  const idx = await loadIndex();
  const words = norm(q).split(/\s+/).filter(Boolean);
  const out = [];
  for (const f of idx.folders) {
    if (folderId && f.id !== folderId) continue;
    const fn = norm(f.name);
    for (const [id, name, path, en, sim] of f.items) {
      if (onlySim && !sim) continue;
      if (words.length) {
        const hay = norm(`${name} ${en || ''} ${path} ${fn}`);
        if (!words.every((w) => hay.includes(w) || (SYN[w] && SYN[w].split(' ').some((s) => hay.includes(s))))) continue;
      }
      // Rangfolge: Name passt am Anfang, dann Normsymbole (EN 60617) vor allgemeinen und Herstellerartikeln
      const fw = /60617/.test(f.id) ? 0 : /allpole|singlepole/.test(f.id) ? 1 : /manufacturers/.test(f.id) ? 3 : 2;
      out.push({ folder: f.id, id, name, path: path || f.name, sim: !!sim, score: (words.length && norm(name).startsWith(words[0]) ? 0 : 10) + fw });
      if (!words.length && out.length >= limit) return out;
    }
  }
  out.sort((a, b) => a.score - b.score);
  return out.slice(0, limit);
}

/** Vorschau als SVG (Farbe folgt dem Text) */
export function svgPreview(def, size = 58) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const ext = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  const parts = [];
  const fillOf = (f) => (!f ? 'none' : f === 'w' ? '#fff' : typeof f === 'string' ? f : 'currentColor');
  for (const o of def.ops) {
    switch (o[0]) {
      case 'l': case 'd': ext(o[1], o[2]); ext(o[3], o[4]); parts.push(`<line x1="${o[1]}" y1="${o[2]}" x2="${o[3]}" y2="${o[4]}"${o[0] === 'd' ? ' stroke-dasharray="1.5 1"' : ''}/>`); break;
      case 'r': ext(o[1], o[2]); ext(o[1] + o[3], o[2] + o[4]); parts.push(`<rect x="${o[1]}" y="${o[2]}" width="${o[3]}" height="${o[4]}" fill="${fillOf(o[5])}"/>`); break;
      case 'b': ext(o[1], o[2]); ext(o[1] + o[3], o[2] + o[4]); parts.push(`<rect x="${o[1]}" y="${o[2]}" width="${o[3]}" height="${o[4]}" fill="${o[5] || '#ddd'}" stroke="none"/>`); break;
      case 'c': ext(o[1] - o[3], o[2] - o[3]); ext(o[1] + o[3], o[2] + o[3]); parts.push(`<circle cx="${o[1]}" cy="${o[2]}" r="${o[3]}" fill="${fillOf(o[4])}"/>`); break;
      case 'a': {
        const p = [];
        for (let i = 0; i <= 12; i++) { const a = ((o[4] + ((o[5] - o[4]) * i) / 12) * Math.PI) / 180; const x = o[1] + Math.cos(a) * o[3], y = o[2] + Math.sin(a) * o[3]; ext(x, y); p.push(`${x.toFixed(2)},${y.toFixed(2)}`); }
        parts.push(`<polyline points="${p.join(' ')}"/>`); break;
      }
      case 'p': {
        const p = [];
        for (let i = 0; i < o[1].length; i += 2) { ext(o[1][i], o[1][i + 1]); p.push(`${o[1][i]},${o[1][i + 1]}`); }
        parts.push(o[2] ? `<polygon points="${p.join(' ')}" fill="${fillOf(o[3])}"/>` : `<polyline points="${p.join(' ')}"/>`); break;
      }
      case 't': ext(o[1], o[2]); parts.push(`<text x="${o[1]}" y="${o[2]}" font-size="${o[4] || 3}" dominant-baseline="middle" text-anchor="${o[5] === 'left' ? 'start' : o[5] === 'right' ? 'end' : 'middle'}"${o[7] ? ` transform="rotate(-90 ${o[1]} ${o[2]})"` : ''} fill="currentColor" stroke="none">${escapeHtml(o[3])}</text>`); break;
      default: break;
    }
  }
  for (const p of def.pins || []) { ext(p[0], p[1]); parts.push(`<circle cx="${p[0]}" cy="${p[1]}" r="0.7" fill="#e5383b" stroke="none"/>`); }
  if (!isFinite(x0)) { x0 = y0 = -5; x1 = y1 = 5; }
  const pad = 2, w = Math.max(4, x1 - x0) + pad * 2, h = Math.max(4, y1 - y0) + pad * 2;
  const sw = Math.max(w, h) / 50;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${x0 - pad} ${y0 - pad} ${w} ${h}" fill="none" stroke="currentColor" stroke-width="${sw.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" font-family="system-ui,sans-serif">${parts.join('')}</svg>`;
  return el('span', { class: 'qet-prev', html: svg });
}

/** Kachel mit nachgeladener Vorschau */
export function tile(item, onPick, active = false) {
  const prev = el('span', { class: 'qet-prev qet-wait' });
  const b = el('button', { class: `sym-tile qet-tile ${active ? 'on' : ''}`, title: `${item.name}\n${item.path}${item.sim ? '\nläuft in der Simulation mit' : ''}` }, prev, el('span', null, item.name), item.sim ? el('i', { class: 'qet-sim', title: 'simulierbar' }, '▶') : null);
  let loaded = false;
  const load = () => {
    if (loaded) return; loaded = true;
    getDef(item.folder, item.id).then((d) => { if (d) prev.replaceWith(svgPreview(d)); }).catch(() => { prev.textContent = '–'; });
  };
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); load(); } });
    requestAnimationFrame(() => io.observe(b));
  } else load();
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { const d = await getDef(item.folder, item.id); if (d) onPick(d); } finally { b.disabled = false; }
  });
  return b;
}

/** Großer Bibliotheks-Browser: Ordner links, Suche oben, Raster mit Vorschauen. Liefert die gewählte Definition. */
export function openBrowser() {
  let pick = null;
  const searchInp = el('input', { class: 'inp qet-search', type: 'search', placeholder: 'Suchen, z. B. Schütz, Motorschutz, Wago 2002, Lichtschranke …' });
  const simOnly = el('input', { type: 'checkbox', class: 'switch' });
  const simRow = el('label', { class: 'qet-simrow' }, simOnly, el('span', null, 'nur simulierbare Bauteile (▶)'));
  const folders = el('div', { class: 'qet-folders' });
  const grid = el('div', { class: 'sym-grid qet-grid' });
  const info = el('div', { class: 'qet-info' }, 'Lade Verzeichnis …');
  const body = el('div', { class: 'qet-root' }, searchInp, simRow, el('div', { class: 'qet-main' }, folders, el('div', { class: 'qet-right' }, info, grid)),
    el('div', { class: 'qet-credit' }, QET_CREDIT));
  let folder = null, timer = 0, gen = 0;
  const run = async () => {
    const my = ++gen;
    const q = searchInp.value.trim();
    if (!q && !folder && !simOnly.checked) { grid.innerHTML = ''; info.textContent = 'Ordner wählen oder Suchbegriff eingeben'; return; }
    const res = await search(q, q || simOnly.checked ? 400 : 2000, folder, simOnly.checked);
    if (my !== gen) return;
    grid.innerHTML = '';
    info.textContent = `${res.length >= (q ? 240 : 2000) ? 'mehr als ' : ''}${res.length} Bauteile${folder ? ' in diesem Ordner' : ''}`;
    for (const it of res) grid.append(tile(it, (d) => { pick = d; closeFn(d); }));
  };
  let closeFn = () => {};
  loadIndex().then((idx) => {
    info.textContent = `${idx.count.toLocaleString('de-DE')} Bauteile · Ordner wählen oder suchen`;
    const all = el('button', { class: 'qet-folder on' }, 'Alle Ordner');
    const set = (b, id) => { folder = id; folders.querySelectorAll('.qet-folder').forEach((x) => x.classList.toggle('on', x === b)); run(); };
    all.addEventListener('click', () => set(all, null));
    folders.append(all);
    for (const f of idx.folders) {
      const b = el('button', { class: 'qet-folder', title: f.name }, el('span', null, f.name.replace(/^Elektrik › /, '')), el('small', null, String(f.items.length)));
      b.addEventListener('click', () => set(b, f.id));
      folders.append(b);
    }
  }).catch(() => { info.textContent = 'Die erweiterte Bibliothek ist offline nicht verfügbar – bitte mit dem Internet verbinden.'; });
  searchInp.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 220); });
  simOnly.addEventListener('change', run);
  return dialog({
    title: 'Erweiterte Bibliothek', body, wide: true, cls: 'qet-dlg',
    buttons: [{ label: 'Schließen', value: null }],
    onOpen: (box, close) => { closeFn = close; setTimeout(() => searchInp.focus(), 250); },
  }).then((v) => v || pick);
}
