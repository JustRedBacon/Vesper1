import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const USERNAME_REGEX = /^[a-z0-9_]{3,24}$/;
export const AVATAR_COLOR_REGEX = /^#[0-9a-fA-F]{3,8}$/;
export const AVATAR_COLORS = [
  "#a78bfa",
  "#60a5fa",
  "#34d399",
  "#f472b6",
  "#fbbf24",
  "#fb7185",
  "#22d3ee",
];

export interface ChatUserProfile {
  uid: string;
  username: string;
  displayName: string;
  avatarColor: string;
  bio: string;
  createdAt: number;
  updatedAt: number;
}

interface StoredAccount extends ChatUserProfile {
  passwordHash: string;
}

export interface ChatChannelRecord {
  id: string;
  name: string;
  description: string;
  visibility: "public" | "dm";
  memberUids: string[];
  createdBy: string;
  createdAt: number;
  lastMessageAt: number;
  lastMessageText: string;
}

export interface ChatMessageRecord {
  id: string;
  channelId: string;
  authorUid: string;
  authorUsername: string;
  authorDisplayName: string;
  authorColor: string;
  text: string;
  createdAt: number;
}

interface PersistedChatState {
  accounts: Record<string, StoredAccount>;
  channels: Record<string, ChatChannelRecord>;
  messagesByChannel: Record<string, ChatMessageRecord[]>;
}

export type ChatBroadcastEvent =
  | { type: "message:created"; channel: ChatChannelRecord; message: ChatMessageRecord }
  | { type: "message:deleted"; channelId: string; messageId: string; channel?: ChatChannelRecord }
  | { type: "channel:created"; channel: ChatChannelRecord }
  | { type: "profile:updated"; profile: ChatUserProfile }
  | { type: "presence:update"; onlineUids: string[] };

const DEFAULT_CHANNELS: Array<{ id: string; name: string; description: string }> = [
  { id: "general", name: "general", description: "Hang out and talk about anything in Vesper" },
  { id: "gaming", name: "gaming", description: "Share high scores, game tips, and Flash favorites" },
  { id: "music", name: "music", description: "Drop tracks, playlists, and listening picks" },
  { id: "lounge", name: "lounge", description: "Chill chat between classes or breaks" },
];

const IS_VERCEL = Boolean(process.env.VERCEL);
const CACHE_DIR = IS_VERCEL
  ? "/tmp/.vesper-cache"
  : path.resolve(process.cwd(), ".cache");
const CHAT_DATA_FILE = path.join(CACHE_DIR, "vesper-chat.json");

const MAX_MESSAGES_PER_CHANNEL = 200;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const getOrInitSessionSecret = (): string => {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  const secretKeyFile = path.join(CACHE_DIR, "vesper-secret.key");
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    if (fs.existsSync(secretKeyFile)) {
      const saved = fs.readFileSync(secretKeyFile, "utf8").trim();
      if (saved.length >= 16) return saved;
    }
    const seed =
      process.env.VERCEL_PROJECT_ID ||
      process.env.VERCEL_PROJECT_PRODUCTION_URL ||
      process.env.VERCEL_GIT_REPO_ID ||
      "";
    const fresh =
      IS_VERCEL && seed
        ? crypto.createHash("sha256").update(`vesper-session:${seed}`).digest("hex")
        : crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(secretKeyFile, fresh, "utf8");
    return fresh;
  } catch {
    const seed =
      process.env.VERCEL_PROJECT_ID ||
      process.env.VERCEL_PROJECT_PRODUCTION_URL ||
      "";
    if (IS_VERCEL && seed) {
      return crypto.createHash("sha256").update(`vesper-session:${seed}`).digest("hex");
    }
    return crypto.randomBytes(32).toString("hex");
  }
};

const SESSION_SECRET = getOrInitSessionSecret();

const scryptAsync = (password: string, salt: string): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });

export function normalizeUsername(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
}

function sanitizeDisplayName(raw: string | undefined, fallback: string): string {
  const cleaned = String(raw || "").trim().replace(/\s+/g, " ").slice(0, 40);
  return cleaned || fallback;
}

function sanitizeAvatarColor(raw: string | undefined): string {
  const val = String(raw || "").trim();
  return AVATAR_COLOR_REGEX.test(val) ? val : AVATAR_COLORS[0];
}

function sanitizeBio(raw: string | undefined): string {
  return String(raw || "").trim().replace(/\s+/g, " ").slice(0, 160);
}

function toPublicProfile(acc: StoredAccount): ChatUserProfile {
  return {
    uid: acc.uid,
    username: acc.username,
    displayName: acc.displayName,
    avatarColor: acc.avatarColor,
    bio: acc.bio,
    createdAt: acc.createdAt,
    updatedAt: acc.updatedAt,
  };
}

function buildInitialState(): PersistedChatState {
  const now = Date.now();
  const channels: Record<string, ChatChannelRecord> = {};
  const messagesByChannel: Record<string, ChatMessageRecord[]> = {};
  for (let i = 0; i < DEFAULT_CHANNELS.length; i++) {
    const def = DEFAULT_CHANNELS[i];
    channels[def.id] = {
      id: def.id,
      name: def.name,
      description: def.description,
      visibility: "public",
      memberUids: [],
      createdBy: "system",
      createdAt: now - (DEFAULT_CHANNELS.length - i) * 1000,
      lastMessageAt: now - (DEFAULT_CHANNELS.length - i) * 1000,
      lastMessageText: `Welcome to #${def.name}`,
    };
    messagesByChannel[def.id] = [];
  }
  return { accounts: {}, channels, messagesByChannel };
}

class ChatBackendStore {
  private state: PersistedChatState;
  private revokedTokenIds = new Map<string, number>();
  private listeners = new Set<(event: ChatBroadcastEvent) => void>();
  private onlineCounts = new Map<string, number>();
  private httpLastSeen = new Map<string, number>();
  private failedAttempts = new Map<string, { count: number; resetAt: number }>();

  constructor() {
    this.state = this.loadState();
  }

  private loadState(): PersistedChatState {
    const base = buildInitialState();
    try {
      if (fs.existsSync(CHAT_DATA_FILE)) {
        const raw = fs.readFileSync(CHAT_DATA_FILE, "utf8");
        const parsed = JSON.parse(raw) as Partial<PersistedChatState>;
        if (parsed && typeof parsed === "object") {
          if (parsed.accounts && typeof parsed.accounts === "object") {
            base.accounts = parsed.accounts;
          }
          if (parsed.channels && typeof parsed.channels === "object") {
            base.channels = { ...base.channels, ...parsed.channels };
          }
          if (parsed.messagesByChannel && typeof parsed.messagesByChannel === "object") {
            for (const [chId, list] of Object.entries(parsed.messagesByChannel)) {
              if (Array.isArray(list)) {
                base.messagesByChannel[chId] = list.slice(-MAX_MESSAGES_PER_CHANNEL);
              }
            }
          }
        }
      }
    } catch {
      // Fall back cleanly to fresh defaults
    }
    return base;
  }

  private persist() {
    try {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      const tmp = `${CHAT_DATA_FILE}.tmp.${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(this.state), "utf8");
      fs.renameSync(tmp, CHAT_DATA_FILE);
    } catch {
      // Ignore read-only filesystem edge cases
    }
  }

  subscribe(fn: (event: ChatBroadcastEvent) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit(event: ChatBroadcastEvent) {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Isolate individual listener errors
      }
    }
  }

  getOnlineUids(): string[] {
    const now = Date.now();
    const active = new Set<string>(this.onlineCounts.keys());
    for (const [uid, ts] of this.httpLastSeen.entries()) {
      if (now - ts <= 45_000) {
        active.add(uid);
      } else {
        this.httpLastSeen.delete(uid);
      }
    }
    return Array.from(active);
  }

  touchHttpPresence(uid: string) {
    this.httpLastSeen.set(uid, Date.now());
  }

  markOnline(uid: string) {
    this.onlineCounts.set(uid, (this.onlineCounts.get(uid) || 0) + 1);
    this.emit({ type: "presence:update", onlineUids: this.getOnlineUids() });
  }

  markOffline(uid: string) {
    const cur = this.onlineCounts.get(uid) || 0;
    if (cur <= 1) {
      this.onlineCounts.delete(uid);
    } else {
      this.onlineCounts.set(uid, cur - 1);
    }
    this.emit({ type: "presence:update", onlineUids: this.getOnlineUids() });
  }

  private issueToken(account: StoredAccount): string {
    const payload = Buffer.from(
      JSON.stringify({
        uid: account.uid,
        username: account.username,
        displayName: account.displayName,
        avatarColor: account.avatarColor,
        jti: crypto.randomBytes(12).toString("hex"),
        iat: Date.now(),
        exp: Date.now() + SESSION_TTL_MS,
      }),
      "utf8",
    ).toString("base64url");
    const sig = crypto
      .createHmac("sha256", SESSION_SECRET)
      .update(payload)
      .digest("base64url");
    return `${payload}.${sig}`;
  }

  verifyToken(token: string | undefined | null): ChatUserProfile | null {
    if (!token || typeof token !== "string") return null;
    const dotIdx = token.indexOf(".");
    if (dotIdx <= 0) return null;
    const payloadB64 = token.slice(0, dotIdx);
    const sigB64 = token.slice(dotIdx + 1);
    if (!payloadB64 || !sigB64) return null;

    const expectedSig = crypto
      .createHmac("sha256", SESSION_SECRET)
      .update(payloadB64)
      .digest();
    let providedSig: Buffer;
    try {
      providedSig = Buffer.from(sigB64, "base64url");
    } catch {
      return null;
    }
    if (
      providedSig.length !== expectedSig.length ||
      !crypto.timingSafeEqual(providedSig, expectedSig)
    ) {
      return null;
    }

    let decoded: {
      uid?: string;
      username?: string;
      displayName?: string;
      avatarColor?: string;
      jti?: string;
      exp?: number;
    };
    try {
      decoded = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    } catch {
      return null;
    }
    if (
      !decoded ||
      typeof decoded.uid !== "string" ||
      typeof decoded.exp !== "number" ||
      decoded.exp <= Date.now()
    ) {
      return null;
    }
    if (decoded.jti && this.revokedTokenIds.has(decoded.jti)) {
      return null;
    }
    let account = this.state.accounts[decoded.uid];
    if (!account) {
      // Serverless cold-start recovery: rehydrate verified signed profile claims
      const cleanUser = normalizeUsername(decoded.username || "");
      if (!USERNAME_REGEX.test(cleanUser)) return null;
      const now = Date.now();
      account = {
        uid: decoded.uid,
        username: cleanUser,
        displayName: sanitizeDisplayName(decoded.displayName, cleanUser),
        avatarColor: sanitizeAvatarColor(decoded.avatarColor),
        bio: "",
        passwordHash: `locked:${crypto.randomBytes(32).toString("hex")}`,
        createdAt: now,
        updatedAt: now,
      };
      this.state.accounts[decoded.uid] = account;
      this.persist();
    }
    this.touchHttpPresence(account.uid);
    return toPublicProfile(account);
  }

  revokeToken(token: string | undefined | null) {
    if (!token || typeof token !== "string") return;
    const dotIdx = token.indexOf(".");
    if (dotIdx <= 0) return;
    try {
      const decoded = JSON.parse(
        Buffer.from(token.slice(0, dotIdx), "base64url").toString("utf8"),
      ) as { jti?: string; exp?: number };
      if (decoded.jti && typeof decoded.exp === "number") {
        const now = Date.now();
        for (const [k, exp] of this.revokedTokenIds.entries()) {
          if (exp <= now) this.revokedTokenIds.delete(k);
        }
        this.revokedTokenIds.set(decoded.jti, decoded.exp);
      }
    } catch {
      // Ignore malformed token
    }
  }

  async signup(input: {
    username: string;
    password: string;
    displayName?: string;
    avatarColor?: string;
    bio?: string;
  }): Promise<{ token: string; profile: ChatUserProfile }> {
    const username = normalizeUsername(input.username);
    if (!USERNAME_REGEX.test(username)) {
      throw new ChatServiceError(
        400,
        "Username must be 3–24 characters using lowercase letters, numbers, or underscores.",
      );
    }
    const password = typeof input.password === "string" ? input.password : "";
    if (password.length < 6 || password.length > 128) {
      throw new ChatServiceError(400, "Password must be between 6 and 128 characters long.");
    }

    const existing = Object.values(this.state.accounts).find(
      (acc) => acc.username === username,
    );
    if (existing) {
      throw new ChatServiceError(
        409,
        "That @username is already taken. Try signing in or pick a different username.",
      );
    }

    const salt = crypto.randomBytes(16).toString("hex");
    const derived = await scryptAsync(password, salt);
    const now = Date.now();
    const uid = `u_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;

    const account: StoredAccount = {
      uid,
      username,
      displayName: sanitizeDisplayName(input.displayName, username),
      avatarColor: sanitizeAvatarColor(input.avatarColor),
      bio: sanitizeBio(input.bio),
      passwordHash: `scrypt:${salt}:${derived.toString("hex")}`,
      createdAt: now,
      updatedAt: now,
    };

    this.state.accounts[uid] = account;
    this.persist();

    const profile = toPublicProfile(account);
    this.emit({ type: "profile:updated", profile });
    return { token: this.issueToken(account), profile };
  }

  async signin(input: {
    username: string;
    password: string;
    rateKey?: string;
  }): Promise<{ token: string; profile: ChatUserProfile }> {
    const rateKey = `${input.rateKey || "global"}:${normalizeUsername(input.username)}`;
    const now = Date.now();
    const attempt = this.failedAttempts.get(rateKey);
    if (attempt && attempt.resetAt > now && attempt.count >= 12) {
      throw new ChatServiceError(
        429,
        "Too many sign-in attempts. Please wait a minute and try again.",
      );
    }

    const username = normalizeUsername(input.username);
    const password = typeof input.password === "string" ? input.password : "";
    if (!USERNAME_REGEX.test(username) || password.length < 6 || password.length > 128) {
      throw new ChatServiceError(401, "Incorrect username or password.");
    }

    const account = Object.values(this.state.accounts).find(
      (acc) => acc.username === username,
    );
    if (!account) {
      // Perform dummy scrypt work to keep response timing uniform
      await scryptAsync(password, "00000000000000000000000000000000");
      this.recordFailure(rateKey, now);
      throw new ChatServiceError(401, "Incorrect username or password.");
    }

    const parts = account.passwordHash.split(":");
    if (parts.length !== 3 || parts[0] !== "scrypt") {
      this.recordFailure(rateKey, now);
      throw new ChatServiceError(401, "Incorrect username or password.");
    }
    const [, salt, storedHex] = parts;
    const derived = await scryptAsync(password, salt);
    const storedBuf = Buffer.from(storedHex, "hex");
    if (
      derived.length !== storedBuf.length ||
      !crypto.timingSafeEqual(derived, storedBuf)
    ) {
      this.recordFailure(rateKey, now);
      throw new ChatServiceError(401, "Incorrect username or password.");
    }

    this.failedAttempts.delete(rateKey);
    return { token: this.issueToken(account), profile: toPublicProfile(account) };
  }

  private recordFailure(rateKey: string, now: number) {
    const existing = this.failedAttempts.get(rateKey);
    if (!existing || existing.resetAt <= now) {
      this.failedAttempts.set(rateKey, { count: 1, resetAt: now + 60_000 });
    } else {
      existing.count++;
    }
  }

  updateProfile(
    uid: string,
    input: { displayName?: string; avatarColor?: string; bio?: string },
  ): ChatUserProfile {
    const account = this.state.accounts[uid];
    if (!account) {
      throw new ChatServiceError(404, "Account not found.");
    }
    const nextDisplay = sanitizeDisplayName(input.displayName, account.displayName);
    if (!nextDisplay) {
      throw new ChatServiceError(400, "Display name is required.");
    }
    account.displayName = nextDisplay;
    if (input.avatarColor) {
      account.avatarColor = sanitizeAvatarColor(input.avatarColor);
    }
    if (typeof input.bio === "string") {
      account.bio = sanitizeBio(input.bio);
    }
    account.updatedAt = Date.now();
    this.persist();

    const profile = toPublicProfile(account);
    this.emit({ type: "profile:updated", profile });
    return profile;
  }

  canAccessChannel(channel: ChatChannelRecord, uid: string): boolean {
    if (channel.visibility === "public") return true;
    return Array.isArray(channel.memberUids) && channel.memberUids.includes(uid);
  }

  getAuthorizedChannels(uid: string): ChatChannelRecord[] {
    return Object.values(this.state.channels)
      .filter((ch) => this.canAccessChannel(ch, uid))
      .sort((a, b) => {
        if (a.visibility !== b.visibility) return a.visibility === "public" ? -1 : 1;
        const aDef = DEFAULT_CHANNELS.findIndex((c) => c.id === a.id);
        const bDef = DEFAULT_CHANNELS.findIndex((c) => c.id === b.id);
        if (aDef !== -1 && bDef !== -1) return aDef - bDef;
        if (aDef !== -1) return -1;
        if (bDef !== -1) return 1;
        return b.lastMessageAt - a.lastMessageAt;
      });
  }

  getProfiles(): ChatUserProfile[] {
    return Object.values(this.state.accounts)
      .map(toPublicProfile)
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  getMessagesForChannel(channelId: string, uid: string): ChatMessageRecord[] {
    const channel = this.state.channels[channelId];
    if (!channel || !this.canAccessChannel(channel, uid)) {
      throw new ChatServiceError(403, "You do not have access to this channel.");
    }
    return [...(this.state.messagesByChannel[channelId] || [])];
  }

  getFullStateForUser(uid: string, activeChannelId?: string) {
    const channels = this.getAuthorizedChannels(uid);
    const profiles = this.getProfiles();
    const targetId =
      activeChannelId && channels.some((c) => c.id === activeChannelId)
        ? activeChannelId
        : channels[0]?.id || "general";
    const messages = this.state.messagesByChannel[targetId] || [];
    return {
      channels,
      profiles,
      activeChannelId: targetId,
      messages,
      onlineUids: this.getOnlineUids(),
    };
  }

  createPublicChannel(
    uid: string,
    input: { name: string; description?: string },
  ): ChatChannelRecord {
    const cleanName = String(input.name || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32);
    if (cleanName.length < 2) {
      throw new ChatServiceError(400, "Channel name must be at least 2 characters.");
    }
    const existing = this.state.channels[cleanName];
    if (existing) {
      return existing;
    }

    const now = Date.now();
    const channel: ChatChannelRecord = {
      id: cleanName,
      name: cleanName,
      description:
        String(input.description || "").trim().slice(0, 140) ||
        `Community room #${cleanName}`,
      visibility: "public",
      memberUids: [],
      createdBy: uid,
      createdAt: now,
      lastMessageAt: now,
      lastMessageText: `Created #${cleanName}`,
    };
    this.state.channels[cleanName] = channel;
    this.state.messagesByChannel[cleanName] = [];
    this.persist();

    this.emit({ type: "channel:created", channel });
    return channel;
  }

  openOrCreateDm(uid: string, targetUid: string): ChatChannelRecord {
    if (!targetUid || targetUid === uid) {
      throw new ChatServiceError(400, "Select another player to direct message.");
    }
    const self = this.state.accounts[uid];
    const target = this.state.accounts[targetUid];
    if (!self || !target) {
      throw new ChatServiceError(404, "Target account not found.");
    }

    const [u1, u2] = [uid, targetUid].sort();
    const dmId = `dm_${u1}_${u2}`;
    const existing = this.state.channels[dmId];
    if (existing) {
      return existing;
    }

    const now = Date.now();
    const channel: ChatChannelRecord = {
      id: dmId,
      name: `${self.displayName} & ${target.displayName}`.slice(0, 48),
      description: "Direct Message",
      visibility: "dm",
      memberUids: [u1, u2],
      createdBy: uid,
      createdAt: now,
      lastMessageAt: now,
      lastMessageText: "Started a direct message",
    };
    this.state.channels[dmId] = channel;
    this.state.messagesByChannel[dmId] = [];
    this.persist();

    this.emit({ type: "channel:created", channel });
    return channel;
  }

  sendMessage(
    uid: string,
    channelId: string,
    rawText: string,
  ): { channel: ChatChannelRecord; message: ChatMessageRecord } {
    const account = this.state.accounts[uid];
    if (!account) {
      throw new ChatServiceError(401, "Sign in required to send messages.");
    }
    const channel = this.state.channels[channelId];
    if (!channel || !this.canAccessChannel(channel, uid)) {
      throw new ChatServiceError(403, "You do not have access to this channel.");
    }
    const text = String(rawText || "").trim().slice(0, 800);
    if (!text) {
      throw new ChatServiceError(400, "Message cannot be empty.");
    }

    const now = Date.now();
    const message: ChatMessageRecord = {
      id: `m_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
      channelId,
      authorUid: account.uid,
      authorUsername: account.username,
      authorDisplayName: account.displayName,
      authorColor: account.avatarColor,
      text,
      createdAt: now,
    };

    const list = this.state.messagesByChannel[channelId] || [];
    list.push(message);
    if (list.length > MAX_MESSAGES_PER_CHANNEL) {
      this.state.messagesByChannel[channelId] = list.slice(-MAX_MESSAGES_PER_CHANNEL);
    } else {
      this.state.messagesByChannel[channelId] = list;
    }

    channel.lastMessageAt = now;
    channel.lastMessageText = text.slice(0, 140);
    this.persist();

    this.emit({ type: "message:created", channel, message });
    return { channel, message };
  }

  deleteMessage(uid: string, channelId: string, messageId: string): boolean {
    const channel = this.state.channels[channelId];
    if (!channel || !this.canAccessChannel(channel, uid)) {
      throw new ChatServiceError(403, "You do not have access to this channel.");
    }
    const list = this.state.messagesByChannel[channelId] || [];
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx === -1) {
      return false;
    }
    if (list[idx].authorUid !== uid) {
      throw new ChatServiceError(403, "You can only delete your own messages.");
    }

    list.splice(idx, 1);
    const last = list[list.length - 1];
    channel.lastMessageText = last ? last.text.slice(0, 140) : `#${channel.name}`;
    this.persist();

    this.emit({
      type: "message:deleted",
      channelId,
      messageId,
      channel,
    });
    return true;
  }
}

export class ChatServiceError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const chatStore = new ChatBackendStore();
