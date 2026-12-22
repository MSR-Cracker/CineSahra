/**
 * Pure synchronization logic for shared playback.
 *
 * The room row stores an anchor: position_seconds at state_changed_at
 * (server clock) plus playback_rate and playback_state. Every client
 * estimates its offset from the server clock, computes the target
 * position, and corrects drift gently (temporary rate change) for small
 * gaps or with a seek for large ones.
 */

export interface PlaybackAnchor {
  playbackState: 'playing' | 'paused';
  positionSeconds: number;
  playbackRate: number;
  /** Server timestamp (ms) when the anchor was written. */
  stateChangedAtMs: number;
}

export interface ClockSample {
  /** Client time (ms) just before the request. */
  sentAtMs: number;
  /** Server time (ms) returned by the server_now RPC. */
  serverMs: number;
  /** Client time (ms) just after the response. */
  receivedAtMs: number;
}

/** Offset such that serverNow = clientNow + offset. Uses the RTT midpoint. */
export function sampleOffset(sample: ClockSample): number {
  const midpoint = (sample.sentAtMs + sample.receivedAtMs) / 2;
  return sample.serverMs - midpoint;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Robust offset from several samples: median rejects slow outliers. */
export function estimateOffset(samples: ClockSample[]): number {
  return median(samples.map(sampleOffset));
}

export function serverNowMs(clientNowMs: number, offsetMs: number): number {
  return clientNowMs + offsetMs;
}

/** Where the video should be right now, in seconds. Never negative. */
export function targetPosition(anchor: PlaybackAnchor, serverNow: number): number {
  if (anchor.playbackState === 'paused') return Math.max(0, anchor.positionSeconds);
  const elapsed = Math.max(0, (serverNow - anchor.stateChangedAtMs) / 1000);
  return Math.max(0, anchor.positionSeconds + elapsed * anchor.playbackRate);
}

export type DriftAction =
  | { kind: 'none' }
  | { kind: 'rate'; rate: number }
  | { kind: 'seek'; position: number };

export const SEEK_THRESHOLD_SECONDS = 1.5;
export const RATE_THRESHOLD_SECONDS = 0.35;

/**
 * Decide how to fix drift. diff = target - current.
 * Small drift: temporarily speed up or slow down by up to 12 percent so
 * correction is inaudible. Large drift: seek straight to the target.
 */
export function driftAction(currentSeconds: number, targetSeconds: number, baseRate: number): DriftAction {
  const diff = targetSeconds - currentSeconds;
  const abs = Math.abs(diff);
  if (abs <= RATE_THRESHOLD_SECONDS) return { kind: 'none' };
  if (abs > SEEK_THRESHOLD_SECONDS) return { kind: 'seek', position: targetSeconds };
  const factor = 1 + Math.sign(diff) * Math.min(0.12, abs * 0.08);
  return { kind: 'rate', rate: clampRate(baseRate * factor) };
}

export function clampRate(rate: number): number {
  return Math.min(2, Math.max(0.25, rate));
}

/** Anchor to write when the host changes playback at a known position. */
export function anchorFor(
  playbackState: 'playing' | 'paused',
  positionSeconds: number,
  playbackRate: number,
  serverNow: number,
): PlaybackAnchor {
  return {
    playbackState,
    positionSeconds: Math.max(0, positionSeconds),
    playbackRate: clampRate(playbackRate),
    stateChangedAtMs: serverNow,
  };
}
