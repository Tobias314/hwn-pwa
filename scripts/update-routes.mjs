// Precomputes walking routes between stamps into public/routes/. Run: npm run update-routes
//
// Runs a local copy of BRouter (the same software, profiles and map data as brouter.de), so the public server
// is only used to download the map data once. Needs Java 17+ (`java` on the PATH, or set JAVA) and `unzip`.
// Takes about 45 minutes; an interrupted run continues where it stopped. Delete .cache/brouter for fresh map data.
// With --pack, only writes the files from the results so far.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { encodeDistances, encodePaths, simplify } from './route-format.mjs'

const NEIGHBOURS = 30
const THREADS = 8
const PORT = 17777
const PROFILES = ['hiking-mountain', 'shortest']
const VERSION = '1.7.11'
const SEGMENT = 'E10_N50.rd5' // covers 10–15° E, 50–55° N: the whole Harz area with stamps

const root = fileURLToPath(new URL('..', import.meta.url))
const cache = `${root}.cache/brouter`
const out = `${root}public/routes`
const stamps = JSON.parse(readFileSync(`${root}src/data/stamps.json`, 'utf8'))
mkdirSync(cache, { recursive: true })
mkdirSync(out, { recursive: true })

async function download(url, file) {
  if (existsSync(file)) return
  console.log(`Downloading ${url}`)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url} answered ${res.status}`)
  await pipeline(res.body, createWriteStream(`${file}.part`))
  renameSync(`${file}.part`, file)
}

function airDistance(a, b) {
  const r = Math.PI / 180
  const s =
    Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2
  return 2 * 6371008.8 * Math.asin(Math.sqrt(s))
}

// Every pair [i, j] with i < j, closest first; `near` marks those that also get their path stored.
const near = new Set()
const nearKey = (i, j) => (i < j ? `${i}-${j}` : `${j}-${i}`)
stamps.forEach((a, i) => {
  const others = stamps.map((b, j) => [airDistance(a, b), j]).filter(([, j]) => j !== i)
  others.sort((x, y) => x[0] - y[0])
  for (const [, j] of others.slice(0, NEIGHBOURS)) near.add(nearKey(i, j))
})
const pairs = stamps.flatMap((_, j) => stamps.slice(0, j).map((_, i) => [i, j]))
pairs.sort((x, y) => airDistance(stamps[x[0]], stamps[x[1]]) - airDistance(stamps[y[0]], stamps[y[1]]))

const point = (s) => `${s.lon.toFixed(6)},${s.lat.toFixed(6)}`
const pairKey = ([i, j]) => `${point(stamps[i])}|${point(stamps[j])}`
const resultFile = (profile) => `${cache}/results-${profile}.jsonl`

/** Map of pair key → { len, path? }. An interrupted last line is ignored. */
function readResults(profile) {
  const results = new Map()
  if (!existsSync(resultFile(profile))) return results
  for (const line of readFileSync(resultFile(profile), 'utf8').split('\n')) {
    try {
      const { key, ...rest } = JSON.parse(line)
      results.set(key, rest)
    } catch {
      // empty or cut off
    }
  }
  return results
}

async function route(pair, profile) {
  const url = `http://127.0.0.1:${PORT}/brouter?lonlats=${pairKey(pair)}&profile=${profile}&alternativeidx=0&format=geojson`
  const text = await (await fetch(url)).text()
  if (!text.startsWith('{')) throw new Error(`${stamps[pair[0]].id}–${stamps[pair[1]].id}: ${text.trim()}`)
  const feature = JSON.parse(text).features[0]
  let ele = 0
  return {
    len: Number(feature.properties['track-length']),
    path: feature.geometry.coordinates.map(([lon, lat, e]) => [lat, lon, (ele = e ?? ele)]),
  }
}

async function compute() {
  await download(`https://github.com/abrensch/brouter/releases/download/v${VERSION}/brouter-${VERSION}.zip`, `${cache}/brouter-${VERSION}.zip`)
  await download(`https://brouter.de/brouter/segments4/${SEGMENT}`, `${cache}/${SEGMENT}`)
  const app = `${cache}/brouter-${VERSION}`
  if (!existsSync(app)) execFileSync('unzip', ['-q', `${app}.zip`, '-d', cache])

  const jar = `${app}/brouter-${VERSION}-all.jar`
  const server = spawn(
    process.env.JAVA ?? 'java',
    ['-Xmx4g', '-DmaxRunningTime=300', '-cp', jar, 'btools.server.RouteServer', cache, `${app}/profiles2`, cache, String(PORT), String(THREADS), '127.0.0.1'],
    { stdio: 'ignore' },
  )
  let stopped = null
  server.on('error', (e) => (stopped = `Could not start Java: ${e.message}`))
  server.on('exit', (code) => (stopped ??= `BRouter exited with code ${code}. Is port ${PORT} in use?`))
  const stop = () => server.kill()
  process.on('exit', stop)
  process.on('SIGINT', () => process.exit(130))
  process.on('SIGTERM', () => process.exit(143))
  try {
    await new Promise((r) => setTimeout(r, 2500))
    for (const profile of PROFILES) {
      const known = readResults(profile)
      const todo = pairs.filter((p) => {
        const result = known.get(pairKey(p))
        return !result || (near.has(nearKey(...p)) && !result.path)
      })
      const started = Date.now()
      let next = 0
      let done = 0
      const worker = async () => {
        while (next < todo.length) {
          if (stopped) throw new Error(stopped)
          const pair = todo[next++]
          const { len, path } = await route(pair, profile)
          const keep = near.has(nearKey(...pair)) && { path }
          appendFileSync(resultFile(profile), JSON.stringify({ key: pairKey(pair), len, ...keep }) + '\n')
          if (++done % 1000 === 0) console.log(`${profile}: ${done}/${todo.length} in ${Math.round((Date.now() - started) / 1000)} s`)
        }
      }
      await Promise.all(Array.from({ length: THREADS }, worker))
      console.log(`${profile}: complete`)
    }
  } finally {
    stop()
  }
}

function pack() {
  const results = PROFILES.map(readResults)
  const lengths = results.map((r) => (i, j) => r.get(pairKey([i, j]))?.len)
  const missing = results.map((r) => pairs.filter((p) => !r.has(pairKey(p))).length)
  writeFileSync(`${out}/distances.bin`, encodeDistances(stamps, PROFILES, lengths))
  PROFILES.forEach((profile, k) => {
    const paths = pairs
      .filter((p) => near.has(nearKey(...p)) && results[k].get(pairKey(p))?.path)
      .map(([i, j]) => ({ i, j, path: simplify(results[k].get(pairKey([i, j])).path) }))
    const data = encodePaths(stamps, paths)
    writeFileSync(`${out}/${profile}.bin`, data)
    console.log(`${profile}: ${paths.length} of ${near.size} paths, ${(data.length / 1e6).toFixed(2)} MB, ${missing[k]} distances missing`)
  })
}

if (!process.argv.includes('--pack')) await compute()
pack()
