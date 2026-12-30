type Options = {
  isProd?: boolean
  isSecure?: boolean
  navigatorRef?: Navigator
  windowRef?: Window
  locationRef?: Pick<Location, 'reload'>
}

type UpdateListener = (available: boolean) => void

let updateAvailable = false
let waitingWorker: ServiceWorker | null = null
let registration: ServiceWorkerRegistration | null = null
let messageListenerAttached = false
let applyingUpdate = false
const listeners = new Set<UpdateListener>()

function notify(): void {
  for (const listener of listeners) {
    listener(updateAvailable)
  }
}

export function onServiceWorkerUpdate(callback: UpdateListener): () => void {
  callback(updateAvailable)
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}

export function isUpdateAvailable(): boolean {
  return updateAvailable
}

export async function registerServiceWorker(
  options: Options = {},
): Promise<ServiceWorkerRegistration | null> {
  const isProd = options.isProd ?? import.meta.env.PROD
  const isSecure = options.isSecure ?? (typeof window !== 'undefined' && window.isSecureContext)
  const nav = options.navigatorRef ?? (typeof navigator !== 'undefined' ? navigator : undefined)

  if (!isProd || !isSecure || !nav || !('serviceWorker' in nav)) {
    return null
  }

  try {
    const reg = await nav.serviceWorker.register('/service-worker.js', { updateViaCache: 'none' })
    registration = reg

    // Check if there's already a waiting worker on initial load
    if (reg.waiting) {
      updateAvailable = true
      waitingWorker = reg.waiting
      notify()
    }

    // Listen for optional-asset precache warnings from the service worker.
    // Guard for test mocks that lack addEventListener; attach once per module lifetime.
    if (!messageListenerAttached && typeof nav.serviceWorker.addEventListener === 'function') {
      messageListenerAttached = true
      nav.serviceWorker.addEventListener('message', (event: MessageEvent) => {
        const data = event.data as { type?: string; url?: string } | undefined
        if (data?.type === 'PRECACHE_WARNING' && typeof data.url === 'string') {
          console.warn(
            'Some offline assets could not be cached; the scanner may need a connection the first time:',
            data.url,
          )
        }
      })
    }

    // Listen for updates (guard for test mocks that lack methods)
    if (typeof reg.addEventListener === 'function') {
      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing
        if (!newWorker) return

        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && nav.serviceWorker.controller) {
            updateAvailable = true
            waitingWorker = newWorker
            notify()
          }
        })
      })
    }

    // Revalidate on app load (guard for test mocks that lack methods)
    if (typeof reg.update === 'function') {
      reg.update().catch(() => {})
    }

    return reg
  } catch {
    return null
  }
}

export function applyServiceWorkerUpdate(
  options: { windowRef?: Window; navigatorRef?: Navigator } = {},
): void {
  const win = options.windowRef ?? (typeof window !== 'undefined' ? window : undefined)
  const nav = options.navigatorRef ?? (typeof navigator !== 'undefined' ? navigator : undefined)

  if (!updateAvailable || applyingUpdate) return

  const waiting = registration ? registration.waiting : waitingWorker

  if (waiting) {
    const sw = nav?.serviceWorker
    // Listen for controllerchange before sending SKIP_WAITING (guard for test mocks).
    const onControllerChange = () => {
      if (win) {
        win.location.reload()
      }
    }

    if (sw && typeof sw.addEventListener === 'function') {
      sw.addEventListener('controllerchange', onControllerChange, { once: true })
    }

    applyingUpdate = true
    try {
      waiting.postMessage({ type: 'SKIP_WAITING' })
    } catch {
      applyingUpdate = false
      if (win) {
        win.location.reload()
      }
    }
  } else if (win) {
    // No waiting worker, just reload
    win.location.reload()
  }
}

export function _resetServiceWorkerStateForTests(): void {
  updateAvailable = false
  waitingWorker = null
  registration = null
  messageListenerAttached = false
  applyingUpdate = false
  listeners.clear()
}
