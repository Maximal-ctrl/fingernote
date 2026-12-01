// Audioaufnahmen in Büchern (Unterricht, Besprechung …): Aufnahme mit dem Mikrofon, gespeichert als Blob,
// im Buch unter nb.audio = [{ id, blob, dur, ts, name, page }] – rein additiv, ältere Versionen ignorieren das Feld.
import { el, uid } from './util.js';
import { toast, dialog, confirm, prompt } from './ui.js';
import * as store from './store.js';
import * as db from './db.js';

let rec = null; // laufende Aufnahme

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const pickMime = () => ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'].find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';

export const isRecording = () => !!rec;

/** Aufnahme starten. ed: Editor (für Buch, aktuelle Seite und Speichern) */
export async function startRecording(ed) {
  if (rec) return;
  if (!navigator.mediaDevices || !window.MediaRecorder) { toast('Audioaufnahme wird von diesem Browser nicht unterstützt.'); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch (e) { toast('Kein Zugriff auf das Mikrofon – bitte in den Einstellungen erlauben.', { ms: 4500 }); return; }
  const mime = pickMime();
  const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const t0 = Date.now();
  const time = el('b', { class: 'rec-time' }, '0:00');
  const pill = el('div', { class: 'rec-pill', role: 'status' }, el('span', { class: 'rec-dot' }), el('span', null, 'Aufnahme'), time,
    el('button', { class: 'rec-stop', onclick: () => stopRecording() }, 'Stopp'));
  document.body.append(pill);
  const timer = setInterval(() => { time.textContent = fmt((Date.now() - t0) / 1000); }, 500);
  const page = ed.pages[ed.currentIndex()];
  rec = { mr, stream, chunks, t0, pill, timer, ed, nb: ed.nb, page: page && page.id };
  mr.start(1000);
  toast('Aufnahme läuft – du kannst weiter schreiben.', { ms: 2500 });
}

export function stopRecording() {
  if (!rec) return Promise.resolve();
  const r = rec; rec = null;
  clearInterval(r.timer);
  r.pill.remove();
  return new Promise((resolve) => {
    r.mr.onstop = async () => {
      r.stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(r.chunks, { type: r.mr.mimeType || 'audio/webm' });
      const dur = (Date.now() - r.t0) / 1000;
      if (!blob.size) { toast('Aufnahme leer – nichts gespeichert.'); resolve(); return; }
      try {
        const bid = await store.putBlob(blob);
        const list = r.nb.audio || [];
        r.nb.audio = [...list, { id: 'a' + uid(), blob: bid, dur: Math.round(dur * 10) / 10, ts: Date.now(), name: `Aufnahme ${list.length + 1}`, page: r.page }];
        if (r.ed.nb === r.nb) { r.ed.nbDirty = true; r.ed.scheduleSave(); r.ed.ui.refreshAudio && r.ed.ui.refreshAudio(); }
        else await db.put('items', r.nb);
        toast(`Aufnahme gespeichert (${fmt(dur)}) – unter ⋯ → Aufnahmen`, { ms: 3500 });
      } catch (e) { console.error(e); toast('Aufnahme konnte nicht gespeichert werden (Speicherplatz?).'); }
      resolve();
    };
    try { r.mr.stop(); } catch { r.mr.onstop(); }
  });
}

/** Liste der Aufnahmen eines Buchs: abspielen, umbenennen, zur Seite springen, löschen, teilen */
export async function audioDialog(ed) {
  const nb = ed.nb;
  const urls = [];
  const list = el('div', { class: 'aud-list' });
  const render = async () => {
    list.replaceChildren();
    const items = nb.audio || [];
    if (!items.length) { list.append(el('p', { class: 'field-hint' }, 'Noch keine Aufnahmen. Starte eine mit „Aufnahme starten“ – sie gehört dann zu diesem Buch.')); return; }
    for (const a of [...items].reverse()) {
      const rec2 = await db.get('blobs', a.blob);
      const src = rec2 ? URL.createObjectURL(new Blob([rec2.data], { type: rec2.type })) : '';
      if (src) urls.push(src);
      const pi = ed.all.findIndex((p) => p.id === a.page);
      const row = el('div', { class: 'aud-row' },
        el('div', { class: 'aud-h' }, el('b', null, a.name), el('span', null, `${new Date(a.ts).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })} · ${fmt(a.dur || 0)}${pi >= 0 ? ` · Seite ${pi + 1}` : ''}`)),
        src ? el('audio', { controls: true, preload: 'metadata', src }) : el('span', { class: 'field-hint' }, 'Audiodaten fehlen'),
        el('div', { class: 'aud-btns' },
          pi >= 0 ? el('button', { class: 'btn', onclick: () => { close && close(null); const i = ed.pages.findIndex((p) => p.id === a.page); if (i >= 0) ed.goToPage(i); else toast('Die Seite liegt in einem anderen Kapitel.'); } }, 'Zur Seite') : null,
          el('button', { class: 'btn', onclick: async () => { const v = await prompt('Aufnahme umbenennen', a.name, { okLabel: 'Umbenennen' }); if (v) { a.name = v; ed.nbDirty = true; ed.scheduleSave(); render(); } } }, 'Umbenennen'),
          src ? el('a', { class: 'btn', href: src, download: `${a.name}.${(rec2.type || '').includes('mp4') ? 'm4a' : 'webm'}` }, 'Teilen/Sichern') : null,
          el('button', { class: 'btn danger', onclick: async () => { if (!(await confirm('Aufnahme löschen?', `„${a.name}“ wird endgültig gelöscht.`, 'Löschen', true))) return; nb.audio = (nb.audio || []).filter((x) => x.id !== a.id); ed.nbDirty = true; ed.scheduleSave(); render(); } }, 'Löschen')));
      list.append(row);
    }
  };
  let close = null;
  await render();
  await dialog({ title: `Aufnahmen – ${nb.name}`, wide: true, body: list, buttons: [
    { label: isRecording() ? 'Aufnahme stoppen' : 'Aufnahme starten', value: 'rec' }, { label: 'Schließen', value: null, primary: true }],
  onOpen: (box, c) => { close = c; } }).then((v) => {
    if (v === 'rec') { if (isRecording()) stopRecording(); else startRecording(ed); }
  });
  setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 60000);
}
