// Refreshes src/data/stamps.json from OpenStreetMap (ODbL). Run: npm run update-stamps
import { writeFile } from 'node:fs/promises'

const query = `[out:json][timeout:60];
nwr["ref"~"^HWN [0-9]{3}$"]["tourism"="checkpoint"](51.3,9.9,52.1,11.7);
out center tags;`

const res = await fetch('https://overpass-api.de/api/interpreter', {
  method: 'POST',
  headers: { 'User-Agent': 'hwn-pwa/0.1' },
  body: new URLSearchParams({ data: query }),
  signal: AbortSignal.timeout(90_000),
})
if (!res.ok) throw new Error(`Overpass answered ${res.status}`)
const { elements } = await res.json()

const stamps = elements.map((e) => {
  const num = Number(e.tags.ref.slice(4))
  const winter = e.tags.seasonal === 'winter'
  const { lat, lon } = e.center ?? e
  return {
    id: winter ? `${num}w` : String(num),
    num,
    name: e.tags.name.replace(/^HWN \d{3}\s*-\s*/, ''),
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6)),
    ...(e.tags.website?.startsWith('https://') && { url: e.tags.website }),
  }
})
stamps.sort((a, b) => a.num - b.num || a.id.localeCompare(b.id))

// Refuse to overwrite good data with an incomplete or ambiguous answer.
const found = new Set(stamps.map((s) => s.num))
const missing = Array.from({ length: 222 }, (_, i) => i + 1).filter((n) => !found.has(n))
const ids = stamps.map((s) => s.id)
const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i)
if (missing.length || duplicates.length || found.size !== 222) {
  throw new Error(`Not updated. Missing: [${missing}], duplicate: [${duplicates}], numbers: ${found.size}`)
}

await writeFile(
  new URL('../src/data/stamps.json', import.meta.url),
  '[\n' + stamps.map((s) => '  ' + JSON.stringify(s)).join(',\n') + '\n]\n',
)
console.log(`Wrote ${stamps.length} positions for ${found.size} stamps`)
