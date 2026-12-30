import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  auth,
  completeGoogleRedirectSignIn,
  onAuthStateChanged,
  signInWithGooglePopup,
  signOutFirebase,
  type User,
} from '@/lib/firebase';
import { clearWorkspaceOfflineSnapshot } from '@/lib/android-app';
import { apiFetch, clearProtectedAssetCache } from '@/lib/api-auth';

export interface VerifiedSessionUser {
  id: number;
  uid: string;
  email: string;
  displayName: string | null;
  role: 'admin' | 'finance' | 'staff' | 'viewer';
  active: boolean;
}

type GateStatus = 'loading' | 'signed-out' | 'unverified' | 'forbidden' | 'error' | 'authenticated';

interface AuthGateProps {
  children: ReactNode | ((user: VerifiedSessionUser) => ReactNode);
}

export function AuthGate({ children }: AuthGateProps) {
  const [status, setStatus] = useState<GateStatus>('loading');
  const [sessionUser, setSessionUser] = useState<VerifiedSessionUser | null>(null);
  const [firebaseEmail, setFirebaseEmail] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [signingIn, setSigningIn] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  const verifyBackendSession = useCallback(async (fbUser: User) => {
    setFirebaseEmail(fbUser.email || '');
    setErrorMessage('');

    if (!fbUser.email || !fbUser.emailVerified) {
      clearWorkspaceOfflineSnapshot();
      clearProtectedAssetCache();
      setSessionUser(null);
      setStatus('unverified');
      return;
    }

    setStatus('loading');
    try {
      let response = await apiFetch('/api/auth/me', { cache: 'no-store' });
      if (response.status === 401) {
        const refreshedToken = await fbUser.getIdToken(true);
        response = await apiFetch('/api/auth/me', {
          cache: 'no-store',
          headers: refreshedToken ? { Authorization: `Bearer ${refreshedToken}` } : undefined,
        });
      }

      if (response.ok) {
        const payload = (await response.json()) as { user?: VerifiedSessionUser };
        if (payload.user) {
          setSessionUser(payload.user);
          setStatus('authenticated');
          return;
        }
      }

      const errPayload = (await response.json().catch(() => ({}))) as { error?: string };
      clearWorkspaceOfflineSnapshot();
      clearProtectedAssetCache();
      setSessionUser(null);

      if (response.status === 403) {
        setErrorMessage(errPayload.error || 'Akun Anda tidak aktif atau belum memiliki izin akses.');
        setStatus('forbidden');
        return;
      }

      setErrorMessage(errPayload.error || 'Sesi gagal diverifikasi oleh server. Silakan coba lagi.');
      setStatus('error');
    } catch {
      clearProtectedAssetCache();
      setSessionUser(null);
      setErrorMessage('Tidak dapat terhubung ke server untuk memverifikasi sesi. Periksa koneksi Anda.');
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    let active = true;
    void completeGoogleRedirectSignIn().catch(() => null);

    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (!active) return;
      if (!fbUser) {
        clearWorkspaceOfflineSnapshot();
        clearProtectedAssetCache();
        setSessionUser(null);
        setFirebaseEmail('');
        setErrorMessage('');
        setStatus('signed-out');
        return;
      }
      void verifyBackendSession(fbUser);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [verifyBackendSession]);

  const handleSignIn = async () => {
    setSigningIn(true);
    setErrorMessage('');
    try {
      await signInWithGooglePopup();
    } catch (err: unknown) {
      const code = (err as { code?: string } | null)?.code || '';
      if (code !== 'auth/popup-closed-by-user') {
        setErrorMessage(
          err instanceof Error ? err.message : 'Gagal masuk dengan Google. Silakan coba kembali.'
        );
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setErrorMessage('');
    clearWorkspaceOfflineSnapshot();
    clearProtectedAssetCache();
    setSessionUser(null);
    await signOutFirebase();
    setStatus('signed-out');
  };

  const handleRetry = () => {
    if (auth.currentUser) {
      void verifyBackendSession(auth.currentUser);
    } else {
      setStatus('signed-out');
    }
  };

  if (status === 'authenticated' && sessionUser) {
    return <>{typeof children === 'function' ? children(sessionUser) : children}</>;
  }

  return (
    <div className="min-h-screen w-full bg-[#F4F4F4] text-slate-900 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-md shadow-sm overflow-hidden">
        <div className="bg-[#002B8F] px-8 py-7 text-white">
          <div className="flex items-center gap-4">
            {!logoFailed ? (
              <img
                src="/api/settings/asset/logo"
                alt="TAMIMA Logo"
                className="h-11 w-11 object-contain bg-white rounded p-1 shrink-0"
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <div className="h-11 w-11 bg-white/15 border border-white/25 rounded flex items-center justify-center font-semibold tracking-wider text-base shrink-0">
                TM
              </div>
            )}
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-blue-100 font-medium">
                Business Operations
              </p>
              <h1 className="text-xl font-semibold tracking-tight leading-tight mt-0.5">
                TAMIMA Workspace
              </h1>
            </div>
          </div>
        </div>

        <div className="px-8 py-7">
          {status === 'loading' && (
            <div className="py-8 flex flex-col items-center text-center gap-3">
              <div className="h-7 w-7 border-2 border-[#002B8F] border-t-transparent rounded-full animate-spin" />
              <p className="text-sm text-slate-600">Memverifikasi sesi akun Anda...</p>
            </div>
          )}

          {status === 'signed-out' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Masuk ke Sistem</h2>
                <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                  Gunakan akun Google terverifikasi perusahaan untuk mengakses operasional booking,
                  pembayaran, dan laporan akuntansi.
                </p>
              </div>

              {errorMessage && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3.5 py-2.5 leading-relaxed">
                  {errorMessage}
                </div>
              )}

              <button
                type="button"
                onClick={handleSignIn}
                disabled={signingIn}
                className="w-full h-11 px-4 rounded bg-[#002B8F] hover:bg-[#00206E] disabled:opacity-60 text-white text-sm font-medium transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.48-1.69 4.34-5.27 4.34-3.17 0-5.76-2.63-5.76-5.87s2.59-5.87 5.76-5.87c1.81 0 3.01.77 3.7 1.44l2.52-2.44C16.77 4.18 14.68 3.25 12.17 3.25 7.24 3.25 3.25 7.24 3.25 12.17s3.99 8.92 8.92 8.92c5.15 0 8.57-3.62 8.57-8.72 0-.59-.07-1.03-.15-1.27Z"
                  />
                </svg>
                <span>{signingIn ? 'Menghubungkan ke Google...' : 'Masuk dengan Google'}</span>
              </button>
            </div>
          )}

          {status === 'unverified' && (
            <div className="space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Verifikasi Email Diperlukan</h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Akun <span className="font-medium text-slate-900">{firebaseEmail}</span> belum
                memiliki alamat email terverifikasi. Gunakan akun Google terverifikasi untuk
                melanjutkan.
              </p>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full h-10 px-4 rounded border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-medium transition-colors cursor-pointer"
              >
                Keluar dan Ganti Akun
              </button>
            </div>
          )}

          {status === 'forbidden' && (
            <div className="space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Akses Ditolak</h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                {errorMessage || 'Akun Anda tidak aktif.'}
              </p>
              {firebaseEmail && (
                <p className="text-xs text-slate-500">Akun aktif: {firebaseEmail}</p>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full h-10 px-4 rounded border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-medium transition-colors cursor-pointer"
              >
                Keluar
              </button>
            </div>
          )}

          {status === 'error' && (
            <div className="space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Gagal Memverifikasi Sesi</h2>
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3.5 py-2.5 leading-relaxed">
                {errorMessage}
              </div>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={handleRetry}
                  className="flex-1 h-10 px-4 rounded bg-[#002B8F] hover:bg-[#00206E] text-white text-sm font-medium transition-colors cursor-pointer"
                >
                  Coba Lagi
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="h-10 px-4 rounded border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-medium transition-colors cursor-pointer"
                >
                  Keluar
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="px-8 py-3.5 bg-slate-50 border-t border-slate-200 text-xs text-slate-500 flex items-center justify-between">
          <span>Akses terlindungi peran (RBAC)</span>
          <span>TAMIMA</span>
        </div>
      </div>
    </div>
  );
}
