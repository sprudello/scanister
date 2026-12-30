import { isIOS, isStandalone, isIOSSafariNotStandalone, isInAppBrowser } from './deviceDetect'

describe('deviceDetect', () => {
  describe('isIOS', () => {
    it('returns true for iPhone user agent', () => {
      const iphoneUA =
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1'
      expect(isIOS(iphoneUA)).toBe(true)
    })

    it('returns true for iPad user agent', () => {
      const ipadUA =
        'Mozilla/5.0 (iPad; CPU OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1'
      expect(isIOS(ipadUA)).toBe(true)
    })

    it('returns true for iPod user agent', () => {
      const ipodUA =
        'Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1'
      expect(isIOS(ipodUA)).toBe(true)
    })

    it('returns true for iPadOS desktop mode (Macintosh + maxTouchPoints > 1)', () => {
      const macUA =
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15'

      // Mock window.navigator.maxTouchPoints
      Object.defineProperty(window, 'navigator', {
        value: { ...window.navigator, maxTouchPoints: 5 },
        writable: true,
        configurable: true,
      })

      expect(isIOS(macUA)).toBe(true)
    })

    it('returns false for iPadOS desktop mode with maxTouchPoints <= 1', () => {
      const macUA =
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15'

      // Mock window.navigator.maxTouchPoints = 1 (not an iPad)
      Object.defineProperty(window, 'navigator', {
        value: { ...window.navigator, maxTouchPoints: 1 },
        writable: true,
        configurable: true,
      })

      expect(isIOS(macUA)).toBe(false)
    })

    it('returns false for Android user agent', () => {
      const androidUA =
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'
      expect(isIOS(androidUA)).toBe(false)
    })

    it('returns false for desktop Chrome', () => {
      const chromeUA =
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      expect(isIOS(chromeUA)).toBe(false)
    })

    it('returns false for desktop Firefox', () => {
      const firefoxUA =
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0'
      expect(isIOS(firefoxUA)).toBe(false)
    })
  })

  describe('isStandalone', () => {
    it('returns true when navigator.standalone is true (iOS)', () => {
      const mockWindow = {
        navigator: { standalone: true },
        matchMedia: undefined,
      } as unknown as Window

      expect(isStandalone(mockWindow)).toBe(true)
    })

    it('returns true when matchMedia display-mode:standalone matches', () => {
      const mockWindow = {
        navigator: {},
        matchMedia: vi.fn((query: string) => ({
          matches: query === '(display-mode: standalone)',
        })),
      } as unknown as Window

      expect(isStandalone(mockWindow)).toBe(true)
    })

    it('returns false when not standalone', () => {
      const mockWindow = {
        navigator: {},
        matchMedia: vi.fn(() => ({ matches: false })),
      } as unknown as Window

      expect(isStandalone(mockWindow)).toBe(false)
    })

    it('returns false when matchMedia is undefined (SSR/jsdom)', () => {
      const mockWindow = {
        navigator: {},
        matchMedia: undefined,
      } as unknown as Window

      expect(isStandalone(mockWindow)).toBe(false)
    })
  })

  describe('isIOSSafariNotStandalone', () => {
    it('returns true for iOS Safari not in standalone mode', () => {
      const iphoneUA =
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1'

      const mockWindow = {
        navigator: { userAgent: iphoneUA },
        matchMedia: vi.fn(() => ({ matches: false })),
      } as unknown as Window

      // Mock globalThis navigator for isIOS() call
      Object.defineProperty(globalThis, 'navigator', {
        value: { userAgent: iphoneUA },
        writable: true,
        configurable: true,
      })

      expect(isIOSSafariNotStandalone(mockWindow)).toBe(true)
    })

    it('returns false for iOS Safari in standalone mode', () => {
      const iphoneUA =
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1'

      const mockWindow = {
        navigator: { userAgent: iphoneUA, standalone: true },
        matchMedia: undefined,
      } as unknown as Window

      Object.defineProperty(globalThis, 'navigator', {
        value: { userAgent: iphoneUA },
        writable: true,
        configurable: true,
      })

      expect(isIOSSafariNotStandalone(mockWindow)).toBe(false)
    })

    it('returns false for non-iOS device', () => {
      const androidUA =
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'

      const mockWindow = {
        navigator: { userAgent: androidUA },
        matchMedia: vi.fn(() => ({ matches: false })),
      } as unknown as Window

      Object.defineProperty(globalThis, 'navigator', {
        value: { userAgent: androidUA },
        writable: true,
        configurable: true,
      })

      expect(isIOSSafariNotStandalone(mockWindow)).toBe(false)
    })
  })

  describe('isInAppBrowser', () => {
    it('returns true for Instagram in-app browser', () => {
      const instagramUA =
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 312.0.0.22.115'
      expect(isInAppBrowser(instagramUA)).toBe(true)
    })

    it('returns true for Facebook in-app browser', () => {
      const facebookUA =
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/440.0.0.37.97;]'
      expect(isInAppBrowser(facebookUA)).toBe(true)
    })

    it('returns true for WhatsApp in-app browser', () => {
      const whatsappUA =
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/2.24.10.73'
      expect(isInAppBrowser(whatsappUA)).toBe(true)
    })

    it('returns true for Line in-app browser', () => {
      const lineUA =
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Line/13.20.0'
      expect(isInAppBrowser(lineUA)).toBe(true)
    })

    it('returns false for Safari on iOS', () => {
      const safariUA =
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1'
      expect(isInAppBrowser(safariUA)).toBe(false)
    })

    it('returns false for desktop Chrome', () => {
      const chromeUA =
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      expect(isInAppBrowser(chromeUA)).toBe(false)
    })

    it('returns false for desktop Firefox', () => {
      const firefoxUA =
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0'
      expect(isInAppBrowser(firefoxUA)).toBe(false)
    })
  })
})
