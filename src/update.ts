declare const __BUILD_TIME__: string // set in vite.config.ts

export const buildTime = new Date(__BUILD_TIME__)

export type CheckResult = 'available' | 'current' | 'offline' | 'failed' | 'unsupported'

const CHECK_EVERY = 60 * 60 * 1000

// The page itself registers the service worker (registerSW.js), which also checks for a new version on every launch.
let lastCheck = Date.now()

/** Resolves once the worker has been downloaded completely, or has failed. */
function settled(worker: ServiceWorker) {
  return new Promise<void>((done) => {
    const look = () => {
      if (worker.state === 'installing') return
      worker.removeEventListener('statechange', look)
      done()
    }
    worker.addEventListener('statechange', look)
    look()
  })
}

/** Looks for a new version and downloads it. It stays inactive until applyUpdate() or until the app has been closed. */
export async function checkForUpdate(): Promise<CheckResult> {
  const reg = await navigator.serviceWorker?.getRegistration()
  if (!reg) return 'unsupported' // e.g. the development server
  if (reg.waiting) return 'available'
  if (!navigator.onLine) return 'offline'
  if (!reg.active) return 'current' // first visit: this version was loaded just now
  try {
    if (!reg.installing) await reg.update()
    const worker = reg.installing
    if (worker) await settled(worker)
    if (worker?.state === 'redundant') return 'failed'
  } catch {
    return 'failed'
  }
  lastCheck = Date.now()
  return reg.waiting ? 'available' : 'current'
}

/** Calls back whenever a new version is ready, and looks for one when the app returns to the foreground. */
export async function watchForUpdates(onAvailable: () => void) {
  if (!navigator.serviceWorker) return
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastCheck >= CHECK_EVERY) void checkForUpdate()
  })
  const reg = await navigator.serviceWorker.ready
  const follow = async () => {
    if (reg.installing) await settled(reg.installing)
    if (reg.waiting) onAvailable()
  }
  reg.addEventListener('updatefound', () => void follow())
  void follow()
}

/** Activates the new version and restarts the app with it. */
export async function applyUpdate() {
  const waiting = (await navigator.serviceWorker.getRegistration())?.waiting
  if (!waiting) return location.reload() // already activated from another tab
  waiting.addEventListener('statechange', () => {
    if (waiting.state === 'activated') location.reload()
  })
  waiting.postMessage({ type: 'SKIP_WAITING' })
}
