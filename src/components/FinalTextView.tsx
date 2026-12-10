import { Copy, Download, FileText, Search } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  countWordsAndChars,
  formatIndonesianDate,
  generateCaption,
  generateFinalText,
  getCombinedIsiTeks,
  getCombinedNaskah,
  NaskahItem,
  PartItem,
  sanitizeFilename,
} from '../shared/textEngine';

interface FinalTextViewProps {
  naskahList: NaskahItem[];
  partsList: PartItem[];
  initialSelectedId?: string | null;
  onCopy: (text: string, label: string) => void;
}

export const FinalTextView: React.FC<FinalTextViewProps> = ({
  naskahList,
  partsList,
  initialSelectedId,
  onCopy,
}) => {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>(
    initialSelectedId || naskahList[0]?.id || ''
  );

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? naskahList.filter((n) => n.judul.toLowerCase().includes(q))
      : naskahList;
  }, [naskahList, search]);

  const activeNaskah =
    naskahList.find((n) => n.id === selectedId) ?? filteredList[0] ?? null;

  const activeParts = useMemo(
    () =>
      activeNaskah
        ? partsList
            .filter((p) => p.idNaskah === activeNaskah.id)
            .sort((a, b) => a.urutan - b.urutan)
        : [],
    [activeNaskah, partsList]
  );

  const captionText = activeNaskah
    ? activeNaskah.caption || generateCaption(activeNaskah)
    : '';
  const finalText = activeNaskah
    ? generateFinalText(activeNaskah, activeParts)
    : '';
  const combinedIsi = activeNaskah
    ? getCombinedIsiTeks(activeNaskah, activeParts)
    : '';
  const combinedNaskah = activeNaskah
    ? getCombinedNaskah(activeNaskah, activeParts)
    : '';
  const stats = countWordsAndChars(finalText);

  const handleDownloadTxt = () => {
    if (!activeNaskah || !finalText) return;
    const blob = new Blob([finalText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeFilename(activeNaskah.judul)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#1F2937]">
          Final Seluruh Teks
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Pratinjau dokumen hasil penggabungan otomatis dari Judul, Subjudul, Deskripsi, Isi Teks, Naskah, dan seluruh Part.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left List of Manuscripts */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari judul..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm outline-none focus:border-[#2563EB]"
            />
          </div>

          <div className="max-h-[540px] divide-y divide-slate-100 overflow-y-auto">
            {filteredList.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                Belum ada naskah tersedia.
              </p>
            ) : (
              filteredList.map((item) => {
                const isSelected = activeNaskah?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full px-3 py-3 text-left transition-colors ${
                      isSelected
                        ? 'bg-blue-50 text-[#172554]'
                        : 'hover:bg-slate-50 text-[#1F2937]'
                    }`}
                  >
                    <p className="truncate text-sm font-semibold">{item.judul}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {item.status} · {item.modePart}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Document Viewer */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8">
          {!activeNaskah ? (
            <div className="py-16 text-center">
              <FileText className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-3 text-sm text-slate-500">
                Pilih salah satu naskah untuk melihat hasil penggabungan teks.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-lg font-bold text-[#1F2937]">
                    {activeNaskah.judul}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    {stats.words} kata · {stats.chars} karakter · Diperbarui{' '}
                    {formatIndonesianDate(activeNaskah.tanggalDiperbarui)}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!captionText}
                    onClick={() => onCopy(captionText, 'Caption')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#1F2937] hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Salin Caption</span>
                  </button>
                  <button
                    type="button"
                    disabled={!combinedIsi}
                    onClick={() => onCopy(combinedIsi, 'Isi Teks')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#1F2937] hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Salin Isi Teks</span>
                  </button>
                  <button
                    type="button"
                    disabled={!combinedNaskah}
                    onClick={() => onCopy(combinedNaskah, 'Naskah')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#1F2937] hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Salin Naskah</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onCopy(finalText, 'Final Seluruh Teks')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#172554] px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Salin Seluruh Teks</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadTxt}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Unduh TXT</span>
                  </button>
                </div>
              </div>

              {captionText && (
                <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#172554]">
                      Caption (Judul, Subjudul &amp; Deskripsi)
                    </span>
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

              <pre className="max-h-[600px] overflow-y-auto whitespace-pre-wrap rounded-lg bg-[#F8FAFC] p-5 font-sans text-[15px] leading-[1.75] text-slate-800">
                {finalText}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
