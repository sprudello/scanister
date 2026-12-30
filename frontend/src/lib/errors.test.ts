import { NetworkError, isNetworkError, userFacingError } from './errors'

describe('errors', () => {
  describe('NetworkError', () => {
    it('creates an error with default message', () => {
      const error = new NetworkError()
      expect(error).toBeInstanceOf(Error)
      expect(error.name).toBe('NetworkError')
      expect(error.message).toBe('You appear to be offline. Check your connection and try again.')
    })

    it('creates an error with custom message', () => {
      const error = new NetworkError('Custom network error')
      expect(error.message).toBe('Custom network error')
    })
  })

  describe('isNetworkError', () => {
    it('returns true for NetworkError instances', () => {
      const error = new NetworkError()
      expect(isNetworkError(error)).toBe(true)
    })

    it('returns true for TypeError with "Load failed" message', () => {
      const error = new TypeError('Load failed')
      expect(isNetworkError(error)).toBe(true)
    })

    it('returns true for TypeError with "Failed to fetch" message', () => {
      const error = new TypeError('Failed to fetch')
      expect(isNetworkError(error)).toBe(true)
    })

    it('returns true for any TypeError (fetch network failures)', () => {
      const error = new TypeError('Some other type error')
      expect(isNetworkError(error)).toBe(true)
    })

    it('returns true for Error with "fetch failed" message', () => {
      const error = new Error('Fetch failed')
      expect(isNetworkError(error)).toBe(true)
    })

    it('returns true for Error with "network request failed" message', () => {
      const error = new Error('Network request failed')
      expect(isNetworkError(error)).toBe(true)
    })

    it('returns true for Error with offline message', () => {
      const error = new Error('The Internet connection appears to be offline.')
      expect(isNetworkError(error)).toBe(true)
    })

    it('returns true for Safari NSURLError message', () => {
      const error = new Error("the operation couldn't be completed. NSURLErrorDomain")
      expect(isNetworkError(error)).toBe(true)
    })

    it('returns true for WebKit "network connection was lost" message', () => {
      const error = new Error('The network connection was lost.')
      expect(isNetworkError(error)).toBe(true)
    })

    it('returns true for "could not connect" message', () => {
      const error = new Error('Could not connect to server')
      expect(isNetworkError(error)).toBe(true)
    })

    it('returns true for "connection refused" message', () => {
      const error = new Error('Connection refused')
      expect(isNetworkError(error)).toBe(true)
    })

    it('returns true for "name or service not known" message', () => {
      const error = new Error('Name or service not known')
      expect(isNetworkError(error)).toBe(true)
    })

    it('returns true for "the request timed out" message', () => {
      const error = new Error('The request timed out')
      expect(isNetworkError(error)).toBe(true)
    })

    it('returns false for regular server errors', () => {
      const error = new Error('Invalid invite')
      expect(isNetworkError(error)).toBe(false)
    })

    it('returns false for server error with "timeout" word', () => {
      const error = new Error('Session timeout, please log in again')
      expect(isNetworkError(error)).toBe(false)
    })

    it('returns false for HTTP status errors', () => {
      const error = new Error('HTTP 404: Not Found')
      expect(isNetworkError(error)).toBe(false)
    })

    it('returns false for non-Error values', () => {
      expect(isNetworkError('string')).toBe(false)
      expect(isNetworkError(null)).toBe(false)
      expect(isNetworkError(undefined)).toBe(false)
      expect(isNetworkError({})).toBe(false)
    })
  })

  describe('userFacingError', () => {
    it('returns network error message for NetworkError', () => {
      const error = new NetworkError()
      expect(userFacingError(error, 'Fallback')).toBe(
        'You appear to be offline. Check your connection and try again.',
      )
    })

    it('returns network error message for TypeError with "Load failed"', () => {
      const error = new TypeError('Load failed')
      expect(userFacingError(error, 'Fallback')).toBe(
        'You appear to be offline. Check your connection and try again.',
      )
    })

    it('returns network error message for TypeError with "Failed to fetch"', () => {
      const error = new TypeError('Failed to fetch')
      expect(userFacingError(error, 'Fallback')).toBe(
        'You appear to be offline. Check your connection and try again.',
      )
    })

    it('returns network error message for Safari NSURLError', () => {
      const error = new Error("the operation couldn't be completed. NSURLErrorDomain")
      expect(userFacingError(error, 'Fallback')).toBe(
        'You appear to be offline. Check your connection and try again.',
      )
    })

    it('preserves server error messages', () => {
      const error = new Error('Invalid invite')
      expect(userFacingError(error, 'Fallback')).toBe('Invalid invite')
    })

    it('returns fallback for HTTP status errors', () => {
      const error = new Error('HTTP 404: Not Found')
      expect(userFacingError(error, 'Something went wrong')).toBe('Something went wrong')
    })

    it('returns fallback for non-Error values', () => {
      expect(userFacingError('string', 'Fallback')).toBe('Fallback')
      expect(userFacingError(null, 'Fallback')).toBe('Fallback')
      expect(userFacingError(undefined, 'Fallback')).toBe('Fallback')
    })

    it('returns fallback for Error with empty message', () => {
      const error = new Error('')
      expect(userFacingError(error, 'Fallback')).toBe('Fallback')
    })
  })
})
