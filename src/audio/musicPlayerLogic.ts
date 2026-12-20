export interface SharedTrackMeta {
  id: string;
  title: string;
  artist: string;
  url: string;
  mimeType: string;
  durationSec: number;
  builtIn: boolean;
  addedAtMs: number;
  uploadedBy?: string;
}

export interface SharedMusicState {
  roomId: string;
  trackId: string;
  isPlaying: boolean;
  anchorPositionSec: number;
  anchorServerTimeMs: number;
  durationSec: number;
  updatedBy: string;
  revision: number;
}

export function formatTimeMMSS(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const totalSec = Math.floor(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function clampSeekSeconds(targetSec: number, durationSec: number): number {
  if (!Number.isFinite(targetSec) || targetSec <= 0) return 0;
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  return Math.min(durationSec, Math.max(0, targetSec));
}

export function clampVolume(volume: number): number {
  if (!Number.isFinite(volume)) return 0.7;
  return Math.min(1, Math.max(0, volume));
}

export function sanitizeRoomId(raw: unknown): string {
  if (typeof raw !== 'string') return 'global';
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
  if (!cleaned || cleaned === 'GLOBAL') return 'global';
  return cleaned;
}

export function parseAudioFileName(fileName: string): { title: string; artist: string } {
  const base = fileName.replace(/\.[^/.]+$/, '').replace(/[_]+/g, ' ').trim();
  const sepIdx = base.indexOf(' - ');
  if (sepIdx > 0 && sepIdx < base.length - 3) {
    return {
      artist: base.slice(0, sepIdx).trim(),
      title: base.slice(sepIdx + 3).trim(),
    };
  }
  return {
    title: base || 'Unbekannter Titel',
    artist: 'Eigene Audio-Datei',
  };
}

export function getNextTrackIndex(currentIndex: number, total: number, dir: 1 | -1): number {
  if (total <= 0) return -1;
  if (currentIndex < 0 || currentIndex >= total) return 0;
  return (currentIndex + dir + total) % total;
}

/**
 * Estimates clock offset (serverTimeMs - clientTimeMs) using RTT midpoint.
 */
export function estimateServerTimeOffsetMs(
  clientSendMs: number,
  clientRecvMs: number,
  serverTimeMs: number
): number {
  if (!Number.isFinite(clientSendMs) || !Number.isFinite(clientRecvMs) || !Number.isFinite(serverTimeMs)) {
    return 0;
  }
  const clientMidMs = (clientSendMs + clientRecvMs) / 2;
  return Math.round(serverTimeMs - clientMidMs);
}

/**
 * Computes the exact synchronized playback position in seconds at `serverNowMs`.
 * Late-joining players call this with the current server timestamp to jump straight to the right second.
 */
export function computeSyncedPositionSec(
  state: Pick<SharedMusicState, 'isPlaying' | 'anchorPositionSec' | 'anchorServerTimeMs' | 'durationSec'>,
  serverNowMs: number,
  durationFallbackSec = 0,
  loop = true
): number {
  const duration = state.durationSec > 0 ? state.durationSec : Math.max(0, durationFallbackSec);
  const basePos = Number.isFinite(state.anchorPositionSec) ? Math.max(0, state.anchorPositionSec) : 0;
  if (!state.isPlaying) {
    return duration > 0 ? Math.min(duration, basePos) : basePos;
  }
  const elapsedSec = Math.max(0, (serverNowMs - state.anchorServerTimeMs) / 1000);
  const rawPos = basePos + elapsedSec;
  if (duration <= 0) return rawPos;
  return loop ? rawPos % duration : Math.min(duration, rawPos);
}

/**
 * Returns true when actual HTMLAudioElement time has drifted beyond tolerance from the shared clock.
 * Handles seamless loop wrap-around cleanly so playback near 0s / end-of-track doesn't stutter.
 */
export function shouldCorrectDrift(
  actualPosSec: number,
  targetPosSec: number,
  durationSec: number,
  thresholdSec = 0.45
): boolean {
  if (!Number.isFinite(actualPosSec) || !Number.isFinite(targetPosSec)) return false;
  let diff = Math.abs(actualPosSec - targetPosSec);
  if (durationSec > 0) {
    const wrapDiff = Math.abs(durationSec - diff);
    if (wrapDiff < diff) diff = wrapDiff;
  }
  return diff > thresholdSec;
}
