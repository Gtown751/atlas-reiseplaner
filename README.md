# ATLAS Reiseplaner

Orte merken, auf der echten Google-Karte sehen und daraus eine Reise mit Tagesplan machen. Läuft als Web-App auf Android, iPhone und PC.

Beim ersten Start fragt die App nach einem eigenen Google-Maps-Schlüssel (Maps JavaScript API, Places API (New), Routes API). Schlüssel, Orte und Reisen bleiben im Browser.

```
npm install
npm test        # Planungslogik prüfen
npm run dev     # lokal starten
npm run build   # fertige Seite in dist/
```

- `src/app/plan.ts` verteilt Orte auf Tage (Wege, Öffnungszeiten, Essenszeiten)
- `src/app/parse.ts` erkennt Ortsnamen in eingefügtem Text
- `src/app/share.ts` packt eine Reise in einen Link
- `src/atlas/geo.ts` spricht mit Google
