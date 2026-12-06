// Videoaufnahme einer 3D-Ansicht (Anlage, Schaltschrank): nimmt das WebGL-Canvas per MediaRecorder auf
// und bietet das Ergebnis als Datei zum Teilen/Sichern an. Kein Ton, keine Daten verlassen das Gerät.
import { toast } from './ui.js';

const pickMime = () => ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
  .find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';

/** canvas: renderer.domElement; name: Dateiname ohne Endung; onState(bool): Aufnahme läuft ja/nein */
export function canvasRecorder(canvas, name, onState = () => {}) {
  let mr = null, chunks = [], t0 = 0;
  const supported = () => !!(window.MediaRecorder && canvas.captureStream);
  function start() {
    if (mr) return;
    if (!supported()) { toast('Videoaufnahme wird von diesem Browser nicht unterstützt – „Foto“ geht immer.', { ms: 4000 }); return; }
    const mime = pickMime();
    try { mr = new MediaRecorder(canvas.captureStream(30), { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 8e6 }); }
    catch { toast('Videoaufnahme konnte nicht gestartet werden.'); mr = null; return; }
    chunks = []; t0 = performance.now();
    mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    mr.onstop = async () => {
      const type = (mr && mr.mimeType) || mime || 'video/webm';
      const blob = new Blob(chunks, { type: type.split(';')[0] });
      mr = null; onState(false);
      if (!blob.size) { toast('Video ist leer – etwas länger aufnehmen.'); return; }
      const ext = type.includes('mp4') ? 'mp4' : 'webm';
      const { offerFile } = await import('./editor-ui.js');
      offerFile(blob, `${name}.${ext}`, `Video ist fertig (${Math.round((performance.now() - t0) / 1000)} s)`);
    };
    mr.start(500);
    onState(true);
    toast('Aufnahme läuft – drehen, zoomen, Simulation zeigen; „■ Stopp“ beendet.', { ms: 3000 });
  }
  function stop() { if (mr && mr.state !== 'inactive') mr.stop(); }
  return { start, stop, toggle: () => (mr ? stop() : start()), get on() { return !!mr; }, dispose: () => { if (mr) { mr.onstop = null; try { mr.stop(); } catch { /* egal */ } mr = null; } } };
}
