import { createCipheriv, createHash, pbkdf2Sync, randomBytes } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

const ITERATIONS = 600_000
// Constant, so that devices stay unlocked across deployments.
const SALT = 'hwn-pwa-gate-v1'

/**
 * Replaces the built app with a password page plus one encrypted file (AES-256-GCM) that holds the app.
 * Runs before the service worker is generated, so only the encrypted app gets published and cached.
 */
export function passwordGate(password: string): Plugin {
  let outDir = ''
  return {
    name: 'password-gate',
    apply: 'build',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir)
    },
    writeBundle(_, bundle) {
      const files = Object.keys(bundle)
      const js = files.filter((f) => f.endsWith('.js') && f.startsWith('assets/'))
      const css = files.filter((f) => f.endsWith('.css'))
      const others = files.filter((f) => f.startsWith('assets/') && !js.includes(f) && !css.includes(f))
      if (js.length !== 1 || css.length !== 1 || others.length) {
        throw new Error(`The password gate supports one script and one stylesheet, got: ${files.join(', ')}`)
      }
      const read = (f: string) => readFileSync(join(outDir, f), 'utf8')
      const html = read('index.html')
      const part = (re: RegExp) => {
        const m = html.match(re)
        if (!m) throw new Error(`index.html does not match ${re}`)
        return m[1]
      }
      const head = html.match(/<link rel="(?:icon|apple-touch-icon|manifest)"[^>]*>|<meta name="theme-color"[^>]*>/g) ?? []
      const app = JSON.stringify({
        title: part(/<title>(.*?)<\/title>/),
        head: head.join(''),
        body: part(/<body>([\s\S]*)<\/body>/),
        css: read(css[0]),
        js: read(js[0]),
      })

      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', pbkdf2Sync(password, SALT, ITERATIONS, 32, 'sha256'), iv)
      const data = Buffer.concat([iv, cipher.update(app, 'utf8'), cipher.final(), cipher.getAuthTag()])
      const name = `assets/app-${createHash('sha256').update(data).digest('hex').slice(0, 8)}.enc`

      writeFileSync(join(outDir, name), data)
      writeFileSync(
        join(outDir, 'index.html'),
        readFileSync(new URL('./index.html', import.meta.url), 'utf8')
          .replace('%PAYLOAD%', `./${name}`)
          .replace('%SALT%', SALT)
          .replace('%ITERATIONS%', String(ITERATIONS)),
      )
      for (const f of [...js, ...css]) rmSync(join(outDir, f))
    },
  }
}
