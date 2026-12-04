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
  confidentiality?: string;
  reporterDisplay: string;
  reporterCompany: string;
  targetCompany: string;
  involvedCompanies?: string;
  department: string;
  recipients?: string;
  slaStatus: string;
  slaResolutionDue?: string | null;
  recurrence: string;
  firstRespondedAt?: string | null;
  createdAt: string;
  resolvedAt: string | null;
  closedReason: string | null;
  investigationStatus?: string | null;
  investigationSummary?: string | null;
  investigationFindings?: string | null;
  correctiveActions?: string | null;
  attachmentCount?: number;
  attachmentNames?: string | null;
  messageCount?: number;
  aiSummary?: string | null;
  aiFacts?: string | null;
  aiAllegations?: string | null;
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

function formatDateTime(val?: string | null): string {
  if (!val) return '-';
  return val.slice(0, 16).replace('T', ' ');
}

function cleanText(val?: string | null): string {
  if (!val) return '-';
  const normalized = val.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  return normalized || '-';
}

export function exportReportsToExcel(
  rows: ExportRow[],
  scopeLabel: string,
  options: ExportOptions = {}
): void {
  const { includeAi = false, aiSummary = null, filterSummary } = options;

  const formatted = rows.map((r) => {
    const base: Record<string, string | number> = {
      'Nomor Tiket': r.ticketNumber,
      'Tanggal Masuk': formatDateTime(r.createdAt),
      'Perusahaan Pelapor': r.reporterCompany || '-',
      'Perusahaan Terlapor': r.targetCompany,
      'Perusahaan Terkait': r.involvedCompanies || r.targetCompany,
      Departemen: r.department,
      Kategori: r.category,
      Urgensi: r.urgency,
      Status: r.status,
      'Sifat Laporan': r.confidentiality || '-',
      Penerima: r.recipients || '-',
      Pelapor: r.reporterDisplay,
      Judul: cleanText(r.title),
      'Uraian Kritik / Laporan': cleanText(r.description),
      'Status SLA': r.slaStatus,
      'Tenggat SLA': formatDateTime(r.slaResolutionDue),
      'Respon Pertama': formatDateTime(r.firstRespondedAt),
      Frekuensi: r.recurrence,
      'Tanggal Selesai': formatDateTime(r.resolvedAt),
      'Alasan Penutupan': cleanText(r.closedReason),
      'Status Investigasi': r.investigationStatus || '-',
      'Ringkasan Investigasi': cleanText(r.investigationSummary),
      'Temuan Investigasi': cleanText(r.investigationFindings),
      'Tindakan Korektif': cleanText(r.correctiveActions),
      'Jumlah Lampiran': r.attachmentCount ?? 0,
      'Daftar Lampiran': cleanText(r.attachmentNames),
      'Jumlah Pesan Tindak Lanjut': r.messageCount ?? 0,
    };

    if (includeAi) {
      base['Engine AI'] = r.aiProvider || '-';
      base['Analisa AI (Ringkasan)'] = cleanText(r.aiSummary);
      base['Fakta AI'] = cleanText(r.aiFacts);
      base['Dugaan / Klaim AI'] = cleanText(r.aiAllegations);
      base['Risiko AI'] = cleanText(r.aiRisk);
      base['Rekomendasi AI'] = cleanText(r.aiRecommendation);
    }

    return base;
  });

  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(formatted);
  const colWidths = [
    { wch: 18 }, // Nomor Tiket
    { wch: 18 }, // Tanggal Masuk
    { wch: 22 }, // Perusahaan Pelapor
    { wch: 24 }, // Perusahaan Terlapor
    { wch: 24 }, // Perusahaan Terkait
    { wch: 20 }, // Departemen
    { wch: 16 }, // Kategori
    { wch: 12 }, // Urgensi
    { wch: 16 }, // Status
    { wch: 20 }, // Sifat Laporan
    { wch: 28 }, // Penerima
    { wch: 22 }, // Pelapor
    { wch: 36 }, // Judul
    { wch: 68 }, // Uraian Kritik / Laporan
    { wch: 14 }, // Status SLA
    { wch: 18 }, // Tenggat SLA
    { wch: 18 }, // Respon Pertama
    { wch: 12 }, // Frekuensi
    { wch: 18 }, // Tanggal Selesai
    { wch: 32 }, // Alasan Penutupan
    { wch: 18 }, // Status Investigasi
    { wch: 36 }, // Ringkasan Investigasi
    { wch: 42 }, // Temuan Investigasi
    { wch: 42 }, // Tindakan Korektif
    { wch: 14 }, // Jumlah Lampiran
    { wch: 30 }, // Daftar Lampiran
    { wch: 16 }, // Jumlah Pesan
  ];
  if (includeAi) {
    colWidths.push(
      { wch: 22 },
      { wch: 45 },
      { wch: 40 },
      { wch: 40 },
      { wch: 40 },
      { wch: 45 }
    );
  }
  worksheet['!cols'] = colWidths;
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Kritik & Laporan Masuk');

  if (includeAi && aiSummary) {
    const aiRows = [
      { Bagian: 'Cakupan Filter', Isi: filterSummary || scopeLabel },
      { Bagian: 'Engine AI', Isi: `${aiSummary.provider} (${aiSummary.modelId})` },
      { Bagian: 'Ringkasan Eksekutif AI', Isi: aiSummary.summary },
      { Bagian: 'Fakta Teridentifikasi', Isi: (aiSummary.facts || []).map((x) => `• ${x}`).join('\n') || '-' },
      { Bagian: 'Pola & Tren Masalah', Isi: (aiSummary.patterns || []).map((x) => `• ${x}`).join('\n') || '-' },
      { Bagian: 'Risiko Terindikasi', Isi: (aiSummary.risks || []).map((x) => `• ${x}`).join('\n') || '-' },
      { Bagian: 'Rekomendasi Tindak Lanjut', Isi: (aiSummary.recommendations || []).map((x) => `• ${x}`).join('\n') || '-' },
      { Bagian: 'Tiket Terkait', Isi: (aiSummary.referencedTickets || []).join(', ') || '-' },
    ];
    const aiSheet = XLSX.utils.json_to_sheet(aiRows);
    aiSheet['!cols'] = [{ wch: 28 }, { wch: 90 }];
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
  const marginX = 24;

  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text('ALTRATEX VOICE — Ekspor Kritik, Saran & Laporan Masuk', marginX, 34);

  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const subtitleLines = doc.splitTextToSize(
    `Filter: ${filterSummary || scopeLabel} | Total: ${rows.length} laporan | Dicetak: ${new Date().toLocaleString('id-ID')}`,
    794
  );
  doc.text(subtitleLines, marginX, 49);

  const head = includeAi
    ? [
        [
          'Tiket & Tgl',
          'Perusahaan & Dept',
          'Kategori / Urgensi / Status',
          'Penerima & Pelapor',
          'Judul & Uraian Lengkap',
          'SLA & Tindak Lanjut',
          'Analisa AI Tiket',
        ],
      ]
    : [
        [
          'Tiket & Tgl',
          'Perusahaan & Dept',
          'Kategori / Urgensi / Status',
          'Penerima & Pelapor',
          'Judul & Uraian Lengkap',
          'SLA & Tindak Lanjut',
        ],
      ];

  const body = rows.map((r) => {
    const ticketCol = `${r.ticketNumber}\n${formatDateTime(r.createdAt)}`;
    const companyCol = `Terlapor: ${r.targetCompany}${
      r.involvedCompanies && r.involvedCompanies !== r.targetCompany ? `\nTerkait: ${r.involvedCompanies}` : ''
    }\nDept: ${r.department}`;
    const statusCol = `${r.category}\nUrgensi: ${r.urgency}\nStatus: ${r.status}${
      r.confidentiality ? `\n(${r.confidentiality})` : ''
    }`;
    const peopleCol = `Penerima:\n${cleanText(r.recipients)}\n\nPelapor:\n${cleanText(r.reporterDisplay)}${
      r.reporterCompany && r.reporterCompany !== '-' ? ` (${r.reporterCompany})` : ''
    }`;
    const titleAndDesc = `Judul:\n${cleanText(r.title)}\n\nUraian:\n${cleanText(r.description)}`;

    const followUpLines: string[] = [
      `SLA: ${r.slaStatus} (${r.recurrence})`,
      r.resolvedAt ? `Selesai: ${formatDateTime(r.resolvedAt)}` : 'Belum selesai',
    ];
    if (r.closedReason) followUpLines.push(`Alasan Tutup: ${cleanText(r.closedReason)}`);
    if (r.investigationStatus && r.investigationStatus !== 'BELUM_DIMULAI') {
      followUpLines.push(`Investigasi: ${r.investigationStatus}`);
    }
    if ((r.attachmentCount ?? 0) > 0 || (r.messageCount ?? 0) > 0) {
      followUpLines.push(`Lampiran: ${r.attachmentCount ?? 0} · Pesan: ${r.messageCount ?? 0}`);
    }
    const followUpCol = followUpLines.join('\n');

    if (includeAi) {
      const aiLines: string[] = [];
      if (r.aiProvider) aiLines.push(`[${r.aiProvider}]`);
      if (r.aiSummary) aiLines.push(cleanText(r.aiSummary));
      if (r.aiRisk) aiLines.push(`Risiko: ${cleanText(r.aiRisk)}`);
      if (r.aiRecommendation) aiLines.push(`Saran: ${cleanText(r.aiRecommendation)}`);
      return [
        ticketCol,
        companyCol,
        statusCol,
        peopleCol,
        titleAndDesc,
        followUpCol,
        aiLines.length > 0 ? aiLines.join('\n') : '-',
      ];
    }

    return [ticketCol, companyCol, statusCol, peopleCol, titleAndDesc, followUpCol];
  });

  const tableStartY = 49 + subtitleLines.length * 11 + 8;

  autoTable(doc, {
    startY: tableStartY,
    margin: { left: marginX, right: marginX },
    head,
    body,
    rowPageBreak: 'auto',
    styles: {
      fontSize: 7.4,
      cellPadding: 4,
      overflow: 'linebreak',
      valign: 'top',
      textColor: [15, 23, 42],
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: includeAi
      ? {
          0: { cellWidth: 74 },
          1: { cellWidth: 96 },
          2: { cellWidth: 88 },
          3: { cellWidth: 100 },
          4: { cellWidth: 210 },
          5: { cellWidth: 96 },
          6: { cellWidth: 130 },
        }
      : {
          0: { cellWidth: 78 },
          1: { cellWidth: 108 },
          2: { cellWidth: 96 },
          3: { cellWidth: 112 },
          4: { cellWidth: 284 },
          5: { cellWidth: 116 },
        },
  });

  const docWithTable = doc as jsPDF & { lastAutoTable?: { finalY: number } };

  // Detailed per-ticket breakdown section so all fields (investigation, corrective actions, attachments, etc.) are 100% preserved
  let currentY = (docWithTable.lastAutoTable?.finalY ?? 120) + 18;
  if (currentY > 500) {
    doc.addPage();
    currentY = 36;
  }

  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Rincian Lengkap Setiap Laporan Masuk', marginX, currentY);
  currentY += 10;

  rows.forEach((r, idx) => {
    if (currentY > 500) {
      doc.addPage();
      currentY = 34;
    }

    const detailRows: Array<[string, string]> = [
      ['Judul Lengkap', cleanText(r.title)],
      ['Uraian Lengkap', cleanText(r.description)],
      [
        'Perusahaan & Unit',
        `Pelapor: ${r.reporterCompany || '-'} | Terlapor: ${r.targetCompany}${
          r.involvedCompanies && r.involvedCompanies !== r.targetCompany ? ` | Terkait: ${r.involvedCompanies}` : ''
        } | Departemen: ${r.department}`,
      ],
      [
        'Klasifikasi & Penerima',
        `Kategori: ${r.category} | Urgensi: ${r.urgency} | Status: ${r.status} | Sifat: ${r.confidentiality || '-'}\nPenerima: ${cleanText(
          r.recipients
        )} | Pelapor: ${cleanText(r.reporterDisplay)}`,
      ],
      [
        'Waktu & SLA',
        `Masuk: ${formatDateTime(r.createdAt)} | Respon Pertama: ${formatDateTime(
          r.firstRespondedAt
        )} | Tenggat SLA: ${formatDateTime(r.slaResolutionDue)} | Selesai: ${formatDateTime(r.resolvedAt)} | SLA: ${
          r.slaStatus
        } (${r.recurrence})`,
      ],
    ];

    if (r.closedReason) {
      detailRows.push(['Alasan Penutupan', cleanText(r.closedReason)]);
    }
    if (r.investigationSummary || r.investigationFindings || (r.investigationStatus && r.investigationStatus !== 'BELUM_DIMULAI')) {
      detailRows.push([
        `Investigasi (${r.investigationStatus || '-'})`,
        `Ringkasan: ${cleanText(r.investigationSummary)}\nTemuan: ${cleanText(r.investigationFindings)}`,
      ]);
    }
    if (r.correctiveActions) {
      detailRows.push(['Tindakan Korektif', cleanText(r.correctiveActions)]);
    }
    detailRows.push([
      'Lampiran & Percakapan',
      `Jumlah Lampiran: ${r.attachmentCount ?? 0}${
        r.attachmentNames ? ` (${cleanText(r.attachmentNames)})` : ''
      } | Pesan Tindak Lanjut: ${r.messageCount ?? 0}`,
    ]);

    if (includeAi && (r.aiSummary || r.aiFacts || r.aiAllegations || r.aiRisk || r.aiRecommendation)) {
      detailRows.push([
        `Analisa AI (${r.aiProvider || 'AI'})`,
        [
          r.aiSummary ? `Ringkasan: ${cleanText(r.aiSummary)}` : null,
          r.aiFacts ? `Fakta: ${cleanText(r.aiFacts)}` : null,
          r.aiAllegations ? `Dugaan: ${cleanText(r.aiAllegations)}` : null,
          r.aiRisk ? `Risiko: ${cleanText(r.aiRisk)}` : null,
          r.aiRecommendation ? `Rekomendasi: ${cleanText(r.aiRecommendation)}` : null,
        ]
          .filter(Boolean)
          .join('\n'),
      ]);
    }

    autoTable(doc, {
      startY: currentY,
      margin: { left: marginX, right: marginX },
      head: [[`${idx + 1}. ${r.ticketNumber} (${r.status})`, `Masuk: ${formatDateTime(r.createdAt)} · ${r.targetCompany}`]],
      body: detailRows,
      rowPageBreak: 'auto',
      styles: {
        fontSize: 7.6,
        cellPadding: 4,
        overflow: 'linebreak',
        valign: 'top',
        textColor: [15, 23, 42],
      },
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { cellWidth: 145, fontStyle: 'bold', fillColor: [248, 250, 252] },
        1: { cellWidth: 649 },
      },
    });

    currentY = (docWithTable.lastAutoTable?.finalY ?? currentY + 60) + 12;
  });

  if (includeAi && aiSummary) {
    let startY = (docWithTable.lastAutoTable?.finalY ?? 100) + 16;
    if (startY > 480) {
      doc.addPage();
      startY = 36;
    }

    autoTable(doc, {
      startY,
      margin: { left: marginX, right: marginX },
      head: [[`Analisa AI Eksekutif (${aiSummary.provider} · ${aiSummary.modelId})`, 'Uraian']],
      body: [
        ['Ringkasan Eksekutif', cleanText(aiSummary.summary)],
        ['Fakta Teridentifikasi', (aiSummary.facts || []).map((x) => `• ${x}`).join('\n') || '-'],
        ['Pola & Tren Masalah', (aiSummary.patterns || []).map((x) => `• ${x}`).join('\n') || '-'],
        ['Risiko Terindikasi', (aiSummary.risks || []).map((x) => `• ${x}`).join('\n') || '-'],
        ['Rekomendasi Tindak Lanjut', (aiSummary.recommendations || []).map((x) => `• ${x}`).join('\n') || '-'],
        ['Tiket Referensi', (aiSummary.referencedTickets || []).join(', ') || '-'],
      ],
      rowPageBreak: 'auto',
      styles: { fontSize: 8, cellPadding: 5, overflow: 'linebreak', valign: 'top' },
      headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255] },
      columnStyles: {
        0: { cellWidth: 160, fontStyle: 'bold', fillColor: [248, 250, 252] },
        1: { cellWidth: 634 },
      },
    });
  }

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`ALTRATEX-VOICE-Laporan-${scopeLabel}-${stamp}.pdf`);
}
