import {
  ArrowLeft,
  Copy,
  Download,
  Edit3,
  Layers,
  Trash2,
} from 'lucide-react';
import React from 'react';
import {
  countWordsAndChars,
  formatIndonesianDate,
  generateCaption,
  generateFinalText,
  generatePartFinalText,
  getCombinedIsiTeks,
  getCombinedNaskah,
  getStatusSelectClasses,
  NaskahItem,
  NaskahStatus,
  PartItem,
  sanitizeFilename,
} from '../shared/textEngine';

interface DetailNaskahViewProps {
  naskah: NaskahItem;
  parts: PartItem[];
  onBack: () => void;
  onEdit: (id: string) => void;
  onDeleteRequest: (item: NaskahItem) => void;
  onChangeStatus: (id: string, status: NaskahStatus) => void;
  onCopy: (text: string, label: string) => void;
  updatingStatus: boolean;
}

export const DetailNaskahView: React.FC<DetailNaskahViewProps> = ({
  naskah,
  parts,
  onBack,
  onEdit,
  onDeleteRequest,
  onChangeStatus,
  onCopy,
  updatingStatus,
}) => {
  const sortedParts = [...parts].sort((a, b) => a.urutan - b.urutan);
  const captionText = naskah.caption || generateCaption(naskah);
  const finalTeks = generateFinalText(naskah, sortedParts);
  const combinedIsi = getCombinedIsiTeks(naskah, sortedParts);
  const combinedNaskah = getCombinedNaskah(naskah, sortedParts);
  const stats = countWordsAndChars(finalTeks);

  const handleDownloadTxt = () => {
    const blob = new Blob([finalTeks], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeFilename(naskah.judul)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-[#1F2937] hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Kembali</span>
          </button>
          <div>
            <h1 className="text-xl font-bold text-[#1F2937] sm:text-2xl">
              {naskah.judul}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono">{naskah.id}</span>
              <span aria-hidden="true">·</span>
              <span>Dibuat {formatIndonesianDate(naskah.tanggalDibuat)}</span>
              <span aria-hidden="true">·</span>
              <span>Diperbarui {formatIndonesianDate(naskah.tanggalDiperbarui)}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Status pengerjaan"
            value={naskah.status}
            disabled={updatingStatus}
            onChange={(e) =>
              onChangeStatus(naskah.id, e.target.value as NaskahStatus)
            }
            className={`rounded-lg border px-3 py-2 text-sm outline-none ${getStatusSelectClasses(
              naskah.status
            )}`}
          >
            <option value="Belum Dibuat">Belum Dibuat</option>
            <option value="Sudah Dibuat">Sudah Dibuat</option>
            <option value="Sudah Upload">Sudah Upload</option>
          </select>

          <button
            type="button"
            onClick={() => onEdit(naskah.id)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <Edit3 className="h-4 w-4" />
            <span>Edit</span>
          </button>

          <button
            type="button"
            onClick={() => onDeleteRequest(naskah)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-100"
          >
            <Trash2 className="h-4 w-4" />
            <span>Hapus</span>
          </button>
        </div>
      </div>

      {/* Quick Export Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 tabular-nums">
          <span>
            Mode: <strong className="text-[#1F2937]">{naskah.modePart}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Kata: <strong className="text-[#1F2937]">{stats.words}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Karakter: <strong className="text-[#1F2937]">{stats.chars}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onCopy(captionText, 'Caption')}
            disabled={!captionText}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#1F2937] hover:bg-slate-50 disabled:opacity-40"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>Salin Caption</span>
          </button>
          <button
            type="button"
            onClick={() => onCopy(combinedIsi, 'Isi Teks')}
            disabled={!combinedIsi}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#1F2937] hover:bg-slate-50 disabled:opacity-40"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>Salin Isi Teks</span>
          </button>
          <button
            type="button"
            onClick={() => onCopy(combinedNaskah, 'Naskah')}
            disabled={!combinedNaskah}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#1F2937] hover:bg-slate-50 disabled:opacity-40"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>Salin Naskah</span>
          </button>
          <button
            type="button"
            onClick={() => onCopy(finalTeks, 'Final Seluruh Teks')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-[#172554] px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>Salin Final Seluruh Teks</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadTxt}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Unduh TXT</span>
          </button>
        </div>
      </div>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Structured Fields & Parts */}
        <div className="space-y-5 lg:col-span-6">
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="border-b border-slate-100 pb-3 text-base font-semibold text-[#1F2937]">
              Informasi Utama
            </h2>

            <div>
              <p className="text-xs font-medium text-slate-500">Judul</p>
              <p className="mt-1 text-sm font-semibold text-[#1F2937]">{naskah.judul}</p>
            </div>

            {naskah.subjudul && (
              <div>
                <p className="text-xs font-medium text-slate-500">Subjudul</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-[#1F2937]">
                  {naskah.subjudul}
                </p>
              </div>
            )}

            {naskah.deskripsi && (
              <div>
                <p className="text-xs font-medium text-slate-500">Deskripsi</p>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[#1F2937]">
                  {naskah.deskripsi}
                </p>
              </div>
            )}

            {naskah.isiTeks && (
              <div>
                <p className="text-xs font-medium text-slate-500">Isi Teks</p>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[#1F2937]">
                  {naskah.isiTeks}
                </p>
              </div>
            )}

            {naskah.naskah && (
              <div>
                <p className="text-xs font-medium text-slate-500">Naskah</p>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[#1F2937]">
                  {naskah.naskah}
                </p>
              </div>
            )}
            {captionText && (
              <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#172554]">
                    Caption (Judul, Subjudul &amp; Deskripsi)
                  </p>
                  <button
                    type="button"
                    onClick={() => onCopy(captionText, 'Caption')}
                    className="text-xs font-semibold text-[#2563EB] hover:underline"
                  >
                    Salin Caption
                  </button>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap text-sm leading-[1.7] text-slate-800">
                  {captionText}
                </p>
              </div>
            )}
          </div>

          {naskah.modePart === 'Menggunakan Part' && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-[#2563EB]" />
                  <h2 className="text-base font-semibold text-[#1F2937]">
                    Daftar Part ({sortedParts.length})
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onEdit(naskah.id)}
                  className="text-xs font-semibold text-[#2563EB] hover:underline"
                >
                  Kelola Part
                </button>
              </div>

              {sortedParts.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Belum ada Part ditambahkan pada naskah ini.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {sortedParts.map((part, idx) => (
                    <div key={part.idPart} className="py-3 first:pt-0 last:pb-0">
                      <p className="text-xs font-semibold text-[#2563EB]">
                        Part {part.nomorPart || idx + 1}
                      </p>
                      <h3 className="mt-0.5 text-sm font-semibold text-[#1F2937]">
                        {part.judulPart}
                      </h3>
                      <pre className="mt-2 whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-600">
                        {generatePartFinalText(part, idx + 1)}
                      </pre>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Final Seluruh Teks Preview */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-base font-semibold text-[#1F2937]">
              Final Seluruh Teks
            </h2>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {stats.words} kata · {stats.chars} karakter
            </span>
          </div>
          <pre className="mt-4 max-h-[680px] overflow-y-auto whitespace-pre-wrap rounded-lg bg-[#F8FAFC] p-5 font-sans text-[15px] leading-[1.75] text-slate-800">
            {finalTeks || 'Belum ada teks yang digabungkan.'}
          </pre>
        </div>
      </div>
    </div>
  );
};
