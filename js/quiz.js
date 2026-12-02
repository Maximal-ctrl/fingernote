// Schaltzeichen-Training: Symbol erkennen (Multiple Choice), mit Normnummer und Kennbuchstabe als Rückmeldung.
import { el, getSettings, saveSettings } from './util.js';
import { dialog } from './ui.js';
import { SYMBOLS, NORM } from './schem-symbols.js';
import { svgPreview } from './qetlib.js';

const CATS = ['Kontakte & Schalter', 'Relais & Schutz', 'Verbraucher & Melder', 'Antriebe & Ventile', 'Sensoren', 'Quellen & Erde', 'Passiv', 'Halbleiter', 'Installation'];

export async function openQuiz() {
  const pool = Object.entries(SYMBOLS).filter(([, v]) => v.ops && CATS.includes(v.cat) && v.kind !== 'net');
  // gleichnamige Varianten nicht doppelt
  const seen = new Set();
  const items = pool.filter(([, v]) => !seen.has(v.name) && seen.add(v.name));
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const rounds = shuffle(items.slice()).slice(0, 10);
  let idx = 0, score = 0;
  const wrong = [];
  const box = el('div', { class: 'quiz' });
  const render = () => {
    box.replaceChildren();
    if (idx >= rounds.length) {
      const best = getSettings().quizBest || 0;
      if (score > best) saveSettings({ quizBest: score });
      box.append(el('div', { class: 'quiz-end' }, el('b', null, `${score} von ${rounds.length} richtig`), el('span', null, score === rounds.length ? 'Perfekt! 🎉' : score >= 7 ? 'Sehr gut!' : 'Weiter üben – die Fehler stehen unten.'),
        el('small', null, `Bestes Ergebnis bisher: ${Math.max(best, score)} / 10`)),
        ...(wrong.length ? [el('div', { class: 'quiz-wrong' }, el('div', { class: 'nav-h' }, 'Zum Wiederholen'), ...wrong.map(([k, v]) => el('div', { class: 'quiz-row' }, svgPreview({ ...v, id: k }, 46), el('span', null, `${v.name}${NORM[k] ? ` · DIN EN 60617 Nr. ${NORM[k]}` : ''}`))))] : []));
      return;
    }
    const [key, sym] = rounds[idx];
    // jede zweite Frage: Kennbuchstabe nach DIN EN 81346-2
    if (idx % 2 === 1 && sym.prefix) {
      const letters = shuffle([...new Set(items.map(([, v]) => v.prefix).filter((l) => l && l !== sym.prefix))]).slice(0, 3);
      const lopts = shuffle([sym.prefix, ...letters]);
      const fb2 = el('div', { class: 'quiz-fb' });
      const lb = lopts.map((l) => {
        const b = el('button', { class: 'quiz-opt', type: 'button' }, `-${l}`);
        b.addEventListener('click', () => {
          if (box.dataset.done) return; box.dataset.done = '1';
          const ok = l === sym.prefix; if (ok) score++; else wrong.push([key, sym]);
          b.classList.add(ok ? 'ok' : 'bad'); lb.forEach((x, i) => { if (lopts[i] === sym.prefix) x.classList.add('ok'); });
          fb2.replaceChildren(el('b', null, ok ? 'Richtig!' : `Leider falsch – richtig ist -${sym.prefix}`), el('span', null, `${sym.name}${NORM[key] ? ` · DIN EN 60617 Nr. ${NORM[key]}` : ''}`),
            el('button', { class: 'btn primary', onclick: () => { idx++; delete box.dataset.done; render(); } }, idx + 1 < rounds.length ? 'Weiter' : 'Ergebnis'));
        });
        return b;
      });
      box.append(el('div', { class: 'quiz-head' }, el('span', null, `Frage ${idx + 1} / ${rounds.length}`), el('span', null, `${score} richtig`)),
        el('div', { class: 'quiz-sym' }, svgPreview({ ...sym, id: key }, 150)), el('p', { class: 'field-hint' }, `${sym.name}: Welcher Kennbuchstabe (DIN EN 81346-2) ist üblich?`),
        el('div', { class: 'quiz-opts' }, lb), fb2);
      return;
    }
    // Ablenker bevorzugt aus derselben Kategorie (schwerer, lehrreicher)
    const cand = items.filter(([k, v]) => k !== key && v.name !== sym.name);
    const same = shuffle(cand.filter(([, v]) => v.cat === sym.cat)), rest = shuffle(cand.filter(([, v]) => v.cat !== sym.cat));
    const others = [...same, ...rest].slice(0, 3);
    const opts = shuffle([[key, sym], ...others]);
    const fb = el('div', { class: 'quiz-fb' });
    const btns = opts.map(([k, v]) => {
      const b = el('button', { class: 'quiz-opt', type: 'button' }, v.name);
      b.addEventListener('click', () => {
        if (box.dataset.done) return;
        box.dataset.done = '1';
        const ok = k === key;
        if (ok) score++; else wrong.push([key, sym]);
        b.classList.add(ok ? 'ok' : 'bad');
        btns.forEach((x, i) => { if (opts[i][0] === key) x.classList.add('ok'); });
        fb.replaceChildren(el('b', null, ok ? 'Richtig!' : `Leider falsch – das ist: ${sym.name}`),
          el('span', null, `Kennbuchstabe -${sym.prefix || '?'}${NORM[key] ? ` · DIN EN 60617 Nr. ${NORM[key]}` : ''}`),
          el('button', { class: 'btn primary', onclick: () => { idx++; delete box.dataset.done; render(); } }, idx + 1 < rounds.length ? 'Weiter' : 'Ergebnis'));
      });
      return b;
    });
    box.append(el('div', { class: 'quiz-head' }, el('span', null, `Frage ${idx + 1} / ${rounds.length}`), el('span', null, `${score} richtig`)),
      el('div', { class: 'quiz-sym' }, svgPreview({ ...sym, id: key }, 150)), el('p', { class: 'field-hint' }, 'Welches Schaltzeichen ist das?'),
      el('div', { class: 'quiz-opts' }, btns), fb);
  };
  render();
  await dialog({ title: 'Schaltzeichen-Training', wide: true, body: box, buttons: [{ label: 'Beenden', value: null }] });
}
