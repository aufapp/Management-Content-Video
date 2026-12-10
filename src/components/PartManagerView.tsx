import {
  ArrowDown,
  ArrowUp,
  Edit3,
  Layers,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  generatePartFinalText,
  NaskahItem,
  PartItem,
} from '../shared/textEngine';
import { SaveNaskahPayload, SavePartPayload } from '../lib/firestoreService';

interface PartManagerViewProps {
  naskahList: NaskahItem[];
  partsList: PartItem[];
  defaultIsiTeks: string;
  onSaveNaskahMode: (payload: SaveNaskahPayload) => Promise<NaskahItem | null>;
  onSavePart: (payload: SavePartPayload) => Promise<PartItem | null>;
  onDeletePartRequest: (part: PartItem) => void;
  onReorderParts: (naskahId: string, orderedPartIds: string[]) => Promise<void>;
}

export const PartManagerView: React.FC<PartManagerViewProps> = ({
  naskahList,
  partsList,
  defaultIsiTeks,
  onSaveNaskahMode,
  onSavePart,
  onDeletePartRequest,
  onReorderParts,
}) => {
  const [selectedNaskahId, setSelectedNaskahId] = useState<string>(
    () =>
      naskahList.find((n) => n.modePart === 'Menggunakan Part')?.id ||
      naskahList[0]?.id ||
      ''
  );
  const [editingPartId, setEditingPartId] = useState<string | null>(null);
  const [judulPart, setJudulPart] = useState('');
  const [subjudulPart, setSubjudulPart] = useState('');
  const [deskripsiPart, setDeskripsiPart] = useState('');
  const [isiTeks, setIsiTeks] = useState('');
  const [naskah, setNaskah] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedNaskah = naskahList.find((n) => n.id === selectedNaskahId) ?? null;

  const currentParts = useMemo(
    () =>
      partsList
        .filter((p) => p.idNaskah === selectedNaskahId)
        .sort((a, b) => a.urutan - b.urutan),
    [partsList, selectedNaskahId]
  );

  const resetForm = () => {
    setEditingPartId(null);
    setJudulPart('');
    setSubjudulPart('');
    setDeskripsiPart('');
    setIsiTeks('');
    setNaskah('');
    setError(null);
  };

  const startCreate = () => {
    resetForm();
    setIsiTeks(defaultIsiTeks);
    setShowForm(true);
  };

  const startEdit = (part: PartItem) => {
    setEditingPartId(part.idPart);
    setJudulPart(part.judulPart);
    setSubjudulPart(part.subjudulPart);
    setDeskripsiPart(part.deskripsiPart);
    setIsiTeks(part.isiTeks);
    setNaskah(part.naskah);
    setError(null);
    setShowForm(true);
  };

  const handleSavePart = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selectedNaskah) return;
    if (!judulPart.trim()) {
      setError('Judul Part wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      if (selectedNaskah.modePart !== 'Menggunakan Part') {
        await onSaveNaskahMode({
          id: selectedNaskah.id,
          judul: selectedNaskah.judul,
          subjudul: selectedNaskah.subjudul,
          deskripsi: selectedNaskah.deskripsi,
          isiTeks: selectedNaskah.isiTeks,
          naskah: selectedNaskah.naskah,
          modePart: 'Menggunakan Part',
          status: selectedNaskah.status,
        });
      }

      const saved = await onSavePart({
        idPart: editingPartId || undefined,
        idNaskah: selectedNaskah.id,
        judulPart: judulPart.trim(),
        subjudulPart,
        deskripsiPart,
        isiTeks,
        naskah,
      });

      if (saved) {
        setShowForm(false);
        resetForm();
      }
    } catch (err: any) {
      setError(err.message || 'Gagal menyimpan Part.');
    } finally {
      setSaving(false);
    }
  };

  const handleMove = async (idx: number, dir: -1 | 1) => {
    if (!selectedNaskah) return;
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= currentParts.length) return;
    const copy = [...currentParts];
    const [moved] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, moved);
    await onReorderParts(
      selectedNaskah.id,
      copy.map((p) => p.idPart)
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1F2937]">
            Manajemen Part
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Kelola bagian naskah (Part 1, Part 2, dst.) yang terhubung dengan satu ID Judul utama.
          </p>
        </div>

        {selectedNaskah && (
          <button
            type="button"
            onClick={startCreate}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Part</span>
          </button>
        )}
      </div>

      {/* Parent Naskah Selector */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <label
          htmlFor="select-parent-naskah"
          className="mb-1.5 block text-sm font-medium text-[#1F2937]"
        >
          Pilih Judul Naskah Utama
        </label>
        <select
          id="select-parent-naskah"
          value={selectedNaskahId}
          onChange={(e) => {
            setSelectedNaskahId(e.target.value);
            setShowForm(false);
            resetForm();
          }}
          className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-[#1F2937] outline-none focus:border-[#2563EB]"
        >
          {naskahList.length === 0 ? (
            <option value="">Belum ada naskah tersimpan</option>
          ) : (
            naskahList.map((n) => (
              <option key={n.id} value={n.id}>
                {n.judul} ({n.modePart})
              </option>
            ))
          )}
        </select>
      </div>

      {/* Add / Edit Part Modal-like Inline Card */}
      {showForm && selectedNaskah && (
        <form
          onSubmit={handleSavePart}
          className="space-y-4 rounded-xl border border-blue-200 bg-white p-5"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-base font-semibold text-[#172554]">
              {editingPartId ? 'Edit Part' : 'Tambah Part Baru'} — {selectedNaskah.judul}
            </h2>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="text-xs font-medium text-slate-500 hover:text-[#1F2937]"
            >
              Tutup
            </button>
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-[#1F2937]">
                Judul Part <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                value={judulPart}
                onChange={(e) => setJudulPart(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#2563EB]"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-[#1F2937]">
                Subjudul Part (Opsional)
              </label>
              <input
                type="text"
                value={subjudulPart}
                onChange={(e) => setSubjudulPart(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-[#1F2937]">
              Deskripsi Part (Opsional)
            </label>
            <textarea
              rows={2}
              value={deskripsiPart}
              onChange={(e) => setDeskripsiPart(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#2563EB]"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-[#1F2937]">
                Isi Teks Part
              </label>
              <textarea
                rows={4}
                value={isiTeks}
                onChange={(e) => setIsiTeks(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#2563EB]"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-[#1F2937]">
                Naskah Part
              </label>
              <textarea
                rows={4}
                value={naskah}
                onChange={(e) => setNaskah(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-[#1F2937] hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Part'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Parts List */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {!selectedNaskah ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            Buat naskah terlebih dahulu untuk mengelola Part.
          </div>
        ) : currentParts.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <Layers className="mx-auto h-10 w-10 text-slate-300" />
            <h3 className="mt-3 text-sm font-semibold text-[#1F2937]">
              Belum ada Part pada &ldquo;{selectedNaskah.judul}&rdquo;
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Tambahkan Part untuk membagi naskah menjadi beberapa bagian berurutan.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {currentParts.map((part, idx) => (
              <div
                key={part.idPart}
                className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-start"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-[#2563EB] tabular-nums">
                      Part {part.nomorPart || idx + 1}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{part.idPart}</span>
                  </div>
                  <h3 className="text-base font-semibold text-[#1F2937]">
                    {part.judulPart}
                  </h3>
                  <pre className="whitespace-pre-wrap rounded-lg bg-[#F5F7FA] p-3 font-sans text-xs leading-relaxed text-slate-700">
                    {generatePartFinalText(part, idx + 1)}
                  </pre>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMove(idx, -1)}
                    title="Naikkan urutan"
                    className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === currentParts.length - 1}
                    onClick={() => handleMove(idx, 1)}
                    title="Turunkan urutan"
                    className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => startEdit(part)}
                    title="Edit Part"
                    className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:text-[#2563EB]"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePartRequest(part)}
                    title="Hapus Part"
                    className="rounded-lg border border-red-200 bg-red-50 p-2 text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
