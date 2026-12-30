import { en } from '../i18n/en'

export class NetworkError extends Error {
  constructor(message: string = en.common.networkError) {
    super(message)
    this.name = 'NetworkError'
  }
}

export function isNetworkError(error: unknown): boolean {
  if (error instanceof NetworkError) {
    return true
  }

  if (!(error instanceof Error)) {
    return false
  }

  const name = error.name.toLowerCase()
  const message = error.message.toLowerCase()

  // TypeError from fetch failures is always a network error in browsers
  if (name === 'typeerror') {
    return true
  }

  // Check for specific network error patterns in any Error
  if (
    message.includes('load failed') ||
    message.includes('failed to fetch') ||
    message.includes('fetch failed') ||
    message.includes('networkerror') ||
    message.includes('network request failed') ||
    message.includes('internet connection appears to be offline') ||
    message.includes("the operation couldn't be completed") ||
    message.includes('offline') ||
    message.includes('network connection was lost') ||
    message.includes('network connection lost') ||
    message.includes('could not connect') ||
    message.includes('cannot connect') ||
    message.includes('connection refused') ||
    message.includes('name or service not known') ||
    message.includes('dns lookup failed') ||
    message.includes('the request timed out') ||
    message.includes('operation timed out')
  ) {
    return true
  }

  // Exact matches for specific error messages
  if (message === 'networkerror' || message === 'network request failed') {
    return true
  }

  return false
}

export function userFacingError(error: unknown, fallback: string): string {
  if (isNetworkError(error)) {
    return en.common.networkError
  }

  if (error instanceof Error && error.message) {
    const message = error.message

    // Check for raw browser/HTTP technical errors that should be replaced
    if (
      message === 'Load failed' ||
      message === 'Failed to fetch' ||
      message === 'NetworkError' ||
      /^HTTP \d+/.test(message)
    ) {
      // For network-related patterns, use network error message
      if (isNetworkError(error)) {
        return en.common.networkError
      }
      // For HTTP errors or other technical messages, use fallback
      return fallback
    }

    // Otherwise, preserve the server's error message
    return message
  }

  return fallback
}
