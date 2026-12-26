import { climb, distance, projectOnSegment, toLatLon, type Coord, type LatLon } from './geo'
import { fetchLegs, RoutingError, type Leg, type Profile } from './brouter'
import type { BakedRoutes } from './baked'
import { findTour, tourLegs } from './tour'

export interface Stop extends LatLon {
  /** Stamp id, or null for a start point that is not a stamp. */
  id: string | null
}

export interface Route {
  round: boolean
  profile: Profile
  coords: Coord[]
  /** Distance from the start in metres, per coordinate. */
  cum: number[]
  length: number
  ascent: number
  descent: number
  /** In walking order. A round trip's return to its first stop is not repeated here. */
  stops: (Stop & { at: number })[]
  /** False if the search stopped before proving that no shorter order exists. */
  optimal: boolean
}

function assemble(coords: Coord[], stops: Route['stops'], rest: Pick<Route, 'round' | 'profile' | 'optimal'>): Route {
  const cum = [0]
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + distance(toLatLon(coords[i - 1]), toLatLon(coords[i])))
  return { ...rest, coords, cum, length: cum[cum.length - 1], ...climb(coords), stops }
}

export async function planRoute(
  points: Stop[],
  opts: { round: boolean; fixedStart: boolean; profile: Profile },
  baked: BakedRoutes,
  signal: AbortSignal,
  onProgress: (legsDone: number) => void,
): Promise<Route> {
  let done = 0
  const load = async (pairs: [number, number][]): Promise<Leg[]> => {
    const legs = pairs.map(([a, b]) => baked.leg(points[a], points[b], opts.profile))
    const missing = pairs.filter((_, i) => !legs[i]).map(([a, b]): [Stop, Stop] => [points[a], points[b]])
    const fetched = await fetchLegs(missing, opts.profile, signal, () => onProgress(++done))
    return legs.map((leg) => leg ?? fetched.shift()!)
  }

  const { order, optimal } = await findTour(
    points.length,
    (a, b) => distance(points[a], points[b]),
    async (legs) => (await load(legs)).map((l) => l.length),
    opts,
    undefined,
    (a, b) => baked.distance(points[a], points[b], opts.profile),
  )
  const legs = await load(tourLegs(order, opts.round)) // baked, cached, or fetched now if only the distance was baked

  const coords: Coord[] = []
  const starts: number[] = []
  for (const leg of legs) {
    starts.push(coords.length)
    coords.push(...leg.coords)
  }
  if (!coords.length) throw new RoutingError('noRoute') // all points are the same place
  const route = assemble(coords, [], { round: opts.round, profile: opts.profile, optimal })
  route.stops = order.map((p, i) => ({ ...points[p], at: route.cum[starts[i]] ?? route.length }))
  return route
}

export function reverseRoute(r: Route): Route {
  let stops = r.stops.map((s) => ({ ...s, at: r.length - s.at })).reverse()
  // A loop still begins at the same place: its first stop moves from the end back to 0.
  if (r.round) stops = [{ ...stops[stops.length - 1], at: 0 }, ...stops.slice(0, -1)]
  return assemble([...r.coords].reverse(), stops, r)
}

/** Lets a loop begin at the given distance along it instead of at its first stop. */
export function rotateLoop(r: Route, at: number): Route {
  if (!r.round || at <= 0 || at >= r.length) return r
  const i = r.cum.findIndex((c) => c > at)
  if (i < 1) return r
  const span = r.cum[i] - r.cum[i - 1]
  const t = (at - r.cum[i - 1]) / span
  const a = r.coords[i - 1]
  const b = r.coords[i]
  const cut: Coord = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])]
  const stops = r.stops
    .map((s) => ({ ...s, at: (s.at - at + r.length) % r.length }))
    .sort((x, y) => x.at - y.at)
  return assemble([cut, ...r.coords.slice(i), ...r.coords.slice(0, i), cut], stops, r)
}

/**
 * Where on the route a GPS position is. Routes may cross themselves or use the same path both ways, so
 * among all places about equally close we take the one that continues best from the previous progress.
 */
export function locateOnRoute(r: Route, p: LatLon, progress: number): { at: number; off: number } {
  const hits = r.coords.slice(1).map((b, i) => {
    const { dist, t } = projectOnSegment(p, r.coords[i], b)
    return { dist, at: r.cum[i] + t * (r.cum[i + 1] - r.cum[i]), entry: distance(p, toLatLon(r.coords[i])) }
  })
  const min = Math.min(...hits.map((h) => h.dist))
  // One candidate per contiguous stretch that passes close by.
  const candidates: { dist: number; at: number }[] = []
  let current: { dist: number; at: number } | null = null
  for (const { entry, ...h } of hits) {
    // Also split where the path turns back on itself further away, as at the end of a dead end.
    if (entry > min + 30) current = null
    if (h.dist > min + 30) {
      current = null
    } else if (!current) {
      candidates.push((current = { ...h }))
    } else if (h.dist < current.dist) {
      Object.assign(current, h)
    }
  }
  const jump = (at: number) => (at >= progress ? at - progress : (progress - at) * 3)
  const best = candidates.reduce((a, b) => (jump(b.at) < jump(a.at) ? b : a))
  return { at: best.at, off: best.dist }
}

export function toGpx(r: Route, name: string, stopName: (s: Stop) => string): string {
  const esc = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)
  const wpts = r.stops.map((s) => `  <wpt lat="${s.lat}" lon="${s.lon}"><name>${esc(stopName(s))}</name></wpt>`)
  const pts = r.coords.map(([lat, lon, e]) => `      <trkpt lat="${lat}" lon="${lon}"><ele>${e}</ele></trkpt>`)
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Stempelrunde" xmlns="http://www.topografix.com/GPX/1/1">
${wpts.join('\n')}
  <trk><name>${esc(name)}</name>
    <trkseg>
${pts.join('\n')}
    </trkseg>
  </trk>
</gpx>
`
}
