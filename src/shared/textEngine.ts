export type NaskahStatus = 'Belum Dibuat' | 'Sudah Dibuat' | 'Sudah Upload';
export type ModePart = 'Tanpa Part' | 'Menggunakan Part';

export interface NaskahItem {
  id: string;
  judul: string;
  subjudul: string;
  deskripsi: string;
  isiTeks: string;
  naskah: string;
  finalTeks: string;
  modePart: ModePart;
  status: NaskahStatus;
  tanggalDibuat: string;
  tanggalDiperbarui: string;
  caption: string;
}

export interface PartItem {
  idPart: string;
  idNaskah: string;
  nomorPart: number;
  judulPart: string;
  subjudulPart: string;
  deskripsiPart: string;
  isiTeks: string;
  naskah: string;
  finalTeks: string;
  urutan: number;
}

export interface AppSettings {
  spreadsheetId: string;
  namaAplikasi: string;
  autosaveIntervalMs: number;
  defaultStatus: NaskahStatus;
}

export const DEFAULT_SPREADSHEET_ID = '16evSaR8JBr8FMzlwGdL0JgpbbS17DtCMoF1EhtNVy50';

export const SHEET_NAMES = {
  NASKAH: 'NASKAH',
  PART: 'PART',
  PENGATURAN: 'PENGATURAN',
} as const;

export const NASKAH_HEADERS = [
  'ID',
  'Judul',
  'Subjudul',
  'Deskripsi',
  'Isi_Teks',
  'Naskah',
  'Final_Teks',
  'Mode_Part',
  'Status',
  'Tanggal_Dibuat',
  'Tanggal_Diperbarui',
  'Caption',
];

export const PART_HEADERS = [
  'ID_Part',
  'ID_Naskah',
  'Nomor_Part',
  'Judul_Part',
  'Subjudul_Part',
  'Deskripsi_Part',
  'Isi_Teks',
  'Naskah',
  'Final_Teks',
  'Urutan',
];

export const PENGATURAN_HEADERS = ['Key', 'Value'];

export function sanitizeField(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  const trimmed = str.trim();
  if (trimmed === 'null' || trimmed === 'NULL' || trimmed === 'undefined') {
    return '';
  }
  return str.replace(/\r\n/g, '\n');
}

export function normalizeLineBreaks(value: string): string {
  return sanitizeField(value).replace(/\r\n/g, '\n').trim();
}

export function generatePartFinalText(part: Partial<PartItem>, indexFallback?: number): string {
  const sections: string[] = [];
  const nomor = part.nomorPart ?? indexFallback ?? 1;
  const judulPart = normalizeLineBreaks(part.judulPart ?? '');
  const subjudulPart = normalizeLineBreaks(part.subjudulPart ?? '');
  const deskripsiPart = normalizeLineBreaks(part.deskripsiPart ?? '');
  const isiTeks = normalizeLineBreaks(part.isiTeks ?? '');
  const naskah = normalizeLineBreaks(part.naskah ?? '');

  if (judulPart) {
    sections.push(`PART ${nomor}: ${judulPart}`);
  } else {
    sections.push(`PART ${nomor}`);
  }
  if (subjudulPart) {
    sections.push(`SUBJUDUL PART:\n${subjudulPart}`);
  }
  if (deskripsiPart) {
    sections.push(`DESKRIPSI PART:\n${deskripsiPart}`);
  }
  if (isiTeks) {
    sections.push(`ISI TEKS:\n${isiTeks}`);
  }
  if (naskah) {
    sections.push(`NASKAH:\n${naskah}`);
  }

  return sections.join('\n\n');
}

export function generateCaption(source: {
  judul?: string | null;
  subjudul?: string | null;
  deskripsi?: string | null;
}): string {
  const parts = [
    normalizeLineBreaks(source.judul ?? ''),
    normalizeLineBreaks(source.subjudul ?? ''),
    normalizeLineBreaks(source.deskripsi ?? ''),
  ].filter(Boolean);
  return parts.join('\n\n');
}

export function generateFinalText(
  naskah: Partial<NaskahItem>,
  parts: PartItem[] = []
): string {
  const sections: string[] = [];

  const judul = normalizeLineBreaks(naskah.judul ?? '');
  const subjudul = normalizeLineBreaks(naskah.subjudul ?? '');
  const deskripsi = normalizeLineBreaks(naskah.deskripsi ?? '');
  const isiTeks = normalizeLineBreaks(naskah.isiTeks ?? '');
  const naskahBody = normalizeLineBreaks(naskah.naskah ?? '');

  if (judul) {
    sections.push(`JUDUL: ${judul}`);
  }
  if (subjudul) {
    sections.push(`SUBJUDUL:\n${subjudul}`);
  }
  if (deskripsi) {
    sections.push(`DESKRIPSI:\n${deskripsi}`);
  }
  if (isiTeks) {
    sections.push(`ISI TEKS:\n${isiTeks}`);
  }
  if (naskahBody) {
    sections.push(`NASKAH:\n${naskahBody}`);
  }

  if (naskah.modePart === 'Menggunakan Part' && parts.length > 0) {
    const sortedParts = [...parts].sort((a, b) => a.urutan - b.urutan);
    sortedParts.forEach((part, idx) => {
      const partText = generatePartFinalText(part, idx + 1);
      if (partText) {
        sections.push(partText);
      }
    });
  }

  return sections.join('\n\n');
}

export function getCombinedIsiTeks(
  naskah: Partial<NaskahItem>,
  parts: PartItem[] = []
): string {
  const chunks: string[] = [];
  const mainIsi = normalizeLineBreaks(naskah.isiTeks ?? '');
  if (mainIsi) {
    chunks.push(mainIsi);
  }
  if (naskah.modePart === 'Menggunakan Part' && parts.length > 0) {
    const sorted = [...parts].sort((a, b) => a.urutan - b.urutan);
    sorted.forEach((part, idx) => {
      const partIsi = normalizeLineBreaks(part.isiTeks);
      if (partIsi) {
        const label = normalizeLineBreaks(part.judulPart) || `Part ${part.nomorPart || idx + 1}`;
        chunks.push(`[${label}]\n${partIsi}`);
      }
    });
  }
  return chunks.join('\n\n');
}

export function getCombinedNaskah(
  naskah: Partial<NaskahItem>,
  parts: PartItem[] = []
): string {
  const chunks: string[] = [];
  const mainNaskah = normalizeLineBreaks(naskah.naskah ?? '');
  if (mainNaskah) {
    chunks.push(mainNaskah);
  }
  if (naskah.modePart === 'Menggunakan Part' && parts.length > 0) {
    const sorted = [...parts].sort((a, b) => a.urutan - b.urutan);
    sorted.forEach((part, idx) => {
      const partNaskah = normalizeLineBreaks(part.naskah);
      if (partNaskah) {
        const label = normalizeLineBreaks(part.judulPart) || `Part ${part.nomorPart || idx + 1}`;
        chunks.push(`[${label}]\n${partNaskah}`);
      }
    });
  }
  return chunks.join('\n\n');
}

export function countWordsAndChars(text: string): {
  chars: number;
  charsNoSpace: number;
  words: number;
  lines: number;
} {
  const clean = sanitizeField(text);
  const chars = clean.length;
  const charsNoSpace = clean.replace(/\s+/g, '').length;
  const trimmed = clean.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const lines = trimmed ? clean.split('\n').length : 0;
  return { chars, charsNoSpace, words, lines };
}

export function getStatusRowClasses(status: NaskahStatus): string {
  switch (status) {
    case 'Sudah Dibuat':
      return 'bg-[#D9EAD3] hover:bg-[#cde3c5] text-[#1F2937]';
    case 'Sudah Upload':
      return 'bg-[#93C47D] hover:bg-[#84b86d] text-[#14230e]';
    case 'Belum Dibuat':
    default:
      return 'bg-white hover:bg-slate-50 text-[#1F2937]';
  }
}

export function getStatusSelectClasses(status: NaskahStatus): string {
  switch (status) {
    case 'Sudah Dibuat':
      return 'bg-white/80 border-[#7cb06c] text-[#1F2937]';
    case 'Sudah Upload':
      return 'bg-white/90 border-[#4f7e3b] text-[#14230e] font-medium';
    case 'Belum Dibuat':
    default:
      return 'bg-slate-50 border-slate-300 text-[#1F2937]';
  }
}

export function formatIndonesianDate(isoOrDate: string): string {
  if (!isoOrDate) return '-';
  const parsed = new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return isoOrDate;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

export function formatShortDate(isoOrDate: string): string {
  if (!isoOrDate) return '-';
  const parsed = new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return isoOrDate;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export function sanitizeFilename(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s-_]/gi, '')
      .replace(/\s+/g, '-')
      .slice(0, 64) || 'naskah-final'
  );
}
