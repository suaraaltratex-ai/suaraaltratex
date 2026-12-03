export type RoleCode = 'SUPERADMIN' | 'OWNER' | 'MANAGER' | 'ADMIN' | 'EMPLOYEE';

export const ROLES: RoleCode[] = ['SUPERADMIN', 'OWNER', 'MANAGER', 'ADMIN', 'EMPLOYEE'];

export const REPORT_CATEGORIES = [
  'Produksi',
  'Keuangan',
  'Gudang',
  'Pembelian',
  'Penjualan',
  'HRD',
  'Administrasi',
  'SOP',
  'Manajemen',
  'Pelayanan',
  'Keselamatan Kerja',
  'Lainnya',
] as const;

export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const REPORT_URGENCIES = ['RENDAH', 'SEDANG', 'TINGGI', 'KRITIS'] as const;
export type ReportUrgency = (typeof REPORT_URGENCIES)[number];

export const REPORT_STATUSES = [
  'BARU',
  'DITERIMA',
  'DALAM_REVIEW',
  'INVESTIGASI',
  'MENUNGGU_TANGGAPAN',
  'DALAM_PERBAIKAN',
  'SELESAI',
  'DITOLAK',
  'DIBUKA_KEMBALI',
] as const;

export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const STATUS_LABELS: Record<ReportStatus, string> = {
  BARU: 'Baru',
  DITERIMA: 'Diterima',
  DALAM_REVIEW: 'Dalam Review',
  INVESTIGASI: 'Investigasi',
  MENUNGGU_TANGGAPAN: 'Menunggu Tanggapan',
  DALAM_PERBAIKAN: 'Dalam Perbaikan',
  SELESAI: 'Selesai',
  DITOLAK: 'Ditolak dengan Alasan',
  DIBUKA_KEMBALI: 'Dibuka Kembali',
};

export const RECIPIENT_TYPES = [
  'OWNER',
  'MANAGER',
  'ADMIN',
  'DEPARTMENT',
  'CUSTOM',
] as const;

export type RecipientType = (typeof RECIPIENT_TYPES)[number];

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  roleCode: RoleCode;
  companyId: number | null;
  companyName: string | null;
  departmentId: number | null;
  departmentName: string | null;
  isActive: boolean;
  mfaEnabled: boolean;
  permissions: string[];
}
