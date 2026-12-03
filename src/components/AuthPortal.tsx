import React, { useEffect, useState } from 'react';
import { Shield, Lock, KeyRound, UserPlus, AlertCircle } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import { DEFAULT_UI_APPEARANCE, type UiAppearanceConfig } from '../lib/appearance.ts';
import type { AuthUser, Company } from '../types.ts';

interface AuthPortalProps {
  onAuthenticated: (user: AuthUser) => void;
  appearance?: UiAppearanceConfig;
}

type AuthMode = 'LOGIN' | 'REGISTER' | 'PROVISION';

export const AuthPortal: React.FC<AuthPortalProps> = ({
  onAuthenticated,
  appearance = DEFAULT_UI_APPEARANCE,
}) => {
  const [mode, setMode] = useState<AuthMode>('LOGIN');
  const [needsProvisioning, setNeedsProvisioning] = useState(false);
  const [setupSecretRequired, setSetupSecretRequired] = useState(false);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [imgFailed, setImgFailed] = useState(false);

  // Unified login state (Superadmin, Owner, Manager, Admin, Karyawan)
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Simple privacy-preserving registration (Name / Pseudonym + Password only)
  const [regName, setRegName] = useState('');
  const [regPassword, setRegPassword] = useState('');

  // Superadmin first-run provisioning (direct, without recovery codes)
  const [provName, setProvName] = useState('');
  const [provEmail, setProvEmail] = useState('');
  const [provPassword, setProvPassword] = useState('');
  const [provSetupSecret, setProvSetupSecret] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [boot, dir] = await Promise.all([
          apiRequest<{ needsSuperadminProvisioning: boolean; setupSecretRequired: boolean }>(
            '/api/auth/bootstrap-status'
          ),
          apiRequest<{ companies: Company[] }>('/api/org/public-directory'),
        ]);
        setNeedsProvisioning(boot.needsSuperadminProvisioning);
        setSetupSecretRequired(boot.setupSecretRequired);
        setCompanies(dir.companies);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal memuat konfigurasi awal.');
      }
    })();
  }, []);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setInfoMsg(null);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      const res = await apiRequest<{
        token?: string;
        user?: AuthUser;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: loginIdentifier,
          password: loginPassword,
        }),
      });

      if (res.token && res.user) {
        setAuthToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: regName.trim(),
          password: regPassword,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registrasi gagal.');
    } finally {
      setLoading(false);
    }
  };

  const handleProvisionDirect = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>(
        '/api/auth/provision-superadmin/complete',
        {
          method: 'POST',
          body: JSON.stringify({
            name: provName,
            email: provEmail,
            password: provPassword,
            setupSecret: provSetupSecret || undefined,
          }),
        }
      );
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyelesaikan aktivasi Superadmin.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen" style={{ backgroundColor: appearance.pageBgColor }}>
      <div className="mx-auto grid min-h-screen max-w-[1440px] grid-cols-1 items-stretch lg:grid-cols-12">
        {/* Left Brand & Executive Visual Column */}
        <div
          className="relative flex flex-col justify-between overflow-hidden p-8 text-white lg:col-span-6 lg:p-12"
          style={{ backgroundColor: appearance.heroOverlayColor }}
        >
          {appearance.showHeroImage && appearance.heroImageUrl && !imgFailed ? (
            <img
              src={appearance.heroImageUrl}
              alt={appearance.appName}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="absolute inset-0 h-full w-full object-cover opacity-35"
            />
          ) : (
            <div
              className="absolute inset-0"
              style={{
                background: `linear-gradient(135deg, ${appearance.heroOverlayColor}, ${appearance.accentColor})`,
              }}
            />
          )}
          <div
            className="absolute inset-0 opacity-85"
            style={{
              background: `linear-gradient(to top, ${appearance.heroOverlayColor}, rgba(15,23,42,0.72), ${appearance.heroOverlayColor})`,
            }}
          />

          <div className="relative z-10 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md border border-white/20 bg-white/10">
              {appearance.logoType === 'IMAGE' && appearance.logoImageUrl ? (
                <img
                  src={appearance.logoImageUrl}
                  alt={appearance.appName}
                  className="h-7 w-7 rounded object-contain"
                />
              ) : appearance.logoType === 'INITIALS' ? (
                <span className="font-mono text-sm font-bold text-white">
                  {appearance.logoText || 'AV'}
                </span>
              ) : (
                <Shield className="h-5 w-5 text-white" />
              )}
            </div>
            <div>
              <span className="font-display text-lg font-bold tracking-tight text-white">
                {appearance.appName}
              </span>
              {appearance.appTagline && (
                <p className="text-xs text-slate-300">{appearance.appTagline}</p>
              )}
            </div>
          </div>

          <div className="relative z-10 my-10 max-w-xl space-y-5">
            <h1 className="font-display text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl [text-wrap:balance]">
              {appearance.heroHeadline}
            </h1>
            {appearance.heroDescription && (
              <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
                {appearance.heroDescription}
              </p>
            )}

            {appearance.showCompanyGridOnLogin && (
              <div className="grid grid-cols-1 gap-3 border-t border-white/15 pt-5 sm:grid-cols-2 lg:grid-cols-3">
                {companies
                  .filter((c) => c.show_on_frontend === undefined || Boolean(c.show_on_frontend))
                  .slice(0, 6)
                  .map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-col justify-between rounded-md border border-white/15 bg-white/5 px-3 py-2.5"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-1.5">
                          <p className="text-xs font-semibold text-white leading-snug">{c.name}</p>
                          {c.frontend_badge && (
                            <span className="shrink-0 rounded bg-blue-400/20 px-1.5 py-0.5 text-[9px] font-semibold text-blue-100">
                              {c.frontend_badge}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 font-mono text-[10px] text-slate-300">{c.code}</p>
                        {c.frontend_description && (
                          <p className="mt-1 line-clamp-2 text-[10px] leading-relaxed text-slate-300/90">
                            {c.frontend_description}
                          </p>
                        )}
                      </div>
                      {c.contact_info && (
                        <p className="mt-1.5 truncate border-t border-white/10 pt-1 text-[10px] text-blue-200/90">
                          {c.contact_info}
                        </p>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </div>

          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-4 text-xs text-slate-300">
            <span>{appearance.heroFooterLeft}</span>
            {appearance.heroFooterLeft && appearance.heroFooterRight && <span>·</span>}
            <span>{appearance.heroFooterRight}</span>
          </div>
        </div>

        {/* Right Clean Single Login / Simple Register Column */}
        <div
          className="flex flex-col justify-center px-6 py-10 sm:px-12 lg:col-span-6 lg:px-16"
          style={{ backgroundColor: appearance.cardBgColor }}
        >
          <div className="mx-auto w-full max-w-md space-y-6">
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-900">
                {mode === 'REGISTER'
                  ? appearance.registerTitle
                  : mode === 'PROVISION'
                  ? 'Aktivasi Superadmin'
                  : appearance.loginTitle}
              </h2>
              {appearance.loginSubtitle && (
                <p className="mt-1 text-sm text-slate-600">{appearance.loginSubtitle}</p>
              )}
            </div>

            {needsProvisioning && mode !== 'PROVISION' && (
              <div className="flex items-center justify-between gap-3 rounded-md border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-950">
                <span>Belum ada akun Superadmin aktif pada sistem ini.</span>
                <button
                  type="button"
                  onClick={() => switchMode('PROVISION')}
                  className="shrink-0 rounded bg-blue-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-800"
                >
                  Aktivasi Superadmin
                </button>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {infoMsg && (
              <div className="rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
                {infoMsg}
              </div>
            )}

            {/* DIRECT LOGIN */}
            {mode === 'LOGIN' && (
              <div className="space-y-5">
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      {appearance.loginIdentifierLabel}
                    </label>
                    <input
                      type="text"
                      required
                      value={loginIdentifier}
                      onChange={(e) => setLoginIdentifier(e.target.value)}
                      placeholder={`Masukkan ${appearance.loginIdentifierLabel.toLowerCase()}`}
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      {appearance.loginPasswordLabel}
                    </label>
                    <input
                      type="password"
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-md px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50"
                    style={{ backgroundColor: appearance.primaryColor }}
                  >
                    <Lock className="h-4 w-4" />
                    {loading ? 'Memverifikasi...' : appearance.loginButtonText}
                  </button>
                </form>

                <div className="border-t border-slate-200 pt-4 text-center text-xs text-slate-600">
                  Belum punya akun?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('REGISTER')}
                    className="font-semibold hover:underline"
                    style={{ color: appearance.accentColor }}
                  >
                    {appearance.registerLinkText}
                  </button>
                </div>
              </div>
            )}

            {/* SIMPLE PRIVACY-FIRST REGISTRATION */}
            {mode === 'REGISTER' && (
              <div className="space-y-5">
                <form onSubmit={handleRegister} className="space-y-4">
                  {appearance.registerNote && (
                    <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                      {appearance.registerNote}
                    </div>
                  )}
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      Nama / Nama Samaran *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="Masukkan nama atau nama samaran"
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      Password (Min. 6 Karakter) *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-md px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50"
                    style={{ backgroundColor: appearance.primaryColor }}
                  >
                    <UserPlus className="h-4 w-4" />
                    {loading ? 'Mendaftarkan...' : appearance.registerButtonText}
                  </button>
                </form>

                <div className="border-t border-slate-200 pt-4 text-center text-xs text-slate-600">
                  Sudah punya akun?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('LOGIN')}
                    className="font-semibold hover:underline"
                    style={{ color: appearance.accentColor }}
                  >
                    Kembali ke Login
                  </button>
                </div>
              </div>
            )}

            {/* FIRST-RUN SUPERADMIN PROVISIONING */}
            {mode === 'PROVISION' && needsProvisioning && (
              <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-5">
                <div className="flex items-start gap-2.5">
                  <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-blue-800" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Provisioning Superadmin Pertama
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Aktifkan akun Superadmin langsung menggunakan nama, email, dan kata sandi tanpa kode pemulihan.
                    </p>
                  </div>
                </div>

                <form onSubmit={handleProvisionDirect} className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Nama / Username</label>
                    <input
                      type="text"
                      required
                      value={provName}
                      onChange={(e) => setProvName(e.target.value)}
                      placeholder="Administrator Sistem Altratex"
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Email Superadmin</label>
                    <input
                      type="email"
                      required
                      value={provEmail}
                      onChange={(e) => setProvEmail(e.target.value)}
                      placeholder="superadmin@altratex.co.id"
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Password (Min. 8 Karakter)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={provPassword}
                      onChange={(e) => setProvPassword(e.target.value)}
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                  {setupSecretRequired && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">Setup Secret Server</label>
                      <input
                        type="password"
                        required
                        value={provSetupSecret}
                        onChange={(e) => setProvSetupSecret(e.target.value)}
                        className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                      />
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {loading ? 'Mengaktifkan...' : 'Aktifkan Akun Superadmin'}
                  </button>
                </form>

                <div className="border-t border-slate-200 pt-3 text-center text-xs text-slate-600">
                  <button
                    type="button"
                    onClick={() => switchMode('LOGIN')}
                    className="font-semibold text-blue-900 hover:underline"
                  >
                    Kembali ke Login
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
