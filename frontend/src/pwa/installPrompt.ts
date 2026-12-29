interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

type InstallPromptListener = (available: boolean) => void

let deferredPrompt: BeforeInstallPromptEvent | null = null
const listeners = new Set<InstallPromptListener>()

function notify(): void {
  const available = deferredPrompt !== null
  for (const listener of listeners) {
    listener(available)
  }
}

export function initInstallPrompt(win: Window = window): () => void {
  if (typeof window === 'undefined') {
    return () => {}
  }

  const handler = (event: Event) => {
    event.preventDefault()
    deferredPrompt = event as unknown as BeforeInstallPromptEvent
    notify()
  }

  win.addEventListener('beforeinstallprompt', handler)

  return () => {
    win.removeEventListener('beforeinstallprompt', handler)
  }
}

export function canPromptInstall(): boolean {
  return deferredPrompt !== null
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) {
    return 'unavailable'
  }

  try {
    await deferredPrompt.prompt()
    const choice = await deferredPrompt.userChoice
    deferredPrompt = null
    notify()
    return choice.outcome
  } catch {
    deferredPrompt = null
    notify()
    return 'unavailable'
  }
}

export function onInstallPromptChange(callback: InstallPromptListener): () => void {
  callback(deferredPrompt !== null)
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}
