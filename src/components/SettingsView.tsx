import {
  BookOpen,
  Check,
  Code2,
  Copy,
  Database,
  Download,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  buildCodeGsTemplate,
  buildGasIndexHtmlTemplate,
} from '../gas/appsScriptTemplates';

interface SettingsViewProps {
  userEmail: string | null;
  naskahCount: number;
  partCount: number;
  spreadsheetId: string;
  autosaveEnabled: boolean;
  autosaveIntervalMs: number;
  onSaveAppSettings: (
    autosave: boolean,
    intervalMs: number,
    spreadsheetId: string
  ) => Promise<void>;
  onImportFromSpreadsheet: (spreadsheetId: string) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  userEmail,
  naskahCount,
  partCount,
  spreadsheetId,
  autosaveEnabled,
  autosaveIntervalMs,
  onSaveAppSettings,
  onImportFromSpreadsheet,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'database' | 'panduan' | 'apps-script'>(
    'database'
  );
  const [sheetIdInput, setSheetIdInput] = useState(spreadsheetId);
  const [autosaveInput, setAutosaveInput] = useState(autosaveEnabled);
  const [intervalInput, setIntervalInput] = useState(String(autosaveIntervalMs));
  const [savingSettings, setSavingSettings] = useState(false);
  const [importingSheets, setImportingSheets] = useState(false);

  const [codeTab, setCodeTab] = useState<'codegs' | 'indexhtml' | 'panduan'>('codegs');

  const codeGsContent = useMemo(
    () => buildCodeGsTemplate(sheetIdInput || spreadsheetId),
    [sheetIdInput, spreadsheetId]
  );
  const indexHtmlContent = useMemo(() => buildGasIndexHtmlTemplate(), []);

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await onSaveAppSettings(
        autosaveInput,
        Math.max(1500, Number(intervalInput) || 3000),
        sheetIdInput.trim() || spreadsheetId
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleImportClick = async () => {
    const cleaned = sheetIdInput.trim();
    if (!/^[a-zA-Z0-9_-]{10,120}$/.test(cleaned)) {
      onNotify('error', 'Format ID Spreadsheet tidak valid.');
      return;
    }
    setImportingSheets(true);
    try {
      await onImportFromSpreadsheet(cleaned);
    } finally {
      setImportingSheets(false);
    }
  };

  const handleCopyCode = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify('success', `${label} berhasil disalin ke clipboard.`);
    } catch {
      onNotify('error', 'Gagal menyalin kode.');
    }
  };

  const handleDownloadFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
            Pengaturan &amp; Panduan Penggunaan
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Konfigurasi database Firebase Firestore, preferensi autosave, impor data lama, serta panduan pemakaian lengkap.
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('database')}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'database'
                ? 'bg-white text-[#172554] shadow-sm'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            <span>Database Firebase</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('panduan')}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'panduan'
                ? 'bg-white text-[#172554] shadow-sm'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Cara Menggunakan</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('apps-script')}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'apps-script'
                ? 'bg-white text-[#172554] shadow-sm'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>Ekspor Apps Script</span>
          </button>
        </div>
      </div>

      {activeTab === 'database' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Firebase Firestore Status & Autosave */}
          <div className="space-y-6 lg:col-span-7">
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 className="text-base font-semibold text-[#0F172A]">
                  Status Database Firebase Firestore
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  <span>Real-Time Aktif</span>
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-medium text-slate-500">Akun Google Aktif</p>
                  <p className="mt-0.5 truncate text-sm font-semibold text-[#0F172A]">
                    {userEmail || '-'}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">Firebase Project ID</p>
                  <p className="mt-0.5 truncate font-mono text-xs font-semibold text-[#0F172A]">
                    {firebaseConfig.projectId}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">Koleksi Naskah</p>
                  <p className="mt-0.5 text-sm font-semibold text-[#0F172A] tabular-nums">
                    {naskahCount} dokumen
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">Koleksi Part</p>
                  <p className="mt-0.5 text-sm font-semibold text-[#0F172A] tabular-nums">
                    {partCount} dokumen
                  </p>
                </div>
              </div>
            </div>

            {/* Autosave Settings */}
            <form
              onSubmit={handleSavePrefs}
              className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
            >
              <h2 className="border-b border-slate-100 pb-3 text-base font-semibold text-[#0F172A]">
                Preferensi Editor &amp; Autosave
              </h2>

              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-[#0F172A]">
                    Aktifkan Penyimpanan Otomatis (Autosave)
                  </p>
                  <p className="text-xs text-slate-500">
                    Menyimpan perubahan naskah yang sudah dibuat ke Firebase Firestore secara otomatis.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={autosaveInput}
                  onChange={(e) => setAutosaveInput(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563EB]"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-[#0F172A]">
                  Jeda Autosave (milidetik)
                </label>
                <input
                  type="number"
                  min={1500}
                  step={500}
                  value={intervalInput}
                  onChange={(e) => setIntervalInput(e.target.value)}
                  className="w-44 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums outline-none focus:border-[#2563EB]"
                />
              </div>

              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
              </button>
            </form>
          </div>

          {/* Right: Optional Google Sheets Import */}
          <div className="lg:col-span-5">
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 className="text-base font-semibold text-[#0F172A]">
                  Impor Data dari Google Spreadsheet
                </h2>
                <a
                  href={`https://docs.google.com/spreadsheets/d/${sheetIdInput || spreadsheetId}/edit`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
                >
                  <span>Buka Sheet</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>

              <p className="text-xs leading-relaxed text-slate-600">
                Jika Anda sebelumnya menyimpan naskah di Google Spreadsheet, masukkan ID
                Spreadsheet lalu klik tombol di bawah untuk memindahkan seluruh data{' '}
                <strong>NASKAH</strong>, <strong>PART</strong>, dan template{' '}
                <strong>Isi Teks</strong> ke Firebase Firestore.
              </p>

              <div>
                <label
                  htmlFor="spreadsheet-import-id"
                  className="mb-1 block text-xs font-medium text-[#0F172A]"
                >
                  ID Google Spreadsheet
                </label>
                <input
                  id="spreadsheet-import-id"
                  type="text"
                  value={sheetIdInput}
                  onChange={(e) => setSheetIdInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono text-xs text-[#0F172A] outline-none focus:border-[#2563EB]"
                />
              </div>

              <button
                type="button"
                disabled={importingSheets}
                onClick={handleImportClick}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#172554] px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${importingSheets ? 'animate-spin' : ''}`} />
                <span>
                  {importingSheets
                    ? 'Mengimpor ke Firebase...'
                    : 'Impor dari Spreadsheet ke Firebase'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'panduan' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-bold text-[#0F172A]">
              Panduan Langkah demi Langkah
            </h2>
            <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed text-slate-700">
              <li>
                <strong>Login Akun Google:</strong> Masuk menggunakan akun Google Anda. Seluruh data langsung tersinkron secara real-time di Firebase Firestore khusus untuk akun Anda.
              </li>
              <li>
                <strong>Atur Isi Teks Default (Opsional):</strong> Buka menu <strong>Isi Teks</strong> untuk menulis template kalimat pengantar/penutup default. Setiap kali Anda membuat naskah baru, kolom Isi Teks akan otomatis terisi template tersebut.
              </li>
              <li>
                <strong>Buat Naskah Baru:</strong> Masuk ke menu <strong>Tambah Naskah</strong>, isi <strong>Judul</strong> (wajib), lalu Subjudul, Deskripsi, Isi Teks, dan Naskah. Di panel kanan, <strong>Caption Otomatis</strong> (Judul + Subjudul + Deskripsi) dan <strong>Preview Final Seluruh Teks</strong> langsung terbentuk.
              </li>
              <li>
                <strong>Gunakan Mode Part (Jika Bersambung):</strong> Ubah pilihan menjadi <strong>Menggunakan Part</strong>, klik <strong>Tambah Part</strong>, isi tiap bagian, lalu atur urutannya dengan tombol naik/turun.
              </li>
              <li>
                <strong>Kelola Status &amp; Salin Hasil:</strong> Di <strong>Daftar Naskah</strong> atau <strong>Dashboard</strong>, ubah status menjadi <em>Belum Dibuat</em> (putih), <em>Sudah Dibuat</em> (hijau muda), atau <em>Sudah Upload</em> (hijau). Gunakan tombol <strong>Salin Caption</strong>, <strong>Salin Final</strong>, atau <strong>Unduh TXT</strong>.
              </li>
            </ol>
          </div>

          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-bold text-[#0F172A]">
              Tips Memindahkan Data Lama &amp; Menghapus Data
            </h2>
            <ul className="space-y-3 text-sm leading-relaxed text-slate-700">
              <li className="flex items-start gap-2.5">
                <Check className="mt-1 h-4 w-4 shrink-0 text-emerald-700" />
                <span>
                  <strong>Impor dari Spreadsheet:</strong> Buka tab <strong>Database Firebase</strong> di halaman Pengaturan ini, pastikan ID Spreadsheet sesuai, lalu klik <strong>Impor dari Spreadsheet ke Firebase</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="mt-1 h-4 w-4 shrink-0 text-emerald-700" />
                <span>
                  <strong>Menghapus Naskah / Part:</strong> Tombol <strong>Hapus</strong> tersedia di Dashboard, Daftar Naskah, Detail Naskah, dan Editor Naskah. Menghapus naskah utama juga otomatis menghapus seluruh Part di dalamnya dari Firebase Firestore.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="mt-1 h-4 w-4 shrink-0 text-emerald-700" />
                <span>
                  <strong>Multi-Perangkat Real-Time:</strong> Karena sudah menggunakan Firebase Firestore, membuka aplikasi dengan akun Google yang sama di HP maupun komputer lain akan menampilkan data terbaru secara otomatis.
                </span>
              </li>
            </ul>
          </div>
        </div>
      )}

      {activeTab === 'apps-script' && (
        /* Apps Script Export & Installation Guide */
        <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
            <div className="inline-flex rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setCodeTab('codegs')}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold ${
                  codeTab === 'codegs' ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600'
                }`}
              >
                Code.gs
              </button>
              <button
                type="button"
                onClick={() => setCodeTab('indexhtml')}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold ${
                  codeTab === 'indexhtml' ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600'
                }`}
              >
                index.html
              </button>
              <button
                type="button"
                onClick={() => setCodeTab('panduan')}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold ${
                  codeTab === 'panduan' ? 'bg-white text-[#172554] shadow-sm' : 'text-slate-600'
                }`}
              >
                Instalasi Apps Script
              </button>
            </div>

            {codeTab !== 'panduan' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleCopyCode(
                      codeTab === 'codegs' ? codeGsContent : indexHtmlContent,
                      codeTab === 'codegs' ? 'Code.gs' : 'index.html'
                    )
                  }
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#1F2937] hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Salin Kode</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleDownloadFile(
                      codeTab === 'codegs' ? 'Code.gs' : 'index.html',
                      codeTab === 'codegs' ? codeGsContent : indexHtmlContent
                    )
                  }
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Unduh {codeTab === 'codegs' ? 'Code.gs' : 'index.html'}</span>
                </button>
              </div>
            )}
          </div>

          {codeTab === 'panduan' ? (
            <div className="space-y-3 text-sm text-[#1F2937]">
              <h3 className="text-base font-bold">Langkah Instalasi Google Apps Script (Cadangan)</h3>
              <ol className="list-decimal space-y-2 pl-5 text-slate-700">
                <li>Buka Google Spreadsheet ID <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{spreadsheetId}</code>.</li>
                <li>Klik menu <strong>Extensions → Apps Script</strong>.</li>
                <li>Tempel kode <code>Code.gs</code> dan buat file HTML bernama <code>index</code> untuk kode <code>index.html</code>.</li>
                <li>Jalankan <code>initializeDatabase</code> sekali lalu lakukan <strong>Deploy → Web app</strong>.</li>
              </ol>
            </div>
          ) : (
            <pre className="max-h-[580px] overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
              {codeTab === 'codegs' ? codeGsContent : indexHtmlContent}
            </pre>
          )}
        </div>
      )}
    </div>
  );
};
