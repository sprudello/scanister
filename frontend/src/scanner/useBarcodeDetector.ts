export type DetectedBarcode = { rawValue: string; format: string }

export type DetectorHandle = {
  detect(
    source: ImageBitmapSource | HTMLVideoElement | HTMLCanvasElement | ImageBitmap,
  ): Promise<DetectedBarcode[]>
  source: 'native' | 'wasm'
}

export const SUPPORTED_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'] as const

export const LOCAL_WASM_URL = '/wasm/zxing_reader.wasm'

type NativeBarcodeDetectorConstructor = new (options: { formats: string[] }) => {
  detect(
    source: ImageBitmapSource | HTMLVideoElement | HTMLCanvasElement | ImageBitmap,
  ): Promise<Array<{ rawValue: string; format: string }>>
}

declare global {
  interface Window {
    BarcodeDetector?: NativeBarcodeDetectorConstructor
  }
}

export async function loadBarcodeDetector(): Promise<DetectorHandle> {
  // Try native BarcodeDetector API first
  if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
    try {
      const Native = window.BarcodeDetector as NativeBarcodeDetectorConstructor
      const detector = new Native({ formats: [...SUPPORTED_FORMATS] })
      return {
        detect: async (source) => {
          const results = await detector.detect(source)
          return results.map((r) => ({ rawValue: r.rawValue, format: r.format }))
        },
        source: 'native',
      }
    } catch {
      // Native constructor failed, fall through to wasm
    }
  }

  // Fallback to barcode-detector ponyfill with zxing-wasm
  const mod = await import('barcode-detector/ponyfill')
  mod.setZXingModuleOverrides({
    locateFile: (path: string, prefix: string) =>
      path.endsWith('.wasm') ? LOCAL_WASM_URL : prefix + path,
  })
  const detector = new mod.BarcodeDetector({ formats: [...SUPPORTED_FORMATS] })

  return {
    detect: async (source) => {
      const results = await detector.detect(source)
      return results.map((r) => ({ rawValue: r.rawValue, format: r.format }))
    },
    source: 'wasm',
  }
}
