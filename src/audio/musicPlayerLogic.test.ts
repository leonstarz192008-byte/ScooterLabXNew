import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampSeekSeconds,
  clampVolume,
  computeSyncedPositionSec,
  estimateServerTimeOffsetMs,
  formatTimeMMSS,
  getNextTrackIndex,
  parseAudioFileName,
  sanitizeRoomId,
  shouldCorrectDrift,
} from './musicPlayerLogic';

test('formatTimeMMSS formats minutes and padded seconds cleanly', () => {
  assert.equal(formatTimeMMSS(0), '0:00');
  assert.equal(formatTimeMMSS(-5), '0:00');
  assert.equal(formatTimeMMSS(9.8), '0:09');
  assert.equal(formatTimeMMSS(65), '1:05');
  assert.equal(formatTimeMMSS(218), '3:38');
});

test('clampSeekSeconds clamps seek positions to valid track range', () => {
  assert.equal(clampSeekSeconds(-10, 180), 0);
  assert.equal(clampSeekSeconds(75.5, 180), 75.5);
  assert.equal(clampSeekSeconds(240, 180), 180);
  assert.equal(clampSeekSeconds(30, 0), 0);
});

test('parseAudioFileName extracts artist and title when dash separator exists', () => {
  assert.deepEqual(parseAudioFileName('Bonez MC - 187_Scooter_Mix.mp3'), {
    artist: 'Bonez MC',
    title: '187 Scooter Mix',
  });
  assert.deepEqual(parseAudioFileName('Night_Ride_Beat.wav'), {
    artist: 'Eigene Audio-Datei',
    title: 'Night Ride Beat',
  });
});

test('getNextTrackIndex wraps forward and backward safely', () => {
  assert.equal(getNextTrackIndex(0, 3, 1), 1);
  assert.equal(getNextTrackIndex(2, 3, 1), 0);
  assert.equal(getNextTrackIndex(0, 3, -1), 2);
  assert.equal(getNextTrackIndex(0, 0, 1), -1);
});

test('clampVolume and sanitizeRoomId enforce safe bounds', () => {
  assert.equal(clampVolume(-0.4), 0);
  assert.equal(clampVolume(1.7), 1);
  assert.equal(clampVolume(0.42), 0.42);
  assert.equal(clampVolume(Number.NaN), 0.7);

  assert.equal(sanitizeRoomId(''), 'global');
  assert.equal(sanitizeRoomId('GLOBAL'), 'global');
  assert.equal(sanitizeRoomId('owx-9k2!'), 'OWX-9K2');
});

test('estimateServerTimeOffsetMs uses RTT midpoint accurately', () => {
  // Client is 500ms behind server, 40ms RTT (send=1000, recv=1040, mid=1020, server=1520)
  assert.equal(estimateServerTimeOffsetMs(1000, 1040, 1520), 500);
  assert.equal(estimateServerTimeOffsetMs(Number.NaN, 1000, 1000), 0);
});

test('computeSyncedPositionSec handles playing late-joiner, loop wrap, and pause', () => {
  const paused = computeSyncedPositionSec(
    { isPlaying: false, anchorPositionSec: 6.2, anchorServerTimeMs: 10_000, durationSec: 20 },
    25_000
  );
  assert.equal(paused, 6.2);

  const lateJoin = computeSyncedPositionSec(
    { isPlaying: true, anchorPositionSec: 4, anchorServerTimeMs: 10_000, durationSec: 20 },
    15_500
  );
  assert.ok(Math.abs(lateJoin - 9.5) < 0.001, `expected 9.5s, got ${lateJoin}`);

  const wrapped = computeSyncedPositionSec(
    { isPlaying: true, anchorPositionSec: 18, anchorServerTimeMs: 10_000, durationSec: 20 },
    15_000
  );
  assert.ok(Math.abs(wrapped - 3.0) < 0.001, `expected loop wrap to 3.0s, got ${wrapped}`);
});

test('shouldCorrectDrift ignores small jitter and loop seam boundary', () => {
  assert.equal(shouldCorrectDrift(10.1, 10.3, 20, 0.45), false);
  assert.equal(shouldCorrectDrift(10.0, 11.2, 20, 0.45), true);
  // Across loop seam: 19.9s vs 0.1s on a 20s track is only 0.2s apart
  assert.equal(shouldCorrectDrift(19.9, 0.1, 20, 0.45), false);
});

