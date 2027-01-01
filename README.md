# Tastenweg

Klavier-Lernapp in einer einzigen HTML-Datei. Sie läuft über GitHub Pages in Chrome und verbindet sich per Bluetooth mit einem Digitalpiano.

- `index.html` ist die ganze App. Es gibt keinen Build-Schritt. `jsqr.js` liest QR-Codes in Browsern, die das nicht selbst können.
- `erkennung/` wandelt Mikrofonaufnahmen in Noten um, direkt im Browser. Die App lädt den Ordner erst, wenn du ihn brauchst.
  - `erkennung/klavier/` ist der Standard: das Klaviermodell [Transkun 2.0](https://github.com/Yujia-Yan/Transkun) (MIT), ausgeführt mit [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT). Der Rechenkern kommt von jsDelivr und wird anhand seiner Prüfsumme geprüft. Beim ersten Mal werden rund 36 MB geladen, danach liegen sie im Browser.
  - `erkennung/erkennung.js` ist der Ersatz, falls das Klaviermodell nicht lädt oder zu langsam ist: [Basic Pitch](https://github.com/spotify/basic-pitch) von Spotify (Apache-2.0). Nur wer `quelle.js` ändert, muss dort `npm i && npm run build` ausführen.
- «Play» zählt zuerst vor oder wartet auf den ersten Tastendruck (Einstellungen, «Mitspielen»), danach lässt sich mitspielen, ohne dass das Stück anhält. Das Tempo ist für jedes Stück von 30 bis 120 % wählbar.
- Zu jedem eigenen Stück lässt sich ein Liedtext einfügen (Knopf «Liedtext»). Er wird mit der Aufnahme gespeichert, nicht in diesem Repository.
- Dieses Repository ist öffentlich und enthält nur den Code. Persönliche Daten, API-Schlüssel und Token gehören nicht hierher.
- Aufnahmen, Gespräche, Bestwerte und Einstellungen liegen im Browser. In den Einstellungen lässt sich unter «Daten und Geräte» ein privates GitHub-Repository verbinden, das sie zusätzlich speichert.
- Ist der Abgleich auf einem Gerät eingerichtet, überträgt ihn ein QR-Code auf ein weiteres. Der Inhalt ist verschlüsselt, der Code dazu wird von Hand eingetippt.

## Aufbau des Daten-Repositorys

| Datei | Inhalt |
|---|---|
| `aufnahmen/<id>.json` | eine Aufnahme oder ein gespeicherter Vorschlag |
| `gespraeche/<schlüssel>.json` | ein Gespräch mit Claude samt Bildern |
| `einstellungen.json` | Einstellungen, Tastenfolgen, Favoriten und Bestwerte |

Haben zwei Geräte dieselbe Aufnahme oder dasselbe Gespräch geändert, bleiben beide Fassungen erhalten, eine davon mit dem Zusatz «(anderes Gerät)».
