import {
  CheckCircle2,
  Clock,
  FileCheck2,
  FileText,
  Layers,
  Plus,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import React from 'react';
import {
  formatShortDate,
  generateCaption,
  getStatusRowClasses,
  getStatusSelectClasses,
  NaskahItem,
  NaskahStatus,
  PartItem,
} from '../shared/textEngine';

interface DashboardViewProps {
  naskahList: NaskahItem[];
  partsList: PartItem[];
  databaseLabel: string;
  onNavigateAdd: () => void;
  onNavigateList: () => void;
  onSelectDetail: (id: string) => void;
  onChangeStatus: (id: string, status: NaskahStatus) => void;
  onDeleteRequest: (item: NaskahItem) => void;
  onCopy: (text: string, label: string) => void;
  updatingStatusId: string | null;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  naskahList,
  partsList,
  databaseLabel,
  onNavigateAdd,
  onNavigateList,
  onSelectDetail,
  onChangeStatus,
  onDeleteRequest,
  onCopy,
  updatingStatusId,
}) => {
  const totalJudul = naskahList.length;
  const totalNaskah = naskahList.filter((n) => n.naskah.trim().length > 0 || n.modePart === 'Menggunakan Part').length;
  const totalSudahDibuat = naskahList.filter((n) => n.status === 'Sudah Dibuat').length;
  const totalSudahUpload = naskahList.filter((n) => n.status === 'Sudah Upload').length;
  const totalBelumDibuat = naskahList.filter((n) => n.status === 'Belum Dibuat').length;
  const totalPart = partsList.length;

  const stats = [
    {
      label: 'Total Judul',
      value: totalJudul,
      icon: FileText,
      accent: 'text-[#2563EB] bg-blue-50',
    },
    {
      label: 'Total Naskah',
      value: totalNaskah,
      icon: FileCheck2,
      accent: 'text-[#172554] bg-slate-100',
    },
    {
      label: 'Total Sudah Dibuat',
      value: totalSudahDibuat,
      icon: CheckCircle2,
      accent: 'text-emerald-800 bg-[#D9EAD3]',
    },
    {
      label: 'Total Sudah Upload',
      value: totalSudahUpload,
      icon: UploadCloud,
      accent: 'text-[#14230e] bg-[#93C47D]',
    },
    {
      label: 'Total Belum Dibuat',
      value: totalBelumDibuat,
      icon: Clock,
      accent: 'text-slate-700 bg-slate-100',
    },
    {
      label: 'Total Part',
      value: totalPart,
      icon: Layers,
      accent: 'text-indigo-700 bg-indigo-50',
    },
  ];

  const recentItems = [...naskahList]
    .sort((a, b) => {
      const da = new Date(a.tanggalDiperbarui || a.tanggalDibuat).getTime() || 0;
      const db = new Date(b.tanggalDiperbarui || b.tanggalDibuat).getTime() || 0;
      return db - da;
    })
    .slice(0, 8);

  const partCountByNaskah = new Map<string, number>();
  partsList.forEach((p) => {
    partCountByNaskah.set(p.idNaskah, (partCountByNaskah.get(p.idNaskah) ?? 0) + 1);
  });

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
            Ringkasan Manajemen Naskah
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Database aktif: <span className="font-medium text-[#0F172A]">{databaseLabel || 'Firebase Firestore (Real-Time)'}</span>
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onNavigateList}
            className="whitespace-nowrap shrink-0 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-[#1F2937] transition-colors hover:bg-slate-50"
          >
            Lihat Semua Naskah
          </button>
          <button
            type="button"
            onClick={onNavigateAdd}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Naskah</span>
          </button>
        </div>
      </div>

      {/* 6 Summary Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              key={stat.label}
              className="rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">
                  {stat.label}
                </span>
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-lg ${stat.accent}`}
                >
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 text-2xl font-bold tracking-tight text-[#1F2937] tabular-nums">
                {stat.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Recent Manuscripts Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-[#1F2937]">
              Naskah Terbaru
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Klik judul untuk membuka detail, atau ubah status langsung pada tabel.
            </p>
          </div>
          {naskahList.length > 0 && (
            <button
              type="button"
              onClick={onNavigateList}
              className="whitespace-nowrap shrink-0 text-xs font-semibold text-[#2563EB] hover:underline"
            >
              Kelola Daftar Lengkap
            </button>
          )}
        </div>

        {recentItems.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <FileText className="mx-auto h-10 w-10 text-slate-300" />
            <h3 className="mt-3 text-sm font-semibold text-[#0F172A]">
              Belum ada data naskah
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Mulai tambahkan judul dan naskah pertama Anda ke Firebase Firestore.
            </p>
            <button
              type="button"
              onClick={onNavigateAdd}
              className="mt-4 inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Naskah Pertama</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3.5 tabular-nums">No</th>
                  <th className="px-4 py-3.5">Judul</th>
                  <th className="px-4 py-3.5">Subjudul</th>
                  <th className="min-w-[220px] px-4 py-3.5">Caption</th>
                  <th className="px-4 py-3.5 tabular-nums">Part</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5">Diperbarui</th>
                  <th className="px-4 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {recentItems.map((item, idx) => {
                  const pCount = partCountByNaskah.get(item.id) ?? 0;
                  const captionText = item.caption || generateCaption(item);
                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors ${getStatusRowClasses(item.status)}`}
                    >
                      <td className="px-4 py-3.5 font-mono text-xs tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="px-4 py-3.5 font-medium">
                        <button
                          type="button"
                          onClick={() => onSelectDetail(item.id)}
                          className="text-left font-semibold text-[#172554] hover:text-[#2563EB] hover:underline"
                        >
                          {item.judul}
                        </button>
                      </td>
                      <td className="max-w-[200px] truncate px-4 py-3.5 text-slate-700">
                        {item.subjudul || '-'}
                      </td>
                      <td className="max-w-[260px] px-4 py-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <span className="line-clamp-2 whitespace-pre-line text-xs leading-relaxed text-slate-800">
                            {captionText || '-'}
                          </span>
                          {captionText && (
                            <button
                              type="button"
                              onClick={() => onCopy(captionText, 'Caption')}
                              className="shrink-0 rounded border border-slate-300/80 bg-white/85 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:border-[#2563EB] hover:text-[#2563EB]"
                            >
                              Salin
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs tabular-nums">
                        {item.modePart === 'Menggunakan Part'
                          ? `${pCount} Part`
                          : 'Tanpa Part'}
                      </td>
                      <td className="px-4 py-3.5">
                        <select
                          aria-label={`Status ${item.judul}`}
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
                        {formatShortDate(item.tanggalDiperbarui || item.tanggalDibuat)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteRequest(item)}
                          title="Hapus Naskah"
                          className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Hapus</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
