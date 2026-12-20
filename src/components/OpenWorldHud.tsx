import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Flag,
  Globe2,
  LogOut,
  RotateCcw,
  Smartphone,
  UserCheck,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useHoldButton } from '../hooks/useHoldButton';
import { SocialMultiplayerApi, SocialProfileDoc } from '../hooks/useSocialMultiplayer';
import {
  OPEN_WORLD_DRAG_PORTAL,
  OPEN_WORLD_LIMIT,
  getOpenWorldZone,
  isNearDragPortal,
} from '../physics/openWorld';
import { SimState, VehicleSpec } from '../types/scooter';

export interface OpenWorldControlsState {
  throttle: boolean;
  brake: boolean;
  wheelie: boolean;
  steerLeft: boolean;
  steerRight: boolean;
  tiltSteer: number;
  shiftUp: boolean;
  shiftDown: boolean;
  upright: boolean;
  cruise: boolean;
}

interface OpenWorldHudProps {
  social: SocialMultiplayerApi;
  vehicle: VehicleSpec;
  sim: SimState;
  controlsRef: React.MutableRefObject<OpenWorldControlsState>;
  cruiseEnabled: boolean;
  onToggleCruise: () => void;
  onUpright: () => void;
  onLeave: () => void;
  onStartRaceWithPlayer: (target: { uid: string; username: string }) => void;
  onOpenInviteDragLobby: () => void;
}

interface OrientationEventWithPermission extends DeviceOrientationEvent {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export const OpenWorldHud: React.FC<OpenWorldHudProps> = ({
  social,
  vehicle,
  sim,
  controlsRef,
  cruiseEnabled,
  onToggleCruise,
  onUpright,
  onLeave,
  onStartRaceWithPlayer,
  onOpenInviteDragLobby,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tiltEnabled, setTiltEnabled] = useState(false);
  const [tiltError, setTiltError] = useState<string | null>(null);
  const [sendingFriendUid, setSendingFriendUid] = useState<string | null>(null);
  const neutralTiltRef = useRef<number | null>(null);

  const speedKmh = Math.max(0, Math.round(sim.speedMs * 3.6));
  const zone = getOpenWorldZone(sim.worldX, sim.worldZ);
  const nearPortal = isNearDragPortal(sim.worldX, sim.worldZ);
  const players = social.activeWorldPlayers;
  const myUid = social.profile?.uid || social.firebaseUser?.uid || '';
  const otherPlayers = players.filter((p) => p.uid !== myUid);

  const mapToRadar = (val: number) => 50 + (val / OPEN_WORLD_LIMIT) * 44;

  // Multi-touch resilient hold buttons
  const leftBtn = useHoldButton(
    () => {
      controlsRef.current.steerLeft = true;
    },
    () => {
      controlsRef.current.steerLeft = false;
    }
  );
  const rightBtn = useHoldButton(
    () => {
      controlsRef.current.steerRight = true;
    },
    () => {
      controlsRef.current.steerRight = false;
    }
  );
  const brakeBtn = useHoldButton(
    () => {
      controlsRef.current.brake = true;
    },
    () => {
      controlsRef.current.brake = false;
    }
  );
  const wheelieBtn = useHoldButton(
    () => {
      controlsRef.current.wheelie = true;
    },
    () => {
      controlsRef.current.wheelie = false;
    }
  );
  const gasBtn = useHoldButton(
    () => {
      controlsRef.current.throttle = true;
    },
    () => {
      controlsRef.current.throttle = false;
    }
  );

  // Optional tilt steering (DeviceOrientationEvent, supports landscape/portrait & iOS permission)
  const toggleTiltSteering = useCallback(async () => {
    setTiltError(null);
    if (tiltEnabled) {
      setTiltEnabled(false);
      neutralTiltRef.current = null;
      controlsRef.current.tiltSteer = 0;
      return;
    }
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setTiltError('Neigungssensor auf diesem Gerät nicht verfügbar.');
      return;
    }
    const ctor = window.DeviceOrientationEvent as unknown as OrientationEventWithPermission;
    if (typeof ctor.requestPermission === 'function') {
      try {
        const perm = await ctor.requestPermission();
        if (perm !== 'granted') {
          setTiltError('Zugriff auf Bewegungssensor verweigert.');
          return;
        }
      } catch {
        setTiltError('Bewegungssensor konnte nicht aktiviert werden.');
        return;
      }
    }
    neutralTiltRef.current = null;
    setTiltEnabled(true);
  }, [tiltEnabled, controlsRef]);

  useEffect(() => {
    if (!tiltEnabled) {
      controlsRef.current.tiltSteer = 0;
      return;
    }
    const onOrient = (e: DeviceOrientationEvent) => {
      const isLandscape = window.innerWidth > window.innerHeight;
      const raw = isLandscape ? e.beta : e.gamma;
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return;
      if (neutralTiltRef.current === null) {
        neutralTiltRef.current = raw;
      }
      const delta = raw - neutralTiltRef.current;
      const deadzone = 4;
      const maxTilt = 26;
      if (Math.abs(delta) <= deadzone) {
        controlsRef.current.tiltSteer = 0;
      } else {
        const normalized = Math.sign(delta) * Math.min(1, (Math.abs(delta) - deadzone) / (maxTilt - deadzone));
        controlsRef.current.tiltSteer = normalized;
      }
    };
    window.addEventListener('deviceorientation', onOrient);
    return () => {
      window.removeEventListener('deviceorientation', onOrient);
      controlsRef.current.tiltSteer = 0;
    };
  }, [tiltEnabled, controlsRef]);

  const handleAddFriendFromWorld = async (p: (typeof players)[number]) => {
    setSendingFriendUid(p.uid);
    const target: SocialProfileDoc = {
      uid: p.uid,
      username: p.username,
      usernameLower: p.username.toLowerCase(),
      displayName: p.displayName || p.username,
      avatarColor: p.avatarColor || '#9333ea',
      photoUrl: '',
      status: 'online',
      activity: 'openworld',
      vehicleName: p.vehicleName,
      peakPs: p.peakPs,
      topSpeedKmh: 0,
      lastSeenAtMs: p.updatedAtMs,
    };
    await social.sendFriendRequest(target);
    setSendingFriendUid(null);
  };

  return (
    <div
      data-testid="open-world-hud"
      className="fixed inset-0 z-20 pointer-events-none select-none flex flex-col justify-between p-2.5 sm:p-4"
    >
      {/* Top Bar + Radar */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 sm:gap-2 rounded-2xl border border-purple-500/35 bg-[#09070f]/82 backdrop-blur-md px-2.5 sm:px-3 py-1.5 sm:py-2 shadow-lg">
            <div className="flex items-center gap-1.5">
              <Globe2 className="w-4 h-4 text-purple-400" />
              <span className="text-xs font-black text-white uppercase tracking-wide max-w-[130px] sm:max-w-none truncate">
                {social.activeWorldSession?.name || 'Open World'}
              </span>
            </div>
            <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-purple-600/25 border border-purple-500/40 text-purple-200">
              {social.activeWorldCode}
            </span>
            <span className="text-[11px] font-bold text-zinc-300 hidden sm:inline">
              {zone.label}
            </span>
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded ${
                social.worldConnected
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {social.worldConnected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
              <span className="hidden xs:inline">{social.worldConnected ? 'Online' : 'Verbinde…'}</span>
            </span>
          </div>

          {/* Compact Mini-Radar */}
          <div className="pointer-events-auto w-20 h-20 sm:w-24 sm:h-24 rounded-2xl border border-purple-500/35 bg-[#09070f]/78 backdrop-blur-md p-1 shadow-lg">
            <svg viewBox="0 0 100 100" className="w-full h-full">
              <rect x="4" y="4" width="92" height="92" rx="10" fill="#130f1e" stroke="#4c1d95" strokeWidth="1.5" />
              <line x1="21" y1="6" x2="21" y2="94" stroke="#312e81" strokeWidth="3" />
              <line x1="50" y1="6" x2="50" y2="94" stroke="#312e81" strokeWidth="3.5" />
              <line x1="79" y1="6" x2="79" y2="94" stroke="#312e81" strokeWidth="3" />
              <line x1="6" y1="21" x2="94" y2="21" stroke="#312e81" strokeWidth="3" />
              <line x1="6" y1="50" x2="94" y2="50" stroke="#312e81" strokeWidth="3.5" />
              <line x1="6" y1="79" x2="94" y2="79" stroke="#312e81" strokeWidth="3" />
              <circle cx="50" cy="50" r="8" fill="#581c87" opacity="0.7" />
              <circle
                cx={mapToRadar(OPEN_WORLD_DRAG_PORTAL.x)}
                cy={mapToRadar(OPEN_WORLD_DRAG_PORTAL.z)}
                r="4"
                fill="#22d3ee"
              />
              {otherPlayers.map((p) => (
                <circle
                  key={p.uid}
                  cx={mapToRadar(p.x)}
                  cy={mapToRadar(p.z)}
                  r="3.4"
                  fill="#f472b6"
                  stroke="#fff"
                  strokeWidth="0.8"
                />
              ))}
              <circle
                cx={mapToRadar(sim.worldX)}
                cy={mapToRadar(sim.worldZ)}
                r="3.8"
                fill="#a855f7"
                stroke="#ffffff"
                strokeWidth="1.2"
              />
            </svg>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            className="px-2.5 py-2 rounded-xl border border-purple-500/40 bg-[#09070f]/85 hover:bg-purple-950/60 backdrop-blur-md text-xs font-bold text-white flex items-center gap-1.5"
            aria-label="Spielerliste öffnen"
          >
            <Users className="w-3.5 h-3.5 text-purple-300" />
            <span>{players.length}</span>
          </button>
          <button
            type="button"
            onClick={onOpenInviteDragLobby}
            className={`px-2.5 py-2 rounded-xl border backdrop-blur-md text-xs font-bold flex items-center gap-1.5 ${
              nearPortal
                ? 'border-cyan-400 bg-cyan-600/80 text-white shadow-[0_0_20px_rgba(34,211,238,0.5)]'
                : 'border-fuchsia-500/40 bg-[#09070f]/85 hover:bg-fuchsia-950/60 text-fuchsia-200'
            }`}
          >
            <Flag className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Drag Race</span>
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="px-2.5 py-2 rounded-xl border border-rose-500/40 bg-[#09070f]/85 hover:bg-rose-950/60 backdrop-blur-md text-xs font-bold text-rose-200 flex items-center gap-1"
            aria-label="Open World verlassen"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Verlassen</span>
          </button>
        </div>
      </div>

      {/* Collapsible Players & Invite Drawer (with real Freund hinzufügen!) */}
      {drawerOpen && (
        <div className="pointer-events-auto self-end w-[min(320px,calc(100vw-20px))] max-h-[55vh] overflow-y-auto rounded-2xl border border-purple-500/40 bg-[#09070f]/94 backdrop-blur-md p-3 shadow-2xl space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black uppercase tracking-wider text-purple-200">
              Spieler in der Welt ({players.length})
            </span>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="p-1 text-zinc-400 hover:text-white"
              aria-label="Spielerliste schließen"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-1.5">
            {players.map((p) => {
              const isMe = p.uid === myUid;
              const isFriend = social.friends.some((f) => f.friendUid === p.uid);
              const isOutgoing = social.outgoingRequests.some((r) => r.toUid === p.uid);
              const incomingReq = social.incomingRequests.find((r) => r.fromUid === p.uid);
              return (
                <div
                  key={p.uid}
                  className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-2"
                >
                  <div
                    className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-black text-white shrink-0"
                    style={{ backgroundColor: p.avatarColor || '#9333ea' }}
                  >
                    {(p.username || 'F')[0]?.toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white truncate">
                      @{p.username} {isMe && <span className="text-purple-300">(Du)</span>}
                    </div>
                    <div className="text-[10px] text-zinc-400 truncate">
                      {p.vehicleName} · {p.peakPs.toFixed(1)} PS
                    </div>
                  </div>
                  {!isMe && (
                    <div className="flex items-center gap-1 shrink-0">
                      {isFriend ? (
                        <span
                          className="p-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300"
                          title="Bereits befreundet"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                        </span>
                      ) : incomingReq ? (
                        <button
                          type="button"
                          onClick={() => void social.acceptFriendRequest(incomingReq)}
                          className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold"
                          title="Freundschaftsanfrage annehmen"
                        >
                          Annehmen
                        </button>
                      ) : isOutgoing ? (
                        <span className="px-1.5 py-1 rounded-lg bg-purple-500/15 text-purple-200 text-[9px] font-semibold">
                          Angefragt
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={sendingFriendUid === p.uid}
                          onClick={() => void handleAddFriendFromWorld(p)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-[10px] font-bold"
                          title="Freund hinzufügen"
                        >
                          <UserPlus className="w-3 h-3" />
                          <span>Freund</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onStartRaceWithPlayer({ uid: p.uid, username: p.username })}
                        className="px-2 py-1 rounded-lg bg-fuchsia-600/80 hover:bg-fuchsia-500 text-white text-[10px] font-bold"
                      >
                        Race
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="pt-2 border-t border-white/10 space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
              Freunde einladen
            </div>
            {social.friends.length === 0 ? (
              <p className="text-[11px] text-zinc-500">Keine Freunde in der Liste.</p>
            ) : (
              social.friends.map((f) => (
                <div
                  key={f.friendUid}
                  className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.03] px-2 py-1.5"
                >
                  <span className="text-xs text-zinc-200 truncate">
                    @{f.friendUsername}{' '}
                    <span className={f.online ? 'text-emerald-400' : 'text-zinc-500'}>●</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void social.sendOpenWorldInvite(f)}
                    className="px-2 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-bold"
                  >
                    Einladen
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Center Status Prompts: Crash Recovery (NO soft-lock!) & Drag Portal */}
      <div className="flex flex-col items-center gap-2">
        {sim.crashed && (
          <div
            data-testid="open-world-crash-banner"
            className="pointer-events-auto rounded-2xl border border-rose-500/70 bg-[#09070f]/92 backdrop-blur-md px-5 py-3.5 flex flex-col sm:flex-row items-center gap-3 shadow-[0_0_30px_rgba(244,63,94,0.35)]"
          >
            <div className="text-center sm:text-left">
              <div className="text-sm font-black uppercase tracking-wider text-rose-400">
                Umgekippt!
              </div>
              <div className="text-[11px] text-zinc-300">
                Richte deinen Scooter auf, um direkt weiterzufahren.
              </div>
            </div>
            <button
              type="button"
              onClick={onUpright}
              data-testid="open-world-upright-crash-btn"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase tracking-wide shadow-lg"
            >
              <RotateCcw className="w-4 h-4" />
              Aufrichten (R)
            </button>
          </div>
        )}

        {nearPortal && !sim.crashed && (
          <div className="pointer-events-auto rounded-2xl border border-cyan-400/70 bg-[#09070f]/90 backdrop-blur-md px-4 py-2.5 flex items-center gap-3 shadow-[0_0_25px_rgba(34,211,238,0.3)]">
            <Flag className="w-4 h-4 text-cyan-300" />
            <div className="text-xs">
              <div className="font-black text-white">DRAG-RACE-PORTAL</div>
              <div className="text-[10px] text-cyan-200">
                Starte ein 1-vs-1 auf der normalen Teststrecke
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (otherPlayers[0]) {
                  onStartRaceWithPlayer({
                    uid: otherPlayers[0].uid,
                    username: otherPlayers[0].username,
                  });
                } else {
                  onOpenInviteDragLobby();
                }
              }}
              className="px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-black"
            >
              Starten
            </button>
          </div>
        )}

        {tiltError && (
          <div className="pointer-events-auto rounded-xl border border-amber-500/50 bg-[#09070f]/90 px-3 py-1.5 text-[11px] text-amber-200">
            {tiltError}
          </div>
        )}
      </div>

      {/* Bottom Controls: Simple & reliable Mobile Ergonomics
          LEFT: Steering + Optional Tilt Toggle + BRAKE
          CENTER: Speedometer
          RIGHT: Upright + Cruise + Separate WHEELIE + GAS */}
      <div className="flex items-end justify-between gap-2">
        {/* LEFT SIDE: Brake + Steering + Tilt option */}
        <div className="pointer-events-auto flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void toggleTiltSteering()}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[10px] font-bold uppercase ${
                tiltEnabled
                  ? 'border-cyan-400 bg-cyan-600/80 text-white'
                  : 'border-white/15 bg-[#09070f]/82 text-zinc-300'
              }`}
              aria-pressed={tiltEnabled}
              title="Neigungssteuerung ein/aus"
            >
              <Smartphone className="w-3 h-3" />
              <span>{tiltEnabled ? 'Neigung AN' : 'Neigung'}</span>
            </button>
            <button
              type="button"
              onClick={onUpright}
              data-testid="open-world-upright-btn"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[10px] font-bold uppercase ${
                sim.crashed
                  ? 'border-amber-400 bg-amber-500 text-slate-950 animate-pulse'
                  : 'border-white/15 bg-[#09070f]/82 text-zinc-200 hover:border-amber-400/60'
              }`}
              aria-label="Scooter aufrichten"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Aufrichten</span>
            </button>
          </div>
          <div className="flex items-end gap-1.5">
            <button
              type="button"
              {...brakeBtn.handlers}
              data-testid="open-world-brake-btn"
              className={`h-14 sm:h-16 px-3.5 sm:px-4 rounded-xl border text-[11px] sm:text-xs font-black uppercase touch-none transition-colors ${
                brakeBtn.pressed
                  ? 'border-rose-300 bg-rose-600 text-white'
                  : 'border-rose-500/50 bg-rose-950/75 text-rose-100'
              }`}
              aria-label="Bremse"
            >
              Bremse
            </button>
            {!tiltEnabled && (
              <>
                <button
                  type="button"
                  {...leftBtn.handlers}
                  data-testid="open-world-left-btn"
                  className={`w-13 h-14 sm:w-14 sm:h-16 rounded-xl border flex items-center justify-center touch-none transition-colors ${
                    leftBtn.pressed
                      ? 'border-purple-300 bg-purple-600 text-white'
                      : 'border-purple-500/40 bg-[#09070f]/85 text-white'
                  }`}
                  aria-label="Links lenken"
                >
                  <ChevronLeft className="w-7 h-7" />
                </button>
                <button
                  type="button"
                  {...rightBtn.handlers}
                  data-testid="open-world-right-btn"
                  className={`w-13 h-14 sm:w-14 sm:h-16 rounded-xl border flex items-center justify-center touch-none transition-colors ${
                    rightBtn.pressed
                      ? 'border-purple-300 bg-purple-600 text-white'
                      : 'border-purple-500/40 bg-[#09070f]/85 text-white'
                  }`}
                  aria-label="Rechts lenken"
                >
                  <ChevronRight className="w-7 h-7" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* CENTER: Compact Speedometer */}
        <div className="flex flex-col items-center rounded-2xl border border-purple-500/30 bg-[#09070f]/78 backdrop-blur-md px-3 sm:px-4 py-1.5 sm:py-2 mb-0.5">
          <div className="text-lg sm:text-2xl font-black font-mono leading-none text-white">
            {speedKmh} <span className="text-[10px] sm:text-xs font-bold text-purple-300">km/h</span>
          </div>
          <div className="text-[9px] sm:text-[10px] font-mono text-zinc-400">
            {Math.round(sim.rpm)} U/min
            {vehicle.drivetrain === 'manual' ? ` · G${sim.gear}` : ''}
          </div>
        </div>

        {/* RIGHT SIDE: Shift (manual), Dauer-Gas, separate Wheelie, Gas */}
        <div className="pointer-events-auto flex items-end gap-1.5">
          {vehicle.drivetrain === 'manual' && (
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() => {
                  controlsRef.current.shiftUp = true;
                }}
                className="w-10 h-10 rounded-lg border border-purple-500/40 bg-[#09070f]/85 active:bg-purple-600 text-white flex items-center justify-center"
                aria-label="Hochschalten"
              >
                <ChevronUp className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  controlsRef.current.shiftDown = true;
                }}
                className="w-10 h-10 rounded-lg border border-purple-500/40 bg-[#09070f]/85 active:bg-purple-600 text-white flex items-center justify-center"
                aria-label="Runterschalten"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
            </div>
          )}
          <div className="flex flex-col gap-1.5 items-end">
            <button
              type="button"
              onClick={onToggleCruise}
              className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-bold uppercase ${
                cruiseEnabled
                  ? 'border-purple-400 bg-purple-600 text-white'
                  : 'border-white/15 bg-[#09070f]/82 text-zinc-300'
              }`}
            >
              Dauer-Gas
            </button>
            <div className="flex items-end gap-1.5">
              <button
                type="button"
                {...wheelieBtn.handlers}
                data-testid="open-world-wheelie-btn"
                className={`h-14 sm:h-16 px-3 rounded-xl border text-[11px] font-black uppercase touch-none transition-colors ${
                  wheelieBtn.pressed
                    ? 'border-amber-300 bg-amber-500 text-slate-950'
                    : 'border-amber-500/50 bg-amber-950/65 text-amber-100'
                }`}
                aria-label="Wheelie"
              >
                Wheelie
              </button>
              <button
                type="button"
                {...gasBtn.handlers}
                data-testid="open-world-gas-btn"
                className={`h-14 sm:h-16 px-5 sm:px-6 rounded-xl border text-xs sm:text-sm font-black uppercase touch-none shadow-[0_0_16px_rgba(168,85,247,0.45)] transition-all ${
                  gasBtn.pressed
                    ? 'border-purple-200 bg-gradient-to-t from-purple-500 to-fuchsia-400 text-white scale-[0.98]'
                    : 'border-purple-400 bg-gradient-to-t from-purple-700 to-fuchsia-500 text-white'
                }`}
                aria-label="Gas"
              >
                Gas
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
