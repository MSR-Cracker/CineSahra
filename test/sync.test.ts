import { describe, expect, it } from 'vitest';
import {
  anchorFor,
  driftAction,
  estimateOffset,
  median,
  sampleOffset,
  targetPosition,
} from '../src/lib/sync';

describe('clock offset estimation', () => {
  it('uses the round trip midpoint', () => {
    expect(sampleOffset({ sentAtMs: 1000, serverMs: 6050, receivedAtMs: 1100 })).toBe(5000);
  });

  it('median rejects slow outliers', () => {
    const samples = [
      { sentAtMs: 0, serverMs: 5010, receivedAtMs: 20 },
      { sentAtMs: 100, serverMs: 5112, receivedAtMs: 124 },
      { sentAtMs: 200, serverMs: 9000, receivedAtMs: 400 },
      { sentAtMs: 300, serverMs: 5305, receivedAtMs: 310 },
    ];
    expect(estimateOffset(samples)).toBeGreaterThan(4990);
    expect(estimateOffset(samples)).toBeLessThan(5010);
  });

  it('median handles even counts', () => {
    expect(median([1, 3, 2, 4])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});

describe('target position', () => {
  const playing = anchorFor('playing', 100, 1, 1_000_000);

  it('advances with server time while playing', () => {
    expect(targetPosition(playing, 1_010_000)).toBe(110);
  });

  it('scales by playback rate', () => {
    const fast = anchorFor('playing', 100, 1.5, 1_000_000);
    expect(targetPosition(fast, 1_010_000)).toBe(115);
  });

  it('stays frozen while paused', () => {
    const paused = anchorFor('paused', 42, 1, 1_000_000);
    expect(targetPosition(paused, 9_999_999)).toBe(42);
  });

  it('never goes negative or backwards before the anchor', () => {
    expect(targetPosition(playing, 500_000)).toBe(100);
  });
});

describe('drift correction', () => {
  it('does nothing inside the dead band', () => {
    expect(driftAction(100, 100.2, 1)).toEqual({ kind: 'none' });
    expect(driftAction(100, 99.8, 1)).toEqual({ kind: 'none' });
  });

  it('speeds up gently when behind', () => {
    const action = driftAction(100, 101, 1);
    expect(action.kind).toBe('rate');
    if (action.kind === 'rate') {
      expect(action.rate).toBeGreaterThan(1);
      expect(action.rate).toBeLessThanOrEqual(1.12);
    }
  });

  it('slows down gently when ahead', () => {
    const action = driftAction(101, 100, 1);
    expect(action.kind).toBe('rate');
    if (action.kind === 'rate') expect(action.rate).toBeLessThan(1);
  });

  it('seeks for large drift', () => {
    expect(driftAction(100, 103, 1)).toEqual({ kind: 'seek', position: 103 });
    expect(driftAction(103, 100, 1)).toEqual({ kind: 'seek', position: 100 });
  });

  it('keeps corrected rate within supported bounds', () => {
    const action = driftAction(100, 101.4, 2);
    if (action.kind === 'rate') expect(action.rate).toBeLessThanOrEqual(2);
  });
});
