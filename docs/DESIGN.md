# Designkonzept: Anlassfarben

Erhitzt ein Schmied blanken Stahl, läuft das Metall durch eine feste Farbfolge: Stroh, Bronze, Pflaume, Blau. Die Farbe verrät, wie viel Hitze im Stück steckt. BEATFORGE nimmt diese Skala als Maß für die Kraft eines Schlags.

Daraus folgt die eine Regel, an der alles hängt: **Farbe bedeutet Kraft.** Flächen, Knöpfe und Rahmen sind blanker Stahl und bleiben grau. Wer auf einen Beat schaut, sieht sofort, wo er leise und wo er hart ist.

## Farben

Definiert sind sie als Variablen in `src/styles.css`, je einmal für Tag und Nacht. Tailwinds Standardpalette ist abgeschaltet, eine fremde Farbe fällt also beim Bauen auf.

| Rolle | Tag | Nacht |
| --- | --- | --- |
| Grund, Fläche, erhaben, vertieft | `ground` `panel` `raised` `well` | gleich |
| Text: wichtig, normal, leise | `ink` `ink-2` `ink-3` | gleich |
| Kraft in acht Stufen | `heat-1` Stroh bis `heat-8` Blau | heller statt dunkler |
| Akzent | gebläuter Stahl | helles Anlassblau |
| Aufnahme | `record`, Rot | `record`, Rot |

- In beiden Themen hebt sich ein harter Schlag stärker vom Grund ab als ein leiser. Am Tag wird er dunkler, in der Nacht heller.
- Der Akzent markiert die eine wichtigste Handlung und die aktive Ansicht. Er ist dieselbe Farbe wie volle Kraft.
- Kraft steht nie nur in der Farbe: Die Füllhöhe des Felds zeigt sie auch, und Screenreader hören die Zahl.
- Text erreicht auf jeder Fläche mindestens 4,5 zu 1.
- Keine Verläufe zwischen Farbtönen, kein Leuchten, keine bunten Schatten.
- Was keine Kraft ist, bekommt auch keine Farbe: Roll, Chance und Timing sind im Editor grau, mit der Zahl daneben.
- Im Feld zeigt sich alles an der Form. Ein Roll ist in Streifen geschnitten, ein Schlag neben dem Raster sitzt versetzt, ein ungewisser Schlag ist nur schraffiert.

## Schrift

**Sofia Sans Semi Condensed** für die Oberfläche, **Extra Condensed** (`font-stamp`) für Zahlen im Transport, Taktnummern, Überschriften und das Logo. Die schmalen Formen erinnern an Schlagzahlen im Metall und sparen Platz, wo viele Spuren stehen. Zahlen, die sich ändern, haben feste Breite (`tabular`).

Drei Größen genügen: 12,5 px für Beiwerk, 14 px für Bedienung, 15 px für Text. Betont wird mit Stärke 500 und der Textfarbe. Satzanfang groß, Rest klein, keine Großbuchstabenzeilen.

## Form

- Radien: 4 px für Felder, 6 px für Bedienelemente, 10 px für Karten und Dialoge.
- Felder sind in die Fläche eingelassen, eine dunkle Kante oben genügt dafür. Karten schweben nicht.
- Trennlinien statt Kästen. Abstände auf dem 4-px-Raster.

## Wiederkehrende Zeichen

- **Pattern-Abdruck:** Jedes Projekt und jedes Pattern zeigt sein eigenes Muster im Kleinen. Man erkennt einen Beat, bevor man den Namen liest.
- **Ausgangsstreifen:** Der Pegel ist ein Stahlstreifen, der dort anläuft, wo es laut war.
- **Marke:** vier Felder, die von Stroh bis Blau ansteigen.

## Bedienung

Eine Geste, mehrere Richtungen, ohne Werkzeugwechsel:

- Klick setzt oder löscht.
- Halten und hoch oder runter ziehen formt die Kraft.
- Halten und seitlich ziehen malt oder löscht.
- Umschalt setzt einen Akzent, Alt einen Roll.

Die Hinweiszeile unten erklärt das Element unter dem Zeiger. Dadurch kommen die Bildschirme ohne Hilfetexte und Tooltips aus. Jedes neue Bedienelement bekommt ein `data-hint`.

Bewegung gibt es nur, wenn sie etwas zeigt: Ein gespielter Schlag blitzt auf, der Playhead läuft mit. Alles andere wechselt in 140 ms.

Rückgängig statt Rückfrage: Löschen passiert sofort und lässt sich zurückholen.

## Regeln für neue Ansichten

1. Farbe nur für Kraft oder Pegel. Spuren und Clips bekommen keine eigenen Farben, sie zeigen ihren Abdruck.
2. Jede Ansicht hat einen Gegenstand, der Platz und Farbe bekommt. Der Rest tritt zurück.
3. Was noch nicht funktioniert, ist gesperrt und sagt, wann es kommt.
4. Zählzeiten stehen in allen Spuren exakt untereinander, egal welches Raster eine Spur hat.
5. Beschriftungen in der Oberfläche sind englisch, kurz und ohne Ausrufezeichen.
