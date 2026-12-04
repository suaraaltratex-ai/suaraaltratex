import React, { useEffect, useMemo, useState } from 'react';
import { X, Upload, ShieldCheck, AlertCircle, Copy, Check } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { DEFAULT_UI_APPEARANCE, type UiAppearanceConfig } from '../lib/appearance.ts';
import {
  REPORT_CATEGORIES,
  REPORT_URGENCIES,
  type AuthUser,
  type Company,
  type Department,
} from '../types.ts';

interface ReportFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  companies: Company[];
  departments: Department[];
  specialRecipients: string[];
  currentUser: AuthUser | null;
  appearance?: UiAppearanceConfig;
  defaultCompanyId?: number | null;
  onSuccess?: (ticketNumber: string) => void;
}

export const ReportFormModal: React.FC<ReportFormModalProps> = ({
  isOpen,
  onClose,
  companies,
  departments,
  specialRecipients,
  currentUser,
  appearance = DEFAULT_UI_APPEARANCE,
  defaultCompanyId = null,
  onSuccess,
}) => {
  const [fallbackCompanies, setFallbackCompanies] = useState<Company[]>([]);
  const [fallbackDepartments, setFallbackDepartments] = useState<Department[]>([]);

  useEffect(() => {
    if (!isOpen || companies.length > 0) return;
    void (async () => {
      try {
        const dir = await apiRequest<{ companies: Company[]; departments: Department[] }>(
          '/api/org/public-directory'
        );
        setFallbackCompanies(dir.companies);
        setFallbackDepartments(dir.departments);
      } catch {
        // ignore fallback load failure
      }
    })();
  }, [isOpen, companies.length]);

  const effectiveCompanies = companies.length > 0 ? companies : fallbackCompanies;
  const effectiveDepartments = departments.length > 0 ? departments : fallbackDepartments;

  const activeCompanies = useMemo(() => {
    const enabled = effectiveCompanies.filter((c) => c.is_active === undefined || Boolean(c.is_active));
    if (currentUser?.roleCode === 'EMPLOYEE') {
      const frontendShown = enabled.filter(
        (c) => c.show_on_frontend === undefined || Boolean(c.show_on_frontend)
      );
      return frontendShown.length > 0 ? frontendShown : enabled;
    }
    return enabled;
  }, [effectiveCompanies, currentUser?.roleCode]);

  const [isConfidential, setIsConfidential] = useState(false);
  const [targetCompanyId, setTargetCompanyId] = useState<string>('');
  const [involvedCompanyIds, setInvolvedCompanyIds] = useState<number[]>([]);
  const [departmentId, setDepartmentId] = useState<string>('');
  const [category, setCategory] = useState<string>(REPORT_CATEGORIES[0]);
  const [urgency, setUrgency] = useState<string>('SEDANG');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedRecipients, setSelectedRecipients] = useState<Array<{ recipientType: string; recipientLabel: string }>>([
    { recipientType: 'ADMIN', recipientLabel: 'Admin Penerima Laporan' },
  ]);
  const [files, setFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ ticketNumber: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (defaultCompanyId && activeCompanies.some((c) => c.id === defaultCompanyId)) {
      setTargetCompanyId(String(defaultCompanyId));
      setDepartmentId('');
      return;
    }
    if (activeCompanies.length > 0) {
      const stillValid = activeCompanies.some((c) => String(c.id) === targetCompanyId);
      if (!targetCompanyId || !stillValid) {
        setTargetCompanyId(String(activeCompanies[0].id));
      }
    }
  }, [isOpen, defaultCompanyId, activeCompanies, targetCompanyId]);

  const selectedCompany = useMemo(
    () => activeCompanies.find((c) => String(c.id) === targetCompanyId) || null,
    [activeCompanies, targetCompanyId]
  );

  const filteredDepartments = useMemo(() => {
    const tid = Number(targetCompanyId);
    return effectiveDepartments.filter(
      (d) => d.company_id === tid && (d.is_active === undefined || Boolean(d.is_active))
    );
  }, [effectiveDepartments, targetCompanyId]);

  const resetFormState = () => {
    setIsConfidential(false);
    setInvolvedCompanyIds([]);
    setDepartmentId('');
    setCategory(REPORT_CATEGORIES[0]);
    setUrgency('SEDANG');
    setTitle('');
    setDescription('');
    setSelectedRecipients([{ recipientType: 'ADMIN', recipientLabel: 'Admin Penerima Laporan' }]);
    setFiles([]);
    setError(null);
    setReceipt(null);
    setCopied(false);
  };

  const handleCloseModal = () => {
    if (receipt) {
      resetFormState();
    } else {
      setError(null);
    }
    onClose();
  };

  if (!isOpen) return null;

  const toggleInvolvedCompany = (id: number) => {
    setInvolvedCompanyIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleRecipient = (recipientType: string, recipientLabel: string) => {
    setSelectedRecipients((prev) => {
      const exists = prev.some((r) => r.recipientType === recipientType && r.recipientLabel === recipientLabel);
      if (exists) {
        return prev.length > 1
          ? prev.filter((r) => !(r.recipientType === recipientType && r.recipientLabel === recipientLabel))
          : prev;
      }
      return [...prev, { recipientType, recipientLabel }];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!targetCompanyId) {
      setError('Pilih perusahaan yang menjadi objek laporan.');
      return;
    }
    if (title.trim().length < 5) {
      setError('Judul laporan minimal 5 karakter.');
      return;
    }
    if (description.trim().length < 15) {
      setError('Uraian masalah minimal 15 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      let body: BodyInit;
      if (files.length > 0) {
        const formData = new FormData();
        formData.append('title', title.trim());
        formData.append('description', description.trim());
        formData.append('category', category);
        formData.append('urgency', urgency);
        formData.append('isAnonymous', 'false');
        formData.append('isConfidential', String(isConfidential));
        formData.append('targetCompanyId', targetCompanyId);
        if (departmentId) {
          formData.append('departmentId', departmentId);
        }
        formData.append('involvedCompanyIds', JSON.stringify(involvedCompanyIds));
        formData.append('recipients', JSON.stringify(selectedRecipients));
        for (const file of files) {
          formData.append('attachments', file);
        }
        body = formData;
      } else {
        body = JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          category,
          urgency,
          isAnonymous: false,
          isConfidential,
          targetCompanyId: Number(targetCompanyId),
          departmentId: departmentId ? Number(departmentId) : null,
          involvedCompanyIds,
          recipients: selectedRecipients,
        });
      }

      const res = await apiRequest<{ report: { ticketNumber: string } }>('/api/reports', {
        method: 'POST',
        body,
        retryOnNetworkError: true,
      });

      setReceipt({ ticketNumber: res.report.ticketNumber });
      if (onSuccess) {
        onSuccess(res.report.ticketNumber);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim laporan.');
    } finally {
      setSubmitting(false);
    }
  };

  const copyReceipt = async () => {
    if (!receipt) return;
    await navigator.clipboard.writeText(`Tiket: ${receipt.ticketNumber}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="relative max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {receipt ? 'Laporan Berhasil Dikirim' : appearance.reportModalTitle}
            </h2>
            {appearance.reportModalSubtitle && (
              <p className="text-xs text-slate-500">{appearance.reportModalSubtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={handleCloseModal}
            className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Tutup"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {receipt ? (
          <div className="space-y-5 p-6">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-5">
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-slate-900">
                    Laporan Anda telah tercatat dengan nomor tiket resmi:
                  </p>
                  <p className="font-mono text-xl font-bold tracking-wider text-slate-900 tabular-nums">
                    {receipt.ticketNumber}
                  </p>
                  <p className="text-xs text-slate-600">
                    Pantau perkembangan dan komunikasi tiket melalui menu Riwayat Laporan.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={copyReceipt}
                className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Tersalin' : 'Salin Nomor Tiket'}
              </button>
              <button
                type="button"
                onClick={handleCloseModal}
                className="rounded-md bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800"
              >
                Selesai
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5 p-6">
            {error && (
              <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Kerahasiaan Laporan */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={isConfidential}
                  onChange={(e) => setIsConfidential(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-slate-900"
                />
                <span>{appearance.reportConfidentialLabel}</span>
              </label>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Perusahaan / Unit yang Dilaporkan *
              </label>
              <select
                value={targetCompanyId}
                onChange={(e) => {
                  setTargetCompanyId(e.target.value);
                  setDepartmentId('');
                }}
                required
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              >
                {activeCompanies.length === 0 ? (
                  <option value="">Memuat daftar perusahaan...</option>
                ) : (
                  activeCompanies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.frontend_badge ? `(${c.frontend_badge})` : ''}
                    </option>
                  ))
                )}
              </select>
              {selectedCompany &&
                (selectedCompany.frontend_badge ||
                  selectedCompany.frontend_description ||
                  selectedCompany.contact_info) && (
                  <div className="mt-2 rounded-md border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-slate-700">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-blue-950">{selectedCompany.name}</span>
                      {selectedCompany.frontend_badge && (
                        <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800">
                          {selectedCompany.frontend_badge}
                        </span>
                      )}
                      {selectedCompany.contact_info && (
                        <span className="text-[11px] font-medium text-blue-900">
                          · {selectedCompany.contact_info}
                        </span>
                      )}
                    </div>
                    {selectedCompany.frontend_description && (
                      <p className="mt-1 text-[11px] text-slate-600">{selectedCompany.frontend_description}</p>
                    )}
                  </div>
                )}
            </div>

            {/* Multi-perusahaan terlibat */}
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Perusahaan Lain yang Terlibat (Opsional / Lintas Perusahaan)
              </label>
              <div className="flex flex-wrap gap-2">
                {activeCompanies
                  .filter((c) => String(c.id) !== targetCompanyId)
                  .map((c) => {
                    const selected = involvedCompanyIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleInvolvedCompany(c.id)}
                        className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-blue-800 bg-blue-50 text-blue-900'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                        }`}
                      >
                        {c.name}
                      </button>
                    );
                  })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">Departemen Terkait</label>
                <select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                >
                  <option value="">Umum / Seluruh Unit</option>
                  {filteredDepartments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">Kategori *</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                >
                  {REPORT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">Tingkat Urgensi *</label>
                <select
                  value={urgency}
                  onChange={(e) => setUrgency(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                >
                  {REPORT_URGENCIES.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Tujuan Penerima Laporan (Dapat Memilih Lebih dari Satu) *
              </label>
              <div className="flex flex-wrap gap-2">
                {[
                  { type: 'OWNER', label: 'Owner' },
                  { type: 'MANAGER', label: 'Manager Unit' },
                  { type: 'ADMIN', label: 'Admin Penerima Laporan' },
                  { type: 'DEPARTMENT', label: 'Kepala Departemen Terkait' },
                  ...specialRecipients.map((sr) => ({ type: 'CUSTOM', label: sr })),
                ].map((opt) => {
                  const active = selectedRecipients.some(
                    (r) => r.recipientType === opt.type && r.recipientLabel === opt.label
                  );
                  return (
                    <button
                      key={`${opt.type}-${opt.label}`}
                      type="button"
                      onClick={() => toggleRecipient(opt.type, opt.label)}
                      className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {selectedRecipients.some((r) => r.recipientType === 'OWNER') && (
                <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                  <strong>Privasi Level Owner:</strong> Laporan yang ditujukan ke <strong>Owner</strong> beserta hasil analisa AI-nya hanya dapat dilihat oleh <strong>Owner</strong> dan <strong>Superadmin</strong> (tidak dapat diakses Manager atau Admin Unit).
                </p>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">Judul Laporan *</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                placeholder="Ringkasan singkat pokok kritik, saran, atau kendala operasional"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Uraian Masalah / Saran Perbaikan *
              </label>
              <textarea
                rows={5}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
                placeholder="Jelaskan kronologi fakta, unit atau proses yang terdampak, serta saran perbaikan yang diharapkan..."
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Bukti Pendukung (Foto atau Dokumen, Maks. 5 File @ 5MB)
              </label>
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-xs font-medium text-slate-600 hover:border-slate-400 hover:bg-slate-100">
                <Upload className="h-4 w-4" />
                <span>
                  {files.length > 0
                    ? `${files.length} file dipilih: ${files.map((f) => f.name).join(', ')}`
                    : 'Pilih dokumen PDF, DOCX, XLSX, PNG, atau JPG'}
                </span>
                <input
                  type="file"
                  multiple
                  accept=".png,.jpg,.jpeg,.webp,.pdf,.docx,.xlsx,.txt"
                  onChange={(e) => setFiles(Array.from(e.target.files || []).slice(0, 5))}
                  className="hidden"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={handleCloseModal}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-md px-5 py-2 text-sm font-medium text-white disabled:opacity-50"
                style={{ backgroundColor: appearance.primaryColor }}
              >
                {submitting ? 'Mengirim Laporan...' : appearance.reportSubmitButtonLabel}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
