import { loadBarcodeDetector, LOCAL_WASM_URL } from './useBarcodeDetector'

vi.mock('barcode-detector/ponyfill', () => {
  const setZXingModuleOverrides = vi.fn()
  class MockBarcodeDetector {
    constructor() {}
    async detect() {
      return [{ rawValue: '4001234567890', format: 'ean_13' }]
    }
  }
  return { setZXingModuleOverrides, BarcodeDetector: MockBarcodeDetector }
})

describe('loadBarcodeDetector', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Remove native BarcodeDetector if it exists
    delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('falls back to wasm when window.BarcodeDetector is not available', async () => {
    const handle = await loadBarcodeDetector()

    expect(handle.source).toBe('wasm')

    // Verify setZXingModuleOverrides was called with locateFile function
    const mod = await import('barcode-detector/ponyfill')
    expect(mod.setZXingModuleOverrides).toHaveBeenCalledWith({
      locateFile: expect.any(Function),
    })

    // Test the locateFile function behavior
    const call = vi.mocked(mod.setZXingModuleOverrides).mock.calls[0][0]
    const locateFile = call.locateFile as (path: string, prefix: string) => string

    // .wasm files should map to LOCAL_WASM_URL
    expect(locateFile('zxing_reader.wasm', '/some/prefix/')).toBe(LOCAL_WASM_URL)

    // Other files should use prefix + path
    expect(locateFile('other.js', '/some/prefix/')).toBe('/some/prefix/other.js')
  })

  it('detect forwards to the underlying detector', async () => {
    const handle = await loadBarcodeDetector()

    const results = await handle.detect(document.createElement('video'))

    expect(results).toEqual([{ rawValue: '4001234567890', format: 'ean_13' }])
  })

  it('uses native BarcodeDetector when available', async () => {
    const mockNativeDetect = vi
      .fn()
      .mockResolvedValue([{ rawValue: '1234567890123', format: 'ean_13' }])

    class MockNativeBarcodeDetector {
      constructor() {}
      detect = mockNativeDetect
    }

    ;(window as unknown as { BarcodeDetector: unknown }).BarcodeDetector = MockNativeBarcodeDetector

    const handle = await loadBarcodeDetector()

    expect(handle.source).toBe('native')

    // Verify ponyfill was not used
    const mod = await import('barcode-detector/ponyfill')
    expect(mod.setZXingModuleOverrides).not.toHaveBeenCalled()

    // Test that native detector is used
    const video = document.createElement('video')
    const results = await handle.detect(video)

    expect(results).toEqual([{ rawValue: '1234567890123', format: 'ean_13' }])
    expect(mockNativeDetect).toHaveBeenCalledWith(video)
  })

  it('falls back to wasm when native constructor throws', async () => {
    class ThrowingNativeBarcodeDetector {
      constructor() {
        throw new Error('Constructor failed')
      }
    }

    ;(window as unknown as { BarcodeDetector: unknown }).BarcodeDetector =
      ThrowingNativeBarcodeDetector

    const handle = await loadBarcodeDetector()

    expect(handle.source).toBe('wasm')

    // Verify ponyfill was used
    const mod = await import('barcode-detector/ponyfill')
    expect(mod.setZXingModuleOverrides).toHaveBeenCalled()
  })
})
