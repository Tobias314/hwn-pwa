// Writes the files that src/baked.ts reads. Both are gzipped: a JSON header, then binary data.
import { gzipSync } from 'node:zlib'

/** Distances are stored in steps of 2 m to fit 16 bits. 0 means unknown. */
export const DISTANCE_STEP = 2

function file(header, body) {
  const head = Buffer.from(JSON.stringify(header))
  const size = Buffer.alloc(4)
  size.writeUInt32LE(head.length)
  return gzipSync(Buffer.concat([size, head, body]), { level: 9 })
}

const stampList = (stamps) => stamps.map((s) => [s.id, s.lat, s.lon])

/** Per profile, the lower triangle of the distance matrix: (0,1), (0,2), (1,2), (0,3)… */
export function encodeDistances(stamps, profiles, lengths) {
  const n = stamps.length
  const body = Buffer.alloc(profiles.length * n * (n - 1))
  let at = 0
  for (const length of lengths) {
    for (let j = 1; j < n; j++) {
      for (let i = 0; i < j; i++) {
        at = body.writeUInt16LE(Math.round((length(i, j) ?? 0) / DISTANCE_STEP), at) // throws if too large
      }
    }
  }
  return file({ stamps: stampList(stamps), profiles, step: DISTANCE_STEP }, body)
}

function varints(values) {
  const bytes = []
  for (const v of values) {
    let u = v < 0 ? -2 * v - 1 : 2 * v
    while (u > 127) {
      bytes.push((u & 127) | 128)
      u >>>= 7
    }
    bytes.push(u)
  }
  return Buffer.from(bytes)
}

/** Each path is a list of steps in 1e-5 degrees and whole metres of elevation, starting from zero. */
export function encodePaths(stamps, paths) {
  const chunks = paths.map(({ path }) => {
    const values = []
    let prev = [0, 0, 0]
    for (const [lat, lon, ele] of path) {
      const p = [Math.round(lat * 1e5), Math.round(lon * 1e5), Math.round(ele)]
      values.push(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2])
      prev = p
    }
    return varints(values)
  })
  const pairs = paths.map(({ i, j }, k) => [i, j, chunks[k].length])
  return file({ stamps: stampList(stamps), pairs }, Buffer.concat(chunks))
}

/** Drops points that change the line by less than 2 m sideways and 3 m in elevation (Douglas-Peucker). */
export function simplify(path) {
  const ky = 111195
  const kx = ky * Math.cos((path[0][0] * Math.PI) / 180)
  const pts = path.map(([lat, lon, ele]) => [lon * kx, lat * ky, ele])
  const keep = new Set([0, path.length - 1])
  const stack = [[0, path.length - 1]]
  while (stack.length) {
    const [from, to] = stack.pop()
    const [ax, ay, ae] = pts[from]
    const dx = pts[to][0] - ax
    const dy = pts[to][1] - ay
    const len2 = dx * dx + dy * dy
    let worst = 1
    let split = -1
    for (let k = from + 1; k < to; k++) {
      const [x, y, e] = pts[k]
      const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2))
      const side = Math.hypot(x - ax - t * dx, y - ay - t * dy) / 2
      const height = Math.abs(e - ae - t * (pts[to][2] - ae)) / 3
      if (Math.max(side, height) > worst) {
        worst = Math.max(side, height)
        split = k
      }
    }
    if (split > 0) {
      keep.add(split)
      stack.push([from, split], [split, to])
    }
  }
  return path.filter((_, k) => keep.has(k))
}
