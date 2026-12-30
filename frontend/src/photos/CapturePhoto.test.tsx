import { render, screen, fireEvent } from '@testing-library/react'
import CapturePhoto from './CapturePhoto'
import { usePhotoCapture } from './usePhotoCapture'
import { en } from '../i18n/en'
import type { CompressedPhoto } from './compressImage'

vi.mock('./usePhotoCapture')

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

type HookState = ReturnType<typeof usePhotoCapture>

function mockHookState(state: Partial<HookState>): void {
  vi.mocked(usePhotoCapture).mockReturnValue({
    status: 'idle',
    error: null,
    result: null,
    previewUrl: null,
    selectFile: vi.fn(),
    reset: vi.fn(),
    ...state,
  })
}

function getFileInput(): HTMLInputElement {
  return document.querySelector('input[type="file"]') as HTMLInputElement
}

describe('CapturePhoto', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockHookState({})
  })

  it('renders a file input with image accept and camera capture', () => {
    render(<CapturePhoto onConfirm={vi.fn()} />)

    const input = getFileInput()
    expect(input).toBeInTheDocument()
    expect(input).toHaveAttribute('accept', 'image/*')
    expect(input).toHaveAttribute('capture', 'environment')
  })

  it('keeps the file input focusable and visually hidden via sr-only', () => {
    render(<CapturePhoto onConfirm={vi.fn()} />)

    const input = getFileInput()
    // Not display:none (which would remove it from the tab order); sr-only
    // keeps it keyboard-focusable while visually hidden.
    expect(input).not.toHaveClass('hidden')
    expect(input).toHaveClass('sr-only')
    input.focus()
    expect(input).toHaveFocus()
  })

  it('has a single wrapping label giving the input one accessible name', () => {
    render(<CapturePhoto onConfirm={vi.fn()} />)

    const input = getFileInput()
    // The visible button text is the only label; no separate sr-only label.
    expect(input).toHaveAccessibleName(en.photoCapture.chooseButton)
    const labels = Array.from(document.querySelectorAll('label'))
    expect(labels).toHaveLength(1)
    expect(labels[0]).toContainElement(input)
    expect(labels[0]).toHaveTextContent(en.photoCapture.chooseButton)
  })

  it('calls selectFile when a file is chosen', () => {
    const selectFile = vi.fn().mockResolvedValue(undefined)
    mockHookState({ selectFile })
    render(<CapturePhoto onConfirm={vi.fn()} />)

    const file = makeFile()
    fireEvent.change(getFileInput(), { target: { files: [file] } })

    expect(selectFile).toHaveBeenCalledWith(file)
  })

  it('shows the loading state while compressing', () => {
    mockHookState({ status: 'compressing' })
    render(<CapturePhoto onConfirm={vi.fn()} />)

    expect(screen.getByRole('status')).toHaveTextContent('Compressing photo…')
  })

  it('shows the preview image and dimensions when ready', () => {
    const result = makeResult()
    mockHookState({ status: 'ready', result, previewUrl: 'blob:photo-full' })
    render(<CapturePhoto onConfirm={vi.fn()} />)

    const img = screen.getByAltText('Photo preview')
    expect(img).toBeInTheDocument()
    expect(img).toHaveAttribute('src', 'blob:photo-full')
    expect(screen.getByText('1024 × 768')).toBeInTheDocument()
  })

  it('calls onConfirm with the compressed photo', () => {
    const onConfirm = vi.fn()
    const result = makeResult()
    mockHookState({ status: 'ready', result, previewUrl: 'blob:photo-full' })
    render(<CapturePhoto onConfirm={onConfirm} />)

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))

    expect(onConfirm).toHaveBeenCalledWith(result)
  })

  it('disables confirm when disabled prop is set', () => {
    const result = makeResult()
    mockHookState({ status: 'ready', result, previewUrl: 'blob:photo-full' })
    render(<CapturePhoto onConfirm={vi.fn()} disabled />)

    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled()
  })

  it('resets via retake', () => {
    const reset = vi.fn()
    const result = makeResult()
    mockHookState({ status: 'ready', result, previewUrl: 'blob:photo-full', reset })
    render(<CapturePhoto onConfirm={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: 'Retake' }))

    expect(reset).toHaveBeenCalledTimes(1)
  })

  it('calls onCancel when provided and hides the button otherwise', () => {
    const onCancel = vi.fn()
    const { rerender } = render(<CapturePhoto onConfirm={vi.fn()} onCancel={onCancel} />)

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)

    rerender(<CapturePhoto onConfirm={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
  })

  it('keeps the file input available for retry in the error state', () => {
    mockHookState({
      status: 'error',
      error: 'Could not read this image. Please choose another photo.',
    })
    render(<CapturePhoto onConfirm={vi.fn()} />)

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not read this image. Please choose another photo.',
    )
    // The file input stays available so the user can choose another photo,
    // with exactly one wrapping label as in the idle state.
    const input = getFileInput()
    expect(input).toBeInTheDocument()
    expect(document.querySelectorAll('label')).toHaveLength(1)
    expect(input).toHaveAccessibleName(en.photoCapture.chooseButton)
  })
})
