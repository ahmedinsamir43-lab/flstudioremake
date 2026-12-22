# Architektur

Dieses Dokument beschreibt, wie BEATFORGE aufgebaut ist und warum. Wer eine Entscheidung ändert, ändert auch den Eintrag hier.

## Schichten

```
app        verdrahtet alles: Services, Aktionen, Routing, Tastatur
features   Bildschirme und Editoren (React)
ui         Bausteine ohne Fachwissen: Knob, Button, Menu, Dialog
state      Zustand der App: Projekt mit Verlauf, Einstellungen, Autosave
─────────────────────────────────────────────────────────────
audio      Wiedergabe: Uhr, Graph, Instrumente, Mixer, Effekte, Offline-Rendering
library    Sounds: Katalog, Suche, Klangerzeugung aus Code
storage    IndexedDB und Projektdateien
─────────────────────────────────────────────────────────────
core       Datenmodell, Befehle, Timing, Harmonielehre, MIDI. Reines TypeScript
```

Abhängigkeiten zeigen nur nach unten. `core` kennt weder React noch Web Audio. `audio`, `library` und `storage` kennen weder React noch die Stores. ESLint bricht ab, wenn jemand dagegen verstößt (`eslint.config.js`).

Zusammengesteckt wird an genau einer Stelle, in `src/app/services.ts`. Dort bekommt die Engine jeden neuen Projektstand, und dort entsteht das Projektarchiv.

## Datenmodell

Ein Projekt ist ein JSON-Dokument, definiert als Zod-Schema in `src/core/schema.ts`. Dieselbe Definition liefert die TypeScript-Typen und prüft Dateien beim Öffnen.

```
Project   schemaVersion, name, bpm, timeSignature, key, swing
├── tracks[]    color, channelId
│               instrument sampler { soundId, tune, length, gate, mono, glide, region,
│                                    loop, reverse, gainDb, fadeIn, fadeOut, envelope }
│                        | bass808 { soundId, tune, punch, drop, click, drive, tone,
│                                    envelope, gate, mono, glide }
│                        | synth   { soundId, oscillators, unison, noise, filter,
│                                    envelope, lfo, mono, glide }
│               channel    { gainDb, pan, mute, solo }
│               chokeGroup
├── mixer[]     insert | group | return
│               name, color      null, wenn sie von den Spuren kommen
│               gainDb, pan, mute, solo
│               output           Kanal oder null für den Master
│               sends { channelId → dB }
│               effects[] { type, enabled, params, key }
├── master      gainDb, effects[]
├── patterns[]  color, bars, lanes { trackId → Note[] }, divisions { trackId → Raster }
└── arrangement
    ├── rows[]      name, groupId, mute, solo, channelId
    ├── groups[]    name, color, folded, mute, solo
    ├── clips[]     pattern { rowId, start, length, offset, patternId }
    │             | audio   { rowId, start, soundId, whole, offset, seconds,
    │                         gainDb, fadeIn, fadeOut }
    ├── sections[]  name, color, start, length
    └── loop        { start, end } oder null für den ganzen Song

Note      start, duration, pitch (MIDI), velocity (1 bis 127),
          repeat (Schläge im Roll), chance (Prozent)
```

**Eine Note ist eine Note.** Der Step Sequencer speichert keine An/Aus-Felder, er bearbeitet Noten, die auf oder nahe an einem Raster liegen. Die Piano Roll bearbeitet dieselben Noten frei, MIDI-Import und -Export ebenso. Es gibt nichts zu konvertieren.

Positionen sind ganze Zahlen mit 480 Ticks pro Viertel. Swing steht im Projekt und wirkt erst beim Abspielen. Die Noten bleiben gerade auf dem Raster, und der Swing lässt sich jederzeit ändern, ohne sie anzufassen.

Änderungen sind reine Funktionen `Project → Project` in `src/core/commands.ts`, für den Step Sequencer in `src/core/steps.ts` und für die Piano Roll in `src/core/notes.ts`. Ändert sich nichts, geben sie dasselbe Objekt zurück.

### Raster, Rolls, Zufall, Timing

- **Das Raster gehört zur Spur im Pattern,** nicht zum Projekt (`src/core/grid.ts`). So laufen Triolen über geraden Achteln. Das Raster bestimmt nur, welche Felder zu sehen sind und wo neue Schläge landen. Umschalten verschiebt keine Note. Dafür gibt es Quantize, und das ist ein eigener, umkehrbarer Schritt.
- **Ein Roll ist eine Note** mit `repeat`. Ihre Dauer wird gleichmäßig geteilt. Stärke, Tonhöhe und Wahrscheinlichkeit gelten für den ganzen Roll, und er lässt sich als Einheit verschieben.
- **Zufall ist berechnet.** Ob eine Note mit `chance` in einem Durchlauf spielt, folgt aus einem Hash ihrer Kennung und der Nummer des Durchlaufs (`playsInPass`). Ein Beat klingt dadurch nach dem Neuladen gleich, und ein Export enthält, was man gehört hat.
- **Timing steckt in `start`.** Eine Verschiebung ist keine eigene Angabe, sondern die Position der Note. Der allererste Schlag kann deshalb nur später kommen, nicht früher.
- **Triolenspuren ignorieren den Swing.** Beides zusammen verschiebt die Triolen gegeneinander und klingt nach einem Fehler.
- 1/8-Triolen brauchen eine Viertel als Puls. In 6/8, 7/8 und 12/8 ist die Auswahl gesperrt. Wechselt ein Projekt mit solchen Spuren die Taktart, zeigt es sie im Raster 1/16T.

### Piano Roll

- **Gezeichnet wird auf Canvas** (`src/features/pianoroll/paint.ts`). Hunderte Noten als DOM-Knoten wären beim Zoomen zu langsam. Der Playhead liegt als eigenes Element darüber, das Bild wird während der Wiedergabe also nur neu gemalt, wenn eine Note aufleuchtet oder die Seite umblättert.
- **Buchstaben als Klavier** (`app/keyboard.ts`): Tasten werden nach ihrer Lage gelesen, die Beschriftung kommt vom Browser oder wird beim Tippen gelernt. Im Schreibmodus setzt jede Taste ihre Note an den Cursor. Was innerhalb von 100 ms zusammen gedrückt wird, ist ein Akkord und ein Schritt im Verlauf. Läuft der Beat, wird nichts geschrieben, dafür gibt es die Aufnahme. MIDI-Tasten gehen denselben Weg.
- **Für Screenreader und Tests** steht jede Note zusätzlich als Text in `#roll-notes`. Alles, was die Maus kann, geht auch mit der Tastatur.
- **Ausschnitt und Umrechnung** zwischen Bildpunkt, Tick und Tonhöhe sind reine Funktionen in `viewport.ts`.
- **Lange Noten und Akkorde im Step Sequencer:** Eine Spur, die nicht mehr in Felder passt (`isMelody`), zeigt dort statt der Felder ihre Noten im Kleinen. Ein Klick öffnet die Piano Roll. So kann das Raster nichts zerstören, was es nicht darstellen kann.
- **Ist das Pattern voll,** verdoppelt die nächste Eingabe am Cursor seine Länge, höchstens auf 16 Takte. Die anderen Spuren wiederholen sich, die bearbeitete bleibt hinten leer.

### Akkordhilfe

`src/core/harmony.ts` enthält gewöhnliche Harmonielehre in Tabellen: die Akkorde einer Tonart, wohin ein Akkord meist weitergeht, bekannte Folgen. Es ist keine KI und heißt auch nirgends so. Vorgeschlagen werden nur Dur- und Mollakkorde. Verminderte und übermäßige gehören zur Tonart und stehen in der Liste, klingen ungewollt aber wie ein Fehler. Die Lage eines Akkords wählt `voiceChord` so, dass sich die Töne zum vorigen möglichst wenig bewegen.

### Tonart wechseln

`src/core/changeKey.ts` verschiebt Noten nach ihrer Stufe in der Tonleiter, nicht nur um Halbtöne: Aus der kleinen Terz in Moll wird die große in Dur. Noten außerhalb der alten Tonart hat jemand absichtlich gesetzt, sie wandern nur mit dem Grundton. Akkord-Samples haben ihre Terz fest eingebaut, deshalb tauscht `src/library/songKey.ts` sie gegen ihr Gegenstück.

Beim Ausprobieren rechnet jede Wahl vom Stück vor der ersten aus (`tryOut` in `projectStore.ts`). Sonst würde es mit jeder Tonart weiter nach oben oder unten rutschen, und eine Pentatonik dazwischen würde Noten verschlucken. Das Ganze ist ein Schritt im Verlauf.

### Arrangement

Befehle in `src/core/arrangement.ts`, Wiedergabe in `src/core/song.ts`.

- **Clips verweisen auf Patterns,** sie kopieren nichts. Eine Änderung am Pattern gilt in allen seinen Clips. „Own pattern“ trennt einen davon ab.
- **Zeilen sind frei.** Jede nimmt Patterns und Aufnahmen auf, sie gehört zu keiner Spur. Auf einer Zeile überlappt sich nichts: Was dorthin gelegt wird, schneidet Platz frei (`putClips`). Dadurch ist immer zu sehen, was klingt.
- **Ein Pattern-Clip rechnet in Ticks, ein Audio-Clip in Sekunden.** Pattern-Clips wiederholen sich, wenn sie länger sind als ihr Pattern. Eine Aufnahme ist nur so lang, wie sie ist, und ändert mit dem Tempo weder Klang noch Länge, sondern nur ihren Platz im Raster. Ohne Time-Stretching wäre alles andere eine falsche Zusage.
- **Noten enden mit ihrem Clip.** `collectSong` löst die Clips eines Zeitfensters in dieselben Noten auf, die auch `collectNotes` liefert. Uhr und Graph kennen den Unterschied nicht.
- **Aufnahmen werden abgeglichen statt ausgelöst.** Die Engine vergleicht laufend, welche Clips klingen sollten und welche klingen. Deshalb setzt eine Aufnahme auch nach einem Sprung, nach Mute oder nach einem Schnitt an der richtigen Stelle ein (`src/audio/perform.ts`).
- **Gruppen** legen nur fest, was zusammen eingeklappt, stumm oder solo ist. Mit Gruppenkanälen im Mixer haben sie nichts zu tun.
- **Eine Zeile bekommt ihren Mixerkanal mit der ersten Aufnahme.** Patterns bringen die Kanäle ihrer Spuren mit, eine Zeile ohne Aufnahme bräuchte also keinen.
- **Gezeichnet wird mit DOM,** anders als in der Piano Roll, denn ein Song hat Dutzende Clips, nicht Hunderte Noten. Die Breite eines Ticks steht in einer CSS-Variablen. Zoomen ändert nur sie, React rendert dabei keinen Clip neu.

### Mixer

Modell und Befehle in `src/core/mixer.ts`, die Effekte und ihre Regler in `src/core/effects.ts`.

- **Spuren verweisen auf Kanäle,** mehrere dürfen denselben nehmen. Ein Kanal ohne eigenen Namen heißt und leuchtet wie seine erste Spur. Verliert ein Kanal seine letzte Spur, verschwindet er mit ihr, und Rückgängig holt beide zurück.
- **Lautstärke gibt es zweimal, mit Absicht.** `track.channel` ist der Pegel des Instruments, wie im Channel Rack von FL Studio, der Fader liegt hinter den Effekten. So lässt sich ein Kompressor härter anfahren, ohne dass das Ergebnis lauter wird.
- **Kreise gibt es nicht.** `canRoute`, `canSend` und `canDuck` weisen jeden Weg ab, der zu seinem Anfang zurückführt. Kommt eine Datei mit einem Kreis an, trennt `repairMixer` ihn auf.
- **Solo gilt für Wege, nicht für Kanäle.** `openPaths` sagt für jede Verbindung, ob sie offen ist. Wer eine Gruppe solo hört, hört alle darin, und wer einen Kanal solo hört, hört auch seinen Hall, aber nicht den der anderen.
- **Ein Effekt ist eine Tabelle.** Name, Einheit, Grenzen, Kurve und Ausgangswert jedes Reglers stehen in `EFFECT_PARAMS`. Daraus entstehen Schema, Bedienfeld und Hinweise. Ein neuer Effekt braucht dort einen Eintrag, eine Funktion in `src/audio/effects/` und ein Bild in `src/features/mixer/EffectPicture.tsx`.

### Automation

Kurven und Befehle in `src/core/automation.ts`.

- **Eine Kurve ist ein Clip,** wie in FL Studio. Sie liegt auf einer Zeile, lässt sich verschieben, schneiden und kopieren, und eine stumme Zeile bewegt nichts. Ein eigener Bereich für Automation hätte all das noch einmal gebraucht.
- **Punkte zählen ab dem Ursprung der Kurve,** nicht ab dem Anfang des Clips. Schneiden und wieder Aufziehen verliert deshalb keinen Punkt.
- **Gerechnet wird im Weg des Reglers,** nicht in seiner Einheit. Eine gerade Linie fährt beim Cutoff jede Oktave gleich schnell, und bei der Lautstärke bewegt sich der Fader gleichmäßig.
- **Der Mixer selbst ändert sich nicht.** `withAutomation(project, tick)` liefert ein Projekt, in dem die Regler so stehen, wie der Song sie an dieser Stelle hat, und der Mixer gleicht sich damit ab wie mit jedem anderen. Jeder neue Effekt ist dadurch von selbst automatisierbar.
- **Alle 10 ms ein Ziel,** dazwischen gleitet der Parameter. Das kostet auf der Testmaschine rund ein halbes Prozent eines Kerns. Geplant wird im selben Fenster wie die Noten, Live und Export sind auch hier derselbe Weg.
- **Zurück auf den Mixer** gehen die Regler erst, wenn nach dem Stopp alles verklungen ist. Sonst käme ein ausgeblendeter Hall wieder hoch.
- **Nicht dabei** sind Schalter, Auswahllisten und Regler, für die ein Effekt sich neu aufbaut, etwa die Raumgröße des Reverbs. Regler der Instrumente folgen, wenn sie gebraucht werden.

### MIDI-Dateien

Lesen und Schreiben ist eigener Code (`src/core/midi.ts`), etwa 250 Zeilen ohne Abhängigkeit. Der Export schreibt, was man hört: Rolls ausgeschrieben, Swing eingerechnet. Bei einem Pattern stehen alle Noten darin, auch die mit Zufall, bei einem Song genau die, die zu hören sind. Schlagzeug geht auf Kanal 10 mit den üblichen General-MIDI-Tasten, und `src/library/generalMidi.ts` ordnet diese Tasten beim Import wieder Sounds zu. Dieselbe Datei übersetzt die 128 General-MIDI-Instrumente in beide Richtungen: Eine Geigenstimme kommt als Geige herein und geht als Geige hinaus.

Ein Import legt immer neue Patterns an, nie überschreibt er etwas. Was länger ist als 16 Takte, wird in Stücke zu 8 Takten geteilt.

## Audio-Engine

```
Uhr (Tone.Transport) ── Fenster von je einer 32tel, rund 100 ms im Voraus
   └─ collectNotes(project, pattern, from, to)      reine Funktion, core/sequence.ts
      collectSong(project, from, to)                dasselbe für den Song, core/song.ts
        └─ PlaybackGraph.play(track, note, zeit)    native Web-Audio-Knoten
             Instrument → Pegel der Spur ─┐
             Aufnahme einer Zeile ────────┴→ Kanalzug → Gruppe → Master → Limiter → Ausgang
                                                  └─ Sends → Rückweg ─┘
```

- **Kein Takt aus React.** Die Uhr läuft aus einem Worker und plant Noten samplegenau auf der Zeit des AudioContext. Kurze Blockaden der Oberfläche sind nicht zu hören. Der Test „notes are scheduled ahead and evenly“ blockiert die Seite absichtlich mehrfach für 40 ms.
- **Live und Offline sind derselbe Weg.** `renderOffline.ts` benutzt dieselbe Notensammlung und denselben Graphen in einem `OfflineAudioContext`. Der Export baut darauf auf und klingt deshalb wie die Wiedergabe.
- **Ganze Songs rendern in Stücken** von zwei Sekunden. Der `OfflineAudioContext` hält an, bekommt die nächsten Noten und läuft weiter. Alle Noten auf einmal wären bei einem langen Song Zehntausende Knoten. Firefox kann beim Rendern nicht anhalten, dort geht alles auf einmal hinein.
- **Song oder Pattern** folgt der Ansicht, solange nichts läuft (`followView` in `src/app/transport.ts`). So spielt die Leertaste immer das, was zu sehen ist. Aufgenommen wird nur ins Pattern, die Aufnahme schaltet deshalb um.
- **Ein Transportzustand.** Er liegt in `AudioEngine`. Komponenten lesen ihn mit `useTransport`, ändern kann ihn nur die Engine.
- **Ein Bildtakt.** `engine.onFrame` ist die einzige Animationsschleife. Position, Playhead, Aufleuchten und Pegel schreiben direkt ins DOM. Während der Wiedergabe rendert React nichts neu.
- **Der AudioContext** entsteht mit der ersten Benutzeraktion. Nimmt das System das Gerät weg, zum Beispiel bei einem Anruf, geht die Wiedergabe auf Pause.
- **Fehlt ein Sound,** bleibt die Spur stumm, und eine Meldung nennt ihn. Der Rest spielt weiter.

### Export

`exportFile.ts` hält den Ablauf und den Zustand, `ExportDialog.tsx` zeigt ihn. Gearbeitet wird in drei Schritten: `bounce.ts` rendert, `encode.ts` schreibt das Dateiformat, `zip.ts` packt.

- **Auf das Sample genau.** Der Limiter und manche Effekte schauen ein paar Millisekunden voraus und verspäten damit alles. `graph.latency` kennt die Summe, `bounce` schneidet sie vorne ab. Zwei Takte bei 120 BPM und 48 kHz sind genau 192.000 Samples, und die Kick auf der Eins steht am Anfang der Datei.
- **Ein nahtloser Loop** ist der zweite von zwei Durchgängen. Der erste ist nur dazu da, in ihn hinein zu klingen.
- **Stems sind ein Solo.** `stemProject` baut aus dem Projekt eines, in dem nur ein Kanal auf Solo steht. Was er nicht braucht, fällt weg, sonst würde jede Spur so lange rendern wie der ganze Song. Was er braucht, bleibt auch dann, wenn man es nicht hört: der Kanal, auf den ein Sidechain-Kompressor horcht, und die geschlossene Hi-Hat, die die offene abschneidet.
- **Die Summe der Stems ist der Mix.** Der Test zieht alle Stems vom Mix ab, übrig bleiben unter −80 dB. Das gilt, solange nichts auf einer Gruppe oder am Ende die Summe zusammendrückt. Darum bleiben die Effekte des Masters weg, sein Fader und dessen Automation dagegen drin.
- **Dither** gibt es bei 16 Bit. Stille bleibt dabei Stille.
- **Leere Dateien gibt es nicht.** Liegt alles unter dem leisesten Wert, den 16 Bit kennen, kommt statt einer Datei eine Meldung.
- **Die Seite bleibt bedienbar.** Kodiert wird in Stücken von 20 ms. Abbrechen lässt den `OfflineAudioContext` beim nächsten Halt stehen, beenden kann man ihn nicht. Firefox kann nicht anhalten: Dort steht der Fortschritt still, bis das Rendern fertig ist, und nach einem Abbruch rechnet der Browser im Hintergrund zu Ende.

**MP3** schreibt LAME 3.100 als WebAssembly aus dem Paket `wasm-media-encoders`. LAME steht unter der LGPL, die Patente auf MP3 sind 2017 ausgelaufen. Die Bibliothek liegt unverändert als eigene Datei im Build und lässt sich austauschen, die Lizenz liegt daneben und ist im Dialog verlinkt. Geladen wird sie erst beim ersten MP3. Ein eigener Encoder wäre weder besser noch wartbar gewesen, und die Browser bieten selbst keinen für MP3 an.

### Instrumente

Ein Instrument ist eine Funktion, die für eine Note eine `Voice` baut (`src/audio/instruments/`): Ausgang, `release` beim Loslassen, `cut` beim Abschneiden, `update` für Regler, die während des Klangs bewegt werden. Der Graph kennt nur diese Schnittstelle. Ein neues Instrument braucht eine solche Funktion, einen Eintrag im Schema und ein Bedienfeld in `src/features/instrument/`.

- **Sampler:** spielt Sounds am Stück. Mit `gate` endet der Klang mit der Note. Ein Sound kann mehrere **Zonen** haben, das sind Aufnahmen in verschiedenen Tonhöhen. `SampleBank.peek` nimmt die nächstgelegene, keine Note wird also weit gestreckt. Gestrichenes und Geblasenes bringt eine nahtlose Schleife mit und hält beliebig lange. Leise Noten sind dumpfer, wie bei einem echten Instrument.
- **Schneiden verändert keine Aufnahme.** Start, Ende und Loop stehen als Anteile der Länge im Projekt, Fades in Sekunden. Rückgängig machen kostet damit nichts, und zwei Spuren können dasselbe Sample verschieden schneiden. Rückwärts spielt eine gedrehte Kopie des Puffers, denn Web Audio kennt keine negative Geschwindigkeit.
- **808:** eine Sinusschwingung, die von oben auf ihren Ton fällt, dann Hüllkurve, Verzerrung, Tiefpass. Die Hüllkurve sitzt vor der Verzerrung, deshalb wird ein Ton beim Ausklingen sauberer. Die Kurve eines `WaveShaperNode` lässt sich nur einmal setzen. Für den Regler Drive bleibt sie gleich, und es ändert sich der Pegel davor und dahinter.
- **Synthesizer:** zwei Oszillatoren mit bis zu sieben verstimmten Kopien, Rauschen, zwei Filterstufen, Hüllkurve, LFO, Glide. Alles sind native Knoten, deren Verlauf beim Start der Note feststeht. Eine Note ist damit so genau wie ein Sample und klingt im Export gleich.
- **Wellenformen beginnen versetzt.** Die eingebauten Oszillatoren starten alle bei null, sieben Kopien ergeben dann einen dumpfen Schlag am Notenanfang. Eigene `PeriodicWave`-Tabellen vermeiden das. Sie entstehen, sobald eine Spur geladen ist, denn jede kostet etwa eine Millisekunde.
- **Klänge des Synthesizers** sind Einstellungen, keine Aufnahmen (`src/library/patches.ts`). Die Spur bekommt eine Kopie davon und ändert nur diese.
- **Startet die Wiedergabe mitten in einer langen Note,** sammelt `collectHeld` ein, was dort noch klingt.

### Kanalzüge und Effekte

`MixerGraph` (`src/audio/mixerGraph.ts`) gleicht die Kanalzüge mit dem Projekt ab. Ein Zug ist Eingang → Effekte → Panorama → Fader (`src/audio/strip.ts`).

- **Umbauen ohne Knacksen.** Jeder Effekt sitzt in einem Platz mit einer Überblendung zwischen Original und Effekt. Einsetzen, Ausschalten, Verschieben und Regler, die eine neue Kurve oder einen neuen Raum brauchen, blenden über. Ausgeschaltete Effekte werden danach abgehängt und kosten nichts.
- **Laufzeitausgleich.** Limiter und Distortion brauchen etwas Vorlauf. Der Mixer rechnet entlang der Wege aus, wer auf wen warten muss, und verzögert die anderen. Mit einem Limiter auf der Kick bleibt der Beat zusammen.
- **Browser werden gemessen, nicht geraten.** Wie lange ein überabgetasteter `WaveShaperNode` braucht und wie lang eine Rückkopplung mindestens dauert, steht in keiner Spezifikation. `quirks.ts` misst beides beim Start, das Delay zieht es ab. Echos sitzen dadurch auf das Sample genau.
- **Reverb** ist eine Faltung mit einem berechneten Raum: frühe Reflexionen aus der Größe, dann Rauschen, dessen Höhen schneller ausklingen. Der Zufall ist fest, derselbe Regler ergibt immer denselben Raum, live wie im Export.
- **Der Kompressor** ist ein eigenes AudioWorklet mit zweitem Eingang für das Sidechain-Signal, weil der eingebaute keinen hat. Beide Seiten werden gemeinsam geregelt. Wie weit er zurücknimmt, kommt als zweiter Ausgang heraus und wird im Bild gezeichnet.
- **Der Limiter-Effekt** ist derselbe wie am Ausgang, nur mit Reglern.
- **Presets sind auf Lautheit abgeglichen.** Ein Effekt soll besser klingen und nicht bloß lauter. Gemessen wird das in `tests/e2e/effects.spec.ts`.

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

Alle 112 mitgelieferten Sounds entstehen aus eigenem Code: 51 berechnete Samples und 39 Instrumente (`src/library/dsp/`), 17 Klänge des Synthesizers und 5 des 808. Es gibt keine fremden Samples und damit keine Lizenzfragen, und der Download bleibt klein. Berechnet wird ein Sound beim ersten Gebrauch, danach liegt er als `AudioBuffer` im Speicher.

**Instrumente sind nachgebaut, nicht aufgenommen.** `struck.ts` rechnet Gezupftes und Angeschlagenes aus Eigenschwingungen: Saite mit Steifigkeit, Zupfstelle, Korpus, Verstärker. `held.ts` rechnet Streicher, Bläser, Orgeln und Stimmen aus Wellenform, Anblasgeräusch, Vibrato und Formanten. `src/library/instruments.ts` legt Tonumfang, Zonen und Spielweise fest. Das klingt nach dem Instrument, ersetzt aber keine Studioaufnahme.

**Gerechnet wird in zwei Workern** (`src/audio/renderer.ts`), denn ein Klavier hat 17 Zonen. Die Zone der gespielten Note kommt zuerst, der Rest folgt im Hintergrund. Startet kein Worker, rechnet der Hauptthread.

`SoundPack` trägt ein Lizenzfeld, und `SoundSource` ist als Union angelegt: `code`, `preset` und `stored`. Packs aus dem Netz wären eine vierte Variante und ein Zweig in der `SampleBank`, Katalog und Engine blieben gleich.

### Eigene Samples

- **Ein Import** (`src/app/importSamples.ts`) liest die Datei, misst Länge, Wellenform und Tonhöhe und legt sie unverändert ab, also auch komprimiert, wenn sie es war. Die Kennung ist der SHA-256 des Inhalts. Dieselbe Datei gibt es damit nie doppelt, und ein Projekt findet sie auf einem anderen Gerät wieder.
- **Angaben und Audio liegen getrennt** (`samples` und `sampleData` in IndexedDB). Beim Start wird nur die Liste gelesen, das Audio erst beim Spielen.
- **`describe.ts`** liest Art, Tonart und Tempo aus Datei- und Ordnernamen, `pitch.ts` findet den Grundton über Autokorrelation. Klingt etwas nicht eindeutig nach einem Ton, sagt sie nichts, statt zu raten.
- **Der Katalog ist veränderlich.** `getLibrary()` liefert den aktuellen Stand, `useLibrary()` abonniert ihn. Eigene Sounds stehen neben den mitgelieferten, alles andere behandelt sie gleich.
- **Projektdateien** tragen die benutzten Samples als Base64 mit. Das kostet ein Drittel mehr Platz, dafür bleibt es eine einzige lesbare Datei.
- **Löschen** geht erst, wenn kein Projekt und kein Kit das Sample mehr benutzt.

## Oberfläche

`src/features/workspace/views.ts` listet die Editoren der Hauptfläche. Ein neuer Editor ist eine Komponente in dieser Liste. Bibliothek, Transport, Verlauf und Speichern gelten sofort auch für ihn.

Farben, Schrift und Regeln stehen in [docs/DESIGN.md](docs/DESIGN.md).

## Werkzeuge und Assistent

Wer oder was auch immer Musik vorschlägt, liefert kein Audio, sondern **Befehle auf denselben Patterns, Noten und Clips**, die auch Menschen bearbeiten. Ein Vorschlag ist einfaches JSON:

```ts
interface Proposal {
  summary: string
  commands: { command: 'addTrack' | 'writeNotes' | …; args: … }[]
}
```

- **Neun Befehle** stehen in `core/proposal.ts`, jeder mit Zod-Schema und Beschreibung. Was dort nicht steht, kann ein Vorschlag nicht, zum Beispiel etwas löschen.
- **Nichts wird geglaubt.** `readProposal` prüft die Form, `applyProposal` führt auf einer Kopie aus und prüft das Ergebnis noch einmal gegen das Projektschema. Erfundene Sounds, Spuren oder Presets werden mit Grund und Nummer des Befehls abgelehnt, und es bleibt nichts Halbes zurück.
- **Zeiten stehen in Viertelnoten,** 0,25 ist eine Sechzehntel. Das trifft ein Sprachmodell leichter als Ticks und kommt auf denselben Tick zurück. Neues bekommt mit `as` einen Namen, auf den sich spätere Befehle beziehen.
- **Die Werkzeuge gehen denselben Weg.** `core/tools.ts` enthält Fill, Variation, Humanize und Bassline als reine Funktionen mit festem Würfel: gleiche Zahl, gleiches Ergebnis. Sie antworten mit einem `Proposal`. Die Schnittstelle ist dadurch in Benutzung und nicht nur gedacht.
- **Der Vorschlag steht direkt im Pattern** (`app/tools.ts`), nicht in einem eigenen Vorschaufenster. Raster, Piano Roll und Wiedergabe zeigen ihn deshalb ohne Sonderfall. `present` tauscht den gezeigten Stand beliebig oft aus und hält das in einem Schritt des Verlaufs, Verwerfen entfernt auch den. Wer von Hand weiterarbeitet, hat angenommen.

### Der Weg zum KI-Chat

BEATFORGE spricht selbst mit keiner KI. Es schreibt die Aufgabe als Text, der Mensch trägt sie in seinen Chat und bringt die Antwort zurück. Das ist eine bewusste Entscheidung: Jede direkte Anbindung bräuchte einen Schlüssel, würde pro Anfrage abgerechnet, und auf einer Seite aus reinen Dateien ließe sich der Schlüssel nicht verstecken. Über die Zwischenablage kostet es nichts, funktioniert mit jedem Anbieter, und niemand schickt etwas ab, ohne es zu sehen.

- **`describeTask`** (`core/assistant.ts`) baut den Text: Wunsch, Befehle, Regeln für Noten, den Song (`briefOf`), Sounds und Effekte. Die Beschreibung der Befehle druckt `describeCommands` aus den Zod-Schemas, sie kann also nicht veralten. Sie sieht aus wie TypeScript und ist ein Drittel so lang wie das JSON-Schema.
- **Kurze Noten.** Drums sind Schritte wie `9... ..7.`, Melodien Tupel `[start, length, pitch, velocity]`. Ein kostenloser Chat hat wenig Platz und verzählt sich in langen Listen. Reicht der Platz nicht, bekommt er nur einen Teil der Patterns mit Noten, das offene immer.
- **Die Antwort steht für sich.** Sie nennt Spuren und Patterns beim Namen und passt auch noch, wenn das Handy den Tab inzwischen geschlossen hat. Namen von vor dem ersten Befehl gelten bis zum Ende. Im Versuch scheiterten drei von vier Antworten daran, dass eine Spur mit dem neuen Sound auch einen neuen Namen bekam.
- **`readAnswer`** findet das JSON auch zwischen anderem Text und verzeiht Kommas am Ende und runde Anführungszeichen. Alles andere wird abgelehnt. `describeProblem` macht aus allen gefundenen Fehlern eine Antwort für den Chat.
- **`app/assistant.ts`** zeigt das Ergebnis wie ein Werkzeug direkt im Song und öffnet, was sich geändert hat: das Pattern mit seiner Spur oder das Arrangement.

Ausprobiert ist der Text mit Sprachmodellen, die nichts als ihn zu sehen bekamen. Wer ihn ändert, sollte das wiederholen, Unit-Tests sehen nicht, ob ein Modell ihn versteht.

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
| wasm-media-encoders | LAME für MP3, 133 KB, lädt nur bei Bedarf. Alle anderen Formate sind eigener Code |
| Lucide, Sofia Sans | Symbole und Schrift. Beides liegt im Build, nichts kommt von fremden Servern |
| Vitest, Playwright | Reine Logik in Node, alles mit Ton in echtem Chromium |

Bewusst weggelassen: Router, UI-Bibliothek, Drag-and-drop-Bibliothek. Die drei Bedürfnisse decken Hash, native Elemente (`dialog`, `popover`) und Pointer-Events mit wenig Code ab.

## Tests

- `tests/unit`: Vorschläge und ihre Fehler, Aufgabe und Antwort des KI-Chats, Werkzeuge auf allen Vorlagen und Demos mit vielen Würfen, Export (ZIP, ID3, WAV in Stücken, Stems, Song als MIDI), Arrangement und Song-Wiedergabe, Samples beschreiben, stimmen, schneiden und speichern, WAV schreiben, Noten bearbeiten, Akkorde in allen Tonarten, MIDI lesen und schreiben, Tempo und Swing, Raster, Rolls, Zufall, Quantisieren, Kits, Notensammlung über Loopgrenzen, Befehle, Verlauf, Speichern, Dateiformat, Limiter, alle Sounds und Vorlagen.
- `tests/e2e/audio.spec.ts`: rendert echtes Audio und misst die Samples (Raster, Swing, Rolls, Triolen, Tonhöhe, Notenlänge, Glide, Schnitt, Loop, Umkehrung, Pan, Mute, Solo, Choke, Pegel) und beobachtet die laufende Engine.
- `tests/e2e/effects.spec.ts`: schickt Testtöne durch echte Kanalzüge und misst, was herauskommt: Frequenzgang gegen die gezeichnete Kurve, Kompression in dB, Echos auf das Sample, Nachhallzeit, Laufzeitausgleich, Sends, Gruppen, Solo, Sidechain.
- `tests/e2e/automation.spec.ts`: misst, dass jeder automatisierbare Regler dort ankommt, wo der Mixer ihn hinstellen würde, dass Fahrten ohne Stufen klingen, und zeichnet Kurven mit der Maus.
- `tests/e2e/export.spec.ts`: lädt Dateien herunter, liest sie wieder ein und misst: Länge und Anfang auf das Sample, Bittiefe, MP3 gegen WAV, Stems gegen Mix, nahtloser Loop, Abbrechen, leerer Bereich.
- `tests/e2e/tools.spec.ts`: wirft Fills und Variationen, vergleicht, behält, verwirft und prüft Verlauf und Wiedergabe.
- `tests/e2e/assistant.spec.ts`: kopiert die Aufgabe, fügt Antworten ein, richtige und falsche, auch nach dem Neuladen und ohne Zugriff auf die Zwischenablage, vergleicht, behält und verwirft.
- `tests/e2e/mixer.spec.ts`: bedient den Mixer mit Maus und Tastatur und baut Effekte um, während der Beat läuft.
- `tests/e2e/song.spec.ts`: rendert ganze Songs und prüft, dass jeder Clip auf das Sample genau einsetzt, und beobachtet den laufenden Song samt Loop, Sprung und Mute.
- `tests/e2e/arrangement.spec.ts`: platziert, zieht, schneidet und gruppiert mit Maus und Tastatur.
- `tests/e2e/app.spec.ts`: bedient die App wie ein Mensch, einschließlich Neuladen und Projektdatei.
- `tests/e2e/samples.spec.ts`: importiert Dateien, lässt sie auf Spuren fallen, schneidet sie und nimmt sie in einer Projektdatei in einen anderen Browser mit.
- `tests/e2e/pianoroll.spec.ts`: zeichnet, zieht, tippt und nimmt auf, exportiert eine MIDI-Datei und liest sie wieder ein. Das MIDI-Keyboard ist dort nachgestellt.

## Bekannte Grenzen

- Die Werkzeuge kennen Regeln, keinen Geschmack. Die Bassline erkennt Dreiklänge der Tonart, Akkorde von außerhalb ordnet sie dem ähnlichsten zu.
- MP3-Dateien beginnen mit rund 25 ms Stille, die der Encoder braucht. Für Loops ist WAV richtig.
- Der Export rechnet im Arbeitsspeicher. Eine Stunde in 96 kHz passt dort nicht hinein, dann hilft ein kürzerer Bereich oder eine kleinere Abtastrate.
- Ist dasselbe Projekt in zwei Tabs offen, gewinnt der letzte Speichervorgang.
- Web MIDI gibt es in Chrome, Edge und Firefox, nicht in Safari. Dort bleibt die Buchstabentastatur. Mit einem echten Keyboard ist die Eingabe noch nicht geprüft.
- Aus MIDI-Dateien kommen Noten, Namen, Instrumente, Tempo und Taktart. Tempowechsel, Pitch-Bend und Controller gehen verloren.
- Wechselt ein Regler die Wellenform oder die Zahl der Kopien, hört man das ab der nächsten Note.
- Effekte kosten Rechenzeit, am meisten der Hall. Er gehört auf einen Rückweg, den sich viele Kanäle teilen. Auf der langsamen Testmaschine, mit einem Kern, liegt die Grenze bei rund 25 Kanälen mit je drei Effekten.
- Tempo und Swing gelten für das ganze Projekt, Tempowechsel gibt es nicht.
- Ein Loop folgt dem Projekttempo nicht von selbst, Time-Stretching fehlt noch. Der Tempofilter findet Loops, die schon passen.
- Eigene Samples gehören zu diesem Browser. Löscht jemand dessen Websitedaten, sind sie weg. Projektdateien sind das Backup.
- AIFF liest nur Safari, FLAC und OGG nicht jeder ältere Browser. Was sich nicht lesen lässt, nennt eine Meldung.
- Kits liegen nur in diesem Browser, eine Datei zum Weitergeben gibt es noch nicht. Als Ausweg lässt sich ein Projekt mit leerem Pattern als Datei speichern.
- Blockiert die Seite länger als etwa 100 ms, können Noten zu spät kommen.
- Ausgelegt ist die Oberfläche für Fenster ab 960 px Breite. Darunter wird die Bibliothek zur Schublade. Auf Handys ist alles erreichbar, aber eng.
- Automatisch geprüft wird nur Chromium. Firefox 153 und WebKitGTK 2.52 sind am 22.12.2026 von Hand über WebDriver geprüft: anlegen, Gesten, Roll, Raster, Piano Roll, Akkordfolge, Wiedergabe, Neuladen, Rendering. Safari selbst fehlt noch.
- Manche Linux-Oberflächen fangen Alt und Klick für das Verschieben von Fenstern ab. Rolls gehen dort über die Ansicht Roll oder mit `Alt Enter`.
