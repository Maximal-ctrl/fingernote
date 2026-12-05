// Rechtliches: Impressum, Datenschutzerklärung, Lizenzen und Hinweise – alles offline in der App.
import { el, APP_VERSION } from './util.js';
import { dialog, segmented } from './ui.js';
import { LEGAL, FIREBASE } from './config.js';

const p = (...t) => el('p', null, ...t);
const h = (t) => el('h3', { class: 'legal-h' }, t);
const ul = (...items) => el('ul', null, items.map((x) => el('li', null, x)));
const a = (href, t) => el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, t || href);

export const legalFilled = () => !!(LEGAL.name && LEGAL.street && LEGAL.city && LEGAL.email);

function contact() {
  if (!legalFilled()) {
    return el('div', { class: 'legal-warn' }, el('b', null, 'Noch nicht ausgefüllt. '),
      'Vor einer öffentlichen Veröffentlichung müssen Name, Anschrift und E-Mail in js/config.js (LEGAL) eingetragen werden.');
  }
  return el('address', { class: 'legal-addr' }, LEGAL.name, el('br'), LEGAL.street, el('br'), LEGAL.city, el('br'),
    'E-Mail: ', a('mailto:' + LEGAL.email, LEGAL.email), LEGAL.phone ? [el('br'), 'Telefon: ', LEGAL.phone] : null);
}

function imprint() {
  return el('div', { class: 'legal' },
    h('Angaben gemäß § 5 DDG'), contact(),
    h('Verantwortlich für den Inhalt'), p('Die oben genannte Person (§ 18 Abs. 2 MStV).'),
    h('Haftung'), p('FingerNote ist ein privates, kostenloses Projekt ohne Werbung. Für Inhalte externer Links sind ausschließlich deren Betreiber verantwortlich.'),
    h('Streitschlichtung'), p('Zur Teilnahme an einem Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle bin ich weder verpflichtet noch bereit.'));
}

function privacy() {
  let n = 0;
  const hn = (t) => h(`${++n}. ${t}`);
  return el('div', { class: 'legal' },
    hn('Verantwortlicher'), contact(),
    hn('Grundsatz'), p('FingerNote speichert deine Notizen, Bücher, Pläne, Aufnahmen und Einstellungen ausschließlich lokal auf deinem Gerät (Browser-Speicher: IndexedDB und localStorage). Es gibt keine Werbung, kein Tracking, keine Analyse-Werkzeuge und keine Cookies von Drittanbietern. Schriftarten und Programmteile werden nicht von fremden Servern geladen.'),
    hn('Bereitstellung der App (Hosting)'), p('Die App wird über GitHub Pages (GitHub Inc., USA) ausgeliefert. Beim Aufruf verarbeitet GitHub technisch notwendige Daten (z. B. IP-Adresse, Zeitpunkt, angefragte Datei) in Server-Protokollen. Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO (sichere und stabile Bereitstellung). Details: ', a('https://docs.github.com/de/site-policy/privacy-policies/github-general-privacy-statement', 'Datenschutzerklärung von GitHub'), '.'),
    hn('Konto in der App'), p('Name und Passwort eines FingerNote-Kontos bleiben auf dem Gerät. Das Passwort wird nur als Hash (PBKDF2) gespeichert. Es findet keine Übertragung an uns statt.'),
    [hn('Google-Konto und Google Drive (freiwillig)'),
      p('Wenn du dein Konto mit Google verknüpfst oder „Mit Google anmelden“ nutzt, wirst du zu Google (Google Ireland Ltd., Gordon House, Barrow Street, Dublin 4, Irland) weitergeleitet. FingerNote erhält dabei deinen Namen, deine E-Mail-Adresse, eine Google-Kennung und einen zeitlich begrenzten Zugriffsschlüssel. Mit deiner Erlaubnis legt FingerNote in deiner Google Drive den Ordner „FingerNote“ an und speichert dort deine Sicherung. FingerNote sieht in deiner Drive nur Dateien, die es selbst angelegt hat (Berechtigung „drive.file“).'),
      p('Die Daten werden direkt zwischen deinem Gerät und Google ausgetauscht – nicht über Server von uns. Rechtsgrundlage: deine Einwilligung (Art. 6 Abs. 1 lit. a DSGVO), die du jederzeit unter Einstellungen → Google-Konto → „Verknüpfung lösen“ sowie in deinem Google-Konto (', a('https://myaccount.google.com/permissions', 'Drittanbieter-Zugriff'), ') widerrufen kannst. Google kann Daten auch in den USA verarbeiten; Google ist nach dem EU-US Data Privacy Framework zertifiziert. Datenschutzerklärung von Google: ', a('https://policies.google.com/privacy?hl=de'), '.')],
    (FIREBASE.dbUrl || (localStorage.getItem('fingernote.firebase') || '').includes('dbUrl')) ? [hn('Freunde & Status (freiwillig)'),
      p('Nur wenn du die Funktion „Freunde“ einschaltest: Über Google Firebase (Google Ireland Ltd.) werden dein Name, deine E-Mail-Adresse, deine Freundesliste, Freundschaftsanfragen, Anstupser sowie – solange du online bist und „Status zeigen“ aktiv ist – der Name des gerade geöffneten Buchs und ob du gerade schreibst, gespeichert. Den Status sehen nur Personen, deren Freundschaftsanfrage du angenommen hast. Wenn du ein Buch teilst (beim Anstupsen oder über „Buch senden“), wird eine Kopie des Buchs dort zwischengespeichert, bis der Empfänger sie übernimmt; nicht abgeholte Freigaben löscht FingerNote nach 7 Tagen. Rechtsgrundlage: Einwilligung (Art. 6 Abs. 1 lit. a DSGVO), die du jederzeit widerrufen kannst: Freunde → „Meine Daten löschen“ entfernt die Angaben. Firebase-Datenschutz: ', a('https://firebase.google.com/support/privacy'), '.')] : null,
    hn('OneNote-Import (freiwillig)'), p('Nur wenn du „Aus OneNote importieren“ wählst, wirst du zu Microsoft (Microsoft Ireland Operations Ltd.) weitergeleitet und FingerNote liest mit deiner Erlaubnis deine OneNote-Notizbücher direkt aus deinem Microsoft-Konto. Rechtsgrundlage: Einwilligung (Art. 6 Abs. 1 lit. a DSGVO).'),
    hn('Mikrofon und Kamera'), p('Audioaufnahmen und Fotos entstehen nur, wenn du sie selbst startest, und bleiben auf dem Gerät.'),
    hn('Deine Rechte'), p('Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit sowie Widerspruch und Widerruf erteilter Einwilligungen (Art. 15–21 DSGVO) und das Recht auf Beschwerde bei einer Datenschutz-Aufsichtsbehörde. Lokale Daten löschst du selbst über „Konto löschen“ oder das Entfernen der App bzw. der Website-Daten.'),
    hn('Stand'), p(`Version ${APP_VERSION}.`));
}

function licenses() {
  return el('div', { class: 'legal' },
    p('FingerNote ist ein eigenständiges Werk. Es enthält folgende Fremdbestandteile:'),
    h('PDF.js (Mozilla)'), p('Anzeigen und Importieren von PDF-Dateien. Lizenz: Apache License 2.0 – ', a('https://www.apache.org/licenses/LICENSE-2.0'), '. Lizenztext: lib/pdfjs-LICENSE.txt.'),
    h('three.js inkl. OrbitControls'), p('3D-Darstellung von Schaltschrank und Anlage. © 2010–2025 three.js authors, MIT-Lizenz – lib/three.LICENSE.'),
    h('QElectroTech-Elementsammlung'), p('Die Schaltzeichen der „Erweiterten Bibliothek“ stammen aus der Elementsammlung von QElectroTech (© QElectroTech-Team, ', a('https://qelectrotech.org'), ') und stehen unter der Lizenz Creative Commons Namensnennung 3.0 (', a('https://creativecommons.org/licenses/by/3.0/deed.de', 'CC BY 3.0'), '). Änderungen: in das FingerNote-Format umgerechnet (Maßstab, Raster), Namen übersetzt bzw. vereinheitlicht. Lizenztext: lib/qet/LICENSE.txt.'),
    h('Eigene Bestandteile'), p('Programmcode, Symbole (Icons), Logo, Vorlagen, Schaltzeichen der Grundbibliothek, Texte und Beispiele sind eigene Arbeit. Es werden keine fremden Schriftarten, Bilder, Töne oder Musik verwendet. Die App spielt keine Musik ab – Audio entsteht nur durch eigene Aufnahmen.'),
    h('Normen'), p('Verweise wie „DIN EN 60617“ oder „IEC 61131-3“ nennen nur die Norm, nach der ein Zeichen bzw. Baustein gestaltet ist. Normtexte werden nicht wiedergegeben; verbindlich ist allein die Originalnorm (Bezug über DIN Media / VDE Verlag).'));
}

function notes() {
  return el('div', { class: 'legal' },
    h('Kein Ersatz für Fachplanung'), p('Stromlaufpläne, Simulation, Berechnungen (z. B. Erwärmung, Leitungen), Prüfhinweise und das Quiz dienen dem Lernen und der Dokumentation. Sie ersetzen keine Planung, Prüfung oder Abnahme durch eine Elektrofachkraft nach den geltenden Normen und Vorschriften (u. a. DIN VDE 0100, DIN EN 60204-1, DGUV Vorschrift 3). Arbeiten an elektrischen Anlagen nur durch Elektrofachkräfte.'),
    h('Marken'), p('GoodNotes, OneNote, Microsoft, Google, Google Drive, Apple, Apple Pencil, iPad und iCloud sind Marken ihrer jeweiligen Inhaber. Sie werden nur genannt, um Import- und Anmeldewege zu beschreiben. FingerNote steht in keiner Verbindung zu diesen Unternehmen und wird von ihnen weder unterstützt noch geprüft.'),
    h('Gewährleistung'), p('Die App wird kostenlos und ohne Gewähr bereitgestellt. Bitte sichere wichtige Notizen regelmäßig (Einstellungen → Sicherung).'));
}

/** Dialog „Rechtliches“ (auch vor der Anmeldung aufrufbar). */
export function showLegal(tab = 'privacy') {
  const pages = { imprint: ['Impressum', imprint], privacy: ['Datenschutz', privacy], licenses: ['Lizenzen', licenses], notes: ['Hinweise', notes] };
  const body = el('div', { class: 'legal-wrap' });
  const show = (k) => { body.replaceChildren(pages[k][1]()); body.scrollTop = 0; };
  const seg = segmented(Object.entries(pages).map(([k, v]) => [k, v[0]]), tab, show);
  show(tab);
  return dialog({ title: 'Rechtliches', wide: true, cls: 'legal-dlg', body: el('div', null, seg, body), buttons: [{ label: 'Schließen', value: true, primary: true }] });
}
