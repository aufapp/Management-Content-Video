import { BookOpen, Database, Layers, ShieldCheck, Sparkles } from 'lucide-react';
import React from 'react';
import { GoogleSignInButton } from './GoogleSignInButton';

interface LoginViewProps {
  loading: boolean;
  error: string | null;
  onGoogleLogin: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  loading,
  error,
  onGoogleLogin,
}) => {
  return (
    <div className="flex min-h-screen bg-[#F4F6F9] text-[#1E293B]">
      {/* Left editorial brand column */}
      <div className="hidden w-[430px] shrink-0 flex-col justify-between bg-[#172554] p-10 text-white lg:flex">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#2563EB] text-white">
              <BookOpen className="h-5 w-5" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight">
              NaskahStudio
            </span>
          </div>

          <h1 className="mt-12 text-3xl font-bold leading-tight tracking-tight text-white">
            Manajemen Naskah &amp; Konten Real-Time
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-blue-100/85">
            Kelola judul, subjudul, deskripsi, caption otomatis, isi teks, part
            multi-bagian, hingga dokumen final secara real-time dengan database{' '}
            <strong>Firebase Firestore</strong>.
          </p>
        </div>

        <div className="space-y-3 border-t border-white/15 pt-6 text-xs text-blue-100/80">
          <div className="flex items-center gap-2.5">
            <Database className="h-4 w-4 text-blue-300" />
            <span>Tersinkron otomatis &amp; real-time di Firebase Firestore</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Layers className="h-4 w-4 text-blue-300" />
            <span>Caption otomatis, manajemen Part, dan ekspor TXT instan</span>
          </div>
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 text-blue-300" />
            <span>Terproteksi per akun melalui Firebase Authentication</span>
          </div>
        </div>
      </div>

      {/* Right Google Sign-In panel */}
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8">
          <div className="mb-6 flex items-center gap-2.5 lg:hidden">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#172554] text-white">
              <BookOpen className="h-4 w-4" />
            </div>
            <span className="font-display text-base font-bold text-[#172554]">
              NaskahStudio
            </span>
          </div>

          <div className="mb-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#2563EB]">
              Akses Workspace
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#0F172A]">
              Masuk ke Dashboard
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Masuk dengan akun Google Anda untuk mengakses seluruh naskah, Part,
              dan pengaturan yang tersimpan di Firebase Firestore.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          <div className="space-y-4">
            <GoogleSignInButton
              onClick={onGoogleLogin}
              loading={loading}
              label="Masuk dengan Google"
              className="w-full justify-center py-3 text-sm"
            />

            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 text-xs leading-relaxed text-slate-600">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-[#0F172A]">
                <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />
                <span>Cara Mulai Cepat</span>
              </div>
              <ol className="list-decimal space-y-1 pl-4">
                <li>Klik tombol <strong>Masuk dengan Google</strong> di atas.</li>
                <li>Buat naskah baru di menu <strong>Tambah Naskah</strong> atau atur template di <strong>Isi Teks</strong>.</li>
                <li>Caption &amp; Final Seluruh Teks tergabung otomatis setiap kali Anda mengetik.</li>
              </ol>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
