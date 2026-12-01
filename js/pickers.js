// Auswahl-Elemente für Vorlagen, Papierfarben, Formate und Farben.
import { el } from './util.js';
import { PAPERS, TEMPLATES, FORMATS, drawPaper } from './ink.js';

export function templatePreview(template, paper, w = 66, h = 92) {
  const c = el('canvas', { class: 'tpl-canvas' });
  const d = Math.min(window.devicePixelRatio || 1, 2);
  c.width = w * d; c.height = h * d;
  c.style.width = w + 'px'; c.style.height = h + 'px';
  const ctx = c.getContext('2d');
  // kleinerer Seitenausschnitt, damit Linien in der Vorschau erkennbar sind
  const page = { w: 420, h: 594, template, paper, bg: null };
  ctx.setTransform((w * d) / page.w, 0, 0, (h * d) / page.h, 0, 0);
  drawPaper(ctx, page);
  return c;
}

export function templatePicker(value, paper, onChange, only = null) {
  const wrap = el('div', { class: 'tpl-grid' });
  const render = () => {
    wrap.innerHTML = '';
    for (const [k, label] of Object.entries(TEMPLATES)) {
      if (only && !only.includes(k)) continue;
      const b = el('button', { class: `tpl ${k === value ? 'on' : ''}`, type: 'button' }, templatePreview(k, paper), el('span', null, label));
      b.addEventListener('click', () => { value = k; onChange(k); render(); });
      wrap.append(b);
    }
  };
  render();
  wrap.setPaper = (p) => { paper = p; render(); };
  return wrap;
}

export function paperPicker(value, onChange) {
  const wrap = el('div', { class: 'swatch-row' });
  for (const [k, p] of Object.entries(PAPERS)) {
    const b = el('button', { class: `paper-sw ${k === value ? 'on' : ''}`, type: 'button', title: p.label, style: { background: p.bg } });
    b.addEventListener('click', () => {
      wrap.querySelectorAll('.on').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      onChange(k);
    });
    wrap.append(el('label', { class: 'sw-wrap' }, b, el('span', null, p.label)));
  }
  return wrap;
}

export function formatPicker(value, onChange) {
  const wrap = el('div', { class: 'seg' });
  for (const [k, f] of Object.entries(FORMATS)) {
    const b = el('button', { class: k === value ? 'on' : '', type: 'button' }, f.label);
    b.addEventListener('click', () => {
      wrap.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      onChange(k);
    });
    wrap.append(b);
  }
  return wrap;
}

export function colorRow(colors, value, onChange, cls = 'cover-sw') {
  const wrap = el('div', { class: 'swatch-row' });
  for (const c of colors) {
    const b = el('button', { class: `${cls} ${c === value ? 'on' : ''}`, type: 'button', style: { background: c }, 'aria-label': c });
    b.addEventListener('click', () => {
      wrap.querySelectorAll('.on').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      onChange(c);
    });
    wrap.append(b);
  }
  return wrap;
}

function hsl(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))).toString(16).padStart(2, '0');
  return `#${f(0)}${f(8)}${f(4)}`;
}
/** Große Farbpalette: Grautöne und 12 Farbtöne in 7 Helligkeiten (zeilenweise je 12 Farben). */
const HUES = [0, 18, 32, 45, 58, 90, 140, 170, 195, 215, 260, 300];
const LIGHT = [[95, 88], [85, 78], [72, 64], [62, 52], [55, 42], [50, 32], [45, 22]];
export const PALETTE = [
  '#ffffff', '#f2f2f2', '#d9d9d9', '#bfbfbf', '#a6a6a6', '#8c8c8c', '#737373', '#595959', '#404040', '#2b2b2b', '#1d1d1f', '#000000',
  ...LIGHT.flatMap(([s, l]) => HUES.map((h) => hsl(h, h === 45 || h === 58 ? Math.min(100, s + 10) : s, l))),
  // Klassiker: Leiterfarben (braun, schwarz, grau, blau, grün-gelb), Textmarker
  '#8b4513', '#1d1d1f', '#808080', '#1f5eff', '#2e9e3e', '#e6c619', '#ffe14d', '#7ee08a', '#7cc4ff', '#ff94c6', '#ffb35c', '#c4b5fd',
];


export function field(label, control, hint) {
  return el('div', { class: 'field' }, el('div', { class: 'field-label' }, label), control, hint ? el('div', { class: 'field-hint' }, hint) : null);
}
