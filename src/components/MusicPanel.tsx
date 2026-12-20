import React, { useRef } from 'react';
import {
  Disc3,
  Loader2,
  Music2,
  Pause,
  Play,
  Radio,
  Send,
  SkipBack,
  SkipForward,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { MusicPlayerState, musicPlayer } from '../audio/musicPlayer';
import { formatTimeMMSS } from '../audio/musicPlayerLogic';
import { ViewMode } from '../types/scooter';

interface MusicPanelProps {
  open: boolean;
  onClose: () => void;
  onOpen: () => void;
  viewMode: ViewMode;
  musicState: MusicPlayerState;
  onSuggestSong?: () => void;
}

export const MusicPanel: React.FC<MusicPanelProps> = ({
  open,
  onClose,
  musicState,
  onSuggestSong,
}) => {
  const sharedUploadRef = useRef<HTMLInputElement | null>(null);
  const localUploadRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const isShared = musicState.source === 'shared';
  const duration = Math.max(0.01, musicState.durationSec || 0);
  const progressPct = Math.min(100, Math.max(0, (musicState.currentTimeSec / duration) * 100));

  return (
    <div
      role="dialog"
      aria-label="SCOOTERLAB MUSIC"
      data-testid="music-panel"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[88vh] flex flex-col rounded-2xl border border-purple-500/40 bg-[#0b0812] text-white shadow-[0_0_50px_rgba(147,51,234,0.28)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-purple-500/20 bg-gradient-to-r from-[#170f2b] to-[#0c0814]">
          <div className="flex items-center gap-2 min-w-0">
            <Radio className="w-4 h-4 text-purple-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold tracking-wide truncate">
                SCOOTERLAB <span className="text-purple-400">MUSIC</span>
              </h2>
              <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                {musicState.syncConnected ? (
                  <>
                    <Wifi className="w-3 h-3 text-emerald-400" />
                    <span className="text-emerald-300">
                      Synchron ({musicState.roomId === 'global' ? 'Global' : `Welt ${musicState.roomId}`})
                    </span>
                  </>
                ) : (
                  <>
                    <WifiOff className="w-3 h-3 text-amber-400" />
                    <span className="text-amber-300">Offline / lokal</span>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {onSuggestSong && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSuggestSong();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-purple-600/25 hover:bg-purple-600/45 border border-purple-500/35 text-[11px] font-semibold text-purple-200"
              >
                <Send className="w-3 h-3" />
                <span>Teilen</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Musik-Panel schließen"
              className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-slate-300"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode switch: Shared Sync vs Local Private */}
        <div className="grid grid-cols-2 gap-1 p-2 bg-[#0f0b18] border-b border-white/[0.06]">
          <button
            type="button"
            onClick={() => musicPlayer.setSource('shared')}
            className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
              isShared
                ? 'bg-purple-600 text-white shadow'
                : 'text-slate-400 hover:text-white bg-white/[0.03]'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            Gemeinsam (Sync)
          </button>
          <button
            type="button"
            onClick={() => musicPlayer.setSource('local')}
            className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
              !isShared
                ? 'bg-purple-600 text-white shadow'
                : 'text-slate-400 hover:text-white bg-white/[0.03]'
            }`}
          >
            <Disc3 className="w-3.5 h-3.5" />
            Nur lokal
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto dock-scroll">
          {/* Autoplay Unlock Banner */}
          {musicState.autoplayBlocked && (
            <div className="rounded-xl border border-amber-400/50 bg-amber-950/35 px-3 py-2.5 flex items-center justify-between gap-2">
              <div className="text-[11px] text-amber-200 leading-snug">
                Dein Browser hat die automatische Wiedergabe blockiert.
              </div>
              <button
                type="button"
                onClick={() => void musicPlayer.unlockAndSync()}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black shrink-0"
              >
                Mithören
              </button>
            </div>
          )}

          {/* Error Notice */}
          {musicState.syncError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-rose-200">
              <span>{musicState.syncError}</span>
              <button
                type="button"
                onClick={() => musicPlayer.clearError()}
                className="text-rose-300 hover:text-white shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Now Playing Card */}
          <div className="rounded-2xl bg-gradient-to-br from-[#18102b] to-[#100b1a] border border-purple-500/30 p-3.5 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-purple-600/25 border border-purple-500/40 flex items-center justify-center shrink-0">
                <Music2 className={`w-6 h-6 text-purple-300 ${musicState.isPlaying ? 'animate-pulse' : ''}`} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-white truncate">
                  {musicState.trackTitle || 'Kein Titel ausgewählt'}
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  {musicState.trackArtist || 'SCOOTERLAB MUSIC'}
                  {isShared && musicState.syncUpdatedBy ? ` · von ${musicState.syncUpdatedBy}` : ''}
                </div>
              </div>
            </div>

            {/* Scrubber */}
            <div className="space-y-1">
              <input
                type="range"
                min={0}
                max={Math.max(1, musicState.durationSec || 1)}
                step={0.1}
                value={Math.min(musicState.currentTimeSec, Math.max(1, musicState.durationSec || 1))}
                onChange={(e) => void musicPlayer.seek(Number(e.target.value))}
                className="w-full accent-purple-500 cursor-pointer"
                aria-label="Wiedergabeposition"
              />
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>{formatTimeMMSS(musicState.currentTimeSec)}</span>
                <span>{Math.round(progressPct)}%</span>
                <span>{formatTimeMMSS(musicState.durationSec)}</span>
              </div>
            </div>

            {/* Transport Controls */}
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => void musicPlayer.previous()}
                aria-label="Vorheriger Titel"
                className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void musicPlayer.togglePlay()}
                data-testid="music-play-toggle"
                aria-label={musicState.isPlaying ? 'Pause' : 'Abspielen'}
                className="w-12 h-12 rounded-full bg-purple-600 hover:bg-purple-500 shadow-[0_0_20px_rgba(147,51,234,0.45)] flex items-center justify-center text-white"
              >
                {musicState.isPlaying ? (
                  <Pause className="w-5 h-5" />
                ) : (
                  <Play className="w-5 h-5 ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void musicPlayer.next()}
                aria-label="Nächster Titel"
                className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            </div>

            {/* Independent Local Volume Slider */}
            <div className="flex items-center gap-2.5 pt-1 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => musicPlayer.setVolume(musicState.volume > 0 ? 0 : 0.7)}
                aria-label="Stummschalten"
                className="text-slate-300 hover:text-white"
              >
                {musicState.volume <= 0.01 ? (
                  <VolumeX className="w-4 h-4 text-rose-400" />
                ) : (
                  <Volume2 className="w-4 h-4 text-purple-300" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={musicState.volume}
                onChange={(e) => musicPlayer.setVolume(Number(e.target.value))}
                className="flex-1 accent-purple-500 cursor-pointer"
                aria-label="Eigene Lautstärke"
              />
              <span className="text-[10px] font-mono text-slate-300 w-9 text-right">
                {Math.round(musicState.volume * 100)}%
              </span>
            </div>
            <p className="text-[10px] text-slate-400 text-center">
              Lautstärke gilt nur für dich — Song & Position sind für alle Spieler synchron.
            </p>
          </div>

          {/* Track List */}
          {isShared ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-purple-300">
                  Gemeinsame Playlist ({musicState.sharedTracks.length})
                </h3>
                <button
                  type="button"
                  disabled={musicState.uploading}
                  onClick={() => sharedUploadRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-purple-600/30 hover:bg-purple-600/50 border border-purple-500/40 text-[11px] font-semibold text-purple-100 disabled:opacity-50"
                >
                  {musicState.uploading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>MP3 teilen</span>
                </button>
                <input
                  ref={sharedUploadRef}
                  type="file"
                  accept="audio/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) {
                      void musicPlayer.uploadSharedAudioFiles(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
              </div>

              <div className="space-y-1.5">
                {musicState.sharedTracks.map((t) => {
                  const active = musicState.currentTrackId === t.id;
                  return (
                    <div
                      key={t.id}
                      className={`flex items-center gap-2.5 p-2.5 rounded-xl border transition-colors ${
                        active
                          ? 'border-purple-400 bg-purple-600/20'
                          : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void musicPlayer.selectSharedTrack(t.id)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                      >
                        <div className="w-8 h-8 rounded-lg bg-purple-950/70 flex items-center justify-center shrink-0">
                          {active && musicState.isPlaying ? (
                            <Pause className="w-3.5 h-3.5 text-purple-200" />
                          ) : (
                            <Play className="w-3.5 h-3.5 text-purple-200" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-white truncate">{t.title}</div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {t.artist} · {formatTimeMMSS(t.durationSec)}
                            {t.builtIn ? ' · Server-Beat' : t.uploadedBy ? ` · Upload: ${t.uploadedBy}` : ''}
                          </div>
                        </div>
                      </button>
                      {!t.builtIn && (
                        <button
                          type="button"
                          onClick={() => void musicPlayer.deleteSharedTrack(t.id)}
                          aria-label={`${t.title} entfernen`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-white/[0.08]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  Lokale Dateien ({musicState.localTracks.length})
                </h3>
                <button
                  type="button"
                  onClick={() => localUploadRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-[11px] font-semibold text-white"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Datei öffnen</span>
                </button>
                <input
                  ref={localUploadRef}
                  type="file"
                  accept="audio/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) {
                      void musicPlayer.importLocalFiles(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
              </div>

              {musicState.localTracks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/15 p-5 text-center text-xs text-slate-400">
                  Keine lokalen Dateien gespeichert. Für gemeinsames Hören mit Freunden nutze den Tab „Gemeinsam (Sync)“.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {musicState.localTracks.map((t) => {
                    const active = musicState.currentTrackId === t.id && !isShared;
                    return (
                      <div
                        key={t.id}
                        className={`flex items-center gap-2.5 p-2.5 rounded-xl border ${
                          active
                            ? 'border-purple-400 bg-purple-600/20'
                            : 'border-white/10 bg-white/[0.03]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => void musicPlayer.playLocalTrack(t.id)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        >
                          <Disc3 className="w-4 h-4 text-purple-300 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold truncate">{t.title}</div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {t.artist} · {formatTimeMMSS(t.durationSec)}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => void musicPlayer.removeLocalTrack(t.id)}
                          aria-label={`${t.title} löschen`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface MusicMiniBarProps {
  viewMode: ViewMode;
  musicState: MusicPlayerState;
  panelOpen: boolean;
  onOpenPanel: () => void;
}

export const MusicMiniBar: React.FC<MusicMiniBarProps> = ({
  viewMode,
  musicState,
  panelOpen,
  onOpenPanel,
}) => {
  if (panelOpen || viewMode === 'drive') return null;
  if (!musicState.isPlaying && !musicState.autoplayBlocked) return null;

  return (
    <div className="fixed bottom-3 right-3 z-30 flex items-center gap-2 rounded-full border border-purple-500/45 bg-[#0b0812]/90 backdrop-blur-md pl-2 pr-3 py-1.5 shadow-xl max-w-[260px]">
      {musicState.autoplayBlocked ? (
        <button
          type="button"
          onClick={() => void musicPlayer.unlockAndSync()}
          className="px-2.5 py-1 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black shrink-0"
        >
          Mithören
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void musicPlayer.togglePlay()}
          aria-label={musicState.isPlaying ? 'Pause' : 'Play'}
          className="w-7 h-7 rounded-full bg-purple-600 hover:bg-purple-500 flex items-center justify-center text-white shrink-0"
        >
          {musicState.isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
        </button>
      )}
      <button type="button" onClick={onOpenPanel} className="min-w-0 text-left">
        <div className="text-[11px] font-bold text-white truncate">
          {musicState.trackTitle || 'SCOOTERLAB MUSIC'}
        </div>
        <div className="text-[9px] text-purple-300 truncate">
          {formatTimeMMSS(musicState.currentTimeSec)} / {formatTimeMMSS(musicState.durationSec)}
        </div>
      </button>
    </div>
  );
};
