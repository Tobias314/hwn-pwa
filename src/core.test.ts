import { afterEach, describe, expect, it, vi } from 'vitest'
import { climb, distance, hikingHours, type Coord } from './geo'
import { findTour, solveOrder, tourLegs } from './tour'
import { locateOnRoute, planRoute, reverseRoute, rotateLoop, toGpx, type Route } from './route'
import { BakedRoutes } from './baked'
import stamps from './data/stamps.json'
import { parseStampList } from './store'

function random(seed: number) {
  return () => ((seed = (seed * 48271) % 2147483647) / 2147483647)
}

function permutations(items: number[]): number[][] {
  return items.length <= 1 ? [items] : items.flatMap((x, i) => permutations(items.toSpliced(i, 1)).map((p) => [x, ...p]))
}

const lengthOf = (order: number[], round: boolean, d: number[][]) =>
  tourLegs(order, round).reduce((s, [a, b]) => s + d[a][b], 0)

function world(n: number, seed: number) {
  const rnd = random(seed)
  const pts = Array.from({ length: n }, () => [rnd() * 10, rnd() * 10])
  const air = pts.map((a) => pts.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1])))
  const walk = air.map((r) => r.slice())
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) walk[i][j] = walk[j][i] = air[i][j] * (1 + rnd())
  return { air, walk }
}

describe('tour', () => {
  const modes = [
    { round: true, fixedStart: false },
    { round: false, fixedStart: false },
    { round: false, fixedStart: true },
  ]
  it.each(modes)('matches brute force on real walking distances (%o)', async (mode) => {
    for (let seed = 1; seed <= 15; seed++) {
      const { air, walk } = world(6, seed)
      const all = permutations([0, 1, 2, 3, 4, 5]).filter((p) => !mode.fixedStart || p[0] === 0)
      const min = Math.min(...all.map((p) => lengthOf(p, mode.round, walk)))
      const res = await findTour(6, (a, b) => air[a][b], async (l) => l.map(([a, b]) => walk[a][b]), mode, 99)
      expect(res.optimal).toBe(true)
      expect([...res.order].sort()).toEqual([0, 1, 2, 3, 4, 5])
      expect(lengthOf(res.order, mode.round, walk)).toBeCloseTo(min)
      if (mode.fixedStart) expect(res.order[0]).toBe(0)
    }
  })

  it('respects the lookup budget', async () => {
    const { air, walk } = world(12, 3)
    let calls = 0
    const res = await findTour(12, (a, b) => air[a][b], async (l) => ((calls += l.length), l.map(([a, b]) => walk[a][b])), modes[0], 20)
    expect(calls).toBeLessThanOrEqual(20)
    expect(new Set(res.order).size).toBe(12)
  })

  it('handles one and two points', () => {
    expect(solveOrder(1, () => 1, modes[0])).toEqual([0])
    expect(tourLegs(solveOrder(2, () => 1, modes[0]), true)).toHaveLength(2)
  })
})

describe('geo', () => {
  it('measures climbs without counting noise', () => {
    const line = (...e: number[]): Coord[] => e.map((x) => [51, 10, x])
    expect(climb(line(100, 103, 99, 102, 100))).toEqual({ ascent: 0, descent: 0 })
    expect(climb(line(100, 150, 147, 200, 120, 125, 100))).toEqual({ ascent: 100, descent: 100 })
  })
  it('estimates time per DIN 33466', () => {
    expect(hikingHours(8000, 0, 0)).toBe(2)
    expect(hikingHours(8000, 300, 0)).toBe(2.5)
  })
})

/** A square loop of about 4 × 1 km with stops at the first and third corner. */
function square(): Route {
  const la = 0.009
  const lo = 0.0143
  const corners: Coord[] = [[51.8, 10.6, 0], [51.8 + la, 10.6, 50], [51.8 + la, 10.6 + lo, 100], [51.8, 10.6 + lo, 50], [51.8, 10.6, 0]]
  const cum = [0]
  corners.slice(1).forEach((c, i) => cum.push(cum[i] + distance({ lat: corners[i][0], lon: corners[i][1] }, { lat: c[0], lon: c[1] })))
  return {
    round: true, profile: 'shortest', coords: corners, cum, length: cum[4], ascent: 100, descent: 100, optimal: true,
    stops: [{ id: '1', lat: 51.8, lon: 10.6, at: 0 }, { id: '2', lat: 51.8 + la, lon: 10.6 + lo, at: cum[2] }],
  }
}

describe('route', () => {
  it('rotates a loop without changing it', () => {
    const r = rotateLoop(square(), 500)
    expect(r.length).toBeCloseTo(square().length, 0)
    expect(r.stops.map((s) => s.id)).toEqual(['2', '1'])
    for (const s of r.stops) expect(locateOnRoute(r, s, s.at).at).toBeCloseTo(s.at, 0)
  })

  it('reverses a loop, keeping its start', () => {
    const r = reverseRoute(square())
    expect(r.stops.map((s) => s.id)).toEqual(['1', '2'])
    expect(r.stops[0].at).toBe(0)
    for (const s of r.stops) expect(locateOnRoute(r, s, s.at).at).toBeCloseTo(s.at, 0)
  })

  it('follows an out-and-back path in both directions', () => {
    const out: Coord[] = Array.from({ length: 11 }, (_, i) => [51.8 + i * 0.001, 10.6, 0])
    const coords = [...out, ...out.slice(0, -1).reverse()]
    const cum = coords.map((_, i) => i * 111.2)
    const r: Route = { ...square(), coords, cum, length: cum.at(-1)!, stops: [] }
    let progress = 0
    for (let m = 0; m <= r.length; m += 25) {
      const tip = r.length / 2
      const d = m <= tip ? m : r.length - m
      progress = locateOnRoute(r, { lat: 51.8 + d / 111200, lon: 10.60005 }, progress).at
      expect(Math.abs(progress - m)).toBeLessThan(70)
    }
  })

  it('writes escaped GPX', () => {
    const gpx = toGpx(square(), 'A & B', (s) => `<${s.id}>`)
    expect(gpx).toContain('A &#38; B')
    expect(gpx.match(/<trkpt/g)).toHaveLength(5)
    expect(gpx).not.toContain('<name><')
  })
})

describe('planRoute', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('joins legs in the best order and reuses them', async () => {
    const fetched = vi.fn(async (url: string) => {
      const [a, b] = new URL(url).searchParams.get('lonlats')!.split('|').map((p) => p.split(',').map(Number))
      const len = distance({ lat: a[1], lon: a[0] }, { lat: b[1], lon: b[0] })
      return Response.json({ features: [{ properties: { 'track-length': String(len) }, geometry: { coordinates: [[...a, 100], [...b, 100]] } }] })
    })
    vi.stubGlobal('fetch', fetched)
    const pts = [0, 3, 1, 2].map((k) => ({ id: String(k), lat: 51.8 + k * 0.01, lon: 10.6 }))
    const r = await planRoute(pts, { round: false, fixedStart: true, profile: 'shortest' }, new BakedRoutes(), new AbortController().signal, () => {})
    expect(r.stops.map((s) => s.id)).toEqual(['0', '1', '2', '3'])
    expect(r.stops.at(-1)!.at).toBeCloseTo(r.length)
    expect(fetched).toHaveBeenCalledTimes(3)
  })
})

describe('parseStampList', () => {
  it('reads numbers with any common separator, once each', () => {
    expect(parseStampList(' 1, 2,17,\n069; 222 3\t4\r\n2,')).toEqual({ nums: [1, 2, 17, 69, 222, 3, 4], unknown: [] })
    expect(parseStampList(' \n')).toEqual({ nums: [], unknown: [] })
  })
  it('reads ranges', () => {
    expect(parseStampList('1-3, 15 – 17\n5 7-8 220-222')).toEqual({ nums: [1, 2, 3, 15, 16, 17, 5, 7, 8, 220, 221, 222], unknown: [] })
    expect(parseStampList('9-5, 220-230, 0-3, 2024-05-01, 4-')).toEqual({ nums: [], unknown: ['9-5', '220-230', '0-3', '2024-05-01', '4-'] })
  })
  it('reports what is not a stamp number instead of guessing', () => {
    expect(parseStampList('0, 5, 223, 3 May, 1.5')).toEqual({ nums: [5], unknown: ['0', '223', '3 May', '1.5'] })
  })
})

it('ships all 222 stamps inside the Harz', () => {
  expect(new Set(stamps.map((s) => s.num)).size).toBe(222)
  expect(new Set(stamps.map((s) => s.id)).size).toBe(stamps.length)
  for (const s of stamps) {
    expect(s.lat).toBeGreaterThan(51.3)
    expect(s.lat).toBeLessThan(52.1)
    expect(s.lon).toBeGreaterThan(9.9)
    expect(s.lon).toBeLessThan(11.7)
  }
})
