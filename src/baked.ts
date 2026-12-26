import type { Coord, LatLon } from './geo'
import type { Leg, Profile } from './brouter'

const FILES = ['distances', 'hiking-mountain', 'shortest'] as const

async function unpack(gz: ArrayBuffer): Promise<{ header: any; body: DataView }> {
  const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))
  const raw = await new Response(stream).arrayBuffer()
  const size = new DataView(raw).getUint32(0, true)
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, size)))
  return { header, body: new DataView(raw, 4 + size) }
}

/** Stamps are matched by position, so a stamp that has moved since the computation counts as unknown. */
const key = (p: LatLon) => `${p.lat},${p.lon}`
const indexStamps = (list: [string, number, number][]) => new Map(list.map(([, lat, lon], i) => [key({ lat, lon }), i]))

/** Walking distances and paths between stamps, precomputed by scripts/update-routes.mjs. */
export class BakedRoutes {
  private distances?: { index: Map<string, number>; profiles: Profile[]; step: number; body: DataView }
  private paths = new Map<Profile, { index: Map<string, number>; at: Map<string, [number, number]>; body: DataView }>()

  async addDistances(gz: ArrayBuffer) {
    const { header, body } = await unpack(gz)
    this.distances = { index: indexStamps(header.stamps), profiles: header.profiles, step: header.step, body }
  }

  async addPaths(profile: Profile, gz: ArrayBuffer) {
    const { header, body } = await unpack(gz)
    const at = new Map<string, [number, number]>()
    let start = 0
    for (const [i, j, size] of header.pairs) {
      at.set(`${i}-${j}`, [start, size])
      start += size
    }
    this.paths.set(profile, { index: indexStamps(header.stamps), at, body })
  }

  /** Walking distance in metres, or undefined if it was not precomputed. */
  distance(a: LatLon, b: LatLon, profile: Profile): number | undefined {
    if (key(a) === key(b)) return 0
    const d = this.distances
    const i = d?.index.get(key(a))
    const j = d?.index.get(key(b))
    if (!d || i === undefined || j === undefined) return undefined
    const n = d.index.size
    const [lo, hi] = i < j ? [i, j] : [j, i]
    const cell = (d.profiles.indexOf(profile) * n * (n - 1)) / 2 + (hi * (hi - 1)) / 2 + lo
    return d.body.getUint16(cell * 2, true) * d.step || undefined
  }

  leg(a: LatLon, b: LatLon, profile: Profile): Leg | undefined {
    if (key(a) === key(b)) return { length: 0, coords: [] }
    const p = this.paths.get(profile)
    const i = p?.index.get(key(a))
    const j = p?.index.get(key(b))
    const length = this.distance(a, b, profile)
    if (!p || i === undefined || j === undefined || length === undefined) return undefined
    const spot = p.at.get(i < j ? `${i}-${j}` : `${j}-${i}`)
    if (!spot) return undefined
    const coords = decodePath(p.body, ...spot)
    return { length, coords: i < j ? coords : coords.reverse() }
  }
}

function decodePath(body: DataView, start: number, size: number): Coord[] {
  const coords: Coord[] = []
  const sum = [0, 0, 0]
  let axis = 0
  let value = 0
  let shift = 0
  for (let k = start; k < start + size; k++) {
    const byte = body.getUint8(k)
    value |= (byte & 127) << shift
    shift += 7
    if (byte & 128) continue
    sum[axis] += (value >>> 1) ^ -(value & 1)
    if (axis === 2) coords.push([sum[0] / 1e5, sum[1] / 1e5, sum[2]])
    axis = (axis + 1) % 3
    value = 0
    shift = 0
  }
  return coords
}

export const baked = new BakedRoutes()
let loading: Promise<void> | null = null

/** Loads the precomputed routes once. Never fails: without them, everything is asked from the server. */
export function loadBaked(): Promise<void> {
  loading ??= Promise.all(
    FILES.map(async (name) => {
      const res = await fetch(new URL(`routes/${name}.bin`, document.baseURI))
      if (!res.ok) throw new Error(`${name}: ${res.status}`)
      const gz = await res.arrayBuffer()
      await (name === 'distances' ? baked.addDistances(gz) : baked.addPaths(name, gz))
    }),
  ).then(
    () => {},
    (e) => {
      console.warn('Precomputed routes are not available', e)
      loading = null // try again for the next plan
    },
  )
  return loading
}
