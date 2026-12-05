# FingerNote 2.2

Handschriftliche Notizen auf dem iPad – mit dem **Finger** oder dem **Apple Pencil**.
Schlicht, modern, offline. Kein Abo, keine Werbung.

## Installation auf dem iPad
1. **https://maximal-ctrl.github.io/fingernote/** in **Safari** öffnen.
2. **Teilen → Zum Home-Bildschirm → Hinzufügen**.
3. Beim ersten Start **Konto erstellen**: Name und eigenes Passwort wählen, dazu den **Anmeldecode `1111`**.
   Danach meldest du dich nur noch mit **Name + Passwort** an.

## Funktionen
- **Konten:** Anmelden mit Name + Passwort; neue Konten nur mit dem zentralen Anmeldecode (`js/config.js`, `REGISTER_CODE`).
  Mehrere Personen pro Gerät, jede mit eigenen Büchern. Optional mit Google-Konto verknüpfbar – dann auf jedem Gerät per „Mit Google anmelden“ abrufbar.
- **Meine Welt:** alle Ordner und Bücher als Netzwerk rund um dich – antippen, bewegen, zoomen
- **Ordner** (beliebig verschachtelt) und **Bücher** – wahlweise **mit Seiten** oder als **unendliche Leinwand**
- **Papiervorlagen:** Blanko, Liniert, Kariert, Punktiert, Cornell, Notenpapier, **Liniert/Kariert mit Rand**
  (Schulheft), **Millimeterpapier**, **Isometrisch**, **Aufgabenliste**, **Wochenplaner**; Papier Weiß, Creme, Grau,
  Grün, Blau, Dunkel
- **Schaltzeichen-Training** (⋯ im Buch und im Plan): 10 Fragen, Symbol erkennen, Rückmeldung mit Kennbuchstabe
  und DIN-EN-60617-Nummer, Fehler zum Wiederholen, Bestwert
- **Elektro-Rechner** (im Buch und im Plan unter ⋯): Ohmsches Gesetz & Leistung, Drehstrom/Motor (Ströme, P/Q/S,
  Motorschutz-Einstellung), Spannungsfall mit nötigem Querschnitt, Strombelastbarkeit nach DIN VDE 0298-4 mit
  Temperatur- und Häufungsfaktor (I_b ≤ I_n ≤ I_z), Widerstände Reihe/Parallel, Blindleistungskompensation,
  **Prüfung nach DIN VDE 0100-600** (Schleifenimpedanz mit 2/3-Regel, R_iso, RCD-Auslösezeit, Berührungsspannung) –
  Ergebnis mit einem Tipp ins Notizbuch
- **Eigene Seitenvorlage:** Seitenmenü → „Als Vorlage für neue Seiten“ – jede neue Seite im Buch übernimmt Inhalt,
  Papier und Format dieser Seite (z. B. Prüfprotokoll-Raster, Planer, Wochenbericht)
- **Schreiblupe** (⋯ → Schreiblupe): großes Schreibfeld unten, ein Rahmen zeigt den Bereich auf der Seite; rückt am
  rechten Rand automatisch weiter, ◀ ▶ ↵ ▲ ▼ und Zoom; Rahmen auf der Seite verschiebbar – ideal mit dem Finger
- **Haftnotizen** (⋯ → Haftnotiz): farbige Zettel mit Text – ideal auf der Leinwand zum Sammeln und Sortieren
- **Tabelle einfügen** (⋯ → Tabelle einfügen): Zeilen, Spalten, Zellengröße – als Linien genau auf dem Karo
- **Audioaufnahmen** im Buch (⋯ → Audioaufnahme starten): während der Aufnahme weiterschreiben; unter „Aufnahmen“
  abspielen, umbenennen, zur Seite springen, sichern/teilen, löschen – auch im Backup und in der Google-Drive-Sicherung
- **Schaltzeichen im Notizbuch:** Menü „⋯ → Schaltzeichen einfügen“ – alle Symbole des Stromlaufplans und die
  über 8000 Zeichen der erweiterten Bibliothek als bearbeitbare Striche, Anschlüsse genau auf dem 5-mm-Karo
- **Kapitel** in jedem Buch (wie Abschnitte in OneNote), Seiten zwischen Kapiteln verschiebbar
- **Stromlaufplan-Editor** (neue Buchart): Symbole nach IEC 60617 (Kontakte, Taster, Schütze, Zeitrelais,
  Sicherungen, Motoren, Leuchten, Halbleiter, Quellen …), Blätter A4/A3 mit Spalten und Schriftfeld,
  Verdrahtung im 5-mm-Raster (antippen oder mit dem Stift ziehen), Leitungen bleiben beim Verschieben verbunden,
  Verbindungspunkte nur an T-Abzweigen, **automatische BMK** (-K1, -S2 …), **Kontaktspiegel** und **Querverweise**
  (/Blatt.Spalte), Potentiale (L1, N, PE, +24V – auch über Blätter), **Planprüfung** (u. a. Überlastrelais ohne
  Öffner 95-96, Spule ohne Kontakte, Kennbuchstaben nach DIN EN 81346-2),
  Export als PDF, SVG, PNG, **Stückliste**, **Netzliste** und **Klemmenplan** (CSV); **Verbindungsnummern** an den
  Leitungen einblendbar (Mehr → Verbindungsnummern anzeigen); **BMK neu nummerieren** in Strompfad-Reihenfolge
  (Kontakte folgen ihrer Spule, Rückgängig über alle Blätter).
  Über 100 Symbole (Umfang wie im Fachkunde-Elektrotechnik-Buch), **eigene Bauteile** im Baukasten,
  Bauteile **sperren** (Schloss), **Lasso**, **Stift & Radierer** zum Hineinzeichnen, Kontaktnummern frei änderbar,
  Schriftfeld per Antippen bearbeiten, 2/3-Finger-Tippen = Rückgängig/Wiederholen
  **Bauteil-Editor** (Vollbild, wie in CAD-Programmen): Linie, Linienzug, Rechteck, Kreis, Bogen, Freihand, Text,
  Anschlusspunkte mit Bezeichnung, Radierer, Auswahl mit Griffen, Fangen an Raster und Endpunkten, Drehen/Spiegeln,
  Rückgängig – jedes vorhandene Bauteil lässt sich als Kopie komplett umzeichnen; Blattrahmen mit Spalten 1…n und Zeilen A…F
  **Siemens-SPS** im Stromlaufplan: LOGO! (24 V / 230 V, DM8, AM2), S7-1200 (CPU 1212C/1214C, SM 1221/1222/1231/1232),
  S7-1500 (CPU 1511, DI/DQ/AI-Baugruppen), SITOP, ET 200SP – mit normgerechten Anschlussnamen (I0.0, Q0.0, 1M, L+, M …)
- **Schaltschrank-Aufbauplan** (neue Buchart): Montageplatte, **Hutschiene TS35/TS15** (Schlitze nach Norm),
  **Kabelkanal** 25–80 mm, Geräte in echten Maßen (Maßstab 1:2/1:5/1:10), die auf der Hutschiene einrasten und
  sich lückenlos an Nachbarn anreihen: LS, FI, Schütze, Motorschutz, Netzteile, Klemmen, LOGO!, S7-1200/1500,
  ET 200SP, Raspberry Pi, Relaisplatine, Endhalter, Türbauteile … – **eigene Geräte** mit Breite/Höhe selbst anlegen
  **3D-Ansicht** des Schaltschranks: Gehäuse, Montageplatte, Hutschienen, Kanäle und Geräte in echten Maßen mit
  Verdrahtung – drehen, zoomen, Isometrie/Vorne/Oben/Seite, Kanaldeckel und Tür ein-/ausblenden.
  Realistische Gerätemodelle (Reiheneinbaugeräte mit Kipphebel, Schütze, Push-in-Klemmen, SPS mit LEDs, Switch,
  Sicherheitsrelais …), **Tür mit Bauteilen** (Taster, Leuchtmelder, Not-Halt, Hauptschalter, HMI) und Öffnungswinkel,
  **außen am Schrank**: CEE-/Schutzkontakt-Steckdosen, Industriesteckverbinder, Kabelverschraubungen, Lüfter, Signalsäule.
  **Verdrahtung aus dem Stromlaufplan** (gleiche BMK) über die Kabelkanäle geroutet – mit Kanalbelegung,
  Aderfarben nach DIN EN 60204-1, Biegeradius-Regler, Leitung antippen = von/nach/Länge, **Leitungsliste (CSV)**,
  Bemaßung der Montageplatte, Gehäusemaß und Geräteliste auf dem Blatt
  **Flächenwahl** (Knopf links in der Leiste): Montageplatte, Tür, Seitenwände links/rechts, Dach und Boden – jeweils
  **innen und außen** als eigenes Blatt in echten Maßen bestücken (auch mit Hutschienen und Kanälen); Gehäusemaße
  B × H × T einstellbar; in 3D sitzt alles an der richtigen Stelle, **Tür: aus / zu / offen** mit Öffnungswinkel
- **Anlagenplan (3D-Maschine)** (neue Buchart): Förderbänder (Rollen/Gurt/Kurve), Roboter, Maschinen, Stationen,
  Schaltschrank, Bedienpult, Schutzzaun/-tür, Lichtgitter, Lichtschranken, Abschieber, Paletten, Signalsäulen –
  in echten Maßen; **3D-Ansicht mit Simulation**: Teile laufen über die Bänder, der Roboter greift und legt in
  Stationen, fertige Teile landen auf der Palette; mit verknüpftem Stromlaufplan laufen Motoren nur, wenn ihr Schütz
  anzieht, Lichtschranken melden sich im Stromlaufplan, Taster im Bedienfeld, Schutztür öffnen stoppt die Anlage
- **FUP-Steuerung (Funktionsplan)** für die Anlage: Bausteine wie bei LOGO!/TIA – Eingänge (Bedienpult-Taster,
  Not-Halt, Lichtschranke, Endlagenschalter, induktiver Sensor, Schieber-/Bohrer-Endlagen, Teil am Bandende),
  UND/ODER/NICHT/XOR, SR/RS-Speicher, Flanken, TON/TOF/Impuls, Taktgeber, Zähler und Ausgänge (Band, Schieber,
  Bohrer, Hubtisch, Signalsäule, Zuführung) – per Ziehen verbinden, Live-Anzeige während der Simulation;
  neue Anlagenteile **Bohrstation**, **Endlagenschalter**, **induktiver Sensor**; Pult-Taster in 3D drückbar
- **Automatisch bestücken** (Aufbauplan → Mehr → „Geräte aus Stromlaufplan bestücken“): jedes BMK des verknüpften
  Stromlaufplans bekommt das passende Gerät (Schütz, Hilfsschütz, LS, FI, Motorschutz, LOGO!/S7, Netzteil, Klemmen …),
  sortiert auf Hutschienen (Einspeisung/Schutz → Steuerung → Klemmen); Taster, Not-Halt und Leuchtmelder kommen auf
  die Tür; leere Platten bekommen automatisch Kabelkanäle und Hutschienen; Klemmleisten mit Endhaltern und
  Abschlussplatte, PE-Klemmen grün-gelb und N-Klemmen blau (aus dem Potential im Stromlaufplan)
- **Simulation im 3D-Schaltschrank** (Stromlaufplan verknüpft → 3D → „Simulation ▶“): Taster, Not-Halt und Schalter
  an der Tür antippen, Leuchtmelder leuchten in ihrer Farbe, angezogene Schütze/Relais zeigen eine grüne Anzeige
- **Bohrplan & Bohrliste** für Tür und Wände (Mehr → Bohrplan einblenden): Mittelpunkte, Bohrungen (Ø 22,3 für
  Befehlsgeräte, M20/M25/M32 für Verschraubungen), Ausschnitte (Lüfter, HMI), nummeriert mit Bohrtabelle;
  „Bohrliste exportieren“ als CSV für die Werkstatt
- **Bauteile direkt in 3D setzen**: im Schaltschrank auf Montageplatte, Tür und alle Wände (innen/außen),
  in der Anlage auf den Hallenboden – antippen zum Drehen, Ändern oder Löschen
- **Ablaufsteuerung (Schrittkette)** im FUP: Initialschritt und Schritt (GRAFCET-Prinzip) – Vorlage „LOGO!: Schrittkette
  Zylinder“ mit Endschaltern und Magnetventilen, sofort simulierbar
- **FUP-Sprache erweitert**: NAND, NOR, Merker setzen/lesen, Kommentare, Rückwärts- und Vor-/Rückwärtszähler,
  speichernde Einschaltverzögerung, Treppenlicht (nachtriggerbar), Blinker; **Prüfen** findet offene Eingänge und
  doppelte Ausgänge; **Als Text (ST)** zeigt das Programm als Strukturierten Text nach IEC 61131-3
  **KOP** zeigt dasselbe Programm als Kontaktplan (Netzwerke mit Schließern/Öffnern, Spulen, Boxen für Zeiten/Zähler);
  **Testen ▶** lässt das Programm direkt im Editor laufen – Eingänge antippen, Ausgänge/Zeiten/Zähler live sehen
- **Schaltzeichen geprüft gegen DIN EN 60617** (Vergleich mit den Normelementen): Schütz-Hauptkontakte mit Halbkreis,
  Leistungs-/Motorschutzschalter mit × sowie thermischem und magnetischem Auslöser und Handantrieb, FI mit
  Summenstromwandler, Not-Halt mit Zwangsöffnung und Verrastung, Überspannungsableiter, Summer, Gong, Lüfter,
  Leuchtstoffleuchte, Stromstoßschalter, Positionsschalter (Dreieck am Schaltstück), Betätigung durch Drehen,
  Sanftanlasser (Anlasser mit Thyristoren), Bremse (Trapez), Klingel/Gong/Summer mit Anschlüssen am Sockel,
  Brückengleichrichter mit vier Dioden, Optokoppler mit Emitterpfeil; Installation: Türöffner, Lüfter,
  Wechselsprechstelle, Abzweigdose, Fernmeldedosen (TP/TV/LAN, 11-13-09), Näherungsschalter (Schließer mit
  Annäherungs-Raute, 07-20-02), Temperaturschalter (ϑ ohne Kasten); FUP-Speicher SR/RS mit S1/R1 (IEC 61131-3); Normnummer im Eigenschaften-Fenster. Kontaktnummern nach DIN EN 50005
  (Hilfskontakte 13-14/21-22, Zeitrelais 5-6/7-8, Überlastrelais 95-96/97-98, Hauptkontakte 1-2/3-4/5-6)
  – **Schaltzeichen-Legende** (Export → Legende): alle verwendeten Zeichen mit Benennung, Kennbuchstabe, Normnummer
- **Erwärmung im Schaltschrank** (Aufbauplan → Mehr → „Erwärmung berechnen“): Verlustleistung je Gerät (Richtwerte,
  änderbar), wirksame Oberfläche nach IEC/TR 60890 je Aufstellung, ΔT, Innentemperatur und nötige Kühlleistung
- **Klemmenplan als PDF** (Export → Klemmenplan): je Klemmleiste eine Tabelle mit Zielen innen/außen (BMK:Anschluss),
  Potential und Blatt – mehrseitig, A4 hoch; „PDF – Gesamtdoku“ fasst Blätter, Klemmenplan und Legende zusammen
- **Planprüfung** meldet zusätzlich: Motor ohne Überlastschutz im Hauptstromkreis, Wendeschaltung ohne gegenseitige
  Verriegelung (Öffner im Strompfad der jeweils anderen Spule), Stern-Dreieck ohne Verriegelung von Stern- und
  Dreieckschütz, Überlastrelais ohne 95-96, Spule ohne Kontakte
- **Simulation im Stromlaufplan**: Taster/Schalter antippen, Spulen ziehen an, Selbsthaltung/Verriegelung,
  Zeitrelais, Stromstoß- und Treppenlichtschalter, Leuchten leuchten, Motoren drehen, Strompfade farbig,
  Kurzschluss löst die Sicherung aus; **Stromfluss-Animation** zeigt, über welche Leitungen und Kontakte die
  eingeschalteten Verbraucher gespeist werden; Restzeit an Zeitrelais; **Drehrichtung** von Drehstrommotoren aus der
  Phasenfolge (Rechtslauf ↻ / Linkslauf ↺ – sichtbar bei der Wendeschaltung)
  – **Motor blockieren** (laufenden Motor antippen): nach 4 s löst das speisende Überlastrelais/der Motorschutzschalter aus
- **Schaltungsvorlagen** (Mehr → „Schaltungsvorlage einfügen“): Selbsthaltung, Tipp-/Dauerbetrieb, Wendeschaltung mit
  Verriegelung, Stern-Dreieck automatisch (Zeitrelais), Folgeschaltung, Treppenlicht, Stromstoß, Wechsel- und
  Kreuzschaltung, LOGO! mit fertigem FUP-Programm – fertig verdrahtet, sofort simulierbar, BMK werden automatisch
  fortlaufend nummeriert; neue Symbole **Wechselschalter** und **Kreuzschalter** für den Stromlaufplan
- **Fehlersuche-Übung in der Simulation:** „Fehlersuche → Zufälligen Fehler einbauen“ versteckt einen Fehler
  (Kontakt abgebrannt/verschweißt, Spule unterbrochen, Klemme lose, Sicherung durch, Verbraucher defekt,
  **Körperschluss** – beim Einschalten löst der FI bzw. das Überstrom-Schutzorgan davor aus);
  mit **Messen** (rote/schwarze Prüfspitze) die Spannung zwischen zwei Punkten prüfen (0/24/230/400 V) und dann
  das defekte Bauteil melden – mit Versuchszähler und Auflösung
- **SPS-Programm im Stromlaufplan**: LOGO!/S7 antippen → „Programm (FUP)“ – Eingänge/Ausgänge der Steuerung
  als Bausteine, läuft in der Simulation mit (LED-Anzeige an I/Q, RUN/STOP)
- **Erweiterte Bibliothek mit über 8000 Schaltzeichen** (allpolig, einpolig, EN 60617, Herstellerartikel von
  ABB, Siemens, Wago, Phoenix Contact, Schneider u. v. m., Pneumatik, Hydraulik, Logik, Energietechnik) –
  Suche direkt in der Bauteilliste oder im großen Bibliotheks-Fenster mit Ordnern, wird erst bei Bedarf geladen
  – Schließer, Öffner, Spulen/Relais, Taster, Not-Halt, Endschalter, Leuchten, Hupen, Sicherungen, Motoren,
  Heizungen, Ventile, Zeit- und Stromstoßrelais daraus laufen in der Simulation mit (▶-Zeichen, Filter „nur simulierbare“)
- **Antriebe & Sensoren**: Motor mit 6 Klemmen (Stern/Dreieck wird erkannt), Motor mit Bremse, Magnetventil,
  Pumpe, Lüfter, Frequenzumrichter, Sanftanlasser, 3-Leiter-Sensoren (PNP), Signalsäule – alle simulierbar
- **Installationsplan** (neue Buchart): Wände, Türen, Fenster, Installationssymbole nach DIN EN 60617-11
  (Steckdosen, Aus-/Serien-/Wechsel-/Kreuzschalter, Leuchten, Verteiler, Rauchmelder, LAN/TV/TAE …),
  Leitungen mit Aderzahl und Bezeichnung (z. B. NYM-J 3×1,5), Maßstab im Schriftfeld
  – **Material & Leitungslängen** (Export → Material …): Geräte gezählt, Leitungslängen je Typ aus dem Maßstab
  (+10 % Zuschlag), als CSV sicherbar
- **PDFs** als Buch importieren oder in ein Buch einfügen – jede Seite direkt beschreibbar
- **Import aus OneNote** (über das Microsoft-Konto): alle Notizbücher, Abschnittsgruppen und Abschnitte als
  Ordner und Bücher – mit Text (Überschriften, Listen, Checklisten, Tabellen), Bildern und Handschrift
- **Import aus GoodNotes & Co.:** PDF-Exporte, Bilder, ZIP-Archive (Ordnerstruktur bleibt erhalten) und
  .goodnotes-Dateien (enthaltene PDFs/Bilder)
- **Bilder** einfügen, **sperren**, **vor oder hinter den Text** legen
- Stift (druckempfindlich), Fineliner, Regenbogen, **Lieblingsstifte**, **Pipette**
- Textmarker unter der Schrift, **Stift kurz halten (1 s) → gerade Linie, gerader Linienzug oder Viereck** wie bei GoodNotes (Haltezeit einstellbar),
  **Formen-Werkzeug** mit Kreis, Ellipse, Dreieck, Raute, Fünf-/Sechseck, Stern, Pfeil, **Wegkritzeln zum Löschen**
- **Große Farbpalette** (über 100 Farben, zuletzt verwendet, Hex-Eingabe, Pipette)
- Radierer (ganz/teilweise/nur Textmarker, springt auf Wunsch zum Stift zurück)
- Lasso mit Filter (Schrift/Text/Bilder), Text mit Markdown und Checklisten, Lernband, Lineal, Laserpointer
- **Kariert/Punktiert: 2 Kästchen = 1 cm**, **Lineal mit cm-Skala**, die beim Zoomen zur Seite passt;
  roter Nullpunkt als Drehpunkt (↺/↻ 120° und 30°, rastet alle 15° ein, „⤳ Ende“) – ideal für
  Stern/Dreieck und Zeigerdiagramme; Linien rasten auf ganze mm und an Linienenden ein,
  die **Länge in cm** und der Winkel werden beim Zeichnen angezeigt
- **Messen** (Lineal-Leiste „📏 Messen“): Punkt A und B antippen oder ziehen → Abstand in cm, Winkel,
  waagerechter und senkrechter Anteil; „Enden: an“ rastet an Linienenden und Ecken ein
- **Eigene Winkel** am Lineal (∠ Winkel: absolut oder +/− weiterdrehen), **⌖ Einrasten**: Nullpunkt springt auf ein
  angetipptes Linienende (oder rastet beim Hinschieben ein) – von dort weiterzeichnen
- **⚡ Zeigerdiagramm** Drehstrom: Stern (mit **N-Leiterstrom**) oder Dreieck (Leiterströme aus Strangströmen),
  Strom und φ je Phase per Regler (induktiv/kapazitiv), Vorschau, Konstruktion, Einfügen als Zeichnung + Werte
- **Dunkle Seiten** im Dunkelmodus, Vollbild-Schreiben, Gesten (2/3 Finger tippen = Rückgängig/Wiederholen)
- **Menübaum** in der Seitenleiste: Ordner, Unterordner, Bücher, Kapitel und Seiten mit Titel oder Lesezeichen,
  aufklappbar (wird gemerkt), mit Bücherzahl, Suche im Baum, Schnell-„+“ an Ordnern, Umbenennen direkt im Baum (F2),
  Tastatur (↑ ↓ ← → Eingabe), **Ziehen & Ablegen** (lange drücken oder mit der Maus) von Baum-Einträgen und
  Bücher-Kacheln in Ordner, ziehbare Breite der Seitenleiste; auf schmalen Bildschirmen (iPad hochkant) als Schublade
- **Bücher-Wechsler im Editor** (Seitenleiste oben): zuletzt geöffnete Bücher, ganzer Baum und Suche – ohne Umweg über die Bibliothek
- **Seitentitel** (Seitenmenü → „Seitentitel …“, sonst automatisch die erste Textzeile) – erscheinen in der Seitenübersicht und im Menübaum
- **Google-Konto**: Mit Google anmelden, angemeldet bleiben, **automatische Sicherung in Google Drive**; Sicherung als Datei
- Export als PDF, Bild oder FingerNote-Datei

## Google-Konto einrichten (einmalig, kostenlos)
Optional lässt sich jedes FingerNote-Konto mit einem Google-Konto verknüpfen:
**„Mit Google anmelden“** auf dem Anmeldebildschirm, auf dem Gerät **angemeldet bleiben** und
**automatische Sicherung in Google Drive** (Ordner „FingerNote“). Auf einem neuen Gerät genügt
„Mit Google anmelden“ – FingerNote findet die Sicherung und holt Konto und Bücher zurück.
Gibt es für das Google-Konto noch kein FingerNote-Konto, wird eines angelegt (mit Anmeldecode).

Dafür braucht FingerNote einmalig eine eigene OAuth-Client-ID bei Google:

1. https://console.cloud.google.com öffnen → oben **Projekt erstellen** (Name z. B. `FingerNote`).
2. **APIs & Dienste → Bibliothek** → „Google Drive API“ suchen → **Aktivieren**.
3. **APIs & Dienste → OAuth-Zustimmungsbildschirm** (Google Auth Platform):
   App-Name `FingerNote`, Support-E-Mail, Zielgruppe **Extern**. Unter **Datenzugriff** die Bereiche
   `openid`, `…/auth/userinfo.email`, `…/auth/userinfo.profile` und `…/auth/drive.file` hinzufügen.
   Unter **Zielgruppe** die App **veröffentlichen** (sonst dürfen sich nur eingetragene Testnutzer anmelden).
   `drive.file` ist ein nicht-sensibler Bereich – FingerNote sieht nur Dateien, die es selbst angelegt hat.
4. **Clients → Client erstellen** → Typ **Webanwendung**
   - Autorisierte JavaScript-Quellen: `https://maximal-ctrl.github.io`
   - Autorisierte Weiterleitungs-URIs: `https://maximal-ctrl.github.io/fingernote/`
5. Die **Client-ID** (`…apps.googleusercontent.com`) in `js/config.js` bei `GOOGLE_CLIENT_ID`
   eintragen – dann erscheint „Mit Google anmelden“ auf allen Geräten. (Zum Ausprobieren kann sie auch
   in der App unter **Einstellungen → Google-Konto & Drive** eingetragen werden – gilt dann nur für dieses Gerät.)

Google gibt reinen Web-Apps einen Zugriff, der etwa eine Stunde gilt. Danach erneuert FingerNote ihn beim
nächsten Start still im Hintergrund (kurzer Sprung zu Google und zurück), oder du tippst unten links auf
„Tippen zum Sichern“. Die Anmeldung in FingerNote selbst bleibt auf dem Gerät bestehen, bis du dich abmeldest.

**OneNote-Import (optional, Microsoft):** braucht eine Microsoft-App-ID (Azure-Portal → App-Registrierungen,
Plattform „Single-Page-Anwendung“, Umleitungs-URI `https://maximal-ctrl.github.io/fingernote/`). Sie wird
beim ersten „Aus OneNote importieren“ abgefragt. Die frühere OneDrive-Sicherung gibt es nicht mehr.

## Freunde einrichten (optional, kostenlos)

Mit „Freunde“ (Reiter in der Seitenleiste) können sich Nutzer mit Google-Konto gegenseitig hinzufügen,
sehen, wer gerade in welchem Buch schreibt, sich anstupsen („Darf ich mitmachen?“) und Bücher als
Kopie teilen. Ohne Einrichtung bleibt der Reiter eine Info-Seite.

1. [console.firebase.google.com](https://console.firebase.google.com) → **dasselbe Google-Cloud-Projekt** wählen,
   in dem die Google-OAuth-Client-ID liegt (sonst nimmt Firebase die Google-Anmeldung nicht an).
2. **Authentication** → Anmeldemethode → **Google** aktivieren. Unter *Einstellungen → Autorisierte Domains*
   `<name>.github.io` eintragen.
3. **Realtime Database** anlegen (Standort z. B. `europe-west1`), dann unter **Regeln** einfügen:

```json
{
  "rules": {
    "profiles": { "$uid": { ".read": "auth != null", ".write": "auth != null && auth.uid === $uid" } },
    "emails": { "$k": { ".read": "auth != null",
      ".write": "auth != null && auth.token.email_verified === true && $k === auth.token.email.toLowerCase().replace('.', ',') && (!newData.exists() || newData.val() === auth.uid)" } },
    "friends": { "$uid": { ".read": "auth != null && auth.uid === $uid", "$f": { ".write": "auth != null && auth.uid === $uid" } } },
    "requests": { "$to": { ".read": "auth != null && auth.uid === $to", "$from": { ".write": "auth != null && (auth.uid === $from || auth.uid === $to)" } } },
    "accepted": { "$uid": { ".read": "auth != null && auth.uid === $uid", "$f": {
      ".write": "auth != null && (auth.uid === $uid || (auth.uid === $f && root.child('requests').child($f).child($uid).exists()))" } } },
    "presence": { "$uid": {
      ".read": "auth != null && (auth.uid === $uid || root.child('friends').child($uid).child(auth.uid).exists())",
      ".write": "auth != null && auth.uid === $uid" } },
    "pokes": { "$to": { ".read": "auth != null && auth.uid === $to", "$id": {
      ".write": "auth != null && (auth.uid === $to || (!data.exists() && newData.child('from').val() === auth.uid && root.child('friends').child($to).child(auth.uid).exists()))" } } },
    "answers": { "$to": { ".read": "auth != null && auth.uid === $to", "$id": {
      ".write": "auth != null && (auth.uid === $to || (!data.exists() && newData.child('from').val() === auth.uid && root.child('friends').child($to).child(auth.uid).exists()))" } } },
    "shares": { "$id": {
      ".read": "auth != null && (data.child('owner').val() === auth.uid || data.child('to').val() === auth.uid)",
      ".write": "auth != null && ((!data.exists() && newData.child('owner').val() === auth.uid && root.child('friends').child(newData.child('to').val()).child(auth.uid).exists()) || (data.exists() && !newData.exists() && (data.child('owner').val() === auth.uid || data.child('to').val() === auth.uid)))" } }
  }
}
```

4. *Projekteinstellungen → Allgemein*: **Web-API-Schlüssel** und die **Datenbank-URL**
   (`https://…firebasedatabase.app` oder `https://….firebaseio.com`) in `js/config.js` bei `FIREBASE` eintragen
   (oder zum Ausprobieren in der App unter „Freunde“).

So funktioniert es: Den Status („schreibt gerade in …“) sehen nur angenommene Freunde, er lässt sich mit
„Status zeigen“ abschalten. Anstupsen fragt den Freund, ob du bei seinem geöffneten Buch mitmachen darfst –
stimmt er zu, bekommst du eine **Kopie**; schickst du sie über „Buch senden“ zurück, ersetzt sie seine Fassung
(abwechselnd arbeiten, kein gleichzeitiges Live-Bearbeiten). „Meine Daten löschen“ entfernt alles beim Dienst.

## Vor einer Veröffentlichung (Rechtliches)
- In `js/config.js` bei `LEGAL` Name, Anschrift und E-Mail eintragen → erscheinen in der App unter
  **Einstellungen → Hilfe & Rechtliches** und auf dem Anmeldebildschirm (Impressum nach § 5 DDG,
  Datenschutzerklärung nach Art. 13 DSGVO).
- Fremdbestandteile und Lizenzen: PDF.js (Apache 2.0), three.js (MIT), QElectroTech-Elementsammlung
  (CC BY 3.0, Namensnennung in der App). Keine fremden Schriftarten, Bilder, Töne oder Musik –
  daher keine GEMA-pflichtigen Inhalte.
- Markennamen (GoodNotes, OneNote, Google, Apple …) werden nur beschreibend genannt; Hinweis in der App.
- Den Namen „FingerNote“ vor einer kommerziellen Nutzung im DPMA-/EUIPO-Register prüfen.

## Datenschutz
Alle Notizen liegen im App-Speicher des Geräts (pro Konto getrennt) und – wenn verbunden – in deiner
eigenen Google Drive. Passwörter werden nur als Hash gespeichert (PBKDF2). Passwort und Anmeldecode schützen den Zugang in der App;
die Daten selbst sind nicht verschlüsselt. Der Anmeldecode steht im öffentlichen Quelltext.

## Aktualisieren
Neue Version hochladen und in `sw.js` die `VERSION` erhöhen (siehe `CLAUDE.md`).

## Technik
Reines HTML/CSS/JavaScript ohne Build-Schritt. PDF-Import über [pdf.js](https://mozilla.github.io/pdf.js/)
(Apache-2.0, im Ordner `lib/`). Einige Symbolformen sind an [Lucide](https://lucide.dev) angelehnt (ISC).

## Lizenzhinweis Schaltzeichen

Die Schaltzeichen der *erweiterten Bibliothek* (`lib/qet/`) stammen aus der Elementsammlung von
[QElectroTech](https://qelectrotech.org) (© QElectroTech-Team) und stehen unter der Lizenz
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Sie wurden mit `tools/qetconv.py` in das
FingerNote-Format umgerechnet (Maßstab, Raster, Namen). Lizenztext: `lib/qet/LICENSE.txt`.
