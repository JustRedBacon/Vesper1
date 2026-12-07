import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  Lock,
  Plus,
  RotateCcw,
  Sparkles,
  Unlock,
} from 'lucide-react';
import { useVesperAuth } from '../lib/AuthContext';
import {
  ChessBoard,
  Connect4Board,
  ReversiBoard,
  TicTacToeBoard,
} from './PlayableBoards';
import type {
  ChessState,
  Connect4State,
  PlayableGameType,
  PlayableRoom,
  PlayableRoomSummary,
  ReversiState,
  TicTacToeState,
} from '../types/playable';

const GUEST_ID_KEY = 'vesper.playables.guestId.v1';

function getOrCreateGuestId(): string {
  try {
    const existing = localStorage.getItem(GUEST_ID_KEY);
    if (existing) return existing;
    const created = `guest_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    localStorage.setItem(GUEST_ID_KEY, created);
    return created;
  } catch {
    return `guest_${Math.random().toString(36).slice(2, 10)}`;
  }
}

const GAME_CATALOG: {
  id: PlayableGameType;
  title: string;
  tagline: string;
  seats: string;
}[] = [
  {
    id: 'connect4',
    title: 'Connect 4',
    tagline: 'Drop discs to line up four in a row.',
    seats: '2 players',
  },
  {
    id: 'reversi',
    title: 'Reversi',
    tagline: 'Outflank and flip discs across 8×8.',
    seats: '2 players',
  },
  {
    id: 'chess',
    title: 'Chess',
    tagline: 'Classic board with castling & check detection.',
    seats: '2 players',
  },
  {
    id: 'tictactoe',
    title: 'Tic-Tac-Toe',
    tagline: 'Fast 3×3 head-to-head rounds.',
    seats: '2 players',
  },
];

interface PlayablesViewProps {
  userName?: string;
}

export function PlayablesView({ userName = '' }: PlayablesViewProps) {
  const { profile, token } = useVesperAuth();
  const [guestId] = useState(() => getOrCreateGuestId());

  const playerId = profile?.uid || guestId;
  const playerName =
    profile?.displayName ||
    profile?.username ||
    userName.trim() ||
    `Player-${guestId.slice(-4).toUpperCase()}`;

  const [rooms, setRooms] = useState<PlayableRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [codeInput, setCodeInput] = useState('');
  const [isPrivateCreate, setIsPrivateCreate] = useState(false);
  const [activeRoom, setActiveRoom] = useState<PlayableRoom | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const activeCodeRef = useRef<string | null>(null);
  activeCodeRef.current = activeRoom?.code || null;

  const authHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  }, [token]);

  const fetchRooms = useCallback(async () => {
    try {
      const resp = await fetch('/api/playables/rooms', { cache: 'no-store' });
      if (!resp.ok) return;
      const data = (await resp.json()) as { rooms?: PlayableRoomSummary[] };
      if (Array.isArray(data.rooms)) {
        setRooms(data.rooms);
      }
    } catch {
      // Ignore transient poll errors
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  const fetchActiveRoom = useCallback(
    async (code: string) => {
      try {
        const resp = await fetch(
          `/api/playables/rooms/${encodeURIComponent(code)}?viewerId=${encodeURIComponent(playerId)}`,
          { cache: 'no-store' },
        );
        if (resp.status === 404) {
          setActiveRoom(null);
          setErrorMsg('That room closed because all players left.');
          return;
        }
        if (!resp.ok) return;
        const data = (await resp.json()) as { room?: PlayableRoom };
        if (data.room) setActiveRoom(data.room);
      } catch {
        // Ignore transient poll errors
      }
    },
    [playerId],
  );

  // Real-time WebSocket connection (/ws/playables) with automatic HTTP polling fallback
  useEffect(() => {
    void fetchRooms();

    let closed = false;
    let wsConnected = false;
    let reconnectTimer = 0;

    const connectWs = () => {
      if (closed || typeof window === 'undefined') return;
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${proto}//${window.location.host}/ws/playables`);
        wsRef.current = ws;

        ws.onopen = () => {
          wsConnected = true;
          if (activeCodeRef.current) {
            ws.send(
              JSON.stringify({ type: 'subscribe', code: activeCodeRef.current }),
            );
          }
        };

        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data)) as
              | { type: 'rooms:list'; rooms: PlayableRoomSummary[] }
              | { type: 'room:updated'; room: PlayableRoom }
              | { type: 'room:closed'; code: string };
            if (msg.type === 'rooms:list' && Array.isArray(msg.rooms)) {
              setRooms(msg.rooms);
              setLoadingRooms(false);
            } else if (
              msg.type === 'room:updated' &&
              msg.room &&
              activeCodeRef.current === msg.room.code
            ) {
              setActiveRoom(msg.room);
            } else if (
              msg.type === 'room:closed' &&
              activeCodeRef.current === msg.code
            ) {
              setActiveRoom(null);
              setErrorMsg('The room was closed.');
            }
          } catch {
            // Ignore malformed socket frames
          }
        };

        ws.onclose = () => {
          wsConnected = false;
          wsRef.current = null;
          if (!closed) {
            reconnectTimer = window.setTimeout(connectWs, 5000);
          }
        };

        ws.onerror = () => {
          wsConnected = false;
        };
      } catch {
        wsConnected = false;
      }
    };

    connectWs();

    // Lightweight HTTP fallback poll (keeps Vercel serverless synced smoothly)
    const pollId = window.setInterval(() => {
      if (document.hidden) return;
      if (activeCodeRef.current) {
        if (!wsConnected) void fetchActiveRoom(activeCodeRef.current);
      } else if (!wsConnected) {
        void fetchRooms();
      }
    }, 2200);

    return () => {
      closed = true;
      window.clearInterval(pollId);
      window.clearTimeout(reconnectTimer);
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // Ignore close error
        }
        wsRef.current = null;
      }
    };
  }, [fetchRooms, fetchActiveRoom]);

  // Keep WebSocket room subscription synced whenever activeRoom changes
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (activeRoom?.code) {
      ws.send(JSON.stringify({ type: 'subscribe', code: activeRoom.code }));
    } else {
      ws.send(JSON.stringify({ type: 'unsubscribe' }));
    }
  }, [activeRoom?.code]);

  const handleCreateRoom = async (gameType: PlayableGameType) => {
    setErrorMsg(null);
    setBusyAction(`create:${gameType}`);
    try {
      const resp = await fetch('/api/playables/rooms', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          gameType,
          playerId,
          playerName,
          isPrivate: isPrivateCreate,
        }),
      });
      const data = (await resp.json()) as { room?: PlayableRoom; error?: string };
      if (!resp.ok || !data.room) {
        throw new Error(data.error || 'Could not create room.');
      }
      setActiveRoom(data.room);
      void fetchRooms();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create room.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleJoinRoom = async (rawCode: string, watchOnly = false) => {
    const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code) return;
    setErrorMsg(null);
    setBusyAction(`join:${code}`);
    try {
      const resp = await fetch(
        `/api/playables/rooms/${encodeURIComponent(code)}/join`,
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ playerId, playerName, watchOnly }),
        },
      );
      const data = (await resp.json()) as { room?: PlayableRoom; error?: string };
      if (!resp.ok || !data.room) {
        throw new Error(data.error || 'Could not join room.');
      }
      setCodeInput('');
      setActiveRoom(data.room);
      void fetchRooms();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not join room.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleMove = async (move: Record<string, unknown>) => {
    if (!activeRoom) return;
    setErrorMsg(null);
    try {
      const resp = await fetch(
        `/api/playables/rooms/${encodeURIComponent(activeRoom.code)}/move`,
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ playerId, playerName, move }),
        },
      );
      const data = (await resp.json()) as { room?: PlayableRoom; error?: string };
      if (!resp.ok || !data.room) {
        throw new Error(data.error || 'Invalid move.');
      }
      setActiveRoom(data.room);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not send move.');
    }
  };

  const handleRematch = async () => {
    if (!activeRoom) return;
    setErrorMsg(null);
    setBusyAction('rematch');
    try {
      const resp = await fetch(
        `/api/playables/rooms/${encodeURIComponent(activeRoom.code)}/rematch`,
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ playerId, playerName }),
        },
      );
      const data = (await resp.json()) as { room?: PlayableRoom; error?: string };
      if (!resp.ok || !data.room) {
        throw new Error(data.error || 'Could not request rematch.');
      }
      setActiveRoom(data.room);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Rematch failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLeaveRoom = async () => {
    if (!activeRoom) return;
    const code = activeRoom.code;
    setActiveRoom(null);
    setErrorMsg(null);
    try {
      await fetch(`/api/playables/rooms/${encodeURIComponent(code)}/leave`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ playerId, playerName }),
      });
    } catch {
      // Ignore network error on leave
    }
    void fetchRooms();
  };

  const handleCopyCode = (code: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const myPlayer = useMemo(
    () => activeRoom?.players.find((p) => p.id === playerId) || null,
    [activeRoom, playerId],
  );
  const mySeat = myPlayer?.seat ?? null;
  const isSpectator = Boolean(activeRoom && !myPlayer);
  const canMove = Boolean(
    activeRoom &&
      activeRoom.status === 'playing' &&
      mySeat !== null &&
      activeRoom.turn === mySeat,
  );

  // ==========================================================================
  // Active Match View
  // ==========================================================================
  if (activeRoom) {
    const seat1 = activeRoom.players.find((p) => p.seat === 1);
    const seat2 = activeRoom.players.find((p) => p.seat === 2);
    const winnerPlayer =
      activeRoom.winner === 1
        ? seat1
        : activeRoom.winner === 2
          ? seat2
          : null;
    const hasVotedRematch =
      mySeat !== null && activeRoom.rematchVotes.includes(mySeat);

    const statusLine =
      activeRoom.status === 'waiting'
        ? `Waiting for opponent · Share code ${activeRoom.code}`
        : activeRoom.status === 'finished'
          ? activeRoom.winner === 'draw'
            ? `Draw${activeRoom.winReason ? ` · ${activeRoom.winReason}` : ''}`
            : `${winnerPlayer?.name || `Player ${activeRoom.winner}`} wins${activeRoom.winReason ? ` · ${activeRoom.winReason}` : ''}`
          : canMove
            ? 'Your turn'
            : `${(activeRoom.turn === 1 ? seat1?.name : seat2?.name) || `Player ${activeRoom.turn}`}'s turn`;

    return (
      <div className="relative z-10 mx-auto max-w-4xl px-4 sm:px-6 pt-4 pb-28">
        <div className="rounded-2xl border border-white/[0.1] bg-[rgb(var(--vesper-surface-rgb)/0.86)] backdrop-blur-2xl p-5 sm:p-6 shadow-2xl space-y-5">
          {/* Top Match Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={handleLeaveRoom}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[#d4d0ea] hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isSpectator ? 'Lobby' : 'Leave'}</span>
              </button>
              <div className="min-w-0">
                <h1 className="font-display text-lg sm:text-xl font-bold text-white tracking-tight truncate">
                  {activeRoom.title}
                </h1>
                <p className="text-xs text-[#9e9bb8] truncate">
                  {statusLine}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isSpectator && (
                <span className="inline-flex items-center gap-1 text-xs text-[#a5a1c0] mr-1">
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Watching</span>
                </span>
              )}
              {activeRoom.spectatorCount > 0 && !isSpectator && (
                <span className="inline-flex items-center gap-1 text-xs text-[#8f8ba8] tabular-nums mr-1">
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{activeRoom.spectatorCount}</span>
                </span>
              )}
              <button
                type="button"
                onClick={() => handleCopyCode(activeRoom.code)}
                title="Copy invite code"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono font-semibold bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-white tracking-widest transition-colors cursor-pointer"
              >
                <span>{activeRoom.code}</span>
                {copiedCode ? (
                  <Check className="w-3.5 h-3.5 text-[var(--vesper-accent)]" aria-hidden="true" />
                ) : (
                  <Copy className="w-3 h-3 text-[#9e9bb8]" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-400/35 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          {/* Player Strip */}
          <div className="grid grid-cols-2 gap-3">
            {[
              { seat: 1 as const, player: seat1 },
              { seat: 2 as const, player: seat2 },
            ].map(({ seat, player }) => {
              const isTurn = activeRoom.status === 'playing' && activeRoom.turn === seat;
              const isWinner = activeRoom.winner === seat;
              const reversiScore =
                activeRoom.gameType === 'reversi'
                  ? seat === 1
                    ? (activeRoom.state as ReversiState).score.p1
                    : (activeRoom.state as ReversiState).score.p2
                  : null;
              const seatLabel =
                activeRoom.gameType === 'chess'
                  ? seat === 1
                    ? 'White'
                    : 'Black'
                  : activeRoom.gameType === 'connect4'
                    ? seat === 1
                      ? 'Red'
                      : 'Gold'
                    : activeRoom.gameType === 'reversi'
                      ? seat === 1
                        ? 'Dark'
                        : 'Light'
                      : seat === 1
                        ? 'X'
                        : 'O';

              return (
                <div
                  key={seat}
                  className={`flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border transition-colors ${
                    isWinner
                      ? 'bg-[rgb(var(--vesper-glow-rgb)/0.16)] border-[rgb(var(--vesper-glow-rgb)/0.55)]'
                      : isTurn
                        ? 'bg-white/[0.08] border-[rgb(var(--vesper-glow-rgb)/0.45)]'
                        : 'bg-white/[0.03] border-white/[0.08]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold text-[#0c0e12] shrink-0"
                      style={{
                        backgroundColor: player ? player.color : 'rgba(255,255,255,0.14)',
                      }}
                    >
                      {player ? player.name.slice(0, 1).toUpperCase() : '?'}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold text-white truncate">
                        {player ? player.name : 'Waiting...'}
                        {player?.id === playerId && (
                          <span className="text-[#8f8ba8] font-normal"> (you)</span>
                        )}
                      </p>
                      <p className="text-[11px] text-[#8f8ba8]">
                        {seatLabel}
                        {isTurn ? ' · Active' : isWinner ? ' · Winner' : ''}
                      </p>
                    </div>
                  </div>
                  {reversiScore !== null && (
                    <span className="font-display text-lg font-bold text-white tabular-nums shrink-0">
                      {reversiScore}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Interactive Board */}
          <div className="py-1">
            {activeRoom.gameType === 'connect4' && (
              <Connect4Board
                state={activeRoom.state as Connect4State}
                canMove={canMove}
                mySeat={mySeat}
                onMove={handleMove}
              />
            )}
            {activeRoom.gameType === 'reversi' && (
              <ReversiBoard
                state={activeRoom.state as ReversiState}
                canMove={canMove}
                turn={activeRoom.turn}
                onMove={handleMove}
              />
            )}
            {activeRoom.gameType === 'chess' && (
              <ChessBoard
                state={activeRoom.state as ChessState}
                canMove={canMove}
                mySeat={mySeat}
                onMove={handleMove}
              />
            )}
            {activeRoom.gameType === 'tictactoe' && (
              <TicTacToeBoard
                state={activeRoom.state as TicTacToeState}
                canMove={canMove}
                onMove={handleMove}
              />
            )}
          </div>

          {/* Post-match Rematch Bar */}
          {activeRoom.status === 'finished' && !isSpectator && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/[0.08]">
              <p className="text-xs text-[#a5a1c0]">
                {hasVotedRematch
                  ? 'Waiting for opponent to accept rematch...'
                  : 'Want another round? Seats swap automatically.'}
              </p>
              <button
                type="button"
                disabled={busyAction === 'rematch' || hasVotedRematch}
                onClick={handleRematch}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold bg-[var(--vesper-accent)] text-[#09120c] hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{hasVotedRematch ? 'Rematch Sent' : 'Rematch'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==========================================================================
  // Fern-Inspired Playables Lobby View
  // ==========================================================================
  const cleanCode = codeInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

  return (
    <div className="relative z-10 mx-auto max-w-4xl px-4 sm:px-6 pt-4 pb-28">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="rounded-3xl border border-white/[0.09] bg-[rgb(var(--vesper-surface-rgb)/0.82)] backdrop-blur-2xl p-6 sm:p-8 shadow-2xl space-y-7"
      >
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h1 className="font-display text-2xl sm:text-[28px] font-bold text-white tracking-tight">
              Playables
            </h1>
            <p className="text-xs sm:text-sm text-[#98a69d] mt-1">
              Games to play with friends in the room, or anyone in chat.
            </p>
          </div>
          <p className="text-xs text-[#88948c]">
            Playing as <span className="text-white/90 font-medium">{playerName}</span>
          </p>
        </div>

        {/* Got a code? Join bar (matching Fern screenshot) */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (cleanCode.length >= 4) void handleJoinRoom(cleanCode, false);
          }}
          className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.035] px-4 py-3"
        >
          <label
            htmlFor="playable-room-code"
            className="text-xs sm:text-sm font-medium text-white shrink-0"
          >
            Got a code?
          </label>
          <div className="flex items-center gap-2.5 flex-1">
            <input
              id="playable-room-code"
              type="text"
              value={codeInput}
              onChange={(e) =>
                setCodeInput(
                  e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6),
                )
              }
              placeholder="KTRXM"
              maxLength={6}
              autoComplete="off"
              spellCheck={false}
              className="flex-1 h-10 px-3.5 rounded-xl bg-black/25 border border-white/[0.08] text-sm font-mono tracking-[0.18em] uppercase text-white placeholder:text-white/30 focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.55)] transition-colors"
            />
            <button
              type="submit"
              disabled={cleanCode.length < 4 || Boolean(busyAction)}
              className={`px-5 h-10 rounded-full text-xs sm:text-sm font-semibold transition-all shrink-0 cursor-pointer ${
                cleanCode.length >= 4
                  ? 'bg-[var(--vesper-accent)] text-[#09120c] hover:opacity-90'
                  : 'bg-[rgb(var(--vesper-glow-rgb)/0.38)] text-[#09120c]/75 cursor-not-allowed'
              }`}
            >
              Join
            </button>
          </div>
        </form>

        {errorMsg && (
          <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {/* Live now section (matching Fern screenshot row layout) */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles
                className="w-4 h-4 text-[var(--vesper-accent)]"
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-white">Live now</h2>
              {rooms.length > 0 && (
                <span className="text-xs text-[#88948c] tabular-nums">
                  {rooms.length}
                </span>
              )}
            </div>
          </div>

          {loadingRooms ? (
            <div className="space-y-2.5">
              {[0, 1].map((i) => (
                <div
                  key={i}
                  className="h-[68px] rounded-2xl border border-white/[0.06] bg-white/[0.03] animate-pulse"
                />
              ))}
            </div>
          ) : rooms.length === 0 ? (
            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] px-5 py-6 text-center">
              <p className="text-sm font-medium text-white/90">
                No public rooms live right now
              </p>
              <p className="text-xs text-[#8f9c94] mt-1">
                Start a room below and share the 5-letter code in Chat to play with a friend.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {rooms.map((room) => {
                const isOpen = room.playerCount < room.maxPlayers && room.status === 'waiting';
                const names = room.players.map((p) => p.name).join(', ');
                return (
                  <div
                    key={room.code}
                    className="flex items-center justify-between gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.04] hover:bg-white/[0.06] px-5 py-3.5 transition-colors"
                  >
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-[15px] font-semibold text-white truncate">
                        {room.title}
                      </h3>
                      <p className="text-xs text-[#98a69d] truncate mt-0.5 tabular-nums">
                        {names}
                        <span aria-hidden="true"> · </span>
                        {room.playerCount}/{room.maxPlayers}
                        {room.spectatorCount > 0 && (
                          <>
                            <span aria-hidden="true"> · </span>
                            {room.spectatorCount} watching
                          </>
                        )}
                      </p>
                    </div>

                    {isOpen ? (
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => void handleJoinRoom(room.code, false)}
                        className="px-5 py-2 rounded-full text-xs font-semibold bg-[var(--vesper-accent)] text-[#09120c] hover:opacity-90 transition-opacity cursor-pointer shrink-0"
                      >
                        Join
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => void handleJoinRoom(room.code, true)}
                        className="px-5 py-2 rounded-full text-xs font-medium bg-transparent hover:bg-white/[0.08] border border-white/[0.2] text-white transition-colors cursor-pointer shrink-0"
                      >
                        Watch
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Start a new room section */}
        <section className="space-y-3 pt-4 border-t border-white/[0.08]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Start a room</h2>
            <button
              type="button"
              onClick={() => setIsPrivateCreate((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs text-[#98a69d] hover:text-white transition-colors cursor-pointer"
            >
              {isPrivateCreate ? (
                <>
                  <Lock className="w-3.5 h-3.5 text-[var(--vesper-accent)]" aria-hidden="true" />
                  <span>Private (code only)</span>
                </>
              ) : (
                <>
                  <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Public (listed in Live now)</span>
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {GAME_CATALOG.map((item) => {
              const isCreating = busyAction === `create:${item.id}`;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => void handleCreateRoom(item.id)}
                  className="group flex items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] hover:border-[rgb(var(--vesper-glow-rgb)/0.4)] px-4 py-3.5 text-left transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      {item.title}
                    </p>
                    <p className="text-xs text-[#8f9c94] truncate mt-0.5">
                      {item.tagline}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium bg-white/[0.08] group-hover:bg-[var(--vesper-accent)] text-white group-hover:text-[#09120c] transition-colors shrink-0">
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isCreating ? '...' : 'Host'}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </motion.div>
    </div>
  );
}
