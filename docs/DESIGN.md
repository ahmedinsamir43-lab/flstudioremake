# Designkonzept: Werkstatt bei Nacht

BEATFORGE sieht aus wie ein Werkzeugtisch, an dem nachts gearbeitet wird. Tisch und Werkzeug sind schiefergrauer Stahl und treten zurück. Farbe haben nur die Werkstücke: Jede Spur ist ein eigenes Metall.

Daraus folgen zwei Regeln, an denen alles hängt:

1. **Die Farbe sagt, welche Spur es ist.** Kick, Hi-Hat und Pad erkennt man in jeder Ansicht am selben Ton.
2. **Die Menge der Farbe sagt, wie viel Kraft dahintersteckt.** Ein harter Schlag füllt sein Feld, ein leiser nur den unteren Rand.

## Vorbild und Eigenes

Die Arbeitsweise orientiert sich an FL Studio: eine dunkle, dichte Oberfläche, Spuren mit Reglern direkt neben dem Raster, eine Piano Roll mit Anschlagstärke darunter, alles Wichtige ohne Umweg erreichbar. Das ist Inspiration, keine Kopie. Farben, Formen, Symbole, Beschriftungen und Logo sind eigene, und so soll es bleiben. Nichts aus FL Studio wird übernommen oder nachgezeichnet.

## Farben

Definiert sind sie als Variablen in `src/styles.css`, je einmal für Nacht und Tag. Nacht ist die Voreinstellung. Tailwinds Standardpalette ist abgeschaltet, eine fremde Farbe fällt also beim Bauen auf.

| Rolle | Variablen |
| --- | --- |
| Flächen von tief nach hoch | `well` `ground` `panel` `bar` `raised` |
| Leere Felder, jede zweite Viertel anders | `pad` `pad-alt` |
| Text: wichtig, normal, leise | `ink` `ink-2` `ink-3` |
| Spuren: Rost, Glut, Messing, Moos, Grünspan, Kobalt, Indigo, Violett, Pflaume, Asche | `track-*` |
| Akzent, Bernstein | `accent` |
| Aufnahme | `record` |
| Pegel in acht Stufen | `heat-1` bis `heat-8` |

- Eine Spur bekommt ihre Farbe aus der Kategorie ihres Sounds. Im Spurmenü lässt sie sich ändern. `trackStyle` setzt sie einmal am Behälter, darunter heißt sie überall `track`.
- Der Akzent markiert die eine wichtigste Handlung, die aktive Ansicht, den Fokus und eingeschaltete Schalter. Er ist nie Dekoration.
- Eingeschaltete Schalter liegen vertieft, mit bernsteinfarbenem Symbol. Der gewählte Wert in einer Gruppe liegt erhaben.
- Die Anlassfarben des Stahls (Stroh bis Blau) gehören dem Ausgangsstreifen und dem Logo. Dort bedeuten sie Pegel.
- Nichts steht nur in der Farbe: Kraft zeigt auch die Füllhöhe, Spuren haben Nummer und Namen, und Screenreader hören die Zahl.
- Text erreicht auf jeder Fläche mindestens 4,5 zu 1, Schrift auf Spurfarben ebenso.
- Keine Verläufe zwischen Farbtönen, kein Leuchten, keine bunten Schatten.
- Im Feld zeigt sich alles Weitere an der Form. Ein Roll ist in Streifen geschnitten, ein Schlag neben dem Raster sitzt versetzt, ein ungewisser Schlag ist nur schraffiert.

## Schrift

**Sofia Sans Semi Condensed** für die Oberfläche, **Extra Condensed** (`font-stamp`) für Zahlen im Transport, Taktnummern, Überschriften und das Logo. Die schmalen Formen erinnern an Schlagzahlen im Metall und sparen Platz, wo viele Spuren stehen. Zahlen, die sich ändern, haben feste Breite (`tabular`).

Drei Größen genügen: 12,5 px für Beiwerk, 14 px für Bedienung, 15 px für Text. Betont wird mit Stärke 500 und der Textfarbe. Satzanfang groß, Rest klein, keine Großbuchstabenzeilen.

## Form

- Radien: 4 px für Felder, 6 px für Bedienelemente, 10 px für Karten und Dialoge.
- Eingaben und Anzeigen sind in die Fläche eingelassen, Knöpfe stehen heraus. Eine Kante genügt dafür.
- Trennlinien statt Kästen. Abstände auf dem 4-px-Raster.
- Dicht, aber geordnet: Zeilen sind 28 bis 40 px hoch, Regler, Namen und Felder stehen in festen Spalten.

## Wiederkehrende Zeichen

- **Lampe:** der schmale Streifen vor jeder Spur. Leuchtet er in ihrer Farbe, ist sie zu hören. Ein Klick schaltet sie stumm.
- **Pattern-Abdruck:** Jedes Projekt und jedes Pattern zeigt sein eigenes Muster im Kleinen, in den Farben der Spuren. Man erkennt einen Beat, bevor man den Namen liest.
- **Ausgangsstreifen:** Der Pegel ist ein Stahlstreifen, der dort anläuft, wo es laut war.
- **Bild zum Effekt:** Jeder Effekt zeichnet, was er mit dem Klang tut, in der Farbe seines Kanals: die Kurve des Equalizers, die Echos auf den Zählzeiten, den Raum über die Zeit. Weiß ist der Klang vorher.
- **Marke:** vier Felder, die von Stroh bis Blau ansteigen.

## Bedienung

Oben steht, was immer gilt: Datei, Transport, Ausgang, darunter die Ansichten. Links liegt die Bibliothek, in der Mitte der Editor, rechts klappt auf, was zur Spur gehört.

Eine Geste, mehrere Richtungen, möglichst ohne Werkzeugwechsel:

| | Step Sequencer | Piano Roll | Arrangement |
| --- | --- | --- | --- |
| Klick | setzt oder löscht | setzt | setzt das gewählte Pattern |
| Ziehen | hoch, runter formt die Kraft, seitlich malt | nach rechts hält die Note länger | nach rechts wiederholt das Pattern |
| Alt | Roll | ohne Raster, auch neben der Tonart | ohne Raster |
| Umschalt | Akzent | kopiert beim Ziehen | kopiert beim Ziehen |

In der Bibliothek und bei den Akkorden gilt dasselbe: **einmal drücken hört, doppelklicken benutzt.**

Die Hinweiszeile unten erklärt das Element unter dem Zeiger. Dadurch kommen die Bildschirme ohne Hilfetexte und Tooltips aus. Jedes neue Bedienelement bekommt ein `data-hint`.

Im Mixer gilt für jeden Regler: ziehen ändert, Umschalt macht feiner, Doppelklick setzt zurück, Rechtsklick automatisiert. Einmal auf den Namen eines Sends klicken schaltet ihn ein. Ein Punkt im Akzent neben einem Regler heißt: Den bewegt der Song.

Bewegung gibt es nur, wenn sie etwas zeigt: Ein gespielter Schlag blitzt auf, der Playhead läuft mit. Alles andere wechselt in 140 ms.

Rückgängig statt Rückfrage: Löschen passiert sofort und lässt sich zurückholen.

## Regeln für neue Ansichten

1. Farbe nur für Spuren und Pegel, dazu der Akzent. Clips im Arrangement tragen die Farbe ihres Patterns, Kanäle im Mixer die ihrer Spur.
2. Jede Ansicht hat einen Gegenstand, der Platz und Farbe bekommt. Der Rest tritt zurück.
3. Was noch nicht funktioniert, ist gesperrt und sagt, wann es kommt.
4. Zählzeiten stehen in allen Spuren exakt untereinander, egal welches Raster eine Spur hat.
5. Beschriftungen in der Oberfläche sind englisch, kurz und ohne Ausrufezeichen.
