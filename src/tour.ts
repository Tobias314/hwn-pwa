export interface TourOptions {
  /** Return to the first point at the end. */
  round: boolean
  /** Point 0 must come first. Irrelevant for round trips, which can be entered anywhere. */
  fixedStart: boolean
}

/** Best visiting order for n points (exact, Held-Karp). Costs must be symmetric. Practical to n ≈ 16. */
export function solveOrder(n: number, cost: (a: number, b: number) => number, { round, fixedStart }: TourOptions): number[] {
  if (n <= 1) return n === 1 ? [0] : []
  const c = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : cost(i, j))))
  const size = 1 << n
  const best = new Float64Array(size * n).fill(Infinity)
  const prev = new Int8Array(size * n).fill(-1)
  for (let i = 0; i < (round || fixedStart ? 1 : n); i++) best[(1 << i) * n + i] = 0

  for (let mask = 1; mask < size; mask++) {
    for (let last = 0; last < n; last++) {
      const here = best[mask * n + last]
      if (here === Infinity) continue
      for (let next = 0; next < n; next++) {
        if (mask & (1 << next)) continue
        const idx = (mask | (1 << next)) * n + next
        const total = here + c[last][next]
        if (total < best[idx]) {
          best[idx] = total
          prev[idx] = last
        }
      }
    }
  }

  let mask = size - 1
  let last = 0
  let min = Infinity
  for (let i = 0; i < n; i++) {
    const total = best[mask * n + i] + (round ? c[i][0] : 0)
    if (total < min) {
      min = total
      last = i
    }
  }
  const order: number[] = []
  while (last !== -1) {
    order.push(last)
    const before = prev[mask * n + last]
    mask ^= 1 << last
    last = before
  }
  return order.reverse()
}

/** Consecutive pairs of an order, including the way back for round trips. */
export function tourLegs(order: number[], round: boolean): [number, number][] {
  const legs: [number, number][] = order.slice(1).map((b, i) => [order[i], b])
  if (round && order.length > 1) legs.push([order[order.length - 1], order[0]])
  return legs
}

/**
 * Finds the shortest tour while looking up as few real walking distances as possible.
 *
 * Unknown legs count as their straight-line distance, which walking cannot beat. We solve, look up the
 * real length of the legs that tour uses, and repeat. Once the best tour consists of known legs only,
 * no other order can be shorter. Distances that `exact` provides need no lookup. If the lookup budget runs out first, the best tour seen is returned.
 */
export async function findTour(
  n: number,
  lowerBound: (a: number, b: number) => number,
  lookup: (legs: [number, number][]) => Promise<number[]>,
  options: TourOptions,
  budget = 40,
  exact: (a: number, b: number) => number | undefined = () => undefined,
): Promise<{ order: number[]; optimal: boolean }> {
  const known = new Map<string, number>()
  const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`)
  const real = (a: number, b: number) => known.get(key(a, b)) ?? exact(a, b)
  const cost = (a: number, b: number) => real(a, b) ?? lowerBound(a, b)
  let best: { order: number[]; length: number } | undefined

  for (;;) {
    const order = solveOrder(n, cost, options)
    const legs = tourLegs(order, options.round)
    const missing = [...new Map(legs.filter(([a, b]) => real(a, b) === undefined).map((l) => [key(...l), l])).values()]
    if (missing.length === 0) return { order, optimal: true }
    if (best && known.size + missing.length > budget) return { order: best.order, optimal: false }
    const lengths = await lookup(missing)
    missing.forEach((l, i) => known.set(key(...l), lengths[i]))
    const length = legs.reduce((sum, [a, b]) => sum + cost(a, b), 0)
    if (!best || length < best.length) best = { order, length }
  }
}
