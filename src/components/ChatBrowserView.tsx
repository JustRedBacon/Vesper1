import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowUp,
  Hash,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  Search,
  Settings2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useVesperAuth, WorkspaceErrorBoundary } from '../lib/AuthContext';
import {
  createPublicChatChannel,
  deleteChatMessage,
  fetchChannelMessages,
  fetchChatState,
  openDirectMessageChannel,
  sendChatMessage,
  type ChatChannel,
  type ChatMessage,
  type ChatSocketEvent,
  type UserProfile,
} from '../lib/chatClient';

interface ChatBrowserViewProps {
  lowEnd?: boolean;
}

function formatMessageTime(ts?: number): string {
  if (!ts) return 'now';
  const d = new Date(ts);
  const hours = d.getHours();
  const mins = String(d.getMinutes()).padStart(2, '0');
  const h12 = hours % 12 || 12;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  return `${h12}:${mins} ${suffix}`;
}

function ChatBrowserInner({ lowEnd = false }: ChatBrowserViewProps) {
  const { token, profile, authReady, openAccountModal } = useVesperAuth();

  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [onlineUids, setOnlineUids] = useState<string[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string>('general');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [initialLoading, setInitialLoading] = useState(false);
  const [messagesLoading, setMessagesLoading] = useState(false);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [sidebarTab, setSidebarTab] = useState<'rooms' | 'people'>('rooms');
  const [peopleQuery, setPeopleQuery] = useState('');
  const [newRoomOpen, setNewRoomOpen] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomDesc, setNewRoomDesc] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);

  const activeChannelIdRef = useRef(activeChannelId);
  activeChannelIdRef.current = activeChannelId;
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const syncFullState = useCallback(
    async (channelOverride?: string) => {
      if (!token) return;
      const targetChannel = channelOverride || activeChannelIdRef.current;
      const state = await fetchChatState(token, targetChannel);
      setSyncError(null);
      setChannels(state.channels);
      setProfiles(state.profiles);
      setOnlineUids(state.onlineUids);
      setMessages((prev) => {
        if (channelOverride && channelOverride !== activeChannelIdRef.current) {
          return state.messages;
        }
        const byId = new Map<string, ChatMessage>();
        for (const m of state.messages) byId.set(m.id, m);
        // Keep any message we just sent in the last 10s if serverless instance lagged
        const now = Date.now();
        for (const m of prev) {
          if (
            m.channelId === targetChannel &&
            !byId.has(m.id) &&
            now - (m.createdAt || 0) < 10_000
          ) {
            byId.set(m.id, m);
          }
        }
        return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
      });
      if (state.activeChannelId && !channelOverride) {
        setActiveChannelId((prev) =>
          state.channels.some((c) => c.id === prev) ? prev : state.activeChannelId,
        );
      }
    },
    [token],
  );

  // Initial chat sync + WebSocket connection with automatic reconnect and serverless fallback
  useEffect(() => {
    if (!authReady || !token || !profile) {
      setChannels([]);
      setProfiles([]);
      setOnlineUids([]);
      setMessages([]);
      setWsConnected(false);
      return;
    }

    let cancelled = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let pollTimer: number | null = null;
    let retryDelay = 1200;

    setInitialLoading(true);
    setSyncError(null);
    void syncFullState()
      .catch((err) => {
        if (!cancelled) {
          setSyncError(
            err instanceof Error
              ? err.message
              : 'Unable to load chat rooms. Tap Retry or sign in again.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setInitialLoading(false);
      });

    const stopPolling = () => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const startFallbackPolling = () => {
      if (pollTimer !== null) return;
      pollTimer = window.setInterval(() => {
        if (!cancelled && !document.hidden) {
          void syncFullState().catch(() => {});
        }
      }, 3000);
    };

    const connectSocket = () => {
      if (cancelled || document.hidden) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${proto}//${window.location.host}/ws/chat`);
      ws = socket;

      socket.addEventListener('open', () => {
        socket.send(JSON.stringify({ type: 'auth', token }));
      });

      socket.addEventListener('message', (ev) => {
        let evt: ChatSocketEvent;
        try {
          evt = JSON.parse(String(ev.data)) as ChatSocketEvent;
        } catch {
          return;
        }

        if (evt.type === 'auth:ok') {
          setWsConnected(true);
          stopPolling();
          retryDelay = 1200;
          setOnlineUids(evt.onlineUids || []);
          void syncFullState().catch(() => {});
          if (pingTimer !== null) window.clearInterval(pingTimer);
          pingTimer = window.setInterval(() => {
            if (!document.hidden && socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: 'ping' }));
            }
          }, 25000);
          return;
        }

        if (evt.type === 'presence:update') {
          setOnlineUids(evt.onlineUids);
          return;
        }

        if (evt.type === 'profile:updated') {
          setProfiles((prev) => {
            const exists = prev.some((p) => p.uid === evt.profile.uid);
            const next = exists
              ? prev.map((p) => (p.uid === evt.profile.uid ? evt.profile : p))
              : [...prev, evt.profile];
            return next.sort((a, b) => a.displayName.localeCompare(b.displayName));
          });
          return;
        }

        if (evt.type === 'channel:created') {
          setChannels((prev) => {
            if (prev.some((c) => c.id === evt.channel.id)) return prev;
            return [...prev, evt.channel];
          });
          return;
        }

        if (evt.type === 'message:created') {
          setChannels((prev) => {
            const exists = prev.some((c) => c.id === evt.channel.id);
            if (!exists) return [...prev, evt.channel];
            return prev.map((c) => (c.id === evt.channel.id ? evt.channel : c));
          });
          if (evt.message.channelId === activeChannelIdRef.current) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === evt.message.id)) return prev;
              return [...prev, evt.message];
            });
          }
          return;
        }

        if (evt.type === 'message:deleted') {
          if (evt.channel) {
            setChannels((prev) =>
              prev.map((c) => (c.id === evt.channel!.id ? evt.channel! : c)),
            );
          }
          if (evt.channelId === activeChannelIdRef.current) {
            setMessages((prev) => prev.filter((m) => m.id !== evt.messageId));
          }
        }
      });

      socket.addEventListener('close', () => {
        setWsConnected(false);
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (cancelled) return;
        startFallbackPolling();
        reconnectTimer = window.setTimeout(() => {
          retryDelay = Math.min(retryDelay * 1.6, 12000);
          connectSocket();
        }, retryDelay);
      });

      socket.addEventListener('error', () => {
        try {
          socket.close();
        } catch {
          // Ignore close error
        }
      });
    };

    let wsEnabled = true;

    const onVisibilityChange = () => {
      if (cancelled || document.hidden) return;
      void syncFullState().catch(() => {});
      if (wsEnabled && (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING)) {
        retryDelay = 1200;
        connectSocket();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    void (async () => {
      try {
        const infoResp = await fetch('/api/proxy/info');
        const info = (await infoResp.json()) as { chatWsAvailable?: boolean };
        if (cancelled) return;
        if (info.chatWsAvailable === false) {
          wsEnabled = false;
          startFallbackPolling();
          return;
        }
      } catch {
        // Attempt WebSocket connection by default
      }
      connectSocket();
    })();

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      stopPolling();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (pingTimer !== null) window.clearInterval(pingTimer);
      if (ws) {
        try {
          ws.close();
        } catch {
          // Ignore
        }
      }
    };
  }, [authReady, token, profile, syncFullState]);

  const publicChannels = useMemo(
    () => channels.filter((c) => c.visibility === 'public'),
    [channels],
  );
  const dmChannels = useMemo(
    () =>
      channels
        .filter((c) => c.visibility === 'dm')
        .sort((a, b) => b.lastMessageAt - a.lastMessageAt),
    [channels],
  );

  const activeChannel = useMemo(
    () =>
      channels.find((c) => c.id === activeChannelId) ||
      publicChannels[0] ||
      null,
    [channels, publicChannels, activeChannelId],
  );

  const profilesByUid = useMemo(
    () => new Map(profiles.map((p) => [p.uid, p])),
    [profiles],
  );
  const onlineSet = useMemo(() => new Set(onlineUids), [onlineUids]);

  // Fetch messages when switching channels
  useEffect(() => {
    if (!token || !profile || !activeChannel?.id) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setMessagesLoading(true);
    void fetchChannelMessages(token, activeChannel.id)
      .then((res) => {
        if (!cancelled) setMessages(res.messages);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setMessagesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, profile, activeChannel?.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: lowEnd ? 'auto' : 'smooth' });
  }, [messages.length, activeChannel?.id, lowEnd]);

  const getChannelDisplay = (channel: ChatChannel) => {
    if (channel.visibility === 'public') {
      return {
        title: `#${channel.name}`,
        subtitle: channel.description || 'Public channel',
        otherProfile: null as UserProfile | null,
      };
    }
    const otherUid = channel.memberUids.find((uid) => uid !== profile?.uid);
    const other = otherUid ? profilesByUid.get(otherUid) || null : null;
    return {
      title: other ? other.displayName : channel.name,
      subtitle: other ? `@${other.username}` : 'Direct Message',
      otherProfile: other,
    };
  };

  const handleOpenOrCreateDm = async (other: UserProfile) => {
    if (!token || !profile || other.uid === profile.uid) return;
    try {
      const { channel } = await openDirectMessageChannel(token, other.uid);
      setChannels((prev) =>
        prev.some((c) => c.id === channel.id) ? prev : [...prev, channel],
      );
      setActiveChannelId(channel.id);
      setSidebarTab('rooms');
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Unable to open direct message.');
    }
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !profile || creatingRoom) return;
    setCreatingRoom(true);
    try {
      const { channel } = await createPublicChatChannel(
        token,
        newRoomName,
        newRoomDesc.trim() || undefined,
      );
      setChannels((prev) =>
        prev.some((c) => c.id === channel.id) ? prev : [...prev, channel],
      );
      setActiveChannelId(channel.id);
      setNewRoomName('');
      setNewRoomDesc('');
      setNewRoomOpen(false);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Unable to create channel.');
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !profile || !activeChannel || sending) return;
    const text = draft.trim();
    if (!text) return;

    setSending(true);
    setSendError(null);
    try {
      const { channel, message } = await sendChatMessage(token, activeChannel.id, text);
      setDraft('');
      setChannels((prev) =>
        prev.map((c) => (c.id === channel.id ? channel : c)),
      );
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return [...prev, message];
      });
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!token || !activeChannel) return;
    try {
      await deleteChatMessage(token, activeChannel.id, msgId);
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Unable to delete message.');
    }
  };

  const filteredProfiles = useMemo(() => {
    const q = peopleQuery.trim().toLowerCase();
    return profiles
      .filter((p) => p.uid !== profile?.uid)
      .filter((p) => {
        if (!q) return true;
        return (
          p.displayName.toLowerCase().includes(q) ||
          p.username.toLowerCase().includes(q)
        );
      });
  }, [profiles, peopleQuery, profile?.uid]);

  if (!authReady || initialLoading) {
    return (
      <div className="relative z-10 flex items-center justify-center min-h-[65vh] px-4">
        <div className="flex items-center gap-2.5 text-sm text-[#cbc7e3]">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--vesper-accent)]" aria-hidden="true" />
          <span>Loading Vesper Chat...</span>
        </div>
      </div>
    );
  }

  if (!token || !profile) {
    return (
      <div className="relative z-10 flex items-center justify-center min-h-[calc(100vh-140px)] px-4 pb-28">
        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-md rounded-2xl border border-white/[0.13] bg-[rgb(var(--vesper-surface-rgb)/0.88)] backdrop-blur-2xl p-7 text-center shadow-2xl"
        >
          <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-[rgb(var(--vesper-glow-rgb)/0.18)] border border-[rgb(var(--vesper-glow-rgb)/0.35)] flex items-center justify-center">
            <Lock className="w-6 h-6 text-[var(--vesper-accent)]" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-bold text-white tracking-tight mb-2">
            Account Required for Chat
          </h1>
          <p className="text-xs sm:text-sm text-[#a5a1c0] leading-relaxed mb-6">
            Make a Vesper account with a username and password to join public rooms and direct-message other players in real time.
          </p>
          <button
            type="button"
            onClick={openAccountModal}
            className="w-full h-11 rounded-xl bg-white text-[#141220] hover:bg-violet-100 font-semibold text-sm transition-colors cursor-pointer shadow-lg"
          >
            Sign In / Create Account
          </button>
        </motion.div>
      </div>
    );
  }

  const activeInfo = activeChannel ? getChannelDisplay(activeChannel) : null;

  return (
    <div className="relative z-10 mx-auto max-w-[1220px] px-3 sm:px-6 pt-1 pb-24 flex flex-col h-[calc(100dvh-64px)]">
      {syncError && (
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-400/30 bg-rose-950/50 px-3.5 py-2 text-xs text-rose-100 backdrop-blur-xl">
          <span>{syncError}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSyncError(null);
                void syncFullState().catch((err) =>
                  setSyncError(err instanceof Error ? err.message : 'Retry failed.'),
                );
              }}
              className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-medium cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={openAccountModal}
              className="px-2.5 py-1 rounded-lg bg-white text-[#141220] hover:bg-rose-100 font-semibold cursor-pointer"
            >
              Account
            </button>
          </div>
        </div>
      )}
      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[270px_1fr] rounded-2xl border border-white/[0.11] bg-[rgb(var(--vesper-surface-rgb)/0.82)] backdrop-blur-2xl overflow-hidden shadow-2xl">
        {/* Left Channels & Users Sidebar */}
        <aside className="flex flex-col min-h-0 border-b md:border-b-0 md:border-r border-white/[0.09] bg-black/15 max-h-[230px] md:max-h-none">
          <div className="p-3 border-b border-white/[0.08] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.05] border border-white/[0.08] flex-1">
              <button
                type="button"
                onClick={() => setSidebarTab('rooms')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  sidebarTab === 'rooms'
                    ? 'bg-white/[0.14] text-white'
                    : 'text-[#a5a1c0] hover:text-white'
                }`}
              >
                <Hash className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Channels</span>
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('people')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  sidebarTab === 'people'
                    ? 'bg-white/[0.14] text-white'
                    : 'text-[#a5a1c0] hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                <span>People</span>
              </button>
            </div>

            {sidebarTab === 'rooms' && (
              <button
                type="button"
                onClick={() => setNewRoomOpen((v) => !v)}
                aria-label="Create new channel"
                title="New channel"
                className="w-8 h-8 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] flex items-center justify-center text-[#cbc7e3] hover:text-white cursor-pointer shrink-0"
              >
                {newRoomOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>

          {newRoomOpen && sidebarTab === 'rooms' && (
            <form
              onSubmit={handleCreateChannel}
              className="p-3 border-b border-white/[0.08] bg-white/[0.03] space-y-2"
            >
              <input
                type="text"
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                placeholder="channel-name"
                maxLength={32}
                required
                className="w-full h-8 px-2.5 rounded-lg bg-white/[0.06] border border-white/[0.14] text-xs text-white placeholder:text-[#8480a1] focus:outline-none focus:border-white/30"
              />
              <input
                type="text"
                value={newRoomDesc}
                onChange={(e) => setNewRoomDesc(e.target.value)}
                placeholder="Topic (optional)"
                maxLength={100}
                className="w-full h-8 px-2.5 rounded-lg bg-white/[0.06] border border-white/[0.12] text-xs text-white placeholder:text-[#8480a1] focus:outline-none focus:border-white/30"
              />
              <button
                type="submit"
                disabled={creatingRoom}
                className="w-full h-8 rounded-lg bg-white text-[#141220] text-xs font-semibold hover:bg-violet-100 cursor-pointer"
              >
                {creatingRoom ? 'Creating...' : 'Create Room'}
              </button>
            </form>
          )}

          <div className="flex-1 overflow-y-auto p-2 space-y-4">
            {sidebarTab === 'rooms' ? (
              <>
                <div className="space-y-0.5">
                  <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#8f8aad]">
                    Public Rooms
                  </p>
                  {publicChannels.map((ch) => {
                    const active = activeChannel?.id === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => setActiveChannelId(ch.id)}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-white/[0.13] text-white'
                            : 'text-[#b8b4d4] hover:bg-white/[0.06] hover:text-white'
                        }`}
                      >
                        <Hash className="w-4 h-4 text-[var(--vesper-accent)] shrink-0" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold truncate">{ch.name}</p>
                          {ch.lastMessageText && (
                            <p className="text-[11px] text-[#8f8aad] truncate">
                              {ch.lastMessageText}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {dmChannels.length > 0 && (
                  <div className="space-y-0.5">
                    <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#8f8aad]">
                      Direct Messages
                    </p>
                    {dmChannels.map((ch) => {
                      const info = getChannelDisplay(ch);
                      const active = activeChannel?.id === ch.id;
                      const badgeColor = info.otherProfile?.avatarColor || '#a78bfa';
                      const isOtherOnline =
                        info.otherProfile ? onlineSet.has(info.otherProfile.uid) : false;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => setActiveChannelId(ch.id)}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-white/[0.13] text-white'
                              : 'text-[#b8b4d4] hover:bg-white/[0.06] hover:text-white'
                          }`}
                        >
                          <span className="relative shrink-0">
                            <span
                              className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-[#100f1a]"
                              style={{ backgroundColor: badgeColor }}
                            >
                              {info.title.slice(0, 2).toUpperCase()}
                            </span>
                            {isOtherOnline && (
                              <span
                                className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#131120]"
                                aria-label="Online"
                              />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold truncate">{info.title}</p>
                            <p className="text-[11px] text-[#8f8aad] truncate">
                              {ch.lastMessageText || info.subtitle}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-2">
                <div className="relative px-1">
                  <Search className="w-3.5 h-3.5 text-[#8f8aad] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={peopleQuery}
                    onChange={(e) => setPeopleQuery(e.target.value)}
                    placeholder="Find @username..."
                    className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-white/[0.06] border border-white/[0.1] text-xs text-white placeholder:text-[#8480a1] focus:outline-none focus:border-white/25"
                  />
                </div>
                {filteredProfiles.length === 0 ? (
                  <p className="px-3 py-4 text-xs text-[#8f8aad] text-center">
                    No other Vesper accounts found yet.
                  </p>
                ) : (
                  filteredProfiles.map((member) => {
                    const isOnline = onlineSet.has(member.uid);
                    return (
                      <button
                        key={member.uid}
                        type="button"
                        onClick={() => void handleOpenOrCreateDm(member)}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.07] text-left transition-colors cursor-pointer"
                      >
                        <span className="relative shrink-0">
                          <span
                            className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold text-[#100f1a]"
                            style={{ backgroundColor: member.avatarColor }}
                          >
                            {member.displayName.slice(0, 2).toUpperCase()}
                          </span>
                          {isOnline && (
                            <span
                              className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#131120]"
                              aria-label="Online"
                            />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-white truncate">
                            {member.displayName}
                          </p>
                          <p className="text-[11px] text-[#9e9bb8] truncate">
                            @{member.username}
                            {member.bio ? ` · ${member.bio}` : ''}
                          </p>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Signed-in user account footer */}
          <div className="p-2.5 border-t border-white/[0.08] bg-black/20 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-[#100f1a] shrink-0"
                style={{ backgroundColor: profile.avatarColor }}
              >
                {profile.displayName.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">
                  {profile.displayName}
                </p>
                <p className="text-[11px] text-[#9e9bb8] truncate">
                  @{profile.username}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={openAccountModal}
              aria-label="Edit Vesper account"
              title="Account settings"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[#b4b0cd] hover:text-white hover:bg-white/[0.1] cursor-pointer shrink-0"
            >
              <Settings2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </aside>

        {/* Main Message Stream */}
        <section className="flex flex-col min-h-0">
          {/* Active Room Header */}
          <div className="px-4 sm:px-5 py-3 border-b border-white/[0.08] flex items-center justify-between gap-3 bg-white/[0.02]">
            <div className="min-w-0">
              <h1 className="font-display text-sm sm:text-base font-bold text-white truncate">
                {activeInfo ? activeInfo.title : 'Vesper Chat'}
              </h1>
              <p className="text-xs text-[#9e9bb8] truncate">
                {activeInfo
                  ? activeInfo.subtitle
                  : 'Select a room or start a direct message'}
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0 text-xs text-[#9e9bb8] tabular-nums">
              {wsConnected && (
                <span className="inline-flex items-center gap-1 text-emerald-300/90">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span>Live</span>
                </span>
              )}
              <span>
                {profiles.length} {profiles.length === 1 ? 'member' : 'members'}
              </span>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-3">
            {messagesLoading ? (
              <div className="h-full flex items-center justify-center text-xs text-[#9e9bb8] gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--vesper-accent)]" />
                <span>Syncing messages...</span>
              </div>
            ) : messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-8">
                <MessageSquare className="w-7 h-7 text-[var(--vesper-accent)] opacity-80 mb-2" />
                <p className="font-display text-sm font-semibold text-white">
                  No messages here yet
                </p>
                <p className="text-xs text-[#9e9bb8] mt-1">
                  Say hello as @{profile.username} to start the conversation.
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isOwn = msg.authorUid === profile.uid;
                return (
                  <div
                    key={msg.id}
                    className="group flex items-start gap-3 rounded-xl px-2.5 py-2 hover:bg-white/[0.035] transition-colors"
                  >
                    <div
                      className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-[#100f1a] shrink-0 mt-0.5"
                      style={{ backgroundColor: msg.authorColor || '#a78bfa' }}
                    >
                      {(msg.authorDisplayName || 'U').slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-white">
                          {msg.authorDisplayName}
                        </span>
                        <span className="text-[11px] text-[#9e9bb8]">
                          @{msg.authorUsername}
                        </span>
                        <span className="text-[11px] text-[#7c7898] tabular-nums">
                          {formatMessageTime(msg.createdAt)}
                        </span>
                      </div>
                      <p className="text-sm text-[#e6e3f5] leading-relaxed whitespace-pre-wrap break-words mt-0.5">
                        {msg.text}
                      </p>
                    </div>
                    {isOwn && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteMessage(msg.id)}
                        aria-label="Delete message"
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 w-7 h-7 rounded-lg flex items-center justify-center text-[#9e9bb8] hover:text-rose-300 hover:bg-rose-500/15 transition-opacity cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Message Composer */}
          <form
            onSubmit={handleSendMessage}
            className="p-3 sm:p-4 border-t border-white/[0.08] bg-black/15"
          >
            {sendError && (
              <p className="text-xs text-rose-300 mb-2">{sendError}</p>
            )}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={800}
                disabled={!activeChannel || sending}
                placeholder={
                  activeInfo
                    ? `Message ${activeInfo.title} as @${profile.username}...`
                    : 'Select a channel...'
                }
                aria-label="Chat message"
                className="flex-1 h-11 px-4 rounded-xl bg-white/[0.06] border border-white/[0.12] text-sm text-white placeholder:text-[#8f8aad] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.55)]"
              />
              <button
                type="submit"
                disabled={!activeChannel || sending || !draft.trim()}
                aria-label="Send message"
                className="h-11 px-4 rounded-xl bg-[rgb(var(--vesper-glow-rgb)/0.3)] hover:bg-[rgb(var(--vesper-glow-rgb)/0.45)] disabled:opacity-45 disabled:pointer-events-none border border-[rgb(var(--vesper-glow-rgb)/0.45)] text-white flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer shrink-0"
              >
                <ArrowUp className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}

export function ChatBrowserView(props: ChatBrowserViewProps) {
  return (
    <WorkspaceErrorBoundary fallbackTitle="Vesper Chat Connection Error">
      <ChatBrowserInner {...props} />
    </WorkspaceErrorBoundary>
  );
}
