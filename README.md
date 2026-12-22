# BEATFORGE

Eine Musikproduktionsumgebung im Browser. Beats Schritt für Schritt bauen, Melodien und Akkorde in der Piano Roll schreiben, eigene Samples schneiden, daraus einen ganzen Song bauen, ihn mit Effekten mischen und als WAV, MP3 oder MIDI ausgeben.

Alle acht geplanten Phasen sind fertig. Was darin steckt und was danach kommen kann, steht in [ROADMAP.md](ROADMAP.md).

## Als Web-App öffnen

<https://ahmedinsamir43-lab.github.io/flstudioremake/>

Zum Benutzen ist nichts zu installieren. Wer möchte, legt die App über das Browsermenü auf den Schreibtisch oder den Startbildschirm. Sie bekommt dann ein eigenes Fenster und Symbol, braucht aber weiterhin Internet zum Starten. Projekte bleiben im Browser des jeweiligen Geräts.

Nach jedem Push auf den Standard-Branch prüft `.github/workflows/pages.yml` den Code und stellt die neue Version online. Dafür muss im Repository einmal unter **Settings → Pages → Source** die Option **GitHub Actions** gewählt sein.

## Auf dem eigenen Rechner starten

Nur nötig, um am Code zu arbeiten. Voraussetzung: Node.js ab Version 20.19.

```bash
npm install
```

```bash
npm run dev
```

Dann <http://localhost:5173> öffnen. Entwickelt und automatisch getestet ist BEATFORGE in Chromium, also Chrome und Edge. In Firefox 153 und WebKitGTK 2.52 sind die wichtigsten Abläufe geprüft. Safari auf dem Mac nutzt ebenfalls WebKit, ist selbst aber noch nicht getestet.

Der Ton startet mit dem ersten Klick, vorher erlaubt der Browser keinen.

### Fertiger Build

```bash
npm run build
```

```bash
npm run preview
```

Der Ordner `dist/` läuft auf jedem Webserver, auch in einem Unterordner. Er braucht HTTPS oder `localhost`, sonst sperrt der Browser AudioWorklets, und die Ausgabe läuft ohne Limiter.

## In einer Minute zum ersten Beat

1. Auf der Startseite links eine Vorlage wählen oder mit **Empty** bei null anfangen. Schon dort lassen sich Felder anklicken, Tempo und Tonart ändern und mit **Listen** anhören. **Create project** öffnet genau diesen Beat.
2. Auf ein Feld klicken setzt einen Schlag. Gedrückt halten und nach oben oder unten ziehen ändert die Anschlagstärke, seitlich ziehen malt weitere Schläge.
3. Links in der Bibliothek einen Sound anklicken zum Anhören, doppelklicken oder auf eine Spur ziehen zum Benutzen.
4. Leertaste spielt ab und stoppt.
5. Alt und Klick macht aus einem Schlag einen Roll, jeder weitere Klick fügt einen Schlag hinzu, bis zu vier.

Unter dem Raster steht die ausgewählte Spur im Detail:

- **Force, Pitch, Roll, Chance, Timing:** je Schlag die Stärke, die Tonhöhe, die Zahl der Wiederholungen, die Wahrscheinlichkeit und eine kleine Verschiebung nach vorn oder hinten. Senkrecht ziehen ändert den Wert, seitlich ziehen zeichnet über mehrere Schläge.
- **1/16, 1/32, 1/8T, 1/16T:** das Raster dieser Spur. Jede Spur hat ihr eigenes, Triolen auf der Hi-Hat laufen also über einer geraden Kick. Noten bleiben beim Umschalten liegen.
- **Quantize** erscheint, sobald Schläge neben dem Raster liegen, und rückt sie gerade.
- **Choke:** Spuren mit derselben Gruppe schneiden sich gegenseitig ab, wie offene und geschlossene Hi-Hat.

Spuren lassen sich am Namen nach oben und unten ziehen. In der Bibliothek liegen unter **Kits** ganze Sätze von Sounds. Doppelklick legt sie unter den vorhandenen Beat, die Schläge bleiben. Eigene Spuren werden dort mit einem Klick zum Kit.

Die Zeile am unteren Rand erklärt immer das Bedienelement unter dem Mauszeiger.

## Instrumente

In der Bibliothek stehen unter **Instruments** 36 nachgebaute Instrumente, dazu drei Bässe unter **Bass**:

- **Guitars:** Nylon, Steel, Twelve String, Ukulele, Clean Electric, Palm Mute, Crunch, Lead, Power Chord
- **Piano:** Grand Piano, Felt Piano, Harpsichord
- **Strings:** Violin, Cello, String Section, Spiccato
- **Brass** und **Woodwinds:** Trumpet, Muted Trumpet, Trombone, French Horn, Brass Section, Flute, Clarinet, Saxophone, Pan Flute
- **Mallets, Harps, Organs, Voices:** Marimba, Vibraphone, Kalimba, Steel Pan, Harp, Koto, drei Orgeln, zwei Chöre
- **Bass:** Picked, Slap, Upright

Streicher, Bläser, Orgeln und Chöre klingen so lange wie die Note. Die Suche findet sie auch über den Charakter, etwa `acoustic` oder `distorted`.

## Eigene Samples

Audiodateien oder ganze Ordner auf das Fenster ziehen. Auf einer Spur fallen gelassen, spielt die Spur das Sample. Auf der freien Fläche wird daraus eine neue Spur, in der Bibliothek kommt es nur in die Sammlung. Das Plus neben der Suche öffnet stattdessen einen Dateidialog. WAV, MP3, OGG, FLAC und M4A gehen in jedem aktuellen Browser, soweit er das Format kennt.

- **Sortiert wird von selbst:** Aus Datei- und Ordnernamen liest BEATFORGE, ob es eine Kick, ein 808 oder ein Loop ist, dazu Tonart und Tempo. Den Grundton hört es heraus. Der Stift neben einem Sample öffnet die Details zum Korrigieren, dort ist auch Platz für Tags und die Lizenz.
- **Filtern:** Der Reglerknopf neben der Suche filtert nach Charakter, Tonart des Projekts und Tempo.
- **Schneiden:** In der Piano Roll rechts **Edit sample**. Start und Ende ziehen, einen Loop setzen, ein- und ausblenden, umkehren, normalisieren. Schnitte rasten dort ein, wo die Welle still ist. Die Datei selbst bleibt unverändert.
- **Weitergeben:** Eine `.beatforge`-Datei enthält die Samples, die das Projekt benutzt.

Die Samples liegen im Browser dieses Geräts, nichts wird hochgeladen. Ob du Musik mit einem fremden Sample veröffentlichen darfst, steht in dessen Lizenz.

## 808

Unter **Bass → 808** stehen neben den drei Samples fünf spielbare: Slide, Hammer, Redline, Knock und Held Sub. Ihr Bedienfeld hat Pitch, Punch, Drop, Click, Drive, Tone, Glide und eine Hüllkurve. **Glide** gleitet zur nächsten Note, wenn sich zwei Noten berühren. Ohne **Hold** klingt jeder Schlag aus, auch wenn sein Schritt kurz ist.

## Ein ganzer Song

Oben auf **Arrangement** wechseln. Hier liegen Patterns und Aufnahmen als Clips auf Zeilen, von links nach rechts läuft der Song.

- **Patterns platzieren:** Oben ein Pattern wählen und auf eine Zeile klicken, oder das Pattern aus der Leiste ziehen. Jede Zeile nimmt alles auf. **Lay out all patterns in a row** legt für den Anfang alle hintereinander.
- **Aufnahmen platzieren:** Sounds aus der Bibliothek oder Audiodateien direkt auf eine Zeile ziehen, oder darunter für neue Zeilen.
- **Clips bearbeiten:** in der Mitte ziehen verschiebt, mit Umschalt entsteht eine Kopie. Am rechten Rand ziehen macht ein Pattern länger, es wiederholt sich dann. Am linken Rand ziehen schneidet vorn etwas ab. Doppelklick öffnet das Pattern im Beat oder in der Piano Roll. Alt ignoriert das Raster.
- **Schneiden:** Schere wählen und auf die Stelle klicken, oder `S` für einen Schnitt am Playhead.
- **Aufnahmen formen:** Ist ein Audio-Clip ausgewählt, stehen in der Leiste **Gain**, **Fade in** und **Fade out**.
- **Eigene Fassung:** Alle Clips eines Patterns ändern sich gemeinsam. **Own pattern** in der Leiste gibt dem ausgewählten Clip eine eigene Kopie.
- **Abschnitte:** **Section** legt Intro, Verse, Chorus, Bridge oder Outro als farbigen Bereich an. Aus dem Menü eines Abschnitts lässt er sich samt Inhalt verdoppeln oder herausschneiden, der Rest des Songs rückt nach.
- **Regler fahren lassen:** **Automation** in der Leiste legt eine Kurve für die Lautstärke eines Kanals an. Jeden anderen Regler automatisiert ein Rechtsklick darauf im Mixer. An der Linie ziehen holt einen Punkt heraus, Alt biegt sie, Rechtsklick oder Doppelklick nimmt einen Punkt weg. Ist die Kurve ausgewählt, steht bei **Moves**, welchen Regler sie bewegt. Nach ihrem Ende bleibt der Regler stehen, wo er ist.
- **Zeilen:** umbenennen, stumm schalten, solo hören, zu farbigen Gruppen zusammenfassen und einklappen.
- **Wiederholen:** Im schmalen Streifen über den Taktzahlen einen Bereich ziehen. Ohne Bereich wiederholt sich der ganze Song.
- **Springen:** Klick auf die Taktzahlen, auch während der Wiedergabe.

**Pattern** und **Song** oben neben Play stellen sich nach der Ansicht. Was gerade läuft, läuft weiter, wenn du die Ansicht wechselst. Beide Demos auf der Startseite sind fertige Songs zum Auseinandernehmen.

## Mischen

Oben auf **Mixer** wechseln. Jede Spur hat hier einen Kanal in ihrer Farbe: Effekte, Sends, Panorama, Mute, Solo, Fader und Pegel. Rechts neben den Kanälen steht der Master, durch den alles geht.

- **Effekt einsetzen:** im Kanal auf **+** klicken und einen auswählen, am besten während der Beat läuft. Rechts öffnen sich seine Regler, ein Bild davon, was er tut, und fertige Einstellungen zum Anfangen.
- **Vergleichen:** Die Lampe vor dem Effekt schaltet ihn aus und wieder ein.
- **Reihenfolge ändern:** einen Effekt rechts an seinem Namen ziehen.
- **Equalizer:** die Punkte in der Kurve ziehen. Das Mausrad über einem Punkt macht ihn schmaler oder breiter, Doppelklick setzt ihn zurück. Dahinter ist zu sehen, was gerade klingt.
- **Hall und Echo für mehrere Spuren:** Die kleinen Regler **Reverb** und **Delay** schicken einen Teil des Kanals an einen gemeinsamen Raum. Ein Klick auf den Namen schaltet das ein. Weitere Rückwege legt **Return** an.
- **Zusammenfassen:** Unten am Kanal lässt sich der Ausgang auf eine Gruppe legen, zum Beispiel alle Drums. **Group** legt eine neue an. Ihr Fader und ihre Effekte gelten für alle darin.
- **Platz für die Kick:** im Kompressor das Preset **Duck under the kick** nehmen und bei **Acts on** die Kick wählen. Der Kanal weicht dann bei jedem Schlag zurück.
- **Einen Kanal teilen:** In der Piano Roll steht rechts unter **Mixer**, durch welchen Kanal die Spur geht.
- **Aufnahmen aus dem Arrangement** haben je Zeile einen eigenen Kanal.
- **Tastatur:** `←` `→` wählt einen Kanal, `↑` `↓` macht ihn lauter oder leiser, mit Umschalt in größeren Schritten.

Doppelklick stellt jeden Regler und Fader auf seinen Ausgangswert. Rechtsklick lässt ihn vom Song bewegen, siehe **Regler fahren lassen** oben. Solange der Song läuft, bewegt sich der Regler sichtbar mit, danach steht er wieder, wo du ihn hattest.

## Werkzeuge

Über den Patterns steht **Tools**. Vier kleine Helfer schreiben Noten, wenn dir gerade nichts einfällt:

- **Fill** setzt einen Drum-Fill ans Ende des Patterns, über einen, zwei oder vier Schläge.
- **Variation** ändert ein paar Noten der gewählten Spur oder aller Spuren. Die Eins bleibt, Melodien bleiben in der Tonart.
- **Humanize** nimmt Noten leicht aus dem Raster und macht sie ungleich laut, wie von Hand gespielt.
- **Bassline** liest die Akkorde aus den anderen Spuren und schreibt den Bass dazu: mit der Kick, in Achteln oder als lange Töne. Fehlt eine Bassspur, legt das Werkzeug eine an.

Das Ergebnis steht sofort im Pattern und ist zu hören, am besten bei laufendem Beat. **Another one** würfelt neu, **Before** zeigt zum Vergleich den alten Stand. **Keep** behält es, **New pattern** legt es als eigenes Pattern dahinter, **Discard** nimmt es spurlos zurück. Alles bleibt normal bearbeitbar.

Dahinter stecken feste Regeln und ein Würfel, keine künstliche Intelligenz.

## Eine KI fragen, ohne Kosten

Oben rechts auf **Ask an AI**. BEATFORGE arbeitet mit dem KI-Chat zusammen, den du ohnehin benutzt, zum Beispiel Claude, ChatGPT oder Gemini. Ein kostenloses Konto genügt. Es gibt keinen Schlüssel und keine Rechnung.

1. Aufschreiben, was du willst, auf Deutsch oder in jeder anderen Sprache, und **Copy the task** drücken. Kopiert wird dein Wunsch zusammen mit dem Song, den Sounds und der Erklärung, wie die Antwort aussehen muss.
2. Den Text in den Chat einfügen und abschicken.
3. Die ganze Antwort kopieren und in BEATFORGE **Paste the answer** drücken.

Aus der Antwort werden echte Noten, Spuren, Patterns und Abschnitte. Sie stehen sofort im Song und sind zu hören. Oben erscheint **Suggestion** mit **Before** zum Vergleichen, **Discard** und **Keep**. Alles lässt sich danach bearbeiten wie selbst geschrieben. Spuren und Patterns löschen kann die KI nicht. Was sie ersetzt, holt Rückgängig wieder zurück.

Versteht BEATFORGE eine Antwort nicht, ändert sich nichts. **Copy a reply** kopiert dann einen Text für denselben Chat, der sagt, was falsch war.

Der Chat bekommt genau den Text, den du einfügst: Namen, Noten und Einstellungen des Projekts, aber keine Aufnahmen. BEATFORGE selbst schickt nichts ab. Wie gut das Ergebnis klingt, hängt vom Chat ab. Bei sehr langen Songs bekommt er die Noten des offenen Patterns und so viele weitere, wie in einen kostenlosen Chat passen.

## Exportieren

Oben rechts auf **Export** klicken oder `Strg E` drücken. Der Fortschritt ist zu sehen, abbrechen geht jederzeit. Danach zeigt das Fenster die Wellenform und den höchsten Pegel.

- **Was:** der ganze Song, der markierte Loop im Arrangement oder das offene Pattern.
- **WAV** in 16, 24 oder 32 Bit und mit 44,1, 48 oder 96 kHz, für andere Programme und zum Mastern.
- **MP3** mit 128 bis 320 kbit/s, zum Verschicken und Anhören.
- **MIDI** enthält die Noten ohne den Klang. Rolls und Swing sind ausgeschrieben.
- **Ende:** **Rings out** wartet, bis der letzte Hall weg ist. **On the bar** hört genau am Taktstrich auf. **Seamless loop** auch, aber was dort nachklingt, liegt schon am Anfang der Datei. So läuft sie ohne Lücke im Kreis. Dafür WAV nehmen, denn MP3 beginnt immer mit einem Moment Stille.
- **Einzelne Spuren:** **One per channel** packt jeden Kanal des Mixers als eigene Datei in ein ZIP, mit seinen Effekten, seinem Hall und seiner Gruppe, aber ohne die Effekte des Masters. Alle beginnen am selben Punkt. Übereinandergelegt ergeben sie wieder den Mix. Arbeitet ein Kompressor auf einer Gruppe, stimmt das nur ungefähr, weil er jeden Kanal für sich anders anfasst.

Exportiert wird, was zu hören ist. Stummgeschaltetes und Solo gelten auch für die Datei, darauf weist das Fenster hin.

## Melodien und Akkorde

Oben auf **Piano roll** wechseln. Bearbeitet wird die Spur, die links in der Werkzeugleiste steht.

- **Schreiben:** Klick setzt eine Note, nach rechts ziehen hält sie länger. Am Ende ziehen ändert die Länge, in der Mitte ziehen verschiebt. Rechtsklick oder Doppelklick löscht. Alt ignoriert das Raster, Umschalt kopiert beim Ziehen.
- **Mehrere Noten:** mit **Select** oder gehaltener Strg-Taste einen Rahmen ziehen.
- **Tonart wechseln:** in der Akkordhilfe oder oben rechts neben dem Projektnamen. Das ganze Stück wandert mit, aus Moll wird Dur und umgekehrt, Schlagzeug bleibt gleich. Ohne **Move the notes along** ändert sich nur die Angabe, etwa für eine importierte Melodie, die schon stimmt.
- **Stay in key** hält neue Noten in der Tonart. Die passenden Tasten sind beschriftet, der Grundton ist hervorgehoben.
- **Triad** und **Seventh:** Ein Klick setzt gleich einen ganzen Akkord aus der Tonart.
- **Strum** (Gitarre in der Leiste): Akkorde klingen Saite für Saite statt auf einen Schlag. Der erste Klick schlägt von unten an, der zweite von oben, der dritte macht wieder einen Block daraus. Ohne Auswahl gilt das für alle Akkorde im Pattern.
- **Akkordhilfe** (Notensymbol rechts): Akkord gedrückt halten zum Anhören, doppelklicken zum Schreiben. Markiert ist, was gut auf den letzten Akkord folgt. Darunter stehen fertige Akkordfolgen.
- **Klang** (Reglersymbol rechts): beim Synthesizer Oszillatoren, Filter, Hüllkurve, LFO und Unison, beim 808 Anschlag, Verzerrung und Glide, beim Sampler Stimmung, Länge, Hüllkurve und Loop. **Hold** lässt ein Sample nur so lange klingen wie die Note.
- **Anschlagstärke** steht unter den Noten. Quer ziehen zeichnet einen Verlauf.
- Strg und Mausrad zoomt, Alt und Mausrad ändert die Höhe der Zeilen.

**Mit der Computertastatur schreiben:** Unter den Noten liegt ein kleines Klavier mit den Buchstaben deiner Tastatur. `A S D F …` sind weiße Tasten, `W E T Z U O P` schwarze. Jede Taste spielt ihre Note, schreibt sie an den Cursor und rückt weiter, zusammen gedrückte Tasten werden ein Akkord. **Play** statt **Write** spielt nur. Auf dem Handy lässt sich dasselbe Klavier antippen. `?` zeigt alle Tasten. Ein **MIDI-Keyboard** verbindet das Steckersymbol in der Leiste, in Chrome, Edge und Firefox. Gespieltes landet bei laufender Aufnahme mit Anschlagstärke und Länge im Pattern.

**MIDI-Dateien** auf das Fenster ziehen oder über **File → Import a MIDI file** öffnen. Vor dem Import lässt sich je Stimme wählen, auf welche Spur sie kommt. **File → Export the pattern as MIDI** schreibt das ganze Pattern, das Menü einer Spur nur diese Spur.

| Taste | Wirkung |
| --- | --- |
| Leertaste | Abspielen, Stopp |
| `1` bis `9` | Spur spielen, bei laufender Aufnahme aufnehmen (Umschalt: Akzent) |
| `R` / `L` / `M` | Aufnahme / Loop / Metronom |
| `Strg Z` / `Strg Umschalt Z` | Rückgängig / Wiederholen |
| `Strg D` | Pattern duplizieren |
| `Strg C` / `Strg X` / `Strg V` | Schritte der Spur kopieren / ausschneiden / einfügen, auch in ein anderes Pattern |
| `Q` | Spur quantisieren |
| `Strg S` | Sofort speichern |
| Pfeile, `Enter`, `+`, `-`, `Entf` | Im Raster bewegen, setzen, Stärke ändern, löschen |
| `Alt Enter` oder Alt und Klick | Roll |
| `?` | Übersicht aller Tasten |

In der Piano Roll:

| Taste | Wirkung |
| --- | --- |
| `B` / `V` | Zeichnen / Auswählen |
| `A` bis `Ö`, dazu `W` `E` `T` `Z` `U` `O` `P` | Klaviertasten: Note spielen und am Cursor schreiben. Zusammen gedrückt ein Akkord |
| `Y` / `X` | Oktave tiefer / höher |
| `I` | Zwischen Schreiben und nur Spielen wechseln |
| `N` | Tasten unter den Noten zeigen oder ausblenden. Ausgeblendet ist `L` wieder der Loop |
| `Enter` | Letzte Note noch einmal schreiben und weiterrücken |
| Rücktaste | Letzte Note oder letzten Akkord zurücknehmen |
| Pfeile | Auswahl verschieben, ohne Auswahl den Cursor |
| Umschalt und Pfeile | hoch, runter: Oktave. links, rechts: Länge der Auswahl oder der nächsten Note |
| `Pos1` / `Ende` | An den Anfang / hinter die letzte Note |
| `,` / `.` | Vorige / nächste Note auswählen |
| `Strg A` / `C` / `X` / `V` / `D` | Alles auswählen / kopieren / ausschneiden / einfügen / dahinter wiederholen |
| `Q` / `Entf` / `Esc` | Quantisieren / löschen / Auswahl aufheben |

Im Arrangement:

| Taste | Wirkung |
| --- | --- |
| `B` / `V` / `C` | Zeichnen / Auswählen / Schneiden |
| Pfeile | Auswahl verschieben, ohne Auswahl Playhead und Zeile |
| Umschalt und Pfeile links, rechts | Auswahl kürzer oder länger |
| `Enter` | Gewähltes Pattern am Playhead platzieren und weiterrücken |
| `Pos1` / `Ende` | An den Anfang / ans Ende des Songs |
| `,` / `.` | Vorigen / nächsten Clip auswählen |
| `S` | Am Playhead schneiden |
| `Strg A` / `C` / `X` / `V` / `D` | Alles auswählen / kopieren / ausschneiden / einfügen / dahinter wiederholen |
| `Entf` / `Esc` | Löschen / Auswahl aufheben |

## Speichern

Jede Änderung landet nach einer halben Sekunde in der Datenbank des Browsers (IndexedDB). Die Projekte gehören damit zu diesem Browser auf diesem Gerät. Über **File → Save to a file** entsteht eine `.beatforge`-Datei, die sich auf jedem Gerät wieder öffnen lässt. Das ist auch das Backup. Eine Audiodatei zum Anhören macht der [Export](#exportieren).

## Entwickeln

```bash
npm run check
```

Das prüft Stil, Typen und Unit-Tests. Für die Browsertests einmalig Chromium holen:

```bash
npx playwright install chromium
```

```bash
npm run e2e
```

- [ARCHITECTURE.md](ARCHITECTURE.md): Aufbau, Datenmodell, Entscheidungen mit Begründung
- [ROADMAP.md](ROADMAP.md): Phasen und nächste Schritte
- [docs/DESIGN.md](docs/DESIGN.md): Designkonzept und Regeln für neue Oberflächen
- [public/licenses/lame.txt](public/licenses/lame.txt): Lizenz des MP3-Encoders LAME (LGPL)
