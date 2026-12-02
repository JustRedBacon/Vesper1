import React, {
  Component,
  createContext,
  useCallback,
  useContext,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import {
  signInVesperAccount,
  signOutVesperAccount,
  signUpVesperAccount,
  updateVesperProfile,
  type UserProfile,
} from './chatClient';

interface AuthContextValue {
  token: string | null;
  profile: UserProfile | null;
  authReady: boolean;
  authError: string | null;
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
  saveProfile: (input: {
    displayName: string;
    avatarColor: string;
    bio: string;
  }) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export class WorkspaceErrorBoundary extends Component<
  { children: ReactNode; fallbackTitle?: string },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Workspace request failed' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Vesper ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-2xl border border-rose-400/30 bg-[rgb(var(--vesper-surface-rgb)/0.88)] p-6 text-center max-w-md mx-auto my-8">
          <h2 className="font-display text-base font-semibold text-white mb-1">
            {this.props.fallbackTitle || 'Something went wrong'}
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
  // Keep session Bearer token strictly in memory (never in localStorage or sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  const signInWithPassword = useCallback(async (username: string, password: string) => {
    setAuthError(null);
    try {
      const res = await signInVesperAccount(username, password);
      setToken(res.token);
      setProfile(res.profile);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in.';
      setAuthError(msg);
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
        const res = await signUpVesperAccount(input);
        setToken(res.token);
        setProfile(res.profile);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to create account.';
        setAuthError(msg);
        throw err;
      }
    },
    [],
  );

  const saveProfile = useCallback(
    async (input: { displayName: string; avatarColor: string; bio: string }) => {
      if (!token) {
        throw new Error('Sign in required.');
      }
      const res = await updateVesperProfile(token, input);
      setProfile(res.profile);
    },
    [token],
  );

  const signOut = useCallback(async () => {
    const curToken = token;
    setToken(null);
    setProfile(null);
    setAuthError(null);
    await signOutVesperAccount(curToken);
  }, [token]);

  const clearAuthError = useCallback(() => setAuthError(null), []);
  const openAccountModal = useCallback(() => setAccountModalOpen(true), []);
  const closeAccountModal = useCallback(() => setAccountModalOpen(false), []);

  return (
    <AuthContext.Provider
      value={{
        token,
        profile,
        authReady: true,
        authError,
        clearAuthError,
        accountModalOpen,
        openAccountModal,
        closeAccountModal,
        signInWithPassword,
        createAccount,
        saveProfile,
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
