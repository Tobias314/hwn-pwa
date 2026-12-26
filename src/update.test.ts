import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkForUpdate } from './update'

afterEach(() => vi.unstubAllGlobals())

class Worker extends EventTarget {
  state = 'installing'
  become(state: string) {
    this.state = state
    this.dispatchEvent(new Event('statechange'))
  }
}

function browser(reg: object | undefined, onLine = true) {
  vi.stubGlobal('navigator', { onLine, serviceWorker: { getRegistration: async () => reg } })
}

describe('checkForUpdate', () => {
  it('reports that nothing is new', async () => {
    browser({ active: {}, update: async () => {} })
    expect(await checkForUpdate()).toBe('current')
  })

  it.each([
    ['installed', 'available'],
    ['redundant', 'failed'],
  ])('waits for the download (%s)', async (state, result) => {
    const worker = new Worker()
    const reg: Record<string, unknown> = { active: {} }
    reg.update = async () => {
      reg.installing = worker
      setTimeout(() => {
        reg.installing = null
        if (state === 'installed') reg.waiting = worker
        worker.become(state)
      })
    }
    browser(reg)
    expect(await checkForUpdate()).toBe(result)
  })

  it('offers an already downloaded version even when offline', async () => {
    browser({ active: {}, waiting: {} }, false)
    expect(await checkForUpdate()).toBe('available')
  })

  it('tells offline, failed and unsupported apart', async () => {
    browser({ active: {} }, false)
    expect(await checkForUpdate()).toBe('offline')
    browser({ active: {}, update: () => Promise.reject(new TypeError()) })
    expect(await checkForUpdate()).toBe('failed')
    browser(undefined)
    expect(await checkForUpdate()).toBe('unsupported')
  })
})
