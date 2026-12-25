# Harzer Wandernadel PWA

Map of the 222 numbered stamps of the Harzer Wandernadel. Select stamps, mark them as collected, and plan the
shortest hike between them.

    npm install
    npm run dev            # development
    npm test
    npm run build          # static site in dist/
    npm run preview        # serve dist/ locally, including the service worker
    npm run update-stamps  # refresh src/data/stamps.json from OpenStreetMap

`dist/` can be hosted on any static host and in any sub-path. Phones only allow location access and
installation over **HTTPS** (`localhost` is exempt).

## How it works

- **Languages**: German and English (`src/i18n.ts`). The app follows the browser language; the choice at the bottom
  of the list overrides it.
- **Data**: stamp positions come from OpenStreetMap (ODbL) and are bundled. Stamp 69 has a summer and a winter
  position. Special stamps (Sonderstempel) are not included.
- **Routes**: walking routes come from the public [BRouter](https://brouter.de) server, which receives the
  coordinates of the chosen points. `src/tour.ts` finds the shortest visiting order (up to 15 stamps).
- **Storage**: collected stamps and the current route are kept in the browser's `localStorage`, per device.
  Use "Save backup" in the list to move or protect them.
- **Offline**: the app, your stamps and the current route work offline. Map tiles are available offline only where
  you have viewed them before, because the tile providers do not allow bulk downloads.

## Deployment

Every push to `main` runs `.github/workflows/deploy.yml`, which tests, builds and publishes to GitHub Pages.

The published site is password protected: when `SITE_PASSWORD` is set during the build, the app is encrypted and
`gate/index.html` asks for the password to decrypt it in the browser. A device needs it only once. The password is
stored as the Actions secret `SITE_PASSWORD`; to change it, run `gh secret set SITE_PASSWORD` and re-run the workflow.
Only the app icon, its name and the service worker remain readable without it.
