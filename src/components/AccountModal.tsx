import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  X,
} from 'lucide-react';
import {
  AVATAR_COLORS,
  FIREBASE_AUTH_PROVIDERS_URL,
  formatFirebaseAuthError,
  normalizeUsername,
  saveUserProfile,
  USERNAME_REGEX,
  type FormattedAuthError,
} from '../lib/firebase';
import { useVesperAuth } from '../lib/AuthContext';

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
  onProfileReady?: () => void;
}

export function AccountModal({ open, onClose, onProfileReady }: AccountModalProps) {
  const {
    user,
    profile,
    authError,
    clearAuthError,
    signInWithPassword,
    createAccount,
    signOut,
  } = useVesperAuth();

  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[0]);
  const [bio, setBio] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formattedAuthErr, setFormattedAuthErr] = useState<FormattedAuthError | null>(null);

  useEffect(() => {
    if (!open) return;
    if (profile) {
      setUsername(profile.username);
      setDisplayName(profile.displayName);
      setAvatarColor(profile.avatarColor || AVATAR_COLORS[0]);
      setBio(profile.bio || '');
    } else if (user) {
      const seedName = (user.displayName || 'Player').trim().slice(0, 40);
      const seedHandle = normalizeUsername(
        user.displayName || user.email?.split('@')[0] || 'player',
      );
      setDisplayName(seedName);
      setUsername(
        seedHandle.length >= 3
          ? seedHandle
          : `player_${user.uid.slice(0, 4).toLowerCase()}`,
      );
      setAvatarColor(AVATAR_COLORS[0]);
      setBio('');
    } else {
      setPassword('');
    }
    setShowPassword(false);
    setError(null);
    setFormattedAuthErr(authError);
  }, [open, profile, user, authError]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanHandle = normalizeUsername(username);
    if (!USERNAME_REGEX.test(cleanHandle)) {
      setError(
        'Username must be 3–24 characters using only lowercase letters, numbers, or underscores.',
      );
      return;
    }
    if (!password || password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setFormattedAuthErr(null);
    clearAuthError();
    try {
      if (authMode === 'signin') {
        await signInWithPassword(cleanHandle, password);
        onProfileReady?.();
        onClose();
      } else {
        await createAccount({
          username: cleanHandle,
          password,
          displayName: displayName.trim() || cleanHandle,
          avatarColor,
          bio: bio.trim(),
        });
        onProfileReady?.();
        onClose();
      }
    } catch (err) {
      const parsed = formatFirebaseAuthError(err);
      setFormattedAuthErr(parsed);
      setError(parsed.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const cleanHandle = normalizeUsername(username);
    if (!USERNAME_REGEX.test(cleanHandle)) {
      setError(
        'Username must be 3–24 characters (lowercase letters, numbers, or underscores).',
      );
      return;
    }
    if (!displayName.trim()) {
      setError('Please enter a display name.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await saveUserProfile(
        user.uid,
        {
          username: cleanHandle,
          displayName: displayName.trim(),
          avatarColor,
          bio: bio.trim(),
        },
        !profile,
      );
      onProfileReady?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save Vesper account.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeSignInError = formattedAuthErr || authError;
  const activeErrorMessage = error || activeSignInError?.message || null;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Vesper V2 Account"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-[#0b0a14]/75 backdrop-blur-md"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-md rounded-2xl border border-white/[0.14] bg-[rgb(var(--vesper-surface-rgb)/0.97)] backdrop-blur-2xl p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <h2 className="font-display text-xl font-bold text-white tracking-tight">
                  {!user
                    ? authMode === 'signin'
                      ? 'Sign In to Vesper'
                      : 'Create Vesper Account'
                    : profile
                      ? 'Your Vesper Account'
                      : 'Finish Creating Account'}
                </h2>
                <p className="text-xs text-[#a5a1c0] mt-1">
                  {!user
                    ? 'Enter your username and password to access Vesper Chat.'
                    : profile
                      ? `Signed in as @${profile.username}`
                      : 'Pick your public username and avatar badge for Vesper Chat.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close account dialog"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#9e9bb8] hover:text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {!user ? (
              <form onSubmit={handleAuthSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-white/[0.05] border border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('signin');
                      setError(null);
                      setFormattedAuthErr(null);
                      clearAuthError();
                    }}
                    className={`h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      authMode === 'signin'
                        ? 'bg-white/[0.16] text-white shadow-sm'
                        : 'text-[#a5a1c0] hover:text-white'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('signup');
                      setError(null);
                      setFormattedAuthErr(null);
                      clearAuthError();
                    }}
                    className={`h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      authMode === 'signup'
                        ? 'bg-white/[0.16] text-white shadow-sm'
                        : 'text-[#a5a1c0] hover:text-white'
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="auth-username" className="block text-xs font-medium text-[#d4d0ea]">
                    Username
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-[#8480a1]">
                      @
                    </span>
                    <input
                      id="auth-username"
                      type="text"
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value.toLowerCase())}
                      placeholder="player_one"
                      maxLength={24}
                      required
                      className="w-full h-10 pl-8 pr-3.5 rounded-xl bg-white/[0.06] border border-white/[0.14] text-sm text-white placeholder:text-[#7e7a9a] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.6)]"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="auth-password" className="block text-xs font-medium text-[#d4d0ea]">
                    Password
                  </label>
                  <div className="relative">
                    <Lock
                      className="w-3.5 h-3.5 text-[#8480a1] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="6+ characters"
                      minLength={6}
                      required
                      className="w-full h-10 pl-9 pr-10 rounded-xl bg-white/[0.06] border border-white/[0.14] text-sm text-white placeholder:text-[#7e7a9a] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.6)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md flex items-center justify-center text-[#9e9bb8] hover:text-white cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {authMode === 'signup' && (
                  <>
                    <div className="space-y-1.5">
                      <label htmlFor="auth-display" className="block text-xs font-medium text-[#d4d0ea]">
                        Display Name (optional)
                      </label>
                      <input
                        id="auth-display"
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder={normalizeUsername(username) || 'Alex'}
                        maxLength={40}
                        className="w-full h-10 px-3.5 rounded-xl bg-white/[0.06] border border-white/[0.14] text-sm text-white placeholder:text-[#7e7a9a] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.6)]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-[#d4d0ea]">
                        Avatar Color
                      </span>
                      <div className="flex items-center gap-2">
                        {AVATAR_COLORS.map((hex) => {
                          const active = avatarColor.toLowerCase() === hex.toLowerCase();
                          return (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => setAvatarColor(hex)}
                              aria-label={`Select avatar color ${hex}`}
                              className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                                active
                                  ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#171525]'
                                  : 'opacity-80 hover:opacity-100'
                              }`}
                              style={{ backgroundColor: hex }}
                            >
                              {active && (
                                <Check className="w-3.5 h-3.5 text-[#100f1a]" aria-hidden="true" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}

                {activeErrorMessage && (
                  <div className="text-xs text-rose-200 bg-rose-500/12 border border-rose-400/30 rounded-xl p-3.5 space-y-2.5">
                    <p className="leading-relaxed">{activeErrorMessage}</p>
                    {activeSignInError?.needsProviderSetup && (
                      <a
                        href={FIREBASE_AUTH_PROVIDERS_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.1] hover:bg-white/[0.18] text-white font-medium"
                      >
                        <span>Open Firebase Sign-in Providers</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 rounded-xl bg-white text-[#141220] hover:bg-violet-100 disabled:opacity-60 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-lg"
                >
                  <span>
                    {submitting
                      ? authMode === 'signin'
                        ? 'Signing In...'
                        : 'Creating Account...'
                      : authMode === 'signin'
                        ? 'Sign In'
                        : 'Create Account'}
                  </span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="flex items-center gap-3.5 p-3 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                  <div
                    className="w-11 h-11 rounded-full flex items-center justify-center text-sm font-bold text-[#100f1a] shrink-0 shadow-inner"
                    style={{ backgroundColor: avatarColor }}
                  >
                    {(displayName || username || 'V').slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white truncate">
                      {displayName || 'Your Name'}
                    </p>
                    <p className="text-xs text-[#9e9bb8] truncate">
                      @{normalizeUsername(username) || 'username'}
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="acc-display" className="block text-xs font-medium text-[#d4d0ea]">
                    Display Name
                  </label>
                  <input
                    id="acc-display"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Alex"
                    maxLength={40}
                    required
                    className="w-full h-10 px-3.5 rounded-xl bg-white/[0.06] border border-white/[0.14] text-sm text-white placeholder:text-[#7e7a9a] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.6)]"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-[#d4d0ea]">
                    Avatar Color
                  </span>
                  <div className="flex items-center gap-2">
                    {AVATAR_COLORS.map((hex) => {
                      const active = avatarColor.toLowerCase() === hex.toLowerCase();
                      return (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setAvatarColor(hex)}
                          aria-label={`Select avatar color ${hex}`}
                          className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                            active
                              ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#171525]'
                              : 'opacity-80 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: hex }}
                        >
                          {active && (
                            <Check className="w-3.5 h-3.5 text-[#100f1a]" aria-hidden="true" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="acc-bio" className="block text-xs font-medium text-[#d4d0ea]">
                    Status Bio (optional)
                  </label>
                  <input
                    id="acc-bio"
                    type="text"
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="What are you playing?"
                    maxLength={160}
                    className="w-full h-10 px-3.5 rounded-xl bg-white/[0.06] border border-white/[0.14] text-sm text-white placeholder:text-[#7e7a9a] focus:outline-none focus:border-[rgb(var(--vesper-glow-rgb)/0.6)]"
                  />
                </div>

                {error && (
                  <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-400/25 rounded-xl px-3.5 py-2">
                    {error}
                  </p>
                )}

                <div className="flex items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-xl text-xs font-medium text-[#cbc7e3] hover:text-white bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.1] transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Sign Out</span>
                  </button>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 h-10 rounded-xl bg-white text-[#141220] hover:bg-violet-100 disabled:opacity-60 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {submitting
                      ? 'Saving...'
                      : profile
                        ? 'Save Changes'
                        : 'Create Account'}
                  </button>
                </div>
              </form>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
