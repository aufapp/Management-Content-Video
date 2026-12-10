import {
  Check,
  Copy,
  FileEdit,
  RotateCcw,
  Save,
  Search,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  countWordsAndChars,
  formatIndonesianDate,
  NaskahItem,
  PartItem,
} from '../shared/textEngine';
import { SaveNaskahPayload, SavePartPayload } from '../lib/firestoreService';

interface IsiTeksViewProps {
  naskahList: NaskahItem[];
  partsList: PartItem[];
  defaultIsiTeks: string;
  onSaveDefaultIsiTeks: (text: string) => Promise<void>;
  onSaveNaskah: (payload: SaveNaskahPayload, silent?: boolean) => Promise<NaskahItem | null>;
  onSavePart: (payload: SavePartPayload) => Promise<PartItem | null>;
  onCopy: (text: string, label: string) => void;
}

export const IsiTeksView: React.FC<IsiTeksViewProps> = ({
  naskahList,
  partsList,
  defaultIsiTeks,
  onSaveDefaultIsiTeks,
  onSaveNaskah,
  onSavePart,
  onCopy,
}) => {
  const [defaultDraft, setDefaultDraft] = useState(defaultIsiTeks);
  const [savingDefault, setSavingDefault] = useState(false);

  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>(naskahList[0]?.id ?? '');
  const [isiDraft, setIsiDraft] = useState('');
  const [savingNaskah, setSavingNaskah] = useState(false);

  const [partDrafts, setPartDrafts] = useState<Record<string, string>>({});
  const [savingPartId, setSavingPartId] = useState<string | null>(null);

  useEffect(() => {
    setDefaultDraft(defaultIsiTeks);
  }, [defaultIsiTeks]);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? naskahList.filter(
          (n) =>
            n.judul.toLowerCase().includes(q) ||
            n.subjudul.toLowerCase().includes(q)
        )
      : naskahList;
  }, [naskahList, search]);

  const activeNaskah = useMemo(
    () => naskahList.find((n) => n.id === selectedId) ?? filteredList[0] ?? null,
    [naskahList, selectedId, filteredList]
  );

  const activeParts = useMemo(
    () =>
      activeNaskah
        ? partsList
            .filter((p) => p.idNaskah === activeNaskah.id)
            .sort((a, b) => a.urutan - b.urutan)
        : [],
    [activeNaskah, partsList]
  );

  useEffect(() => {
    if (activeNaskah) {
      setIsiDraft(activeNaskah.isiTeks || '');
      const initialParts: Record<string, string> = {};
      activeParts.forEach((p) => {
        initialParts[p.idPart] = p.isiTeks || '';
      });
      setPartDrafts(initialParts);
    } else {
      setIsiDraft('');
      setPartDrafts({});
    }
  }, [activeNaskah?.id, activeNaskah?.isiTeks, activeParts]);

  const defaultStats = countWordsAndChars(defaultDraft);
  const isiStats = countWordsAndChars(isiDraft);

  const handleSaveDefault = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDefault(true);
    try {
      await onSaveDefaultIsiTeks(defaultDraft);
    } finally {
      setSavingDefault(false);
    }
  };

  const handleSaveNaskahIsi = async () => {
    if (!activeNaskah) return;
    setSavingNaskah(true);
    try {
      await onSaveNaskah(
        {
          id: activeNaskah.id,
          judul: activeNaskah.judul,
          subjudul: activeNaskah.subjudul,
          deskripsi: activeNaskah.deskripsi,
          isiTeks: isiDraft,
          naskah: activeNaskah.naskah,
          modePart: activeNaskah.modePart,
          status: activeNaskah.status,
        },
        false
      );
    } finally {
      setSavingNaskah(false);
    }
  };

  const handleSavePartIsi = async (part: PartItem) => {
    setSavingPartId(part.idPart);
    try {
      await onSavePart({
        idPart: part.idPart,
        idNaskah: part.idNaskah,
        judulPart: part.judulPart,
        subjudulPart: part.subjudulPart,
        deskripsiPart: part.deskripsiPart,
        isiTeks: partDrafts[part.idPart] ?? '',
        naskah: part.naskah,
      });
    } finally {
      setSavingPartId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#1F2937]">
          Halaman Isi Teks &amp; Template Default
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Atur Isi Teks default untuk naskah baru dan edit Isi Teks setiap naskah secara langsung.
        </p>
      </div>

      {/* Default Isi Teks Template Card */}
      <form
        onSubmit={handleSaveDefault}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
      >
        <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold text-[#1F2937]">
              Isi Teks Default (Otomatis Terisi pada Naskah Baru)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Nilai ini akan otomatis mengisi kolom Isi Teks saat Anda membuat naskah baru dan tetap dapat diubah kapan saja.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {defaultStats.words} kata · {defaultStats.chars} karakter
          </span>
        </div>

        <textarea
          rows={4}
          value={defaultDraft}
          onChange={(e) => setDefaultDraft(e.target.value)}
          placeholder="Tulis template Isi Teks default di sini (misalnya salam pembuka, pengantar narasi, atau format standar)..."
          className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[#1F2937] outline-none focus:border-[#2563EB]"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setDefaultDraft('')}
            disabled={!defaultDraft}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Kosongkan Default</span>
          </button>

          <button
            type="submit"
            disabled={savingDefault}
            className="inline-flex items-center gap-2 rounded-lg bg-[#172554] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            <Check className="h-3.5 w-3.5" />
            <span>{savingDefault ? 'Menyimpan...' : 'Simpan Isi Teks Default'}</span>
          </button>
        </div>
      </form>

      {/* Edit Isi Teks per Naskah */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left List */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari judul naskah..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm outline-none focus:border-[#2563EB]"
            />
          </div>

          <div className="max-h-[520px] divide-y divide-slate-100 overflow-y-auto">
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
                        : 'text-[#1F2937] hover:bg-slate-50'
                    }`}
                  >
                    <p className="truncate text-sm font-semibold">{item.judul}</p>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      {item.isiTeks
                        ? `${countWordsAndChars(item.isiTeks).words} kata`
                        : 'Isi teks kosong'}
                      {' · '}
                      {item.status}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Editor */}
        <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8">
          {!activeNaskah ? (
            <div className="py-16 text-center">
              <FileEdit className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-3 text-sm text-slate-500">
                Pilih naskah untuk mengedit Isi Teks.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-lg font-bold text-[#1F2937]">
                    {activeNaskah.judul}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    {isiStats.words} kata · {isiStats.chars} karakter · Diperbarui{' '}
                    {formatIndonesianDate(activeNaskah.tanggalDiperbarui)}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!defaultDraft}
                    onClick={() => setIsiDraft(defaultDraft)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#1F2937] hover:bg-slate-50 disabled:opacity-40"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Gunakan Default</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isiDraft}
                    onClick={() => onCopy(isiDraft, 'Isi Teks')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#1F2937] hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Salin Isi Teks</span>
                  </button>
                  <button
                    type="button"
                    disabled={savingNaskah}
                    onClick={handleSaveNaskahIsi}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2563EB] px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{savingNaskah ? 'Menyimpan...' : 'Simpan Isi Teks'}</span>
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="isiteks-editor-textarea"
                  className="mb-1.5 block text-sm font-medium text-[#1F2937]"
                >
                  Isi Teks Utama
                </label>
                <textarea
                  id="isiteks-editor-textarea"
                  rows={8}
                  value={isiDraft}
                  onChange={(e) => setIsiDraft(e.target.value)}
                  placeholder="Edit Isi Teks naskah di sini..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[#1F2937] outline-none focus:border-[#2563EB]"
                />
              </div>

              {activeNaskah.modePart === 'Menggunakan Part' &&
                activeParts.length > 0 && (
                  <div className="space-y-4 border-t border-slate-100 pt-4">
                    <h3 className="text-sm font-semibold text-[#1F2937]">
                      Isi Teks per Part ({activeParts.length})
                    </h3>
                    {activeParts.map((part, idx) => (
                      <div
                        key={part.idPart}
                        className="space-y-2 rounded-lg border border-slate-200 bg-[#F5F7FA] p-4"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#172554]">
                            Part {part.nomorPart || idx + 1}: {part.judulPart}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={!defaultDraft}
                              onClick={() =>
                                setPartDrafts((prev) => ({
                                  ...prev,
                                  [part.idPart]: defaultDraft,
                                }))
                              }
                              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-[#1F2937] hover:bg-slate-50 disabled:opacity-40"
                            >
                              Terapkan Default
                            </button>
                            <button
                              type="button"
                              disabled={savingPartId === part.idPart}
                              onClick={() => handleSavePartIsi(part)}
                              className="rounded bg-[#2563EB] px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                            >
                              {savingPartId === part.idPart
                                ? 'Menyimpan...'
                                : 'Simpan Part'}
                            </button>
                          </div>
                        </div>
                        <textarea
                          rows={3}
                          value={partDrafts[part.idPart] ?? ''}
                          onChange={(e) =>
                            setPartDrafts((prev) => ({
                              ...prev,
                              [part.idPart]: e.target.value,
                            }))
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm leading-relaxed text-[#1F2937] outline-none focus:border-[#2563EB]"
                        />
                      </div>
                    ))}
                  </div>
                )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
