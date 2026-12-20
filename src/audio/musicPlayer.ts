import {
  SharedMusicState,
  SharedTrackMeta,
  clampSeekSeconds,
  clampVolume,
  computeSyncedPositionSec,
  estimateServerTimeOffsetMs,
  parseAudioFileName,
  sanitizeRoomId,
  shouldCorrectDrift,
} from './musicPlayerLogic';
import {
  LocalTrackMeta,
  deleteLocalTrack,
  loadAllLocalTrackMeta,
  loadLocalTrack,
  saveLocalTrack,
} from '../storage/musicStore';

export type MusicSource = 'shared' | 'local';

export interface MusicPlayerState {
  source: MusicSource;
  roomId: string;
  isPlaying: boolean;
  trackTitle: string;
  trackArtist: string;
  coverUrl: string | null;
  currentTimeSec: number;
  durationSec: number;
  volume: number; // Strictly local per-player volume (0..1)
  currentTrackId: string | null;
  syncConnected: boolean;
  syncUpdatedBy: string;
  syncError: string | null;
  autoplayBlocked: boolean;
  uploading: boolean;
  sharedTracks: SharedTrackMeta[];
  localTracks: LocalTrackMeta[];
  sharedState: SharedMusicState | null;
  serverTimeOffsetMs: number;
}

const VOLUME_STORAGE_KEY = 'scooterlab_music_volume_v1';
const SYNC_POLL_MS = 2000;

function readInitialVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw === null) return 0.7;
    const n = Number(raw);
    return clampVolume(n);
  } catch {
    return 0.7;
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

class MusicPlayerController {
  private audioEl: HTMLAudioElement | null = null;
  private listeners = new Set<(state: MusicPlayerState) => void>();
  private currentObjectUrl: string | null = null;
  private loadedSrcUrl: string | null = null;
  private syncTimer: number | null = null;
  private uiTickTimer: number | null = null;
  private actorName = 'Spieler';
  private userEnabledListening = false;
  private lastKnownRevision = 0;
  private started = false;

  private state: MusicPlayerState = {
    source: 'shared',
    roomId: 'global',
    isPlaying: false,
    trackTitle: '',
    trackArtist: '',
    coverUrl: null,
    currentTimeSec: 0,
    durationSec: 0,
    volume: readInitialVolume(),
    currentTrackId: null,
    syncConnected: false,
    syncUpdatedBy: '',
    syncError: null,
    autoplayBlocked: false,
    uploading: false,
    sharedTracks: [],
    localTracks: [],
    sharedState: null,
    serverTimeOffsetMs: 0,
  };

  constructor() {
    if (typeof window !== 'undefined') {
      void this.init();
    }
  }

  private async init() {
    if (this.started) return;
    this.started = true;
    await this.loadLocalLibrary();
    await this.syncFromServer(true);
    this.startTimers();
  }

  private startTimers() {
    if (this.syncTimer !== null) return;
    this.syncTimer = window.setInterval(() => {
      if (this.state.source === 'shared') {
        void this.syncFromServer(false);
      }
    }, SYNC_POLL_MS);

    this.uiTickTimer = window.setInterval(() => {
      if (this.state.source === 'shared' && this.state.sharedState) {
        const serverNow = Date.now() + this.state.serverTimeOffsetMs;
        const pos = computeSyncedPositionSec(
          this.state.sharedState,
          serverNow,
          this.state.durationSec,
          true
        );
        if (Math.abs(pos - this.state.currentTimeSec) > 0.15) {
          this.state = { ...this.state, currentTimeSec: pos };
          this.emit();
        }
      } else if (this.audioEl && !this.audioEl.paused) {
        this.state = {
          ...this.state,
          currentTimeSec: this.audioEl.currentTime || 0,
          durationSec: Number.isFinite(this.audioEl.duration) ? this.audioEl.duration : this.state.durationSec,
        };
        this.emit();
      }
    }, 350);
  }

  private ensureAudio(): HTMLAudioElement {
    if (!this.audioEl) {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.loop = true;
      audio.volume = this.state.volume;
      audio.crossOrigin = 'anonymous';

      audio.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          this.state = { ...this.state, durationSec: audio.duration };
          if (this.state.source === 'shared' && this.state.sharedState) {
            const targetPos = computeSyncedPositionSec(
              this.state.sharedState,
              Date.now() + this.state.serverTimeOffsetMs,
              audio.duration,
              true
            );
            if (shouldCorrectDrift(audio.currentTime, targetPos, audio.duration, 0.35)) {
              try {
                audio.currentTime = targetPos;
              } catch {
                // Ignore seek error before ready
              }
            }
          }
          this.emit();
        }
      });

      audio.addEventListener('ended', () => {
        if (this.state.source === 'local') {
          void this.next();
        }
      });

      audio.addEventListener('error', () => {
        if (this.state.currentTrackId) {
          this.state = {
            ...this.state,
            syncError: 'Audiodatei konnte nicht geladen oder abgespielt werden.',
          };
          this.emit();
        }
      });

      this.audioEl = audio;
    }
    return this.audioEl;
  }

  private emit() {
    const snap = { ...this.state };
    this.listeners.forEach((fn) => fn(snap));
  }

  getState(): MusicPlayerState {
    return { ...this.state };
  }

  subscribe(listener: (state: MusicPlayerState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  setActorName(name: string) {
    const trimmed = name.trim().slice(0, 32);
    if (trimmed) this.actorName = trimmed;
  }

  setRoom(roomIdRaw: string) {
    const roomId = sanitizeRoomId(roomIdRaw);
    if (roomId === this.state.roomId) return;
    this.state = { ...this.state, roomId };
    this.lastKnownRevision = 0;
    this.emit();
    void this.syncFromServer(true);
  }

  clearError() {
    if (!this.state.syncError) return;
    this.state = { ...this.state, syncError: null };
    this.emit();
  }

  setSource(source: MusicSource) {
    if (this.state.source === source) return;
    if (source === 'local' && this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
    this.state = { ...this.state, source, syncError: null, autoplayBlocked: false };
    this.emit();
    if (source === 'shared') {
      void this.syncFromServer(true);
    }
  }

  setVolume(vol: number) {
    const clamped = clampVolume(vol);
    try {
      localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage quota errors
    }
    if (this.audioEl) {
      this.audioEl.volume = clamped;
    }
    this.state = { ...this.state, volume: clamped };
    this.emit();
  }

  /**
   * Explicitly called from a user gesture ("Mithören / Ton starten" or Play button)
   * so browsers unlock HTMLAudioElement playback and snap immediately to live server time.
   */
  async unlockAndSync() {
    this.userEnabledListening = true;
    const audio = this.ensureAudio();
    audio.volume = this.state.volume;
    this.state = { ...this.state, autoplayBlocked: false, syncError: null };
    this.emit();
    if (this.state.source === 'shared') {
      await this.syncFromServer(true);
      if (this.state.sharedState?.isPlaying) {
        await this.applySharedStateToAudio(this.state.sharedState, this.state.sharedTracks, true);
      }
    }
  }

  async syncFromServer(forceApply = false): Promise<void> {
    if (typeof window === 'undefined') return;
    const tSend = Date.now();
    try {
      const resp = await fetch(`/api/music/state?room=${encodeURIComponent(this.state.roomId)}`, {
        cache: 'no-store',
      });
      const tRecv = Date.now();
      if (!resp.ok) {
        this.state = {
          ...this.state,
          syncConnected: false,
          syncError: `Musik-Server nicht erreichbar (HTTP ${resp.status}).`,
        };
        this.emit();
        return;
      }
      const data = (await resp.json()) as {
        serverTimeMs: number;
        state: SharedMusicState;
        tracks: SharedTrackMeta[];
      };
      const offsetMs = estimateServerTimeOffsetMs(tSend, tRecv, data.serverTimeMs);
      const tracks = Array.isArray(data.tracks) ? data.tracks : [];
      const activeTrack = tracks.find((t) => t.id === data.state.trackId) || tracks[0] || null;
      const serverNow = Date.now() + offsetMs;
      const syncedPos = activeTrack
        ? computeSyncedPositionSec(data.state, serverNow, activeTrack.durationSec, true)
        : 0;

      const revisionChanged = data.state.revision !== this.lastKnownRevision;
      this.lastKnownRevision = data.state.revision;

      this.state = {
        ...this.state,
        syncConnected: true,
        syncError: null,
        serverTimeOffsetMs: offsetMs,
        sharedTracks: tracks,
        sharedState: data.state,
        syncUpdatedBy: data.state.updatedBy || '',
        ...(this.state.source === 'shared' && activeTrack
          ? {
              currentTrackId: activeTrack.id,
              trackTitle: activeTrack.title,
              trackArtist: activeTrack.artist,
              isPlaying: data.state.isPlaying,
              currentTimeSec: syncedPos,
              durationSec: activeTrack.durationSec || this.state.durationSec,
            }
          : {}),
      };
      this.emit();

      if (this.state.source === 'shared' && (forceApply || revisionChanged || data.state.isPlaying)) {
        await this.applySharedStateToAudio(data.state, tracks, false);
      }
    } catch {
      this.state = {
        ...this.state,
        syncConnected: false,
        syncError: 'Keine Verbindung zum gemeinsamen Musik-Server.',
      };
      this.emit();
    }
  }

  private async applySharedStateToAudio(
    sharedState: SharedMusicState,
    tracks: SharedTrackMeta[],
    fromUserGesture: boolean
  ) {
    const track = tracks.find((t) => t.id === sharedState.trackId) || tracks[0];
    if (!track) return;

    const audio = this.ensureAudio();
    audio.volume = this.state.volume;
    audio.loop = true;

    const targetUrl = track.url;
    if (this.loadedSrcUrl !== targetUrl) {
      if (this.currentObjectUrl) {
        URL.revokeObjectURL(this.currentObjectUrl);
        this.currentObjectUrl = null;
      }
      audio.src = targetUrl;
      this.loadedSrcUrl = targetUrl;
      try {
        audio.load();
      } catch {
        // Ignore load quirk
      }
    }

    const serverNow = Date.now() + this.state.serverTimeOffsetMs;
    const duration =
      Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : track.durationSec;
    const targetPos = computeSyncedPositionSec(sharedState, serverNow, duration, true);

    if (shouldCorrectDrift(audio.currentTime || 0, targetPos, duration, 0.45)) {
      try {
        audio.currentTime = targetPos;
      } catch {
        // Seek will apply on loadedmetadata
      }
    }

    if (sharedState.isPlaying) {
      // Only attempt playback if user interacted OR browser allows autoplay
      if (!audio.paused) return;
      if (!fromUserGesture && this.state.autoplayBlocked && !this.userEnabledListening) {
        return;
      }
      try {
        await audio.play();
        if (this.state.autoplayBlocked) {
          this.state = { ...this.state, autoplayBlocked: false };
          this.emit();
        }
      } catch {
        // Autoplay policy blocked silent auto-start until user clicks "Mithören"
        if (!this.state.autoplayBlocked) {
          this.state = { ...this.state, autoplayBlocked: true };
          this.emit();
        }
      }
    } else if (!audio.paused) {
      audio.pause();
    }
  }

  private async sendControl(payload: {
    action: 'play' | 'pause' | 'toggle' | 'seek' | 'select' | 'next' | 'prev';
    trackId?: string;
    positionSec?: number;
  }): Promise<boolean> {
    this.userEnabledListening = true;
    const tSend = Date.now();
    try {
      const resp = await fetch('/api/music/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: this.state.roomId,
          actor: this.actorName,
          ...payload,
        }),
      });
      const tRecv = Date.now();
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        this.state = {
          ...this.state,
          syncError: err.error || `Steuerung fehlgeschlagen (HTTP ${resp.status}).`,
        };
        this.emit();
        return false;
      }
      const data = (await resp.json()) as {
        serverTimeMs: number;
        state: SharedMusicState;
        tracks: SharedTrackMeta[];
      };
      const offsetMs = estimateServerTimeOffsetMs(tSend, tRecv, data.serverTimeMs);
      const tracks = Array.isArray(data.tracks) ? data.tracks : this.state.sharedTracks;
      const activeTrack = tracks.find((t) => t.id === data.state.trackId) || tracks[0] || null;
      const pos = activeTrack
        ? computeSyncedPositionSec(data.state, Date.now() + offsetMs, activeTrack.durationSec, true)
        : 0;
      this.lastKnownRevision = data.state.revision;

      this.state = {
        ...this.state,
        source: 'shared',
        syncConnected: true,
        syncError: null,
        autoplayBlocked: false,
        serverTimeOffsetMs: offsetMs,
        sharedTracks: tracks,
        sharedState: data.state,
        syncUpdatedBy: data.state.updatedBy || this.actorName,
        isPlaying: data.state.isPlaying,
        currentTimeSec: pos,
        ...(activeTrack
          ? {
              currentTrackId: activeTrack.id,
              trackTitle: activeTrack.title,
              trackArtist: activeTrack.artist,
              durationSec: activeTrack.durationSec,
            }
          : {}),
      };
      this.emit();
      await this.applySharedStateToAudio(data.state, tracks, true);
      return true;
    } catch {
      this.state = {
        ...this.state,
        syncConnected: false,
        syncError: 'Konnte Befehl nicht an Musik-Server senden.',
      };
      this.emit();
      return false;
    }
  }

  async togglePlay() {
    if (this.state.source === 'shared') {
      await this.sendControl({ action: 'toggle' });
      return;
    }
    const audio = this.ensureAudio();
    if (!this.state.currentTrackId) {
      if (this.state.localTracks.length > 0) {
        await this.playLocalTrack(this.state.localTracks[0].id);
      }
      return;
    }
    if (audio.paused) {
      try {
        await audio.play();
        this.state = { ...this.state, isPlaying: true, autoplayBlocked: false };
      } catch {
        this.state = { ...this.state, autoplayBlocked: true };
      }
    } else {
      audio.pause();
      this.state = { ...this.state, isPlaying: false };
    }
    this.emit();
  }

  async selectSharedTrack(trackId: string) {
    await this.sendControl({ action: 'select', trackId });
  }

  async next() {
    if (this.state.source === 'shared') {
      await this.sendControl({ action: 'next' });
      return;
    }
    const list = this.state.localTracks;
    if (list.length === 0) return;
    const idx = list.findIndex((t) => t.id === this.state.currentTrackId);
    const nextIdx = (idx + 1) % list.length;
    await this.playLocalTrack(list[nextIdx].id);
  }

  async previous() {
    if (this.state.source === 'shared') {
      await this.sendControl({ action: 'prev' });
      return;
    }
    const list = this.state.localTracks;
    if (list.length === 0) return;
    const idx = list.findIndex((t) => t.id === this.state.currentTrackId);
    const prevIdx = (idx - 1 + list.length) % list.length;
    await this.playLocalTrack(list[prevIdx].id);
  }

  async seek(targetSec: number) {
    const clamped = clampSeekSeconds(targetSec, this.state.durationSec);
    if (this.state.source === 'shared') {
      await this.sendControl({ action: 'seek', positionSec: clamped });
      return;
    }
    const audio = this.ensureAudio();
    audio.currentTime = clamped;
    this.state = { ...this.state, currentTimeSec: clamped };
    this.emit();
  }

  async uploadSharedAudioFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (list.length === 0) return;
    this.state = { ...this.state, uploading: true, syncError: null };
    this.emit();

    let lastUploadedId: string | null = null;
    try {
      for (const file of list) {
        if (file.size > 15 * 1024 * 1024) {
          this.state = {
            ...this.state,
            syncError: `„${file.name}“ ist größer als 15 MB.`,
          };
          continue;
        }
        const bytes = await file.arrayBuffer();
        const durationSec = await this.probeDuration(bytes, file.type || 'audio/mpeg');
        const parsed = parseAudioFileName(file.name);
        const resp = await fetch('/api/music/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: parsed.title,
            artist: parsed.artist,
            mimeType: file.type || 'audio/mpeg',
            durationSec,
            uploadedBy: this.actorName,
            dataBase64: arrayBufferToBase64(bytes),
          }),
        });
        if (!resp.ok) {
          const err = (await resp.json().catch(() => ({}))) as { error?: string };
          this.state = {
            ...this.state,
            syncError: err.error || `Upload fehlgeschlagen (HTTP ${resp.status}).`,
          };
          continue;
        }
        const data = (await resp.json()) as {
          track: SharedTrackMeta;
          tracks: SharedTrackMeta[];
        };
        lastUploadedId = data.track.id;
        this.state = { ...this.state, sharedTracks: data.tracks };
      }
    } finally {
      this.state = { ...this.state, uploading: false };
      this.emit();
    }

    if (lastUploadedId) {
      await this.selectSharedTrack(lastUploadedId);
    } else {
      await this.syncFromServer(false);
    }
  }

  async deleteSharedTrack(id: string) {
    try {
      const resp = await fetch(`/api/music/tracks/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (resp.ok) {
        await this.syncFromServer(true);
      }
    } catch {
      this.state = { ...this.state, syncError: 'Titel konnte nicht entfernt werden.' };
      this.emit();
    }
  }

  async loadLocalLibrary() {
    try {
      const items = await loadAllLocalTrackMeta();
      this.state = { ...this.state, localTracks: items };
      this.emit();
    } catch {
      // IndexedDB unavailable in private mode
    }
  }

  private async probeDuration(bytes: ArrayBuffer, mimeType: string): Promise<number> {
    if (typeof window === 'undefined') return 0;
    const blob = new Blob([bytes], { type: mimeType });
    const url = URL.createObjectURL(blob);
    try {
      const temp = new Audio();
      temp.preload = 'metadata';
      const dur = await new Promise<number>((resolve) => {
        const timer = window.setTimeout(() => resolve(0), 2500);
        temp.onloadedmetadata = () => {
          window.clearTimeout(timer);
          resolve(Number.isFinite(temp.duration) ? temp.duration : 0);
        };
        temp.onerror = () => {
          window.clearTimeout(timer);
          resolve(0);
        };
        temp.src = url;
      });
      return dur;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async importLocalFiles(files: FileList | File[]) {
    const list = Array.from(files);
    let firstId: string | null = null;
    for (const file of list) {
      const bytes = await file.arrayBuffer();
      const parsed = parseAudioFileName(file.name);
      const id = `loc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const mimeType = file.type || 'audio/mpeg';
      const durationSec = await this.probeDuration(bytes, mimeType);
      await saveLocalTrack({
        id,
        title: parsed.title,
        artist: parsed.artist,
        fileName: file.name,
        mimeType,
        bytes,
        durationSec,
        addedAt: Date.now(),
      });
      if (!firstId) firstId = id;
    }
    await this.loadLocalLibrary();
    if (firstId) {
      await this.playLocalTrack(firstId);
    }
  }

  async playLocalTrack(id: string) {
    const track = await loadLocalTrack(id);
    if (!track) return;
    const audio = this.ensureAudio();
    if (this.currentObjectUrl) URL.revokeObjectURL(this.currentObjectUrl);
    const blob = new Blob([track.bytes], { type: track.mimeType || 'audio/mpeg' });
    this.currentObjectUrl = URL.createObjectURL(blob);
    this.loadedSrcUrl = this.currentObjectUrl;
    audio.src = this.currentObjectUrl;
    audio.volume = this.state.volume;
    audio.loop = false;
    this.state = {
      ...this.state,
      source: 'local',
      currentTrackId: track.id,
      trackTitle: track.title,
      trackArtist: track.artist,
      durationSec: track.durationSec,
      currentTimeSec: 0,
      autoplayBlocked: false,
      syncError: null,
    };
    this.emit();
    try {
      await audio.play();
      this.state = { ...this.state, isPlaying: true };
    } catch {
      this.state = { ...this.state, isPlaying: false, autoplayBlocked: true };
    }
    this.emit();
  }

  async removeLocalTrack(id: string) {
    await deleteLocalTrack(id);
    await this.loadLocalLibrary();
  }

  async playSuggestedTrack(sug: {
    source: 'spotify' | 'local';
    trackId: string;
    trackTitle: string;
  }): Promise<{ ok: boolean; error?: string }> {
    const sharedHit =
      this.state.sharedTracks.find((t) => t.id === sug.trackId) ||
      this.state.sharedTracks.find(
        (t) => t.title.toLowerCase() === sug.trackTitle.toLowerCase()
      );
    if (sharedHit) {
      await this.selectSharedTrack(sharedHit.id);
      return { ok: true };
    }
    const localHit =
      this.state.localTracks.find((t) => t.id === sug.trackId) ||
      this.state.localTracks.find(
        (t) => t.title.toLowerCase() === sug.trackTitle.toLowerCase()
      );
    if (localHit) {
      await this.playLocalTrack(localHit.id);
      return { ok: true };
    }
    return {
      ok: false,
      error: 'Dieser Track ist aktuell nicht in der gemeinsamen SCOOTERLAB-MUSIC-Bibliothek.',
    };
  }
}

export const musicPlayer = new MusicPlayerController();
