# Stempelrunde

A PWA for the Harzer Wandernadel: a map of its 222 numbered stamps. Select stamps, mark them as collected, and plan the
shortest hike between them.

**Unofficial:** this is a private hobby project. It is not affiliated with or endorsed by the organisers of the
Harzer Wandernadel. The name is used only to describe what the app is for.

    npm install
    npm run dev            # development
    npm test
    npm run build          # static site in dist/
    npm run preview        # serve dist/ locally, including the service worker
    npm run update-stamps  # refresh src/data/stamps.json from OpenStreetMap
    npm run update-routes  # recompute public/routes/ (about 45 minutes, needs Java 17+)

`dist/` can be hosted on any static host and in any sub-path. Phones only allow location access and
installation over **HTTPS** (`localhost` is exempt).

## How it works

- **Languages**: German and English (`src/i18n.ts`). The app follows the browser language; the choice at the bottom
  of the list overrides it.
- **Data**: stamp positions come from OpenStreetMap (ODbL) and are bundled. Stamp 69 has a summer and a winter
  position. Special stamps (Sonderstempel) are not included.
- **Routes**: `src/tour.ts` finds the shortest visiting order (up to 15 stamps). Walking distances between all stamps
  and the paths to each stamp's 30 nearest neighbours are precomputed with [BRouter](https://brouter.de) and shipped in
  `public/routes/`. Everything else, such as routes from your own location, is requested from the public BRouter
  server, which then receives the coordinates of those points.
- **Updating**: after `npm run update-stamps`, run `npm run update-routes` as well; the tests fail if a stamp has no
  precomputed distances. Only new or moved stamps are computed. Delete `.cache/brouter` first to use fresh map data,
  about once or twice a year.
- **Storage**: collected stamps and the current route are kept in the browser's `localStorage`, per device.
  Use "Save backup" in the list to move or protect them. "Import list" marks stamps as collected from a pasted list of
  their numbers (`1, 2, 17`), for example from another app.
- **App updates**: a new version is downloaded in the background and offered in a banner; it starts only when the user
  taps "Update" or after the app has been closed completely (`src/update.ts`). The app looks for one on launch, when it
  returns to the foreground (at most hourly), and on "Check for updates" at the bottom of the list.
- **Offline**: the app, your stamps and the current route work offline. Map tiles are available offline only where
  you have viewed them before, because the tile providers do not allow bulk downloads.

## Data licence

The stamp data in `src/data/stamps.json` and the routes in `public/routes/` are derived from [OpenStreetMap](https://www.openstreetmap.org/copyright),
© OpenStreetMap contributors, and are available under the
[Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/). If you publish an adapted version
of this data, you must credit OpenStreetMap and keep it under the ODbL. `scripts/update-stamps.mjs` shows how it was
extracted. This licence covers the data only, not the source code.

## Deployment

Every push to `main` runs `.github/workflows/deploy.yml`, which tests, builds and publishes to GitHub Pages.

The published site is password protected: when `SITE_PASSWORD` is set during the build, the app is encrypted and
`gate/index.html` asks for the password to decrypt it in the browser. A device needs it only once. The password is
stored as the Actions secret `SITE_PASSWORD`; to change it, run `gh secret set SITE_PASSWORD` and re-run the workflow.
Only the app icon, its name, the service worker and the precomputed routes remain readable without it.
