export interface LatLon {
  lat: number
  lon: number
}

/** [lat, lon, elevation in m] */
export type Coord = [number, number, number]

const RAD = Math.PI / 180
const EARTH = 6371008.8

/** Great-circle distance in metres. */
export function distance(a: LatLon, b: LatLon): number {
  const s =
    Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2
  return 2 * EARTH * Math.asin(Math.sqrt(s))
}

export const toLatLon = (c: Coord): LatLon => ({ lat: c[0], lon: c[1] })

/** Closest point to p on the segment a–b: distance to it and its fraction along the segment. */
export function projectOnSegment(p: LatLon, a: Coord, b: Coord): { dist: number; t: number } {
  // A flat projection around p is accurate to well below GPS noise at these distances.
  const kx = Math.cos(p.lat * RAD) * RAD * EARTH
  const ky = RAD * EARTH
  const ax = (a[1] - p.lon) * kx
  const ay = (a[0] - p.lat) * ky
  const dx = (b[1] - a[1]) * kx
  const dy = (b[0] - a[0]) * ky
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2))
  return { dist: Math.hypot(ax + t * dx, ay + t * dy), t }
}

/** Total climb and descent, ignoring elevation-model noise below 10 m. */
export function climb(coords: Coord[]): { ascent: number; descent: number } {
  let ascent = 0
  let descent = 0
  let ref = coords[0]?.[2] ?? 0
  let extreme = ref
  let dir = 0
  for (const [, , ele] of coords) {
    if (dir === 0) {
      if (Math.abs(ele - ref) >= 10) {
        dir = Math.sign(ele - ref)
        extreme = ele
      }
    } else if ((ele - extreme) * dir > 0) {
      extreme = ele
    } else if ((extreme - ele) * dir >= 10) {
      if (dir > 0) ascent += extreme - ref
      else descent += ref - extreme
      ref = extreme
      extreme = ele
      dir = -dir
    }
  }
  if (dir > 0) ascent += extreme - ref
  if (dir < 0) descent += ref - extreme
  return { ascent, descent }
}

/** Walking time in hours per DIN 33466: 4 km/h, 300 m/h up, 500 m/h down. */
export function hikingHours(metres: number, ascent: number, descent: number): number {
  const flat = metres / 4000
  const vertical = ascent / 300 + descent / 500
  return Math.max(flat, vertical) + Math.min(flat, vertical) / 2
}
