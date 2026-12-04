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
  includeDetails?: boolean;
  aiSummary?: ExportAiSummary | null;
  filterSummary?: string;
}

interface AiSectionPalette {
  text: [number, number, number];
  bg: [number, number, number];
}

const AI_SECTION_PALETTES: Record<string, AiSectionPalette> = {
  ENGINE: { text: [67, 56, 202], bg: [238, 242, 255] },
  '1': { text: [29, 78, 216], bg: [239, 246, 255] }, // Biru - Ringkasan
  '2': { text: [15, 118, 110], bg: [240, 253, 250] }, // Toska - Fakta
  '3': { text: [180, 83, 9], bg: [255, 251, 235] }, // Amber - Dugaan / Klaim
  '4': { text: [190, 18, 60], bg: [255, 241, 242] }, // Merah - Risiko
  '5': { text: [4, 120, 87], bg: [236, 253, 245] }, // Hijau - Rekomendasi / Saran
};

function formatDateTime(val?: string | null): string {
  if (!val) return '-';
  return val.slice(0, 16).replace('T', ' ');
}

function cleanText(val?: string | null): string {
  if (!val) return '-';
  const normalized = val.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  return normalized || '-';
}

function buildTicketAiDisplayText(r: ExportRow): string {
  const parts: string[] = [];
  if (r.aiProvider) parts.push(`[${r.aiProvider}]`);
  if (r.aiSummary) parts.push(`1. Ringkasan:\n${cleanText(r.aiSummary)}`);
  if (r.aiFacts) parts.push(`2. Fakta:\n${cleanText(r.aiFacts)}`);
  if (r.aiAllegations) parts.push(`3. Dugaan / Klaim:\n${cleanText(r.aiAllegations)}`);
  if (r.aiRisk) parts.push(`4. Risiko:\n${cleanText(r.aiRisk)}`);
  if (r.aiRecommendation) parts.push(`5. Rekomendasi / Saran:\n${cleanText(r.aiRecommendation)}`);
  return parts.length > 0 ? parts.join('\n') : '-';
}

function detectAiLineHeading(line: string): string | null {
  const trimmed = line.trim();
  if (/^\[.+\]$/.test(trimmed)) return 'ENGINE';
  const m = trimmed.match(/^([1-5])\.\s+(Ringkasan|Fakta|Dugaan|Risiko|Rekomendasi)/i);
  return m ? m[1] : null;
}

export function exportReportsToExcel(
  rows: ExportRow[],
  scopeLabel: string,
  options: ExportOptions = {}
): void {
  const { includeAi = false, includeDetails = false, aiSummary = null, filterSummary } = options;

  const recapRows = rows.map((r) => {
    const base: Record<string, string | number> = {
      'Nomor Tiket': r.ticketNumber,
      'Tanggal Masuk': formatDateTime(r.createdAt),
      'Perusahaan Terlapor': r.targetCompany,
      Departemen: r.department,
      Kategori: r.category,
      Urgensi: r.urgency,
      Status: r.status,
      Penerima: r.recipients || '-',
      Pelapor: r.reporterDisplay,
      Judul: cleanText(r.title),
      'Uraian Kritik / Laporan': cleanText(r.description),
      'Status SLA': r.slaStatus,
      Frekuensi: r.recurrence,
      'Tanggal Selesai': formatDateTime(r.resolvedAt),
    };

    if (includeAi) {
      base['Engine AI'] = r.aiProvider || '-';
      base['1. Ringkasan AI'] = cleanText(r.aiSummary);
      base['2. Fakta AI'] = cleanText(r.aiFacts);
      base['3. Dugaan / Klaim AI'] = cleanText(r.aiAllegations);
      base['4. Risiko AI'] = cleanText(r.aiRisk);
      base['5. Rekomendasi / Saran AI'] = cleanText(r.aiRecommendation);
    }

    return base;
  });

  const workbook = XLSX.utils.book_new();
  const recapSheet = XLSX.utils.json_to_sheet(recapRows);
  const recapColWidths = [
    { wch: 18 }, // Nomor Tiket
    { wch: 18 }, // Tanggal Masuk
    { wch: 24 }, // Perusahaan Terlapor
    { wch: 20 }, // Departemen
    { wch: 16 }, // Kategori
    { wch: 12 }, // Urgensi
    { wch: 16 }, // Status
    { wch: 28 }, // Penerima
    { wch: 22 }, // Pelapor
    { wch: 40 }, // Judul
    { wch: 72 }, // Uraian Kritik / Laporan
    { wch: 14 }, // Status SLA
    { wch: 12 }, // Frekuensi
    { wch: 18 }, // Tanggal Selesai
  ];
  if (includeAi) {
    recapColWidths.push(
      { wch: 24 },
      { wch: 48 },
      { wch: 42 },
      { wch: 42 },
      { wch: 44 },
      { wch: 48 }
    );
  }
  recapSheet['!cols'] = recapColWidths;
  XLSX.utils.book_append_sheet(workbook, recapSheet, 'Rekap Laporan Masuk');

  if (includeDetails) {
    const detailRows = rows.map((r) => {
      const item: Record<string, string | number> = {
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
        'Judul Lengkap': cleanText(r.title),
        'Uraian Lengkap': cleanText(r.description),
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
        item['Engine AI'] = r.aiProvider || '-';
        item['1. Ringkasan AI'] = cleanText(r.aiSummary);
        item['2. Fakta AI'] = cleanText(r.aiFacts);
        item['3. Dugaan / Klaim AI'] = cleanText(r.aiAllegations);
        item['4. Risiko AI'] = cleanText(r.aiRisk);
        item['5. Rekomendasi / Saran AI'] = cleanText(r.aiRecommendation);
      }
      return item;
    });

    const detailSheet = XLSX.utils.json_to_sheet(detailRows);
    const detailWidths = [
      { wch: 18 },
      { wch: 18 },
      { wch: 22 },
      { wch: 24 },
      { wch: 28 },
      { wch: 20 },
      { wch: 16 },
      { wch: 12 },
      { wch: 16 },
      { wch: 22 },
      { wch: 28 },
      { wch: 22 },
      { wch: 40 },
      { wch: 72 },
      { wch: 14 },
      { wch: 18 },
      { wch: 18 },
      { wch: 12 },
      { wch: 18 },
      { wch: 32 },
      { wch: 18 },
      { wch: 38 },
      { wch: 44 },
      { wch: 44 },
      { wch: 14 },
      { wch: 32 },
      { wch: 16 },
    ];
    if (includeAi) {
      detailWidths.push(
        { wch: 24 },
        { wch: 48 },
        { wch: 42 },
        { wch: 42 },
        { wch: 44 },
        { wch: 48 }
      );
    }
    detailSheet['!cols'] = detailWidths;
    XLSX.utils.book_append_sheet(workbook, detailSheet, 'Rincian Lengkap');
  }

  if (includeAi && aiSummary) {
    const aiRows = [
      { Bagian: 'Cakupan Filter', Isi: filterSummary || scopeLabel },
      { Bagian: 'Engine AI', Isi: `${aiSummary.provider} (${aiSummary.modelId})` },
      { Bagian: '1. Ringkasan Eksekutif AI', Isi: aiSummary.summary },
      { Bagian: '2. Fakta Teridentifikasi', Isi: (aiSummary.facts || []).map((x) => `• ${x}`).join('\n') || '-' },
      { Bagian: '3. Pola & Tren Masalah', Isi: (aiSummary.patterns || []).map((x) => `• ${x}`).join('\n') || '-' },
      { Bagian: '4. Risiko Terindikasi', Isi: (aiSummary.risks || []).map((x) => `• ${x}`).join('\n') || '-' },
      { Bagian: '5. Rekomendasi Tindak Lanjut', Isi: (aiSummary.recommendations || []).map((x) => `• ${x}`).join('\n') || '-' },
      { Bagian: '6. Tiket Terkait', Isi: (aiSummary.referencedTickets || []).join(', ') || '-' },
    ];
    const aiSheet = XLSX.utils.json_to_sheet(aiRows);
    aiSheet['!cols'] = [{ wch: 30 }, { wch: 92 }];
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
  const { includeAi = false, includeDetails = false, aiSummary = null, filterSummary } = options;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const marginX = 24;
  const usableWidth = 842 - marginX * 2; // 794pt

  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text('ALTRATEX VOICE — Rekap Kritik, Saran & Laporan Masuk', marginX, 32);

  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const subtitleLines = doc.splitTextToSize(
    `Filter: ${filterSummary || scopeLabel} | Total: ${rows.length} laporan | Dicetak: ${new Date().toLocaleString('id-ID')}`,
    usableWidth
  );
  doc.text(subtitleLines, marginX, 47);

  // Widened Judul & Uraian + Analisa AI columns for crisp readability (no duplication on same page)
  const head = includeAi
    ? [
        [
          'Tiket & Info',
          'Unit, Pihak & SLA',
          'Judul & Uraian Lengkap',
          'Analisa AI Tiket (Berurutan & Berwarna)',
        ],
      ]
    : [
        [
          'Tiket & Tanggal',
          'Perusahaan & Dept',
          'Kategori & Status',
          'Penerima & Pelapor',
          'Judul & Uraian Lengkap',
          'SLA & Tindak Lanjut',
        ],
      ];

  const body = rows.map((r) => {
    const titleAndDesc = `Judul:\n${cleanText(r.title)}\n\nUraian:\n${cleanText(r.description)}`;

    if (includeAi) {
      const ticketInfo = [
        r.ticketNumber,
        formatDateTime(r.createdAt),
        `Kategori: ${r.category}`,
        `Urgensi: ${r.urgency}`,
        `Status: ${r.status}`,
        r.confidentiality ? `Sifat: ${r.confidentiality}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const unitAndPeople = [
        `Terlapor: ${r.targetCompany}`,
        `Dept: ${r.department}`,
        `Penerima: ${cleanText(r.recipients)}`,
        `Pelapor: ${cleanText(r.reporterDisplay)}`,
        `SLA: ${r.slaStatus} (${r.recurrence})`,
        r.resolvedAt ? `Selesai: ${formatDateTime(r.resolvedAt)}` : 'Status: Belum selesai',
      ].join('\n');

      return [ticketInfo, unitAndPeople, titleAndDesc, buildTicketAiDisplayText(r)];
    }

    const followUpLines: string[] = [
      `SLA: ${r.slaStatus} (${r.recurrence})`,
      r.resolvedAt ? `Selesai: ${formatDateTime(r.resolvedAt)}` : 'Belum selesai',
    ];
    if (r.investigationStatus && r.investigationStatus !== 'BELUM_DIMULAI') {
      followUpLines.push(`Investigasi: ${r.investigationStatus}`);
    }
    if ((r.attachmentCount ?? 0) > 0 || (r.messageCount ?? 0) > 0) {
      followUpLines.push(`Lampiran: ${r.attachmentCount ?? 0} · Pesan: ${r.messageCount ?? 0}`);
    }

    return [
      `${r.ticketNumber}\n${formatDateTime(r.createdAt)}`,
      `${r.targetCompany}\nDept: ${r.department}`,
      `${r.category}\nUrgensi: ${r.urgency}\nStatus: ${r.status}`,
      `Penerima: ${cleanText(r.recipients)}\n\nPelapor: ${cleanText(r.reporterDisplay)}`,
      titleAndDesc,
      followUpLines.join('\n'),
    ];
  });

  const tableStartY = 47 + subtitleLines.length * 11 + 8;
  const savedAiCellLines = new WeakMap<object, string[]>();
  const savedAiStartSection = new WeakMap<object, string | null>();
  const aiColIndex = 3;

  autoTable(doc, {
    startY: tableStartY,
    margin: { left: marginX, right: marginX },
    head,
    body,
    rowPageBreak: 'auto',
    styles: {
      fontSize: 7.5,
      cellPadding: 4.5,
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
          0: { cellWidth: 92 },
          1: { cellWidth: 128 },
          2: { cellWidth: 274 },
          3: { cellWidth: 300, cellPadding: { top: 4.5, right: 5, bottom: 4.5, left: 9 } },
        }
      : {
          0: { cellWidth: 74 },
          1: { cellWidth: 102 },
          2: { cellWidth: 92 },
          3: { cellWidth: 108 },
          4: { cellWidth: 314 },
          5: { cellWidth: 104 },
        },
    willDrawCell: (data) => {
      if (!includeAi || data.section !== 'body' || data.column.index !== aiColIndex) return;
      if (!data.cell.text || data.cell.text.length === 0) return;

      const lines = [...data.cell.text];
      savedAiCellLines.set(data.cell, lines);

      // Determine starting section in case row split across pages
      const rawText = typeof data.cell.raw === 'string' ? data.cell.raw : '';
      const firstLine = lines[0]?.trim() || '';
      let activeKey: string | null = null;
      if (rawText && firstLine) {
        const rawLines = rawText.split('\n');
        const idxInRaw = rawLines.findIndex((rl) => rl.includes(firstLine));
        if (idxInRaw > 0) {
          for (let i = idxInRaw; i >= 0; i--) {
            const detected = detectAiLineHeading(rawLines[i]);
            if (detected) {
              activeKey = detected;
              break;
            }
          }
        }
      }
      savedAiStartSection.set(data.cell, activeKey);
      data.cell.text = [];
    },
    didDrawCell: (data) => {
      if (!includeAi || data.section !== 'body' || data.column.index !== aiColIndex) return;
      const lines = savedAiCellLines.get(data.cell);
      if (!lines || lines.length === 0) return;

      const pos = data.cell.getTextPos();
      const fontSize = data.cell.styles.fontSize || 7.5;
      doc.setFontSize(fontSize);
      const lineHeightFactor = doc.getLineHeightFactor ? doc.getLineHeightFactor() : 1.15;
      const lineHeight = fontSize * lineHeightFactor;
      const innerWidth = Math.max(20, data.cell.width - data.cell.padding('left') - data.cell.padding('right'));

      let y = pos.y + fontSize * (2 - 1.15);
      let currentKey: string | null = savedAiStartSection.get(data.cell) ?? null;

      for (const line of lines) {
        const headingKey = detectAiLineHeading(line);
        if (headingKey) {
          currentKey = headingKey;
          const palette = AI_SECTION_PALETTES[headingKey] || AI_SECTION_PALETTES['1'];

          // Subtle tinted header pill across inner cell width
          doc.setFillColor(...palette.bg);
          doc.rect(pos.x - 4, y - fontSize * 0.85, innerWidth + 4, lineHeight, 'F');
          doc.setFillColor(...palette.text);
          doc.rect(pos.x - 4, y - fontSize * 0.85, 2.2, lineHeight, 'F');

          doc.setFont('helvetica', 'bold');
          doc.setTextColor(...palette.text);
          doc.text(line, pos.x + 1, y);
        } else {
          const palette = currentKey ? AI_SECTION_PALETTES[currentKey] : null;
          if (palette && line.trim()) {
            doc.setFillColor(...palette.text);
            doc.rect(pos.x - 4, y - fontSize * 0.85, 1.5, lineHeight, 'F');
          }
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(30, 41, 59);
          doc.text(line, pos.x + 1, y);
        }
        y += lineHeight;
      }

      // Reset font state
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
    },
  });

  const docWithTable = doc as jsPDF & { lastAutoTable?: { finalY: number } };

  // Page 2+: Rincian Lengkap Per Tiket ONLY when explicitly requested, always starting on the next sheet of paper
  if (includeDetails) {
    doc.addPage();
    let currentY = 34;

    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text('Rincian Lengkap Setiap Laporan Masuk', marginX, currentY);
    doc.setFontSize(8.2);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Mencakup data perusahaan pelapor/terkait, SLA, investigasi, tindakan korektif, lampiran, dan analisa AI (${rows.length} tiket).`,
      marginX,
      currentY + 13
    );
    currentY += 24;

    rows.forEach((r, idx) => {
      if (idx > 0 && currentY > 470) {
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
      if (
        r.investigationSummary ||
        r.investigationFindings ||
        (r.investigationStatus && r.investigationStatus !== 'BELUM_DIMULAI')
      ) {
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
        if (r.aiSummary) detailRows.push([`AI · 1. Ringkasan (${r.aiProvider || 'AI'})`, cleanText(r.aiSummary)]);
        if (r.aiFacts) detailRows.push(['AI · 2. Fakta', cleanText(r.aiFacts)]);
        if (r.aiAllegations) detailRows.push(['AI · 3. Dugaan / Klaim', cleanText(r.aiAllegations)]);
        if (r.aiRisk) detailRows.push(['AI · 4. Risiko', cleanText(r.aiRisk)]);
        if (r.aiRecommendation) detailRows.push(['AI · 5. Rekomendasi / Saran', cleanText(r.aiRecommendation)]);
      }

      autoTable(doc, {
        startY: currentY,
        margin: { left: marginX, right: marginX },
        head: [[`${idx + 1}. ${r.ticketNumber} (${r.status})`, `Masuk: ${formatDateTime(r.createdAt)} · ${r.targetCompany}`]],
        body: detailRows,
        rowPageBreak: 'auto',
        styles: {
          fontSize: 7.6,
          cellPadding: 4.5,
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
          0: { cellWidth: 155, fontStyle: 'bold', fillColor: [248, 250, 252] },
          1: { cellWidth: usableWidth - 155 },
        },
        didParseCell: (data) => {
          if (data.section !== 'body') return;
          const label = String(data.row.raw && Array.isArray(data.row.raw) ? data.row.raw[0] : '');
          const m = label.match(/^AI · ([1-5])\./);
          if (m) {
            const palette = AI_SECTION_PALETTES[m[1]];
            if (palette) {
              if (data.column.index === 0) {
                data.cell.styles.fillColor = palette.bg;
                data.cell.styles.textColor = palette.text;
              } else {
                data.cell.styles.fillColor = [255, 255, 255];
              }
            }
          }
        },
      });

      currentY = (docWithTable.lastAutoTable?.finalY ?? currentY + 60) + 14;
    });
  }

  // Executive AI summary table (when generated manually in ExportReportsModal)
  if (includeAi && aiSummary) {
    let startY = (docWithTable.lastAutoTable?.finalY ?? 100) + 18;
    if (includeDetails || startY > 440) {
      doc.addPage();
      startY = 36;
    }

    autoTable(doc, {
      startY,
      margin: { left: marginX, right: marginX },
      head: [[`Analisa AI Eksekutif (${aiSummary.provider} · ${aiSummary.modelId})`, 'Uraian']],
      body: [
        ['1. Ringkasan Eksekutif', cleanText(aiSummary.summary)],
        ['2. Fakta Teridentifikasi', (aiSummary.facts || []).map((x) => `• ${x}`).join('\n') || '-'],
        ['3. Pola & Tren Masalah', (aiSummary.patterns || []).map((x) => `• ${x}`).join('\n') || '-'],
        ['4. Risiko Terindikasi', (aiSummary.risks || []).map((x) => `• ${x}`).join('\n') || '-'],
        ['5. Rekomendasi Tindak Lanjut', (aiSummary.recommendations || []).map((x) => `• ${x}`).join('\n') || '-'],
        ['6. Tiket Referensi', (aiSummary.referencedTickets || []).join(', ') || '-'],
      ],
      rowPageBreak: 'auto',
      styles: { fontSize: 8, cellPadding: 5, overflow: 'linebreak', valign: 'top' },
      headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255] },
      columnStyles: {
        0: { cellWidth: 170, fontStyle: 'bold' },
        1: { cellWidth: usableWidth - 170 },
      },
      didParseCell: (data) => {
        if (data.section !== 'body' || data.column.index !== 0) return;
        const idxMap: Record<number, AiSectionPalette> = {
          0: AI_SECTION_PALETTES['1'],
          1: AI_SECTION_PALETTES['2'],
          2: { text: [109, 40, 217], bg: [245, 243, 255] }, // Ungu - Pola
          3: AI_SECTION_PALETTES['4'],
          4: AI_SECTION_PALETTES['5'],
          5: { text: [51, 65, 85], bg: [248, 250, 252] },
        };
        const palette = idxMap[data.row.index];
        if (palette) {
          data.cell.styles.fillColor = palette.bg;
          data.cell.styles.textColor = palette.text;
        }
      },
    });
  }

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`ALTRATEX-VOICE-Laporan-${scopeLabel}-${stamp}.pdf`);
}
