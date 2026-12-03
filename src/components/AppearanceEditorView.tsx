import React, { useEffect, useState } from 'react';
import {
  Palette,
  Type,
  Layout,
  LogIn,
  FileText,
  RotateCcw,
  Save,
  Upload,
  Eye,
  CheckCircle2,
  AlertCircle,
  Shield,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  APPEARANCE_PRESETS,
  DEFAULT_MENU_LABELS,
  DEFAULT_UI_APPEARANCE,
  mergeAppearance,
  type UiAppearanceConfig,
} from '../lib/appearance.ts';

interface AppearanceEditorViewProps {
  appearance: UiAppearanceConfig;
  onSaved: (next: UiAppearanceConfig) => void;
}

type EditorTab = 'IDENTITY' | 'THEME' | 'AUTH' | 'DASHBOARD' | 'MENUS_MODAL';

const MENU_DESCRIPTIONS: Record<string, string> = {
  DASHBOARD: 'Menu Dashboard Utama',
  REPORTS: 'Menu Laporan Masuk',
  INVESTIGATIONS: 'Menu Investigasi',
  AI_ANALYSIS: 'Menu Analisis AI',
  RECAP: 'Menu Rekap & Evaluasi',
  COMPANIES: 'Menu Manajemen Perusahaan',
  DEPARTMENTS: 'Menu Manajemen Departemen',
  USERS: 'Menu Manajemen Pengguna',
  ROLES: 'Menu Role & Permission',
  AI_CENTER: 'Menu AI Integration Center',
  AI_TOKENS: 'Menu Token & Kuota AI',
  AUDIT: 'Menu Audit Log',
  SETTINGS: 'Menu Pengaturan Sistem',
  APPEARANCE: 'Menu Tampilan Website',
  BACKUP: 'Menu Backup & Keamanan',
  PROFILE: 'Menu Profil Pengguna',
};

export const AppearanceEditorView: React.FC<AppearanceEditorViewProps> = ({ appearance, onSaved }) => {
  const [draft, setDraft] = useState<UiAppearanceConfig>(() => mergeAppearance(appearance));
  const [activeTab, setActiveTab] = useState<EditorTab>('IDENTITY');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setDraft(mergeAppearance(appearance));
  }, [appearance]);

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ appearance: UiAppearanceConfig }>('/api/admin/appearance', {
        method: 'PUT',
        body: JSON.stringify({ appearance: draft }),
      });
      const merged = mergeAppearance(res.appearance);
      setDraft(merged);
      onSaved(merged);
      setNotice('Tampilan website berhasil disimpan dan langsung diterapkan untuk semua pengguna.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan tampilan website.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ appearance: UiAppearanceConfig }>('/api/admin/appearance/reset', {
        method: 'POST',
      });
      const merged = mergeAppearance(res.appearance);
      setDraft(merged);
      onSaved(merged);
      setNotice('Seluruh tampilan website berhasil dikembalikan ke pengaturan default.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mereset tampilan website.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Logo harus berupa file PNG, JPG, atau WEBP.');
      return;
    }
    if (file.size > 220 * 1024) {
      setError('Ukuran logo maksimal 220 KB agar ringan dimuat di seluruh halaman.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraft((prev) => ({
          ...prev,
          logoType: 'IMAGE',
          logoImageUrl: reader.result as string,
        }));
        setError(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleHeroUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Gambar hero harus berupa file PNG, JPG, atau WEBP.');
      return;
    }
    if (file.size > 250 * 1024) {
      setError('Ukuran gambar hero maksimal 250 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraft((prev) => ({
          ...prev,
          showHeroImage: true,
          heroImageUrl: reader.result as string,
        }));
        setError(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const previewRadiusClass =
    draft.borderRadius === 'sharp' ? 'rounded-xs' : draft.borderRadius === 'soft' ? 'rounded-xl' : 'rounded-lg';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Editor Tampilan Frontend Website
          </h1>
          <p className="text-xs text-slate-500">
            Atur nama website, logo, palet warna, halaman login/daftar, dashboard, pengumuman, menu sidebar, dan label form
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleReset()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Default
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: draft.primaryColor }}
          >
            <Save className="h-3.5 w-3.5" />
            {busy ? 'Menyimpan...' : 'Simpan & Terapkan Tampilan'}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-200 bg-white p-1.5">
        {(
          [
            { key: 'IDENTITY', label: 'Nama & Logo Website', icon: Type },
            { key: 'THEME', label: 'Warna, Font & Radius', icon: Palette },
            { key: 'AUTH', label: 'Halaman Login & Daftar', icon: LogIn },
            { key: 'DASHBOARD', label: 'Dashboard & Pengumuman', icon: Layout },
            { key: 'MENUS_MODAL', label: 'Menu & Form Laporan', icon: FileText },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors ${
                active ? 'text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
              style={active ? { backgroundColor: draft.primaryColor } : undefined}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left Editor Form */}
        <form onSubmit={handleSave} className="space-y-5 xl:col-span-7">
          {/* TAB 1: IDENTITY & BRANDING */}
          {activeTab === 'IDENTITY' && (
            <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-bold text-slate-900">Identitas & Nama Website</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Nama Website Utama *</label>
                  <input
                    type="text"
                    required
                    value={draft.appName}
                    onChange={(e) => setDraft({ ...draft, appName: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Nama Grup / Perusahaan Induk *</label>
                  <input
                    type="text"
                    required
                    value={draft.groupName}
                    onChange={(e) => setDraft({ ...draft, groupName: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Sub-judul / Tagline Website</label>
                  <input
                    type="text"
                    value={draft.appTagline}
                    onChange={(e) => setDraft({ ...draft, appTagline: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Judul Tab Browser (&lt;title&gt;)</label>
                  <input
                    type="text"
                    required
                    value={draft.browserTitle}
                    onChange={(e) => setDraft({ ...draft, browserTitle: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <label className="mb-2 block text-xs font-semibold text-slate-800">Gaya Logo Sidebar & Login</label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { value: 'SHIELD', label: 'Ikon Perisai' },
                      { value: 'INITIALS', label: 'Inisial Huruf' },
                      { value: 'IMAGE', label: 'Gambar / Logo Upload' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDraft({ ...draft, logoType: opt.value })}
                      className={`rounded-md border px-3 py-2 text-xs font-medium ${
                        draft.logoType === opt.value
                          ? 'border-blue-900 bg-blue-50 text-blue-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {draft.logoType === 'INITIALS' && (
                  <div className="mt-3 max-w-xs">
                    <label className="mb-1 block text-xs font-medium text-slate-700">Inisial Logo (Maks. 4 Karakter)</label>
                    <input
                      type="text"
                      maxLength={4}
                      value={draft.logoText}
                      onChange={(e) => setDraft({ ...draft, logoText: e.target.value.toUpperCase() })}
                      className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs uppercase"
                    />
                  </div>
                )}

                {draft.logoType === 'IMAGE' && (
                  <div className="mt-3 space-y-2">
                    <label className="block text-xs font-medium text-slate-700">URL Logo atau Unggah Gambar (PNG/JPG/WEBP)</label>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={draft.logoImageUrl.startsWith('data:') ? '[Gambar Logo Terunggah]' : draft.logoImageUrl}
                        onChange={(e) => setDraft({ ...draft, logoImageUrl: e.target.value })}
                        placeholder="https://domainanda.com/logo.png"
                        className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-xs"
                      />
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100">
                        <Upload className="h-3.5 w-3.5" />
                        <span>Upload File</span>
                        <input type="file" accept=".png,.jpg,.jpeg,.webp" onChange={handleLogoUpload} className="hidden" />
                      </label>
                    </div>
                  </div>
                )}
              </div>

              <div className="border-t border-slate-100 pt-4">
                <label className="mb-1 block text-xs font-medium text-slate-700">Teks Footer Aplikasi</label>
                <input
                  type="text"
                  value={draft.footerText}
                  onChange={(e) => setDraft({ ...draft, footerText: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
          )}

          {/* TAB 2: THEME COLORS, TYPOGRAPHY & RADIUS */}
          {activeTab === 'THEME' && (
            <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Preset Tema Cepat</h2>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {APPEARANCE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, ...preset.patch }))}
                      className="flex items-center gap-3 rounded-md border border-slate-200 p-2.5 text-left hover:border-slate-400 hover:bg-slate-50"
                    >
                      <div className="flex shrink-0 gap-1">
                        <span
                          className="h-5 w-5 rounded border border-slate-300"
                          style={{ backgroundColor: preset.patch.sidebarBgColor }}
                        />
                        <span
                          className="h-5 w-5 rounded border border-slate-300"
                          style={{ backgroundColor: preset.patch.accentColor }}
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-slate-900">{preset.name}</p>
                        <p className="truncate text-[11px] text-slate-500">{preset.description}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <h3 className="mb-3 text-xs font-bold text-slate-900">Palet Warna Kustom</h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {(
                    [
                      ['primaryColor', 'Tombol Utama'],
                      ['accentColor', 'Warna Aksen'],
                      ['sidebarBgColor', 'Latar Sidebar'],
                      ['sidebarTextColor', 'Teks Sidebar'],
                      ['sidebarActiveBgColor', 'Menu Aktif Sidebar'],
                      ['topbarBgColor', 'Latar Header Atas'],
                      ['pageBgColor', 'Latar Halaman'],
                      ['cardBgColor', 'Latar Kartu/Panel'],
                      ['cardBorderColor', 'Garis Border Kartu'],
                      ['textColor', 'Teks Utama'],
                    ] as const
                  ).map(([field, label]) => (
                    <div key={field} className="rounded-md border border-slate-200 p-2">
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">{label}</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={draft[field]}
                          onChange={(e) => setDraft({ ...draft, [field]: e.target.value })}
                          className="h-7 w-9 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                        />
                        <input
                          type="text"
                          value={draft[field]}
                          onChange={(e) => setDraft({ ...draft, [field]: e.target.value })}
                          className="w-full rounded border border-slate-200 px-2 py-1 font-mono text-[11px]"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Kelengkungan Sudut</label>
                  <select
                    value={draft.borderRadius}
                    onChange={(e) =>
                      setDraft({ ...draft, borderRadius: e.target.value as UiAppearanceConfig['borderRadius'] })
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="sharp">Tegas / Minimal (2px)</option>
                    <option value="rounded">Standar Modern (8px)</option>
                    <option value="soft">Halus Membulat (14px)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Jenis Font Utama</label>
                  <select
                    value={draft.fontFamily}
                    onChange={(e) =>
                      setDraft({ ...draft, fontFamily: e.target.value as UiAppearanceConfig['fontFamily'] })
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="jakarta">Plus Jakarta / DM Sans (Default)</option>
                    <option value="inter">Inter Clean SaaS</option>
                    <option value="system">System UI Native</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 pt-5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={draft.compactMode}
                    onChange={(e) => setDraft({ ...draft, compactMode: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>Mode Tampilan Padat (Compact)</span>
                </label>
              </div>
            </div>
          )}

          {/* TAB 3: AUTH PORTAL (LOGIN & REGISTER) */}
          {activeTab === 'AUTH' && (
            <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-bold text-slate-900">Tampilan Halaman Login & Daftar</h2>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Headline Banner Kiri Login</label>
                <textarea
                  rows={2}
                  value={draft.heroHeadline}
                  onChange={(e) => setDraft({ ...draft, heroHeadline: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Deskripsi Banner Kiri Login</label>
                <textarea
                  rows={2}
                  value={draft.heroDescription}
                  onChange={(e) => setDraft({ ...draft, heroDescription: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Teks Footer Kiri</label>
                  <input
                    type="text"
                    value={draft.heroFooterLeft}
                    onChange={(e) => setDraft({ ...draft, heroFooterLeft: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Teks Footer Kanan</label>
                  <input
                    type="text"
                    value={draft.heroFooterRight}
                    onChange={(e) => setDraft({ ...draft, heroFooterRight: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-2 border-t border-slate-100 pt-3">
                <label className="block text-xs font-medium text-slate-700">Gambar Latar Banner Login (URL / Upload)</label>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={draft.heroImageUrl.startsWith('data:') ? '[Gambar Banner Terunggah]' : draft.heroImageUrl}
                    onChange={(e) => setDraft({ ...draft, heroImageUrl: e.target.value })}
                    className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload Banner</span>
                    <input type="file" accept=".png,.jpg,.jpeg,.webp" onChange={handleHeroUpload} className="hidden" />
                  </label>
                </div>
                <div className="flex flex-wrap gap-4 pt-1 text-xs text-slate-700">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.showHeroImage}
                      onChange={(e) => setDraft({ ...draft, showHeroImage: e.target.checked })}
                    />
                    <span>Tampilkan Gambar Latar Banner</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.showCompanyGridOnLogin}
                      onChange={(e) => setDraft({ ...draft, showCompanyGridOnLogin: e.target.checked })}
                    />
                    <span>Tampilkan Daftar Unit Perusahaan di Halaman Login</span>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Judul Form Login</label>
                  <input
                    type="text"
                    value={draft.loginTitle}
                    onChange={(e) => setDraft({ ...draft, loginTitle: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Subjudul / Slogan Login</label>
                  <input
                    type="text"
                    value={draft.loginSubtitle}
                    onChange={(e) => setDraft({ ...draft, loginSubtitle: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Label Input Username</label>
                  <input
                    type="text"
                    value={draft.loginIdentifierLabel}
                    onChange={(e) => setDraft({ ...draft, loginIdentifierLabel: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Label Input Password</label>
                  <input
                    type="text"
                    value={draft.loginPasswordLabel}
                    onChange={(e) => setDraft({ ...draft, loginPasswordLabel: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Teks Tombol Login</label>
                  <input
                    type="text"
                    value={draft.loginButtonText}
                    onChange={(e) => setDraft({ ...draft, loginButtonText: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Teks Tautan Daftar</label>
                  <input
                    type="text"
                    value={draft.registerLinkText}
                    onChange={(e) => setDraft({ ...draft, registerLinkText: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Judul Form Daftar Akun</label>
                  <input
                    type="text"
                    value={draft.registerTitle}
                    onChange={(e) => setDraft({ ...draft, registerTitle: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Teks Tombol Daftar</label>
                  <input
                    type="text"
                    value={draft.registerButtonText}
                    onChange={(e) => setDraft({ ...draft, registerButtonText: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Catatan Privasi Halaman Daftar</label>
                <textarea
                  rows={2}
                  value={draft.registerNote}
                  onChange={(e) => setDraft({ ...draft, registerNote: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
          )}

          {/* TAB 4: DASHBOARD & BANNER */}
          {activeTab === 'DASHBOARD' && (
            <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-bold text-slate-900">Dashboard, Banner Pengumuman & Visibilitas</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Judul Dashboard Manajemen</label>
                  <input
                    type="text"
                    value={draft.executiveTitle}
                    onChange={(e) => setDraft({ ...draft, executiveTitle: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Judul Dashboard Karyawan</label>
                  <input
                    type="text"
                    value={draft.employeeTitle}
                    onChange={(e) => setDraft({ ...draft, employeeTitle: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Label Tombol Buat Laporan</label>
                  <input
                    type="text"
                    value={draft.topBarCreateButtonLabel}
                    onChange={(e) => setDraft({ ...draft, topBarCreateButtonLabel: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-3 border-t border-slate-100 pt-4">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                  <input
                    type="checkbox"
                    checked={draft.welcomeBannerEnabled}
                    onChange={(e) => setDraft({ ...draft, welcomeBannerEnabled: e.target.checked })}
                  />
                  <span>Tampilkan Banner Pengumuman di Halaman Dashboard</span>
                </label>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <input
                    type="text"
                    value={draft.welcomeBannerTitle}
                    onChange={(e) => setDraft({ ...draft, welcomeBannerTitle: e.target.value })}
                    placeholder="Judul Pengumuman"
                    className="rounded-md border border-slate-300 px-3 py-2 text-xs sm:col-span-2"
                  />
                  <select
                    value={draft.welcomeBannerTone}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        welcomeBannerTone: e.target.value as UiAppearanceConfig['welcomeBannerTone'],
                      })
                    }
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="info">Biru Informasi</option>
                    <option value="success">Hijau Positif</option>
                    <option value="warning">Kuning Peringatan</option>
                    <option value="neutral">Netral Slate</option>
                  </select>
                </div>
                <textarea
                  rows={2}
                  value={draft.welcomeBannerMessage}
                  onChange={(e) => setDraft({ ...draft, welcomeBannerMessage: e.target.value })}
                  placeholder="Isi pesan pengumuman yang tampil kepada seluruh pengguna..."
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div className="space-y-2 border-t border-slate-100 pt-4">
                <p className="text-xs font-semibold text-slate-900">Bagian Halaman yang Ditampilkan</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs text-slate-700">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.showKpiCards}
                      onChange={(e) => setDraft({ ...draft, showKpiCards: e.target.checked })}
                    />
                    <span>Kartu Ringkasan KPI</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.showTrendCharts}
                      onChange={(e) => setDraft({ ...draft, showTrendCharts: e.target.checked })}
                    />
                    <span>Grafik Tren & Distribusi Unit</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.showBreakdownCards}
                      onChange={(e) => setDraft({ ...draft, showBreakdownCards: e.target.checked })}
                    />
                    <span>Kartu Kategori, Departemen & Urgensi</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.showComparisonTables}
                      onChange={(e) => setDraft({ ...draft, showComparisonTables: e.target.checked })}
                    />
                    <span>Tabel Perbandingan Perusahaan & Manager</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.showFooter}
                      onChange={(e) => setDraft({ ...draft, showFooter: e.target.checked })}
                    />
                    <span>Footer Aplikasi di Bawah Halaman</span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: SIDEBAR MENU LABELS & REPORT MODAL */}
          {activeTab === 'MENUS_MODAL' && (
            <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Teks Modal Buat Laporan</h2>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Judul Modal Laporan</label>
                    <input
                      type="text"
                      value={draft.reportModalTitle}
                      onChange={(e) => setDraft({ ...draft, reportModalTitle: e.target.value })}
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Subjudul Modal Laporan</label>
                    <input
                      type="text"
                      value={draft.reportModalSubtitle}
                      onChange={(e) => setDraft({ ...draft, reportModalSubtitle: e.target.value })}
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Label Kotak Laporan Rahasia</label>
                    <input
                      type="text"
                      value={draft.reportConfidentialLabel}
                      onChange={(e) => setDraft({ ...draft, reportConfidentialLabel: e.target.value })}
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Teks Tombol Kirim Laporan</label>
                    <input
                      type="text"
                      value={draft.reportSubmitButtonLabel}
                      onChange={(e) => setDraft({ ...draft, reportSubmitButtonLabel: e.target.value })}
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-900">Edit Nama Menu Sidebar</h3>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        menuLabels: { ...DEFAULT_MENU_LABELS },
                      }))
                    }
                    className="text-[11px] font-medium text-blue-800 hover:underline"
                  >
                    Reset Label Menu
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {Object.entries(DEFAULT_MENU_LABELS).map(([key, defVal]) => (
                    <div key={key}>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        {MENU_DESCRIPTIONS[key] || key}
                      </label>
                      <input
                        type="text"
                        value={draft.menuLabels[key] ?? defVal}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            menuLabels: { ...prev.menuLabels, [key]: e.target.value },
                          }))
                        }
                        className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </form>

        {/* Right Live Visual Preview */}
        <div className="space-y-4 xl:col-span-5">
          <div className="sticky top-20 space-y-4 rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Eye className="h-4 w-4 text-slate-500" />
                <span>Pratinjau Langsung (Live Preview)</span>
              </div>
              <span className="font-mono text-[10px] text-slate-400">
                {draft.appName}
              </span>
            </div>

            {/* Mini App Shell Preview */}
            <div
              className={`overflow-hidden border ${previewRadiusClass}`}
              style={{
                backgroundColor: draft.pageBgColor,
                borderColor: draft.cardBorderColor,
                color: draft.textColor,
              }}
            >
              <div className="flex min-h-[210px]">
                {/* Mini Sidebar */}
                <div
                  className="flex w-36 shrink-0 flex-col justify-between p-3"
                  style={{ backgroundColor: draft.sidebarBgColor, color: draft.sidebarTextColor }}
                >
                  <div>
                    <div className="flex items-center gap-1.5 border-b border-white/10 pb-2.5">
                      {draft.logoType === 'IMAGE' && draft.logoImageUrl ? (
                        <img
                          src={draft.logoImageUrl}
                          alt="Logo"
                          className="h-5 w-5 rounded object-contain bg-white/10"
                        />
                      ) : draft.logoType === 'INITIALS' ? (
                        <span
                          className="flex h-5 w-5 items-center justify-center rounded text-[9px] font-bold text-white"
                          style={{ backgroundColor: draft.accentColor }}
                        >
                          {draft.logoText || 'AV'}
                        </span>
                      ) : (
                        <Shield className="h-4 w-4 shrink-0" style={{ color: draft.accentColor }} />
                      )}
                      <span className="truncate text-[10px] font-bold tracking-tight">
                        {draft.appName || DEFAULT_UI_APPEARANCE.appName}
                      </span>
                    </div>
                    <div className="mt-2.5 space-y-1 text-[10px]">
                      <div
                        className="rounded px-2 py-1 font-semibold text-white"
                        style={{ backgroundColor: draft.sidebarActiveBgColor }}
                      >
                        {draft.menuLabels.DASHBOARD || 'Dashboard'}
                      </div>
                      <div className="rounded px-2 py-1 opacity-80">
                        {draft.menuLabels.REPORTS || 'Laporan Masuk'}
                      </div>
                      <div className="rounded px-2 py-1 opacity-80">
                        {draft.menuLabels.AI_ANALYSIS || 'Analisis AI'}
                      </div>
                    </div>
                  </div>
                  <p className="truncate text-[9px] opacity-60">{draft.groupName}</p>
                </div>

                {/* Mini Main Canvas */}
                <div className="flex flex-1 flex-col">
                  <div
                    className="flex items-center justify-between border-b px-3 py-2 text-[10px]"
                    style={{
                      backgroundColor: draft.topbarBgColor,
                      borderColor: draft.cardBorderColor,
                    }}
                  >
                    <span className="truncate font-semibold">{draft.groupName} / {draft.menuLabels.DASHBOARD}</span>
                    <span
                      className="rounded px-2 py-0.5 text-[9px] font-semibold text-white whitespace-nowrap"
                      style={{ backgroundColor: draft.primaryColor }}
                    >
                      {draft.topBarCreateButtonLabel}
                    </span>
                  </div>

                  <div className="space-y-2 p-3">
                    {draft.welcomeBannerEnabled && (
                      <div
                        className={`border px-2.5 py-1.5 text-[10px] ${previewRadiusClass} ${
                          draft.welcomeBannerTone === 'success'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                            : draft.welcomeBannerTone === 'warning'
                            ? 'border-amber-200 bg-amber-50 text-amber-900'
                            : draft.welcomeBannerTone === 'neutral'
                            ? 'border-slate-200 bg-slate-100 text-slate-900'
                            : 'border-blue-200 bg-blue-50 text-blue-950'
                        }`}
                      >
                        <p className="font-bold">{draft.welcomeBannerTitle}</p>
                        <p className="line-clamp-1 opacity-80">{draft.welcomeBannerMessage}</p>
                      </div>
                    )}

                    <p className="text-xs font-bold">{draft.executiveTitle}</p>
                    <div className="grid grid-cols-3 gap-1.5">
                      {['Total', 'Proses', 'Selesai'].map((lbl, idx) => (
                        <div
                          key={lbl}
                          className={`border p-2 ${previewRadiusClass}`}
                          style={{
                            backgroundColor: draft.cardBgColor,
                            borderColor: draft.cardBorderColor,
                          }}
                        >
                          <p className="text-[9px] opacity-60">{lbl}</p>
                          <p
                            className="font-mono text-xs font-bold"
                            style={{ color: idx === 1 ? draft.accentColor : draft.textColor }}
                          >
                            {idx === 0 ? 12 : idx === 1 ? 4 : 8}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Mini Login Card Preview */}
            <div className={`overflow-hidden border border-slate-200 ${previewRadiusClass}`}>
              <div className="grid grid-cols-2">
                <div
                  className="relative flex flex-col justify-between p-3 text-white"
                  style={{ backgroundColor: draft.heroOverlayColor }}
                >
                  <div>
                    <p className="text-[10px] font-bold">{draft.appName}</p>
                    <p className="text-[8px] opacity-75">{draft.appTagline}</p>
                  </div>
                  <div className="my-2">
                    <p className="line-clamp-2 text-[10px] font-bold leading-snug">{draft.heroHeadline}</p>
                  </div>
                  <p className="truncate text-[8px] opacity-70">{draft.heroFooterLeft}</p>
                </div>
                <div className="bg-white p-3">
                  <p className="text-[11px] font-bold text-slate-900">{draft.loginTitle}</p>
                  <p className="text-[9px] text-slate-500">{draft.loginSubtitle}</p>
                  <div className="mt-2 space-y-1.5">
                    <div className="h-4 rounded border border-slate-200 bg-slate-50" />
                    <div className="h-4 rounded border border-slate-200 bg-slate-50" />
                    <div
                      className="rounded py-1 text-center text-[9px] font-semibold text-white"
                      style={{ backgroundColor: draft.primaryColor }}
                    >
                      {draft.loginButtonText}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
