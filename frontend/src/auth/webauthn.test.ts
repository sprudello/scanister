import { describe, it, expect } from 'vitest'
import { base64UrlToBytes, bytesToBase64Url, credentialToJson } from './webauthn'

describe('base64UrlToBytes', () => {
  it('decodes base64url string to bytes', () => {
    // "hello" in base64url is "aGVsbG8"
    const bytes = base64UrlToBytes('aGVsbG8')
    expect(bytes).toBeInstanceOf(Uint8Array)
    expect(Array.from(bytes)).toEqual([104, 101, 108, 108, 111])
  })

  it('handles URL-safe characters', () => {
    // Test with - and _ characters (base64url uses these instead of + and /)
    // Bytes [251, 255] encode to "+/8=" in standard base64, "-_8" in base64url
    const bytes = base64UrlToBytes('-_8')
    expect(bytes).toBeInstanceOf(Uint8Array)
    expect(Array.from(bytes)).toEqual([251, 255])
  })

  it('handles empty string', () => {
    const bytes = base64UrlToBytes('')
    expect(bytes).toHaveLength(0)
  })
})

describe('bytesToBase64Url', () => {
  it('encodes bytes to base64url string', () => {
    const bytes = new Uint8Array([104, 101, 108, 108, 111]) // "hello"
    const result = bytesToBase64Url(bytes)
    expect(result).toBe('aGVsbG8')
  })

  it('handles ArrayBuffer input', () => {
    const buffer = new Uint8Array([104, 101, 108, 108, 111]).buffer
    const result = bytesToBase64Url(buffer)
    expect(result).toBe('aGVsbG8')
  })

  it('handles empty array', () => {
    const bytes = new Uint8Array([])
    const result = bytesToBase64Url(bytes)
    expect(result).toBe('')
  })

  it('round-trips correctly', () => {
    const original = new Uint8Array([1, 2, 3, 255, 254, 253])
    const encoded = bytesToBase64Url(original)
    const decoded = base64UrlToBytes(encoded)
    expect(Array.from(decoded)).toEqual(Array.from(original))
  })
})

describe('credentialToJson', () => {
  it('handles attestation response (duck-typed)', () => {
    // Create a mock credential with attestation response
    const mockCredential = {
      id: 'cred-123',
      rawId: new Uint8Array([1, 2, 3]).buffer,
      type: 'public-key' as PublicKeyCredentialType,
      response: {
        clientDataJSON: new Uint8Array([99, 108, 105]).buffer, // "cli"
        attestationObject: new Uint8Array([97, 116, 116]).buffer, // "att"
        getTransports: () => ['internal'],
      },
      getClientExtensionResults: () => ({}),
    } as unknown as PublicKeyCredential

    const result = credentialToJson(mockCredential)
    expect(result).toHaveProperty('id', 'cred-123')
    expect(result).toHaveProperty('type', 'public-key')
    expect(result).toHaveProperty('response')
    const response = (result as { response: Record<string, unknown> }).response
    expect(response).toHaveProperty('clientDataJSON')
    expect(response).toHaveProperty('attestationObject')
    expect(response).toHaveProperty('transports', ['internal'])
  })

  it('handles attestation response without getTransports', () => {
    const mockCredential = {
      id: 'cred-456',
      rawId: new Uint8Array([4, 5, 6]).buffer,
      type: 'public-key' as PublicKeyCredentialType,
      response: {
        clientDataJSON: new Uint8Array([99, 108, 105]).buffer,
        attestationObject: new Uint8Array([97, 116, 116]).buffer,
        // No getTransports method
      },
      getClientExtensionResults: () => ({}),
    } as unknown as PublicKeyCredential

    const result = credentialToJson(mockCredential)
    const response = (result as { response: Record<string, unknown> }).response
    expect(response).not.toHaveProperty('transports')
  })

  it('handles assertion response (duck-typed)', () => {
    const mockCredential = {
      id: 'cred-789',
      rawId: new Uint8Array([7, 8, 9]).buffer,
      type: 'public-key' as PublicKeyCredentialType,
      response: {
        clientDataJSON: new Uint8Array([99, 108, 105]).buffer,
        authenticatorData: new Uint8Array([97, 117, 116]).buffer, // "aut"
        signature: new Uint8Array([115, 105, 103]).buffer, // "sig"
        userHandle: new Uint8Array([117, 115, 114]).buffer, // "usr"
      },
      getClientExtensionResults: () => ({}),
    } as unknown as PublicKeyCredential

    const result = credentialToJson(mockCredential)
    const response = (result as { response: Record<string, unknown> }).response
    expect(response).toHaveProperty('clientDataJSON')
    expect(response).toHaveProperty('authenticatorData')
    expect(response).toHaveProperty('signature')
    expect(response).toHaveProperty('userHandle')
  })

  it('handles assertion response with null userHandle', () => {
    const mockCredential = {
      id: 'cred-abc',
      rawId: new Uint8Array([10, 11, 12]).buffer,
      type: 'public-key' as PublicKeyCredentialType,
      response: {
        clientDataJSON: new Uint8Array([99, 108, 105]).buffer,
        authenticatorData: new Uint8Array([97, 117, 116]).buffer,
        signature: new Uint8Array([115, 105, 103]).buffer,
        userHandle: null,
      },
      getClientExtensionResults: () => ({}),
    } as unknown as PublicKeyCredential

    const result = credentialToJson(mockCredential)
    const response = (result as { response: Record<string, unknown> }).response
    expect(response).toHaveProperty('userHandle', null)
  })

  it('throws on unsupported response type', () => {
    const mockCredential = {
      id: 'cred-xyz',
      rawId: new Uint8Array([13, 14, 15]).buffer,
      type: 'public-key' as PublicKeyCredentialType,
      response: {
        // Neither attestationObject nor signature
        clientDataJSON: new Uint8Array([99, 108, 105]).buffer,
      },
      getClientExtensionResults: () => ({}),
    } as unknown as PublicKeyCredential

    expect(() => credentialToJson(mockCredential)).toThrow('Unsupported credential response type')
  })
})
