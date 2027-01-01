import {
  compressPhoto,
  isHeifContainer,
  PhotoCompressionError,
  scaleToLongestEdge,
} from './compressImage'

type FakeContext = { drawImage: ReturnType<typeof vi.fn> }

type CanvasStubOptions = {
  /**
   * Returns the blob for a toBlob call; null simulates a failed encode.
   * canvasIndex increments per created canvas: first canvas (full photo) is 1,
   * second canvas (preview) is 2.
   */
  blobFor?: (quality: number, canvasIndex: number) => Blob | null
  /** When true, getContext('2d') returns null. */
  contextNull?: boolean
  /** Collects the drawImage destination sizes (width, height). */
  drawSizes?: Array<{ width: number; height: number }>
  /** Records every MIME type argument passed to toBlob. */
  mimeTypes?: string[]
  /** Records every blob handed back by a canvas encode, in call order. */
  encodedBlobs?: Blob[]
}

function makeBlob(sizeBytes: number): Blob {
  return new Blob([new Uint8Array(sizeBytes)], { type: 'image/jpeg' })
}

/**
 * Stub document.createElement so 'canvas' returns a fake canvas whose toBlob
 * hands back blobs sized from the requested quality. The first created canvas
 * is the full photo, the second is the preview.
 */
function stubCanvas(options: CanvasStubOptions = {}): void {
  const original = document.createElement.bind(document)
  let canvasCount = 0
  vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
    if (tagName.toLowerCase() === 'canvas') {
      canvasCount += 1
      const index = canvasCount
      const context: FakeContext | null = options.contextNull
        ? null
        : {
            drawImage: vi.fn(
              (_bitmap: unknown, _x: number, _y: number, width: number, height: number) => {
                options.drawSizes?.push({ width, height })
              },
            ),
          }
      return {
        width: 0,
        height: 0,
        getContext: vi.fn(() => context),
        toBlob: vi.fn((callback: BlobCallback, type?: string, quality?: number) => {
          options.mimeTypes?.push(type ?? '')
          const blob = options.blobFor ? options.blobFor(quality ?? 1, index) : makeBlob(1024)
          if (blob) {
            options.encodedBlobs?.push(blob)
          }
          callback(blob)
        }),
      } as unknown as HTMLElement
    }
    return original(tagName)
  })
}

function stubBitmap(width: number, height: number): { close: ReturnType<typeof vi.fn> } {
  const bitmap = { width, height, close: vi.fn() }
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap))
  return bitmap
}

const sourceBlob = new Blob([new Uint8Array(16)], { type: 'image/jpeg' })

/** ISO-BMFF header: box size, 'ftyp', major brand, minor version, compatible brands. */
function makeHeifBlob(brand = 'heic'): Blob {
  const head = new Uint8Array(24)
  head.set([0, 0, 0, 24], 0)
  head.set([0x66, 0x74, 0x79, 0x70], 4) // 'ftyp'
  for (let i = 0; i < 4; i += 1) {
    head[8 + i] = brand.charCodeAt(i)
  }
  return new Blob([head], { type: 'image/heic' })
}

function makeJpegBlob(): Blob {
  return new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])], {
    type: 'image/jpeg',
  })
}

describe('scaleToLongestEdge', () => {
  it('keeps the size when the longest edge is already below maxEdge (no upscale)', () => {
    expect(scaleToLongestEdge(100, 80, 1024)).toEqual({ width: 100, height: 80 })
  })

  it('scales a large image down maintaining aspect ratio', () => {
    expect(scaleToLongestEdge(2048, 1024, 1024)).toEqual({ width: 1024, height: 512 })
  })

  it('rounds to at least 1px on both axes', () => {
    expect(scaleToLongestEdge(3000, 10, 100)).toEqual({ width: 100, height: 1 })
  })

  it('returns the original size when the longest edge equals maxEdge', () => {
    expect(scaleToLongestEdge(1024, 768, 1024)).toEqual({ width: 1024, height: 768 })
  })
})

describe('compressPhoto', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('does not upscale a small image and keeps its dimensions', async () => {
    stubBitmap(100, 80)
    // Full photo fits the target immediately; preview stays within 30KB.
    stubCanvas({
      blobFor: (_quality, canvasIndex) => makeBlob(canvasIndex === 1 ? 50_000 : 20_000),
    })

    const result = await compressPhoto(sourceBlob)

    expect(result.width).toBe(100)
    expect(result.height).toBe(80)
    expect(result.full.size).toBe(50_000)
    expect(result.preview.size).toBeLessThanOrEqual(30_720)
  })

  it('resizes a large image so the longest edge is maxEdge', async () => {
    stubBitmap(2048, 1024)
    const drawSizes: Array<{ width: number; height: number }> = []
    stubCanvas({
      blobFor: (_quality, canvasIndex) => makeBlob(canvasIndex === 1 ? 50_000 : 20_000),
      drawSizes,
    })

    const result = await compressPhoto(sourceBlob)

    expect(result.width).toBe(1024)
    expect(result.height).toBe(512)
    // Full canvas drawn at 1024x512, preview canvas at 200x100.
    expect(drawSizes).toContainEqual({ width: 1024, height: 512 })
    expect(drawSizes).toContainEqual({ width: 200, height: 100 })
    expect(result.full.size).toBe(50_000)
    expect(result.preview.size).toBeLessThanOrEqual(30_720)
  })

  it('lowers quality until the blob fits targetBytes and outputs JPEG', async () => {
    stubBitmap(800, 600)
    const fullQualities: number[] = []
    // Full photo sizes only fit the ~100KB target from quality 0.45 down
    // (200_000 * q <= 102_400); preview encodes always fit.
    stubCanvas({
      blobFor: (quality, canvasIndex) => {
        if (canvasIndex === 1) {
          fullQualities.push(quality)
          return makeBlob(Math.round(200_000 * quality))
        }
        return makeBlob(20_000)
      },
    })

    const result = await compressPhoto(sourceBlob)

    // Starts at 0.85, strictly decreasing by 0.1; first fit is 0.45 (90_000).
    expect(fullQualities[0]).toBeCloseTo(0.85)
    for (let i = 1; i < fullQualities.length; i += 1) {
      expect(fullQualities[i - 1] - fullQualities[i]).toBeCloseTo(0.1)
    }
    expect(fullQualities[fullQualities.length - 1]).toBeCloseTo(0.45)
    expect(result.full.size).toBeLessThanOrEqual(102_400)
    expect(result.full.type).toBe('image/jpeg')
  })

  it('keeps the first blob when it already fits targetBytes', async () => {
    stubBitmap(800, 600)
    const fullQualities: number[] = []
    stubCanvas({
      blobFor: (quality, canvasIndex) => {
        if (canvasIndex === 1) {
          fullQualities.push(quality)
        }
        return makeBlob(canvasIndex === 1 ? 50_000 : 20_000)
      },
    })

    const result = await compressPhoto(sourceBlob)

    expect(fullQualities).toEqual([0.85])
    // The preview is a separate encode on its own canvas.
    expect(result.preview.size).toBe(20_000)
  })

  it('rescues with the hard maxBytes cap when targetBytes is unreachable', async () => {
    stubBitmap(800, 600)
    const fullQualities: number[] = []
    // baseSize 500_000 never fits 102_400 (even 0.35 -> 175_000 is above the
    // target), so the loop keeps decreasing until quality <= minQuality and the
    // blob fits maxBytes: 0.25 -> 125_000, which is > targetBytes 102_400 but
    // <= maxBytes 307_200. This exercises the rescue branch
    // `quality <= minQuality && blob.size <= maxBytes`. Preview always fits.
    stubCanvas({
      blobFor: (quality, canvasIndex) => {
        if (canvasIndex === 1) {
          fullQualities.push(quality)
          return makeBlob(Math.round(500_000 * quality))
        }
        return makeBlob(20_000)
      },
    })

    const result = await compressPhoto(sourceBlob, { targetBytes: 102_400, maxBytes: 307_200 })

    // Rescue accepted the blob via the hard cap, not the target branch.
    expect(result.full.size).toBe(125_000)
    expect(result.full.size).toBeGreaterThan(102_400)
    expect(result.full.size).toBeLessThanOrEqual(307_200)
    expect(fullQualities[0]).toBeCloseTo(0.85)
    // Strictly decreasing, no duplicate encodes of the same quality.
    for (let i = 1; i < fullQualities.length; i += 1) {
      expect(fullQualities[i - 1] - fullQualities[i]).toBeCloseTo(0.1)
    }
    expect(new Set(fullQualities).size).toBe(fullQualities.length)
    // Stops at the rescue quality: 0.25 <= minQuality 0.3 and 125_000 fits max.
    expect(fullQualities[fullQualities.length - 1]).toBeCloseTo(0.25)
    expect(fullQualities[fullQualities.length - 1]).toBeGreaterThanOrEqual(0.1)
  })

  it('throws COMPRESSION_FAILED when even quality 0.1 exceeds maxBytes', async () => {
    stubBitmap(800, 600)
    // 5_000_000 * 0.1 = 500_000 > 307_200 at every quality down to the floor.
    stubCanvas({ blobFor: (quality) => makeBlob(Math.round(5_000_000 * quality)) })

    await expect(compressPhoto(sourceBlob)).rejects.toMatchObject({
      name: 'PhotoCompressionError',
      code: 'COMPRESSION_FAILED',
    })
  })

  it('throws COMPRESSION_FAILED with a tiny qualityStep instead of looping forever', async () => {
    stubBitmap(800, 600)
    // A step below 0.01 would round back to the same quality and stall the
    // loop; the effective step must stay >= 0.01 so it reaches the floor and
    // rejects (5_000_000 * 0.1 = 500_000 > maxBytes at every quality).
    stubCanvas({ blobFor: (quality) => makeBlob(Math.round(5_000_000 * quality)) })

    await expect(compressPhoto(sourceBlob, { qualityStep: 0.005 })).rejects.toMatchObject({
      name: 'PhotoCompressionError',
      code: 'COMPRESSION_FAILED',
    })
  })

  it('keeps full qualities strictly decreasing with a tiny qualityStep', async () => {
    stubBitmap(800, 600)
    const fullQualities: number[] = []
    // 200_000 * q fits the ~100KB target from 0.51 down; with an effective
    // step of 0.01 the qualities must decrease by exactly that, never repeat.
    stubCanvas({
      blobFor: (quality, canvasIndex) => {
        if (canvasIndex === 1) {
          fullQualities.push(quality)
          return makeBlob(Math.round(200_000 * quality))
        }
        return makeBlob(20_000)
      },
    })

    const result = await compressPhoto(sourceBlob, { qualityStep: 0.005 })

    expect(fullQualities[0]).toBeCloseTo(0.85)
    for (let i = 1; i < fullQualities.length; i += 1) {
      expect(fullQualities[i - 1] - fullQualities[i]).toBeCloseTo(0.01)
      expect(fullQualities[i]).toBeLessThan(fullQualities[i - 1])
    }
    expect(new Set(fullQualities).size).toBe(fullQualities.length)
    // First fit: 200_000 * 0.51 = 102_000 <= 102_400.
    expect(fullQualities[fullQualities.length - 1]).toBeCloseTo(0.51)
    expect(result.full.size).toBeLessThanOrEqual(102_400)
  })

  it('throws PREVIEW_FAILED with a tiny qualityStep instead of looping forever', async () => {
    stubBitmap(800, 600)
    // Full encode fits immediately; preview encodes stay above 30KB even at
    // the floor (400_000 * 0.1 = 40_000 > 30_720), so the effective step must
    // still reach 0.1 and reject instead of stalling on a repeated quality.
    stubCanvas({
      blobFor: (quality, canvasIndex) => {
        if (canvasIndex === 1) {
          return makeBlob(50_000)
        }
        return makeBlob(Math.round(400_000 * quality))
      },
    })

    await expect(compressPhoto(sourceBlob, { qualityStep: 0.005 })).rejects.toMatchObject({
      name: 'PhotoCompressionError',
      code: 'PREVIEW_FAILED',
    })
  })

  it('throws COMPRESSION_FAILED when the canvas context is unavailable', async () => {
    stubBitmap(800, 600)
    stubCanvas({ contextNull: true })

    await expect(compressPhoto(sourceBlob)).rejects.toMatchObject({
      name: 'PhotoCompressionError',
      code: 'COMPRESSION_FAILED',
    })
  })

  it('throws COMPRESSION_FAILED when toBlob returns no blob', async () => {
    stubBitmap(800, 600)
    stubCanvas({ blobFor: () => null })

    await expect(compressPhoto(sourceBlob)).rejects.toMatchObject({
      name: 'PhotoCompressionError',
      code: 'COMPRESSION_FAILED',
    })
  })

  it('throws COMPRESSION_FAILED when toBlob throws synchronously', async () => {
    stubBitmap(800, 600)
    const original = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: vi.fn(() => ({ drawImage: vi.fn() })),
          toBlob: vi.fn(() => {
            throw new Error('toBlob boom')
          }),
        } as unknown as HTMLElement
      }
      return original(tagName)
    })

    await expect(compressPhoto(sourceBlob)).rejects.toMatchObject({
      name: 'PhotoCompressionError',
      code: 'COMPRESSION_FAILED',
    })
  })

  it('loops preview quality until the preview fits previewMaxBytes', async () => {
    stubBitmap(2048, 1024)
    // Full photo fits its target immediately; preview encodes shrink with
    // quality and first fit at 0.5 (60_000 * 0.5 = 30_000 <= 30_720).
    const previewQualities: number[] = []
    stubCanvas({
      blobFor: (quality, canvasIndex) => {
        if (canvasIndex === 1) {
          return makeBlob(50_000)
        }
        previewQualities.push(quality)
        return makeBlob(Math.round(60_000 * quality))
      },
    })

    const result = await compressPhoto(sourceBlob, { previewMaxBytes: 30_720 })

    expect(previewQualities[0]).toBeCloseTo(0.8)
    expect(previewQualities[previewQualities.length - 1]).toBeCloseTo(0.5)
    expect(result.preview.type).toBe('image/jpeg')
    expect(result.preview.size).toBeLessThanOrEqual(30_720)
  })

  it('throws PREVIEW_FAILED when the preview never fits previewMaxBytes', async () => {
    stubBitmap(800, 600)
    // Full encode fits immediately (50_000 <= 102_400). Preview encodes stay
    // above 30KB even at quality 0.1: 400_000 * 0.1 = 40_000 > 30_720.
    stubCanvas({
      blobFor: (quality, canvasIndex) => {
        if (canvasIndex === 1) {
          return makeBlob(50_000)
        }
        return makeBlob(Math.round(400_000 * quality))
      },
    })

    await expect(compressPhoto(sourceBlob)).rejects.toMatchObject({
      name: 'PhotoCompressionError',
      code: 'PREVIEW_FAILED',
    })
  })

  it('throws TOO_SMALL when either axis is below minDimension, before encoding', async () => {
    const bitmap = stubBitmap(50, 800)
    // No canvas is created because the check happens before drawing/encoding.
    const createElementSpy = vi.spyOn(document, 'createElement')

    await expect(compressPhoto(sourceBlob)).rejects.toMatchObject({
      name: 'PhotoCompressionError',
      code: 'TOO_SMALL',
    })
    expect(createElementSpy).not.toHaveBeenCalled()
    // The bitmap is still closed on the error path.
    expect(bitmap.close).toHaveBeenCalledTimes(1)
  })

  it('throws TOO_SMALL when an extreme aspect ratio scales below minDimension', async () => {
    const bitmap = stubBitmap(100, 2000)
    // Scaled to longest edge 1024 this becomes 51x1024: the short axis (51)
    // is below the server minimum of 64, so encoding must be skipped. The
    // full canvas is created for the scale check but never encoded.
    const toBlobSpy = vi.fn()
    const original = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: vi.fn(() => ({ drawImage: vi.fn() })),
          toBlob: toBlobSpy,
        } as unknown as HTMLElement
      }
      return original(tagName)
    })

    await expect(compressPhoto(sourceBlob)).rejects.toMatchObject({
      name: 'PhotoCompressionError',
      code: 'TOO_SMALL',
    })
    // No encode happens for an image that would fail server validation.
    expect(toBlobSpy).not.toHaveBeenCalled()
    expect(bitmap.close).toHaveBeenCalledTimes(1)
  })

  it('accepts an extreme aspect ratio that scales exactly to minDimension', async () => {
    stubBitmap(100, 1600)
    // Scaled to longest edge 1024 this becomes 64x1024: both axes are at the
    // minimum, so compression must succeed.
    const drawSizes: Array<{ width: number; height: number }> = []
    stubCanvas({ blobFor: () => makeBlob(20_000), drawSizes })

    const result = await compressPhoto(sourceBlob)

    expect(result.width).toBe(64)
    expect(result.height).toBe(1024)
    // Full canvas drawn at 64x1024.
    expect(drawSizes).toContainEqual({ width: 64, height: 1024 })
  })

  it('throws TOO_LARGE before decoding when the source exceeds maxSourceBytes', async () => {
    const createBitmapSpy = vi.fn()
    vi.stubGlobal('createImageBitmap', createBitmapSpy)

    await expect(compressPhoto(sourceBlob, { maxSourceBytes: 10 })).rejects.toMatchObject({
      name: 'PhotoCompressionError',
      code: 'TOO_LARGE',
    })
    // The decoder is never touched for an oversized source.
    expect(createBitmapSpy).not.toHaveBeenCalled()
  })

  it('decodes with imageOrientation from-image', async () => {
    stubBitmap(800, 600)
    stubCanvas({ blobFor: () => makeBlob(20_000) })

    await compressPhoto(sourceBlob)

    const createBitmapSpy = vi.mocked(createImageBitmap)
    expect(createBitmapSpy).toHaveBeenCalledWith(sourceBlob, { imageOrientation: 'from-image' })
  })

  it('encodes both images as JPEG and returns the canvas blobs, not the source', async () => {
    stubBitmap(800, 600)
    const mimeTypes: string[] = []
    const encodedBlobs: Blob[] = []
    stubCanvas({
      blobFor: (_quality, canvasIndex) => makeBlob(canvasIndex === 1 ? 50_000 : 20_000),
      mimeTypes,
      encodedBlobs,
    })

    const result = await compressPhoto(sourceBlob)

    // Both encodes request image/jpeg from the canvas.
    expect(mimeTypes.length).toBeGreaterThan(0)
    for (const mimeType of mimeTypes) {
      expect(mimeType).toBe('image/jpeg')
    }
    // The returned blobs are the exact objects produced by canvas encoding,
    // never a passthrough of the source file.
    expect(result.full).toBe(encodedBlobs[0])
    expect(result.preview).toBe(encodedBlobs[encodedBlobs.length - 1])
    expect(result.full).not.toBe(sourceBlob)
    expect(result.preview).not.toBe(sourceBlob)
  })

  it('throws DECODE_FAILED when createImageBitmap rejects', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('decode boom')))

    await expect(compressPhoto(sourceBlob)).rejects.toMatchObject({
      name: 'PhotoCompressionError',
      code: 'DECODE_FAILED',
    })
  })

  it('does not copy raw browser error text into DECODE_FAILED', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockRejectedValue(new Error('blob:/var/secret/path leaked internally')),
    )

    const error = await compressPhoto(sourceBlob).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(PhotoCompressionError)
    expect((error as PhotoCompressionError).code).toBe('DECODE_FAILED')
    expect((error as Error).message).not.toContain('blob:')
    expect((error as Error).message).not.toContain('leaked internally')
  })

  it('throws UNSUPPORTED_FORMAT when a HEIC head fails to decode', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('decode boom')))

    const error = await compressPhoto(makeHeifBlob('heic')).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(PhotoCompressionError)
    expect((error as PhotoCompressionError).code).toBe('UNSUPPORTED_FORMAT')
    expect((error as Error).message).not.toContain('decode boom')
  })

  it('throws UNSUPPORTED_FORMAT for AVIF and other HEIF brands on decode failure', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('decode boom')))

    for (const brand of ['avif', 'mif1', 'hevc', 'avis']) {
      await expect(compressPhoto(makeHeifBlob(brand))).rejects.toMatchObject({
        name: 'PhotoCompressionError',
        code: 'UNSUPPORTED_FORMAT',
      })
    }
  })

  it('throws DECODE_FAILED for a non-HEIF decode failure', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('decode boom')))

    await expect(compressPhoto(makeJpegBlob())).rejects.toMatchObject({
      name: 'PhotoCompressionError',
      code: 'DECODE_FAILED',
    })
    // An ftyp box with an unknown brand is not a HEIF container.
    await expect(compressPhoto(makeHeifBlob('xxxx'))).rejects.toMatchObject({
      name: 'PhotoCompressionError',
      code: 'DECODE_FAILED',
    })
  })

  it('compresses normally when a HEIC head decodes (Safari)', async () => {
    stubBitmap(800, 600)
    stubCanvas({ blobFor: () => makeBlob(20_000) })

    const result = await compressPhoto(makeHeifBlob('heic'))

    expect(result.width).toBe(800)
    expect(result.height).toBe(600)
    expect(result.full.size).toBe(20_000)
  })

  it('falls back to DECODE_FAILED when the head cannot be read', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('decode boom')))
    const unreadable = {
      size: 16,
      slice: () => {
        throw new Error('slice boom')
      },
    } as unknown as Blob

    await expect(compressPhoto(unreadable)).rejects.toMatchObject({
      name: 'PhotoCompressionError',
      code: 'DECODE_FAILED',
    })
  })

  it('falls back to DECODE_FAILED when reading the head bytes rejects', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('decode boom')))
    const unreadable = {
      size: 16,
      slice: () => ({ arrayBuffer: () => Promise.reject(new Error('read boom')) }),
    } as unknown as Blob

    await expect(compressPhoto(unreadable)).rejects.toMatchObject({
      name: 'PhotoCompressionError',
      code: 'DECODE_FAILED',
    })
  })

  it('throws DECODE_FAILED when createImageBitmap is missing', async () => {
    vi.stubGlobal('createImageBitmap', undefined)

    await expect(compressPhoto(sourceBlob)).rejects.toMatchObject({
      name: 'PhotoCompressionError',
      code: 'DECODE_FAILED',
    })
  })

  it('closes the bitmap after a successful compression', async () => {
    const bitmap = stubBitmap(800, 600)
    // Full photo and preview both fit on their first encode.
    stubCanvas({ blobFor: () => makeBlob(20_000) })

    await compressPhoto(sourceBlob)

    expect(bitmap.close).toHaveBeenCalledTimes(1)
  })

  it('exposes PhotoCompressionError with name and code', () => {
    const error = new PhotoCompressionError('TOO_SMALL')
    expect(error.name).toBe('PhotoCompressionError')
    expect(error.code).toBe('TOO_SMALL')
    expect(error).toBeInstanceOf(Error)
  })
})

describe('isHeifContainer', () => {
  function headWith(brand: string, boxType = 'ftyp'): Uint8Array {
    const head = new Uint8Array(12)
    for (let i = 0; i < 4; i += 1) {
      head[4 + i] = boxType.charCodeAt(i)
      head[8 + i] = brand.charCodeAt(i)
    }
    return head
  }

  it('recognises HEIF and AVIF brands', () => {
    for (const brand of [
      'heic',
      'heix',
      'hevc',
      'hevx',
      'heim',
      'heis',
      'hevm',
      'hevs',
      'mif1',
      'msf1',
      'avif',
      'avis',
    ]) {
      expect(isHeifContainer(headWith(brand))).toBe(true)
    }
  })

  it('rejects short heads, other box types and unknown brands', () => {
    expect(isHeifContainer(new Uint8Array(8))).toBe(false)
    expect(isHeifContainer(headWith('heic', 'mdat'))).toBe(false)
    expect(isHeifContainer(headWith('xxxx'))).toBe(false)
    expect(isHeifContainer(headWith('isom'))).toBe(false)
  })
})
