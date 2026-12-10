import {
  ArrowUpDown,
  Copy,
  Edit3,
  Eye,
  FileText,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  formatShortDate,
  generateCaption,
  generateFinalText,
  getStatusRowClasses,
  getStatusSelectClasses,
  NaskahItem,
  NaskahStatus,
  PartItem,
} from '../shared/textEngine';

interface DaftarNaskahViewProps {
  naskahList: NaskahItem[];
  partsList: PartItem[];
  onAddNew: () => void;
  onViewDetail: (id: string) => void;
  onViewFinal: (id: string) => void;
  onEdit: (id: string) => void;
  onDeleteRequest: (item: NaskahItem) => void;
  onChangeStatus: (id: string, status: NaskahStatus) => void;
  onCopyFinalText: (text: string, label: string) => void;
  updatingStatusId: string | null;
}

type SortKey = 'tanggal_desc' | 'tanggal_asc' | 'judul_asc' | 'judul_desc';

export const DaftarNaskahView: React.FC<DaftarNaskahViewProps> = ({
  naskahList,
  partsList,
  onAddNew,
  onViewDetail,
  onViewFinal,
  onEdit,
  onDeleteRequest,
  onChangeStatus,
  onCopyFinalText,
  updatingStatusId,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Semua' | NaskahStatus>('Semua');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('tanggal_desc');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const partsByNaskah = useMemo(() => {
    const map = new Map<string, PartItem[]>();
    partsList.forEach((p) => {
      const list = map.get(p.idNaskah) ?? [];
      list.push(p);
      map.set(p.idNaskah, list);
    });
    return map;
  }, [partsList]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return naskahList
      .filter((item) => {
        if (q && !item.judul.toLowerCase().includes(q) && !item.subjudul.toLowerCase().includes(q)) {
          return false;
        }
        if (statusFilter !== 'Semua' && item.status !== statusFilter) {
          return false;
        }
        if (dateFrom) {
          const itemTime = new Date(item.tanggalDibuat).getTime();
          const fromTime = new Date(`${dateFrom}T00:00:00`).getTime();
          if (!Number.isNaN(itemTime) && itemTime < fromTime) return false;
        }
        if (dateTo) {
          const itemTime = new Date(item.tanggalDibuat).getTime();
          const toTime = new Date(`${dateTo}T23:59:59`).getTime();
          if (!Number.isNaN(itemTime) && itemTime > toTime) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'judul_asc') return a.judul.localeCompare(b.judul, 'id');
        if (sortBy === 'judul_desc') return b.judul.localeCompare(a.judul, 'id');
        const da = new Date(a.tanggalDibuat).getTime() || 0;
        const db = new Date(b.tanggalDibuat).getTime() || 0;
        return sortBy === 'tanggal_asc' ? da - db : db - da;
      });
  }, [naskahList, search, statusFilter, dateFrom, dateTo, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginated = filtered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  const toggleJudulSort = () => {
    setSortBy((prev) => (prev === 'judul_asc' ? 'judul_desc' : 'judul_asc'));
  };

  const toggleTanggalSort = () => {
    setSortBy((prev) => (prev === 'tanggal_desc' ? 'tanggal_asc' : 'tanggal_desc'));
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1F2937]">
            Daftar Naskah
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Menampilkan <span className="font-semibold tabular-nums">{filtered.length}</span> dari{' '}
            <span className="font-semibold tabular-nums">{naskahList.length}</span> naskah tersimpan.
          </p>
        </div>
        <button
          type="button"
          onClick={onAddNew}
          className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          <span>Tambah Naskah</span>
        </button>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-12">
        <div className="relative md:col-span-4">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Cari judul atau subjudul..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-[#1F2937] outline-none focus:border-[#2563EB]"
          />
        </div>

        <div className="md:col-span-3">
          <select
            aria-label="Filter status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'Semua' | NaskahStatus);
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#1F2937] outline-none focus:border-[#2563EB]"
          >
            <option value="Semua">Semua Status</option>
            <option value="Belum Dibuat">Belum Dibuat</option>
            <option value="Sudah Dibuat">Sudah Dibuat</option>
            <option value="Sudah Upload">Sudah Upload</option>
          </select>
        </div>

        <div className="flex items-center gap-2 md:col-span-3">
          <input
            type="date"
            aria-label="Dari tanggal"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-[#1F2937] outline-none focus:border-[#2563EB]"
          />
          <span className="text-xs text-slate-400">-</span>
          <input
            type="date"
            aria-label="Sampai tanggal"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-[#1F2937] outline-none focus:border-[#2563EB]"
          />
        </div>

        <div className="md:col-span-2">
          <select
            aria-label="Urutkan"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#1F2937] outline-none focus:border-[#2563EB]"
          >
            <option value="tanggal_desc">Terbaru</option>
            <option value="tanggal_asc">Terlama</option>
            <option value="judul_asc">Judul A–Z</option>
            <option value="judul_desc">Judul Z–A</option>
          </select>
        </div>
      </div>

      {/* Color Legend (clean unboxed text with swatches) */}
      <div className="flex flex-wrap items-center gap-5 text-xs text-slate-600">
        <span className="font-medium text-[#1F2937]">Keterangan warna baris:</span>
        <span className="inline-flex items-center gap-2">
          <span className="h-3.5 w-3.5 rounded border border-slate-300 bg-white" />
          Belum Dibuat
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-3.5 w-3.5 rounded border border-[#7cb06c] bg-[#D9EAD3]" />
          Sudah Dibuat
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-3.5 w-3.5 rounded border border-[#4f7e3b] bg-[#93C47D]" />
          Sudah Upload
        </span>
      </div>

      {/* Data Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {paginated.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <FileText className="mx-auto h-10 w-10 text-slate-300" />
            <h3 className="mt-3 text-sm font-semibold text-[#1F2937]">
              Tidak ada naskah yang sesuai
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Coba ubah filter pencarian atau tambahkan naskah baru.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="w-12 px-4 py-3.5 tabular-nums">No</th>
                  <th className="min-w-[180px] px-4 py-3.5">
                    <button
                      type="button"
                      onClick={toggleJudulSort}
                      className="inline-flex items-center gap-1.5 font-semibold text-slate-700 hover:text-[#2563EB]"
                    >
                      <span>Judul</span>
                      <ArrowUpDown className="h-3.5 w-3.5" />
                    </button>
                  </th>
                  <th className="min-w-[160px] px-4 py-3.5">Subjudul</th>
                  <th className="min-w-[240px] px-4 py-3.5">Caption</th>
                  <th className="px-4 py-3.5 tabular-nums">Part</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5">
                    <button
                      type="button"
                      onClick={toggleTanggalSort}
                      className="inline-flex items-center gap-1.5 font-semibold text-slate-700 hover:text-[#2563EB]"
                    >
                      <span>Tanggal Dibuat</span>
                      <ArrowUpDown className="h-3.5 w-3.5" />
                    </button>
                  </th>
                  <th className="px-4 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {paginated.map((item, idx) => {
                  const rowNum = (currentPage - 1) * pageSize + idx + 1;
                  const relatedParts = partsByNaskah.get(item.id) ?? [];
                  const fullText =
                    item.finalTeks || generateFinalText(item, relatedParts);
                  const captionText = item.caption || generateCaption(item);

                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors ${getStatusRowClasses(item.status)}`}
                    >
                      <td className="px-4 py-3.5 font-mono text-xs tabular-nums">
                        {rowNum}
                      </td>
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => onViewDetail(item.id)}
                          className="text-left font-semibold leading-snug text-[#172554] hover:text-[#2563EB] hover:underline"
                        >
                          {item.judul}
                        </button>
                      </td>
                      <td className="max-w-[200px] px-4 py-3.5 text-sm leading-relaxed text-slate-700">
                        <span className="line-clamp-2">{item.subjudul || '-'}</span>
                      </td>
                      <td className="max-w-[280px] px-4 py-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <p className="line-clamp-2 whitespace-pre-line text-xs leading-relaxed text-slate-800">
                            {captionText || '-'}
                          </p>
                          {captionText && (
                            <button
                              type="button"
                              onClick={() => onCopyFinalText(captionText, 'Caption')}
                              title="Salin Caption"
                              className="shrink-0 rounded border border-slate-300/80 bg-white/85 px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-[#2563EB] hover:text-[#2563EB]"
                            >
                              Salin
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-xs tabular-nums">
                        {item.modePart === 'Menggunakan Part'
                          ? `${relatedParts.length} Part`
                          : 'Tanpa Part'}
                      </td>
                      <td className="px-4 py-3.5">
                        <select
                          aria-label={`Ubah status ${item.judul}`}
                          value={item.status}
                          disabled={updatingStatusId === item.id}
                          onChange={(e) =>
                            onChangeStatus(item.id, e.target.value as NaskahStatus)
                          }
                          className={`rounded-md border px-2.5 py-1.5 text-xs outline-none transition-colors focus:border-[#2563EB] ${getStatusSelectClasses(
                            item.status
                          )}`}
                        >
                          <option value="Belum Dibuat">Belum Dibuat</option>
                          <option value="Sudah Dibuat">Sudah Dibuat</option>
                          <option value="Sudah Upload">Sudah Upload</option>
                        </select>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-xs tabular-nums">
                        {formatShortDate(item.tanggalDibuat)}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onViewDetail(item.id)}
                            title="Lihat Detail"
                            className="rounded-md p-1.5 text-slate-700 transition-colors hover:bg-black/5 hover:text-[#2563EB]"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onViewFinal(item.id)}
                            title="Lihat Final Seluruh Teks"
                            className="rounded-md p-1.5 text-slate-700 transition-colors hover:bg-black/5 hover:text-[#2563EB]"
                          >
                            <FileText className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onCopyFinalText(fullText, 'Final Seluruh Teks')
                            }
                            title="Salin Seluruh Teks"
                            className="rounded-md p-1.5 text-slate-700 transition-colors hover:bg-black/5 hover:text-[#2563EB]"
                          >
                            <Copy className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEdit(item.id)}
                            title="Edit Naskah"
                            className="rounded-md p-1.5 text-slate-700 transition-colors hover:bg-black/5 hover:text-[#2563EB]"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteRequest(item)}
                            title="Hapus Naskah"
                            aria-label={`Hapus ${item.judul}`}
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs font-medium text-red-700 transition-colors hover:bg-red-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span className="tabular-nums">
              Halaman {currentPage} dari {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-[#1F2937] hover:bg-slate-50 disabled:opacity-50"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-[#1F2937] hover:bg-slate-50 disabled:opacity-50"
              >
                Berikutnya
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
