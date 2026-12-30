/**
 * Detect if the current device is iOS (iPhone, iPad, or iPod).
 * Handles both mobile Safari user agents and iPadOS desktop mode.
 */
export function isIOS(ua?: string): boolean {
  const userAgent = ua ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')

  // Check for iPhone, iPad, or iPod in user agent
  if (/iPhone|iPad|iPod/i.test(userAgent)) {
    return true
  }

  // iPadOS 13+ reports as Macintosh but has touch support
  // Check for Macintosh with maxTouchPoints > 1 (indicates iPad)
  if (/Macintosh/i.test(userAgent)) {
    const nav = typeof window !== 'undefined' ? window.navigator : undefined
    if (nav && nav.maxTouchPoints > 1) {
      return true
    }
  }

  return false
}

type NavigatorWithStandalone = Navigator & { standalone?: boolean }

/**
 * Detect if the app is running in standalone mode (installed as PWA).
 * Returns true if running as installed app, false if in browser.
 */
export function isStandalone(win?: Window): boolean {
  const w = win ?? (typeof window !== 'undefined' ? window : undefined)
  if (!w) return false

  // iOS Safari standalone mode check
  if ((w.navigator as NavigatorWithStandalone | undefined)?.standalone === true) {
    return true
  }

  // Standard PWA standalone display mode check
  if (typeof w.matchMedia === 'function') {
    const mediaQuery = w.matchMedia('(display-mode: standalone)')
    if (mediaQuery && mediaQuery.matches) {
      return true
    }
  }

  return false
}

/**
 * Detect if running in iOS Safari but NOT in standalone mode.
 * This is the case where users need to install the app first.
 */
export function isIOSSafariNotStandalone(win?: Window): boolean {
  return isIOS() && !isStandalone(win)
}

/**
 * Detect if running in any iOS browser (Safari, Chrome, Firefox, Edge on iOS).
 * All iOS browsers require the same install flow since they all use WebKit.
 */
export function isIOSSafariBrowser(win?: Window): boolean {
  // On iOS, all browsers are WebKit-based and don't support standalone installation
  // except through Safari's "Add to Home Screen" feature
  return isIOS() && !isStandalone(win)
}

/**
 * Detect if the app is running inside an in-app browser (Facebook, Instagram, WhatsApp, etc.).
 * These browsers have limited capabilities and users should open links in Safari.
 */
export function isInAppBrowser(ua?: string): boolean {
  const userAgent = ua ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')

  // Common in-app browser tokens (case-insensitive)
  const inAppTokens =
    /FBAN|FBAV|FB_IAB|FB4A|Instagram|Line\/|WhatsApp|MicroMessenger|Snapchat|Twitter|TikTok|LinkedInApp|GSA\/|DuckDuckGo|; wv/i

  return inAppTokens.test(userAgent)
}
