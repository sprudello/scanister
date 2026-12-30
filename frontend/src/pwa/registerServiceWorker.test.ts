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
      expect(mockRegister).toHaveBeenCalledWith('/service-worker.js', { updateViaCache: 'none' })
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

  describe('PRECACHE_WARNING message listener', () => {
    it('logs console.warn when PRECACHE_WARNING message is received', async () => {
      const mockReg = {
        waiting: null,
        addEventListener: vi.fn(),
        update: vi.fn().mockResolvedValue(undefined),
      } as unknown as ServiceWorkerRegistration

      const messageHandlers: Array<(event: MessageEvent) => void> = []
      const mockRegister = vi.fn().mockResolvedValue(mockReg)
      const nav = {
        serviceWorker: {
          register: mockRegister,
          controller: null,
          addEventListener: vi.fn((event: string, handler: (event: MessageEvent) => void) => {
            if (event === 'message') {
              messageHandlers.push(handler)
            }
          }),
        },
      } as unknown as Navigator

      await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav,
      })

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      // Simulate PRECACHE_WARNING message from service worker
      messageHandlers[0]?.({
        data: { type: 'PRECACHE_WARNING', url: '/wasm/zxing_reader.wasm' },
      } as MessageEvent)

      expect(warnSpy).toHaveBeenCalledWith(
        'Some offline assets could not be cached; the scanner may need a connection the first time:',
        '/wasm/zxing_reader.wasm',
      )

      warnSpy.mockRestore()
    })

    it('ignores other message types', async () => {
      const mockReg = {
        waiting: null,
        addEventListener: vi.fn(),
        update: vi.fn().mockResolvedValue(undefined),
      } as unknown as ServiceWorkerRegistration

      const messageHandlers: Array<(event: MessageEvent) => void> = []
      const mockRegister = vi.fn().mockResolvedValue(mockReg)
      const nav = {
        serviceWorker: {
          register: mockRegister,
          controller: null,
          addEventListener: vi.fn((event: string, handler: (event: MessageEvent) => void) => {
            if (event === 'message') {
              messageHandlers.push(handler)
            }
          }),
        },
      } as unknown as Navigator

      await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav,
      })

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      // Simulate a different message type (should be ignored)
      messageHandlers[0]?.({ data: { type: 'OTHER_MESSAGE', url: '/some/path' } } as MessageEvent)

      expect(warnSpy).not.toHaveBeenCalled()

      warnSpy.mockRestore()
    })

    it('attaches message listener only once even if register called twice', async () => {
      const mockReg = {
        waiting: null,
        addEventListener: vi.fn(),
        update: vi.fn().mockResolvedValue(undefined),
      } as unknown as ServiceWorkerRegistration

      let addEventListenerCallCount = 0
      const mockRegister = vi.fn().mockResolvedValue(mockReg)
      const nav = {
        serviceWorker: {
          register: mockRegister,
          controller: null,
          addEventListener: vi.fn(() => {
            addEventListenerCallCount++
          }),
        },
      } as unknown as Navigator

      await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav,
      })

      expect(addEventListenerCallCount).toBe(1)

      // Call register again (should not attach listener again)
      await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav,
      })

      expect(addEventListenerCallCount).toBe(1)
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

    it('calling applyServiceWorkerUpdate twice registers only one controllerchange listener and calls postMessage once', async () => {
      const mockPostMessage = vi.fn()
      const mockWaiting = { postMessage: mockPostMessage } as unknown as ServiceWorker

      let controllerChangeCallCount = 0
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
          addEventListener: vi.fn((event: string) => {
            if (event === 'controllerchange') {
              controllerChangeCallCount++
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

      // First call
      applyServiceWorkerUpdate({ windowRef: win, navigatorRef: nav })
      // Second call (should be no-op due to applyingUpdate guard)
      applyServiceWorkerUpdate({ windowRef: win, navigatorRef: nav })

      expect(mockPostMessage).toHaveBeenCalledTimes(1)
      expect(controllerChangeCallCount).toBe(1)
    })

    it('falls back to reload when postMessage throws and resets applyingUpdate for retry', async () => {
      const mockReload = vi.fn()
      const win = { location: { reload: mockReload } } as unknown as Window

      const mockPostMessage = vi.fn(() => {
        throw new Error('postMessage failed')
      })
      const mockWaiting = { postMessage: mockPostMessage } as unknown as ServiceWorker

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
          addEventListener: vi.fn(),
        },
      } as unknown as Navigator

      await registerServiceWorker({
        isProd: true,
        isSecure: true,
        navigatorRef: nav,
      })

      // First call: postMessage throws, should fallback to reload
      applyServiceWorkerUpdate({ windowRef: win, navigatorRef: nav })

      expect(mockReload).toHaveBeenCalled()

      // Second call: applyingUpdate was reset, so this should proceed again
      const mockReload2 = vi.fn()
      const win2 = { location: { reload: mockReload2 } } as unknown as Window

      applyServiceWorkerUpdate({ windowRef: win2, navigatorRef: nav })

      // Should have attempted postMessage again (and thrown again)
      expect(mockPostMessage).toHaveBeenCalledTimes(2)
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
