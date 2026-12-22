# BEATFORGE

Eine Musikproduktionsumgebung im Browser. Beats Schritt für Schritt bauen, sofort hören, speichern, weiterarbeiten.

Aktueller Stand: **Phase 1** von 8. Was schon geht und was noch kommt, steht in [ROADMAP.md](ROADMAP.md).

## Starten

Voraussetzung: Node.js ab Version 20.19.

```bash
npm install
```

```bash
npm run dev
```

Dann <http://localhost:5173> öffnen. Am besten läuft BEATFORGE in Chrome oder Edge. Entwickelt und getestet ist es in Chromium, Firefox und Safari sind noch nicht geprüft.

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

Die Zeile am unteren Rand erklärt immer das Bedienelement unter dem Mauszeiger.

| Taste | Wirkung |
| --- | --- |
| Leertaste | Abspielen, Stopp |
| `1` bis `9` | Spur spielen, bei laufender Aufnahme aufnehmen (Umschalt: Akzent) |
| `R` / `L` / `M` | Aufnahme / Loop / Metronom |
| `Strg Z` / `Strg Umschalt Z` | Rückgängig / Wiederholen |
| `Strg D` | Pattern duplizieren |
| `Strg S` | Sofort speichern |
| Pfeile, `Enter`, `+`, `-`, `Entf` | Im Raster bewegen, setzen, Stärke ändern, löschen |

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
