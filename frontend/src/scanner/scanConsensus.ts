/**
 * Pure frame-consensus logic for the camera scanner (E11-S1 part 1).
 *
 * A single decoded frame is not trustworthy: dark, noisy, blurred or tilted
 * video produces missed reads and occasional misreads. This module accepts a
 * code only after the SAME valid code has been read repeatedly in a row within
 * a bounded time window. It is deliberately free of DOM, timers and React so
 * it can be tested deterministically with an injected clock.
 *
 * Rules (documented decisions):
 * - Only VALID frames (per `validateScanCode`) count toward consensus.
 *   Invalid, unsupported or malformed frames RESET the current candidate:
 *   mismatching reads must never accumulate toward acceptance.
 * - `null`/empty detection frames (the detector simply saw nothing) do NOT
 *   reset the streak; they are ignored entirely.
 * - A different valid code, or the same digits under a different symbology,
 *   resets the counter to 1 for the new candidate immediately.
 * - The streak window is measured from the FIRST read of the streak using the
 *   injected `now()`; once `windowMs` has elapsed the streak restarts with the
 *   current frame (count 1).
 * - When the count reaches the per-symbology threshold the code is accepted
 *   ONCE and state resets; a new streak is required before accepting again.
 *
 * Threshold rationale: EAN-13/UPC-A carry 12-13 digits with a mod-10 check
 * digit, so a random misread almost never passes validation and 3 matching
 * reads are enough. EAN-8 (8 digits) and UPC-E (8 digits, expanded from a
 * zero-suppressed form) have far fewer digits and more ambiguous bar patterns
 * at low light/tilt, so they require clearly more reads (4 and 5 by default).
 */

import { validateScanCode } from './eanCode'
import type { ScanSymbology, ScanValidation } from './eanCode'

/** Tunable consensus settings; every field is optional and falls back to defaults. */
export type ScanConsensusConfig = {
  /** Consecutive matching reads required to accept an EAN-13 code. Default 3. */
  minReadsEan13?: number
  /** Consecutive matching reads required to accept an EAN-8 code. Default 4. */
  minReadsEan8?: number
  /** Consecutive matching reads required to accept a UPC-A code. Default 3. */
  minReadsUpcA?: number
  /** Consecutive matching reads required to accept a UPC-E code. Default 5. */
  minReadsUpcE?: number
  /** Maximum age (ms) of the first read in a streak, measured via `now()`. Default 1200. */
  windowMs?: number
}

/** Result of feeding one detector frame to the consensus engine. */
export type ScanConsensusResult = {
  accepted: boolean
  code?: string
  symbology?: ScanSymbology
}

/** Clock injection point; defaults to `Date.now`. Tests pass a fake timer. */
export type NowFn = () => number

const DEFAULT_CONFIG: Required<ScanConsensusConfig> = {
  minReadsEan13: 3,
  minReadsEan8: 4,
  minReadsUpcA: 3,
  minReadsUpcE: 5,
  windowMs: 1200,
}

/** Public handle returned by `createScanConsensus`. */
export type ScanConsensus = {
  /** Feed one detector frame. Returns whether a code was accepted on this frame. */
  addFrame(rawValue: string | null, format: string | null): ScanConsensusResult
  /** Drop all streak state (e.g. when the scanner restarts). */
  reset(): void
}

function thresholdFor(symbology: ScanSymbology, config: Required<ScanConsensusConfig>): number {
  switch (symbology) {
    case 'EAN_13':
      return config.minReadsEan13
    case 'EAN_8':
      return config.minReadsEan8
    case 'UPC_A':
      return config.minReadsUpcA
    case 'UPC_E':
      return config.minReadsUpcE
  }
}

/** Internal streak state. `code`/`symbology` are null when no candidate exists. */
type Streak = {
  code: string
  symbology: ScanSymbology
  count: number
  startedAt: number
}

/**
 * Create a frame-consensus engine.
 *
 * @param config Partial overrides for thresholds and window size.
 * @param now    Clock injection point (ms); defaults to `Date.now`.
 */
export function createScanConsensus(
  config?: ScanConsensusConfig,
  now: NowFn = () => Date.now(),
): ScanConsensus {
  const resolved: Required<ScanConsensusConfig> = { ...DEFAULT_CONFIG, ...config }
  let streak: Streak | null = null

  return {
    addFrame(rawValue: string | null, format: string | null): ScanConsensusResult {
      // Detector saw nothing in this frame: ignore it without touching the streak.
      if (rawValue === null || rawValue.trim() === '' || format === null) {
        return { accepted: false }
      }

      const validation: ScanValidation = validateScanCode(rawValue, format)

      if (!validation.valid) {
        // Invalid/unsupported/mismatched read: never accumulate; reset candidate.
        streak = null
        return { accepted: false }
      }

      const { code, symbology } = validation
      const timestamp = now()

      if (streak === null) {
        streak = { code, symbology, count: 1, startedAt: timestamp }
      } else if (streak.code !== code || streak.symbology !== symbology) {
        // Different value or format mismatch: start a fresh streak with this frame.
        streak = { code, symbology, count: 1, startedAt: timestamp }
      } else if (timestamp - streak.startedAt > resolved.windowMs) {
        // Window exceeded: restart the streak with this frame.
        streak = { code, symbology, count: 1, startedAt: timestamp }
      } else {
        streak.count += 1
      }

      const threshold = thresholdFor(symbology, resolved)
      if (streak.count >= threshold) {
        const accepted: ScanConsensusResult = { accepted: true, code, symbology }
        // Accept once per streak; require a new streak before accepting again.
        streak = null
        return accepted
      }

      return { accepted: false }
    },

    reset(): void {
      streak = null
    },
  }
}
