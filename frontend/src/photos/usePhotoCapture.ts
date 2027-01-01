import { useCallback, useEffect, useRef, useState } from 'react'
import { en } from '../i18n/en'
import { compressPhoto, PhotoCompressionError } from './compressImage'
import type { CompressedPhoto, CompressOptions } from './compressImage'

export type PhotoCaptureState = {
  status: 'idle' | 'compressing' | 'ready' | 'error'
  error: string | null
  result: CompressedPhoto | null
  previewUrl: string | null
}

function errorMessageFor(error: unknown): string {
  if (error instanceof PhotoCompressionError) {
    switch (error.code) {
      case 'TOO_LARGE':
        return en.photoCapture.errors.tooLarge
      case 'TOO_SMALL':
        return en.photoCapture.errors.tooSmall
      case 'DECODE_FAILED':
        return en.photoCapture.errors.decodeFailed
      case 'UNSUPPORTED_FORMAT':
        return en.photoCapture.errors.unsupportedFormat
      case 'COMPRESSION_FAILED':
        return en.photoCapture.errors.compressionFailed
      case 'PREVIEW_FAILED':
        return en.photoCapture.errors.previewFailed
    }
  }
  return en.photoCapture.errors.decodeFailed
}

/**
 * Client-side photo capture state: compresses the selected file with
 * compressPhoto, exposes an object URL for the preview and maps compression
 * errors to friendly i18n messages. Object URLs are revoked before replacing
 * them, on reset and on unmount. A run counter guards against stale async
 * results when a newer selection starts while an older one is still running.
 */
export function usePhotoCapture(): PhotoCaptureState & {
  selectFile: (file: File, options?: CompressOptions) => Promise<void>
  reset: () => void
} {
  const [state, setState] = useState<PhotoCaptureState>({
    status: 'idle',
    error: null,
    result: null,
    previewUrl: null,
  })

  // Latest object URL, so it can be revoked without stale closure reads.
  const previewUrlRef = useRef<string | null>(null)
  // Run counter: only the newest selection may update state.
  const runIdRef = useRef(0)

  useEffect(() => {
    return () => {
      // Invalidate any in-flight selection first so a late resolution can
      // neither create an object URL nor update state after unmount.
      runIdRef.current += 1
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current)
        previewUrlRef.current = null
      }
    }
  }, [])

  const revokePreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current)
      previewUrlRef.current = null
    }
  }, [])

  const selectFile = useCallback(
    async (file: File, options?: CompressOptions) => {
      const runId = ++runIdRef.current
      revokePreview()
      setState({ status: 'compressing', error: null, result: null, previewUrl: null })

      let result: CompressedPhoto
      try {
        // Omitted options keep the compressPhoto defaults.
        result = await compressPhoto(file, options ?? {})
      } catch (error) {
        if (runId !== runIdRef.current) return
        setState({ status: 'error', error: errorMessageFor(error), result: null, previewUrl: null })
        return
      }

      if (runId !== runIdRef.current) return

      const url = URL.createObjectURL(result.full)
      previewUrlRef.current = url
      setState({ status: 'ready', error: null, result, previewUrl: url })
    },
    [revokePreview],
  )

  const reset = useCallback(() => {
    runIdRef.current++
    revokePreview()
    setState({ status: 'idle', error: null, result: null, previewUrl: null })
  }, [revokePreview])

  return { ...state, selectFile, reset }
}
