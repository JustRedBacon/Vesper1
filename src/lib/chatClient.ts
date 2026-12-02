export const USERNAME_REGEX = /^[a-z0-9_]{3,24}$/;
export const AVATAR_COLOR_REGEX = /^#[0-9a-fA-F]{3,8}$/;
export const AVATAR_COLORS = [
  '#a78bfa',
  '#60a5fa',
  '#34d399',
  '#f472b6',
  '#fbbf24',
  '#fb7185',
  '#22d3ee',
];

export interface UserProfile {
  uid: string;
  username: string;
  displayName: string;
  avatarColor: string;
  bio: string;
  createdAt: number;
  updatedAt: number;
}

export interface ChatChannel {
  id: string;
  name: string;
  description: string;
  visibility: 'public' | 'dm';
  memberUids: string[];
  createdBy: string;
  createdAt: number;
  lastMessageAt: number;
  lastMessageText: string;
}

export interface ChatMessage {
  id: string;
  channelId: string;
  authorUid: string;
  authorUsername: string;
  authorDisplayName: string;
  authorColor: string;
  text: string;
  createdAt: number;
}

export interface ChatStateResponse {
  channels: ChatChannel[];
  profiles: UserProfile[];
  activeChannelId: string;
  messages: ChatMessage[];
  onlineUids: string[];
}

export type ChatSocketEvent =
  | { type: 'auth:ok'; profile: UserProfile; onlineUids: string[] }
  | { type: 'pong' }
  | { type: 'error'; message: string }
  | { type: 'message:created'; channel: ChatChannel; message: ChatMessage }
  | { type: 'message:deleted'; channelId: string; messageId: string; channel?: ChatChannel }
  | { type: 'channel:created'; channel: ChatChannel }
  | { type: 'profile:updated'; profile: UserProfile }
  | { type: 'presence:update'; onlineUids: string[] };

export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
}

async function apiJson<T>(
  url: string,
  options: {
    method?: 'GET' | 'POST' | 'DELETE';
    token?: string | null;
    body?: unknown;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const resp = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await resp.json().catch(() => ({}))) as { error?: string } & T;
  if (!resp.ok) {
    throw new Error(data.error || `Request failed (${resp.status})`);
  }
  return data;
}

export async function signUpVesperAccount(input: {
  username: string;
  password: string;
  displayName?: string;
  avatarColor?: string;
  bio?: string;
}): Promise<{ token: string; profile: UserProfile }> {
  return apiJson('/api/auth/signup', {
    method: 'POST',
    body: input,
  });
}

export async function signInVesperAccount(
  username: string,
  password: string,
): Promise<{ token: string; profile: UserProfile }> {
  return apiJson('/api/auth/signin', {
    method: 'POST',
    body: { username, password },
  });
}

export async function updateVesperProfile(
  token: string,
  input: { displayName: string; avatarColor: string; bio: string },
): Promise<{ profile: UserProfile }> {
  return apiJson('/api/auth/profile', {
    method: 'POST',
    token,
    body: input,
  });
}

export async function signOutVesperAccount(token: string | null): Promise<void> {
  if (!token) return;
  await apiJson('/api/auth/signout', {
    method: 'POST',
    token,
  }).catch(() => {});
}

export async function fetchChatState(
  token: string,
  channelId?: string,
): Promise<ChatStateResponse> {
  const qs = channelId ? `?channelId=${encodeURIComponent(channelId)}` : '';
  return apiJson(`/api/chat/state${qs}`, { token });
}

export async function fetchChannelMessages(
  token: string,
  channelId: string,
): Promise<{ channelId: string; messages: ChatMessage[] }> {
  return apiJson(`/api/chat/channels/${encodeURIComponent(channelId)}/messages`, {
    token,
  });
}

export async function createPublicChatChannel(
  token: string,
  name: string,
  description?: string,
): Promise<{ channel: ChatChannel }> {
  return apiJson('/api/chat/channels', {
    method: 'POST',
    token,
    body: { name, description },
  });
}

export async function openDirectMessageChannel(
  token: string,
  targetUid: string,
): Promise<{ channel: ChatChannel }> {
  return apiJson('/api/chat/dm', {
    method: 'POST',
    token,
    body: { targetUid },
  });
}

export async function sendChatMessage(
  token: string,
  channelId: string,
  text: string,
): Promise<{ channel: ChatChannel; message: ChatMessage }> {
  return apiJson(`/api/chat/channels/${encodeURIComponent(channelId)}/messages`, {
    method: 'POST',
    token,
    body: { text },
  });
}

export async function deleteChatMessage(
  token: string,
  channelId: string,
  messageId: string,
): Promise<{ deleted: boolean }> {
  return apiJson(
    `/api/chat/channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(messageId)}`,
    {
      method: 'DELETE',
      token,
    },
  );
}
