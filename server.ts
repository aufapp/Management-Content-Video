import 'dotenv/config';
import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import {
  DEFAULT_SPREADSHEET_ID,
  generateCaption,
  generateFinalText,
  generatePartFinalText,
  ModePart,
  NASKAH_HEADERS,
  NaskahItem,
  NaskahStatus,
  PART_HEADERS,
  PartItem,
  PENGATURAN_HEADERS,
  sanitizeField,
  SHEET_NAMES,
} from './src/shared/textEngine.ts';

const PORT = Number(process.env.PORT) || 3000;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

interface AdminCredentialStore {
  username: string;
  salt: string;
  hash: string;
}

// In-memory claimed admin credential when ADMIN_PASSWORD env var is not configured.
// If process.env.ADMIN_PASSWORD is set, it always takes precedence.
let claimedAdmin: AdminCredentialStore | null = null;
const revokedTokens = new Map<string, number>();

// Per-spreadsheet mutex queue (mirrors Google Apps Script LockService)
const spreadsheetLocks = new Map<string, Promise<unknown>>();

function withSpreadsheetLock<T>(spreadsheetId: string, fn: () => Promise<T>): Promise<T> {
  const prev = spreadsheetLocks.get(spreadsheetId) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  const tail = next.then(
    () => undefined,
    () => undefined
  );
  spreadsheetLocks.set(spreadsheetId, tail);
  return next;
}

function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { salt: actualSalt, hash: derived };
}

function timingSafeCompareText(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function verifyPasswordAgainstStore(password: string, store: AdminCredentialStore): boolean {
  const derived = crypto.scryptSync(password, store.salt, 64);
  const expected = Buffer.from(store.hash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function getEnvAdminCredentials(): { username: string; password: string } | null {
  const envPass = process.env.ADMIN_PASSWORD?.trim();
  if (!envPass) return null;
  const envUser = process.env.ADMIN_USERNAME?.trim() || 'administrator';
  return { username: envUser, password: envPass };
}

function isAdminInitialized(): boolean {
  return Boolean(getEnvAdminCredentials() || claimedAdmin);
}

interface SessionPayload {
  sub: string;
  jti: string;
  exp: number;
}

function signSessionToken(username: string): string {
  const payload: SessionPayload = {
    sub: username,
    jti: crypto.randomBytes(16).toString('hex'),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  if (!timingSafeCompareText(signature, expectedSig)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.sub || !payload.jti || !payload.exp) return null;
    if (Date.now() > payload.exp) return null;
    const revokedUntil = revokedTokens.get(payload.jti);
    if (revokedUntil && Date.now() < revokedUntil) return null;
    return payload;
  } catch {
    return null;
  }
}

function pruneRevokedTokens(): void {
  const now = Date.now();
  for (const [jti, exp] of revokedTokens.entries()) {
    if (now >= exp) {
      revokedTokens.delete(jti);
    }
  }
}

interface AuthedRequest extends Request {
  adminUser?: string;
  sessionPayload?: SessionPayload;
}

function requireAdminAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi administrator tidak valid atau sudah berakhir.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Token sesi tidak valid atau kedaluwarsa. Silakan login kembali.' });
    return;
  }
  req.adminUser = payload.sub;
  req.sessionPayload = payload;
  next();
}

function validateSpreadsheetId(rawId: string): string {
  const id = (rawId || '').trim();
  if (!/^[a-zA-Z0-9_-]{10,120}$/.test(id)) {
    throw new Error('ID Google Spreadsheet tidak valid.');
  }
  return id;
}

function getGoogleToken(req: Request): string {
  const token = req.headers['x-google-access-token'];
  if (typeof token !== 'string' || !token.trim()) {
    throw Object.assign(new Error('Google Sheets belum terhubung. Silakan masuk dengan akun Google.'), {
      statusCode: 401,
    });
  }
  return token.trim();
}

interface SheetMetaResponse {
  properties?: { title: string };
  sheets: Array<{
    properties: {
      sheetId: number;
      title: string;
      gridProperties?: { rowCount?: number; frozenRowCount?: number };
    };
  }>;
}

async function callGoogleSheets<T = any>(
  googleToken: string,
  urlPath: string,
  options: RequestInit = {}
): Promise<T> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets${urlPath}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${googleToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      data?.error?.message ||
      `Gagal mengakses Google Sheets (HTTP ${res.status}). Pastikan akun Google Anda memiliki akses editor ke Spreadsheet ini.`;
    throw Object.assign(new Error(message), { statusCode: res.status });
  }
  return data as T;
}

function parseNaskahRows(rows: string[][]): NaskahItem[] {
  if (!rows || rows.length <= 1) return [];
  const items: NaskahItem[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const id = sanitizeField(row[0]).trim();
    if (!id) continue;
    const modeRaw = sanitizeField(row[7]).trim();
    const modePart: ModePart =
      modeRaw === 'Menggunakan Part' ? 'Menggunakan Part' : 'Tanpa Part';
    const statusRaw = sanitizeField(row[8]).trim();
    const status: NaskahStatus =
      statusRaw === 'Sudah Dibuat' || statusRaw === 'Sudah Upload'
        ? statusRaw
        : 'Belum Dibuat';

    const judul = sanitizeField(row[1]);
    const subjudul = sanitizeField(row[2]);
    const deskripsi = sanitizeField(row[3]);
    const rawCaption = sanitizeField(row[11]);

    items.push({
      id,
      judul,
      subjudul,
      deskripsi,
      isiTeks: sanitizeField(row[4]),
      naskah: sanitizeField(row[5]),
      finalTeks: sanitizeField(row[6]),
      modePart,
      status,
      tanggalDibuat: sanitizeField(row[9]),
      tanggalDiperbarui: sanitizeField(row[10]),
      caption: rawCaption || generateCaption({ judul, subjudul, deskripsi }),
    });
  }
  return items;
}

function parsePartRows(rows: string[][]): PartItem[] {
  if (!rows || rows.length <= 1) return [];
  const items: PartItem[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const idPart = sanitizeField(row[0]).trim();
    if (!idPart) continue;
    items.push({
      idPart,
      idNaskah: sanitizeField(row[1]).trim(),
      nomorPart: Number(row[2]) || i,
      judulPart: sanitizeField(row[3]),
      subjudulPart: sanitizeField(row[4]),
      deskripsiPart: sanitizeField(row[5]),
      isiTeks: sanitizeField(row[6]),
      naskah: sanitizeField(row[7]),
      finalTeks: sanitizeField(row[8]),
      urutan: Number(row[9]) || Number(row[2]) || i,
    });
  }
  return items.sort((a, b) => a.urutan - b.urutan);
}

function parseSettingsRows(rows: string[][]): Record<string, string> {
  const settings: Record<string, string> = {};
  if (!rows || rows.length <= 1) return settings;
  for (let i = 1; i < rows.length; i++) {
    const key = sanitizeField(rows[i][0]).trim();
    if (!key) continue;
    settings[key] = sanitizeField(rows[i][1]);
  }
  return settings;
}

function naskahToRow(item: NaskahItem): string[] {
  return [
    item.id,
    item.judul,
    item.subjudul,
    item.deskripsi,
    item.isiTeks,
    item.naskah,
    item.finalTeks,
    item.modePart,
    item.status,
    item.tanggalDibuat,
    item.tanggalDiperbarui,
    item.caption,
  ];
}

function partToRow(item: PartItem): (string | number)[] {
  return [
    item.idPart,
    item.idNaskah,
    item.nomorPart,
    item.judulPart,
    item.subjudulPart,
    item.deskripsiPart,
    item.isiTeks,
    item.naskah,
    item.finalTeks,
    item.urutan,
  ];
}

async function fetchBundleData(googleToken: string, spreadsheetId: string) {
  const meta = await callGoogleSheets<{
    properties: { title: string };
    sheets: Array<{ properties: { sheetId: number; title: string } }>;
  }>(googleToken, `/${spreadsheetId}?fields=properties.title,sheets.properties`);

  const existingSheets = meta.sheets.map((s) => s.properties.title);
  const required = [SHEET_NAMES.NASKAH, SHEET_NAMES.PART, SHEET_NAMES.PENGATURAN];
  const missingSheets = required.filter((name) => !existingSheets.includes(name));

  if (missingSheets.length > 0) {
    return {
      initialized: false,
      spreadsheetTitle: meta.properties.title,
      existingSheets,
      missingSheets,
      naskah: [] as NaskahItem[],
      parts: [] as PartItem[],
      settings: {} as Record<string, string>,
    };
  }

  const batchRes = await callGoogleSheets<{
    valueRanges: Array<{ range: string; values?: string[][] }>;
  }>(
    googleToken,
    `/${spreadsheetId}/values:batchGet?ranges=${encodeURIComponent(
      `${SHEET_NAMES.NASKAH}!A1:L`
    )}&ranges=${encodeURIComponent(
      `${SHEET_NAMES.PART}!A1:J`
    )}&ranges=${encodeURIComponent(`${SHEET_NAMES.PENGATURAN}!A1:B`)}`
  );

  const naskahRows = batchRes.valueRanges[0]?.values ?? [];
  const partRows = batchRes.valueRanges[1]?.values ?? [];
  const settingsRows = batchRes.valueRanges[2]?.values ?? [];

  return {
    initialized: true,
    spreadsheetTitle: meta.properties.title,
    existingSheets,
    missingSheets: [],
    naskah: parseNaskahRows(naskahRows),
    parts: parsePartRows(partRows),
    settings: parseSettingsRows(settingsRows),
    sheetMeta: meta.sheets,
  };
}

async function syncParentNaskahFinalText(
  googleToken: string,
  spreadsheetId: string,
  naskahId: string
): Promise<NaskahItem | null> {
  const batchRes = await callGoogleSheets<{
    valueRanges: Array<{ values?: string[][] }>;
  }>(
    googleToken,
    `/${spreadsheetId}/values:batchGet?ranges=${encodeURIComponent(
      `${SHEET_NAMES.NASKAH}!A1:L`
    )}&ranges=${encodeURIComponent(`${SHEET_NAMES.PART}!A1:J`)}`
  );

  const naskahRows = batchRes.valueRanges[0]?.values ?? [];
  const partRows = batchRes.valueRanges[1]?.values ?? [];
  const naskahList = parseNaskahRows(naskahRows);
  const allParts = parsePartRows(partRows);

  const rowIdx = naskahRows.findIndex((r, idx) => idx > 0 && sanitizeField(r[0]).trim() === naskahId);
  if (rowIdx === -1) return null;

  const target = naskahList.find((n) => n.id === naskahId);
  if (!target) return null;

  const relatedParts = allParts.filter((p) => p.idNaskah === naskahId).sort((a, b) => a.urutan - b.urutan);
  const updatedFinal = generateFinalText(target, relatedParts);
  const updatedCaption = generateCaption(target);
  const now = new Date().toISOString();

  const updated: NaskahItem = {
    ...target,
    finalTeks: updatedFinal,
    caption: updatedCaption,
    tanggalDiperbarui: now,
  };

  const sheetRowNumber = rowIdx + 1;
  await callGoogleSheets(
    googleToken,
    `/${spreadsheetId}/values/${encodeURIComponent(
      `${SHEET_NAMES.NASKAH}!A${sheetRowNumber}:L${sheetRowNumber}`
    )}?valueInputOption=RAW`,
    {
      method: 'PUT',
      body: JSON.stringify({ values: [naskahToRow(updated)] }),
    }
  );

  return updated;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // ---------------------------------------------------------------------------
  // AUTHENTICATION ROUTES
  // ---------------------------------------------------------------------------
  app.get('/api/auth/status', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    let authenticated = false;
    let username: string | undefined;

    if (authHeader?.startsWith('Bearer ')) {
      const payload = verifySessionToken(authHeader.slice('Bearer '.length).trim());
      if (payload) {
        authenticated = true;
        username = payload.sub;
      }
    }

    res.json({
      initialized: isAdminInitialized(),
      usesEnvOverride: Boolean(getEnvAdminCredentials()),
      usernameHint: process.env.ADMIN_USERNAME?.trim() || claimedAdmin?.username || 'administrator',
      authenticated,
      username,
    });
  });

  app.post('/api/auth/setup-admin', (req: Request, res: Response) => {
    if (isAdminInitialized()) {
      res.status(409).json({
        error: 'Akun administrator sudah diinisialisasi. Silakan login menggunakan akun yang terdaftar.',
      });
      return;
    }

    const username = sanitizeField(req.body?.username).trim() || 'administrator';
    const password = sanitizeField(req.body?.password);

    if (username.length < 3 || username.length > 50) {
      res.status(400).json({ error: 'Username minimal 3 karakter dan maksimal 50 karakter.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password administrator minimal 8 karakter.' });
      return;
    }

    const { salt, hash } = hashPassword(password);
    claimedAdmin = { username, salt, hash };

    const token = signSessionToken(username);
    res.json({ token, username });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    if (!isAdminInitialized()) {
      res.status(400).json({
        error: 'Akun administrator belum diinisialisasi. Lengkapi formulir setup awal terlebih dahulu.',
      });
      return;
    }

    const username = sanitizeField(req.body?.username).trim();
    const password = sanitizeField(req.body?.password);

    if (!username || !password) {
      res.status(400).json({ error: 'Username dan password wajib diisi.' });
      return;
    }

    const envCreds = getEnvAdminCredentials();
    if (envCreds) {
      const userOk = timingSafeCompareText(username, envCreds.username);
      const passOk = timingSafeCompareText(password, envCreds.password);
      if (!userOk || !passOk) {
        res.status(401).json({ error: 'Username atau password salah.' });
        return;
      }
      const token = signSessionToken(envCreds.username);
      res.json({ token, username: envCreds.username });
      return;
    }

    if (!claimedAdmin) {
      res.status(401).json({ error: 'Akun administrator belum dikonfigurasi.' });
      return;
    }

    const userOk = timingSafeCompareText(username, claimedAdmin.username);
    const passOk = verifyPasswordAgainstStore(password, claimedAdmin);
    if (!userOk || !passOk) {
      res.status(401).json({ error: 'Username atau password salah.' });
      return;
    }

    const token = signSessionToken(claimedAdmin.username);
    res.json({ token, username: claimedAdmin.username });
  });

  app.post('/api/auth/change-password', requireAdminAuth, (req: AuthedRequest, res: Response) => {
    if (getEnvAdminCredentials()) {
      res.status(400).json({
        error: 'Password dikelola melalui environment variable ADMIN_PASSWORD. Ubah nilai secret di panel pengaturan deployment.',
      });
      return;
    }
    if (!claimedAdmin) {
      res.status(400).json({ error: 'Akun administrator belum diinisialisasi.' });
      return;
    }

    const currentPassword = sanitizeField(req.body?.currentPassword);
    const newPassword = sanitizeField(req.body?.newPassword);

    if (!verifyPasswordAgainstStore(currentPassword, claimedAdmin)) {
      res.status(401).json({ error: 'Password saat ini tidak sesuai.' });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'Password baru minimal 8 karakter.' });
      return;
    }

    const { salt, hash } = hashPassword(newPassword);
    claimedAdmin = { ...claimedAdmin, salt, hash };
    res.json({ success: true, message: 'Password administrator berhasil diperbarui.' });
  });

  app.post('/api/auth/logout', requireAdminAuth, (req: AuthedRequest, res: Response) => {
    pruneRevokedTokens();
    if (req.sessionPayload) {
      revokedTokens.set(req.sessionPayload.jti, req.sessionPayload.exp);
    }
    res.json({ success: true });
  });

  // ---------------------------------------------------------------------------
  // GOOGLE SPREADSHEET DATABASE ROUTES (Protected by Admin Auth + Google Token)
  // ---------------------------------------------------------------------------
  app.get('/api/sheets/:spreadsheetId/bundle', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const spreadsheetId = validateSpreadsheetId(req.params.spreadsheetId);
      const googleToken = getGoogleToken(req);
      const bundle = await fetchBundleData(googleToken, spreadsheetId);
      res.json({
        initialized: bundle.initialized,
        spreadsheetTitle: bundle.spreadsheetTitle,
        existingSheets: bundle.existingSheets,
        missingSheets: bundle.missingSheets,
        naskah: bundle.naskah,
        parts: bundle.parts,
        settings: bundle.settings,
      });
    } catch (err: any) {
      res.status(err.statusCode || 500).json({ error: err.message || 'Gagal memuat data Spreadsheet.' });
    }
  });

  app.post('/api/sheets/:spreadsheetId/initialize', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const spreadsheetId = validateSpreadsheetId(req.params.spreadsheetId);
      const googleToken = getGoogleToken(req);

      const result = await withSpreadsheetLock(spreadsheetId, async () => {
        const meta = await callGoogleSheets<{
          properties: { title: string };
          sheets: Array<{ properties: { sheetId: number; title: string } }>;
        }>(googleToken, `/${spreadsheetId}?fields=properties.title,sheets.properties`);

        const existingNames = meta.sheets.map((s) => s.properties.title);
        const requiredTabs = [
          { title: SHEET_NAMES.NASKAH, headers: NASKAH_HEADERS },
          { title: SHEET_NAMES.PART, headers: PART_HEADERS },
          { title: SHEET_NAMES.PENGATURAN, headers: PENGATURAN_HEADERS },
        ];

        const missing = requiredTabs.filter((t) => !existingNames.includes(t.title));
        if (missing.length > 0) {
          await callGoogleSheets(googleToken, `/${spreadsheetId}:batchUpdate`, {
            method: 'POST',
            body: JSON.stringify({
              requests: missing.map((t) => ({
                addSheet: { properties: { title: t.title } },
              })),
            }),
          });
        }

        // Write header rows cleanly for missing tabs (or verify headers exist)
        const existingValues = await callGoogleSheets<{
          valueRanges: Array<{ values?: string[][] }>;
        }>(
          googleToken,
          `/${spreadsheetId}/values:batchGet?ranges=${encodeURIComponent(
            `${SHEET_NAMES.NASKAH}!A1:L1`
          )}&ranges=${encodeURIComponent(
            `${SHEET_NAMES.PART}!A1:J1`
          )}&ranges=${encodeURIComponent(`${SHEET_NAMES.PENGATURAN}!A1:B2`)}`
        );

        const dataUpdates: Array<{ range: string; values: (string | number)[][] }> = [];
        const existingNaskahHeaders = existingValues.valueRanges[0]?.values?.[0] ?? [];
        if (existingNaskahHeaders.length === 0 || existingNaskahHeaders.length < NASKAH_HEADERS.length) {
          dataUpdates.push({ range: `${SHEET_NAMES.NASKAH}!A1:L1`, values: [NASKAH_HEADERS] });
        }
        if (!existingValues.valueRanges[1]?.values?.length) {
          dataUpdates.push({ range: `${SHEET_NAMES.PART}!A1:J1`, values: [PART_HEADERS] });
        }
        if (!existingValues.valueRanges[2]?.values?.length) {
          dataUpdates.push({
            range: `${SHEET_NAMES.PENGATURAN}!A1:B4`,
            values: [
              PENGATURAN_HEADERS,
              ['SPREADSHEET_ID', spreadsheetId],
              ['NAMA_APLIKASI', 'NaskahStudio'],
              ['AUTOSAVE_INTERVAL_MS', '3000'],
            ],
          });
        }

        if (dataUpdates.length > 0) {
          await callGoogleSheets(googleToken, `/${spreadsheetId}/values:batchUpdate`, {
            method: 'POST',
            body: JSON.stringify({
              valueInputOption: 'RAW',
              data: dataUpdates,
            }),
          });
        }

        return fetchBundleData(googleToken, spreadsheetId);
      });

      res.json({
        initialized: result.initialized,
        spreadsheetTitle: result.spreadsheetTitle,
        naskah: result.naskah,
        parts: result.parts,
        settings: result.settings,
      });
    } catch (err: any) {
      res.status(err.statusCode || 500).json({ error: err.message || 'Gagal menginisialisasi Spreadsheet.' });
    }
  });

  app.post('/api/sheets/:spreadsheetId/naskah', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const spreadsheetId = validateSpreadsheetId(req.params.spreadsheetId);
      const googleToken = getGoogleToken(req);

      const judul = sanitizeField(req.body?.judul).trim();
      if (!judul) {
        res.status(400).json({ error: 'Judul wajib diisi.' });
        return;
      }

      const id = sanitizeField(req.body?.id).trim() || `NSK-${crypto.randomUUID()}`;
      const subjudul = sanitizeField(req.body?.subjudul);
      const deskripsi = sanitizeField(req.body?.deskripsi);
      const isiTeks = sanitizeField(req.body?.isiTeks);
      const naskah = sanitizeField(req.body?.naskah);
      const modePart: ModePart =
        req.body?.modePart === 'Menggunakan Part' ? 'Menggunakan Part' : 'Tanpa Part';
      const status: NaskahStatus =
        req.body?.status === 'Sudah Dibuat' || req.body?.status === 'Sudah Upload'
          ? req.body.status
          : 'Belum Dibuat';

      const saved = await withSpreadsheetLock(spreadsheetId, async () => {
        const batchRes = await callGoogleSheets<{
          valueRanges: Array<{ values?: string[][] }>;
        }>(
          googleToken,
          `/${spreadsheetId}/values:batchGet?ranges=${encodeURIComponent(
            `${SHEET_NAMES.NASKAH}!A1:L`
          )}&ranges=${encodeURIComponent(`${SHEET_NAMES.PART}!A1:J`)}`
        );

        const naskahRows = batchRes.valueRanges[0]?.values ?? [];
        const partRows = batchRes.valueRanges[1]?.values ?? [];
        const allParts = parsePartRows(partRows);
        const relatedParts = allParts.filter((p) => p.idNaskah === id);

        if ((naskahRows[0]?.length ?? 0) < NASKAH_HEADERS.length) {
          await callGoogleSheets(
            googleToken,
            `/${spreadsheetId}/values/${encodeURIComponent(`${SHEET_NAMES.NASKAH}!A1:L1`)}?valueInputOption=RAW`,
            {
              method: 'PUT',
              body: JSON.stringify({ values: [NASKAH_HEADERS] }),
            }
          );
        }

        const existingIndex = naskahRows.findIndex(
          (r, idx) => idx > 0 && sanitizeField(r[0]).trim() === id
        );

        const now = new Date().toISOString();
        const existingCreated =
          existingIndex !== -1 ? sanitizeField(naskahRows[existingIndex][9]) : '';

        const item: NaskahItem = {
          id,
          judul,
          subjudul,
          deskripsi,
          isiTeks,
          naskah,
          finalTeks: '',
          modePart,
          status,
          tanggalDibuat: existingCreated || now,
          tanggalDiperbarui: now,
          caption: generateCaption({ judul, subjudul, deskripsi }),
        };
        item.finalTeks = generateFinalText(item, relatedParts);

        if (existingIndex !== -1) {
          const sheetRowNumber = existingIndex + 1;
          await callGoogleSheets(
            googleToken,
            `/${spreadsheetId}/values/${encodeURIComponent(
              `${SHEET_NAMES.NASKAH}!A${sheetRowNumber}:L${sheetRowNumber}`
            )}?valueInputOption=RAW`,
            {
              method: 'PUT',
              body: JSON.stringify({ values: [naskahToRow(item)] }),
            }
          );
        } else {
          await callGoogleSheets(
            googleToken,
            `/${spreadsheetId}/values/${encodeURIComponent(
              `${SHEET_NAMES.NASKAH}!A:L`
            )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
            {
              method: 'POST',
              body: JSON.stringify({ values: [naskahToRow(item)] }),
            }
          );
        }

        return item;
      });

      res.json({ naskah: saved });
    } catch (err: any) {
      res.status(err.statusCode || 500).json({ error: err.message || 'Gagal menyimpan naskah.' });
    }
  });

  app.patch(
    '/api/sheets/:spreadsheetId/naskah/:id/status',
    requireAdminAuth,
    async (req: Request, res: Response) => {
      try {
        const spreadsheetId = validateSpreadsheetId(req.params.spreadsheetId);
        const googleToken = getGoogleToken(req);
        const naskahId = sanitizeField(req.params.id).trim();
        const status = sanitizeField(req.body?.status).trim();

        if (!['Belum Dibuat', 'Sudah Dibuat', 'Sudah Upload'].includes(status)) {
          res.status(400).json({ error: 'Status naskah tidak valid.' });
          return;
        }

        const updated = await withSpreadsheetLock(spreadsheetId, async () => {
          const rowsRes = await callGoogleSheets<{ values?: string[][] }>(
            googleToken,
            `/${spreadsheetId}/values/${encodeURIComponent(`${SHEET_NAMES.NASKAH}!A1:K`)}`
          );
          const rows = rowsRes.values ?? [];
          const rowIdx = rows.findIndex(
            (r, idx) => idx > 0 && sanitizeField(r[0]).trim() === naskahId
          );
          if (rowIdx === -1) {
            throw Object.assign(new Error('Data naskah tidak ditemukan di Spreadsheet.'), {
              statusCode: 404,
            });
          }

          const now = new Date().toISOString();
          const sheetRowNumber = rowIdx + 1;
          await callGoogleSheets(googleToken, `/${spreadsheetId}/values:batchUpdate`, {
            method: 'POST',
            body: JSON.stringify({
              valueInputOption: 'RAW',
              data: [
                { range: `${SHEET_NAMES.NASKAH}!I${sheetRowNumber}`, values: [[status]] },
                { range: `${SHEET_NAMES.NASKAH}!K${sheetRowNumber}`, values: [[now]] },
              ],
            }),
          });

          return { id: naskahId, status: status as NaskahStatus, tanggalDiperbarui: now };
        });

        res.json(updated);
      } catch (err: any) {
        res.status(err.statusCode || 500).json({ error: err.message || 'Gagal memperbarui status.' });
      }
    }
  );

  app.delete(
    '/api/sheets/:spreadsheetId/naskah/:id',
    requireAdminAuth,
    async (req: Request, res: Response) => {
      try {
        const spreadsheetId = validateSpreadsheetId(req.params.spreadsheetId);
        const googleToken = getGoogleToken(req);
        const naskahId = sanitizeField(req.params.id).trim();

        const result = await withSpreadsheetLock(spreadsheetId, async () => {
          const meta = await callGoogleSheets<SheetMetaResponse>(
            googleToken,
            `/${spreadsheetId}?fields=sheets.properties`
          );

          const naskahSheetMeta = meta.sheets.find(
            (s) => s.properties.title === SHEET_NAMES.NASKAH
          );
          const partSheetMeta = meta.sheets.find(
            (s) => s.properties.title === SHEET_NAMES.PART
          );

          if (!naskahSheetMeta) {
            throw Object.assign(new Error('Struktur sheet NASKAH tidak ditemukan.'), {
              statusCode: 404,
            });
          }

          const naskahSheetId = naskahSheetMeta.properties.sheetId;
          const partSheetId = partSheetMeta?.properties.sheetId;

          const rangesQuery =
            partSheetId !== undefined
              ? `ranges=${encodeURIComponent(`${SHEET_NAMES.NASKAH}!A1:A`)}&ranges=${encodeURIComponent(
                  `${SHEET_NAMES.PART}!A1:B`
                )}`
              : `ranges=${encodeURIComponent(`${SHEET_NAMES.NASKAH}!A1:A`)}`;

          const batchRes = await callGoogleSheets<{
            valueRanges: Array<{ values?: string[][] }>;
          }>(googleToken, `/${spreadsheetId}/values:batchGet?${rangesQuery}`);

          const naskahRows = batchRes.valueRanges[0]?.values ?? [];
          const partRows = partSheetId !== undefined ? (batchRes.valueRanges[1]?.values ?? []) : [];

          const requests: Array<Record<string, unknown>> = [];

          // Collect PART rows descending to avoid index shift
          const partIndices: number[] = [];
          if (partSheetId !== undefined) {
            for (let i = 1; i < partRows.length; i++) {
              if (sanitizeField(partRows[i][1]).trim() === naskahId) {
                partIndices.push(i);
              }
            }
            partIndices.sort((a, b) => b - a);
            if (partIndices.length > 0) {
              const partRowCount = partSheetMeta?.properties.gridProperties?.rowCount ?? 0;
              const partFrozen = partSheetMeta?.properties.gridProperties?.frozenRowCount ?? 0;
              const neededPartRows = Math.max(1, partFrozen) + partIndices.length + 1;
              if (partRowCount > 0 && partRowCount < neededPartRows) {
                requests.push({
                  appendDimension: {
                    sheetId: partSheetId,
                    dimension: 'ROWS',
                    length: neededPartRows - partRowCount,
                  },
                });
              }
            }
            partIndices.forEach((idx) => {
              requests.push({
                deleteDimension: {
                  range: {
                    sheetId: partSheetId,
                    dimension: 'ROWS',
                    startIndex: idx,
                    endIndex: idx + 1,
                  },
                },
              });
            });
          }

          const naskahIndices: number[] = [];
          for (let i = naskahRows.length - 1; i >= 1; i--) {
            if (sanitizeField(naskahRows[i][0]).trim() === naskahId) {
              naskahIndices.push(i);
            }
          }
          if (naskahIndices.length === 0) {
            throw Object.assign(new Error('Data naskah tidak ditemukan.'), { statusCode: 404 });
          }

          const naskahRowCount = naskahSheetMeta.properties.gridProperties?.rowCount ?? 0;
          const naskahFrozen = naskahSheetMeta.properties.gridProperties?.frozenRowCount ?? 0;
          const neededNaskahRows = Math.max(1, naskahFrozen) + naskahIndices.length + 1;
          if (naskahRowCount > 0 && naskahRowCount < neededNaskahRows) {
            requests.push({
              appendDimension: {
                sheetId: naskahSheetId,
                dimension: 'ROWS',
                length: neededNaskahRows - naskahRowCount,
              },
            });
          }

          naskahIndices.forEach((idx) => {
            requests.push({
              deleteDimension: {
                range: {
                  sheetId: naskahSheetId,
                  dimension: 'ROWS',
                  startIndex: idx,
                  endIndex: idx + 1,
                },
              },
            });
          });

          await callGoogleSheets(googleToken, `/${spreadsheetId}:batchUpdate`, {
            method: 'POST',
            body: JSON.stringify({ requests }),
          });

          return { deletedId: naskahId, deletedPartsCount: partIndices.length };
        });

        res.json(result);
      } catch (err: any) {
        res.status(err.statusCode || 500).json({ error: err.message || 'Gagal menghapus naskah.' });
      }
    }
  );

  app.post('/api/sheets/:spreadsheetId/parts', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const spreadsheetId = validateSpreadsheetId(req.params.spreadsheetId);
      const googleToken = getGoogleToken(req);

      const idNaskah = sanitizeField(req.body?.idNaskah).trim();
      const judulPart = sanitizeField(req.body?.judulPart).trim();
      if (!idNaskah || !judulPart) {
        res.status(400).json({ error: 'ID Naskah dan Judul Part wajib diisi.' });
        return;
      }

      const idPart = sanitizeField(req.body?.idPart).trim() || `PRT-${crypto.randomUUID()}`;
      const subjudulPart = sanitizeField(req.body?.subjudulPart);
      const deskripsiPart = sanitizeField(req.body?.deskripsiPart);
      const isiTeks = sanitizeField(req.body?.isiTeks);
      const naskah = sanitizeField(req.body?.naskah);

      const result = await withSpreadsheetLock(spreadsheetId, async () => {
        const batchRes = await callGoogleSheets<{
          valueRanges: Array<{ values?: string[][] }>;
        }>(
          googleToken,
          `/${spreadsheetId}/values:batchGet?ranges=${encodeURIComponent(
            `${SHEET_NAMES.NASKAH}!A1:K`
          )}&ranges=${encodeURIComponent(`${SHEET_NAMES.PART}!A1:J`)}`
        );

        const naskahRows = batchRes.valueRanges[0]?.values ?? [];
        const partRows = batchRes.valueRanges[1]?.values ?? [];

        const parentExists = naskahRows.some(
          (r, idx) => idx > 0 && sanitizeField(r[0]).trim() === idNaskah
        );
        if (!parentExists) {
          throw Object.assign(new Error('Naskah utama tidak ditemukan.'), { statusCode: 404 });
        }

        const existingParts = parsePartRows(partRows).filter((p) => p.idNaskah === idNaskah);
        const existingRowIdx = partRows.findIndex(
          (r, idx) => idx > 0 && sanitizeField(r[0]).trim() === idPart
        );

        const nextOrder =
          existingRowIdx !== -1
            ? Number(partRows[existingRowIdx][9]) || Number(req.body?.urutan) || 1
            : Number(req.body?.urutan) || existingParts.length + 1;
        const nomorPart =
          existingRowIdx !== -1
            ? Number(partRows[existingRowIdx][2]) || Number(req.body?.nomorPart) || nextOrder
            : Number(req.body?.nomorPart) || existingParts.length + 1;

        const partItem: PartItem = {
          idPart,
          idNaskah,
          nomorPart,
          judulPart,
          subjudulPart,
          deskripsiPart,
          isiTeks,
          naskah,
          finalTeks: '',
          urutan: nextOrder,
        };
        partItem.finalTeks = generatePartFinalText(partItem, nomorPart);

        if (existingRowIdx !== -1) {
          const sheetRowNumber = existingRowIdx + 1;
          await callGoogleSheets(
            googleToken,
            `/${spreadsheetId}/values/${encodeURIComponent(
              `${SHEET_NAMES.PART}!A${sheetRowNumber}:J${sheetRowNumber}`
            )}?valueInputOption=RAW`,
            {
              method: 'PUT',
              body: JSON.stringify({ values: [partToRow(partItem)] }),
            }
          );
        } else {
          await callGoogleSheets(
            googleToken,
            `/${spreadsheetId}/values/${encodeURIComponent(
              `${SHEET_NAMES.PART}!A:J`
            )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
            {
              method: 'POST',
              body: JSON.stringify({ values: [partToRow(partItem)] }),
            }
          );
        }

        const updatedParent = await syncParentNaskahFinalText(googleToken, spreadsheetId, idNaskah);
        return { part: partItem, parentNaskah: updatedParent };
      });

      res.json(result);
    } catch (err: any) {
      res.status(err.statusCode || 500).json({ error: err.message || 'Gagal menyimpan Part.' });
    }
  });

  app.put(
    '/api/sheets/:spreadsheetId/naskah/:id/parts/reorder',
    requireAdminAuth,
    async (req: Request, res: Response) => {
      try {
        const spreadsheetId = validateSpreadsheetId(req.params.spreadsheetId);
        const googleToken = getGoogleToken(req);
        const naskahId = sanitizeField(req.params.id).trim();
        const orderedPartIds = Array.isArray(req.body?.orderedPartIds)
          ? (req.body.orderedPartIds as string[])
          : [];

        if (orderedPartIds.length === 0) {
          res.status(400).json({ error: 'Daftar urutan Part tidak valid.' });
          return;
        }

        const result = await withSpreadsheetLock(spreadsheetId, async () => {
          const partRes = await callGoogleSheets<{ values?: string[][] }>(
            googleToken,
            `/${spreadsheetId}/values/${encodeURIComponent(`${SHEET_NAMES.PART}!A1:J`)}`
          );
          const partRows = partRes.values ?? [];
          const parsed = parsePartRows(partRows);

          const dataUpdates: Array<{ range: string; values: (string | number)[][] }> = [];
          const updatedParts: PartItem[] = [];

          orderedPartIds.forEach((partId, newIdx) => {
            const rowIdx = partRows.findIndex(
              (r, idx) =>
                idx > 0 &&
                sanitizeField(r[0]).trim() === partId &&
                sanitizeField(r[1]).trim() === naskahId
            );
            const item = parsed.find((p) => p.idPart === partId && p.idNaskah === naskahId);
            if (rowIdx !== -1 && item) {
              const updatedItem: PartItem = {
                ...item,
                nomorPart: newIdx + 1,
                urutan: newIdx + 1,
              };
              updatedItem.finalTeks = generatePartFinalText(updatedItem, newIdx + 1);
              updatedParts.push(updatedItem);
              const sheetRowNumber = rowIdx + 1;
              dataUpdates.push({
                range: `${SHEET_NAMES.PART}!A${sheetRowNumber}:J${sheetRowNumber}`,
                values: [partToRow(updatedItem)],
              });
            }
          });

          if (dataUpdates.length > 0) {
            await callGoogleSheets(googleToken, `/${spreadsheetId}/values:batchUpdate`, {
              method: 'POST',
              body: JSON.stringify({
                valueInputOption: 'RAW',
                data: dataUpdates,
              }),
            });
          }

          const updatedParent = await syncParentNaskahFinalText(googleToken, spreadsheetId, naskahId);
          return { parts: updatedParts, parentNaskah: updatedParent };
        });

        res.json(result);
      } catch (err: any) {
        res.status(err.statusCode || 500).json({ error: err.message || 'Gagal mengubah urutan Part.' });
      }
    }
  );

  app.delete(
    '/api/sheets/:spreadsheetId/parts/:partId',
    requireAdminAuth,
    async (req: Request, res: Response) => {
      try {
        const spreadsheetId = validateSpreadsheetId(req.params.spreadsheetId);
        const googleToken = getGoogleToken(req);
        const partId = sanitizeField(req.params.partId).trim();

        const result = await withSpreadsheetLock(spreadsheetId, async () => {
          const meta = await callGoogleSheets<SheetMetaResponse>(
            googleToken,
            `/${spreadsheetId}?fields=sheets.properties`
          );

          const partSheetMeta = meta.sheets.find(
            (s) => s.properties.title === SHEET_NAMES.PART
          );
          if (!partSheetMeta) {
            throw Object.assign(new Error('Sheet PART tidak ditemukan.'), { statusCode: 404 });
          }
          const partSheetId = partSheetMeta.properties.sheetId;

          const partRes = await callGoogleSheets<{ values?: string[][] }>(
            googleToken,
            `/${spreadsheetId}/values/${encodeURIComponent(`${SHEET_NAMES.PART}!A1:J`)}`
          );
          const partRows = partRes.values ?? [];
          const rowIdx = partRows.findIndex(
            (r, idx) => idx > 0 && sanitizeField(r[0]).trim() === partId
          );
          if (rowIdx === -1) {
            throw Object.assign(new Error('Data Part tidak ditemukan.'), { statusCode: 404 });
          }

          const parentNaskahId = sanitizeField(partRows[rowIdx][1]).trim();
          const partRequests: Array<Record<string, unknown>> = [];
          const partRowCount = partSheetMeta.properties.gridProperties?.rowCount ?? 0;
          const partFrozen = partSheetMeta.properties.gridProperties?.frozenRowCount ?? 0;
          if (partRowCount > 0 && partRowCount - 1 <= Math.max(1, partFrozen)) {
            partRequests.push({
              appendDimension: {
                sheetId: partSheetId,
                dimension: 'ROWS',
                length: 1,
              },
            });
          }
          partRequests.push({
            deleteDimension: {
              range: {
                sheetId: partSheetId,
                dimension: 'ROWS',
                startIndex: rowIdx,
                endIndex: rowIdx + 1,
              },
            },
          });

          await callGoogleSheets(googleToken, `/${spreadsheetId}:batchUpdate`, {
            method: 'POST',
            body: JSON.stringify({
              requests: partRequests,
            }),
          });

          // Re-sequence remaining parts for this parent naskah
          const afterRes = await callGoogleSheets<{ values?: string[][] }>(
            googleToken,
            `/${spreadsheetId}/values/${encodeURIComponent(`${SHEET_NAMES.PART}!A1:J`)}`
          );
          const afterRows = afterRes.values ?? [];
          const remainingForParent = parsePartRows(afterRows)
            .filter((p) => p.idNaskah === parentNaskahId)
            .sort((a, b) => a.urutan - b.urutan);

          const updates: Array<{ range: string; values: (string | number)[][] }> = [];
          remainingForParent.forEach((p, idx) => {
            const actualIdx = afterRows.findIndex(
              (r, rIdx) => rIdx > 0 && sanitizeField(r[0]).trim() === p.idPart
            );
            if (actualIdx !== -1) {
              const updatedPart: PartItem = { ...p, nomorPart: idx + 1, urutan: idx + 1 };
              updatedPart.finalTeks = generatePartFinalText(updatedPart, idx + 1);
              updates.push({
                range: `${SHEET_NAMES.PART}!A${actualIdx + 1}:J${actualIdx + 1}`,
                values: [partToRow(updatedPart)],
              });
            }
          });

          if (updates.length > 0) {
            await callGoogleSheets(googleToken, `/${spreadsheetId}/values:batchUpdate`, {
              method: 'POST',
              body: JSON.stringify({ valueInputOption: 'RAW', data: updates }),
            });
          }

          const updatedParent = await syncParentNaskahFinalText(
            googleToken,
            spreadsheetId,
            parentNaskahId
          );

          return {
            deletedPartId: partId,
            parentNaskahId,
            parentNaskah: updatedParent,
          };
        });

        res.json(result);
      } catch (err: any) {
        res.status(err.statusCode || 500).json({ error: err.message || 'Gagal menghapus Part.' });
      }
    }
  );

  app.put('/api/sheets/:spreadsheetId/settings', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const spreadsheetId = validateSpreadsheetId(req.params.spreadsheetId);
      const googleToken = getGoogleToken(req);
      const incoming = (req.body?.settings ?? {}) as Record<string, string>;

      const updatedSettings = await withSpreadsheetLock(spreadsheetId, async () => {
        const resGet = await callGoogleSheets<{ values?: string[][] }>(
          googleToken,
          `/${spreadsheetId}/values/${encodeURIComponent(`${SHEET_NAMES.PENGATURAN}!A1:B`)}`
        );
        const existing = parseSettingsRows(resGet.values ?? []);
        const merged: Record<string, string> = { ...existing };

        for (const [k, v] of Object.entries(incoming)) {
          const cleanKey = sanitizeField(k).trim();
          if (cleanKey) {
            merged[cleanKey] = sanitizeField(v);
          }
        }

        const rows = [
          PENGATURAN_HEADERS,
          ...Object.entries(merged).map(([k, v]) => [k, v]),
        ];

        await callGoogleSheets(
          googleToken,
          `/${spreadsheetId}/values/${encodeURIComponent(`${SHEET_NAMES.PENGATURAN}!A1:B`)}:clear`,
          { method: 'POST', body: JSON.stringify({}) }
        );

        await callGoogleSheets(
          googleToken,
          `/${spreadsheetId}/values/${encodeURIComponent(
            `${SHEET_NAMES.PENGATURAN}!A1:B${rows.length}`
          )}?valueInputOption=RAW`,
          {
            method: 'PUT',
            body: JSON.stringify({ values: rows }),
          }
        );

        return merged;
      });

      res.json({ settings: updatedSettings });
    } catch (err: any) {
      res.status(err.statusCode || 500).json({ error: err.message || 'Gagal menyimpan pengaturan.' });
    }
  });

  // Expose default spreadsheet ID constant safely
  app.get('/api/config', (_req: Request, res: Response) => {
    res.json({ defaultSpreadsheetId: DEFAULT_SPREADSHEET_ID });
  });

  // ---------------------------------------------------------------------------
  // VITE / STATIC SERVING
  // ---------------------------------------------------------------------------
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NaskahStudio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
