import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import './style.css'
import { distance, hikingHours, type LatLon } from './geo'
import { baked, loadBaked } from './baked'
import { RoutingError, type Profile } from './brouter'
import { locateOnRoute, planRoute, reverseRoute, rotateLoop, toGpx, type Route, type Stop } from './route'
import { lang, setLang, t, type Lang } from './i18n'
import { load, parseBackup, parseStampList, save, stampById, stamps, TOTAL, type Stamp } from './store'
import { applyUpdate, buildTime, checkForUpdate, watchForUpdates } from './update'

const MAX_STOPS = 15
const NEAR_STAMP = 60 // m
const OFF_ROUTE = 80 // m

type Filter = 'all' | 'open' | 'collected'
type StartMode = 'any' | 'me' | 'map'

const saved = load()
const selected = new Set<string>()
let filter: Filter = 'all'
let round = true
let profile: Profile = 'hiking-mountain'
let startMode: StartMode = 'any'
let startPoint: LatLon | null = null
let pickingStart = false
let planning: AbortController | null = null
let legsLoaded = 0
let me: (LatLon & { accuracy: number }) | null = null
let offRoute = 0
let followMap = true

// ---------- helpers ----------

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

type Child = Node | string | false | null | undefined
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Omit<HTMLElementTagNameMap[K], 'style'>> & { attrs?: Record<string, string> } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  const { attrs, ...rest } = props
  Object.assign(node, rest)
  for (const [k, v] of Object.entries(attrs ?? {})) node.setAttribute(k, v)
  node.append(...children.filter((c): c is Node | string => !!c))
  return node
}

const button = (label: string, onclick: () => void, className = '', disabled = false) =>
  el('button', { textContent: label, onclick, className, disabled })

function segments<T extends string>(label: string, options: [T, string][], value: T, onpick: (v: T) => void) {
  return el(
    'div',
    { className: 'segments', attrs: { role: 'group', 'aria-label': label } },
    ...options.map(([v, text]) =>
      el('button', { textContent: text, onclick: () => onpick(v), attrs: { 'aria-pressed': String(v === value) } }),
    ),
  )
}

const decimal = (n: number) => n.toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const km = (m: number) => (m < 950 ? `${Math.round(m / 10) * 10} m` : `${decimal(m / 1000)} km`)
function duration(hours: number) {
  const min = Math.round((hours * 60) / 5) * 5
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`
}

let toastTimer = 0
function toast(text: string) {
  const box = $('toast')
  // Reopening moves it to the top layer, above the list dialog.
  box.hidePopover()
  box.showPopover()
  box.textContent = text
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => box.hidePopover(), 5000)
}

function download(name: string, type: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  el('a', { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

const isCollected = (s: Stamp) => String(s.num) in saved.collected
const stopName = (s: Stop) => {
  const stamp = s.id && stampById.get(s.id)
  return stamp ? `${stamp.num} ${stamp.name}` : t.start
}
const isShown = (s: Stamp) => filter === 'all' || (filter === 'collected') === isCollected(s)

function persist() {
  if (!save(saved)) toast(t.notStored)
}

// ---------- map ----------

const map = L.map('map', { zoomControl: false, maxZoom: 18 })
map.attributionControl.setPrefix(false).setPosition('topright')

const osm = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
const topo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
  maxNativeZoom: 17,
  maxZoom: 18,
  crossOrigin: true,
  attribution: `${osm}, SRTM | Map: © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA) | Routes: <a href="https://brouter.de">BRouter</a>`,
}).addTo(map)
const standard = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 18,
  crossOrigin: true,
  attribution: `${osm} | Routes: <a href="https://brouter.de">BRouter</a>`,
})

let controls: L.Control[] = []
function renderMapControls() {
  controls.forEach((c) => c.remove())
  controls = [L.control.layers({ [t.hikingMap]: topo, [t.standardMap]: standard }, {}, { position: 'topright' })]
  if (matchMedia('(pointer: fine)').matches) {
    controls.unshift(L.control.zoom({ position: 'topright', zoomInTitle: t.zoomIn, zoomOutTitle: t.zoomOut }))
  }
  controls.forEach((c) => c.addTo(map))
}

const routeCasing = L.polyline([], { color: '#fff', weight: 9, opacity: 0.9, interactive: false }).addTo(map)
const routeLine = L.polyline([], { color: '#b3126b', weight: 5, interactive: false }).addTo(map)
const startMarker = L.marker([0, 0], {
  icon: L.divIcon({ className: 'start-pin', html: 'Start', iconSize: [44, 24] }),
  interactive: false,
  keyboard: false,
  zIndexOffset: 500,
})
const meAccuracy = L.circle([0, 0], { radius: 0, stroke: false, fillColor: '#1668c9', fillOpacity: 0.15, interactive: false })
const meMarker = L.marker([0, 0], {
  icon: L.divIcon({ className: 'me', iconSize: [20, 20] }),
  interactive: false,
  keyboard: false,
  zIndexOffset: 1000,
})

const markers = new Map<string, L.Marker>()
for (const s of stamps) {
  const marker = L.marker([s.lat, s.lon], {
    icon: L.divIcon({ className: 'stamp', html: `<span>${s.num}</span>`, iconSize: [36, 36] }),
    title: `${s.num} ${s.name}`,
  })
  marker.on('click', () => (pickingStart ? setStartPoint(s) : toggleSelect(s)))
  marker.on('add', () => paintMarker(s))
  markers.set(s.id, marker)
}

function paintMarker(s: Stamp) {
  const node = markers.get(s.id)!.getElement()
  if (!node) return
  const order = saved.route ? saved.route.stops.findIndex((stop) => stop.id === s.id) : -1
  const on = selected.has(s.id)
  node.classList.toggle('collected', isCollected(s))
  node.classList.toggle('selected', on || order >= 0)
  node.dataset.order = order >= 0 ? String(order + 1) : ''
  node.setAttribute('aria-label', t.markerLabel(`${s.num} ${s.name}`, isCollected(s), on))
  markers.get(s.id)!.setZIndexOffset(on || order >= 0 ? 400 : 0)
}

function renderMarkers() {
  for (const s of stamps) {
    const marker = markers.get(s.id)!
    // Selected stamps and route stops stay visible whatever the filter says.
    const show = isShown(s) || selected.has(s.id) || !!saved.route?.stops.some((stop) => stop.id === s.id)
    if (show && !map.hasLayer(marker)) marker.addTo(map)
    else if (!show && map.hasLayer(marker)) marker.remove()
    else paintMarker(s)
  }
}

function renderRoute() {
  const line = (saved.route?.coords ?? []).map(([lat, lon]) => [lat, lon] as [number, number])
  routeCasing.setLatLngs(line)
  routeLine.setLatLngs(line)
  const start = saved.route?.stops.find((s) => s.id === null) ?? (saved.route ? null : startPoint)
  if (start) startMarker.setLatLng([start.lat, start.lon]).addTo(map)
  else startMarker.remove()
}

function mapPadding(): L.FitBoundsOptions {
  const panel = $('panel').getBoundingClientRect()
  const wide = innerWidth >= 800
  return {
    paddingTopLeft: [wide ? panel.right + 30 : 30, 90],
    paddingBottomRight: [50, wide ? 40 : innerHeight - panel.top + 30],
  }
}

const zoomClass = () => map.getContainer().classList.toggle('far', map.getZoom() < 12)
map.on('zoomend', zoomClass)
map.on('dragstart', () => {
  if (saved.following && followMap) {
    followMap = false
    renderPanel()
  }
})
map.on('click', (e) => {
  if (pickingStart) setStartPoint({ lat: e.latlng.lat, lon: e.latlng.lng })
})

// ---------- actions ----------

function toggleSelect(s: Stamp) {
  if (saved.following) return toast(`${s.num} ${s.name}${isCollected(s) ? ` (${t.collected})` : ''}`)
  if (!selected.delete(s.id)) selected.add(s.id)
  render()
}

function setCollected(ids: Iterable<string>, value: boolean) {
  const today = new Date().toISOString().slice(0, 10)
  for (const id of ids) {
    const num = String(stampById.get(id)!.num)
    if (!value) delete saved.collected[num]
    else saved.collected[num] ??= today
  }
  persist()
  // Ask the browser not to evict the collection when storage runs low.
  if (value) void navigator.storage?.persist?.()
  render()
}

function setStartPoint(p: LatLon) {
  startPoint = { lat: p.lat, lon: p.lon }
  pickingStart = false
  if (saved.route) void plan()
  else render()
}

async function pickStart(mode: StartMode) {
  startMode = mode
  startPoint = null
  pickingStart = mode === 'map'
  render()
  if (mode === 'me') {
    startLocating()
    try {
      const { coords } = await new Promise<GeolocationPosition>((ok, fail) =>
        navigator.geolocation.getCurrentPosition(ok, fail, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 }),
      )
      if (startMode === 'me') setStartPoint({ lat: coords.latitude, lon: coords.longitude })
    } catch {
      if (startMode !== 'me') return
      startMode = 'any'
      toast(t.noLocationPick)
      render()
    }
  } else if (mode === 'any' && saved.route) {
    void plan()
  }
}

async function plan() {
  if (selected.size + (startPoint ? 1 : 0) < 2) return render()
  if (selected.size > MAX_STOPS) return toast(t.tooMany(MAX_STOPS))
  planning?.abort()
  const run = (planning = new AbortController())
  legsLoaded = 0
  render()
  const points: Stop[] = [...selected].map((id) => ({ id, lat: stampById.get(id)!.lat, lon: stampById.get(id)!.lon }))
  if (startPoint) points.unshift({ id: null, ...startPoint })
  try {
    // Usually long done. On a slow connection, asking the server beats waiting for the whole file.
    await Promise.race([loadBaked(), new Promise((r) => setTimeout(r, 4000))])
    if (planning !== run) return
    const route = await planRoute(points, { round, fixedStart: !!startPoint, profile }, baked, run.signal, (n) => {
      if (planning !== run) return
      legsLoaded = n
      renderPanel()
    })
    if (planning !== run) return
    saved.route = route
    saved.progress = 0
    planning = null
    persist()
    render()
    map.fitBounds(routeLine.getBounds(), mapPadding())
  } catch (e) {
    if (planning !== run) return
    run.abort() // stop the sibling request, too
    planning = null
    if (!(e instanceof RoutingError)) console.error(e)
    toast(e instanceof RoutingError ? t[e.reason] : t.planFailed)
    render()
  }
}

function cancelPlanning() {
  planning?.abort()
  planning = null
  render()
}

function closeRoute() {
  saved.route = null
  saved.following = false
  persist()
  render()
}

function startFollowing() {
  saved.following = true
  saved.progress = 0
  followMap = true
  persist()
  startLocating()
  void keepAwake()
  render()
  if (me) onPosition()
}

function stopFollowing() {
  saved.following = false
  void wakeLock?.release().catch(() => {})
  wakeLock = null
  persist()
  render()
}

// ---------- location ----------

let watchId: number | null = null
let centerOnFix = false

function startLocating() {
  if (watchId !== null) return
  if (!('geolocation' in navigator)) return toast(t.noGeolocation)
  watchId = navigator.geolocation.watchPosition(
    ({ coords }) => {
      me = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy }
      onPosition()
    },
    (e) => {
      if (e.code === e.PERMISSION_DENIED) {
        stopLocating()
        toast(t.locationBlocked)
      } else if (!me) {
        toast(t.noSignal)
      }
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 30_000 },
  )
  $('locate').setAttribute('aria-pressed', 'true')
}

function stopLocating() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId)
  watchId = null
  me = null
  meMarker.remove()
  meAccuracy.remove()
  $('locate').setAttribute('aria-pressed', 'false')
  renderPanel()
}

function onPosition() {
  if (!me) return
  meMarker.setLatLng([me.lat, me.lon]).addTo(map)
  meAccuracy.setLatLng([me.lat, me.lon]).setRadius(me.accuracy).addTo(map)
  if (saved.following && saved.route) {
    // Ignore very vague fixes, they would make the progress jump.
    if (me.accuracy <= 150) {
      const spot = locateOnRoute(saved.route, me, saved.progress)
      offRoute = spot.off
      if (spot.off <= OFF_ROUTE + me.accuracy) {
        if (saved.progress === 0 && spot.at > 50 && spot.at < saved.route.length - 50 && saved.route.round) {
          // Joining a round trip somewhere along the way: walk the full loop from here.
          saved.route = rotateLoop(saved.route, spot.at)
          saved.progress = 1
          renderMarkers()
          renderRoute()
        } else {
          saved.progress = Math.max(1, spot.at)
        }
        persist()
      }
    }
    if (followMap) map.setView([me.lat, me.lon], Math.max(map.getZoom(), 15))
    renderPanel()
  } else if (centerOnFix) {
    map.setView([me.lat, me.lon], Math.max(map.getZoom(), 13))
  }
  centerOnFix = false
}

let wakeLock: WakeLockSentinel | null = null
async function keepAwake() {
  try {
    wakeLock = (await navigator.wakeLock?.request('screen')) ?? null
  } catch {
    // Refused, e.g. in battery saver mode. Following still works.
  }
}
document.addEventListener('visibilitychange', () => {
  if (saved.following && document.visibilityState === 'visible') void keepAwake()
})

// ---------- panel ----------

function routeStats(r: Route) {
  return el(
    'div',
    { className: 'stats' },
    el('strong', { textContent: km(r.length) }),
    el('span', { textContent: duration(hikingHours(r.length, r.ascent, r.descent)) }),
    el('span', { textContent: `↑ ${Math.round(r.ascent)} m` }),
    el('span', { textContent: `↓ ${Math.round(r.descent)} m` }),
  )
}

const collectToggle = (s: Stamp) =>
  el('button', {
    className: 'check',
    textContent: isCollected(s) ? t.collected : t.notCollected,
    onclick: () => setCollected([s.id], !isCollected(s)),
    attrs: { 'aria-pressed': String(isCollected(s)), 'aria-label': t.collectedState(`${s.num} ${s.name}`) },
  })

function startPicker() {
  return el(
    'div',
    { className: 'option' },
    el('span', { textContent: t.start }),
    segments(t.start, [['any', round ? t.startAnywhere : t.startBest], ['me', t.startMe], ['map', t.startMap]], startMode, (m) => void pickStart(m)),
  )
}

function followPanel(r: Route): Child[] {
  const next = r.stops.find((s) => s.at > saved.progress + 30)
  const near = me && r.stops.map((s) => s.id && stampById.get(s.id)).find((s) => s && !isCollected(s) && distance(me!, s) <= NEAR_STAMP)
  const target = next?.at ?? r.length
  const arrived = !next && saved.progress > 1 && r.length - saved.progress < 40
  return [
    !me && el('p', { textContent: t.waiting }),
    me && offRoute > OFF_ROUTE + me.accuracy && el('p', { className: 'warn', textContent: t.offRoute(km(offRoute)) }),
    arrived
      ? el('h2', { textContent: t.arrived })
      : el(
          'div',
          { className: 'next' },
          el('strong', { textContent: km(target - saved.progress) }),
          el('span', { textContent: next ? t.toStop(stopName(next)) : r.round ? t.toLoopEnd : t.toEnd }),
        ),
    el('p', { className: 'quiet', textContent: t.left(km(r.length - saved.progress), km(r.length)) }),
    near && button(t.markNear(`${near.num} ${near.name}`), () => setCollected([near.id], true), 'primary wide'),
    el(
      'div',
      { className: 'actions' },
      !followMap && button(t.centerOnMe, () => { followMap = true; onPosition(); renderPanel() }, 'primary'),
      button(t.wholeRoute, () => { followMap = false; map.fitBounds(routeLine.getBounds(), mapPadding()); renderPanel() }),
      button(t.stopFollowing, stopFollowing),
    ),
  ]
}

function routePanel(r: Route): Child[] {
  const inRoute = r.stops.flatMap((s) => s.id ?? [])
  const changed = selected.size !== inRoute.length || inRoute.some((id) => !selected.has(id))
  const canUpdate = selected.size + (startPoint ? 1 : 0) >= 2
  return [
    el('h2', { textContent: r.round ? t.roundTrip : t.oneWayHike }),
    routeStats(r),
    changed
      ? button(t.updateRoute(selected.size), () => void plan(), 'primary wide', !canUpdate)
      : button(t.follow, startFollowing, 'primary wide'),
    pickingStart && el('p', { className: 'hint', textContent: t.pickHint }),
    el(
      'div',
      { className: 'option' },
      el('span', { textContent: t.trip }),
      segments(t.trip, [['round', t.roundTrip], ['way', t.oneWay]], round ? 'round' : 'way', (v) => { round = v === 'round'; void plan() }),
    ),
    startPicker(),
    el(
      'div',
      { className: 'option' },
      el('span', { textContent: t.paths }),
      segments<Profile>(t.paths, [['hiking-mountain', t.preferTrails], ['shortest', t.shortest]], profile, (v) => { profile = v; void plan() }),
    ),
    el(
      'ol',
      { className: 'stops' },
      ...r.stops.map((s) => {
        const stamp = s.id ? stampById.get(s.id) : null
        return el(
          'li',
          {},
          el('span', { className: 'stop-name', textContent: stopName(s) }),
          el('span', { className: 'quiet', textContent: km(s.at) }),
          stamp && collectToggle(stamp),
        )
      }),
    ),
    !r.optimal && el('p', { className: 'quiet', textContent: t.maybeShorter }),
    el(
      'div',
      { className: 'actions' },
      button(t.reverse, () => { saved.route = reverseRoute(r); persist(); render() }),
      button(t.exportGpx, () => download(t.gpxFile, 'application/gpx+xml', toGpx(r, t.gpxName(km(r.length)), stopName))),
      button(t.discard, closeRoute),
    ),
  ]
}

function selectionPanel(): Child[] {
  const chosen = [...selected].map((id) => stampById.get(id)!)
  const single = chosen.length === 1 ? chosen[0] : null
  const enough = chosen.length + (startPoint ? 1 : 0) >= 2
  const date = single && saved.collected[single.num]
  return [
    el('h2', { textContent: single ? `${single.num} ${single.name}` : t.nSelected(chosen.length) }),
    single && el(
      'p',
      { className: 'quiet' },
      date ? t.collectedOn(new Date(date).toLocaleDateString(lang === 'de' ? 'de' : undefined)) : t.notYet,
      single.url && el('a', { href: single.url, target: '_blank', rel: 'noopener', textContent: t.about }),
    ),
    !single && el(
      'div',
      { className: 'chips' },
      ...chosen.map((s) =>
        el('button', { className: isCollected(s) ? 'chip done' : 'chip', textContent: `${s.num} ${s.name} ×`, onclick: () => toggleSelect(s), attrs: { 'aria-label': t.removeFromSelection(`${s.num} ${s.name}`) } }),
      ),
    ),
    pickingStart && el('p', { className: 'hint', textContent: t.pickHint }),
    startPicker(),
    button(enough ? t.planRoute : t.selectAnother, () => void plan(), 'primary wide', !enough || pickingStart),
    el(
      'div',
      { className: 'actions' },
      chosen.some((s) => !isCollected(s)) && button(t.markCollected, () => setCollected(selected, true)),
      chosen.some(isCollected) && button(t.markNotCollected, () => setCollected(selected, false)),
      button(t.clearSelection, () => { selected.clear(); pickingStart = false; startMode = 'any'; startPoint = null; render() }),
    ),
  ]
}

function renderPanel() {
  // Only on the main view: the map gets small once the panel grows.
  $('share').hidden = !!planning || !!saved.route || selected.size > 0
  const panel = $('panel')
  // Rebuilding replaces the buttons, so put keyboard focus and scroll position back afterwards.
  const focused = [...panel.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement)
  const scroll = panel.scrollTop
  let content: Child[]
  if (planning) {
    content = [
      el('h2', { textContent: t.finding }),
      el('p', { className: 'quiet', textContent: legsLoaded ? t.legsChecked(legsLoaded) : t.asking }),
      el('div', { className: 'actions' }, button(t.cancel, cancelPlanning)),
    ]
  } else if (saved.route && saved.following) content = followPanel(saved.route)
  else if (saved.route) content = routePanel(saved.route)
  else if (selected.size) content = selectionPanel()
  else content = [el('p', { textContent: t.intro })]
  panel.replaceChildren(...content.filter((c): c is Node => !!c))
  panel.scrollTop = scroll
  if (focused >= 0) panel.querySelectorAll('button')[focused]?.focus({ preventScroll: true })
}

// ---------- header and list ----------

function renderHeader() {
  const count = Object.keys(saved.collected).length
  $('score').replaceChildren(el('strong', { textContent: String(count) }), ` ${t.score(TOTAL)}`)
  $('filter').replaceChildren(
    ...segments<Filter>(t.showOnMap, [['all', t.all], ['open', t.open], ['collected', t.collected]], filter, (f) => {
      filter = f
      render()
      ;[...$('filter').children].find((b) => b.getAttribute('aria-pressed') === 'true')?.querySelector('button')?.focus()
    }).children,
  )
}

function renderList() {
  if (!$<HTMLDialogElement>('list').open) return
  const query = $<HTMLInputElement>('search').value.trim().toLowerCase()
  const hits = stamps.filter((s) => isShown(s) && (!query || String(s.num).startsWith(query) || s.name.toLowerCase().includes(query)))
  $('rows').replaceChildren(
    ...hits.map((s) =>
      el(
        'li',
        {},
        el('button', { className: 'row', textContent: `${s.num} ${s.name}`, onclick: () => showOnMap(s) }),
        collectToggle(s),
      ),
    ),
    ...(hits.length ? [] : [el('li', { className: 'quiet', textContent: t.noMatch })]),
  )
}

function showOnMap(s: Stamp) {
  $<HTMLDialogElement>('list').close()
  if (!saved.following) {
    selected.add(s.id)
    render()
  } else {
    followMap = false
    renderPanel()
  }
  map.fitBounds(L.latLngBounds([[s.lat, s.lon]]), { ...mapPadding(), maxZoom: 14 })
}

function render() {
  renderHeader()
  renderPanel()
  renderMarkers()
  renderRoute()
  const rows = $('rows')
  const scroll = rows.scrollTop
  renderList()
  rows.scrollTop = scroll
}

$('open-list').onclick = () => {
  $<HTMLDialogElement>('list').showModal()
  renderList()
}
$('close-list').onclick = () => $<HTMLDialogElement>('list').close()
$('search').oninput = renderList
$('locate').onclick = () => {
  if (watchId !== null && !saved.following) return stopLocating()
  centerOnFix = true
  followMap = true
  startLocating()
  if (me) onPosition()
}
const menu = $<HTMLDialogElement>('menu')
$('open-menu').onclick = () => menu.showModal()
$('close-menu').onclick = () => menu.close()
menu.onclick = (e) => {
  if (e.target === menu) menu.close() // a tap beside the menu
}

$('share').onclick = $('menu-share').onclick = async () => {
  menu.close()
  const url = new URL('.', location.href).href // without query or hash
  if (navigator.share) {
    try {
      return await navigator.share({ title: document.title, text: t.shareText, url })
    } catch (e) {
      if ((e as Error).name === 'AbortError') return // closed by the user
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    toast(t.linkCopied)
  } catch {
    toast(t.shareFailed(url))
  }
}
$('backup').onclick = () =>
  download(`stempelrunde-${new Date().toISOString().slice(0, 10)}.json`, 'application/json', JSON.stringify({ collected: saved.collected }, null, 2))
$('restore').onclick = () => $('restore-file').click()
$<HTMLInputElement>('restore-file').onchange = async (e) => {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const restored = parseBackup(await file.text())
    // Merge, so that restoring never removes a stamp.
    saved.collected = { ...restored, ...saved.collected }
    persist()
    render()
    menu.close()
    toast(t.restored(Object.keys(restored).length))
  } catch {
    toast(t.notABackup)
  }
  input.value = ''
}

// ---------- import ----------

function readImport() {
  const { nums, unknown } = parseStampList($<HTMLTextAreaElement>('import-text').value)
  const fresh = nums.filter((num) => !(String(num) in saved.collected))
  return { fresh, known: nums.length - fresh.length, unknown }
}

function renderImport() {
  const { fresh, known, unknown } = readImport()
  $('import-status').replaceChildren(
    ...(fresh.length || known ? [el('span', { textContent: t.importNew(fresh.length, known) })] : []),
    ...(unknown.length ? [el('span', { className: 'warn', textContent: t.importUnknown(unknown.join(', ')) })] : []),
  )
  $<HTMLButtonElement>('import-submit').disabled = !fresh.length
}

$('open-import').onclick = () => {
  menu.close()
  $<HTMLTextAreaElement>('import-text').value = ''
  renderImport()
  $<HTMLDialogElement>('import').showModal()
  $('import-text').focus()
}
$('import-text').oninput = renderImport
$('import-cancel').onclick = () => $<HTMLDialogElement>('import').close()
$('import-form').onsubmit = (e) => {
  e.preventDefault()
  const { fresh } = readImport()
  $<HTMLDialogElement>('import').close()
  toast(t.imported(fresh.length)) // first, so that a storage problem replaces it
  setCollected(stamps.filter((s) => fresh.includes(s.num)).map((s) => s.id), true)
}

// ---------- updates ----------

let updateReady = false
let updateDismissed = false
let checkingUpdate = false

function renderUpdate() {
  $('update').hidden = !updateReady || updateDismissed
  $('update-text').textContent = t.updateReady
  $('update-now').textContent = t.updateNow
  $('update-later').textContent = t.updateLater
  $('version').textContent = t.version(buildTime.toLocaleString(lang === 'de' ? 'de' : undefined, { dateStyle: 'medium', timeStyle: 'short' }))
  const check = $<HTMLButtonElement>('check-update')
  check.textContent = checkingUpdate ? t.checkingUpdate : updateReady ? t.updateNow : t.checkUpdate
  check.disabled = checkingUpdate
  $('open-menu').classList.toggle('dot', updateReady)
  $('open-menu').setAttribute('aria-label', updateReady ? `${t.menu}: ${t.updateReady}` : t.menu)
}

$('update-now').onclick = () => void applyUpdate()
$('update-later').onclick = () => {
  updateDismissed = true // until the next version or launch; the menu still offers it
  renderUpdate()
}
$('check-update').onclick = async () => {
  if (updateReady) return applyUpdate()
  checkingUpdate = true
  renderUpdate()
  const result = await checkForUpdate().catch(() => 'failed' as const)
  checkingUpdate = false
  if (result === 'available') updateReady = true
  renderUpdate()
  toast(
    {
      available: t.updateReady,
      current: t.updateCurrent,
      offline: t.updateOffline,
      failed: t.updateFailed,
      unsupported: t.updateUnsupported,
    }[result],
  )
}

// ---------- language ----------

/** Texts outside the parts that render() rebuilds. */
function applyLanguage() {
  document.documentElement.lang = lang
  const label = (id: string, text: string) => $(id).setAttribute('aria-label', text)
  $('open-list').textContent = t.list
  $('close-list').textContent = t.done
  $('menu-title').textContent = t.menu
  $('menu-share').textContent = t.share
  $('language-label').textContent = t.language
  $('backup').textContent = t.saveBackup
  $('restore').textContent = t.restoreBackup
  $('open-import').textContent = t.importList
  $('import-title').textContent = t.importTitle
  $('import-hint').textContent = t.importHint
  $('import-cancel').textContent = t.cancel
  $('import-submit').textContent = t.importSubmit
  $<HTMLInputElement>('search').placeholder = t.searchHint
  $('locate').title = t.showLocation
  $('share').title = t.share
  label('search', t.search)
  label('locate', t.showLocation)
  label('share', t.share)
  label('close-menu', t.closeMenu)
  label('filter', t.showOnMap)
  label('map', t.mapLabel)
  label('panel', t.panelLabel)
  label('list', t.allStamps)
  $<HTMLSelectElement>('language').value = lang
  $('notice').replaceChildren(
    `${t.unofficial} ${t.dataSource}`,
    el('a', { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener', textContent: t.osmCredit }),
  )
  renderMapControls()
  renderUpdate()
}

$('language').onchange = () => {
  setLang($<HTMLSelectElement>('language').value as Lang)
  applyLanguage()
  render()
}

// ---------- start ----------

applyLanguage()

if (saved.route) {
  const r = saved.route
  round = r.round
  profile = r.profile
  for (const s of r.stops) {
    if (s.id) selected.add(s.id)
    else {
      startPoint = { lat: s.lat, lon: s.lon }
      startMode = 'map'
    }
  }
}
map.fitBounds(L.latLngBounds(stamps.map((s) => [s.lat, s.lon])))
if (map.getZoom() < 9) map.setZoom(9, { animate: false }) // phones: fill the screen, even if the outermost stamps are cut off
zoomClass()
render()
if (saved.route) map.fitBounds(routeLine.getBounds(), mapPadding())
if (saved.following) {
  startLocating()
  void keepAwake()
}
void loadBaked()
void watchForUpdates(() => {
  updateReady = true
  updateDismissed = false
  renderUpdate()
})
