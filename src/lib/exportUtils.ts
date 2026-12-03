import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

export interface ExportRow {
  ticketNumber: string;
  title: string;
  description?: string;
  category: string;
  urgency: string;
  status: string;
  reporterDisplay: string;
  reporterCompany: string;
  targetCompany: string;
  department: string;
  recipients?: string;
  slaStatus: string;
  recurrence: string;
  createdAt: string;
  resolvedAt: string | null;
  closedReason: string | null;
  aiSummary?: string | null;
  aiRisk?: string | null;
  aiRecommendation?: string | null;
  aiProvider?: string | null;
}

export interface ExportAiSummary {
  provider: string;
  modelId: string;
  summary: string;
  facts?: string[];
  patterns?: string[];
  risks?: string[];
  recommendations?: string[];
  referencedTickets?: string[];
}

export interface ExportOptions {
  includeAi?: boolean;
  aiSummary?: ExportAiSummary | null;
  filterSummary?: string;
}

export function exportReportsToExcel(
  rows: ExportRow[],
  scopeLabel: string,
  options: ExportOptions = {}
): void {
  const { includeAi = false, aiSummary = null, filterSummary } = options;

  const formatted = rows.map((r) => {
    const base: Record<string, string> = {
      'Nomor Tiket': r.ticketNumber,
      'Tanggal Masuk': r.createdAt.slice(0, 16).replace('T', ' '),
      'Perusahaan Terlapor': r.targetCompany,
      Departemen: r.department,
      Kategori: r.category,
      Urgensi: r.urgency,
      Status: r.status,
      Penerima: r.recipients || '-',
      Pelapor: r.reporterDisplay,
      Judul: r.title,
      'Uraian Kritik / Laporan': r.description || '-',
      'Status SLA': r.slaStatus,
      Frekuensi: r.recurrence,
      'Tanggal Selesai': r.resolvedAt ? r.resolvedAt.slice(0, 16).replace('T', ' ') : '-',
      'Alasan Penutupan': r.closedReason || '-',
    };

    if (includeAi) {
      base['Analisa AI (Ringkasan)'] = r.aiSummary || '-';
      base['Risiko AI'] = r.aiRisk || '-';
      base['Rekomendasi AI'] = r.aiRecommendation || '-';
      base['Engine AI'] = r.aiProvider || '-';
    }

    return base;
  });

  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(formatted);
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Kritik & Laporan Masuk');

  if (includeAi && aiSummary) {
    const aiRows = [
      { Bagian: 'Cakupan Filter', Isi: filterSummary || scopeLabel },
      { Bagian: 'Engine AI', Isi: `${aiSummary.provider} (${aiSummary.modelId})` },
      { Bagian: 'Ringkasan Eksekutif AI', Isi: aiSummary.summary },
      { Bagian: 'Fakta Teridentifikasi', Isi: (aiSummary.facts || []).join('\n• ') },
      { Bagian: 'Pola & Tren Masalah', Isi: (aiSummary.patterns || []).join('\n• ') },
      { Bagian: 'Risiko Terindikasi', Isi: (aiSummary.risks || []).join('\n• ') },
      { Bagian: 'Rekomendasi Tindak Lanjut', Isi: (aiSummary.recommendations || []).join('\n• ') },
      { Bagian: 'Tiket Terkait', Isi: (aiSummary.referencedTickets || []).join(', ') || '-' },
    ];
    const aiSheet = XLSX.utils.json_to_sheet(aiRows);
    XLSX.utils.book_append_sheet(workbook, aiSheet, 'Analisa AI');
  }

  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(workbook, `ALTRATEX-VOICE-Laporan-${scopeLabel}-${stamp}.xlsx`);
}

export function exportReportsToPdf(
  rows: ExportRow[],
  scopeLabel: string,
  options: ExportOptions = {}
): void {
  const { includeAi = false, aiSummary = null, filterSummary } = options;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text('ALTRATEX VOICE — Ekspor Kritik, Saran & Laporan Masuk', 40, 38);

  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Filter: ${filterSummary || scopeLabel} | Total: ${rows.length} laporan | Dicetak: ${new Date().toLocaleString('id-ID')}`,
    40,
    54
  );

  const head = includeAi
    ? [['Tiket', 'Tanggal', 'Perusahaan', 'Dept', 'Kategori', 'Urgensi', 'Status', 'Penerima', 'Judul & Ringkasan', 'Analisa AI']]
    : [['Tiket', 'Tanggal', 'Perusahaan', 'Dept', 'Kategori', 'Urgensi', 'Status', 'Penerima', 'Pelapor', 'Judul & Uraian']];

  const body = rows.map((r) => {
    const titleDesc = `${r.title}${r.description ? ` — ${r.description.slice(0, 90)}` : ''}`;
    if (includeAi) {
      return [
        r.ticketNumber,
        r.createdAt.slice(0, 10),
        r.targetCompany,
        r.department,
        r.category,
        r.urgency,
        r.status,
        (r.recipients || '-').slice(0, 22),
        titleDesc.slice(0, 85),
        r.aiSummary ? r.aiSummary.slice(0, 85) : '-',
      ];
    }
    return [
      r.ticketNumber,
      r.createdAt.slice(0, 10),
      r.targetCompany,
      r.department,
      r.category,
      r.urgency,
      r.status,
      (r.recipients || '-').slice(0, 22),
      r.reporterDisplay,
      titleDesc.slice(0, 95),
    ];
  });

  autoTable(doc, {
    startY: 68,
    head,
    body,
    styles: { fontSize: 7.2, cellPadding: 3.5, overflow: 'linebreak' },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  if (includeAi && aiSummary) {
    const docWithTable = doc as jsPDF & { lastAutoTable?: { finalY: number } };
    const startY = (docWithTable.lastAutoTable?.finalY ?? 100) + 18;

    autoTable(doc, {
      startY,
      head: [[`Analisa AI Eksekutif (${aiSummary.provider} · ${aiSummary.modelId})`, 'Uraian']],
      body: [
        ['Ringkasan Eksekutif', aiSummary.summary || '-'],
        ['Pola & Tren Masalah', (aiSummary.patterns || []).join(' • ') || '-'],
        ['Risiko Terindikasi', (aiSummary.risks || []).join(' • ') || '-'],
        ['Rekomendasi Tindak Lanjut', (aiSummary.recommendations || []).join(' • ') || '-'],
        ['Tiket Referensi', (aiSummary.referencedTickets || []).join(', ') || '-'],
      ],
      styles: { fontSize: 8, cellPadding: 5, overflow: 'linebreak' },
      headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255] },
      columnStyles: { 0: { cellWidth: 160, fontStyle: 'bold' } },
    });
  }

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`ALTRATEX-VOICE-Laporan-${scopeLabel}-${stamp}.pdf`);
}
