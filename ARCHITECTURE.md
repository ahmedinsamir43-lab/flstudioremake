# Architektur

Dieses Dokument beschreibt, wie BEATFORGE aufgebaut ist und warum. Wer eine Entscheidung ändert, ändert auch den Eintrag hier.

## Schichten

```
app        verdrahtet alles: Services, Aktionen, Routing, Tastatur
features   Bildschirme und Editoren (React)
ui         Bausteine ohne Fachwissen: Knob, Button, Menu, Dialog
state      Zustand der App: Projekt mit Verlauf, Einstellungen, Autosave
─────────────────────────────────────────────────────────────
audio      Wiedergabe: Uhr, Graph, Limiter, Offline-Rendering
library    Sounds: Katalog, Suche, Klangerzeugung aus Code
storage    IndexedDB und Projektdateien
─────────────────────────────────────────────────────────────
core       Datenmodell, Befehle, Timing, Harmonielehre. Reines TypeScript
```

Abhängigkeiten zeigen nur nach unten. `core` kennt weder React noch Web Audio. `audio`, `library` und `storage` kennen weder React noch die Stores. ESLint bricht ab, wenn jemand dagegen verstößt (`eslint.config.js`).

Zusammengesteckt wird an genau einer Stelle, in `src/app/services.ts`. Dort bekommt die Engine jeden neuen Projektstand, und dort entsteht das Projektarchiv.

## Datenmodell

Ein Projekt ist ein JSON-Dokument, definiert als Zod-Schema in `src/core/schema.ts`. Dieselbe Definition liefert die TypeScript-Typen und prüft Dateien beim Öffnen.

```
Project   schemaVersion, name, bpm, timeSignature, key, swing, master
├── tracks[]    instrument { soundId, tune, length, mono }
│               channel    { gainDb, pan, mute, solo }
│               chokeGroup
└── patterns[]  bars, lanes { trackId → Note[] }, divisions { trackId → Raster }

Note      start, duration, pitch (MIDI), velocity (1 bis 127),
          repeat (Schläge im Roll), chance (Prozent)
```

**Eine Note ist eine Note.** Der Step Sequencer speichert keine An/Aus-Felder, er bearbeitet Noten, die auf oder nahe an einem Raster liegen. Die Piano Roll bearbeitet später dieselben Noten frei, MIDI-Export und Assistent ebenso. Es gibt nichts zu konvertieren.

Positionen sind ganze Zahlen mit 480 Ticks pro Viertel. Swing steht im Projekt und wirkt erst beim Abspielen. Die Noten bleiben gerade auf dem Raster, und der Swing lässt sich jederzeit ändern, ohne sie anzufassen.

Änderungen sind reine Funktionen `Project → Project` in `src/core/commands.ts` und, für den Step Sequencer, in `src/core/steps.ts`. Ändert sich nichts, geben sie dasselbe Objekt zurück.

### Raster, Rolls, Zufall, Timing

- **Das Raster gehört zur Spur im Pattern,** nicht zum Projekt (`src/core/grid.ts`). So laufen Triolen über geraden Achteln. Das Raster bestimmt nur, welche Felder zu sehen sind und wo neue Schläge landen. Umschalten verschiebt keine Note. Dafür gibt es Quantize, und das ist ein eigener, umkehrbarer Schritt.
- **Ein Roll ist eine Note** mit `repeat`. Ihre Dauer wird gleichmäßig geteilt. Stärke, Tonhöhe und Wahrscheinlichkeit gelten für den ganzen Roll, und er lässt sich als Einheit verschieben.
- **Zufall ist berechnet.** Ob eine Note mit `chance` in einem Durchlauf spielt, folgt aus einem Hash ihrer Kennung und der Nummer des Durchlaufs (`playsInPass`). Ein Beat klingt dadurch nach dem Neuladen gleich, und ein Export enthält, was man gehört hat.
- **Timing steckt in `start`.** Eine Verschiebung ist keine eigene Angabe, sondern die Position der Note. Der allererste Schlag kann deshalb nur später kommen, nicht früher.
- **Triolenspuren ignorieren den Swing.** Beides zusammen verschiebt die Triolen gegeneinander und klingt nach einem Fehler.
- 1/8-Triolen brauchen eine Viertel als Puls. In 6/8, 7/8 und 12/8 ist die Auswahl gesperrt. Wechselt ein Projekt mit solchen Spuren die Taktart, zeigt es sie im Raster 1/16T.

## Audio-Engine

```
Uhr (Tone.Transport) ── Fenster von je einer 32tel, rund 100 ms im Voraus
   └─ collectNotes(project, pattern, from, to)      reine Funktion, core/sequence.ts
        └─ PlaybackGraph.play(track, note, zeit)    native Web-Audio-Knoten
             Quelle → Hüllkurve → Kanal (Gain, Pan) → Master → Limiter → Ausgang
```

- **Kein Takt aus React.** Die Uhr läuft aus einem Worker und plant Noten samplegenau auf der Zeit des AudioContext. Kurze Blockaden der Oberfläche sind nicht zu hören. Der Test „notes are scheduled ahead and evenly“ blockiert die Seite absichtlich mehrfach für 40 ms.
- **Live und Offline sind derselbe Weg.** `renderOffline.ts` benutzt dieselbe Notensammlung und denselben Graphen in einem `OfflineAudioContext`. Der WAV-Export in Phase 7 baut darauf auf und klingt deshalb wie die Wiedergabe.
- **Ein Transportzustand.** Er liegt in `AudioEngine`. Komponenten lesen ihn mit `useTransport`, ändern kann ihn nur die Engine.
- **Ein Bildtakt.** `engine.onFrame` ist die einzige Animationsschleife. Position, Playhead, Aufleuchten und Pegel schreiben direkt ins DOM. Während der Wiedergabe rendert React nichts neu.
- **Der AudioContext** entsteht mit der ersten Benutzeraktion. Nimmt das System das Gerät weg, zum Beispiel bei einem Anruf, geht die Wiedergabe auf Pause.
- **Fehlt ein Sound,** bleibt die Spur stumm, und eine Meldung nennt ihn. Der Rest spielt weiter.

### Limiter

Am Ausgang sitzt ein eigener Lookahead-Limiter als AudioWorklet (`src/audio/worklets/`): 3 ms Vorausschau, Obergrenze −0,3 dBFS, beide Seiten gekoppelt. Der eingebaute `DynamicsCompressorNode` kam zuerst zum Einsatz und fiel im Test durch. Er hebt den Pegel automatisch an, ließ übereinandergelegte 808s bis 1,15 über Vollaussteuerung und dämpfte in Chromium die ersten Millisekunden jeder Wiedergabe.

### Tone.js

Tone.js dient nur als Uhr und steckt vollständig in `src/audio/clock.ts`. Stimmen, Kanäle und Effekte sind native Knoten: weniger Zwischenschichten pro Note, und der Graph läuft unverändert offline.

Eine Falle, die Zeit gekostet hat: `Transport.start()` darf nicht vor `Tone.now()` liegen, also nicht vor AudioContext-Zeit plus 100 ms. Ein früherer Start wird ohne Warnung verworfen, mitsamt der ersten Zählzeit.

Eine zweite: Tone.js greift beim Start auf `listener.positionX` zu. Firefox kennt diese Parameter nicht, und die Wiedergabe startete dort gar nicht. `completeListener` in `clock.ts` ergänzt sie als Attrappen, die mit nichts verbunden sind. Ein Test stellt den Fall in Chromium nach.

## Zustand und Verlauf

`src/state/projectStore.ts` hält das offene Projekt und den Verlauf aus unveränderlichen Ständen. Weil Befehle nur ersetzen, was sich ändert, teilen sich die Stände fast alles im Speicher.

Jede Änderung läuft durch `edit(name, befehl, mergeKey?)`. Der `mergeKey` fasst eine Geste zusammen: Ein Knopfdreh mit hundert Zwischenwerten ist ein Schritt im Verlauf.

## Speichern

`ProjectRepository` ist die Schnittstelle, `LocalProjectRepository` die Umsetzung mit IndexedDB. Autosave schreibt 500 ms nach der letzten Änderung und beim Verlassen der Seite. Schreibvorgänge überlappen sich nie.

`.beatforge`-Dateien enthalten dasselbe JSON. Alles, was von außen kommt, geht durch `parseProject`: Version anheben, prüfen, erst dann verwenden. Neue Schemaversionen bekommen einen Eintrag in `migrations`, alte Einträge bleiben unverändert.

**Ein Kit ist ein Projekt ohne Noten** (`src/core/kits.ts`). Es liegt in einem eigenen Speicher derselben Datenbank und geht durch dieselbe Prüfung und dieselben Migrationen. Beim Anwenden ersetzt jede Spur des Kits die Spur gleichen Namens, sonst eine mit derselben Art von Sound. Die Noten bleiben, fehlende Spuren kommen dazu.

**Cloud später:** Ein zweites Repository mit denselben fünf Methoden genügt für die Übertragung. Für gleichzeitige Bearbeitung kommt eine Revisionsnummer dazu, damit ein älterer Stand keinen neueren überschreibt.

## Sound Library

Alle 51 Sounds entstehen aus eigenem Code (`src/library/dsp/`). Es gibt keine fremden Samples und damit keine Lizenzfragen, und der Download bleibt klein. Berechnet wird ein Sound beim ersten Gebrauch, danach liegt er als `AudioBuffer` im Speicher.

`SoundPack` trägt ein Lizenzfeld, und `SoundSource` ist als Union angelegt. Eigene Samples und nachgeladene Packs kommen in Phase 4 als weitere Varianten dazu (`stored`, `url`), Katalog und Engine bleiben gleich.

## Oberfläche

`src/features/workspace/views.ts` listet die Editoren der Hauptfläche. Ein neuer Editor ist eine Komponente in dieser Liste. Bibliothek, Transport, Verlauf und Speichern gelten sofort auch für ihn. Geplante Ansichten sind sichtbar, aber gesperrt, und nennen ihre Phase.

Farben, Schrift und Regeln stehen in [docs/DESIGN.md](docs/DESIGN.md).

## Geplante Erweiterungen des Datenmodells

Diese Strukturen gibt es noch nicht im Code. Sie zeigen, wohin das Modell wächst.

**Arrangement (Phase 5).** Clips verweisen auf Patterns, statt sie zu kopieren. Audiospuren nutzen dieselbe Liste.

```ts
type Clip =
  | { type: 'pattern'; id: Id; row: number; start: Tick; length: Tick; offset: Tick; patternId: Id }
  | { type: 'audio'; id: Id; row: number; start: Tick; length: Tick; offset: Tick; soundId: Id }

interface Arrangement { rows: Row[]; clips: Clip[]; loop: { from: Tick; to: Tick } | null }
```

Der Song-Modus braucht dann eine zweite Sammelfunktion neben `collectNotes`, die Clips in Noten auflöst. Uhr und Graph ändern sich nicht.

**Mixer (Phase 6).** Aus `track.channel` wird ein Verweis auf eigene Mixerkanäle, mit einer Migration.

```ts
interface MixerChannel {
  id: Id; name: string
  gainDb: number; pan: number; mute: boolean; solo: boolean
  effects: { id: Id; type: EffectType; enabled: boolean; params: Record<string, number> }[]
  sends: { channelId: Id; gainDb: number }[]
}
```

**Assistent (Phase 8).** Der Assistent liefert kein Audio, sondern eine Liste von Befehlen aus `core/commands.ts` als geprüftes JSON.

```ts
interface AssistantProposal {
  summary: string
  commands: { command: CommandName; args: unknown }[]  // je Befehl ein Zod-Schema
}
```

Ein Vorschlag wird auf eine Kopie des Projekts angewendet, lässt sich anhören und landet erst nach Zustimmung als ein einziger Schritt im Verlauf. Solange kein Sprachmodell angebunden ist, gibt es in der Oberfläche auch keinen Assistenten.

**MIDI-Eingabe (Phase 3).** Web MIDI ruft dieselbe Funktion auf wie die Tasten 1 bis 9 (`strikeTrack`), dazu kommt die Tonhöhe.

## Desktop

Der Build nutzt relative Pfade und Hash-Routing und passt damit ohne Umbau in Tauri oder Electron. Geladen wird er dort über deren eigenes Protokoll, denn über `file://` sperrt der Browser Module und Worklets.

Empfehlung: **Electron.** Tauri wäre deutlich kleiner, nutzt aber die WebView des Systems, auf macOS und Linux also WebKit. Verhalten und Latenz der Audioausgabe würden sich je Plattform unterscheiden. Electron bringt überall dasselbe Chromium mit, in dem auch getestet wird. Vor der Entscheidung steht ein Messversuch mit beiden.

VST-Plugins sind im Browser nicht möglich. Mit einer Desktop-Version ginge es über einen eigenen nativen Audioprozess. Das ist ein Projekt für sich und nicht Teil dieser Roadmap.

## Technologien

| Wahl | Grund |
| --- | --- |
| React 19, Vite 8 | Vorgabe. Schneller Dev-Server, Worklets lassen sich als Modul einbinden |
| TypeScript 6 | Version 7 wird von typescript-eslint noch nicht unterstützt |
| Tailwind CSS 4 | Vorgabe. Alle Farben sind Variablen in `src/styles.css`, Tailwinds Standardpalette ist abgeschaltet |
| Tone.js 15 | Vorgabe für das Sequencing. Hier nur als Uhr, siehe oben |
| Zustand | Sehr klein, und auch außerhalb von React lesbar. Autosave und Engine brauchen das |
| Zod 4 | Ein Schema für Typen und Prüfung fremder Dateien |
| idb | Dünne Promise-Hülle um IndexedDB |
| Lucide, Sofia Sans | Symbole und Schrift. Beides liegt im Build, nichts kommt von fremden Servern |
| Vitest, Playwright | Reine Logik in Node, alles mit Ton in echtem Chromium |

Bewusst weggelassen: Router, UI-Bibliothek, Drag-and-drop-Bibliothek. Die drei Bedürfnisse decken Hash, native Elemente (`dialog`, `popover`) und Pointer-Events mit wenig Code ab.

## Tests

- `tests/unit`: Tempo und Swing, Raster, Rolls, Zufall, Quantisieren, Kits, Notensammlung über Loopgrenzen, Befehle, Verlauf, Speichern, Dateiformat, Limiter, alle Sounds und Vorlagen.
- `tests/e2e/audio.spec.ts`: rendert echtes Audio und misst die Samples (Raster, Swing, Rolls, Triolen, Pan, Mute, Solo, Choke, Pegel) und beobachtet die laufende Engine.
- `tests/e2e/app.spec.ts`: bedient die App wie ein Mensch, einschließlich Neuladen und Projektdatei.

## Bekannte Grenzen

- Ist dasselbe Projekt in zwei Tabs offen, gewinnt der letzte Speichervorgang.
- Der Sampler spielt Sounds am Stück und beachtet die Notenlänge noch nicht. Das kommt mit der Piano Roll, erst dort lässt sie sich einstellen.
- Tempo und Swing gelten für das ganze Projekt, Tempowechsel gibt es nicht.
- Kits enthalten nur Verweise auf Sounds der Bibliothek. Eigene Samples in Kits folgen mit dem Import in Phase 4.
- Kits liegen nur in diesem Browser, eine Datei zum Weitergeben gibt es noch nicht. Als Ausweg lässt sich ein Projekt mit leerem Pattern als Datei speichern.
- Blockiert die Seite länger als etwa 100 ms, können Noten zu spät kommen.
- Ausgelegt ist die Oberfläche für Fenster ab 960 px Breite. Darunter wird die Bibliothek zur Schublade. Auf Handys ist alles erreichbar, aber eng.
- Automatisch geprüft wird nur Chromium. Firefox 153 und WebKitGTK 2.52 sind am 22.12.2026 von Hand über WebDriver geprüft: anlegen, Gesten, Roll, Raster, Wiedergabe, Neuladen, Rendering. Safari selbst fehlt noch.
- Manche Linux-Oberflächen fangen Alt und Klick für das Verschieben von Fenstern ab. Rolls gehen dort über die Ansicht Roll oder mit `Alt Enter`.
