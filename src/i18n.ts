export type Lang = 'en' | 'de'

const en = {
  // header and map
  showOnMap: 'Show on map',
  all: 'All',
  open: 'Open',
  collected: 'Collected',
  notCollected: 'Not collected',
  list: 'List',
  score: (total: number) => `of ${total}`,
  mapLabel: 'Map of stamp locations',
  showLocation: 'Show my location',
  hikingMap: 'Hiking map',
  standardMap: 'Standard map',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  panelLabel: 'Selection and route',
  markerLabel: (stamp: string, collected: boolean, selected: boolean) =>
    `${stamp}, ${collected ? 'collected' : 'not collected'}${selected ? ', selected' : ''}`,
  // list
  allStamps: 'All stamps',
  searchHint: 'Search by name or number',
  search: 'Search stamps',
  done: 'Done',
  noMatch: 'No stamps match.',
  saveBackup: 'Save backup',
  restoreBackup: 'Restore backup',
  restored: (n: number) => (n === 1 ? 'Restored 1 stamp from the backup.' : `Restored ${n} stamps from the backup.`),
  notABackup: 'This file is not a Stempelrunde backup.',
  collectedState: (stamp: string) => `${stamp}: collected`,
  unofficial: 'Unofficial private project, not affiliated with the Harzer Wandernadel.',
  dataSource: 'Stamp data: ',
  osmCredit: '© OpenStreetMap contributors (ODbL)',
  // selection
  intro: 'Tap stamps on the map to select them. Then mark them as collected or plan a hike between them.',
  nSelected: (n: number) => `${n} stamps selected`,
  collectedOn: (date: string) => `Collected on ${date}. `,
  notYet: 'Not collected yet. ',
  about: 'About this stamp',
  removeFromSelection: (stamp: string) => `Remove ${stamp} from selection`,
  planRoute: 'Plan route',
  selectAnother: 'Select another stamp to plan a route',
  markCollected: 'Mark collected',
  markNotCollected: 'Mark not collected',
  clearSelection: 'Clear selection',
  // planning
  start: 'Start',
  startAnywhere: 'Anywhere',
  startBest: 'Best stamp',
  startMe: 'My location',
  startMap: 'Pick on map',
  pickHint: 'Tap the map where you want to start, for example a car park.',
  finding: 'Finding the shortest route…',
  legsChecked: (n: number) => (n === 1 ? '1 connection checked' : `${n} connections checked`),
  asking: 'Asking the routing server',
  cancel: 'Cancel',
  // route
  roundTrip: 'Round trip',
  oneWay: 'One way',
  oneWayHike: 'One-way hike',
  trip: 'Trip',
  paths: 'Paths',
  preferTrails: 'Prefer trails',
  shortest: 'Shortest',
  updateRoute: (n: number) => `Update route to ${n} selected`,
  follow: 'Follow this route',
  maybeShorter: 'With this many stamps, a slightly shorter order may exist.',
  reverse: 'Reverse',
  exportGpx: 'Export GPX',
  discard: 'Discard route',
  gpxName: (length: string) => `Harz hike ${length}`,
  gpxFile: 'harz-hike.gpx',
  // following
  waiting: 'Waiting for your location…',
  offRoute: (dist: string) => `You are ${dist} away from the route.`,
  arrived: 'You have reached the end of the route',
  toStop: (stop: string) => `to ${stop}`,
  toLoopEnd: 'to the start, closing the loop',
  toEnd: 'to the end',
  left: (rest: string, total: string) => `${rest} of ${total} left`,
  markNear: (stamp: string) => `Mark ${stamp} as collected`,
  centerOnMe: 'Center on me',
  wholeRoute: 'Whole route',
  stopFollowing: 'Stop following',
  // problems
  notStored: 'Your browser refused to store this. Changes will be lost when you close the app.',
  noLocationPick: 'Your location is not available. Pick the start on the map instead.',
  tooMany: (max: number) => `Routes can have up to ${max} stamps.`,
  planFailed: 'Something went wrong while planning the route.',
  noGeolocation: 'This device does not provide a location.',
  locationBlocked: 'Location access is blocked. Allow it in your browser settings.',
  noSignal: 'Still waiting for a location signal.',
  offline: 'You are offline. Planning a route needs a connection.',
  noAnswer: 'The routing server did not answer. Please try again in a moment.',
  busy: 'The routing server is busy. Please try again in a moment.',
  noRoute: 'No walking route was found between two of these points.',
}

export type Texts = typeof en

const de: Texts = {
  showOnMap: 'Auf der Karte zeigen',
  all: 'Alle',
  open: 'Offen',
  collected: 'Gesammelt',
  notCollected: 'Offen',
  list: 'Liste',
  score: (total) => `von ${total}`,
  mapLabel: 'Karte der Stempelstellen',
  showLocation: 'Meinen Standort zeigen',
  hikingMap: 'Wanderkarte',
  standardMap: 'Standardkarte',
  zoomIn: 'Vergrößern',
  zoomOut: 'Verkleinern',
  panelLabel: 'Auswahl und Route',
  markerLabel: (stamp, collected, selected) =>
    `${stamp}, ${collected ? 'gesammelt' : 'noch offen'}${selected ? ', ausgewählt' : ''}`,
  allStamps: 'Alle Stempelstellen',
  searchHint: 'Name oder Nummer suchen',
  search: 'Stempelstellen suchen',
  done: 'Fertig',
  noMatch: 'Keine passende Stempelstelle.',
  saveBackup: 'Sichern',
  restoreBackup: 'Wiederherstellen',
  restored: (n) => (n === 1 ? '1 Stempel aus der Sicherung übernommen.' : `${n} Stempel aus der Sicherung übernommen.`),
  notABackup: 'Diese Datei ist keine Stempelrunde-Sicherung.',
  collectedState: (stamp) => `${stamp}: gesammelt`,
  unofficial: 'Inoffizielles, privates Projekt ohne Verbindung zur Harzer Wandernadel.',
  dataSource: 'Stempeldaten: ',
  osmCredit: '© OpenStreetMap-Mitwirkende (ODbL)',
  intro: 'Tippe Stempelstellen auf der Karte an, um sie auszuwählen. Dann kannst du sie als gesammelt markieren oder eine Wanderung planen.',
  nSelected: (n) => `${n} Stempelstellen ausgewählt`,
  collectedOn: (date) => `Gesammelt am ${date}. `,
  notYet: 'Noch nicht gesammelt. ',
  about: 'Mehr zu dieser Stempelstelle',
  removeFromSelection: (stamp) => `${stamp} aus der Auswahl entfernen`,
  planRoute: 'Route planen',
  selectAnother: 'Für eine Route weitere Stelle wählen',
  markCollected: 'Als gesammelt markieren',
  markNotCollected: 'Als offen markieren',
  clearSelection: 'Auswahl aufheben',
  start: 'Start',
  startAnywhere: 'Beliebig',
  startBest: 'Beste Stelle',
  startMe: 'Mein Standort',
  startMap: 'Auf Karte',
  pickHint: 'Tippe auf der Karte an, wo du starten möchtest, zum Beispiel auf einen Parkplatz.',
  finding: 'Kürzeste Route wird gesucht…',
  legsChecked: (n) => (n === 1 ? '1 Verbindung geprüft' : `${n} Verbindungen geprüft`),
  asking: 'Routenserver wird angefragt',
  cancel: 'Abbrechen',
  roundTrip: 'Rundweg',
  oneWay: 'Einfacher Weg',
  oneWayHike: 'Streckenwanderung',
  trip: 'Tour',
  paths: 'Wege',
  preferTrails: 'Wanderwege',
  shortest: 'Kürzeste',
  updateRoute: (n) => `Route neu planen (${n} ausgewählt)`,
  follow: 'Route folgen',
  maybeShorter: 'Bei so vielen Stempelstellen gibt es eventuell eine etwas kürzere Reihenfolge.',
  reverse: 'Umkehren',
  exportGpx: 'GPX exportieren',
  discard: 'Route verwerfen',
  gpxName: (length) => `Harzwanderung ${length}`,
  gpxFile: 'harzwanderung.gpx',
  waiting: 'Warte auf deinen Standort…',
  offRoute: (dist) => `Du bist ${dist} von der Route entfernt.`,
  arrived: 'Du hast das Ende der Route erreicht',
  toStop: (stop) => `bis ${stop}`,
  toLoopEnd: 'zurück bis zum Start',
  toEnd: 'bis zum Ziel',
  left: (rest, total) => `Noch ${rest} von ${total}`,
  markNear: (stamp) => `${stamp} als gesammelt markieren`,
  centerOnMe: 'Auf mich zentrieren',
  wholeRoute: 'Ganze Route',
  stopFollowing: 'Beenden',
  notStored: 'Dein Browser konnte das nicht speichern. Änderungen gehen verloren, wenn du die App schließt.',
  noLocationPick: 'Dein Standort ist nicht verfügbar. Wähle den Start stattdessen auf der Karte.',
  tooMany: (max) => `Eine Route kann höchstens ${max} Stempelstellen haben.`,
  planFailed: 'Beim Planen der Route ist etwas schiefgegangen.',
  noGeolocation: 'Dieses Gerät liefert keinen Standort.',
  locationBlocked: 'Der Standortzugriff ist blockiert. Erlaube ihn in den Browsereinstellungen.',
  noSignal: 'Noch kein Standortsignal.',
  offline: 'Du bist offline. Zum Planen einer Route brauchst du eine Verbindung.',
  noAnswer: 'Der Routenserver antwortet nicht. Bitte versuche es gleich noch einmal.',
  busy: 'Der Routenserver ist überlastet. Bitte versuche es gleich noch einmal.',
  noRoute: 'Zwischen zwei dieser Punkte wurde kein Fußweg gefunden.',
}

const KEY = 'hwn-lang'

function initial(): Lang {
  try {
    const stored = localStorage.getItem(KEY)
    if (stored === 'en' || stored === 'de') return stored
  } catch {
    // Storage is blocked; fall back to the browser language.
  }
  return navigator.language.toLowerCase().startsWith('de') ? 'de' : 'en'
}

export let lang: Lang = initial()
export let t: Texts = lang === 'de' ? de : en

export function setLang(next: Lang) {
  lang = next
  t = next === 'de' ? de : en
  try {
    localStorage.setItem(KEY, next)
  } catch {
    // Applies until the app is closed.
  }
}
