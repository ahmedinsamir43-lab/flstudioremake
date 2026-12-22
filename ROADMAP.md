# Roadmap

Jede Phase endet mit einer App, die startet, getestet ist und sich benutzen lässt. Eine neue Phase beginnt erst, wenn die Tests der vorigen bestehen.

| Phase | Inhalt | Stand |
| --- | --- | --- |
| 1 | Fundament: Dashboard, Projekte, Arbeitsbereich, Engine, Speichern | **fertig** |
| 2 | Beatmaker: Rolls, feinere Raster, Spurverwaltung, Kits | **fertig** |
| 3 | Piano Roll, Synthesizer, Akkordhilfe, MIDI | **fertig** |
| 4 | Sound Library mit eigenen Samples, Sample-Editor, 808 | **fertig** |
| 5 | Arrangement und Song-Modus | **fertig** |
| 6 | Mixer, Effekte, Automation | **fertig** |
| 7 | Export: WAV, MP3, MIDI, Stems | **fertig** |
| 8 | Werkzeuge nach Regeln und die Schnittstelle für einen Assistenten | **fertig** |

## Phase 1: Fundament (fertig)

- [x] Architektur, Datenmodell, Designkonzept
- [x] Dashboard: neues Projekt aus 10 Vorlagen oder leer, Projekt öffnen, zuletzt benutzte Projekte, zwei Demos, Library, Einstellungen
- [x] Projektangaben: Name, Tempo, Taktart, Tonart, Erstellungsdatum
- [x] Autosave, Wiederherstellung nach Neuladen, Projektdateien
- [x] Arbeitsbereich mit Library links, Editor in der Mitte, Transport oben
- [x] Engine: Uhr, Kanäle, Limiter, Offline-Rendering
- [x] Transport: Abspielen, Pause, Stopp, Loop, Metronom, Tempo mit Tap, Swing, Position, Master
- [x] Rückgängig und Wiederholen

Eine Beatmaking-Fläche ohne Funktion wäre eine Attrappe. Deshalb ist aus den Phasen 2 und 4 schon vorgezogen:

- [x] Step Sequencer mit 16, 32 und 64 Schritten, Anschlagstärke, Akzenten, Mute, Solo, Lautstärke, Panorama
- [x] Tonhöhe je Schritt für 808, Bass und melodische Sounds, an die Tonart gebunden
- [x] Mehrere Patterns, duplizieren, umbenennen, löschen
- [x] Aufnahme über die Tastatur, auf 16tel quantisiert
- [x] Library mit 51 eigenen Sounds, Suche, Vorhören, Favoriten, Drag-and-drop

## Phase 2: Beatmaker (fertig)

- [x] Rolls je Schritt (2-, 3- und 4-fach) für Trap-Hi-Hats
- [x] Raster in 32teln und Triolen, je Spur einstellbar
- [x] Wahrscheinlichkeit und kleine Zeitverschiebung je Schritt
- [x] Quantisieren je Spur, Aufnahme wahlweise auf dem Raster oder wie gespielt
- [x] Spuren sortieren, duplizieren, Choke-Gruppen in der Oberfläche einstellen
- [x] Muster kopieren und einfügen, auch zwischen Patterns
- [x] Eigene Drum-Kits speichern, dazu elf fertige Kits
- [x] Test in Firefox (153) und WebKitGTK (2.52)
- [ ] Test in Safari auf einem Mac. Dafür braucht es ein Gerät, WebKitGTK ist nur ein Verwandter

Ob ein Beat mit Rolls und Zufall nach dem Neuladen gleich klingt, prüft ein eigener Test am gerenderten Ton.

## Phase 3: Piano Roll (fertig)

- [x] Editor als zweite Ansicht in `views.ts`, auf Canvas gezeichnet, bearbeitet dieselben Noten
- [x] Setzen, verschieben, Länge ändern, Mehrfachauswahl, Kopieren, Quantisieren, Zoom, Anschlagstärke, auch ganz ohne Maus
- [x] Tonart hervorheben, Noten in der Tonart halten, Akkorde setzen, Geisternoten anderer Spuren
- [x] Tonart wechseln: das ganze Stück wandert mit, auch zwischen Dur und Moll
- [x] Akkordhilfe: Akkorde der Tonart, Vorschlag für den nächsten, fertige Akkordfolgen
- [x] Synthesizer: zwei Oszillatoren, Rauschen, Unison, Filter, Hüllkurve, LFO, Glide, 17 Klänge
- [x] Sampler beachtet auf Wunsch die Notenlänge
- [x] MIDI-Keyboards über Web MIDI und Buchstabentastatur, Aufnahme mit Anschlagstärke und Länge
- [x] Noten und Akkorde ohne laufenden Beat Schritt für Schritt eintippen, Klavier unter den Noten, Übersicht aller Tasten
- [x] MIDI-Dateien importieren und exportieren
- [x] 39 Instrumente: Gitarren, Klaviere, Streicher, Bläser, Mallets, Harfen, Orgeln, Chöre, Bässe
- [x] Akkorde anschlagen wie auf der Gitarre
- [x] MIDI-Import und -Export kennen die Instrumente
- [x] Eigene Farbe je Spur, neue Kopfleiste mit Transport und Ausgang
- [ ] Test mit einem echten MIDI-Keyboard. Geprüft ist bisher mit nachgestellten MIDI-Nachrichten

## Phase 4: Sound Library (fertig)

- [x] Import per Drag-and-drop oder Dateidialog, einzelne Dateien und ganze Ordner, gespeichert in IndexedDB
- [x] Automatisch einsortiert: Art, Tonart und Tempo aus dem Namen, Grundton aus dem Klang
- [x] Samples mit in die Projektdatei, auch in eigenen Kits
- [x] Filter nach Tonart, Tempo und Charakter, eigene Tags
- [x] Sample-Editor: Start, Ende, Loop, Fades, umkehren, normalisieren
- [x] Sampler mit Hüllkurve, Gain und Glide
- [x] 808-Instrument mit eigener Oberfläche: Punch, Klick, Verzerrung, Glide, Hüllkurve, fünf Klänge
- [x] Lizenzfeld je Sample. Fremde Samples liefert BEATFORGE nicht mit
- [ ] Time-Stretching, damit Loops und Audio-Clips dem Projekttempo folgen. Bis dahin helfen Tune und passendes Tempo

## Phase 5: Arrangement (fertig)

- [x] Zeilen mit Pattern- und Audio-Clips: platzieren, verschieben, kopieren, verlängern, schneiden, einblenden
- [x] Drag-and-drop für Patterns, Sounds aus der Bibliothek und Audiodateien
- [x] Song-Modus im Transport, Loop-Bereich, Springen während der Wiedergabe
- [x] Abschnitte wie Intro, Verse, Chorus als farbige Bereiche, samt Inhalt zu verdoppeln und herauszuschneiden
- [x] Zeilen mit Name, Mute, Solo, farbige Gruppen zum Einklappen
- [x] Zoom, Scrollen, Mitlaufen, alles auch mit der Tastatur
- [x] Offline-Rendering ganzer Songs in Stücken, damit lange Songs den Speicher nicht füllen
- [x] Beide Demos sind fertige Songs

Automation ist nach Phase 6 gewandert, denn die meisten Regler, die sie fährt, sind erst mit den Effekten entstanden.

## Phase 6: Mixer (fertig)

- [x] Mixeransicht mit Kanälen, Gruppen und Rückwegen: Fader, Panorama, Mute, Solo, Pegel, Sends, Ausgang
- [x] Effekte: Equalizer, Kompressor, Reverb, Delay, Chorus, Distortion, Filter, Limiter, Stereobreite
- [x] Sidechain: Der Kompressor hört auf Wunsch auf einen anderen Kanal, zum Beispiel auf die Kick
- [x] Presets je Effekt, und zu jedem Effekt ein Bild davon, was er gerade tut
- [x] Mehrere Spuren können sich einen Kanal teilen
- [x] Audio-Clips laufen über einen eigenen Kanal je Zeile
- [x] Laufzeitausgleich, damit Effekte mit Vorausschau nichts verschieben
- [x] Automation als Clips für Lautstärke, Panorama, Sends und jeden stufenlosen Effektregler

## Phase 7: Export (fertig)

- [x] WAV in 16, 24 und 32 Bit mit 44,1, 48 und 96 kHz
- [x] Song, Loop-Bereich oder Pattern, ausklingend, auf den Takt genau oder als nahtloser Loop
- [x] Stems: eine Datei je Kanal in einem ZIP, die zusammen wieder den Mix ergeben
- [x] MIDI-Export des ganzen Songs
- [x] MP3 über LAME in WebAssembly, erst geladen, wenn jemand es braucht. Lizenz geprüft und beigelegt
- [x] Fortschritt, Abbrechen, Wellenform und Spitzenpegel des Ergebnisses
- [x] Tests, die exportierte Dateien wieder einlesen und vergleichen

## Phase 8: Werkzeuge und Schnittstelle für einen Assistenten (fertig)

- [x] Befehle als geprüfte JSON-Schnittstelle, mit Fehlermeldungen, aus denen ein Modell sich korrigieren kann
- [x] Beschreibung des Projekts, die ein Sprachmodell lesen und Note für Note zurückschicken kann
- [x] Aufgaben für Beat, Melodie, Drums und Arrangement, jede mit eigenen erlaubten Befehlen
- [x] Regelbasierte Werkzeuge, die auch so benannt sind: Fill, Variation, Humanize, Bassline
- [x] Vorschläge anhören, vergleichen, annehmen oder verwerfen, ein Schritt im Verlauf

Ein Sprachmodell ist **nicht** angebunden, und in der App gibt es keinen KI-Knopf. Dafür fehlt ein eigener Server, der den Schlüssel verwahrt, denn GitHub Pages liefert nur Dateien aus.

## Danach

- Ein Sprachmodell an die Schnittstelle aus Phase 8 anschließen (siehe [ARCHITECTURE.md](ARCHITECTURE.md#werkzeuge-und-assistent))
- Desktop-Version (Empfehlung und Gründe in [ARCHITECTURE.md](ARCHITECTURE.md#desktop))
- Cloud-Sync mit Konto
