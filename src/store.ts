import data from './data/stamps.json'
import type { LatLon } from './geo'
import type { Route } from './route'

export interface Stamp extends LatLon {
  id: string
  num: number
  name: string
  url?: string
}

export const stamps: Stamp[] = data
export const stampById = new Map(stamps.map((s) => [s.id, s]))
export const TOTAL = new Set(stamps.map((s) => s.num)).size

/** Stamp number → ISO date it was marked as collected. */
export type Collected = Record<string, string>

export interface Saved {
  collected: Collected
  route: Route | null
  following: boolean
  progress: number
}

const KEY = 'hwn-v1'

export function load(): Saved {
  const empty: Saved = { collected: {}, route: null, following: false, progress: 0 }
  try {
    return { ...empty, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return empty
  }
}

/** Returns false if the browser refused to store the data. */
export function save(state: Saved): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
    return true
  } catch {
    return false
  }
}

export function parseBackup(text: string): Collected {
  const collected = JSON.parse(text)?.collected
  if (!collected || typeof collected !== 'object') throw new Error('not a backup')
  const valid = Object.entries(collected).filter(
    ([num, date]) => stamps.some((s) => String(s.num) === num) && typeof date === 'string' && !Number.isNaN(Date.parse(date)),
  )
  return Object.fromEntries(valid) as Collected
}
