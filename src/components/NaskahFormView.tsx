import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  Download,
  Edit3,
  Layers,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  countWordsAndChars,
  formatIndonesianDate,
  generateCaption,
  generateFinalText,
  generatePartFinalText,
  getCombinedIsiTeks,
  getCombinedNaskah,
  ModePart,
  NaskahItem,
  NaskahStatus,
  PartItem,
  sanitizeFilename,
} from '../shared/textEngine';
import { SaveNaskahPayload, SavePartPayload } from '../lib/firestoreService';

interface NaskahFormViewProps {
  existingNaskah: NaskahItem | null;
  parts: PartItem[];
  defaultIsiTeks: string;
  autosaveEnabled: boolean;
  autosaveIntervalMs: number;
  onSaveNaskah: (payload: SaveNaskahPayload, silent?: boolean) => Promise<NaskahItem | null>;
  onDeleteNaskahRequest?: (item: NaskahItem) => void;
  onSavePart: (payload: SavePartPayload) => Promise<PartItem | null>;
  onDeletePartRequest: (part: PartItem) => void;
  onReorderParts: (naskahId: string, orderedPartIds: string[]) => Promise<void>;
  onCancel: () => void;
  onCopy: (text: string, label: string) => void;
}

interface PartDraft {
  idPart?: string;
  judulPart: string;
  subjudulPart: string;
  deskripsiPart: string;
  isiTeks: string;
  naskah: string;
}

export const NaskahFormView: React.FC<NaskahFormViewProps> = ({
  existingNaskah,
  parts,
  defaultIsiTeks,
  autosaveEnabled,
  autosaveIntervalMs,
  onSaveNaskah,
  onDeleteNaskahRequest,
  onSavePart,
  onDeletePartRequest,
  onReorderParts,
  onCancel,
  onCopy,
}) => {
  const [naskahId, setNaskahId] = useState<string>(existingNaskah?.id ?? '');
  const [judul, setJudul] = useState(existingNaskah?.judul ?? '');
  const [subjudul, setSubjudul] = useState(existingNaskah?.subjudul ?? '');
  const [deskripsi, setDeskripsi] = useState(existingNaskah?.deskripsi ?? '');
  const [isiTeks, setIsiTeks] = useState(
    existingNaskah ? existingNaskah.isiTeks : defaultIsiTeks
  );
  const [naskahBody, setNaskahBody] = useState(existingNaskah?.naskah ?? '');
  const [modePart, setModePart] = useState<ModePart>(
    existingNaskah?.modePart ?? 'Tanpa Part'
  );
  const [status, setStatus] = useState<NaskahStatus>(
    existingNaskah?.status ?? 'Belum Dibuat'
  );
  const [lastUpdated, setLastUpdated] = useState(
    existingNaskah?.tanggalDiperbarui ?? ''
  );

  const [saving, setSaving] = useState(false);
  const [autosaveState, setAutosaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [formError, setFormError] = useState<string | null>(null);

  // Part Editor state
  const [editingPart, setEditingPart] = useState<PartDraft | null>(null);
  const [savingPart, setSavingPart] = useState(false);
  const [partError, setPartError] = useState<string | null>(null);

  // Sync when switching between existing records
  useEffect(() => {
    setNaskahId(existingNaskah?.id ?? '');
    setJudul(existingNaskah?.judul ?? '');
    setSubjudul(existingNaskah?.subjudul ?? '');
    setDeskripsi(existingNaskah?.deskripsi ?? '');
    setIsiTeks(existingNaskah ? existingNaskah.isiTeks : defaultIsiTeks);
    setNaskahBody(existingNaskah?.naskah ?? '');
    setModePart(existingNaskah?.modePart ?? 'Tanpa Part');
    setStatus(existingNaskah?.status ?? 'Belum Dibuat');
    setLastUpdated(existingNaskah?.tanggalDiperbarui ?? '');
    setEditingPart(null);
    setFormError(null);
    setAutosaveState('idle');
  }, [existingNaskah?.id]);

  const sortedParts = useMemo(
    () =>
      parts
        .filter((p) => naskahId && p.idNaskah === naskahId)
        .sort((a, b) => a.urutan - b.urutan),
    [parts, naskahId]
  );

  // Live automated merged text preview
  const liveNaskahObj: Partial<NaskahItem> = {
    id: naskahId,
    judul,
    subjudul,
    deskripsi,
    isiTeks,
    naskah: naskahBody,
    modePart,
    status,
  };

  const liveCaption = useMemo(
    () => generateCaption({ judul, subjudul, deskripsi }),
    [judul, subjudul, deskripsi]
  );

  const liveFinalTeks = useMemo(
    () => generateFinalText(liveNaskahObj, sortedParts),
    [judul, subjudul, deskripsi, isiTeks, naskahBody, modePart, sortedParts]
  );

  const combinedIsi = useMemo(
    () => getCombinedIsiTeks(liveNaskahObj, sortedParts),
    [isiTeks, modePart, sortedParts]
  );

  const combinedNaskah = useMemo(
    () => getCombinedNaskah(liveNaskahObj, sortedParts),
    [naskahBody, modePart, sortedParts]
  );

  const isiStats = countWordsAndChars(isiTeks);
  const naskahStats = countWordsAndChars(naskahBody);
  const finalStats = countWordsAndChars(liveFinalTeks);

  // Safe debounced autosave (only when editing an already-saved Naskah with valid judul)
  const lastSavedSignatureRef = useRef<string>(
    JSON.stringify({
      judul: existingNaskah?.judul ?? '',
      subjudul: existingNaskah?.subjudul ?? '',
      deskripsi: existingNaskah?.deskripsi ?? '',
      isiTeks: existingNaskah?.isiTeks ?? '',
      naskah: existingNaskah?.naskah ?? '',
      modePart: existingNaskah?.modePart ?? 'Tanpa Part',
      status: existingNaskah?.status ?? 'Belum Dibuat',
    })
  );
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (!autosaveEnabled || !naskahId || !judul.trim()) return;

    const currentSignature = JSON.stringify({
      judul,
      subjudul,
      deskripsi,
      isiTeks,
      naskah: naskahBody,
      modePart,
      status,
    });

    if (currentSignature === lastSavedSignatureRef.current) return;

    const timer = window.setTimeout(async () => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setAutosaveState('saving');
      try {
        const saved = await onSaveNaskah(
          {
            id: naskahId,
            judul: judul.trim(),
            subjudul,
            deskripsi,
            isiTeks,
            naskah: naskahBody,
            modePart,
            status,
          },
          true
        );
        if (saved) {
          lastSavedSignatureRef.current = currentSignature;
          setLastUpdated(saved.tanggalDiperbarui);
          setAutosaveState('saved');
        } else {
          setAutosaveState('error');
        }
      } catch {
        setAutosaveState('error');
      } finally {
        inFlightRef.current = false;
      }
    }, Math.max(1500, autosaveIntervalMs));

    return () => window.clearTimeout(timer);
  }, [
    autosaveEnabled,
    autosaveIntervalMs,
    naskahId,
    judul,
    subjudul,
    deskripsi,
    isiTeks,
    naskahBody,
    modePart,
    status,
    onSaveNaskah,
  ]);

  const handleManualSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setFormError(null);
    if (!judul.trim()) {
      setFormError('Judul wajib diisi sebelum menyimpan naskah.');
      return;
    }
    if (inFlightRef.current || saving) return;

    inFlightRef.current = true;
    setSaving(true);
    try {
      const saved = await onSaveNaskah(
        {
          id: naskahId || undefined,
          judul: judul.trim(),
          subjudul,
          deskripsi,
          isiTeks,
          naskah: naskahBody,
          modePart,
          status,
        },
        false
      );
      if (saved) {
        setNaskahId(saved.id);
        setLastUpdated(saved.tanggalDiperbarui);
        lastSavedSignatureRef.current = JSON.stringify({
          judul: saved.judul,
          subjudul: saved.subjudul,
          deskripsi: saved.deskripsi,
          isiTeks: saved.isiTeks,
          naskah: saved.naskah,
          modePart: saved.modePart,
          status: saved.status,
        });
        setAutosaveState('saved');
      }
    } catch (err: any) {
      setFormError(err.message || 'Gagal menyimpan data naskah.');
    } finally {
      setSaving(false);
      inFlightRef.current = false;
    }
  };

  const handleOpenAddPart = async () => {
    setPartError(null);
    if (!judul.trim()) {
      setFormError('Isi Judul utama terlebih dahulu sebelum menambahkan Part.');
      return;
    }

    // Ensure parent Naskah exists in Firestore before adding Part
    if (!naskahId) {
      setSaving(true);
      try {
        const saved = await onSaveNaskah(
          {
            judul: judul.trim(),
            subjudul,
            deskripsi,
            isiTeks,
            naskah: naskahBody,
            modePart: 'Menggunakan Part',
            status,
          },
          true
        );
        if (!saved) return;
        setNaskahId(saved.id);
        setLastUpdated(saved.tanggalDiperbarui);
      } finally {
        setSaving(false);
      }
    }

    setEditingPart({
      judulPart: '',
      subjudulPart: '',
      deskripsiPart: '',
      isiTeks: defaultIsiTeks,
      naskah: '',
    });
  };

  const handleSavePartDraft = async () => {
    if (!editingPart) return;
    setPartError(null);
    if (!editingPart.judulPart.trim()) {
      setPartError('Judul Part wajib diisi.');
      return;
    }
    if (!naskahId) {
      setPartError('Simpan Naskah utama terlebih dahulu.');
      return;
    }

    setSavingPart(true);
    try {
      const saved = await onSavePart({
        idPart: editingPart.idPart,
        idNaskah: naskahId,
        judulPart: editingPart.judulPart.trim(),
        subjudulPart: editingPart.subjudulPart,
        deskripsiPart: editingPart.deskripsiPart,
        isiTeks: editingPart.isiTeks,
        naskah: editingPart.naskah,
      });
      if (saved) {
        setEditingPart(null);
      }
    } catch (err: any) {
      setPartError(err.message || 'Gagal menyimpan Part.');
    } finally {
      setSavingPart(false);
    }
  };

  const handleMovePart = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= sortedParts.length || !naskahId) return;
    const reordered = [...sortedParts];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    await onReorderParts(
      naskahId,
      reordered.map((p) => p.idPart)
    );
  };

  const handleDownloadTxt = () => {
    const blob = new Blob([liveFinalTeks], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeFilename(judul)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-[#1F2937] hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Kembali</span>
          </button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#1F2937]">
              {naskahId ? 'Edit Naskah' : 'Tambah Naskah Baru'}
            </h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              {naskahId && (
                <>
                  <span className="font-mono">{naskahId}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {lastUpdated ? (
                <span>Terakhir diperbarui {formatIndonesianDate(lastUpdated)}</span>
              ) : (
                <span>Belum disimpan ke Firebase</span>
              )}
              {autosaveState === 'saving' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-[#2563EB]">Menyimpan otomatis...</span>
                </>
              )}
              {autosaveState === 'saved' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                    <Check className="h-3 w-3" /> Tersimpan otomatis
                  </span>
                </>
              )}
              {autosaveState === 'error' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-red-600">Autosave gagal</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {existingNaskah && onDeleteNaskahRequest && (
            <button
              type="button"
              onClick={() => onDeleteNaskahRequest(existingNaskah)}
              className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100"
            >
              <Trash2 className="h-4 w-4" />
              <span>Hapus Naskah</span>
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => handleManualSave()}
            className="inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan ke Firebase'}</span>
          </button>
        </div>
      </div>

      {formError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {formError}
        </div>
      )}

      {/* Main Split: Form Editor & Live Final Preview */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Form + Part Manager */}
        <div className="space-y-6 xl:col-span-7">
          <form
            onSubmit={handleManualSave}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
          >
            <h2 className="border-b border-slate-100 pb-3 text-base font-semibold text-[#1F2937]">
              A. Informasi Utama
            </h2>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="naskah-judul"
                  className="mb-1.5 block text-sm font-medium text-[#1F2937]"
                >
                  Judul <span className="text-red-600">*</span>
                </label>
                <input
                  id="naskah-judul"
                  type="text"
                  required
                  value={judul}
                  onChange={(e) => setJudul(e.target.value)}
                  placeholder="Contoh: Teror di Rumah Tua"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-[#1F2937] outline-none focus:border-[#2563EB]"
                />
              </div>

              <div>
                <label
                  htmlFor="naskah-status"
                  className="mb-1.5 block text-sm font-medium text-[#1F2937]"
                >
                  Status Pengerjaan
                </label>
                <select
                  id="naskah-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as NaskahStatus)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#1F2937] outline-none focus:border-[#2563EB]"
                >
                  <option value="Belum Dibuat">Belum Dibuat</option>
                  <option value="Sudah Dibuat">Sudah Dibuat</option>
                  <option value="Sudah Upload">Sudah Upload</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="naskah-subjudul"
                className="mb-1.5 block text-sm font-medium text-[#1F2937]"
              >
                Subjudul <span className="text-xs font-normal text-slate-400">(Opsional)</span>
              </label>
              <input
                id="naskah-subjudul"
                type="text"
                value={subjudul}
                onChange={(e) => setSubjudul(e.target.value)}
                placeholder="Contoh: Misteri yang Terjadi pada Tengah Malam"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-[#1F2937] outline-none focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label
                htmlFor="naskah-deskripsi"
                className="mb-1.5 block text-sm font-medium text-[#1F2937]"
              >
                Deskripsi <span className="text-xs font-normal text-slate-400">(Opsional)</span>
              </label>
              <textarea
                id="naskah-deskripsi"
                rows={2}
                value={deskripsi}
                onChange={(e) => setDeskripsi(e.target.value)}
                placeholder="Ringkasan atau catatan konten..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-[#1F2937] outline-none focus:border-[#2563EB]"
              />
            </div>

            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="naskah-isi-teks"
                  className="text-sm font-medium text-[#1F2937]"
                >
                  Isi Teks
                </label>
                <div className="flex items-center gap-3">
                  {defaultIsiTeks && (
                    <button
                      type="button"
                      onClick={() => setIsiTeks(defaultIsiTeks)}
                      className="text-xs font-semibold text-[#2563EB] hover:underline"
                    >
                      Terapkan Default
                    </button>
                  )}
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {isiStats.words} kata · {isiStats.chars} karakter
                  </span>
                </div>
              </div>
              <textarea
                id="naskah-isi-teks"
                rows={4}
                value={isiTeks}
                onChange={(e) => setIsiTeks(e.target.value)}
                placeholder="Masukkan isi teks pembuka atau pengantar..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm leading-relaxed text-[#1F2937] outline-none focus:border-[#2563EB]"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="naskah-body"
                  className="text-sm font-medium text-[#1F2937]"
                >
                  Naskah
                </label>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {naskahStats.words} kata · {naskahStats.chars} karakter
                </span>
              </div>
              <textarea
                id="naskah-body"
                rows={6}
                value={naskahBody}
                onChange={(e) => setNaskahBody(e.target.value)}
                placeholder="Tulis naskah utama di sini..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm leading-relaxed text-[#1F2937] outline-none focus:border-[#2563EB]"
              />
            </div>
          </form>

          {/* B. Pengelolaan Part */}
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-3 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#2563EB]" />
                <h2 className="text-base font-semibold text-[#1F2937]">
                  B. Pengelolaan Part
                </h2>
              </div>

              <div className="inline-flex rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setModePart('Tanpa Part')}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    modePart === 'Tanpa Part'
                      ? 'bg-white text-[#172554] shadow-sm'
                      : 'text-slate-600 hover:text-[#1F2937]'
                  }`}
                >
                  Tanpa Part
                </button>
                <button
                  type="button"
                  onClick={() => setModePart('Menggunakan Part')}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    modePart === 'Menggunakan Part'
                      ? 'bg-white text-[#172554] shadow-sm'
                      : 'text-slate-600 hover:text-[#1F2937]'
                  }`}
                >
                  Menggunakan Part
                </button>
              </div>
            </div>

            {modePart === 'Tanpa Part' ? (
              <p className="text-sm text-slate-600">
                Naskah ini menggunakan format tunggal tanpa pembagian Part. Ubah ke{' '}
                <strong className="text-[#1F2937]">Menggunakan Part</strong> apabila Anda
                ingin memecah konten menjadi Part 1, Part 2, dan seterusnya.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-slate-600">
                    Semua Part terhubung ke ID Naskah utama dan otomatis digabung sesuai urutan.
                  </p>
                  <button
                    type="button"
                    onClick={handleOpenAddPart}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-[#172554] px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Tambah Part</span>
                  </button>
                </div>

                {/* Part Inline Editor Form */}
                {editingPart && (
                  <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/40 p-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-[#172554]">
                        {editingPart.idPart ? 'Edit Part' : 'Tambah Part Baru'}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setEditingPart(null)}
                        className="text-xs font-medium text-slate-500 hover:text-[#1F2937]"
                      >
                        Tutup
                      </button>
                    </div>

                    {partError && (
                      <p className="rounded bg-red-50 px-3 py-1.5 text-xs text-red-700">
                        {partError}
                      </p>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-[#1F2937]">
                          Judul Part <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="text"
                          value={editingPart.judulPart}
                          onChange={(e) =>
                            setEditingPart({ ...editingPart, judulPart: e.target.value })
                          }
                          placeholder="Contoh: Pintu Belakang Terkunci"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-[#2563EB]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-[#1F2937]">
                          Subjudul Part (Opsional)
                        </label>
                        <input
                          type="text"
                          value={editingPart.subjudulPart}
                          onChange={(e) =>
                            setEditingPart({
                              ...editingPart,
                              subjudulPart: e.target.value,
                            })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-[#2563EB]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#1F2937]">
                        Deskripsi Part (Opsional)
                      </label>
                      <textarea
                        rows={2}
                        value={editingPart.deskripsiPart}
                        onChange={(e) =>
                          setEditingPart({
                            ...editingPart,
                            deskripsiPart: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-[#2563EB]"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#1F2937]">
                        Isi Teks Part
                      </label>
                      <textarea
                        rows={3}
                        value={editingPart.isiTeks}
                        onChange={(e) =>
                          setEditingPart({ ...editingPart, isiTeks: e.target.value })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-[#2563EB]"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#1F2937]">
                        Naskah Part
                      </label>
                      <textarea
                        rows={4}
                        value={editingPart.naskah}
                        onChange={(e) =>
                          setEditingPart({ ...editingPart, naskah: e.target.value })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-[#2563EB]"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditingPart(null)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#1F2937] hover:bg-slate-50"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={savingPart}
                        onClick={handleSavePartDraft}
                        className="rounded-lg bg-[#2563EB] px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                      >
                        {savingPart ? 'Menyimpan Part...' : 'Simpan Part'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Existing Parts List */}
                {sortedParts.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
                    Belum ada Part. Klik <strong>Tambah Part</strong> untuk membuat Part 1.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                    {sortedParts.map((part, idx) => (
                      <div
                        key={part.idPart}
                        className="flex flex-col justify-between gap-3 p-3.5 sm:flex-row sm:items-start"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            <span className="font-semibold text-[#2563EB] tabular-nums">
                              Part {part.nomorPart || idx + 1}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate font-mono">{part.idPart}</span>
                          </div>
                          <h4 className="mt-0.5 text-sm font-semibold text-[#1F2937]">
                            {part.judulPart}
                          </h4>
                          <p className="mt-1 line-clamp-2 text-xs text-slate-600">
                            {part.naskah || part.isiTeks || generatePartFinalText(part, idx + 1)}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMovePart(idx, -1)}
                            title="Pindah ke atas"
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#1F2937] disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === sortedParts.length - 1}
                            onClick={() => handleMovePart(idx, 1)}
                            title="Pindah ke bawah"
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#1F2937] disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setEditingPart({
                                idPart: part.idPart,
                                judulPart: part.judulPart,
                                subjudulPart: part.subjudulPart,
                                deskripsiPart: part.deskripsiPart,
                                isiTeks: part.isiTeks,
                                naskah: part.naskah,
                              })
                            }
                            title="Edit Part"
                            className="rounded p-1.5 text-slate-600 hover:bg-slate-100 hover:text-[#2563EB]"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeletePartRequest(part)}
                            title="Hapus Part"
                            className="rounded p-1.5 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Live Caption & Final Seluruh Teks Preview */}
        <div className="xl:col-span-5">
          <div className="sticky top-6 space-y-4">
            {/* Live Caption Card */}
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div>
                  <h2 className="text-sm font-semibold text-[#1F2937]">
                    Caption Otomatis
                  </h2>
                  <p className="text-xs text-slate-500">
                    Diambil dari Judul, Subjudul, dan Deskripsi
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!liveCaption}
                  onClick={() => onCopy(liveCaption, 'Caption')}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-[#1F2937] hover:bg-slate-50 disabled:opacity-40"
                >
                  <Copy className="h-3 w-3" />
                  <span>Salin Caption</span>
                </button>
              </div>
              <pre className="max-h-44 overflow-y-auto whitespace-pre-wrap rounded-lg bg-[#F8FAFC] p-3.5 font-sans text-sm leading-[1.7] text-slate-800">
                {liveCaption || 'Caption akan terisi otomatis saat Anda menulis Judul, Subjudul, atau Deskripsi.'}
              </pre>
            </div>

            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-semibold text-[#1F2937]">
                    Preview Final Seluruh Teks
                  </h2>
                  <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                    {finalStats.words} kata · {finalStats.chars} karakter · {finalStats.lines} baris
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!liveFinalTeks}
                  onClick={() => onCopy(liveFinalTeks, 'Final Seluruh Teks')}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#172554] px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Salin Seluruh Teks</span>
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
                  disabled={!liveFinalTeks}
                  onClick={handleDownloadTxt}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Unduh TXT</span>
                </button>
              </div>

              <pre className="max-h-[520px] min-h-[260px] overflow-y-auto whitespace-pre-wrap rounded-lg bg-[#F8FAFC] p-4 font-sans text-[15px] leading-[1.75] text-slate-800">
                {liveFinalTeks ||
                  'Mulai ketik Judul, Isi Teks, atau Naskah untuk melihat hasil penggabungan otomatis di sini.'}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
