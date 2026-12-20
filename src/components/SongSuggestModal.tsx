import React, { useEffect, useState } from 'react';
import { Disc3, Loader2, Music2, Radio, Send, X } from 'lucide-react';
import { musicPlayer } from '../audio/musicPlayer';
import { FriendshipDoc, SocialMultiplayerApi } from '../hooks/useSocialMultiplayer';

interface SongSuggestModalProps {
  open: boolean;
  onClose: () => void;
  social: SocialMultiplayerApi;
  initialFriend?: FriendshipDoc | null;
}

export const SongSuggestModal: React.FC<SongSuggestModalProps> = ({
  open,
  onClose,
  social,
  initialFriend = null,
}) => {
  const [selectedFriendUid, setSelectedFriendUid] = useState<string>(initialFriend?.friendUid || '');
  const [selectedTrack, setSelectedTrack] = useState<{
    trackId: string;
    trackTitle: string;
    trackArtist: string;
  } | null>(null);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelectedFriendUid(initialFriend?.friendUid || social.friends[0]?.friendUid || '');
    setMessage('');
    const snap = musicPlayer.getState();
    if (snap.trackTitle) {
      setSelectedTrack({
        trackId: snap.currentTrackId || snap.trackTitle,
        trackTitle: snap.trackTitle,
        trackArtist: snap.trackArtist || 'SCOOTERLAB MUSIC',
      });
    } else if (snap.sharedTracks[0]) {
      setSelectedTrack({
        trackId: snap.sharedTracks[0].id,
        trackTitle: snap.sharedTracks[0].title,
        trackArtist: snap.sharedTracks[0].artist,
      });
    } else {
      setSelectedTrack(null);
    }
  }, [open, initialFriend, social.friends]);

  if (!open) return null;

  const musicState = musicPlayer.getState();
  const targetFriend = social.friends.find((f) => f.friendUid === selectedFriendUid) || null;

  const handleSend = async () => {
    if (!targetFriend || !selectedTrack) return;
    setSending(true);
    const ok = await social.sendSongSuggestion(targetFriend, {
      source: 'local',
      trackId: selectedTrack.trackId,
      trackUri: '',
      trackTitle: selectedTrack.trackTitle,
      trackArtist: selectedTrack.trackArtist,
      coverUrl: '',
      message,
    });
    setSending(false);
    if (ok) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 backdrop-blur-sm p-3"
      role="dialog"
      aria-modal="true"
      aria-label="Song vorschlagen"
    >
      <div className="w-full max-w-md rounded-2xl border border-purple-500/35 bg-[#09070f] text-zinc-100 shadow-[0_0_40px_rgba(147,51,234,0.28)] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-purple-500/20 bg-purple-950/20">
          <div className="flex items-center gap-2">
            <Music2 className="w-4 h-4 text-purple-400" />
            <h3 className="text-sm font-black uppercase tracking-wider">Song vorschlagen</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white"
            aria-label="Schließen"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 max-h-[82vh] overflow-y-auto">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
              An Freund senden
            </label>
            {social.friends.length === 0 ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
                Du hast noch keine Freunde in deiner Liste.
              </div>
            ) : (
              <select
                value={selectedFriendUid}
                onChange={(e) => setSelectedFriendUid(e.target.value)}
                className="w-full rounded-xl border border-purple-500/30 bg-[#120d1d] px-3 py-2 text-sm text-white outline-none focus:border-purple-400"
              >
                {social.friends.map((f) => (
                  <option key={f.friendUid} value={f.friendUid}>
                    @{f.friendUsername} ({f.online ? 'Online' : 'Offline'})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="space-y-1.5 max-h-52 overflow-y-auto">
            <div className="text-[10px] font-bold uppercase tracking-wider text-purple-300">
              SCOOTERLAB MUSIC Bibliothek
            </div>
            {musicState.sharedTracks.map((t) => {
              const isSel = selectedTrack?.trackId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() =>
                    setSelectedTrack({
                      trackId: t.id,
                      trackTitle: t.title,
                      trackArtist: t.artist,
                    })
                  }
                  className={`w-full flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition ${
                    isSel
                      ? 'border-purple-400 bg-purple-600/20'
                      : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                  }`}
                >
                  <Radio className="w-4 h-4 text-purple-300 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold truncate">{t.title}</div>
                    <div className="text-[11px] text-zinc-400 truncate">{t.artist}</div>
                  </div>
                </button>
              );
            })}
            {musicState.localTracks.map((lt) => {
              const isSel = selectedTrack?.trackId === lt.id;
              return (
                <button
                  key={lt.id}
                  type="button"
                  onClick={() =>
                    setSelectedTrack({
                      trackId: lt.id,
                      trackTitle: lt.title,
                      trackArtist: lt.artist,
                    })
                  }
                  className={`w-full flex items-center gap-2.5 p-2 rounded-xl border text-left transition ${
                    isSel
                      ? 'border-purple-400 bg-purple-600/20'
                      : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                  }`}
                >
                  <Disc3 className="w-4 h-4 text-zinc-400 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold truncate">{lt.title}</div>
                    <div className="text-[11px] text-zinc-400 truncate">{lt.artist} · Lokal</div>
                  </div>
                </button>
              );
            })}
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
              Nachricht (optional)
            </label>
            <input
              type="text"
              maxLength={180}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="z.B. Perfekt für die nächste Runde!"
              className="w-full rounded-xl border border-purple-500/30 bg-[#120d1d] px-3 py-2 text-sm text-white placeholder-zinc-500 outline-none focus:border-purple-400"
            />
          </div>

          <button
            type="button"
            disabled={!targetFriend || !selectedTrack || sending}
            onClick={() => void handleSend()}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-500 hover:to-fuchsia-500 disabled:opacity-45 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Vorschlag senden
          </button>
        </div>
      </div>
    </div>
  );
};
