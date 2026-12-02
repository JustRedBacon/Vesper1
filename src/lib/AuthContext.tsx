import React, {
  Component,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  auth,
  db,
  ensurePrivateAccountRecord,
  formatFirebaseAuthError,
  handleFirestoreError,
  OperationType,
  signInWithUsernamePassword,
  signOutAccount,
  signUpWithUsernamePassword,
  type FormattedAuthError,
  type UserProfile,
} from './firebase';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  profileLoading: boolean;
  authError: FormattedAuthError | null;
  clearAuthError: () => void;
  accountModalOpen: boolean;
  openAccountModal: () => void;
  closeAccountModal: () => void;
  signInWithPassword: (username: string, password: string) => Promise<void>;
  createAccount: (input: {
    username: string;
    password: string;
    displayName?: string;
    avatarColor?: string;
    bio?: string;
  }) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export class FirebaseErrorBoundary extends Component<
  { children: ReactNode; fallbackTitle?: string },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Database request failed' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Vesper Firebase ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-2xl border border-rose-400/30 bg-[rgb(var(--vesper-surface-rgb)/0.88)] p-6 text-center max-w-md mx-auto my-8">
          <h2 className="font-display text-base font-semibold text-white mb-1">
            {this.props.fallbackTitle || 'Unable to sync account data'}
          </h2>
          <p className="text-xs text-[#cbc7e3] mb-4 break-words">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="px-4 py-2 rounded-xl text-xs font-medium bg-white/[0.14] hover:bg-white/[0.22] text-white cursor-pointer"
          >
            Try Again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [authError, setAuthError] = useState<FormattedAuthError | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setAuthError(null);
      } else {
        setProfile(null);
        setProfileLoading(false);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    setProfileLoading(true);
    void ensurePrivateAccountRecord(user).catch(() => {});

    const profilePath = `profiles/${user.uid}`;
    const unsub = onSnapshot(
      doc(db, 'profiles', user.uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
        } else {
          setProfile(null);
        }
        setProfileLoading(false);
      },
      (err) => {
        setProfileLoading(false);
        handleFirestoreError(err, OperationType.GET, profilePath);
      },
    );

    return unsub;
  }, [authReady, user]);

  const signInWithPassword = useCallback(async (username: string, password: string) => {
    setAuthError(null);
    try {
      await signInWithUsernamePassword(username, password);
    } catch (err) {
      const formatted = formatFirebaseAuthError(err);
      setAuthError(formatted);
      throw err;
    }
  }, []);

  const createAccount = useCallback(
    async (input: {
      username: string;
      password: string;
      displayName?: string;
      avatarColor?: string;
      bio?: string;
    }) => {
      setAuthError(null);
      try {
        await signUpWithUsernamePassword(input);
      } catch (err) {
        const formatted = formatFirebaseAuthError(err);
        setAuthError(formatted);
        throw err;
      }
    },
    [],
  );

  const signOut = useCallback(async () => {
    await signOutAccount();
    setProfile(null);
    setAuthError(null);
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);
  const openAccountModal = useCallback(() => setAccountModalOpen(true), []);
  const closeAccountModal = useCallback(() => setAccountModalOpen(false), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        profileLoading,
        authError,
        clearAuthError,
        accountModalOpen,
        openAccountModal,
        closeAccountModal,
        signInWithPassword,
        createAccount,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useVesperAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useVesperAuth must be used inside AuthProvider');
  }
  return ctx;
}
