import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
void setPersistence(auth, browserLocalPersistence).catch(() => {});

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_AUTH_PROVIDERS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;
const SYNTHETIC_EMAIL_DOMAIN = 'users.vesper.app';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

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
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ChatChannel {
  id: string;
  name: string;
  description: string;
  visibility: 'public' | 'dm';
  memberUids: string[];
  createdBy: string;
  createdAt?: Timestamp | null;
  lastMessageAt?: Timestamp | null;
  lastMessageText: string;
}

export interface ChatMessage {
  id: string;
  channelId: string;
  channelVisibility: 'public' | 'dm';
  allowedUids: string[];
  authorUid: string;
  authorUsername: string;
  authorDisplayName: string;
  authorColor: string;
  text: string;
  createdAt?: Timestamp | null;
}

export function getFirebaseAuthErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    return String((error as { code?: unknown }).code || '');
  }
  const msg = error instanceof Error ? error.message : String(error || '');
  const match = msg.match(/\((auth\/[a-z0-9-]+)\)/i);
  return match ? match[1] : '';
}

export interface FormattedAuthError {
  code: string;
  message: string;
  needsProviderSetup?: boolean;
}

export function formatFirebaseAuthError(error: unknown): FormattedAuthError {
  const code = getFirebaseAuthErrorCode(error);
  const raw = error instanceof Error ? error.message : String(error || '');

  if (
    code === 'auth/operation-not-allowed' ||
    raw.includes('CONFIGURATION_NOT_FOUND') ||
    raw.includes('PASSWORD_LOGIN_DISABLED')
  ) {
    return {
      code: code || 'auth/operation-not-allowed',
      needsProviderSetup: true,
      message:
        'Enable the Email/Password sign-in provider in your Firebase Console under Authentication → Sign-in method.',
    };
  }

  switch (code) {
    case 'auth/email-already-in-use':
      return {
        code,
        message: 'That @username is already taken. Try signing in or pick a different username.',
      };
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return {
        code,
        message: 'Incorrect username or password.',
      };
    case 'auth/weak-password':
      return {
        code,
        message: 'Password must be at least 6 characters long.',
      };
    case 'auth/invalid-email':
      return {
        code,
        message: 'Username must be 3–24 characters using only lowercase letters, numbers, or underscores.',
      };
    case 'auth/too-many-requests':
      return {
        code,
        message: 'Too many sign-in attempts. Please wait a moment and try again.',
      };
    case 'auth/network-request-failed':
      return {
        code,
        message: 'Network error contacting authentication server. Check your connection and try again.',
      };
    default:
      return {
        code,
        message: raw || 'Unable to authenticate with Firebase.',
      };
  }
}

export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
}

function usernameToAuthEmail(rawUsername: string): string {
  const clean = normalizeUsername(rawUsername);
  if (!USERNAME_REGEX.test(clean)) {
    throw new Error(
      'Username must be 3–24 characters using only lowercase letters, numbers, or underscores.',
    );
  }
  return `${clean}@${SYNTHETIC_EMAIL_DOMAIN}`;
}

export async function signInWithUsernamePassword(
  rawUsername: string,
  password: string,
) {
  const email = usernameToAuthEmail(rawUsername);
  if (!password || password.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }
  return signInWithEmailAndPassword(auth, email, password);
}

export async function signUpWithUsernamePassword(input: {
  username: string;
  password: string;
  displayName?: string;
  avatarColor?: string;
  bio?: string;
}) {
  const cleanUsername = normalizeUsername(input.username);
  const email = usernameToAuthEmail(cleanUsername);
  if (!input.password || input.password.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }

  const displayName = (input.displayName || cleanUsername).trim().slice(0, 40) || cleanUsername;
  const avatarColor =
    input.avatarColor && AVATAR_COLOR_REGEX.test(input.avatarColor)
      ? input.avatarColor
      : AVATAR_COLORS[0];
  const bio = (input.bio || '').trim().slice(0, 160);

  const cred = await createUserWithEmailAndPassword(auth, email, input.password);
  await updateProfile(cred.user, { displayName }).catch(() => {});
  await ensurePrivateAccountRecord(cred.user);
  await saveUserProfile(
    cred.user.uid,
    {
      username: cleanUsername,
      displayName,
      avatarColor,
      bio,
    },
    true,
  );
  return cred.user;
}

export async function signOutAccount() {
  return signOut(auth);
}

export async function ensurePrivateAccountRecord(user: User) {
  const email = (user.email || '').trim().slice(0, 160);
  const path = `users/${user.uid}/private/account`;
  try {
    await setDoc(doc(db, 'users', user.uid, 'private', 'account'), {
      uid: user.uid,
      email,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveUserProfile(
  uid: string,
  input: {
    username: string;
    displayName: string;
    avatarColor: string;
    bio: string;
  },
  isNew: boolean,
) {
  const username = normalizeUsername(input.username);
  if (!USERNAME_REGEX.test(username)) {
    throw new Error(
      'Username must be 3–24 characters using only lowercase letters, numbers, or underscores.',
    );
  }
  const displayName = input.displayName.trim().slice(0, 40);
  if (!displayName) {
    throw new Error('Display name is required.');
  }
  const avatarColor = AVATAR_COLOR_REGEX.test(input.avatarColor)
    ? input.avatarColor
    : AVATAR_COLORS[0];
  const bio = input.bio.trim().slice(0, 160);
  const path = `profiles/${uid}`;

  try {
    if (isNew) {
      await setDoc(doc(db, 'profiles', uid), {
        uid,
        username,
        displayName,
        avatarColor,
        bio,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'profiles', uid), {
        username,
        displayName,
        avatarColor,
        bio,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      path,
    );
  }
}
