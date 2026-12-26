import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BakedRoutes } from '../src/baked'
import { climb, distance, projectOnSegment, type Coord } from '../src/geo'
import { planRoute } from '../src/route'
import stamps from '../src/data/stamps.json'
import { encodeDistances, encodePaths, simplify } from './route-format.mjs'

const buffer = (b: Buffer) => new Uint8Array(b).buffer as ArrayBuffer
const spots = [0, 3, 1, 2].map((k) => ({ id: String(k), lat: 51.8 + k * 0.01, lon: 10.6 }))
const line = (i: number, j: number): Coord[] => [[spots[i].lat, spots[i].lon, 300 + i], [51.81234, 10.61234, 1142], [spots[j].lat, spots[j].lon, 300 + j]]

async function bake(paths = [[0, 1], [0, 2], [1, 2], [0, 3], [1, 3], [2, 3]]) {
  const b = new BakedRoutes()
  const len = (f: number) => (i: number, j: number) => f * Math.round(distance(spots[i], spots[j]))
  await b.addDistances(buffer(encodeDistances(spots, ['hiking-mountain', 'shortest'], [len(4), len(2)])))
  await b.addPaths('shortest', buffer(encodePaths(spots, paths.map(([i, j]) => ({ i, j, path: line(i, j) })))))
  return b
}

describe('baked routes', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('survive encoding, in both directions', async () => {
    const b = await bake()
    for (const [i, j] of [[0, 1], [2, 3], [3, 0], [2, 1]]) {
      const air = Math.round(distance(spots[i], spots[j]))
      expect(b.distance(spots[i], spots[j], 'shortest')).toBeCloseTo(2 * air, -1)
      expect(b.distance(spots[i], spots[j], 'hiking-mountain')).toBeCloseTo(4 * air, -1)
      const coords = b.leg(spots[i], spots[j], 'shortest')!.coords
      const want = i < j ? line(i, j) : line(j, i).reverse()
      coords.forEach((c, k) => c.forEach((v, axis) => expect(v).toBeCloseTo(want[k][axis], 5)))
    }
  })

  it('do not guess for unknown points, profiles or moved stamps', async () => {
    const b = await bake([[0, 1]])
    expect(b.distance(spots[0], { ...spots[1], lat: spots[1].lat + 0.0001 }, 'shortest')).toBeUndefined()
    expect(b.leg(spots[0], spots[1], 'hiking-mountain')).toBeUndefined()
    expect(b.leg(spots[2], spots[3], 'shortest')).toBeUndefined()
    expect(new BakedRoutes().distance(spots[0], spots[1], 'shortest')).toBeUndefined()
  })

  const respond = (url: string) => {
    const [a, b] = new URL(url).searchParams.get('lonlats')!.split('|').map((p) => p.split(',').map(Number))
    return Response.json({ features: [{ properties: { 'track-length': '1234' }, geometry: { coordinates: [[...a, 100], [...b, 100]] } }] })
  }
  const plan = (points: typeof spots, b: BakedRoutes) =>
    planRoute(points, { round: false, fixedStart: true, profile: 'shortest' }, b, new AbortController().signal, () => {})

  it('plan without any request', async () => {
    const fetched = vi.fn()
    vi.stubGlobal('fetch', fetched)
    const r = await plan(spots, await bake())
    expect(r.stops.map((s) => s.id)).toEqual(['0', '1', '2', '3'])
    expect(r.optimal).toBe(true)
    expect(fetched).not.toHaveBeenCalled()
  })

  it('fetch only the paths that are missing', async () => {
    const fetched = vi.fn(async (url: string) => respond(url))
    vi.stubGlobal('fetch', fetched)
    const r = await plan(spots, await bake([[0, 2], [2, 3]])) // best order 0-2-3-1 by index; 3-1 has no path
    expect(fetched).toHaveBeenCalledTimes(1)
    expect(r.stops.map((s) => s.id)).toEqual(['0', '1', '2', '3'])
  })

  it('can start exactly at a selected stamp', async () => {
    vi.stubGlobal('fetch', vi.fn())
    const r = await plan([{ ...spots[0], id: null as unknown as string }, ...spots], await bake())
    expect(r.stops.map((s) => s.id)).toEqual([null, '0', '1', '2', '3'])
    expect(r.stops[1].at).toBe(0)
  })
})

it('simplify stays within its tolerance and keeps the climb', () => {
  const path: Coord[] = Array.from({ length: 800 }, (_, k) => [51.8 + k * 1e-4, 10.6 + Math.sin(k / 9) * 5e-4, 500 + 80 * Math.sin(k / 60)])
  const s: Coord[] = simplify(path)
  expect(s.length).toBeLessThan(path.length / 2)
  for (const [lat, lon] of path) {
    expect(Math.min(...s.slice(1).map((b, k) => projectOnSegment({ lat, lon }, s[k], b).dist))).toBeLessThan(2.1)
  }
  expect(Math.abs(climb(s).ascent - climb(path).ascent)).toBeLessThan(15)
})

describe('shipped route files', () => {
  it('match the current stamps', async () => {
    const b = new BakedRoutes()
    const read = (name: string) => buffer(readFileSync(new URL(`../public/routes/${name}.bin`, import.meta.url)))
    await b.addDistances(read('distances'))
    for (const profile of ['hiking-mountain', 'shortest'] as const) {
      await b.addPaths(profile, read(profile))
      let paths = 0
      for (let j = 0; j < stamps.length; j++) {
        for (let i = 0; i < j; i++) {
          const walk = b.distance(stamps[i], stamps[j], profile)
          if (walk === undefined) throw new Error(`No distance ${stamps[i].id}–${stamps[j].id}. Run npm run update-routes.`)
          if (walk < distance(stamps[i], stamps[j]) - 150) throw new Error(`${stamps[i].id}–${stamps[j].id} is too short`)
          const leg = b.leg(stamps[i], stamps[j], profile)
          if (!leg) continue
          paths++
          const drawn = leg.coords.slice(1).reduce((s, [lat, lon], k) => s + distance({ lat: leg.coords[k][0], lon: leg.coords[k][1] }, { lat, lon }), 0)
          if (Math.abs(drawn - walk) > 20 + walk * 0.02) throw new Error(`${stamps[i].id}–${stamps[j].id}: ${walk} m, drawn ${drawn} m`)
        }
      }
      expect(paths).toBeGreaterThan(3900)
    }
  })
})
