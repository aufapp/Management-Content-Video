import {
  generateCaption,
  generatePartFinalText,
  ModePart,
  NaskahItem,
  NaskahStatus,
  PartItem,
  sanitizeField,
  SHEET_NAMES,
} from '../shared/textEngine';

export interface SpreadsheetImportBundle {
  spreadsheetTitle: string;
  naskah: NaskahItem[];
  parts: PartItem[];
  defaultIsiTeks?: string;
}

export async function readSpreadsheetForImport(
  spreadsheetId: string,
  accessToken: string
): Promise<SpreadsheetImportBundle> {
  const baseUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}`;
  const metaRes = await fetch(`${baseUrl}?fields=properties.title,sheets.properties.title`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!metaRes.ok) {
    const errText = await metaRes.text();
    throw new Error(`Gagal mengakses Google Spreadsheet: ${errText}`);
  }
  const meta = (await metaRes.json()) as {
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  };

  const titles = new Set((meta.sheets || []).map((s) => s.properties?.title || ''));
  if (!titles.has(SHEET_NAMES.NASKAH)) {
    throw new Error('Sheet NASKAH tidak ditemukan pada Spreadsheet ini.');
  }

  const ranges: string[] = [`${SHEET_NAMES.NASKAH}!A2:L`];
  if (titles.has(SHEET_NAMES.PART)) ranges.push(`${SHEET_NAMES.PART}!A2:J`);
  if (titles.has(SHEET_NAMES.PENGATURAN)) ranges.push(`${SHEET_NAMES.PENGATURAN}!A2:B`);

  const batchUrl = `${baseUrl}/values:batchGet?${ranges
    .map((r) => `ranges=${encodeURIComponent(r)}`)
    .join('&')}`;
  const dataRes = await fetch(batchUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!dataRes.ok) {
    const errText = await dataRes.text();
    throw new Error(`Gagal membaca isi Spreadsheet: ${errText}`);
  }
  const batchJson = (await dataRes.json()) as {
    valueRanges?: Array<{ range?: string; values?: unknown[][] }>;
  };

  const vr = batchJson.valueRanges || [];
  const naskahRows = vr[0]?.values || [];
  const partRows = titles.has(SHEET_NAMES.PART) ? vr[1]?.values || [] : [];
  const settingRows = titles.has(SHEET_NAMES.PENGATURAN)
    ? vr[titles.has(SHEET_NAMES.PART) ? 2 : 1]?.values || []
    : [];

  const naskah: NaskahItem[] = naskahRows
    .filter((r) => sanitizeField(r[0]).trim() !== '')
    .map((r) => {
      const judul = sanitizeField(r[1]);
      const subjudul = sanitizeField(r[2]);
      const deskripsi = sanitizeField(r[3]);
      const statusRaw = sanitizeField(r[8]);
      const status: NaskahStatus =
        statusRaw === 'Sudah Dibuat' || statusRaw === 'Sudah Upload'
          ? statusRaw
          : 'Belum Dibuat';
      const modePart: ModePart =
        sanitizeField(r[7]) === 'Menggunakan Part' ? 'Menggunakan Part' : 'Tanpa Part';
      const rawCaption = sanitizeField(r[11]);
      return {
        id: sanitizeField(r[0]).trim(),
        judul,
        subjudul,
        deskripsi,
        isiTeks: sanitizeField(r[4]),
        naskah: sanitizeField(r[5]),
        finalTeks: sanitizeField(r[6]),
        modePart,
        status,
        tanggalDibuat: sanitizeField(r[9]),
        tanggalDiperbarui: sanitizeField(r[10]),
        caption: rawCaption || generateCaption({ judul, subjudul, deskripsi }),
      };
    });

  const parts: PartItem[] = partRows
    .filter((r) => sanitizeField(r[0]).trim() !== '')
    .map((r, idx) => {
      const nomorPart = Number(r[2]) || idx + 1;
      const item: PartItem = {
        idPart: sanitizeField(r[0]).trim(),
        idNaskah: sanitizeField(r[1]).trim(),
        nomorPart,
        judulPart: sanitizeField(r[3]),
        subjudulPart: sanitizeField(r[4]),
        deskripsiPart: sanitizeField(r[5]),
        isiTeks: sanitizeField(r[6]),
        naskah: sanitizeField(r[7]),
        finalTeks: sanitizeField(r[8]),
        urutan: Number(r[9]) || nomorPart,
      };
      if (!item.finalTeks) {
        item.finalTeks = generatePartFinalText(item, nomorPart);
      }
      return item;
    });

  let defaultIsiTeks: string | undefined;
  settingRows.forEach((r) => {
    if (sanitizeField(r[0]).trim() === 'DEFAULT_ISI_TEKS') {
      defaultIsiTeks = sanitizeField(r[1]);
    }
  });

  return {
    spreadsheetTitle: meta.properties?.title || spreadsheetId,
    naskah,
    parts,
    defaultIsiTeks,
  };
}
