import {
  registerServiceWorker,
  onServiceWorkerUpdate,
  isUpdateAvailable,
  applyServiceWorkerUpdate,
  _resetServiceWorkerStateForTests,
} from './registerServiceWorker'

describe('registerServiceWorker', () => {
  beforeEach(() => {
    _resetServiceWorkerStateForTests()
  })

  describe('registerServiceWorker', () => {
    it('returns null and does not register when isProd is false', async () => {
      const mockRegister = vi.fn()
      const nav = { serviceWorker: { register: mockRegister } } as unknown as Navigator

      const result = await registerServiceWorker({
        isProd: false,
        isSecure: true,
        navigatorRef: nav,
      })

      expect(result).toBeNull()
      expect(mockRegister).not.toHaveBeenCalled()
    })

    it('returns null and does not register when isSecure is false', async () => {
      const mockRegister = vi.fn()
      const nav = { serviceWorker: { register: mockRegister } } as unknown as Navigator

      const result = await registerServiceWorker({
        isProd: true,
        isSecure: false,
        navigatorRef: nav,
      })

      expect(result).toBeNull()
      expect(mockRegister).not.toHaveBeenCalled()
    })

    it('returns null when navigator has no serviceWorker property', async () => {
      const nav = {} as unknown as Navigator

      const result = await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav,
      })

      expect(result).toBeNull()
    })

    it('registers service worker when prod and secure', async () => {
      // Production guards reg.addEventListener/reg.update; the fake must provide them.
      const mockReg = {
        waiting: null,
        addEventListener: vi.fn(),
        update: vi.fn().mockResolvedValue(undefined),
      } as unknown as ServiceWorkerRegistration
      const mockRegister = vi.fn().mockResolvedValue(mockReg)
      const nav = {
        serviceWorker: { register: mockRegister, controller: null },
      } as unknown as Navigator

      const result = await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav,
      })

      expect(result).toBe(mockReg)
      expect(mockRegister).toHaveBeenCalledWith('/service-worker.js')
    })

    it('notifies listeners when waiting worker exists on registration', async () => {
      const mockWaiting = { postMessage: vi.fn() } as unknown as ServiceWorker
      const mockReg = {
        waiting: mockWaiting,
        addEventListener: vi.fn(),
        update: vi.fn().mockResolvedValue(undefined),
      } as unknown as ServiceWorkerRegistration
      const mockRegister = vi.fn().mockResolvedValue(mockReg)
      const nav = {
        serviceWorker: { register: mockRegister, controller: {} },
      } as unknown as Navigator

      const listener = vi.fn()
      onServiceWorkerUpdate(listener)

      await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav,
      })

      expect(listener).toHaveBeenCalledWith(true)
      expect(isUpdateAvailable()).toBe(true)
    })

    it('notifies listeners when updatefound fires and worker becomes installed', async () => {
      let stateChangeHandler: (() => void) | undefined = undefined
      const mockNewWorker = {
        state: 'installing',
        addEventListener: vi.fn((event: string, handler: EventListenerOrEventListenerObject) => {
          if (event === 'statechange') {
            stateChangeHandler = handler as () => void
          }
        }),
      }

      const mockReg = {
        waiting: null,
        installing: mockNewWorker,
        addEventListener: vi.fn((event: string, handler: EventListenerOrEventListenerObject) => {
          if (event === 'updatefound') {
            ;(handler as () => void)()
          }
        }),
        update: vi.fn().mockResolvedValue(undefined),
      } as unknown as ServiceWorkerRegistration

      const mockRegister = vi.fn().mockResolvedValue(mockReg)
      const nav = {
        serviceWorker: { register: mockRegister, controller: {} },
      } as unknown as Navigator

      const listener = vi.fn()
      onServiceWorkerUpdate(listener)

      await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav,
      })

      // Simulate worker state change to 'installed'
      mockNewWorker.state = 'installed'
      const stateHandler = stateChangeHandler as unknown as (() => void) | undefined
      if (stateHandler) {
        stateHandler()
      }

      expect(listener).toHaveBeenCalledWith(true)
      expect(isUpdateAvailable()).toBe(true)
    })

    it('calls reg.update() after registration', async () => {
      const mockUpdate = vi.fn().mockResolvedValue(undefined)
      const mockReg = {
        waiting: null,
        addEventListener: vi.fn(),
        update: mockUpdate,
      } as unknown as ServiceWorkerRegistration

      const mockRegister = vi.fn().mockResolvedValue(mockReg)
      const nav = {
        serviceWorker: { register: mockRegister, controller: null },
      } as unknown as Navigator

      await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav,
      })

      expect(mockUpdate).toHaveBeenCalled()
    })
  })

  describe('applyServiceWorkerUpdate', () => {
    it('does nothing when updateAvailable is false', () => {
      const mockReload = vi.fn()
      const win = { location: { reload: mockReload } } as unknown as Window

      applyServiceWorkerUpdate({ windowRef: win })

      expect(mockReload).not.toHaveBeenCalled()
    })

    it('posts SKIP_WAITING and reloads on controllerchange when waiting worker exists', async () => {
      const mockPostMessage = vi.fn()
      const mockWaiting = { postMessage: mockPostMessage } as unknown as ServiceWorker
      let controllerChangeHandler: (() => void) | undefined = undefined

      const mockReg = {
        waiting: mockWaiting,
        addEventListener: vi.fn(),
        update: vi.fn().mockResolvedValue(undefined),
      } as unknown as ServiceWorkerRegistration

      const mockRegister = vi.fn().mockResolvedValue(mockReg)
      const nav = {
        serviceWorker: {
          register: mockRegister,
          controller: {},
          addEventListener: vi.fn((event: string, handler: EventListenerOrEventListenerObject) => {
            if (event === 'controllerchange') {
              controllerChangeHandler = handler as () => void
            }
          }),
        },
      } as unknown as Navigator

      await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav,
      })

      const mockReload = vi.fn()
      const win = { location: { reload: mockReload } } as unknown as Window

      applyServiceWorkerUpdate({ windowRef: win, navigatorRef: nav })

      expect(mockPostMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })

      // Simulate controllerchange event
      const ctrlHandler = controllerChangeHandler as unknown as (() => void) | undefined
      if (ctrlHandler) {
        ctrlHandler()
      }

      expect(mockReload).toHaveBeenCalled()
    })

    it('reloads directly when no waiting worker exists', async () => {
      const mockReg = {
        waiting: null,
        addEventListener: vi.fn(),
        update: vi.fn().mockResolvedValue(undefined),
      } as unknown as ServiceWorkerRegistration

      const mockRegister = vi.fn().mockResolvedValue(mockReg)
      const nav = {
        serviceWorker: { register: mockRegister, controller: {} },
      } as unknown as Navigator

      await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav,
      })

      // Manually set updateAvailable to true for this test
      const listener = vi.fn()
      onServiceWorkerUpdate(listener)

      // Simulate an update being available by triggering the waiting worker scenario
      let stateChangeHandler: (() => void) | undefined = undefined
      const mockNewWorker = {
        state: 'installing',
        addEventListener: vi.fn((event: string, handler: EventListenerOrEventListenerObject) => {
          if (event === 'statechange') {
            stateChangeHandler = handler as () => void
          }
        }),
      }

      const mockReg2 = {
        waiting: null,
        installing: mockNewWorker,
        addEventListener: vi.fn((event: string, handler: EventListenerOrEventListenerObject) => {
          if (event === 'updatefound') {
            ;(handler as () => void)()
          }
        }),
        update: vi.fn().mockResolvedValue(undefined),
      } as unknown as ServiceWorkerRegistration

      const mockRegister2 = vi.fn().mockResolvedValue(mockReg2)
      const nav2 = {
        serviceWorker: { register: mockRegister2, controller: {}, addEventListener: vi.fn() },
      } as unknown as Navigator

      await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav2,
      })

      mockNewWorker.state = 'installed'
      const stateHandler2 = stateChangeHandler as unknown as (() => void) | undefined
      if (stateHandler2) {
        stateHandler2()
      }

      // Now clear the waiting worker to test the fallback path
      _resetServiceWorkerStateForTests()
      const listener2 = vi.fn()
      onServiceWorkerUpdate(listener2)

      // Set updateAvailable manually by simulating a waiting worker scenario
      const mockReg3 = {
        waiting: null,
        addEventListener: vi.fn(),
        update: vi.fn().mockResolvedValue(undefined),
      } as unknown as ServiceWorkerRegistration

      const mockRegister3 = vi.fn().mockResolvedValue(mockReg3)
      const nav3 = {
        serviceWorker: { register: mockRegister3, controller: {}, addEventListener: vi.fn() },
      } as unknown as Navigator

      await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav3,
      })

      // Manually trigger update state (simulate waiting worker scenario)
      let stateChangeHandler2: (() => void) | undefined = undefined
      const mockNewWorker2 = {
        state: 'installing',
        addEventListener: vi.fn((event: string, handler: EventListenerOrEventListenerObject) => {
          if (event === 'statechange') {
            stateChangeHandler2 = handler as () => void
          }
        }),
      }

      const mockReg4 = {
        waiting: null,
        installing: mockNewWorker2,
        addEventListener: vi.fn((event: string, handler: EventListenerOrEventListenerObject) => {
          if (event === 'updatefound') {
            ;(handler as () => void)()
          }
        }),
        update: vi.fn().mockResolvedValue(undefined),
      } as unknown as ServiceWorkerRegistration

      const mockRegister4 = vi.fn().mockResolvedValue(mockReg4)
      const nav4 = {
        serviceWorker: { register: mockRegister4, controller: {}, addEventListener: vi.fn() },
      } as unknown as Navigator

      await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav4,
      })

      mockNewWorker2.state = 'installed'
      const stateHandler3 = stateChangeHandler2 as unknown as (() => void) | undefined
      if (stateHandler3) {
        stateHandler3()
      }

      // Now test applyServiceWorkerUpdate with no waiting worker
      const mockReload = vi.fn()
      const win = { location: { reload: mockReload } } as unknown as Window

      // Temporarily clear registration.waiting to simulate no waiting worker
      ;(mockReg4 as { waiting: ServiceWorker | null }).waiting = null

      applyServiceWorkerUpdate({ windowRef: win, navigatorRef: nav4 })

      expect(mockReload).toHaveBeenCalled()
    })
  })

  describe('onServiceWorkerUpdate', () => {
    it('calls callback immediately with current state and returns unsubscribe function', () => {
      const callback = vi.fn()

      const unsubscribe = onServiceWorkerUpdate(callback)

      expect(callback).toHaveBeenCalledWith(false)
      expect(typeof unsubscribe).toBe('function')
    })

    it('stops calling callback after unsubscribe', async () => {
      const callback1 = vi.fn()
      const callback2 = vi.fn()

      const unsub1 = onServiceWorkerUpdate(callback1)
      onServiceWorkerUpdate(callback2)

      unsub1()

      // Trigger an update
      const mockWaiting = { postMessage: vi.fn() } as unknown as ServiceWorker
      const mockReg = {
        waiting: mockWaiting,
        addEventListener: vi.fn(),
        update: vi.fn().mockResolvedValue(undefined),
      } as unknown as ServiceWorkerRegistration

      const mockRegister = vi.fn().mockResolvedValue(mockReg)
      const nav = {
        serviceWorker: { register: mockRegister, controller: {} },
      } as unknown as Navigator

      await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav,
      })

      expect(callback1).toHaveBeenCalledTimes(1) // Only initial call
      expect(callback2).toHaveBeenCalledTimes(2) // Initial + update notification
    })
  })

  describe('isUpdateAvailable', () => {
    it('returns false initially', () => {
      expect(isUpdateAvailable()).toBe(false)
    })

    it('returns true after waiting worker is detected', async () => {
      const mockWaiting = { postMessage: vi.fn() } as unknown as ServiceWorker
      const mockReg = {
        waiting: mockWaiting,
        addEventListener: vi.fn(),
        update: vi.fn().mockResolvedValue(undefined),
      } as unknown as ServiceWorkerRegistration

      const mockRegister = vi.fn().mockResolvedValue(mockReg)
      const nav = {
        serviceWorker: { register: mockRegister, controller: {} },
      } as unknown as Navigator

      await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav,
      })

      expect(isUpdateAvailable()).toBe(true)
    })
  })
})
