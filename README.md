# BEATFORGE

Eine Musikproduktionsumgebung im Browser. Beats Schritt für Schritt bauen, sofort hören, speichern, weiterarbeiten.

Aktueller Stand: **Phase 2** von 8. Was schon geht und was noch kommt, steht in [ROADMAP.md](ROADMAP.md).

## Starten

Voraussetzung: Node.js ab Version 20.19.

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

1. Auf der Startseite links eine Vorlage wählen, **Listen** drücken, dann **Create project**.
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

## Speichern

Jede Änderung landet nach einer halben Sekunde in der Datenbank des Browsers (IndexedDB). Die Projekte gehören damit zu diesem Browser auf diesem Gerät. Über **File → Save to a file** entsteht eine `.beatforge`-Datei, die sich auf jedem Gerät wieder öffnen lässt. Das ist auch das Backup.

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
