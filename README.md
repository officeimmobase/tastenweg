# Tastenweg

Klavier-Lernapp in einer einzigen HTML-Datei. Sie läuft über GitHub Pages in Chrome und verbindet sich per Bluetooth mit einem Digitalpiano.

- `index.html` ist die ganze App. Es gibt keinen Build-Schritt. `jsqr.js` liest QR-Codes in Browsern, die das nicht selbst können.
- Dieses Repository ist öffentlich und enthält nur den Code. Persönliche Daten, API-Schlüssel und Token gehören nicht hierher.
- Aufnahmen, Gespräche, Bestwerte und Einstellungen liegen im Browser. In den Einstellungen lässt sich unter «Automatischer Abgleich» ein privates GitHub-Repository verbinden, das sie zusätzlich speichert.
- Ist der Abgleich auf einem Gerät eingerichtet, überträgt ihn ein QR-Code auf ein weiteres. Der Inhalt ist verschlüsselt, der Code dazu wird von Hand eingetippt.

## Aufbau des Daten-Repositorys

| Datei | Inhalt |
|---|---|
| `aufnahmen/<id>.json` | eine Aufnahme oder ein gespeicherter Vorschlag |
| `gespraeche/<schlüssel>.json` | ein Gespräch mit Claude samt Bildern |
| `einstellungen.json` | Einstellungen, Tastenfolgen, Favoriten und Bestwerte |

Haben zwei Geräte dieselbe Aufnahme oder dasselbe Gespräch geändert, bleiben beide Fassungen erhalten, eine davon mit dem Zusatz «(anderes Gerät)».
