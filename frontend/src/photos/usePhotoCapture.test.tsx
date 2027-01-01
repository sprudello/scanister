import { act, renderHook } from '@testing-library/react'
import { usePhotoCapture } from './usePhotoCapture'
import * as compressImageModule from './compressImage'
import { PhotoCompressionError } from './compressImage'
import type { CompressedPhoto } from './compressImage'

vi.mock('./compressImage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./compressImage')>()
  return { ...actual, compressPhoto: vi.fn() }
})

const { compressPhoto } = compressImageModule as typeof import('./compressImage')

function makeResult(): CompressedPhoto {
  return {
    full: new Blob([new Uint8Array(1024)], { type: 'image/jpeg' }),
    preview: new Blob([new Uint8Array(512)], { type: 'image/jpeg' }),
    width: 1024,
    height: 768,
  }
}

function makeFile(): File {
  return new File([new Uint8Array(16)], 'photo.jpg', { type: 'image/jpeg' })
}

describe('usePhotoCapture', () => {
  let createObjectURLSpy: ReturnType<typeof vi.fn>
  let revokeObjectURLSpy: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    // A fresh unique URL per call so tests can tell old and new URLs apart.
    let urlCounter = 0
    createObjectURLSpy = vi.fn().mockImplementation(() => `blob:photo-${(urlCounter += 1)}`)
    revokeObjectURLSpy = vi.fn()
    Object.defineProperty(window, 'URL', {
      writable: true,
      configurable: true,
      value: {
        ...window.URL,
        createObjectURL: createObjectURLSpy,
        revokeObjectURL: revokeObjectURLSpy,
      },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('starts idle with no error or result', () => {
    const { result } = renderHook(() => usePhotoCapture())

    expect(result.current.status).toBe('idle')
    expect(result.current.error).toBeNull()
    expect(result.current.result).toBeNull()
    expect(result.current.previewUrl).toBeNull()
  })

  it('compresses the selected file and exposes a preview URL', async () => {
    const compressed = makeResult()
    vi.mocked(compressPhoto).mockResolvedValue(compressed)
    const { result } = renderHook(() => usePhotoCapture())

    await act(async () => {
      await result.current.selectFile(makeFile())
    })

    expect(compressPhoto).toHaveBeenCalledWith(expect.any(File), {})
    expect(createObjectURLSpy).toHaveBeenCalledWith(compressed.full)
    expect(result.current.status).toBe('ready')
    expect(result.current.result).toBe(compressed)
    // First URL created by the fresh-per-call spy.
    expect(result.current.previewUrl).toBe('blob:photo-1')
    expect(result.current.error).toBeNull()
  })

  it('revokes the previous preview URL when a new file is selected', async () => {
    vi.mocked(compressPhoto).mockResolvedValue(makeResult())
    const { result } = renderHook(() => usePhotoCapture())

    await act(async () => {
      await result.current.selectFile(makeFile())
    })
    expect(result.current.previewUrl).toBe('blob:photo-1')
    await act(async () => {
      await result.current.selectFile(makeFile())
    })

    // The old URL is revoked exactly once; the new one stays alive.
    expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:photo-1')
    expect(revokeObjectURLSpy).not.toHaveBeenCalledWith('blob:photo-2')
    expect(result.current.previewUrl).toBe('blob:photo-2')
  })

  it('maps PhotoCompressionError codes to friendly messages', async () => {
    const cases: Array<[PhotoCompressionError, string]> = [
      [
        new PhotoCompressionError('TOO_LARGE'),
        'This image file is too large. Please choose a smaller photo.',
      ],
      [new PhotoCompressionError('TOO_SMALL'), 'This photo is too small. Please take a new photo.'],
      [
        new PhotoCompressionError('DECODE_FAILED'),
        'Could not read this image. Please choose another photo.',
      ],
      [
        new PhotoCompressionError('UNSUPPORTED_FORMAT'),
        "This photo format isn't supported on this device. Please take the photo with the camera or choose a JPG photo.",
      ],
      [
        new PhotoCompressionError('COMPRESSION_FAILED'),
        'Could not compress this photo. Please try again.',
      ],
      [
        new PhotoCompressionError('PREVIEW_FAILED'),
        'Could not create the preview. Please try again.',
      ],
    ]

    for (const [error, message] of cases) {
      vi.mocked(compressPhoto).mockRejectedValue(error)
      const { result } = renderHook(() => usePhotoCapture())

      await act(async () => {
        await result.current.selectFile(makeFile())
      })

      expect(result.current.status).toBe('error')
      expect(result.current.error).toBe(message)
      expect(result.current.result).toBeNull()
      expect(result.current.previewUrl).toBeNull()
    }
  })

  it('resets to idle and revokes the preview URL', async () => {
    vi.mocked(compressPhoto).mockResolvedValue(makeResult())
    const { result } = renderHook(() => usePhotoCapture())

    await act(async () => {
      await result.current.selectFile(makeFile())
    })
    expect(result.current.previewUrl).toBe('blob:photo-1')
    act(() => {
      result.current.reset()
    })

    expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:photo-1')
    expect(result.current.status).toBe('idle')
    expect(result.current.result).toBeNull()
    expect(result.current.previewUrl).toBeNull()
  })

  it('revokes the preview URL on unmount', async () => {
    vi.mocked(compressPhoto).mockResolvedValue(makeResult())
    const { result, unmount } = renderHook(() => usePhotoCapture())

    await act(async () => {
      await result.current.selectFile(makeFile())
    })
    // The unique URL created before unmount must be revoked on teardown.
    const urlBeforeUnmount = result.current.previewUrl
    expect(urlBeforeUnmount).toBe('blob:photo-1')
    unmount()

    expect(revokeObjectURLSpy).toHaveBeenCalledWith(urlBeforeUnmount)
  })

  it('ignores stale results when a newer selection starts', async () => {
    let resolveFirst!: (value: CompressedPhoto) => void
    const firstPromise = new Promise<CompressedPhoto>((resolve) => {
      resolveFirst = resolve
    })
    vi.mocked(compressPhoto).mockReturnValueOnce(firstPromise)

    const { result } = renderHook(() => usePhotoCapture())

    let firstDone: Promise<void> | undefined
    act(() => {
      firstDone = result.current.selectFile(makeFile())
    })

    // Start a second selection while the first is still running.
    const secondResult = makeResult()
    vi.mocked(compressPhoto).mockResolvedValue(secondResult)
    await act(async () => {
      await result.current.selectFile(makeFile())
    })
    const secondStatus = result.current.status
    const secondPreviewUrl = result.current.previewUrl
    // The first run never reached createObjectURL (its compression was still
    // pending when the second selection started), so the second run is the
    // only one to call it and gets the first counter value.
    expect(secondPreviewUrl).not.toBeNull()
    expect(secondPreviewUrl).toBe('blob:photo-1')

    // Resolve the stale first compression only after the second has resolved;
    // it must not overwrite state.
    resolveFirst(makeResult())
    await act(async () => {
      await firstDone
    })

    expect(result.current.status).toBe(secondStatus)
    expect(result.current.result).toBe(secondResult)
    expect(result.current.previewUrl).toBe(secondPreviewUrl)
    expect(result.current.status).toBe('ready')
    // The stale run never creates an object URL: only the second selection did.
    expect(createObjectURLSpy).toHaveBeenCalledTimes(1)
    expect(createObjectURLSpy).toHaveBeenCalledWith(secondResult.full)
  })

  it('does not create an object URL when a selection resolves after unmount', async () => {
    let resolveFirst!: (value: CompressedPhoto) => void
    const firstPromise = new Promise<CompressedPhoto>((resolve) => {
      resolveFirst = resolve
    })
    vi.mocked(compressPhoto).mockReturnValueOnce(firstPromise)

    const { result, unmount } = renderHook(() => usePhotoCapture())

    let firstDone: Promise<void> | undefined
    act(() => {
      firstDone = result.current.selectFile(makeFile())
    })

    // Unmount while the compression is still in flight.
    unmount()

    // Resolve the stale compression after unmount; it must be discarded.
    resolveFirst(makeResult())
    await act(async () => {
      await firstDone
    })

    // No object URL may be created after unmount (no leak), and no state
    // update happens on the unmounted hook.
    expect(createObjectURLSpy).not.toHaveBeenCalled()
  })
})
