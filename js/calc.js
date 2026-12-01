// Elektro-Rechner: Ohmsches Gesetz, Leistung, Drehstrom, Spannungsfall, Strombelastbarkeit (DIN VDE 0298-4),
// Widerstände, Blindleistungskompensation. Ergebnisse können als Text ins Notizbuch übernommen werden.
import { el } from './util.js';
import { dialog, toast } from './ui.js';

const nf = (v, d = 2) => (Number.isFinite(v) ? v.toLocaleString('de-DE', { maximumFractionDigits: d }) : '–');
const num = (inp) => { const v = parseFloat(String(inp.value).replace(',', '.')); return Number.isFinite(v) ? v : NaN; };
const SQ3 = Math.sqrt(3);
const SIZES = [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120];
// Strombelastbarkeit Cu, PVC, 30 °C (DIN VDE 0298-4 / IEC 60364-5-52) – [2 belastete Adern, 3 belastete Adern] je Querschnitt 1,5 … 35 mm²
const IZ = {
  A1: [[15.5, 19.5, 26, 34, 46, 61, 80, 99], [13.5, 18, 24, 31, 42, 56, 73, 89]],
  B1: [[17.5, 24, 32, 41, 57, 76, 101, 125], [15.5, 21, 28, 36, 50, 68, 89, 110]],
  B2: [[16.5, 23, 30, 38, 52, 69, 90, 111], [15, 20, 27, 34, 46, 62, 80, 99]],
  C: [[19.5, 27, 36, 46, 63, 85, 112, 138], [17.5, 24, 32, 41, 57, 76, 96, 119]],
  E: [[22, 30, 40, 51, 70, 94, 119, 148], [18.5, 25, 34, 43, 60, 80, 101, 126]],
};
const VERLEGE = { A1: 'A1 – in wärmegedämmter Wand (Rohr)', B1: 'B1 – Einzeladern im Rohr auf/in Wand', B2: 'B2 – Mantelleitung im Rohr auf/in Wand', C: 'C – direkt auf/in der Wand', E: 'E – frei in Luft (Kabelpritsche)' };
const F_TEMP = { 10: 1.22, 15: 1.17, 20: 1.12, 25: 1.06, 30: 1, 35: 0.94, 40: 0.87, 45: 0.79, 50: 0.71, 55: 0.61, 60: 0.5 };
const F_BUNDLE = [1, 1, 0.8, 0.7, 0.65, 0.6, 0.57, 0.54, 0.52, 0.5, 0.48, 0.45, 0.43];
const IN_STD = [6, 10, 13, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125];

function inp(label, value, unit, hint) {
  const i = el('input', { class: 'inp', type: 'text', inputmode: 'decimal', value: value == null ? '' : String(value).replace('.', ',') });
  const row = el('label', { class: 'calc-f' }, el('span', null, label), el('div', { class: 'calc-iu' }, i, unit ? el('em', null, unit) : null), hint ? el('small', null, hint) : null);
  return [i, row];
}
function sel(label, opts, value) {
  const s = el('select', { class: 'inp' }, opts.map(([v, l]) => el('option', { value: v, selected: String(v) === String(value) ? true : null }, l)));
  return [s, el('label', { class: 'calc-f' }, el('span', null, label), s)];
}

const TABS = {
  ohm: {
    name: 'Ohm & Leistung',
    build() {
      const [U, rU] = inp('Spannung U', 230, 'V'), [I, rI] = inp('Strom I', '', 'A'), [R, rR] = inp('Widerstand R', '', 'Ω'), [P, rP] = inp('Leistung P', 2000, 'W');
      return { fields: [rU, rI, rR, rP], hint: 'Zwei Werte eingeben, die anderen werden berechnet (U = R · I, P = U · I).', calc() {
        let u = num(U), i = num(I), r = num(R), p = num(P);
        const k = [u, i, r, p].filter(Number.isFinite).length;
        if (k < 2) return null;
        if (Number.isFinite(u) && Number.isFinite(i)) { r = u / i; p = u * i; }
        else if (Number.isFinite(u) && Number.isFinite(r)) { i = u / r; p = u * i; }
        else if (Number.isFinite(u) && Number.isFinite(p)) { i = p / u; r = u / i; }
        else if (Number.isFinite(i) && Number.isFinite(r)) { u = r * i; p = u * i; }
        else if (Number.isFinite(i) && Number.isFinite(p)) { u = p / i; r = u / i; }
        else if (Number.isFinite(r) && Number.isFinite(p)) { i = Math.sqrt(p / r); u = r * i; }
        return [['U', `${nf(u)} V`], ['I', `${nf(i, 3)} A`], ['R', `${nf(r, 3)} Ω`], ['P', `${nf(p)} W`]];
      } };
    },
  },
  dreh: {
    name: 'Drehstrom / Motor',
    build() {
      const [U, rU] = inp('Außenleiterspannung U', 400, 'V'), [P, rP] = inp('Abgegebene Leistung P₂ (Typschild)', 5.5, 'kW'), [cos, rc] = inp('Leistungsfaktor cos φ', 0.85), [eta, re] = inp('Wirkungsgrad η', 0.88, '', 'z. B. 0,88 = 88 %');
      const [con, rCon] = sel('Schaltung', [['D', 'Dreieck Δ'], ['Y', 'Stern Y']], 'D');
      return { fields: [rU, rP, rc, re, rCon], hint: 'I = P₁ / (√3 · U · cos φ) mit P₁ = P₂ / η', calc() {
        const u = num(U), p2 = num(P) * 1000, c = num(cos), e = num(eta) || 1;
        if (!(u > 0 && p2 > 0 && c > 0)) return null;
        const p1 = p2 / e, s = p1 / c, q = Math.sqrt(Math.max(0, s * s - p1 * p1)), i = p1 / (SQ3 * u * c);
        const D = con.value === 'D';
        return [['Aufgenommene Wirkleistung P₁', `${nf(p1 / 1000, 2)} kW`], ['Scheinleistung S', `${nf(s / 1000, 2)} kVA`], ['Blindleistung Q', `${nf(q / 1000, 2)} kvar`],
          ['Außenleiterstrom I', `${nf(i, 2)} A`], ['Strangstrom', `${nf(D ? i / SQ3 : i, 2)} A`], ['Strangspannung', `${nf(D ? u : u / SQ3, 0)} V`],
          ['Motorschutz bei Direktanlauf', `${nf(i, 2)} A (= Nennstrom)`], ['Motorschutz bei Stern-Dreieck (im Strang)', `${nf(i / SQ3, 2)} A (≈ 0,58 · I_N)`],
          ['Anlaufstrom Stern-Dreieck', '≈ ⅓ des Direktanlaufs']];
      } };
    },
  },
  du: {
    name: 'Spannungsfall',
    build() {
      const [sys, rS] = sel('Netz', [['1', 'Wechselstrom 230 V'], ['3', 'Drehstrom 400 V']], '1');
      const [L, rL] = inp('Leitungslänge (einfach)', 25, 'm'), [I, rI] = inp('Betriebsstrom I_b', 16, 'A'), [A, rA] = inp('Querschnitt A', 2.5, 'mm²'), [cos, rc] = inp('cos φ', 1);
      const [mat, rM] = sel('Leiter', [['56', 'Kupfer (κ = 56)'], ['35', 'Aluminium (κ = 35)']], '56');
      const [lim, rLim] = inp('erlaubt Δu', 3, '%', 'TAB: 3 % ab Zähler · DIN 18015: 3 %');
      return { fields: [rS, rL, rI, rA, rc, rM, rLim], hint: '1~: ΔU = 2 · L · I · cos φ / (κ · A) · 3~: ΔU = √3 · L · I · cos φ / (κ · A)', calc() {
        const three = sys.value === '3', u = three ? 400 : 230, l = num(L), i = num(I), a = num(A), c = num(cos) || 1, k = +mat.value, lm = num(lim) || 3;
        if (!(l > 0 && i > 0 && a > 0)) return null;
        const f = three ? SQ3 : 2;
        const dU = (f * l * i * c) / (k * a), pct = (dU / u) * 100;
        const amin = (f * l * i * c) / (k * (lm / 100) * u);
        const next = SIZES.find((s) => s >= amin);
        const lmax = (k * a * (lm / 100) * u) / (f * i * c);
        return [['Spannungsfall ΔU', `${nf(dU, 2)} V`], ['Spannungsfall Δu', `${nf(pct, 2)} % ${pct <= lm ? '✓' : '✗ zu groß'}`],
          ['nötiger Querschnitt', `≥ ${nf(amin, 2)} mm² → ${next ? nf(next, 1) + ' mm²' : 'größer als 120 mm²'}`], ['max. Länge bei diesem Querschnitt', `${nf(lmax, 0)} m`]];
      } };
    },
  },
  iz: {
    name: 'Belastbarkeit',
    build() {
      const [va, rV] = sel('Verlegeart', Object.entries(VERLEGE), 'B2');
      const [n, rN] = sel('belastete Adern', [['2', '2 (Wechselstrom)'], ['3', '3 (Drehstrom)']], '2');
      const [A, rA] = sel('Querschnitt (Cu, PVC)', SIZES.slice(0, 8).map((s) => [s, `${nf(s, 1)} mm²`]), 2.5);
      const [t, rT] = sel('Umgebungstemperatur', Object.keys(F_TEMP).map((k) => [k, `${k} °C (f = ${nf(F_TEMP[k], 2)})`]), 30);
      const [h, rH] = sel('Häufung (Stromkreise gebündelt)', F_BUNDLE.slice(1).map((f, i) => [i + 1, `${i + 1} (f = ${nf(f, 2)})`]), 1);
      const [Ib, rIb] = inp('Betriebsstrom I_b', 13, 'A');
      return { fields: [rV, rN, rA, rT, rH, rIb], hint: 'I_z = I_r · f_Temp · f_Häufung · Bedingungen: I_b ≤ I_n ≤ I_z (Überlastschutz)', calc() {
        const idx = SIZES.indexOf(+A.value);
        const ir = IZ[va.value][n.value === '3' ? 1 : 0][idx];
        const iz = ir * F_TEMP[t.value] * F_BUNDLE[+h.value];
        const ib = num(Ib);
        const inMax = [...IN_STD].reverse().find((x) => x <= iz);
        const inOk = Number.isFinite(ib) ? IN_STD.find((x) => x >= ib && x <= iz) : inMax;
        return [['Tabellenwert I_r', `${nf(ir, 1)} A`], ['Belastbarkeit I_z', `${nf(iz, 1)} A`], ['größter LS/Sicherung I_n', inMax ? `${inMax} A` : 'zu klein'],
          ['passender Schutz für I_b', Number.isFinite(ib) ? (inOk ? `${inOk} A ✓ (${nf(ib, 1)} ≤ ${inOk} ≤ ${nf(iz, 1)})` : '✗ Querschnitt erhöhen') : '–']];
      } };
    },
  },
  rr: {
    name: 'Widerstände',
    build() {
      const [list, rL] = inp('Widerstände (mit ; trennen)', '100; 220; 470', 'Ω');
      return { fields: [rL], hint: 'Reihe: R = R₁ + R₂ + … · Parallel: 1/R = 1/R₁ + 1/R₂ + …', calc() {
        const v = String(list.value).split(/[;\s]+/).map((x) => parseFloat(x.replace(',', '.'))).filter((x) => x > 0);
        if (!v.length) return null;
        const ser = v.reduce((a, b) => a + b, 0), par = 1 / v.reduce((a, b) => a + 1 / b, 0);
        return [['Reihenschaltung', `${nf(ser, 2)} Ω`], ['Parallelschaltung', `${nf(par, 3)} Ω`], ['Anzahl', String(v.length)]];
      } };
    },
  },
  pruef: {
    name: 'Prüfung 0100-600',
    build() {
      const [ch, rCh] = sel('Schutzorgan', [['5', 'LS Charakteristik B (5 · I_n)'], ['10', 'LS Charakteristik C (10 · I_n)'], ['20', 'LS Charakteristik D (20 · I_n)']], '5');
      const [In, rIn] = inp('Nennstrom I_n', 16, 'A'), [Zs, rZs] = inp('Schleifenimpedanz Z_s gemessen', 0.85, 'Ω');
      const [Ri, rRi] = inp('Isolationswiderstand R_iso', 250, 'MΩ', 'Prüfspannung 500 V DC · Grenzwert 1 MΩ'), [tA, rtA] = inp('RCD-Auslösezeit bei I_Δn', 22, 'ms'), [Ub, rUb] = inp('Berührungsspannung U_B', 2.1, 'V');
      return { fields: [rCh, rIn, rZs, rRi, rtA, rUb], hint: 'Abschaltbedingung TN-System: Z_s · I_a ≤ U_0 (U_0 = 230 V, 0,4 s) · Messwert mit Faktor 2/3 wegen Leitererwärmung', calc() {
        const k = +ch.value, i = num(In), z = num(Zs), ri = num(Ri), t = num(tA), ub = num(Ub);
        const out = [];
        if (i > 0) {
          const ia = k * i, zmax = 230 / ia, zm = (2 / 3) * zmax;
          out.push(['Abschaltstrom I_a', `${nf(ia, 0)} A`], ['Z_s,max (rechnerisch)', `${nf(zmax, 2)} Ω`], ['Z_s,max für Messwert (2/3)', `${nf(zm, 2)} Ω`]);
          if (z > 0) out.push(['Z_s gemessen', `${nf(z, 2)} Ω ${z <= zm ? '✓' : '✗ Abschaltung nicht sicher'}`], ['Kurzschlussstrom I_k', `${nf(230 / z, 0)} A`]);
        }
        if (Number.isFinite(ri)) out.push(['Isolationswiderstand', `${nf(ri, 1)} MΩ ${ri >= 1 ? '✓ (≥ 1 MΩ)' : '✗ (< 1 MΩ)'}`]);
        if (Number.isFinite(t)) out.push(['RCD-Auslösezeit', `${nf(t, 0)} ms ${t <= 300 ? '✓ (≤ 300 ms)' : '✗ (> 300 ms)'}`]);
        if (Number.isFinite(ub)) out.push(['Berührungsspannung', `${nf(ub, 1)} V ${ub <= 50 ? '✓ (≤ 50 V)' : '✗ (> 50 V)'}`]);
        return out.length ? out : null;
      } };
    },
  },
  comp: {
    name: 'Kompensation',
    build() {
      const [P, rP] = inp('Wirkleistung P', 30, 'kW'), [c1, r1] = inp('cos φ₁ (vorher)', 0.7), [c2, r2] = inp('cos φ₂ (Ziel)', 0.95);
      const [sys, rS] = sel('Netz', [['3', 'Drehstrom 400 V, Kondensatoren im Dreieck'], ['1', 'Wechselstrom 230 V']], '3');
      return { fields: [rP, r1, r2, rS], hint: 'Q_C = P · (tan φ₁ − tan φ₂) · C = Q_C / (3 · U² · ω) je Kondensator (Δ)', calc() {
        const p = num(P) * 1000, a = num(c1), b = num(c2);
        if (!(p > 0 && a > 0 && a < 1 && b > 0 && b <= 1)) return null;
        const qc = p * (Math.tan(Math.acos(a)) - Math.tan(Math.acos(b)));
        const w = 2 * Math.PI * 50;
        const C = sys.value === '3' ? qc / (3 * 400 * 400 * w) : qc / (230 * 230 * w);
        return [['nötige Blindleistung Q_C', `${nf(qc / 1000, 2)} kvar`], [sys.value === '3' ? 'Kapazität je Kondensator (Δ)' : 'Kapazität', `${nf(C * 1e6, 1)} µF`],
          ['Strom vorher', `${nf(p / ((sys.value === '3' ? SQ3 * 400 : 230) * a), 1)} A`], ['Strom nachher', `${nf(p / ((sys.value === '3' ? SQ3 * 400 : 230) * b), 1)} A`]];
      } };
    },
  },
};

/** Rechner öffnen. onInsert(text) – optional: Ergebnis ins Dokument übernehmen */
export function openCalculator({ onInsert = null, start = 'ohm' } = {}) {
  let cur = start, inst = null;
  const tabs = el('div', { class: 'seg calc-tabs' });
  const form = el('div', { class: 'calc-form' });
  const res = el('div', { class: 'calc-res' });
  const hint = el('p', { class: 'field-hint' });
  const recalc = () => {
    let r = null;
    try { r = inst.calc(); } catch (e) { console.error(e); }
    res.replaceChildren(...(r ? r.map(([k, v]) => el('div', { class: 'calc-r' }, el('span', null, k), el('b', null, v))) : [el('div', { class: 'field-hint' }, 'Werte eingeben …')]));
  };
  const show = (k) => {
    cur = k; inst = TABS[k].build();
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
    form.replaceChildren(...inst.fields);
    hint.textContent = inst.hint || '';
    form.querySelectorAll('input,select').forEach((i) => { i.addEventListener('input', recalc); i.addEventListener('change', recalc); });
    recalc();
  };
  for (const [k, t] of Object.entries(TABS)) { const b = el('button', { type: 'button', dataset: { k } }, t.name); b.addEventListener('click', () => show(k)); tabs.append(b); }
  show(cur);
  const text = () => {
    const vals = [...form.querySelectorAll('.calc-f')].map((f) => { const i = f.querySelector('input,select'); const u = f.querySelector('em'); return `${f.querySelector('span').textContent}: ${i.tagName === 'SELECT' ? i.selectedOptions[0].textContent : i.value}${u ? ' ' + u.textContent : ''}`; });
    const out = [...res.querySelectorAll('.calc-r')].map((r) => `${r.firstChild.textContent} = ${r.lastChild.textContent}`);
    return `${TABS[cur].name}\n${vals.join('\n')}\n→ ${out.join('\n→ ')}`;
  };
  return dialog({ title: 'Elektro-Rechner', wide: true, cls: 'calc-dlg', body: el('div', { class: 'calc-root' }, tabs, hint, el('div', { class: 'calc-cols' }, form, res)),
    buttons: [...(onInsert ? [{ label: 'Ins Notizbuch übernehmen', value: 'ins' }] : []), { label: 'Kopieren', value: 'copy' }, { label: 'Schließen', value: null, primary: true }] })
    .then((v) => {
      if (v === 'ins' && onInsert) onInsert(text());
      if (v === 'copy' && navigator.clipboard) navigator.clipboard.writeText(text()).then(() => toast('Kopiert'));
    });
}
