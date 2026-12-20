import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import { isAllowedRequestOrigin } from './server/oauthHelpers.ts';

function isSameOriginOrAllowed(req: express.Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // Non-CORS / CLI / native WebView requests without Origin header
  if (isAllowedRequestOrigin(origin)) return true;
  try {
    const originUrl = new URL(origin);
    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
    const requestHost = forwardedHost || String(req.headers.host || '').trim();
    if (requestHost && originUrl.host === requestHost) return true;
  } catch {
    return false;
  }
  return false;
}
import {
  SharedMusicState,
  SharedTrackMeta,
  clampSeekSeconds,
  computeSyncedPositionSec,
  getNextTrackIndex,
  sanitizeRoomId,
} from './src/audio/musicPlayerLogic.ts';
import {
  isValidTrackDistance,
  sanitizeTuningSetup,
  validateRaceResult,
} from './src/multiplayer/dragPhysics.ts';

const app = express();
app.set('trust proxy', 1);
app.use(cookieParser());

// Larger body limit solely for audio track uploads to the shared SCOOTERLAB MUSIC server library
app.use('/api/music/upload', express.json({ limit: '24mb' }));
app.use(express.json({ limit: '2mb' }));

// =============================================================================
// 1. SHARED MUSIC LIBRARY & SYNCHRONIZED PLAYBACK (No Spotify!)
// =============================================================================

const MUSIC_DATA_DIR = path.resolve('data/shared-music');
const MUSIC_INDEX_PATH = path.join(MUSIC_DATA_DIR, 'tracks.json');
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const SAFE_TRACK_ID_RE = /^[a-zA-Z0-9_-]{3,80}$/;

const ALLOWED_AUDIO_MIMES: Record<string, string> = {
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/wave': '.wav',
  'audio/ogg': '.ogg',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/aac': '.aac',
  'audio/webm': '.webm',
  'audio/flac': '.flac',
};

const BUILT_IN_TRACKS: SharedTrackMeta[] = [
  {
    id: 'builtin-night-cruise',
    title: 'Night Cruise (118 BPM)',
    artist: 'SCOOTERLAB MUSIC',
    url: '/audio/music/scooterlab-night-cruise.wav',
    mimeType: 'audio/wav',
    durationSec: 16.27,
    builtIn: true,
    addedAtMs: 1,
  },
  {
    id: 'builtin-dragstrip-bass',
    title: 'Dragstrip Bass (132 BPM)',
    artist: 'SCOOTERLAB MUSIC',
    url: '/audio/music/scooterlab-dragstrip-bass.wav',
    mimeType: 'audio/wav',
    durationSec: 14.55,
    builtIn: true,
    addedAtMs: 2,
  },
  {
    id: 'builtin-garage-chill',
    title: 'Garage Chill (92 BPM)',
    artist: 'SCOOTERLAB MUSIC',
    url: '/audio/music/scooterlab-garage-chill.wav',
    mimeType: 'audio/wav',
    durationSec: 20.87,
    builtIn: true,
    addedAtMs: 3,
  },
];

interface StoredUploadedTrack extends SharedTrackMeta {
  fileName: string;
}

function ensureMusicDir(): void {
  fs.mkdirSync(MUSIC_DATA_DIR, { recursive: true });
}

function loadUploadedTracks(): StoredUploadedTrack[] {
  try {
    ensureMusicDir();
    if (!fs.existsSync(MUSIC_INDEX_PATH)) return [];
    const raw = JSON.parse(fs.readFileSync(MUSIC_INDEX_PATH, 'utf8'));
    if (!Array.isArray(raw)) return [];
    return raw.filter((item): item is StoredUploadedTrack => {
      if (!item || typeof item !== 'object') return false;
      if (typeof item.id !== 'string' || !SAFE_TRACK_ID_RE.test(item.id)) return false;
      if (typeof item.fileName !== 'string' || item.fileName.includes('..') || item.fileName.includes('/')) {
        return false;
      }
      return fs.existsSync(path.join(MUSIC_DATA_DIR, item.fileName));
    });
  } catch {
    return [];
  }
}

function saveUploadedTracks(items: StoredUploadedTrack[]): void {
  ensureMusicDir();
  fs.writeFileSync(MUSIC_INDEX_PATH, JSON.stringify(items, null, 2), 'utf8');
}

let uploadedTracks: StoredUploadedTrack[] = loadUploadedTracks();
const roomMusicStates = new Map<string, SharedMusicState>();

function getAllTracks(): SharedTrackMeta[] {
  const uploadedPublic: SharedTrackMeta[] = uploadedTracks.map(({ fileName: _fn, ...meta }) => meta);
  return [...BUILT_IN_TRACKS, ...uploadedPublic];
}

function findTrackById(id: string): SharedTrackMeta | null {
  return getAllTracks().find((t) => t.id === id) || null;
}

function getOrCreateRoomState(roomIdRaw: unknown): SharedMusicState {
  const roomId = sanitizeRoomId(roomIdRaw);
  const existing = roomMusicStates.get(roomId);
  if (existing) {
    // Ensure referenced track still exists
    if (!findTrackById(existing.trackId)) {
      const fallback = getAllTracks()[0];
      const next: SharedMusicState = {
        ...existing,
        trackId: fallback.id,
        durationSec: fallback.durationSec,
        anchorPositionSec: 0,
        anchorServerTimeMs: Date.now(),
        revision: existing.revision + 1,
      };
      roomMusicStates.set(roomId, next);
      return next;
    }
    return existing;
  }
  const first = getAllTracks()[0];
  const created: SharedMusicState = {
    roomId,
    trackId: first.id,
    isPlaying: false,
    anchorPositionSec: 0,
    anchorServerTimeMs: Date.now(),
    durationSec: first.durationSec,
    updatedBy: 'System',
    revision: 1,
  };
  roomMusicStates.set(roomId, created);
  return created;
}

// Authoritative server clock endpoint (used by shared music & drag race sync)
app.get('/api/time', (_req, res) => {
  res.json({ serverTimeMs: Date.now() });
});

app.get('/api/music/tracks', (_req, res) => {
  res.json({
    serverTimeMs: Date.now(),
    tracks: getAllTracks(),
  });
});

app.get('/api/music/state', (req, res) => {
  const state = getOrCreateRoomState(req.query['room']);
  res.json({
    serverTimeMs: Date.now(),
    state,
    tracks: getAllTracks(),
  });
});

app.post('/api/music/control', (req, res) => {
  if (!isSameOriginOrAllowed(req)) {
    res.status(403).json({ error: 'Ungültige Anfrage-Herkunft.' });
    return;
  }
  const body = (req.body || {}) as {
    roomId?: unknown;
    action?: unknown;
    trackId?: unknown;
    positionSec?: unknown;
    actor?: unknown;
  };
  const nowMs = Date.now();
  const state = getOrCreateRoomState(body.roomId);
  const tracks = getAllTracks();
  if (tracks.length === 0) {
    res.status(404).json({ error: 'Keine Audiodateien auf dem Server verfügbar.' });
    return;
  }

  const action = typeof body.action === 'string' ? body.action : '';
  const actor =
    typeof body.actor === 'string' && body.actor.trim().length > 0
      ? body.actor.trim().slice(0, 32)
      : 'Spieler';

  const currentTrack = tracks.find((t) => t.id === state.trackId) || tracks[0];
  const currentIdx = tracks.findIndex((t) => t.id === currentTrack.id);
  const currentPosSec = computeSyncedPositionSec(state, nowMs, currentTrack.durationSec, true);

  let next: SharedMusicState = { ...state };

  switch (action) {
    case 'play':
      next = {
        ...next,
        isPlaying: true,
        anchorPositionSec: currentPosSec,
        anchorServerTimeMs: nowMs,
        updatedBy: actor,
        revision: state.revision + 1,
      };
      break;
    case 'pause':
      next = {
        ...next,
        isPlaying: false,
        anchorPositionSec: currentPosSec,
        anchorServerTimeMs: nowMs,
        updatedBy: actor,
        revision: state.revision + 1,
      };
      break;
    case 'toggle':
      next = {
        ...next,
        isPlaying: !state.isPlaying,
        anchorPositionSec: currentPosSec,
        anchorServerTimeMs: nowMs,
        updatedBy: actor,
        revision: state.revision + 1,
      };
      break;
    case 'seek': {
      const targetPos = clampSeekSeconds(Number(body.positionSec ?? 0), currentTrack.durationSec);
      next = {
        ...next,
        anchorPositionSec: targetPos,
        anchorServerTimeMs: nowMs,
        updatedBy: actor,
        revision: state.revision + 1,
      };
      break;
    }
    case 'select': {
      const wantedId = typeof body.trackId === 'string' ? body.trackId.trim() : '';
      const target = tracks.find((t) => t.id === wantedId);
      if (!target) {
        res.status(404).json({ error: 'Titel nicht gefunden.' });
        return;
      }
      next = {
        ...next,
        trackId: target.id,
        durationSec: target.durationSec,
        isPlaying: true,
        anchorPositionSec: 0,
        anchorServerTimeMs: nowMs,
        updatedBy: actor,
        revision: state.revision + 1,
      };
      break;
    }
    case 'next':
    case 'prev': {
      const dir = action === 'next' ? 1 : -1;
      const idx = getNextTrackIndex(currentIdx, tracks.length, dir);
      const target = tracks[idx >= 0 ? idx : 0];
      next = {
        ...next,
        trackId: target.id,
        durationSec: target.durationSec,
        isPlaying: true,
        anchorPositionSec: 0,
        anchorServerTimeMs: nowMs,
        updatedBy: actor,
        revision: state.revision + 1,
      };
      break;
    }
    default:
      res.status(400).json({ error: 'Unbekannte Steuerungs-Aktion.' });
      return;
  }

  roomMusicStates.set(next.roomId, next);
  res.json({ serverTimeMs: nowMs, state: next, tracks });
});

app.post('/api/music/upload', (req, res) => {
  if (!isSameOriginOrAllowed(req)) {
    res.status(403).json({ error: 'Ungültige Anfrage-Herkunft.' });
    return;
  }
  const body = (req.body || {}) as {
    title?: unknown;
    artist?: unknown;
    mimeType?: unknown;
    durationSec?: unknown;
    uploadedBy?: unknown;
    dataBase64?: unknown;
  };
  const mimeRaw = typeof body.mimeType === 'string' ? body.mimeType.toLowerCase().split(';')[0].trim() : '';
  const ext = ALLOWED_AUDIO_MIMES[mimeRaw];
  if (!ext) {
    res.status(400).json({ error: 'Nicht unterstütztes Audioformat (erlaubt: MP3, WAV, OGG, M4A, WebM, FLAC).' });
    return;
  }
  if (typeof body.dataBase64 !== 'string' || body.dataBase64.length < 16) {
    res.status(400).json({ error: 'Leere Audiodatei.' });
    return;
  }

  const buffer = Buffer.from(body.dataBase64, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
    res.status(413).json({ error: 'Audiodatei zu groß (maximal 15 MB).' });
    return;
  }

  const id = `trk-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  const fileName = `${id}${ext}`;
  ensureMusicDir();
  fs.writeFileSync(path.join(MUSIC_DATA_DIR, fileName), buffer);

  const title =
    typeof body.title === 'string' && body.title.trim().length > 0
      ? body.title.trim().slice(0, 80)
      : 'Hochgeladener Track';
  const artist =
    typeof body.artist === 'string' && body.artist.trim().length > 0
      ? body.artist.trim().slice(0, 60)
      : 'SCOOTERLAB MUSIC';
  const durationRaw = Number(body.durationSec);
  const durationSec = Number.isFinite(durationRaw) && durationRaw > 0 ? Math.min(3600, durationRaw) : 0;
  const uploadedBy =
    typeof body.uploadedBy === 'string' && body.uploadedBy.trim().length > 0
      ? body.uploadedBy.trim().slice(0, 32)
      : 'Spieler';

  const entry: StoredUploadedTrack = {
    id,
    fileName,
    title,
    artist,
    url: `/api/music/stream/${id}`,
    mimeType: mimeRaw,
    durationSec,
    builtIn: false,
    addedAtMs: Date.now(),
    uploadedBy,
  };
  uploadedTracks = [...uploadedTracks, entry];
  saveUploadedTracks(uploadedTracks);

  const { fileName: _fn, ...publicMeta } = entry;
  res.status(201).json({ track: publicMeta, tracks: getAllTracks() });
});

app.get('/api/music/stream/:id', (req, res) => {
  const id = String(req.params['id'] || '');
  if (!SAFE_TRACK_ID_RE.test(id)) {
    res.status(400).end();
    return;
  }
  const entry = uploadedTracks.find((t) => t.id === id);
  if (!entry) {
    res.status(404).json({ error: 'Audio-Track nicht gefunden.' });
    return;
  }
  const filePath = path.join(MUSIC_DATA_DIR, entry.fileName);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Audiodatei nicht mehr vorhanden.' });
    return;
  }
  const stat = fs.statSync(filePath);
  const totalSize = stat.size;
  const range = req.headers.range;

  res.setHeader('Content-Type', entry.mimeType || 'audio/mpeg');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=3600');

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(totalSize - 1, Number(match[2])) : totalSize - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= totalSize) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', String(end - start + 1));
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.setHeader('Content-Length', String(totalSize));
  fs.createReadStream(filePath).pipe(res);
});

app.delete('/api/music/tracks/:id', (req, res) => {
  if (!isSameOriginOrAllowed(req)) {
    res.status(403).json({ error: 'Ungültige Anfrage-Herkunft.' });
    return;
  }
  const id = String(req.params['id'] || '');
  if (!SAFE_TRACK_ID_RE.test(id)) {
    res.status(400).json({ error: 'Ungültige Track-ID.' });
    return;
  }
  const idx = uploadedTracks.findIndex((t) => t.id === id);
  if (idx < 0) {
    res.status(404).json({ error: 'Track nicht gefunden oder Built-in-Track.' });
    return;
  }
  const removed = uploadedTracks[idx];
  uploadedTracks = uploadedTracks.filter((t) => t.id !== id);
  saveUploadedTracks(uploadedTracks);
  try {
    fs.unlinkSync(path.join(MUSIC_DATA_DIR, removed.fileName));
  } catch {
    // Ignore missing file
  }
  res.json({ ok: true, tracks: getAllTracks() });
});

// =============================================================================
// 2. AUTHORITATIVE DRAG RACE PHYSICS VALIDATION
// =============================================================================

app.post('/api/multiplayer/validate-race', (req, res) => {
  if (!isSameOriginOrAllowed(req)) {
    res.status(403).json({ error: 'Ungültige Anfrage-Herkunft.' });
    return;
  }

  const body = (req.body || {}) as {
    trackDistanceM?: unknown;
    falseStartPenalty?: unknown;
    host?: Record<string, unknown>;
    guest?: Record<string, unknown>;
    claimedWinnerUid?: unknown;
  };

  if (!body.host || !body.guest || typeof body.host !== 'object' || typeof body.guest !== 'object') {
    res.status(400).json({ error: 'Fehlende Renn-Daten für Host oder Gegner.' });
    return;
  }

  const hostUid = typeof body.host['uid'] === 'string' ? body.host['uid'].trim().slice(0, 128) : '';
  const guestUid = typeof body.guest['uid'] === 'string' ? body.guest['uid'].trim().slice(0, 128) : '';
  if (!hostUid || !guestUid || hostUid === guestUid) {
    res.status(400).json({ error: 'Ungültige Teilnehmer-IDs.' });
    return;
  }

  const dist = isValidTrackDistance(body.trackDistanceM) ? body.trackDistanceM : 200;
  // Default FALSE (AUS) per user spec: false start never disqualifies unless explicitly enabled
  const falseStartPenalty = Boolean(body.falseStartPenalty);
  const parseParticipant = (raw: Record<string, unknown>, uid: string) => ({
    uid,
    setup: sanitizeTuningSetup(raw['setup']),
    claimedTimeS: Math.min(999, Math.max(0, Number(raw['claimedTimeS'] ?? 999))),
    claimedTopSpeedKmh: Math.min(300, Math.max(0, Number(raw['claimedTopSpeedKmh'] ?? 0))),
    reactionMs: Math.min(5000, Math.max(0, Math.round(Number(raw['reactionMs'] ?? 0)))),
    falseStart: falseStartPenalty ? Boolean(raw['falseStart']) : false,
  });

  const claimedWinnerUid =
    typeof body.claimedWinnerUid === 'string' && body.claimedWinnerUid.trim().length > 0
      ? body.claimedWinnerUid.trim().slice(0, 128)
      : null;

  try {
    const result = validateRaceResult({
      trackDistanceM: dist,
      falseStartPenalty,
      host: parseParticipant(body.host, hostUid),
      guest: parseParticipant(body.guest, guestUid),
      claimedWinnerUid,
    });
    res.json(result);
  } catch (err) {
    console.error('Race validation failed:', err instanceof Error ? err.message : String(err));
    res.status(500).json({ error: 'Renn-Validierung fehlgeschlagen.' });
  }
});

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
