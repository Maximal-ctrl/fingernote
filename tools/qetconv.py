"""QElectroTech-Elemente (.elmt, CC BY 3.0) → FingerNote-Symbolformat (JSON, nach Ordnern aufgeteilt).
Aufruf: python3 -I qetconv.py <quelle> <ziel>"""
import sys, os, json, math, re, hashlib
import xml.etree.ElementTree as ET

SRC, DST = sys.argv[1], sys.argv[2]
SKIP_TOP = {'98_graphics'}
S = 0.5  # 1 px QET = 0,5 mm (QET-Raster 10 px = unser 5-mm-Raster)
COLORS = {'red': '#ef4444', 'green': '#22c55e', 'blue': '#3b82f6', 'yellow': '#facc15', 'gray': '#9ca3af', 'grey': '#9ca3af',
          'lightgray': '#d1d5db', 'darkgray': '#6b7280', 'cyan': '#22d3ee', 'magenta': '#d946ef', 'brown': '#92400e', 'orange': '#f97316',
          'purple': '#9333ea', 'darkred': '#991b1b', 'darkgreen': '#166534', 'darkblue': '#1e3a8a', 'lightgreen': '#86efac', 'lightblue': '#93c5fd'}


def r(v):
    v = round(v * 100) / 100
    return int(v) if v == int(v) else v


def style(e):
    st = dict(kv.split(':', 1) for kv in (e.get('style') or '').split(';') if ':' in kv)
    fill = st.get('filling', 'none')
    f = None
    if fill in ('black',):
        f = True
    elif fill == 'white':
        f = 'w'
    elif fill in COLORS:
        f = COLORS[fill]
    elif fill.startswith('#'):
        f = fill
    dashed = st.get('line-style', 'normal') in ('dashed', 'dotted', 'dashdotted')
    return f, dashed


def fl(e, k, d=0.0):
    try:
        return float(e.get(k, d))
    except (TypeError, ValueError):
        return d


def name_of(names_el):
    out = {}
    if names_el is None:
        return out
    for n in names_el.findall('name'):
        if n.get('lang') in ('de', 'en', 'fr') and (n.text or '').strip():
            out[n.get('lang')] = n.text.strip()
    return out


def best(names, fallback):
    return names.get('de') or names.get('en') or names.get('fr') or fallback


def ellipse_pts(x, y, w, h, start=0.0, span=360.0):
    cx, cy, rx, ry = x + w / 2, y + h / 2, w / 2, h / 2
    n = max(8, int(abs(span) / 15) + 1)
    pts = []
    for i in range(n + 1):
        a = math.radians(start + span * i / n)
        pts += [cx + rx * math.cos(a), cy - ry * math.sin(a)]
    return pts


PREFIX_RULES = [
    (r'motor|moteur', 'M'), (r'transfo|transformer', 'T'), (r'fuse|fusib|protect|disjonct|circuit.?breaker|breaker|sectionn|rcd|differential', 'F'),
    (r'terminal|bornier|borne|connector|plug|socket|connect', 'X'), (r'sensor|capteur|detect|probe|thermo|press|limit|fin.?de.?course', 'B'),
    (r'signal|lamp|light|voyant|buzz|horn|sonn|haut.?parl|indicat|meter|measur', 'P'), (r'coil|bobine|relay|relais|contactor|contacteur', 'K'),
    (r'button|push|switch|bouton|interrup|selector|commutat|contact', 'S'), (r'valve|vanne|distribut|cylind|verin', 'MB'), (r'resist', 'R'),
    (r'capac|condens', 'C'), (r'induct|self', 'L'), (r'diode|transist|thyrist|triac|semicond', 'V'), (r'battery|batter|generat|source|supply|alim', 'G'),
    (r'plc|automate|module|cpu|io_|logic', 'A'), (r'heat|chauff|resistance', 'E'),
]


def prefix_for(path, kind):
    if kind == 'coil':
        return 'K'
    p = path.lower()
    for rx, pf in PREFIX_RULES:
        if re.search(rx, p):
            return pf
    if kind in ('no', 'nc', 'co'):
        return 'S'
    return 'A'


def convert(fp, rel):
    try:
        root = ET.parse(fp).getroot()
    except ET.ParseError:
        return None
    if root.tag != 'definition' or root.get('type') != 'element':
        return None
    names = name_of(root.find('names'))
    desc = root.find('description')
    if desc is None:
        return None
    ops, pins = [], []
    for e in desc:
        t = e.tag
        f, dashed = style(e)
        if t == 'line':
            x1, y1, x2, y2 = fl(e, 'x1'), fl(e, 'y1'), fl(e, 'x2'), fl(e, 'y2')
            ops.append(['d' if dashed else 'l', x1, y1, x2, y2])
            # Linienenden (Pfeil, Dreieck, Kreis, Raute) wie in QElectroTech
            for end, (px, py, qx, qy), ln in (('end1', (x1, y1, x2, y2), fl(e, 'length1', 1.5)), ('end2', (x2, y2, x1, y1), fl(e, 'length2', 1.5))):
                kind_ = e.get(end, 'none')
                if kind_ == 'none':
                    continue
                L = math.hypot(qx - px, qy - py) or 1
                ux, uy = (qx - px) / L, (qy - py) / L  # zeigt von der Spitze in die Linie hinein
                nx, ny = -uy, ux
                ln = max(1.0, ln)
                if kind_ in ('simple', 'triangle'):
                    a_ = [px + ux * ln * 2 + nx * ln, py + uy * ln * 2 + ny * ln]
                    b_ = [px + ux * ln * 2 - nx * ln, py + uy * ln * 2 - ny * ln]
                    if kind_ == 'simple':
                        ops.append(['p', a_ + [px, py] + b_, False])
                    else:
                        ops.append(['p', a_ + [px, py] + b_, True, True])
                elif kind_ == 'circle':
                    ops.append(['c', px + ux * ln, py + uy * ln, ln])
                elif kind_ == 'diamond':
                    ops.append(['p', [px, py, px + ux * ln + nx * ln, py + uy * ln + ny * ln, px + ux * 2 * ln, py + uy * 2 * ln, px + ux * ln - nx * ln, py + uy * ln - ny * ln], True, True])
        elif t == 'rect':
            ops.append(['r', fl(e, 'x'), fl(e, 'y'), fl(e, 'width'), fl(e, 'height')] + ([f] if f else []))
        elif t == 'circle':
            d = fl(e, 'diameter')
            ops.append(['c', fl(e, 'x') + d / 2, fl(e, 'y') + d / 2, d / 2] + ([f] if f else []))
        elif t == 'ellipse':
            w, h = fl(e, 'width'), fl(e, 'height')
            if abs(w - h) < 0.01:
                ops.append(['c', fl(e, 'x') + w / 2, fl(e, 'y') + h / 2, w / 2] + ([f] if f else []))
            else:
                ops.append(['p', ellipse_pts(fl(e, 'x'), fl(e, 'y'), w, h), True] + ([f] if f else []))
        elif t == 'arc':
            ops.append(['p', ellipse_pts(fl(e, 'x'), fl(e, 'y'), fl(e, 'width'), fl(e, 'height'), fl(e, 'start'), fl(e, 'angle')), False])
        elif t == 'polygon':
            pts = []
            i = 1
            while e.get(f'x{i}') is not None:
                pts += [fl(e, f'x{i}'), fl(e, f'y{i}')]
                i += 1
            if len(pts) >= 4:
                closed = e.get('closed', 'true') != 'false'
                ops.append(['p', pts, closed] + ([f] if f and closed else []))
        elif t == 'text':
            txt = (e.get('text') or '').strip()
            if not txt:
                continue
            m = re.match(r'[^,]*,([\d.]+)', e.get('font') or '')
            size = float(m.group(1)) if m else fl(e, 'size', 6)
            rot = round(fl(e, 'rotation', 0)) % 360
            if rot in (90, 270):
                # senkrechter Text: wird von unten nach oben gelesen dargestellt (DIN)
                L = len(txt[:40]) * size * 0.55
                x = fl(e, 'x') + (size * 0.35 if rot == 90 else -size * 0.35)
                y = fl(e, 'y') + (L if rot == 90 else 0)
                ops.append(['t', x, y, txt[:40].replace('Calibre', 'In ='), size, 'left', None, 1])
            else:
                ops.append(['t', fl(e, 'x'), fl(e, 'y') - size * 0.35, txt[:40].replace('Calibre', 'In ='), size, 'left'])
        elif t == 'dynamic_text' and e.get('text_from') == 'UserText':
            # feste Beschriftungen (Anschluss-/Kontaktnummern) aus Benutzertextfeldern; Position = linke obere Ecke
            te = e.find('text')
            txt = ((te.text if te is not None else '') or '').strip().rstrip('_').strip()
            if not txt or txt in ('?', '-', '--', '/') or len(txt) > 30:
                continue
            m = re.match(r'[^,]*,([\d.]+)', e.get('font') or '')
            size = float(m.group(1)) if m else 6
            ops.append(['t', fl(e, 'x') + size * 0.3, fl(e, 'y') + size * 0.95, txt, size, 'left'])
        elif t == 'terminal':
            pins.append([fl(e, 'x'), fl(e, 'y'), (e.get('name') or '').strip()])
    if not ops:
        return None
    # Anschlüsse aufs 5-mm-Raster: ganze Zeichnung so verschieben, dass der erste Anschluss passt
    dx = dy = 0.0
    if pins:
        gx, gy = pins[0][0] * S, pins[0][1] * S
        dx, dy = round(gx / 5) * 5 - gx, round(gy / 5) * 5 - gy
    X = lambda v: r(v * S + dx)
    Y = lambda v: r(v * S + dy)
    out = []
    for o in ops:
        k = o[0]
        if k in ('l', 'd'):
            out.append([k, X(o[1]), Y(o[2]), X(o[3]), Y(o[4])])
        elif k == 'r':
            out.append(['r', X(o[1]), Y(o[2]), r(o[3] * S), r(o[4] * S)] + o[5:])
        elif k == 'c':
            out.append(['c', X(o[1]), Y(o[2]), r(o[3] * S)] + o[4:])
        elif k == 'p':
            pts = [X(v) if i % 2 == 0 else Y(v) for i, v in enumerate(o[1])]
            out.append(['p', pts, o[2]] + o[3:])
        elif k == 't':
            out.append(['t', X(o[1]), Y(o[2]), o[3], r(max(1.2, o[4] * S * 1.05)), 'left'] + ([None, 1] if len(o) > 7 and o[7] else []))
    pp = []
    used = set()
    for i, (x, y, n) in enumerate(pins):
        nm = n if n and n not in used else str(i + 1)
        used.add(nm)
        pp.append([r(round((x * S + dx) * 2) / 2), r(round((y * S + dy) * 2) / 2), nm])
    # Art für die Simulation (nur eindeutige Fälle mit genau 2 Anschlüssen)
    kind = None
    ki = {k.get('name'): (k.text or '').strip() for k in root.iter('kindInformation')}
    lt = root.get('link_type', 'simple')
    if len(pp) == 2:
        if lt == 'slave' and ki.get('type') == 'simple':
            kind = {'NO': 'no', 'NC': 'nc'}.get(ki.get('state'))
        elif lt == 'master' and ki.get('type') == 'coil':
            kind = 'coil'
    nm = best(names, os.path.splitext(os.path.basename(fp))[0].replace('_', ' '))
    # Übersetzungsfehler der Vorlage: „Circuit-breaker“ ist ein Leistungsschalter (×), kein Lastschalter
    if (names.get('en') or '').lower().startswith('circuit-breaker') and nm.startswith('Lastschalter'):
        nm = 'Leistungsschalter' + nm[len('Lastschalter'):]
    # Simulationsrolle aus dem Namen und der Anschlusszahl (nur eindeutige Fälle)
    txt = ' | '.join([names.get('de', ''), names.get('en', ''), names.get('fr', '')]).lower() or rel.lower()
    sim = None
    np_ = len(pp)
    has = lambda rx: re.search(rx, txt) is not None
    nc_word = r'öffner|oeffner|\bnc\b|normally.?closed|break.?contact|\bouverture'
    no_word = r'schlie(ss|ß)er|\bno\b|normally.?open|make.?contact|\bfermeture'
    electric = rel.replace(os.sep, '/').startswith('10_electric/')
    if not electric:
        pass
    elif np_ == 2 and kind is None:
        dename = names.get('de', '').lower()
        if (re.match(r'(melde|signal|blink|rundum)?(leuchte|lampe|leuchtmelder|licht)', dename) or (has(r'meldeleuchte|leuchtmelder|\blampe\b|leuchte\b|\blamp\b|signal.?light|voyant|pilot.?light') and not has(r'taster|button'))) and not has(r'fassung|socket|douille'):
            sim = 'lamp'
        elif (has(r'not.?(halt|aus)|emergency.?stop|arr[eê]t.?d.?urgence') and not (has(no_word) and not has(nc_word))) or (has(r'pilz') and has(nc_word)):
            sim, kind = 'estop', 'nc'
        elif has(r'taster|push.?button|bouton.?poussoir|poussoir|fu(ß|ss)schalter|foot.?switch|pilz'):
            sim, kind = ('pb_nc', 'nc') if has(nc_word) else ('pb_no', 'no')
        elif has(r'endschalter|positionsschalter|limit.?switch|fin.?de.?course|n(ä|ae)herungsschalter|proximity|nocken|cam\b'):
            sim, kind = ('limit', 'nc') if has(nc_word) else ('limit', 'no')
        elif has(nc_word) and not has(r'sicherung|fuse'):
            kind = 'nc'
        elif has(no_word) and not has(r'sicherung|fuse'):
            kind = 'no'
        elif has(r'sicherung|\bfuse|fusible') and not has(r'trenn|disconn|halter|holder|porte|klemme|terminal|borne'):
            sim = 'fuse'
        elif has(r'hupe|\bhorn|summer|buzzer|klingel|sonnerie|avertisseur|sirene|siren|\bgong'):
            sim = 'buzzer'
        elif has(r'heizung|heizelement|heizwiderstand|heater|heating.?element|chauffage'):
            sim = 'heater'
        elif has(r'magnetventil|solenoid.?valve|[ée]lectrovanne|electro.?valve'):
            sim = 'valve'
        elif has(r'spule|\bcoil|bobine|^relais|\brelay\b'):
            sim, kind = 'coil', 'coil'
        elif has(r'motor|moteur') and not has(r'schutz|protect|disjonct|ventil|valve|uhr|clock|betätigt|actuated|vanne'):
            sim = 'motor'
        elif has(r'schalter|switch|interrupteur') and not has(r'schutz|leistung|breaker|protect|disjonct|trenn|disconn|sectionn'):
            sim, kind = 'switch', 'no'
    elif np_ == 2 and kind == 'coil':
        sim = 'coil'
    elif np_ == 3 and electric and has(r'motor|moteur') and has(r'drehstrom|three|3.?phas|triphas|asynchron') and not has(r'schutz|protect|disjonct'):
        sim = 'motor3'
    d = {'name': nm, 'pins': pp, 'ops': out, 'prefix': prefix_for(rel, kind)}
    if names.get('en') and names.get('en') != nm:
        d['en'] = names['en']
    if kind:
        d['kind'] = kind
    if sim == 'coil' and electric:
        if has(r'ansprech[\s\S]{0,8}und[\s\S]{0,8}r(ü|ue)ckfall|anzug[\s\S]{0,8}und[\s\S]{0,8}abfall|schnell|rapide|fast'):
            pass
        elif has(r'ansprechverz|anzugverz|on.?delay|temporis(é|e) (à|a) l.?enclenchement|travail'):
            sim = 'coil_on'
        elif has(r'r(ü|ue)ckfallverz|abfallverz|off.?delay|temporis(é|e) (à|a) la? d(é|e)clenchement|repos'):
            sim = 'coil_off'
        elif has(r'stromsto(ß|ss)|impuls|bistabil|t(é|e)l(é|e)rupteur|latching|impulse'):
            sim = 'impulse'
    if sim:
        d['sim'] = sim
    return d


def dir_name(path, fallback):
    f = os.path.join(path, 'qet_directory')
    if os.path.exists(f):
        try:
            return best(name_of(ET.parse(f).getroot().find('names')), fallback)
        except ET.ParseError:
            pass
    return re.sub(r'^\d+_', '', fallback).replace('_', ' ').capitalize()


os.makedirs(DST, exist_ok=True)
index = {'folders': [], 'count': 0}
total_bytes = 0
for top in sorted(os.listdir(SRC)):
    tp = os.path.join(SRC, top)
    if not os.path.isdir(tp) or top.startswith('.') or top in SKIP_TOP:
        continue
    units = []
    for sub in sorted(os.listdir(tp)):
        sp = os.path.join(tp, sub)
        if not os.path.isdir(sp) or sub in SKIP_TOP:
            continue
        if 'manufacturers' in sub:
            for m in sorted(os.listdir(sp)):
                if os.path.isdir(os.path.join(sp, m)):
                    units.append((os.path.join(sp, m), f'{top}_{sub}_{m}', dir_name(tp, top) + ' › ' + dir_name(sp, sub) + ' › ' + dir_name(os.path.join(sp, m), m)))
        else:
            units.append((sp, f'{top}_{sub}', dir_name(tp, top) + ' › ' + dir_name(sp, sub)))
    for sp, cid, title in units:
        chunk_id = re.sub(r'[^a-z0-9]+', '_', cid.lower()).strip('_')
        chunk = {}
        entries = []
        for dp, dns, fns in os.walk(sp):
            dns.sort()
            relparts = [q for q in os.path.relpath(dp, sp).split(os.sep) if q != '.']
            # Ordnerpfad mit deutschen Namen
            names = []
            acc = sp
            for part in relparts:
                acc = os.path.join(acc, part)
                names.append(dir_name(acc, part))
            for fn in sorted(fns):
                if not fn.endswith('.elmt'):
                    continue
                fp = os.path.join(dp, fn)
                rel = os.path.relpath(fp, SRC)
                d = convert(fp, rel)
                if not d:
                    continue
                eid = 'qet_' + hashlib.sha1(rel.encode()).hexdigest()[:10]
                chunk[eid] = d
                entries.append([eid, d['name'], ' › '.join(names), d.get('en', ''), 1 if (d.get('sim') or d.get('kind')) else 0])
        if not chunk:
            continue
        js = json.dumps(chunk, ensure_ascii=False, separators=(',', ':'))
        total_bytes += len(js.encode())
        with open(os.path.join(DST, chunk_id + '.json'), 'w', encoding='utf-8') as fh:
            fh.write(js)
        index['folders'].append({'id': chunk_id, 'name': title, 'items': entries})
        index['count'] += len(entries)
with open(os.path.join(DST, 'index.json'), 'w', encoding='utf-8') as fh:
    json.dump(index, fh, ensure_ascii=False, separators=(',', ':'))
print('Elemente', index['count'], 'Ordner', len(index['folders']), 'MB', round(total_bytes / 1e6, 1))
