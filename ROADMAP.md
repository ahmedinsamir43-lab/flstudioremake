# Roadmap

Jede Phase endet mit einer App, die startet, getestet ist und sich benutzen lässt. Eine neue Phase beginnt erst, wenn die Tests der vorigen bestehen.

| Phase | Inhalt | Stand |
| --- | --- | --- |
| 1 | Fundament: Dashboard, Projekte, Arbeitsbereich, Engine, Speichern | **fertig** |
| 2 | Beatmaker: Rolls, feinere Raster, Spurverwaltung, Kits | **fertig** |
| 3 | Piano Roll, Melodie-Instrumente, MIDI-Eingabe | als Nächstes |
| 4 | Sound Library mit eigenen Samples | geplant |
| 5 | Arrangement und Song-Modus | geplant |
| 6 | Mixer und Effekte | geplant |
| 7 | Export: WAV, MP3, MIDI, Stems | geplant |
| 8 | Assistent | geplant |

## Phase 1: Fundament (fertig)

- [x] Architektur, Datenmodell, Designkonzept
- [x] Dashboard: neues Projekt aus 10 Vorlagen oder leer, Projekt öffnen, zuletzt benutzte Projekte, zwei Demos, Library, Einstellungen
- [x] Projektangaben: Name, Tempo, Taktart, Tonart, Erstellungsdatum
- [x] Autosave, Wiederherstellung nach Neuladen, Projektdateien
- [x] Arbeitsbereich mit Library links, Editor in der Mitte, Transport unten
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

## Phase 3: Piano Roll

- [ ] Editor als zweite Ansicht in `views.ts`, auf Canvas gezeichnet, bearbeitet dieselben Noten
- [ ] Setzen, verschieben, Länge ändern, Mehrfachauswahl, Kopieren, Quantisieren, Zoom
- [ ] Tonart hervorheben, Akkorde setzen, Geisternoten anderer Spuren
- [ ] Synthesizer-Instrument mit Hüllkurve und Filter, Sampler beachtet Notenlängen
- [ ] MIDI-Keyboards über Web MIDI, Aufnahme mit Anschlagstärke

## Phase 4: Sound Library

- [ ] Import per Drag-and-drop (WAV, MP3, OGG, FLAC), gespeichert in IndexedDB
- [ ] Samples mit in die Projektdatei
- [ ] Filter nach Tonart, Tempo und Charakter, eigene Tags
- [ ] Sample-Editor: Start, Ende, Fades, umkehren, normalisieren
- [ ] Sound Packs mit Lizenzangabe. Fremde Samples nur mit geklärter Lizenz

## Phase 5: Arrangement

- [ ] Timeline mit Pattern- und Audio-Clips, verschieben, schneiden, loopen
- [ ] Song-Modus im Transport
- [ ] Abschnitte wie Intro, Verse, Hook als Marker
- [ ] Automation für Lautstärke, Panorama und später Effekte

## Phase 6: Mixer

- [ ] Mixeransicht mit Kanälen, Gruppen, Sends
- [ ] Effekte: EQ, Kompressor, Reverb, Delay, Chorus, Distortion, Filter, Limiter
- [ ] Sidechain für Kick und 808
- [ ] Presets je Effekt

## Phase 7: Export

- [ ] WAV in 16, 24 und 32 Bit über das vorhandene Offline-Rendering
- [ ] Stems, ein File pro Spur
- [ ] MIDI-Export
- [ ] MP3 über einen Encoder in WebAssembly. Lizenz vorher prüfen
- [ ] Tests, die exportierte Dateien wieder einlesen und vergleichen

## Phase 8: Assistent

- [ ] Befehle aus `core/commands.ts` als geprüfte JSON-Schnittstelle
- [ ] Regelbasierte Werkzeuge, die auch so benannt sind: Fill, Variation, Humanize, Basslinie zur Tonart
- [ ] Anbindung eines Sprachmodells über einen eigenen Server, damit kein Schlüssel im Browser liegt
- [ ] Vorschläge anhören, annehmen oder verwerfen, ein Schritt im Verlauf

Bis zur echten Anbindung erscheint in der App kein KI-Knopf.

## Danach

- Desktop-Version (Empfehlung und Gründe in [ARCHITECTURE.md](ARCHITECTURE.md#desktop))
- Cloud-Sync mit Konto
