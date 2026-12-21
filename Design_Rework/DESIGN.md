# Mensaplan: Gestaltung

Stand: v77, Dezember 2026. Quelle der Werte: `tailwind.config.js` und `input.css`.

## 1. Leitlinien

1. **Das erste Gericht steht ohne Scrollen auf dem Bildschirm.** Kopf, Datum und Filter bleiben zusammen unter 200 px.
2. **Anlehnung an das KStW:** Gelb, Anthrazit, Weiß, Schrift Ubuntu, runde Knöpfe. Keine Verläufe, keine Schatten, keine Emojis als Icons.
3. **Text statt Plaketten.** Ernährung, Tierart, Theke und Uhrzeit stehen in einer Zeile, getrennt durch „ · “.
4. **Farbe hat eine Bedeutung.** Gelb heißt „gewählt“, „heute“ oder „wichtig“. Der Balken links am Gericht zeigt die Menülinie. Die Linienfarben werden nie für Text benutzt.
5. **Nichts bewegt sich von selbst.** Meldungen der Mensen laufen auf den Bildschirmen vor Ort durch, in der App stehen sie still und vollständig da (WCAG 2.2.2).
6. **Die App ist inoffiziell** und sagt das in der Fußzeile, mit Link zum offiziellen Speiseplan.

## 2. Farben

| Zweck | Hell | Dunkel |
|---|---|---|
| Hintergrund | `paper` #F6F6F3 | `night` #1B1C1C |
| Karte, Dialog | `card` #FFFFFF | `nightcard` #272828 |
| Text | `ink` #272727 | `nighttext` #F6F6F3 |
| Nebentext | `muted` #5C5E5E | `nightmuted` #BDBEBA |
| Linien | `line` #DEDDD8 | `nightline` #454747 |
| Kopfzeile | `sun` #FFD600 | `night` #1B1C1C |
| Gewählter Filter | `anthracite` #323434, Schrift weiß | `sun` #FFD600, Schrift `ink` |
| Vegan/Vegetarisch als Text | `vegan` #2B6E0A | `vegan-dark` #9AD67A |

Amtliche Linienfarben (nur Balken und Punkte): Grün #439E13, Blau #0B83A8, Orange #D07102, Grau #7C796A, Rot #C92423, Gelb #E8B923.

Text hat mindestens 4,5:1 Kontrast, in beiden Farbschemata.

## 3. Schrift

Ubuntu (300, 400, 500, 700), lokal ausgeliefert, Lizenz in `fonts/UBUNTU-LICENSE.txt`.

| Verwendung | Größe | Gewicht |
|---|---|---|
| Tag, Mensa, Dialogtitel | 20 px | 500 |
| Gericht, Abschnitt in den Einstellungen | 17 px | 500 |
| Fließtext, Formular | 15 px | 400 |
| Zusatzangaben | 13–14 px | 400 |

## 4. Bausteine (`input.css`)

| Klasse | Zweck |
|---|---|
| `btn` mit `btn-primary`, `btn-dark`, `btn-secondary`, `btn-danger` | Knöpfe, mindestens 44 px hoch |
| `chip` | Filter und Auswahl, aktiv über `aria-pressed="true"` |
| `day-btn` | Tag in der Datumsleiste |
| `card` | Gericht oder Liste |
| `notice-strip` | Meldung der Mensa |
| `warn-box` | Allergenhinweis |
| `form-section`, `form-title`, `form-row` | Einstellungen: flache Liste mit Trennlinien, keine Karten in Karten |
| `dialog-*` | Dialoge, auf dem Handy bildschirmfüllend, wenn der Inhalt lang ist |

## 5. Bereiche

- **Speiseplan:** Mensa mit Öffnungszeit, darunter die Meldung, dann Hauptgerichte, Meisterwerk, Buffet, Beilagen und Desserts. Beilagen und Desserts zeigen drei Zeilen, der Rest ist aufklappbar. Beilagenrechner, Tablett, Kalender und Teilen liegen hinter „Mehr“.
- **Einstellungen:** Mensen, Ernährung (mit „Ich esse nicht:“), Allergene, Preise, Sprache, Darstellung, App installieren, Zurücksetzen.
- **Archiv:** beantwortet eine Frage: Wann gab es ein Gericht, wie oft, und wann kommt es wieder? Dazu ein Preisverlauf.

## 6. Feste Regeln

- Gerichte ohne Allergenangaben werden nie ausgeblendet, sondern mit Hinweis gezeigt (`.agents/AGENTS.md`).
- Fehlt ein Preis, steht „Preis laut Aushang“, nie „0,00 €“.
- Texte aus der Schnittstelle immer mit `escapeHtml` ausgeben.
