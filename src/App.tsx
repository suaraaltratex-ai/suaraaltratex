import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  FileText,
  SearchCheck,
  Sparkles,
  BarChart3,
  Building2,
  Layers,
  Users,
  KeyRound,
  Cpu,
  Coins,
  ScrollText,
  Settings,
  DatabaseBackup,
  LogOut,
  Bell,
  Menu,
  X,
  PlusCircle,
  MessageSquare,
  UserCircle,
  Clock,
  Shield,
  Palette,
} from 'lucide-react';
import { apiRequest, setAuthToken } from './lib/api.ts';
import {
  applyAppearanceToDocument,
  loadCachedAppearance,
  mergeAppearance,
  saveCachedAppearance,
  type UiAppearanceConfig,
} from './lib/appearance.ts';
import type { AuthUser, Company, Department, RoleCode } from './types.ts';
import { AuthPortal } from './components/AuthPortal.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { ReportsWorkspace } from './components/ReportsWorkspace.tsx';
import { ReportFormModal } from './components/ReportFormModal.tsx';
import { AiCenterView } from './components/AiCenterView.tsx';
import { OrgAdminView } from './components/OrgAdminView.tsx';
import { AppearanceEditorView } from './components/AppearanceEditorView.tsx';

type NavKey =
  | 'DASHBOARD'
  | 'REPORTS'
  | 'INVESTIGATIONS'
  | 'AI_ANALYSIS'
  | 'RECAP'
  | 'COMPANIES'
  | 'DEPARTMENTS'
  | 'USERS'
  | 'ROLES'
  | 'AI_CENTER'
  | 'AI_TOKENS'
  | 'AUDIT'
  | 'APPEARANCE'
  | 'SETTINGS'
  | 'BACKUP'
  | 'ANALYZE_COMPANIES'
  | 'EVAL_MANAGERS'
  | 'SLA_EVAL'
  | 'TRIAGE'
  | 'PROFILE';

interface NavItem {
  key: NavKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  action?: 'OPEN_CREATE_MODAL';
}

const ROLE_MENUS: Record<RoleCode, NavItem[]> = {
  SUPERADMIN: [
    { key: 'DASHBOARD', label: 'Dashboard', icon: LayoutDashboard },
    { key: 'REPORTS', label: 'Laporan Masuk', icon: FileText },
    { key: 'INVESTIGATIONS', label: 'Investigasi', icon: SearchCheck },
    { key: 'AI_ANALYSIS', label: 'Analisis AI', icon: Sparkles },
    { key: 'RECAP', label: 'Rekap dan Evaluasi', icon: BarChart3 },
    { key: 'COMPANIES', label: 'Manajemen Perusahaan', icon: Building2 },
    { key: 'DEPARTMENTS', label: 'Manajemen Departemen', icon: Layers },
    { key: 'USERS', label: 'Manajemen Pengguna', icon: Users },
    { key: 'ROLES', label: 'Role dan Permission', icon: KeyRound },
    { key: 'AI_CENTER', label: 'AI Integration Center', icon: Cpu },
    { key: 'AI_TOKENS', label: 'Token dan Biaya AI', icon: Coins },
    { key: 'AUDIT', label: 'Audit Log', icon: ScrollText },
    { key: 'APPEARANCE', label: 'Tampilan Website', icon: Palette },
    { key: 'SETTINGS', label: 'Pengaturan Sistem', icon: Settings },
    { key: 'BACKUP', label: 'Backup dan Keamanan', icon: DatabaseBackup },
    { key: 'PROFILE', label: 'Profil', icon: UserCircle },
  ],
  OWNER: [
    { key: 'DASHBOARD', label: 'Dashboard Eksekutif', icon: LayoutDashboard },
    { key: 'REPORTS', label: 'Seluruh Laporan', icon: FileText },
    { key: 'AI_ANALYSIS', label: 'Analisis AI', icon: Sparkles },
    { key: 'ANALYZE_COMPANIES', label: 'Analisis Perusahaan', icon: Building2 },
    { key: 'EVAL_MANAGERS', label: 'Evaluasi Manager', icon: Users },
    { key: 'INVESTIGATIONS', label: 'Investigasi & Tindak Lanjut', icon: SearchCheck },
    { key: 'RECAP', label: 'Rekap dan Ekspor', icon: BarChart3 },
    { key: 'PROFILE', label: 'Profil', icon: UserCircle },
  ],
  MANAGER: [
    { key: 'DASHBOARD', label: 'Dashboard Unit', icon: LayoutDashboard },
    { key: 'REPORTS', label: 'Laporan Masuk', icon: FileText },
    { key: 'INVESTIGATIONS', label: 'Investigasi', icon: SearchCheck },
    { key: 'AI_ANALYSIS', label: 'Analisis Unit AI', icon: Sparkles },
    { key: 'SLA_EVAL', label: 'Evaluasi SLA', icon: Clock },
    { key: 'PROFILE', label: 'Profil', icon: UserCircle },
  ],
  ADMIN: [
    { key: 'DASHBOARD', label: 'Dashboard Administrasi', icon: LayoutDashboard },
    { key: 'TRIAGE', label: 'Verifikasi Laporan', icon: SearchCheck },
    { key: 'REPORTS', label: 'Distribusi Laporan', icon: FileText },
    { key: 'COMPANIES', label: 'Data Master Unit', icon: Building2 },
    { key: 'RECAP', label: 'Rekap Administrasi', icon: BarChart3 },
    { key: 'PROFILE', label: 'Profil', icon: UserCircle },
  ],
  EMPLOYEE: [
    { key: 'DASHBOARD', label: 'Dashboard', icon: LayoutDashboard },
    { key: 'REPORTS', label: 'Buat Laporan', icon: PlusCircle, action: 'OPEN_CREATE_MODAL' },
    { key: 'REPORTS', label: 'Riwayat Laporan', icon: FileText },
    { key: 'TRIAGE', label: 'Percakapan', icon: MessageSquare },
    { key: 'PROFILE', label: 'Profil', icon: UserCircle },
  ],
};

interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string;
  report_id: number | null;
  is_read: number;
  created_at: string;
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [appearance, setAppearance] = useState<UiAppearanceConfig>(() => loadCachedAppearance());

  const [activeNav, setActiveNav] = useState<NavKey>('DASHBOARD');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [preselectedCompanyId, setPreselectedCompanyId] = useState<number | null>(null);

  const [companies, setCompanies] = useState<Company[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [specialRecipients, setSpecialRecipients] = useState<string[]>([]);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const updateAppearanceState = useCallback((next: UiAppearanceConfig) => {
    const merged = mergeAppearance(next);
    setAppearance(merged);
    saveCachedAppearance(merged);
    applyAppearanceToDocument(merged);
  }, []);

  useEffect(() => {
    applyAppearanceToDocument(appearance);
  }, [appearance]);

  const loadDirectoryAndAppearance = useCallback(async () => {
    try {
      const [dir, appRes] = await Promise.all([
        apiRequest<{
          companies: Company[];
          departments: Department[];
          specialRecipients: string[];
        }>('/api/org/public-directory'),
        apiRequest<{ appearance: UiAppearanceConfig }>('/api/org/public-appearance'),
      ]);
      setCompanies(dir.companies);
      setDepartments(dir.departments);
      setSpecialRecipients(dir.specialRecipients);
      if (appRes.appearance) {
        updateAppearanceState(appRes.appearance);
      }
    } catch {
      // ignore if directory/appearance not yet available
    }
  }, [updateAppearanceState]);

  const loadNotifications = useCallback(async () => {
    if (!currentUser) return;
    try {
      const res = await apiRequest<{ notifications: NotificationItem[] }>('/api/admin/notifications');
      setNotifications(res.notifications);
    } catch {
      // ignore
    }
  }, [currentUser]);

  useEffect(() => {
    void loadDirectoryAndAppearance();
  }, [loadDirectoryAndAppearance, refreshTick]);

  useEffect(() => {
    if (currentUser) {
      void loadNotifications();
    }
  }, [currentUser, loadNotifications, refreshTick]);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.is_read).length, [notifications]);

  const handleLogout = async () => {
    try {
      if (currentUser) {
        await apiRequest('/api/auth/logout', { method: 'POST' });
      }
    } catch {
      // ignore
    } finally {
      setAuthToken(null);
      setCurrentUser(null);
      setActiveNav('DASHBOARD');
    }
  };

  const handleMarkAllRead = async () => {
    await apiRequest('/api/admin/notifications/read-all', { method: 'POST' });
    await loadNotifications();
  };

  // Auth Entry Screen
  if (!currentUser) {
    return (
      <AuthPortal
        appearance={appearance}
        onAuthenticated={(user) => {
          setCurrentUser(user);
          setActiveNav('DASHBOARD');
          setRefreshTick((t) => t + 1);
        }}
      />
    );
  }

  const getMenuLabel = (item: NavItem) => {
    if (item.action === 'OPEN_CREATE_MODAL') {
      return appearance.topBarCreateButtonLabel || item.label;
    }
    return appearance.menuLabels[item.key] || item.label;
  };

  const menuItems = ROLE_MENUS[currentUser.roleCode];
  const activeMenuItem = menuItems.find((m) => m.key === activeNav && !m.action);
  const currentMenuLabel = activeMenuItem ? getMenuLabel(activeMenuItem) : 'Workspace';

  const renderBrandMark = () => {
    if (appearance.logoType === 'IMAGE' && appearance.logoImageUrl) {
      return (
        <img
          src={appearance.logoImageUrl}
          alt={appearance.appName}
          className="h-6 w-6 shrink-0 rounded object-contain bg-white/10"
        />
      );
    }
    if (appearance.logoType === 'INITIALS') {
      return (
        <span
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[10px] font-bold text-white"
          style={{ backgroundColor: appearance.sidebarActiveBgColor }}
        >
          {appearance.logoText || 'AV'}
        </span>
      );
    }
    return <Shield className="h-5 w-5 shrink-0" style={{ color: '#93c5fd' }} />;
  };

  return (
    <div
      className="flex min-h-screen"
      style={{
        backgroundColor: appearance.pageBgColor,
        color: appearance.textColor,
      }}
    >
      {/* Desktop Sidebar */}
      <aside
        className="hidden w-64 shrink-0 flex-col border-r border-slate-200 lg:flex"
        style={{
          backgroundColor: appearance.sidebarBgColor,
          color: appearance.sidebarTextColor,
        }}
      >
        <div className="flex items-center gap-2.5 border-b border-white/10 px-5 py-4">
          {renderBrandMark()}
          <span className="font-display text-base font-bold tracking-tight whitespace-nowrap truncate">
            {appearance.appName}
          </span>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
          {menuItems.map((item, idx) => {
            const Icon = item.icon;
            const active = !item.action && activeNav === item.key;
            return (
              <button
                key={`${item.key}-${idx}`}
                type="button"
                onClick={() => {
                  if (item.action === 'OPEN_CREATE_MODAL') {
                    setPreselectedCompanyId(null);
                    setShowCreateModal(true);
                  } else {
                    setActiveNav(item.key);
                  }
                }}
                className={`flex w-full items-center gap-2.5 rounded-md px-3 ${
                  appearance.compactMode ? 'py-1.5' : 'py-2'
                } text-left text-xs font-medium transition-colors whitespace-nowrap ${
                  active ? 'text-white' : 'opacity-80 hover:bg-white/10 hover:opacity-100'
                }`}
                style={active ? { backgroundColor: appearance.sidebarActiveBgColor } : undefined}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{getMenuLabel(item)}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4 text-xs">
          <button
            type="button"
            onClick={() => setActiveNav('PROFILE')}
            className="w-full rounded-md p-1.5 -mx-1.5 text-left transition-colors hover:bg-white/10"
            title="Buka Profil & Ubah Password"
          >
            <p className="truncate font-semibold">{currentUser.name}</p>
            <p className="mt-0.5 truncate text-[11px] opacity-70">
              {currentUser.roleCode} · {currentUser.companyName || appearance.groupName}
            </p>
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-white/20 px-3 py-1.5 text-xs font-medium hover:bg-white/10"
          >
            <LogOut className="h-3.5 w-3.5" />
            Keluar
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileMenuOpen(false)} />
          <aside
            className="relative z-10 flex w-64 flex-col"
            style={{
              backgroundColor: appearance.sidebarBgColor,
              color: appearance.sidebarTextColor,
            }}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div className="flex items-center gap-2">
                {renderBrandMark()}
                <span className="font-display text-base font-bold truncate">{appearance.appName}</span>
              </div>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="opacity-75">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
              {menuItems.map((item, idx) => {
                const Icon = item.icon;
                const active = !item.action && activeNav === item.key;
                return (
                  <button
                    key={`${item.key}-${idx}`}
                    type="button"
                    onClick={() => {
                      if (item.action === 'OPEN_CREATE_MODAL') {
                        setPreselectedCompanyId(null);
                        setShowCreateModal(true);
                      } else {
                        setActiveNav(item.key);
                      }
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-medium ${
                      active ? 'text-white' : 'opacity-80 hover:bg-white/10'
                    }`}
                    style={active ? { backgroundColor: appearance.sidebarActiveBgColor } : undefined}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{getMenuLabel(item)}</span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-white/10 p-4 text-xs">
              <button
                type="button"
                onClick={() => {
                  setActiveNav('PROFILE');
                  setMobileMenuOpen(false);
                }}
                className="mb-3 w-full rounded-md p-1.5 -mx-1.5 text-left transition-colors hover:bg-white/10"
              >
                <p className="truncate font-semibold">{currentUser.name}</p>
                <p className="mt-0.5 truncate text-[11px] opacity-70">
                  {currentUser.roleCode} · {currentUser.companyName || appearance.groupName}
                </p>
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="flex w-full items-center justify-center gap-1.5 rounded-md border border-white/20 px-3 py-2 text-xs font-medium"
              >
                <LogOut className="h-3.5 w-3.5" />
                Keluar
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: Breadcrumb on Left, Primary Actions on Right */}
        <header
          className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b px-4 py-3 sm:px-6"
          style={{
            backgroundColor: appearance.topbarBgColor,
            borderColor: appearance.cardBorderColor,
          }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Buka Menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 truncate text-xs text-slate-500">
              <span className="font-medium text-slate-700 whitespace-nowrap">{appearance.groupName}</span>
              <span>/</span>
              <span className="truncate font-semibold text-slate-900">{currentMenuLabel}</span>
            </div>
          </div>

          <div className="relative flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowNotifications((s) => !s)}
              className="relative inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Bell className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Notifikasi</span>
              {unreadCount > 0 && (
                <span className="font-mono font-bold text-red-700 tabular-nums">({unreadCount})</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setPreselectedCompanyId(null);
                setShowCreateModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap shrink-0"
              style={{ backgroundColor: appearance.primaryColor }}
            >
              <PlusCircle className="h-3.5 w-3.5" />
              {appearance.topBarCreateButtonLabel || 'Buat Laporan'}
            </button>

            {showNotifications && (
              <div className="absolute right-0 top-11 z-30 w-80 rounded-lg border border-slate-200 bg-white shadow-lg sm:w-96">
                <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
                  <span className="text-xs font-semibold text-slate-900">Notifikasi Sistem</span>
                  <button
                    type="button"
                    onClick={() => void handleMarkAllRead()}
                    className="text-[11px] font-medium text-blue-800 hover:underline"
                  >
                    Tandai Semua Dibaca
                  </button>
                </div>
                <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                  {notifications.length === 0 ? (
                    <p className="p-4 text-center text-xs text-slate-500">Belum ada notifikasi.</p>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        onClick={async () => {
                          await apiRequest(`/api/admin/notifications/${n.id}/read`, { method: 'PATCH' });
                          await loadNotifications();
                        }}
                        className={`cursor-pointer px-4 py-3 text-xs hover:bg-slate-50 ${
                          !n.is_read ? 'bg-blue-50/40' : ''
                        }`}
                      >
                        <p className="font-semibold text-slate-900">{n.title}</p>
                        <p className="mt-0.5 text-slate-600">{n.message}</p>
                        <p className="mt-1 font-mono text-[10px] text-slate-400 tabular-nums">
                          {new Date(n.created_at).toLocaleString('id-ID')}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Active View Content */}
        <main className={`mx-auto w-full max-w-[1440px] flex-1 ${appearance.compactMode ? 'p-3 sm:p-4' : 'p-4 sm:p-6'}`}>
          {(activeNav === 'DASHBOARD' ||
            activeNav === 'RECAP' ||
            activeNav === 'ANALYZE_COMPANIES' ||
            activeNav === 'EVAL_MANAGERS') && (
            <DashboardView
              key={`${activeNav}-${refreshTick}`}
              currentUser={currentUser}
              companies={companies}
              departments={departments}
              appearance={appearance}
              onCreateReport={() => {
                setPreselectedCompanyId(null);
                setShowCreateModal(true);
              }}
              onSelectCompanyForReport={(companyId) => {
                setPreselectedCompanyId(companyId);
                setShowCreateModal(true);
              }}
              focusMode={
                activeNav === 'ANALYZE_COMPANIES'
                  ? 'COMPANIES'
                  : activeNav === 'EVAL_MANAGERS'
                  ? 'MANAGERS'
                  : activeNav === 'RECAP'
                  ? 'RECAP'
                  : 'EXECUTIVE'
              }
            />
          )}

          {(activeNav === 'REPORTS' || activeNav === 'INVESTIGATIONS' || activeNav === 'TRIAGE') && (
            <ReportsWorkspace
              key={`${activeNav}-${refreshTick}`}
              currentUser={currentUser}
              companies={companies}
              departments={departments}
              onCreateReport={() => {
                setPreselectedCompanyId(null);
                setShowCreateModal(true);
              }}
              onReportsChanged={() => setRefreshTick((t) => t + 1)}
              defaultTab={
                activeNav === 'INVESTIGATIONS'
                  ? 'INVESTIGATION'
                  : activeNav === 'TRIAGE'
                  ? currentUser.roleCode === 'EMPLOYEE'
                    ? 'CHAT'
                    : 'TRIAGE'
                  : 'ALL'
              }
            />
          )}

          {activeNav === 'AI_ANALYSIS' && (
            <AiCenterView currentUser={currentUser} companies={companies} mode="ANALYSIS" />
          )}
          {activeNav === 'AI_CENTER' && (
            <AiCenterView currentUser={currentUser} companies={companies} mode="INTEGRATION" />
          )}
          {activeNav === 'AI_TOKENS' && (
            <AiCenterView currentUser={currentUser} companies={companies} mode="TOKENS" />
          )}

          {activeNav === 'APPEARANCE' && currentUser.roleCode === 'SUPERADMIN' && (
            <AppearanceEditorView
              appearance={appearance}
              onSaved={(next) => {
                updateAppearanceState(next);
                setRefreshTick((t) => t + 1);
              }}
            />
          )}

          {(activeNav === 'COMPANIES' ||
            activeNav === 'DEPARTMENTS' ||
            activeNav === 'USERS' ||
            activeNav === 'ROLES' ||
            activeNav === 'SLA_EVAL' ||
            activeNav === 'AUDIT' ||
            activeNav === 'SETTINGS' ||
            activeNav === 'BACKUP' ||
            activeNav === 'PROFILE') && (
            <OrgAdminView
              currentUser={currentUser}
              section={activeNav === 'SLA_EVAL' ? 'SLA' : activeNav}
              onOrgChanged={() => setRefreshTick((t) => t + 1)}
              onUserUpdated={(u) => setCurrentUser(u)}
            />
          )}
        </main>

        {appearance.showFooter && appearance.footerText && (
          <footer
            className="border-t px-6 py-3 text-center text-[11px] text-slate-500"
            style={{
              backgroundColor: appearance.topbarBgColor,
              borderColor: appearance.cardBorderColor,
            }}
          >
            {appearance.footerText}
          </footer>
        )}
      </div>

      <ReportFormModal
        isOpen={showCreateModal}
        onClose={() => {
          setShowCreateModal(false);
          setPreselectedCompanyId(null);
        }}
        companies={companies}
        departments={departments}
        specialRecipients={specialRecipients}
        currentUser={currentUser}
        appearance={appearance}
        defaultCompanyId={preselectedCompanyId}
        onSuccess={() => setRefreshTick((t) => t + 1)}
      />
    </div>
  );
}
