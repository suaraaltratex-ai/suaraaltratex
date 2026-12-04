import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Users, Shield, FileDown, RefreshCw, Pencil, Eye, EyeOff, Search, X, AlertTriangle, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  REPORT_CATEGORIES,
  REPORT_URGENCIES,
  type AuthUser,
  type Company,
  type Department,
  type RoleCode,
} from '../types.ts';

interface OrgAdminViewProps {
  currentUser: AuthUser;
  section:
    | 'COMPANIES'
    | 'DEPARTMENTS'
    | 'USERS'
    | 'ROLES'
    | 'SLA'
    | 'AUDIT'
    | 'SETTINGS'
    | 'BACKUP'
    | 'PROFILE';
  onOrgChanged?: () => void;
  onUserUpdated?: (user: AuthUser) => void;
}

export const OrgAdminView: React.FC<OrgAdminViewProps> = ({
  currentUser,
  section,
  onOrgChanged,
  onUserUpdated,
}) => {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [users, setUsers] = useState<
    Array<{
      id: number;
      name: string;
      email: string;
      role_code: RoleCode;
      company_id: number | null;
      company_name: string | null;
      department_id: number | null;
      department_name: string | null;
      job_title: string | null;
      is_active: number;
    }>
  >([]);
  const [rolesData, setRolesData] = useState<{
    roles: Array<{ code: string; name: string; description: string }>;
    permissions: Array<{ code: string; module: string; description: string }>;
    links: Array<{ role_code: string; permission_code: string }>;
  } | null>(null);

  const [slaRules, setSlaRules] = useState<
    Array<{
      id: number;
      category: string;
      urgency: string;
      first_response_hours: number;
      investigation_hours: number;
      resolution_hours: number;
      reminder_before_hours: number;
      auto_escalate_to_owner: number;
    }>
  >([]);
  const [escalations, setEscalations] = useState<
    Array<{
      id: number;
      ticket_number: string;
      company_name: string;
      escalated_from_role: string;
      escalated_to_role: string;
      reason: string;
      created_at: string;
    }>
  >([]);
  const [breakGlassQueue, setBreakGlassQueue] = useState<
    Array<{
      id: number;
      report_id: number;
      ticket_number: string;
      requester_name: string;
      requester_role: string;
      reason: string;
      status: string;
      created_at: string;
    }>
  >([]);
  const [auditLogs, setAuditLogs] = useState<
    Array<{
      id: number;
      user_email: string | null;
      user_role: string | null;
      action: string;
      object_type: string;
      object_id: string | null;
      reason: string | null;
      created_at: string;
    }>
  >([]);
  const [settings, setSettings] = useState<Record<string, unknown>>({});

  // Form drafts
  const [newCompCode, setNewCompCode] = useState('');
  const [newCompName, setNewCompName] = useState('');
  const [newCompType, setNewCompType] = useState('PERUSAHAAN');
  const [newCompShowFrontend, setNewCompShowFrontend] = useState(true);
  const [newCompBadge, setNewCompBadge] = useState('');
  const [newCompDesc, setNewCompDesc] = useState('');
  const [newCompContact, setNewCompContact] = useState('');

  const [editingCompany, setEditingCompany] = useState<{
    id: number;
    code: string;
    name: string;
    unit_type: string;
    is_active: boolean;
    show_on_frontend: boolean;
    frontend_badge: string;
    frontend_description: string;
    contact_info: string;
  } | null>(null);

  const [newDeptCompanyId, setNewDeptCompanyId] = useState('');
  const [newDeptCode, setNewDeptCode] = useState('');
  const [newDeptName, setNewDeptName] = useState('');

  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPass, setNewUserPass] = useState('');
  const [newUserRole, setNewUserRole] = useState<RoleCode>('EMPLOYEE');
  const [newUserCompanyId, setNewUserCompanyId] = useState('');
  const [newUserDeptId, setNewUserDeptId] = useState('');
  const [newUserJobTitle, setNewUserJobTitle] = useState('');

  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('');
  const [editingUser, setEditingUser] = useState<{
    id: number;
    name: string;
    email: string;
    roleCode: RoleCode;
    companyId: string;
    departmentId: string;
    jobTitle: string;
    isActive: boolean;
    newPassword: string;
  } | null>(null);

  const [slaCategory, setSlaCategory] = useState('ALL');
  const [slaUrgency, setSlaUrgency] = useState('TINGGI');
  const [slaFirst, setSlaFirst] = useState(6);
  const [slaInv, setSlaInv] = useState(24);
  const [slaRes, setSlaRes] = useState(72);

  const [auditActionFilter, setAuditActionFilter] = useState('');

  const [profileName, setProfileName] = useState(currentUser.name);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);

  const [specialRecipientsText, setSpecialRecipientsText] = useState('');
  const [retentionDays, setRetentionDays] = useState(730);
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [telegramEnabled, setTelegramEnabled] = useState(false);

  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetIncludeUsers, setResetIncludeUsers] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setError(null);
    try {
      if (['COMPANIES', 'DEPARTMENTS', 'USERS'].includes(section)) {
        const [compRes, deptRes] = await Promise.all([
          apiRequest<{ companies: Company[] }>('/api/org/companies'),
          apiRequest<{ departments: Department[] }>('/api/org/departments'),
        ]);
        setCompanies(compRes.companies);
        setDepartments(deptRes.departments);
        if (!newDeptCompanyId && compRes.companies[0]) setNewDeptCompanyId(String(compRes.companies[0].id));
        if (!newUserCompanyId && compRes.companies[0]) setNewUserCompanyId(String(compRes.companies[0].id));
      }
      if (section === 'USERS') {
        const res = await apiRequest<{ users: typeof users }>('/api/org/users');
        setUsers(res.users);
      }
      if (section === 'ROLES') {
        const res = await apiRequest<NonNullable<typeof rolesData>>('/api/org/roles');
        setRolesData(res);
      }
      if (section === 'SLA') {
        const [rulesRes, escRes] = await Promise.all([
          apiRequest<{ rules: typeof slaRules }>('/api/admin/sla-rules'),
          apiRequest<{ escalations: typeof escalations }>('/api/admin/escalations'),
        ]);
        setSlaRules(rulesRes.rules);
        setEscalations(escRes.escalations);
        if (['SUPERADMIN', 'OWNER'].includes(currentUser.roleCode)) {
          const bgRes = await apiRequest<{ requests: typeof breakGlassQueue }>('/api/admin/break-glass-requests');
          setBreakGlassQueue(bgRes.requests);
        }
      }
      if (section === 'AUDIT') {
        const q = auditActionFilter ? `?action=${encodeURIComponent(auditActionFilter)}` : '';
        const res = await apiRequest<{ logs: typeof auditLogs }>(`/api/admin/audit-logs${q}`);
        setAuditLogs(res.logs);
      }
      if (section === 'SETTINGS') {
        const res = await apiRequest<{ settings: Record<string, unknown> }>('/api/admin/settings');
        setSettings(res.settings);
        const sr = Array.isArray(res.settings.special_recipients)
          ? (res.settings.special_recipients as string[]).join(', ')
          : '';
        setSpecialRecipientsText(sr);
        setRetentionDays(Number(res.settings.retention_days || 730));
        setEmailEnabled(Boolean((res.settings.email_notifications as { enabled?: boolean })?.enabled));
        setTelegramEnabled(Boolean((res.settings.telegram_notifications as { enabled?: boolean })?.enabled));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data.');
    }
  }, [section, auditActionFilter, currentUser.roleCode, newDeptCompanyId, newUserCompanyId]);

  useEffect(() => {
    setError(null);
    setNotice(null);
  }, [section]);

  useEffect(() => {
    setProfileName(currentUser.name);
  }, [currentUser.name]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/org/companies', {
        method: 'POST',
        body: JSON.stringify({
          code: newCompCode,
          name: newCompName,
          unit_type: newCompType,
          show_on_frontend: newCompShowFrontend,
          frontend_badge: newCompBadge,
          frontend_description: newCompDesc,
          contact_info: newCompContact,
        }),
      });
      setNewCompCode('');
      setNewCompName('');
      setNewCompBadge('');
      setNewCompDesc('');
      setNewCompContact('');
      setNewCompShowFrontend(true);
      setNotice('Perusahaan baru berhasil ditambahkan.');
      await loadData();
      onOrgChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah perusahaan.');
    }
  };

  const handleSaveEditCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCompany) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/org/companies/${editingCompany.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          code: editingCompany.code,
          name: editingCompany.name,
          unit_type: editingCompany.unit_type,
          is_active: editingCompany.is_active,
          show_on_frontend: editingCompany.show_on_frontend,
          frontend_badge: editingCompany.frontend_badge,
          frontend_description: editingCompany.frontend_description,
          contact_info: editingCompany.contact_info,
        }),
      });
      setEditingCompany(null);
      setNotice('Data perusahaan & tampilan frontend user berhasil diperbarui.');
      await loadData();
      onOrgChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan perubahan perusahaan.');
    }
  };

  const handleToggleCompanyFrontend = async (c: Company) => {
    setError(null);
    setNotice(null);
    try {
      const currentlyShown = Boolean(c.show_on_frontend ?? 1);
      await apiRequest(`/api/org/companies/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ show_on_frontend: !currentlyShown }),
      });
      setNotice(
        !currentlyShown
          ? `${c.name} kini ditampilkan di frontend user.`
          : `${c.name} disembunyikan dari direktori frontend user.`
      );
      await loadData();
      onOrgChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah tampilan frontend unit.');
    }
  };

  const handleToggleCompany = async (c: Company) => {
    setError(null);
    try {
      await apiRequest(`/api/org/companies/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !c.is_active }),
      });
      setNotice(
        c.is_active
          ? `${c.name} dinonaktifkan (riwayat laporan tetap tersimpan).`
          : `${c.name} diaktifkan kembali.`
      );
      await loadData();
      onOrgChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah status perusahaan.');
    }
  };

  const handleCreateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/org/departments', {
        method: 'POST',
        body: JSON.stringify({
          companyId: Number(newDeptCompanyId),
          code: newDeptCode,
          name: newDeptName,
        }),
      });
      setNewDeptCode('');
      setNewDeptName('');
      setNotice('Departemen ditambahkan.');
      await loadData();
      onOrgChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah departemen.');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/org/users', {
        method: 'POST',
        body: JSON.stringify({
          name: newUserName,
          email: newUserEmail,
          password: newUserPass,
          roleCode: newUserRole,
          companyId: newUserCompanyId ? Number(newUserCompanyId) : null,
          departmentId: newUserDeptId ? Number(newUserDeptId) : null,
          jobTitle: newUserJobTitle || null,
        }),
      });
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPass('');
      setNewUserJobTitle('');
      setNotice('Akun pengguna berhasil dibuat.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat akun pengguna.');
    }
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setError(null);
    setNotice(null);
    try {
      const payload: Record<string, unknown> = {
        name: editingUser.name.trim(),
        email: editingUser.email.trim(),
        companyId: editingUser.companyId ? Number(editingUser.companyId) : null,
        departmentId: editingUser.departmentId ? Number(editingUser.departmentId) : null,
        jobTitle: editingUser.jobTitle.trim() || null,
      };
      if (editingUser.roleCode !== 'SUPERADMIN') {
        payload.roleCode = editingUser.roleCode;
      }
      if (editingUser.id !== currentUser.id) {
        payload.is_active = editingUser.isActive;
      }
      if (editingUser.newPassword.trim()) {
        payload.newPassword = editingUser.newPassword;
      }

      const res = await apiRequest<{ user: (typeof users)[number] }>(`/api/org/users/${editingUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });

      if (editingUser.id === currentUser.id && res.user) {
        onUserUpdated?.({
          ...currentUser,
          name: res.user.name,
          email: res.user.email,
          companyId: res.user.company_id,
          companyName: res.user.company_name,
          departmentId: res.user.department_id,
          departmentName: res.user.department_name,
        });
      }

      setEditingUser(null);
      setNotice(`Data pengguna ${res.user.name} berhasil diperbarui.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan perubahan pengguna.');
    }
  };

  const handleToggleUserActive = async (u: (typeof users)[number]) => {
    setError(null);
    try {
      await apiRequest(`/api/org/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !u.is_active }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui status pengguna.');
    }
  };

  const handleToggleRolePermission = async (roleCode: string, permCode: string) => {
    if (!rolesData) return;
    const currentPerms = rolesData.links
      .filter((l) => l.role_code === roleCode)
      .map((l) => l.permission_code);
    const nextPerms = currentPerms.includes(permCode)
      ? currentPerms.filter((p) => p !== permCode)
      : [...currentPerms, permCode];

    try {
      await apiRequest(`/api/org/roles/${roleCode}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissionCodes: nextPerms }),
      });
      await loadData();
      setNotice(`Hak akses role ${roleCode} diperbarui.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah permission.');
    }
  };

  const handleSaveSlaRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/admin/sla-rules', {
        method: 'POST',
        body: JSON.stringify({
          category: slaCategory,
          urgency: slaUrgency,
          first_response_hours: slaFirst,
          investigation_hours: slaInv,
          resolution_hours: slaRes,
        }),
      });
      setNotice('Kebijakan SLA berhasil disimpan.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan SLA.');
    }
  };

  const handleEvaluateSlaNow = async () => {
    try {
      const res = await apiRequest<{ evaluated: number; escalated: number; reminded: number }>(
        '/api/admin/escalations/evaluate',
        { method: 'POST' }
      );
      setNotice(
        `Evaluasi SLA selesai: ${res.evaluated} tiket diperiksa, ${res.escalated} eskalasi baru, ${res.reminded} pengingat.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengevaluasi SLA.');
    }
  };

  const handleApproveBreakGlass = async (reportId: number, reqId: number) => {
    setError(null);
    try {
      const res = await apiRequest<{ identity: { name: string; email: string } | null; message?: string }>(
        `/api/reports/${reportId}/break-glass/${reqId}/approve`,
        { method: 'POST' }
      );
      if (res.identity) {
        setNotice(`Identitas tereskalasi: ${res.identity.name} (${res.identity.email}) — Tercatat di Audit Log.`);
      } else {
        setNotice(res.message || 'Disetujui.');
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyetujui permintaan.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          settings: {
            ...settings,
            special_recipients: specialRecipientsText
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            retention_days: retentionDays,
            email_notifications: { enabled: emailEnabled },
            telegram_notifications: { enabled: telegramEnabled },
          },
        }),
      });
      setNotice('Pengaturan sistem berhasil diperbarui.');
      onOrgChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    }
  };

  const handleDownloadBackup = async () => {
    try {
      const data = await apiRequest<Record<string, unknown>>('/api/admin/backup/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `altratex-voice-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice('Snapshot backup basis data berhasil diunduh.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh backup.');
    }
  };

  const handleResetTrialData = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (resetConfirmText.trim().toUpperCase() !== 'RESET DATA') {
      setError('Ketik persis "RESET DATA" pada kolom konfirmasi.');
      return;
    }
    if (!resetPassword) {
      setError('Masukkan kata sandi Superadmin Anda untuk melanjutkan.');
      return;
    }
    setResetBusy(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        deleted: {
          reports: number;
          messages: number;
          attachments: number;
          aiResults: number;
          aiLogs: number;
          usersDeleted: number;
        };
      }>('/api/admin/reset-trial-data', {
        method: 'POST',
        body: JSON.stringify({
          confirmText: resetConfirmText.trim().toUpperCase(),
          password: resetPassword,
          includeNonSuperadminUsers: resetIncludeUsers,
        }),
      });
      setResetConfirmText('');
      setResetPassword('');
      setResetIncludeUsers(false);
      setNotice(
        `Reset data selesai: ${res.deleted.reports} laporan, ${res.deleted.messages} percakapan, ${res.deleted.attachments} lampiran, ${res.deleted.aiResults} hasil AI, dan ${res.deleted.usersDeleted} akun non-Superadmin telah dihapus.`
      );
      onOrgChanged?.();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mereset data uji coba.');
    } finally {
      setResetBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (newPassword || confirmNewPassword) {
      if (!currentPassword) {
        setError('Masukkan kata sandi saat ini untuk mengubah kata sandi login.');
        return;
      }
      if (newPassword.length < 8) {
        setError('Kata sandi baru minimal 8 karakter.');
        return;
      }
      if (newPassword !== confirmNewPassword) {
        setError('Konfirmasi kata sandi baru tidak sama.');
        return;
      }
    }

    try {
      const res = await apiRequest<{ user: AuthUser; passwordUpdated?: boolean }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: profileName,
          currentPassword: currentPassword || undefined,
          newPassword: newPassword || undefined,
        }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setNotice(
        res.passwordUpdated
          ? 'Nama profil dan kata sandi login berhasil diperbarui.'
          : 'Profil akun berhasil diperbarui.'
      );
      onUserUpdated?.(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui profil.');
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      {/* COMPANIES */}
      {section === 'COMPANIES' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 border-l-4 border-l-blue-600 bg-gradient-to-r from-blue-50/70 to-white p-4">
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">Manajemen Perusahaan & Tampilan Frontend</h1>
              <p className="text-xs text-slate-600">
                Kelola perusahaan, penayangan direktori unit di frontend user, badge, deskripsi layanan, serta kontak unit
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="rounded-md border border-blue-200 bg-white px-3 py-1.5 text-center">
                <p className="text-[10px] font-medium text-slate-500">Total Unit</p>
                <p className="font-mono text-sm font-bold text-blue-700">{companies.length}</p>
              </div>
              <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-center">
                <p className="text-[10px] font-medium text-emerald-700">Tampil di User</p>
                <p className="font-mono text-sm font-bold text-emerald-800">
                  {companies.filter((c) => Boolean(c.is_active) && Boolean(c.show_on_frontend ?? 1)).length}
                </p>
              </div>
            </div>
          </div>

          {currentUser.permissions.includes('org.manage') && (
            <form
              onSubmit={handleCreateCompany}
              className="space-y-3 rounded-lg border border-slate-200 bg-white p-4"
            >
              <p className="text-xs font-semibold text-slate-900">Tambah Perusahaan / Unit Baru</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <input
                  type="text"
                  required
                  value={newCompCode}
                  onChange={(e) => setNewCompCode(e.target.value)}
                  placeholder="Kode (mis. KGS2)"
                  className="rounded-md border border-slate-300 px-3 py-2 text-xs uppercase"
                />
                <input
                  type="text"
                  required
                  value={newCompName}
                  onChange={(e) => setNewCompName(e.target.value)}
                  placeholder="Nama Perusahaan / Unit"
                  className="rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
                <select
                  value={newCompType}
                  onChange={(e) => setNewCompType(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="PERUSAHAAN">Badan Usaha / Perusahaan</option>
                  <option value="UNIT_GRUP">Unit Manajemen Grup</option>
                </select>
                <input
                  type="text"
                  value={newCompBadge}
                  onChange={(e) => setNewCompBadge(e.target.value)}
                  placeholder="Label Frontend (mis. Pabrik Utama)"
                  className="rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <input
                  type="text"
                  value={newCompDesc}
                  onChange={(e) => setNewCompDesc(e.target.value)}
                  placeholder="Deskripsi layanan unit untuk frontend user..."
                  className="rounded-md border border-slate-300 px-3 py-2 text-xs sm:col-span-2"
                />
                <input
                  type="text"
                  value={newCompContact}
                  onChange={(e) => setNewCompContact(e.target.value)}
                  placeholder="Kontak / Lokasi (mis. Gedung A · Ext. 101)"
                  className="rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={newCompShowFrontend}
                      onChange={(e) => setNewCompShowFrontend(e.target.checked)}
                    />
                    <span>Tampil di User</span>
                  </label>
                  <button
                    type="submit"
                    className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
                  >
                    Tambah Unit
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Kode</th>
                  <th className="px-4 py-2.5 font-medium">Nama Unit & Info Frontend</th>
                  <th className="px-4 py-2.5 font-medium">Frontend User</th>
                  <th className="px-4 py-2.5 text-right font-medium">Dept</th>
                  <th className="px-4 py-2.5 text-right font-medium">Laporan</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {companies.map((c) => {
                  const shownOnFrontend = Boolean(c.show_on_frontend ?? 1);
                  return (
                    <tr key={c.id} className="hover:bg-blue-50/30">
                      <td className="px-4 py-2.5 font-mono font-semibold text-blue-900">{c.code}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900">{c.name}</span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {c.unit_type}
                          </span>
                          {c.frontend_badge && (
                            <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 border border-indigo-200">
                              {c.frontend_badge}
                            </span>
                          )}
                        </div>
                        {(c.frontend_description || c.contact_info) && (
                          <p className="mt-0.5 text-[11px] text-slate-500 line-clamp-1">
                            {c.frontend_description}
                            {c.frontend_description && c.contact_info ? ' · ' : ''}
                            {c.contact_info}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {currentUser.permissions.includes('org.manage') ? (
                          <button
                            type="button"
                            onClick={() => void handleToggleCompanyFrontend(c)}
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                              shownOnFrontend
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                : 'border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                          >
                            {shownOnFrontend ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                            {shownOnFrontend ? 'Ditampilkan' : 'Disembunyikan'}
                          </button>
                        ) : (
                          <span className={shownOnFrontend ? 'text-emerald-700' : 'text-slate-500'}>
                            {shownOnFrontend ? 'Ditampilkan' : 'Disembunyikan'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{c.department_count ?? 0}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{c.report_count ?? 0}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex rounded px-2 py-0.5 text-[11px] font-semibold ${
                            c.is_active
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-red-50 text-red-700 border border-red-200'
                          }`}
                        >
                          {c.is_active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {currentUser.permissions.includes('org.manage') && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setEditingCompany({
                                  id: c.id,
                                  code: c.code,
                                  name: c.name,
                                  unit_type: c.unit_type,
                                  is_active: Boolean(c.is_active),
                                  show_on_frontend: Boolean(c.show_on_frontend ?? 1),
                                  frontend_badge: c.frontend_badge || '',
                                  frontend_description: c.frontend_description || '',
                                  contact_info: c.contact_info || '',
                                })
                              }
                              className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-800 hover:bg-blue-100"
                            >
                              <Pencil className="h-3 w-3" />
                              Edit & Tampilan
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleCompany(c)}
                              className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              {c.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {editingCompany && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
              <form
                onSubmit={handleSaveEditCompany}
                className="w-full max-w-lg space-y-4 rounded-lg border border-slate-200 bg-white p-6 shadow-xl"
              >
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">Edit Perusahaan & Fitur Frontend User</h2>
                    <p className="text-[11px] text-slate-500">
                      Atur informasi perusahaan yang tampil pada halaman Login, Direktori User, dan Form Laporan
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingCompany(null)}
                    className="rounded p-1 text-slate-500 hover:bg-slate-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">Kode Unit</label>
                    <input
                      type="text"
                      required
                      value={editingCompany.code}
                      onChange={(e) => setEditingCompany({ ...editingCompany, code: e.target.value })}
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs uppercase"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">Jenis Unit</label>
                    <select
                      value={editingCompany.unit_type}
                      onChange={(e) => setEditingCompany({ ...editingCompany, unit_type: e.target.value })}
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    >
                      <option value="PERUSAHAAN">PERUSAHAAN</option>
                      <option value="UNIT_GRUP">UNIT_GRUP</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">Nama Perusahaan</label>
                    <input
                      type="text"
                      required
                      value={editingCompany.name}
                      onChange={(e) => setEditingCompany({ ...editingCompany, name: e.target.value })}
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">Badge Frontend User</label>
                    <input
                      type="text"
                      value={editingCompany.frontend_badge}
                      onChange={(e) => setEditingCompany({ ...editingCompany, frontend_badge: e.target.value })}
                      placeholder="Mis. Unit Tekstil / Kantor Pusat"
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">Kontak / Lokasi Layanan</label>
                    <input
                      type="text"
                      value={editingCompany.contact_info}
                      onChange={(e) => setEditingCompany({ ...editingCompany, contact_info: e.target.value })}
                      placeholder="Mis. Gedung Utama Lt. 2 · Ext 201"
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">
                      Deskripsi Layanan untuk Frontend User
                    </label>
                    <textarea
                      rows={3}
                      value={editingCompany.frontend_description}
                      onChange={(e) =>
                        setEditingCompany({ ...editingCompany, frontend_description: e.target.value })
                      }
                      placeholder="Jelaskan layanan, cakupan pengaduan, atau informasi yang muncul di portal user..."
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs">
                  <label className="flex items-center gap-2 font-medium text-slate-800">
                    <input
                      type="checkbox"
                      checked={editingCompany.show_on_frontend}
                      onChange={(e) =>
                        setEditingCompany({ ...editingCompany, show_on_frontend: e.target.checked })
                      }
                    />
                    <span>Tampilkan di Frontend User (Login, Direktori & Pilihan User)</span>
                  </label>
                  <label className="flex items-center gap-2 text-slate-700">
                    <input
                      type="checkbox"
                      checked={editingCompany.is_active}
                      onChange={(e) => setEditingCompany({ ...editingCompany, is_active: e.target.checked })}
                    />
                    <span>Unit Aktif</span>
                  </label>
                </div>

                <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                  <button
                    type="button"
                    onClick={() => setEditingCompany(null)}
                    className="rounded-md border border-slate-300 px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="rounded-md bg-blue-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
                  >
                    Simpan Perubahan Unit
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* DEPARTMENTS */}
      {section === 'DEPARTMENTS' && (
        <div className="space-y-5">
          <div className="flex items-center justify-between rounded-lg border border-teal-200 border-l-4 border-l-teal-600 bg-gradient-to-r from-teal-50/70 to-white p-4">
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">Manajemen Departemen</h1>
              <p className="text-xs text-slate-600">Struktur departemen operasional per perusahaan</p>
            </div>
            <span className="rounded-md border border-teal-200 bg-white px-3 py-1.5 font-mono text-xs font-bold text-teal-800">
              {departments.length} Departemen
            </span>
          </div>

          <form
            onSubmit={handleCreateDepartment}
            className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-4"
          >
            <select
              value={newDeptCompanyId}
              onChange={(e) => setNewDeptCompanyId(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={newDeptCode}
              onChange={(e) => setNewDeptCode(e.target.value)}
              placeholder="Kode (mis. QC)"
              className="rounded-md border border-slate-300 px-3 py-2 text-xs uppercase"
            />
            <input
              type="text"
              required
              value={newDeptName}
              onChange={(e) => setNewDeptName(e.target.value)}
              placeholder="Nama Departemen"
              className="rounded-md border border-slate-300 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              className="rounded-md bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
            >
              Tambah Departemen
            </button>
          </form>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Perusahaan</th>
                  <th className="px-4 py-2.5 font-medium">Kode</th>
                  <th className="px-4 py-2.5 font-medium">Departemen</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {departments.map((d) => (
                  <tr key={d.id} className="hover:bg-teal-50/30">
                    <td className="px-4 py-2 text-slate-700">{d.company_name}</td>
                    <td className="px-4 py-2 font-mono font-semibold text-teal-800">{d.code}</td>
                    <td className="px-4 py-2 font-medium text-slate-900">{d.name}</td>
                    <td className="px-4 py-2">
                      <span
                        className={`inline-flex rounded px-2 py-0.5 text-[11px] font-semibold ${
                          d.is_active
                            ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border border-red-200 bg-red-50 text-red-700'
                        }`}
                      >
                        {d.is_active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* USERS */}
      {section === 'USERS' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-indigo-200 border-l-4 border-l-indigo-600 bg-gradient-to-r from-indigo-50/70 to-white p-4">
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">Manajemen Pengguna</h1>
              <p className="text-xs text-slate-600">
                Superadmin dapat menambah, mengedit profil, role, unit/departemen, status aktif, dan mereset kata sandi pengguna
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-md border border-indigo-200 bg-white px-3 py-1.5 font-mono text-xs font-bold text-indigo-800">
                {users.length} Akun
              </span>
              <Users className="h-5 w-5 text-indigo-600" />
            </div>
          </div>

          <form
            onSubmit={handleCreateUser}
            className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-8"
          >
            <input
              type="text"
              required
              value={newUserName}
              onChange={(e) => setNewUserName(e.target.value)}
              placeholder="Nama Lengkap"
              className="rounded-md border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="email"
              required
              value={newUserEmail}
              onChange={(e) => setNewUserEmail(e.target.value)}
              placeholder="Email"
              className="rounded-md border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="password"
              required
              minLength={8}
              value={newUserPass}
              onChange={(e) => setNewUserPass(e.target.value)}
              placeholder="Sandi min. 8 char"
              className="rounded-md border border-slate-300 px-3 py-2 text-xs"
            />
            <select
              value={newUserRole}
              onChange={(e) => setNewUserRole(e.target.value as RoleCode)}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {currentUser.roleCode === 'SUPERADMIN' && <option value="OWNER">OWNER</option>}
              {currentUser.roleCode === 'SUPERADMIN' && <option value="ADMIN">ADMIN</option>}
              <option value="MANAGER">MANAGER</option>
              <option value="EMPLOYEE">EMPLOYEE</option>
            </select>
            <select
              value={newUserCompanyId}
              onChange={(e) => {
                setNewUserCompanyId(e.target.value);
                setNewUserDeptId('');
              }}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={newUserDeptId}
              onChange={(e) => setNewUserDeptId(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="">Semua / Umum</option>
              {departments
                .filter((d) => String(d.company_id) === newUserCompanyId && d.is_active)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
            </select>
            <input
              type="text"
              value={newUserJobTitle}
              onChange={(e) => setNewUserJobTitle(e.target.value)}
              placeholder="Jabatan (Opsional)"
              className="rounded-md border border-slate-300 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              className="rounded-md bg-indigo-700 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-800"
            >
              Buat Akun
            </button>
          </form>

          {/* Search & Filter Users */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Cari nama, email, jabatan, atau unit..."
                className="w-full rounded-md border border-slate-200 py-1.5 pl-8 pr-3 text-xs focus:border-indigo-600 focus:outline-none"
              />
            </div>
            <select
              value={userRoleFilter}
              onChange={(e) => setUserRoleFilter(e.target.value)}
              className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
            >
              <option value="">Semua Role</option>
              <option value="SUPERADMIN">SUPERADMIN</option>
              <option value="OWNER">OWNER</option>
              <option value="ADMIN">ADMIN</option>
              <option value="MANAGER">MANAGER</option>
              <option value="EMPLOYEE">EMPLOYEE</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Nama & Jabatan</th>
                  <th className="px-4 py-2.5 font-medium">Email / ID</th>
                  <th className="px-4 py-2.5 font-medium">Role</th>
                  <th className="px-4 py-2.5 font-medium">Unit & Dept</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users
                  .filter((u) => {
                    if (userRoleFilter && u.role_code !== userRoleFilter) return false;
                    if (!userSearch.trim()) return true;
                    const q = userSearch.trim().toLowerCase();
                    return (
                      u.name.toLowerCase().includes(q) ||
                      u.email.toLowerCase().includes(q) ||
                      (u.job_title || '').toLowerCase().includes(q) ||
                      (u.company_name || '').toLowerCase().includes(q)
                    );
                  })
                  .map((u) => {
                    const roleBadgeClass =
                      u.role_code === 'SUPERADMIN'
                        ? 'border-purple-200 bg-purple-50 text-purple-800'
                        : u.role_code === 'OWNER'
                        ? 'border-blue-200 bg-blue-50 text-blue-800'
                        : u.role_code === 'ADMIN'
                        ? 'border-teal-200 bg-teal-50 text-teal-800'
                        : u.role_code === 'MANAGER'
                        ? 'border-amber-200 bg-amber-50 text-amber-800'
                        : 'border-slate-200 bg-slate-100 text-slate-700';
                    const canEditThisUser =
                      currentUser.roleCode === 'SUPERADMIN' ||
                      (currentUser.roleCode === 'ADMIN' && u.role_code !== 'SUPERADMIN' && u.role_code !== 'OWNER');

                    return (
                      <tr key={u.id} className="hover:bg-indigo-50/30">
                        <td className="px-4 py-2.5">
                          <p className="font-semibold text-slate-900">{u.name}</p>
                          {u.job_title && <p className="text-[11px] text-slate-500">{u.job_title}</p>}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">{u.email}</td>
                        <td className="px-4 py-2.5">
                          <span className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-bold ${roleBadgeClass}`}>
                            {u.role_code}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">
                          {u.company_name || '-'}
                          {u.department_name ? ` · ${u.department_name}` : ''}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold ${
                              u.is_active
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border-red-200 bg-red-50 text-red-700'
                            }`}
                          >
                            {u.is_active ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {canEditThisUser && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingUser({
                                    id: u.id,
                                    name: u.name,
                                    email: u.email,
                                    roleCode: u.role_code,
                                    companyId: u.company_id ? String(u.company_id) : '',
                                    departmentId: u.department_id ? String(u.department_id) : '',
                                    jobTitle: u.job_title || '',
                                    isActive: Boolean(u.is_active),
                                    newPassword: '',
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-800 hover:bg-indigo-100"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit
                              </button>
                            )}
                            {u.id !== currentUser.id && u.role_code !== 'SUPERADMIN' && (
                              <button
                                type="button"
                                onClick={() => void handleToggleUserActive(u)}
                                className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                              >
                                {u.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>

          {editingUser && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
              <form
                onSubmit={handleSaveEditUser}
                className="w-full max-w-lg space-y-4 rounded-lg border border-slate-200 bg-white p-6 shadow-xl"
              >
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">Edit Data Pengguna</h2>
                    <p className="text-[11px] text-slate-500">
                      Ubah nama, email, role akses, penempatan unit, jabatan, atau reset kata sandi
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingUser(null)}
                    className="rounded p-1 text-slate-500 hover:bg-slate-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">Nama Lengkap</label>
                    <input
                      type="text"
                      required
                      value={editingUser.name}
                      onChange={(e) => setEditingUser({ ...editingUser, name: e.target.value })}
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">Email / Login ID</label>
                    <input
                      type="email"
                      required
                      value={editingUser.email}
                      onChange={(e) => setEditingUser({ ...editingUser, email: e.target.value })}
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">Role</label>
                    <select
                      value={editingUser.roleCode}
                      disabled={editingUser.roleCode === 'SUPERADMIN'}
                      onChange={(e) =>
                        setEditingUser({ ...editingUser, roleCode: e.target.value as RoleCode })
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100"
                    >
                      {editingUser.roleCode === 'SUPERADMIN' && <option value="SUPERADMIN">SUPERADMIN</option>}
                      {currentUser.roleCode === 'SUPERADMIN' && <option value="OWNER">OWNER</option>}
                      {currentUser.roleCode === 'SUPERADMIN' && <option value="ADMIN">ADMIN</option>}
                      <option value="MANAGER">MANAGER</option>
                      <option value="EMPLOYEE">EMPLOYEE</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">Jabatan</label>
                    <input
                      type="text"
                      value={editingUser.jobTitle}
                      onChange={(e) => setEditingUser({ ...editingUser, jobTitle: e.target.value })}
                      placeholder="Mis. Supervisor QC"
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">Perusahaan / Unit</label>
                    <select
                      value={editingUser.companyId}
                      onChange={(e) =>
                        setEditingUser({
                          ...editingUser,
                          companyId: e.target.value,
                          departmentId: '',
                        })
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    >
                      <option value="">Lintas Grup / Tidak Terikat</option>
                      {companies.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">Departemen</label>
                    <select
                      value={editingUser.departmentId}
                      onChange={(e) => setEditingUser({ ...editingUser, departmentId: e.target.value })}
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    >
                      <option value="">Semua / Umum</option>
                      {departments
                        .filter((d) => String(d.company_id) === editingUser.companyId && d.is_active)
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">
                      Reset Kata Sandi Baru (Opsional, Min. 8 Karakter)
                    </label>
                    <input
                      type="password"
                      minLength={8}
                      value={editingUser.newPassword}
                      onChange={(e) => setEditingUser({ ...editingUser, newPassword: e.target.value })}
                      placeholder="Kosongkan jika tidak ingin mengubah kata sandi akun ini"
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                    />
                  </div>
                </div>

                {editingUser.id !== currentUser.id && editingUser.roleCode !== 'SUPERADMIN' && (
                  <label className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs font-medium text-slate-800">
                    <input
                      type="checkbox"
                      checked={editingUser.isActive}
                      onChange={(e) => setEditingUser({ ...editingUser, isActive: e.target.checked })}
                    />
                    <span>Akun Aktif (dapat login ke sistem)</span>
                  </label>
                )}

                <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                  <button
                    type="button"
                    onClick={() => setEditingUser(null)}
                    className="rounded-md border border-slate-300 px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="rounded-md bg-indigo-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-800"
                  >
                    Simpan Perubahan Pengguna
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* ROLES & PERMISSIONS */}
      {section === 'ROLES' && rolesData && (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">Matriks Role & Permission</h1>
              <p className="text-xs text-slate-500">Pengendalian hak akses RBAC per level pengguna</p>
            </div>
            <Shield className="h-5 w-5 text-slate-500" />
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Permission</th>
                  {rolesData.roles.map((r) => (
                    <th key={r.code} className="px-3 py-2.5 text-center font-medium">
                      {r.code}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rolesData.permissions.map((p) => (
                  <tr key={p.code}>
                    <td className="px-4 py-2">
                      <p className="font-mono font-medium text-slate-900">{p.code}</p>
                      <p className="text-[11px] text-slate-500">{p.description}</p>
                    </td>
                    {rolesData.roles.map((r) => {
                      const has = rolesData.links.some(
                        (l) => l.role_code === r.code && l.permission_code === p.code
                      );
                      return (
                        <td key={r.code} className="px-3 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={has}
                            disabled={r.code === 'SUPERADMIN'}
                            onChange={() => void handleToggleRolePermission(r.code, p.code)}
                            className="h-4 w-4 rounded border-slate-300"
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SLA & ESCALATIONS */}
      {section === 'SLA' && (
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">Evaluasi SLA & Eskalasi</h1>
              <p className="text-xs text-slate-500">
                Aturan batas waktu tanggapan, investigasi, penyelesaian, dan riwayat eskalasi otomatis
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleEvaluateSlaNow()}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Evaluasi SLA Sekarang
            </button>
          </div>

          {currentUser.roleCode === 'SUPERADMIN' && (
            <form
              onSubmit={handleSaveSlaRule}
              className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-6"
            >
              <select
                value={slaCategory}
                onChange={(e) => setSlaCategory(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="ALL">Semua Kategori (Default)</option>
                {REPORT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={slaUrgency}
                onChange={(e) => setSlaUrgency(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                {REPORT_URGENCIES.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
              <input
                type="number"
                value={slaFirst}
                onChange={(e) => setSlaFirst(Number(e.target.value))}
                placeholder="Respons (jam)"
                className="rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
              />
              <input
                type="number"
                value={slaInv}
                onChange={(e) => setSlaInv(Number(e.target.value))}
                placeholder="Investigasi (jam)"
                className="rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
              />
              <input
                type="number"
                value={slaRes}
                onChange={(e) => setSlaRes(Number(e.target.value))}
                placeholder="Selesai (jam)"
                className="rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
              />
              <button
                type="submit"
                className="rounded-md bg-blue-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
              >
                Simpan SLA
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-900">Matriks Kebijakan SLA</h2>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2 font-medium">Kategori / Urgensi</th>
                    <th className="px-4 py-2 text-right font-medium">Respons</th>
                    <th className="px-4 py-2 text-right font-medium">Investigasi</th>
                    <th className="px-4 py-2 text-right font-medium">Selesai</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {slaRules.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2 font-medium text-slate-900">
                        {r.category} · {r.urgency}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums">{r.first_response_hours}j</td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums">{r.investigation_hours}j</td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums">{r.resolution_hours}j</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-900">Riwayat Eskalasi ({escalations.length})</h2>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                {escalations.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500">Belum ada eskalasi keterlambatan.</p>
                ) : (
                  escalations.map((e) => (
                    <div key={e.id} className="p-3 text-xs">
                      <p className="font-mono font-semibold text-red-700">
                        {e.ticket_number} · {e.escalated_from_role} → {e.escalated_to_role}
                      </p>
                      <p className="mt-0.5 text-slate-700">{e.reason}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {breakGlassQueue.length > 0 && (
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Antrean Persetujuan Prosedur Khusus Identitas Anonim
                </h2>
              </div>
              <div className="divide-y divide-slate-100">
                {breakGlassQueue.map((bg) => (
                  <div key={bg.id} className="flex items-center justify-between gap-4 p-4 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900">
                        Tiket {bg.ticket_number} · Diajukan oleh {bg.requester_name} ({bg.requester_role})
                      </p>
                      <p className="mt-0.5 text-slate-600">Alasan: {bg.reason}</p>
                    </div>
                    {bg.status === 'MENUNGGU_PERSETUJUAN' ? (
                      <button
                        type="button"
                        onClick={() => void handleApproveBreakGlass(bg.report_id, bg.id)}
                        className="rounded-md border border-red-700 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        Setujui (Dual-Control)
                      </button>
                    ) : (
                      <span className="font-semibold text-emerald-700">{bg.status}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* AUDIT LOG */}
      {section === 'AUDIT' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-lg border border-amber-200 border-l-4 border-l-amber-600 bg-gradient-to-r from-amber-50/70 to-white p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">Audit Log Global (Append-Only)</h1>
              <p className="text-xs text-slate-600">Rekaman aktivitas sistem yang tidak dapat diubah</p>
            </div>
            <input
              type="text"
              value={auditActionFilter}
              onChange={(e) => setAuditActionFilter(e.target.value)}
              placeholder="Filter aksi (mis. LOGIN, AI, REPORT)..."
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
            />
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="max-h-[70vh] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Waktu</th>
                    <th className="px-4 py-2.5 font-medium">Pengguna</th>
                    <th className="px-4 py-2.5 font-medium">Aksi</th>
                    <th className="px-4 py-2.5 font-medium">Objek</th>
                    <th className="px-4 py-2.5 font-medium">Alasan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((l) => {
                    const actionBadge =
                      l.action.includes('DELETE') || l.action.includes('DEACTIVAT') || l.action.includes('ERROR')
                        ? 'border-red-200 bg-red-50 text-red-800'
                        : l.action.includes('CREATE') || l.action.includes('APPROV') || l.action.includes('ACTIVAT')
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : l.action.includes('AI')
                        ? 'border-violet-200 bg-violet-50 text-violet-800'
                        : 'border-blue-200 bg-blue-50 text-blue-800';
                    return (
                      <tr key={l.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2 font-mono text-[11px] text-slate-500 tabular-nums">
                          {new Date(l.created_at).toLocaleString('id-ID')}
                        </td>
                        <td className="px-4 py-2 text-slate-700">
                          {l.user_email || 'Anonim/Sistem'} ({l.user_role || '-'})
                        </td>
                        <td className="px-4 py-2">
                          <span className={`inline-flex rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${actionBadge}`}>
                            {l.action}
                          </span>
                        </td>
                        <td className="px-4 py-2 text-slate-600">
                          {l.object_type} {l.object_id ? `#${l.object_id}` : ''}
                        </td>
                        <td className="px-4 py-2 text-slate-600">{l.reason || '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SETTINGS */}
      {section === 'SETTINGS' && (
        <form onSubmit={handleSaveSettings} className="space-y-5 rounded-lg border border-slate-200 bg-white p-6">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">Pengaturan Sistem</h1>
            <p className="text-xs text-slate-500">
              Penerima laporan khusus, kebijakan retensi data, serta integrasi notifikasi Email & Telegram
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              Penerima Laporan Khusus (pisahkan dengan koma)
            </label>
            <input
              type="text"
              value={specialRecipientsText}
              onChange={(e) => setSpecialRecipientsText(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Retensi Data Laporan (Hari)
              </label>
              <input
                type="number"
                value={retentionDays}
                onChange={(e) => setRetentionDays(Number(e.target.value))}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </div>
            <label className="flex items-center gap-2 pt-5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={emailEnabled}
                onChange={(e) => setEmailEnabled(e.target.checked)}
              />
              <span>Aktifkan Notifikasi Email</span>
            </label>
            <label className="flex items-center gap-2 pt-5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={telegramEnabled}
                onChange={(e) => setTelegramEnabled(e.target.checked)}
              />
              <span>Aktifkan Notifikasi Telegram</span>
            </label>
          </div>

          <button
            type="submit"
            className="rounded-md bg-slate-900 px-5 py-2 text-xs font-medium text-white hover:bg-slate-800"
          >
            Simpan Pengaturan Sistem
          </button>
        </form>
      )}

      {/* BACKUP & SECURITY */}
      {section === 'BACKUP' && (
        <div className="space-y-6">
          <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
            <h1 className="font-display text-xl font-bold text-slate-900">Backup & Keamanan Sistem</h1>
            <p className="text-xs text-slate-600">
              Ekspor snapshot basis data relasional (tanpa membocorkan kredensial atau hash kata sandi) dan status proteksi akses.
            </p>
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
              <div className="rounded-md border border-slate-200 bg-slate-50 p-4">
                <p className="font-semibold text-slate-900">Autentikasi Superadmin</p>
                <p className="mt-1 text-emerald-700">Login Langsung (Nama/Email + Password Terenkripsi)</p>
              </div>
              <div className="rounded-md border border-slate-200 bg-slate-50 p-4">
                <p className="font-semibold text-slate-900">Enkripsi API Key & Escrow</p>
                <p className="mt-1 text-emerald-700">AES-256-GCM Server-Side</p>
              </div>
              <div className="rounded-md border border-slate-200 bg-slate-50 p-4">
                <p className="font-semibold text-slate-900">Hashing Kredensial</p>
                <p className="mt-1 text-emerald-700">Scrypt + Per-Record Random Salt</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleDownloadBackup()}
              className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
            >
              <FileDown className="h-4 w-4" />
              Unduh Backup JSON Basis Data
            </button>
          </div>

          {currentUser.roleCode === 'SUPERADMIN' && (
            <form
              onSubmit={handleResetTrialData}
              className="space-y-4 rounded-lg border border-rose-300 bg-rose-50/40 p-6"
            >
              <div className="flex items-start gap-3">
                <div className="rounded-md bg-rose-100 p-2 text-rose-700">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-rose-950">
                    Reset Data Trial (Mulai Bersih)
                  </h2>
                  <p className="mt-0.5 text-xs text-rose-800">
                    Menghapus seluruh laporan/tiket, percakapan, file lampiran bukti, investigasi, eskalasi, notifikasi, riwayat & log penggunaan AI, serta audit log uji coba.
                    Struktur perusahaan, departemen, aturan SLA, tampilan website, API Key AI, dan akun Superadmin <strong>tetap dipertahankan</strong>.
                  </p>
                </div>
              </div>

              <label className="flex items-center gap-2 rounded-md border border-rose-200 bg-white px-3 py-2.5 text-xs text-slate-800">
                <input
                  type="checkbox"
                  checked={resetIncludeUsers}
                  onChange={(e) => setResetIncludeUsers(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-rose-600"
                />
                <span>
                  Ikut hapus semua akun pengguna uji coba selain Superadmin (Owner, Manager, Admin, Karyawan)
                </span>
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-800">
                    Ketik <code className="rounded bg-rose-100 px-1.5 py-0.5 font-mono font-semibold text-rose-900">RESET DATA</code> untuk konfirmasi
                  </label>
                  <input
                    type="text"
                    required
                    value={resetConfirmText}
                    onChange={(e) => setResetConfirmText(e.target.value)}
                    placeholder="RESET DATA"
                    className="w-full rounded-md border border-rose-300 bg-white px-3 py-2 font-mono text-xs focus:border-rose-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-800">
                    Kata Sandi Superadmin Anda
                  </label>
                  <input
                    type="password"
                    required
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    placeholder="Masukkan password login Anda"
                    className="w-full rounded-md border border-rose-300 bg-white px-3 py-2 text-xs focus:border-rose-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-[11px] text-rose-700">
                  Tindakan ini permanen dan tidak dapat dibatalkan. Disarankan unduh backup JSON terlebih dahulu jika perlu arsip.
                </p>
                <button
                  type="submit"
                  disabled={resetBusy}
                  className="inline-flex items-center gap-2 rounded-md bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  {resetBusy ? 'Sedang Menghapus Data...' : 'Reset Data Trial Sekarang'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* PROFILE */}
      {section === 'PROFILE' && (
        <form onSubmit={handleSaveProfile} className="max-w-xl space-y-5 rounded-lg border border-slate-200 bg-white p-6">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">Profil Akun &amp; Kata Sandi Login</h1>
            <p className="mt-1 text-xs text-slate-500">
              Kelola nama tampilan akun Anda serta perbarui kata sandi login secara mandiri.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 sm:grid-cols-2">
            <div>
              <p className="text-[11px] text-slate-500">Email Login</p>
              <p className="mt-0.5 font-mono font-semibold text-slate-900">{currentUser.email}</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Role Akun</p>
              <p className="mt-0.5 font-semibold text-slate-900">{currentUser.roleCode}</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Perusahaan</p>
              <p className="mt-0.5 font-semibold text-slate-900">{currentUser.companyName || '-'}</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Departemen</p>
              <p className="mt-0.5 font-semibold text-slate-900">{currentUser.departmentName || '-'}</p>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Nama Lengkap</label>
            <input
              type="text"
              required
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
          </div>

          <div className="space-y-3 border-t border-slate-200 pt-4">
            <div>
              <h2 className="text-xs font-semibold text-slate-900">Ubah Kata Sandi Login (Opsional)</h2>
              <p className="text-[11px] text-slate-500">
                Kosongkan kolom di bawah jika Anda hanya ingin mengubah nama profil.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Kata Sandi Saat Ini</label>
              <div className="relative">
                <input
                  type={showCurrentPass ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Masukkan kata sandi saat ini"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 pr-9 text-xs text-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPass((v) => !v)}
                  className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700"
                  aria-label="Lihat kata sandi saat ini"
                >
                  {showCurrentPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Kata Sandi Baru (Min. 8 Karakter)
                </label>
                <div className="relative">
                  <input
                    type={showNewPass ? 'text' : 'password'}
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 pr-9 text-xs text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPass((v) => !v)}
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700"
                    aria-label="Lihat kata sandi baru"
                  >
                    {showNewPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Konfirmasi Kata Sandi Baru
                </label>
                <input
                  type={showNewPass ? 'text' : 'password'}
                  minLength={8}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Ulangi kata sandi baru"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end border-t border-slate-200 pt-4">
            <button
              type="submit"
              className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Simpan Perubahan Profil &amp; Sandi
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
