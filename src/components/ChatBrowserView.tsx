import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { FirebaseErrorBoundary, useVesperAuth } from '../lib/AuthContext';
import {
  AVATAR_COLORS,
  db,
  handleFirestoreError,
  normalizeUsername,
  OperationType,
  saveUserProfile,
  USERNAME_REGEX,
  type ChatChannel,
  type ChatMessage,
  type UserProfile,
} from '../lib/firebase';

interface ChatBrowserViewProps {
  lowEnd?: boolean;
}

const DEFAULT_CHANNELS: { id: string; name: string; description: string }[] = [
  { id: 'general', name: 'general', description: 'Hang out and talk about anything in Vesper' },
  { id: 'gaming', name: 'gaming', description: 'Share high scores, game tips, and Flash favorites' },
  { id: 'music', name: 'music', description: 'Drop tracks, playlists, and listening picks' },
  { id: 'lounge', name: 'lounge', description: 'Chill chat between classes or breaks' },
];

function formatMessageTime(ts?: { toDate?: () => Date } | null): string {
  if (!ts?.toDate) return 'now';
  const d = ts.toDate();
  const hours = d.getHours();
  const mins = String(d.getMinutes()).padStart(2, '0');
  const h12 = hours % 12 || 12;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  return `${h12}:${mins} ${suffix}`;
}

function getMillis(ts?: { toMillis?: () => number } | null): number {
  return ts?.toMillis ? ts.toMillis() : Date.now();
}

function InlineProfileSetup({
  userUid,
  defaultDisplayName,
  defaultUsername,
  onSignOut,
}: {
  userUid: string;
  defaultDisplayName: string;
  defaultUsername: string;
  onSignOut: () => Promise<void>;
}) {
  const [username, setUsername] = useState(defaultUsername);
  const [displayName, setDisplayName] = useState(defaultDisplayName);
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[0]);
  const [bio, setBio] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeUsername(username);
    if (!USERNAME_REGEX.test(clean)) {
      setError('Username must be 3–24 characters using lowercase letters, numbers, or underscores.');
      return;
    }
    if (!displayName.trim()) {
      setError('Display name is required.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await saveUserProfile(
        userUid,
        {
          username: clean,
          displayName: displayName.trim(),
          avatarColor,
          bio: bio.trim(),
        },
        true,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create Vesper account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative z-10 mx-auto max-w-lg px-4 pt-6 pb-28">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
        className="rounded-2xl border border-white/[0.13] bg-[rgb(var(--vesper-surface-rgb)/0.88)] backdrop-blur-2xl p-6 shadow-2xl"
      >
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-[rgb(var(--vesper-glow-rgb)/0.18)] border border-[rgb(var(--vesper-glow-rgb)/0.35)] flex items-center justify-center shrink-0">
            <MessageSquare className="w-5 h-5 text-[var(--vesper-accent)]" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-white">
              Complete Your Vesper Account
            </h1>
            <p className="text-xs text-[#a5a1c0]">
              Choose your @username before joining rooms or messaging friends.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="chat-setup-username" className="block text-xs font-medium text-[#d4d0ea]">
              Username Handle
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-[#8480a1]">
                @
              </span>
              <input
                id="chat-setup-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase())}
                maxLength={24}
                required
                className="w-full h-10 pl-8 pr-3.5 rounded-xl bg-white/[0.06] border border-white/[0.14] text-sm text-white focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.6)]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="chat-setup-name" className="block text-xs font-medium text-[#d4d0ea]">
              Display Name
            </label>
            <input
              id="chat-setup-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={40}
              required
              className="w-full h-10 px-3.5 rounded-xl bg-white/[0.06] border border-white/[0.14] text-sm text-white focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.6)]"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#d4d0ea]">Badge Color</span>
            <div className="flex items-center gap-2">
              {AVATAR_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setAvatarColor(hex)}
                  aria-label={`Select color ${hex}`}
                  className={`w-7 h-7 rounded-full transition-transform cursor-pointer ${
                    avatarColor === hex
                      ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#171525]'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="chat-setup-bio" className="block text-xs font-medium text-[#d4d0ea]">
              Status Bio (optional)
            </label>
            <input
              id="chat-setup-bio"
              type="text"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Playing Slope..."
              maxLength={160}
              className="w-full h-10 px-3.5 rounded-xl bg-white/[0.06] border border-white/[0.14] text-sm text-white placeholder:text-[#7e7a9a] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.6)]"
            />
          </div>

          {error && (
            <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-400/25 rounded-xl px-3.5 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="px-3.5 h-10 rounded-xl text-xs font-medium text-[#cbc7e3] hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] cursor-pointer"
            >
              Switch Google Account
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 h-10 rounded-xl bg-white text-[#141220] hover:bg-violet-100 disabled:opacity-60 text-xs font-semibold cursor-pointer"
            >
              {submitting ? 'Creating...' : 'Enter Vesper Chat'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

function ChatBrowserInner({ lowEnd = false }: ChatBrowserViewProps) {
  const {
    user,
    profile,
    authReady,
    profileLoading,
    openAccountModal,
    signOut,
  } = useVesperAuth();

  const [publicChannels, setPublicChannels] = useState<ChatChannel[]>([]);
  const [dmChannels, setDmChannels] = useState<ChatChannel[]>([]);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string>('general');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sidebarTab, setSidebarTab] = useState<'rooms' | 'people'>('rooms');
  const [peopleQuery, setPeopleQuery] = useState('');
  const [newRoomOpen, setNewRoomOpen] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomDesc, setNewRoomDesc] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);

  const seededRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Subscribe to public channels, user's DMs, and member directory once signed in with profile
  useEffect(() => {
    if (!authReady || !user || !profile) return;

    const pubQuery = query(
      collection(db, 'channels'),
      where('visibility', '==', 'public'),
    );
    const unsubPub = onSnapshot(
      pubQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as ChatChannel), id: d.id }))
          .sort((a, b) => {
            const aIdx = DEFAULT_CHANNELS.findIndex((c) => c.id === a.id);
            const bIdx = DEFAULT_CHANNELS.findIndex((c) => c.id === b.id);
            if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
            if (aIdx !== -1) return -1;
            if (bIdx !== -1) return 1;
            return getMillis(b.lastMessageAt) - getMillis(a.lastMessageAt);
          });
        setPublicChannels(list);

        if (!seededRef.current) {
          seededRef.current = true;
          const existingIds = new Set(list.map((c) => c.id));
          void Promise.all(
            DEFAULT_CHANNELS.filter((c) => !existingIds.has(c.id)).map(async (def) => {
              const ref = doc(db, 'channels', def.id);
              const existing = await getDoc(ref);
              if (!existing.exists()) {
                await setDoc(ref, {
                  id: def.id,
                  name: def.name,
                  description: def.description,
                  visibility: 'public',
                  memberUids: [],
                  createdBy: user.uid,
                  createdAt: serverTimestamp(),
                  lastMessageAt: serverTimestamp(),
                  lastMessageText: `Welcome to #${def.name}`,
                });
              }
            }),
          ).catch(() => {});
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'channels'),
    );

    const dmQuery = query(
      collection(db, 'channels'),
      where('memberUids', 'array-contains', user.uid),
    );
    const unsubDm = onSnapshot(
      dmQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as ChatChannel), id: d.id }))
          .filter((c) => c.visibility === 'dm')
          .sort((a, b) => getMillis(b.lastMessageAt) - getMillis(a.lastMessageAt));
        setDmChannels(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'channels'),
    );

    const profilesQuery = query(
      collection(db, 'profiles'),
      where('uid', '>=', ''),
      limit(120),
    );
    const unsubProfiles = onSnapshot(
      profilesQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as UserProfile)
          .sort((a, b) => a.displayName.localeCompare(b.displayName));
        setProfiles(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'profiles'),
    );

    return () => {
      unsubPub();
      unsubDm();
      unsubProfiles();
    };
  }, [authReady, user, profile]);

  const allChannels = useMemo(
    () => [...publicChannels, ...dmChannels],
    [publicChannels, dmChannels],
  );

  const activeChannel = useMemo(
    () =>
      allChannels.find((c) => c.id === activeChannelId) ||
      publicChannels[0] ||
      null,
    [allChannels, publicChannels, activeChannelId],
  );

  const profilesByUid = useMemo(
    () => new Map(profiles.map((p) => [p.uid, p])),
    [profiles],
  );

  // Subscribe to messages of the currently selected channel
  useEffect(() => {
    if (!authReady || !user || !profile || !activeChannel) {
      setMessages([]);
      return;
    }

    setMessagesLoading(true);
    const msgPath = `channels/${activeChannel.id}/messages`;
    const msgQuery =
      activeChannel.visibility === 'public'
        ? query(
            collection(db, 'channels', activeChannel.id, 'messages'),
            where('channelVisibility', '==', 'public'),
            limit(150),
          )
        : query(
            collection(db, 'channels', activeChannel.id, 'messages'),
            where('allowedUids', 'array-contains', user.uid),
            limit(150),
          );

    const unsub = onSnapshot(
      msgQuery,
      (snap) => {
        const sorted = snap.docs
          .map((d) => ({ ...(d.data() as ChatMessage), id: d.id }))
          .sort((a, b) => getMillis(a.createdAt) - getMillis(b.createdAt));
        setMessages(sorted);
        setMessagesLoading(false);
      },
      (err) => {
        setMessagesLoading(false);
        handleFirestoreError(err, OperationType.LIST, msgPath);
      },
    );

    return unsub;
  }, [authReady, user, profile, activeChannel?.id, activeChannel?.visibility]);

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
    const otherUid = channel.memberUids.find((uid) => uid !== user?.uid);
    const other = otherUid ? profilesByUid.get(otherUid) || null : null;
    return {
      title: other ? other.displayName : channel.name,
      subtitle: other ? `@${other.username}` : 'Direct Message',
      otherProfile: other,
    };
  };

  const handleOpenOrCreateDm = async (other: UserProfile) => {
    if (!user || !profile || other.uid === user.uid) return;
    const [u1, u2] = [user.uid, other.uid].sort();
    const dmId = `dm_${u1}_${u2}`;
    const existing = dmChannels.find((c) => c.id === dmId);
    if (existing) {
      setActiveChannelId(dmId);
      setSidebarTab('rooms');
      return;
    }
    try {
      const ref = doc(db, 'channels', dmId);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          id: dmId,
          name: `${profile.displayName} & ${other.displayName}`.slice(0, 48),
          description: 'Direct Message',
          visibility: 'dm',
          memberUids: [u1, u2],
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          lastMessageAt: serverTimestamp(),
          lastMessageText: 'Started a direct message',
        });
      }
      setActiveChannelId(dmId);
      setSidebarTab('rooms');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `channels/${dmId}`);
    }
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !profile) return;
    const cleanName = newRoomName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);
    if (cleanName.length < 2) return;

    setCreatingRoom(true);
    try {
      const ref = doc(db, 'channels', cleanName);
      const existing = await getDoc(ref);
      if (!existing.exists()) {
        await setDoc(ref, {
          id: cleanName,
          name: cleanName,
          description: newRoomDesc.trim().slice(0, 140) || `Community room #${cleanName}`,
          visibility: 'public',
          memberUids: [],
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          lastMessageAt: serverTimestamp(),
          lastMessageText: `Created #${cleanName}`,
        });
      }
      setActiveChannelId(cleanName);
      setNewRoomName('');
      setNewRoomDesc('');
      setNewRoomOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `channels/${cleanName}`);
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !profile || !activeChannel || sending) return;
    const text = draft.trim();
    if (!text) return;

    setSending(true);
    setSendError(null);
    const channelPath = `channels/${activeChannel.id}`;
    try {
      const batch = writeBatch(db);
      const msgRef = doc(collection(db, 'channels', activeChannel.id, 'messages'));
      batch.set(msgRef, {
        channelId: activeChannel.id,
        channelVisibility: activeChannel.visibility,
        allowedUids: activeChannel.visibility === 'dm' ? activeChannel.memberUids : [],
        authorUid: user.uid,
        authorUsername: profile.username,
        authorDisplayName: profile.displayName,
        authorColor: profile.avatarColor,
        text: text.slice(0, 800),
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'channels', activeChannel.id), {
        lastMessageAt: serverTimestamp(),
        lastMessageText: text.slice(0, 140),
      });
      await batch.commit();
      setDraft('');
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Unable to send message.');
      handleFirestoreError(err, OperationType.WRITE, `${channelPath}/messages`);
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!activeChannel) return;
    const path = `channels/${activeChannel.id}/messages/${msgId}`;
    try {
      await deleteDoc(doc(db, 'channels', activeChannel.id, 'messages', msgId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const filteredProfiles = useMemo(() => {
    const q = peopleQuery.trim().toLowerCase();
    return profiles
      .filter((p) => p.uid !== user?.uid)
      .filter((p) => {
        if (!q) return true;
        return (
          p.displayName.toLowerCase().includes(q) ||
          p.username.toLowerCase().includes(q)
        );
      });
  }, [profiles, peopleQuery, user?.uid]);

  if (!authReady || profileLoading) {
    return (
      <div className="relative z-10 flex items-center justify-center min-h-[65vh] px-4">
        <div className="flex items-center gap-2.5 text-sm text-[#cbc7e3]">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--vesper-accent)]" aria-hidden="true" />
          <span>Loading Vesper Chat...</span>
        </div>
      </div>
    );
  }

  // Gate 1: User must sign in to an account before chatting
  if (!user) {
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
            Make a Vesper account with your @username to join public rooms and direct-message other players in real time.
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

  // Gate 2: Signed-in Google user must create their Vesper @username profile first
  if (!profile) {
    const seedDisplay = (user.displayName || 'Player').trim().slice(0, 40);
    const seedHandle = normalizeUsername(
      user.displayName || user.email?.split('@')[0] || 'player',
    );
    return (
      <InlineProfileSetup
        userUid={user.uid}
        defaultDisplayName={seedDisplay}
        defaultUsername={
          seedHandle.length >= 3 ? seedHandle : `player_${user.uid.slice(0, 4).toLowerCase()}`
        }
        onSignOut={signOut}
      />
    );
  }

  const activeInfo = activeChannel ? getChannelDisplay(activeChannel) : null;

  return (
    <div className="relative z-10 mx-auto max-w-[1220px] px-3 sm:px-6 pt-1 pb-24 flex flex-col h-[calc(100dvh-64px)]">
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
                          <span
                            className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-[#100f1a] shrink-0"
                            style={{ backgroundColor: badgeColor }}
                          >
                            {info.title.slice(0, 2).toUpperCase()}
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
                  filteredProfiles.map((member) => (
                    <button
                      key={member.uid}
                      type="button"
                      onClick={() => void handleOpenOrCreateDm(member)}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.07] text-left transition-colors cursor-pointer"
                    >
                      <span
                        className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold text-[#100f1a] shrink-0"
                        style={{ backgroundColor: member.avatarColor }}
                      >
                        {member.displayName.slice(0, 2).toUpperCase()}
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
                  ))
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
            <span className="text-xs text-[#9e9bb8] tabular-nums shrink-0">
              {profiles.length} {profiles.length === 1 ? 'member' : 'members'}
            </span>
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
                const isOwn = msg.authorUid === user.uid;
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
    <FirebaseErrorBoundary fallbackTitle="Vesper Chat Connection Error">
      <ChatBrowserInner {...props} />
    </FirebaseErrorBoundary>
  );
}
