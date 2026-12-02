import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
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

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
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

export function normalizeUsername(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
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
