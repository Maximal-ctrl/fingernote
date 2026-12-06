// Kleine Hilfsfunktionen, die überall gebraucht werden.

export const APP_VERSION = '4.24';

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
export const round2 = (v) => Math.round(v * 100) / 100;

export function debounce(fn, ms) {
  let t = 0;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  d.cancel = () => clearTimeout(t);
  return d;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** DOM-Element bauen: el('div', {class: 'x', onclick: fn}, 'Text', child) */
export function el(tag, attrs, ...children) {
  const n = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k === 'style' && typeof v === 'object') {
        for (const [sk, sv] of Object.entries(v)) {
          if (sk.startsWith('--')) n.style.setProperty(sk, sv);
          else n.style[sk] = sv;
        }
      }
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(n.dataset, v);
      else n.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    n.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return n;
}

export function relTime(ts) {
  const d = (Date.now() - ts) / 1000;
  if (d < 60) return 'gerade eben';
  if (d < 3600) return `vor ${Math.floor(d / 60)} Min.`;
  if (d < 86400) return `vor ${Math.floor(d / 3600)} Std.`;
  if (d < 86400 * 2) return 'gestern';
  if (d < 86400 * 7) return `vor ${Math.floor(d / 86400)} Tagen`;
  return new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function fmtBytes(b) {
  if (b < 1024) return b + ' B';
  if (b < 1024 * 1024) return (b / 1024).toFixed(0) + ' KB';
  if (b < 1024 * 1024 * 1024) return (b / 1024 / 1024).toFixed(1) + ' MB';
  return (b / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}

export function dateStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function safeFileName(s) {
  return (s || 'Notiz').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 80) || 'Notiz';
}

// ---------- Einstellungen (pro Gerät, localStorage) ----------
let SKEY = 'fingernote.settings';
const DEFAULTS = {
  theme: 'system',          // system | light | dark
  finger: 'auto',           // auto | draw | pan
  pencilSeen: false,
  holdShape: true,          // Zeichnen & halten -> gerade Linie / Viereck
  holdTime: 1,              // Haltezeit in Sekunden (wie GoodNotes ca. 1 s)
  recentColors: [],         // zuletzt gewählte Farben
  tapUndo: true,            // 2-Finger-Tippen = Rückgängig, 3 = Wiederholen
  sort: 'updated',          // updated | name
  lastBackup: 0,
  welcomed: false,
  tools: null,              // Werkzeugeinstellungen (Farben, Stärken)
  scribbleErase: true,      // Wegkritzeln mit dem Stift radiert
  eraserBack: false,        // Radierer springt nach dem Radieren zum Stift zurück
  darkPages: false,         // Seiten im Dunkelmodus abdunkeln
  smoothing: 0.5,           // Strichglättung 0..1
  libView: 'world',         // world | grid
  odAuto: true,             // (alt, OneDrive – nicht mehr benutzt)
  odClientId: '',           // eigene App-ID (Azure), optional
  presets: [],              // Lieblingsstifte
};
let settings = null;
/** Jedes Konto hat eigene Einstellungen. */
export function useSettingsKey(key) { SKEY = key; settings = null; }
export function getSettings() {
  if (!settings) {
    try { settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SKEY) || '{}') }; }
    catch (e) { settings = { ...DEFAULTS }; }
  }
  return settings;
}
export function saveSettings(patch) {
  Object.assign(getSettings(), patch || {});
  try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch (e) { /* privater Modus */ }
  return settings;
}

export function applyTheme() {
  const t = getSettings().theme;
  if (t === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.setAttribute('content', dark ? '#111113' : '#f4f4f2');
  return dark;
}

export const isDarkUI = () => document.documentElement.getAttribute('data-theme') === 'dark' ||
  (!document.documentElement.getAttribute('data-theme') && matchMedia('(prefers-color-scheme: dark)').matches);

export function blobToDataURL(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

export function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}

export function base64ToArrayBuffer(b64) {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes.buffer;
}

export function canvasToBlob(canvas, type = 'image/png', q) {
  return new Promise((res) => canvas.toBlob(res, type, q));
}

/** Datei teilen (iPad-Teilen-Menü → „In Dateien sichern“, AirDrop …) oder herunterladen. */
export async function shareOrDownload(blob, filename) {
  const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
  if (navigator.canShare && navigator.share) {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return true;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return true;
}

export function pickFile(accept, multiple = false) {
  return new Promise((resolve) => {
    const inp = el('input', { type: 'file', accept, style: { position: 'fixed', left: '-1000px', top: '0' } });
    if (multiple) inp.multiple = true;
    let done = false;
    inp.addEventListener('change', () => { done = true; resolve(multiple ? [...inp.files] : inp.files[0] || null); inp.remove(); });
    // Abbrechen erkennen (wenn möglich)
    inp.addEventListener('cancel', () => { if (!done) { resolve(multiple ? [] : null); inp.remove(); } });
    document.body.append(inp);
    inp.click();
  });
}

/** Foto der 3D-Ansicht (Anlage/Schaltschrank): Bild mit Hintergrund und kleiner Fußzeile als PNG-Blob */
export function snap3D(renderer, scene, camera, title, bg = '#eef0f4') {
  renderer.render(scene, camera); // direkt nach dem Rendern ist der Zeichenpuffer noch gültig
  const src = renderer.domElement, W = src.width, H = src.height;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.fillStyle = bg; c.fillRect(0, 0, W, H);
  c.drawImage(src, 0, 0);
  const fs = Math.max(12, Math.round(H / 55));
  const text = `${title} · ${new Date().toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })} · FingerNote`;
  c.font = `600 ${fs}px -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
  const tw = c.measureText(text).width;
  c.fillStyle = 'rgba(20,20,26,.72)'; c.beginPath(); c.roundRect ? c.roundRect(fs, H - fs * 2.6, tw + fs * 1.6, fs * 1.8, fs * 0.9) : c.rect(fs, H - fs * 2.6, tw + fs * 1.6, fs * 1.8); c.fill();
  c.fillStyle = '#fff'; c.textBaseline = 'middle'; c.fillText(text, fs * 1.8, H - fs * 1.7);
  return new Promise((res) => cv.toBlob((b) => res(b), 'image/png'));
}
