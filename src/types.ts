export type RoleCode = 'SUPERADMIN' | 'OWNER' | 'MANAGER' | 'ADMIN' | 'EMPLOYEE';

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

export const REPORT_URGENCIES = ['RENDAH', 'SEDANG', 'TINGGI', 'KRITIS'] as const;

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

export const STATUS_LABEL: Record<string, string> = {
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

export interface Company {
  id: number;
  code: string;
  name: string;
  unit_type: string;
  is_active: number | boolean;
  show_on_frontend?: number | boolean;
  frontend_badge?: string;
  frontend_description?: string;
  contact_info?: string;
  created_at?: string;
  deactivated_at?: string | null;
  department_count?: number;
  user_count?: number;
  report_count?: number;
}

export interface Department {
  id: number;
  company_id: number;
  company_name?: string;
  code: string;
  name: string;
  is_active: number | boolean;
}

export interface ReportSummary {
  id: number;
  ticketNumber: string;
  title: string;
  description: string;
  category: string;
  urgency: string;
  status: ReportStatus;
  isAnonymous: boolean;
  isConfidential: boolean;
  reporterName: string;
  reporterEmail: string | null;
  reporterCompanyId: number | null;
  reporterCompanyName: string;
  targetCompanyId: number;
  targetCompanyName: string;
  departmentId: number | null;
  departmentName: string;
  assignedAdminId: number | null;
  assignedManagerId: number | null;
  assignedInvestigatorId: number | null;
  slaFirstResponseDue: string | null;
  slaInvestigationDue: string | null;
  slaResolutionDue: string | null;
  firstRespondedAt: string | null;
  resolvedAt: string | null;
  isOverdue: boolean;
  isRecurring: boolean;
  closedReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardFilters {
  companyIds: number[];
  departmentId: string;
  category: string;
  status: string;
  urgency: string;
  recipientType: string;
  dateFrom: string;
  dateTo: string;
  granularity: 'daily' | 'weekly' | 'monthly' | 'yearly';
}
