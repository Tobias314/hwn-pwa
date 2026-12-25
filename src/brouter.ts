import type { Coord, LatLon } from './geo'

export type Profile = 'hiking-mountain' | 'shortest'

export interface Leg {
  coords: Coord[]
  length: number
}

export class RoutingError extends Error {}

const cache = new Map<string, Leg>()
const point = (p: LatLon) => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`

const reversed = (leg: Leg): Leg => ({ length: leg.length, coords: [...leg.coords].reverse() })

/** Walking route between two points from the public BRouter server. Cached in both directions. */
export async function fetchLeg(a: LatLon, b: LatLon, profile: Profile, signal: AbortSignal): Promise<Leg> {
  const from = point(a)
  const to = point(b)
  const hit = cache.get(`${profile}|${from}|${to}`)
  if (hit) return hit
  const back = cache.get(`${profile}|${to}|${from}`)
  if (back) return reversed(back)

  const url = `https://brouter.de/brouter?lonlats=${from}|${to}&profile=${profile}&alternativeidx=0&format=geojson`
  let res: Response
  try {
    res = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) })
  } catch (e) {
    if (signal.aborted) throw e
    throw new RoutingError(
      navigator.onLine === false
        ? 'You are offline. Planning a route needs a connection.'
        : 'The routing server did not answer. Please try again in a moment.',
    )
  }
  if (!res.ok) {
    throw new RoutingError(
      res.status === 429 || res.status >= 500
        ? 'The routing server is busy. Please try again in a moment.'
        : 'No walking route was found between two of these points.',
    )
  }
  const feature = (await res.json().catch(() => null))?.features?.[0]
  if (!feature) throw new RoutingError('No walking route was found between two of these points.')
  let ele = 0
  const leg: Leg = {
    length: Number(feature.properties['track-length']),
    coords: feature.geometry.coordinates.map(([lon, lat, e]: number[]): Coord => [lat, lon, (ele = e ?? ele)]),
  }
  cache.set(`${profile}|${from}|${to}`, leg)
  return leg
}

/** Fetches several legs, at most two at a time to go easy on the free public server. */
export async function fetchLegs(
  pairs: [LatLon, LatLon][],
  profile: Profile,
  signal: AbortSignal,
  onLeg: () => void,
): Promise<Leg[]> {
  const out: Leg[] = []
  let next = 0
  const worker = async () => {
    while (next < pairs.length) {
      const i = next++
      out[i] = await fetchLeg(pairs[i][0], pairs[i][1], profile, signal)
      onLeg()
    }
  }
  await Promise.all([worker(), worker()])
  return out
}
