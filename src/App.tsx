import { User } from 'firebase/auth';
import {
  BookOpen,
  FileEdit,
  FilePlus2,
  FileText,
  Layers,
  LayoutDashboard,
  List,
  LogOut,
  Menu,
  Settings,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { ConfirmModal } from './components/ConfirmModal';
import { DaftarNaskahView } from './components/DaftarNaskahView';
import { DashboardView } from './components/DashboardView';
import { DetailNaskahView } from './components/DetailNaskahView';
import { FinalTextView } from './components/FinalTextView';
import { IsiTeksView } from './components/IsiTeksView';
import { LoginView } from './components/LoginView';
import { NaskahFormView } from './components/NaskahFormView';
import { PartManagerView } from './components/PartManagerView';
import { SettingsView } from './components/SettingsView';
import { ToastContainer, ToastMessage } from './components/ToastContainer';
import {
  signInForSheetsImport,
  signInWithGoogle,
  signOutFirebase,
  subscribeAuthState,
} from './lib/firebase';
import {
  batchImportFromSpreadsheetToFirestore,
  deleteNaskahFromFirestore,
  deletePartFromFirestore,
  loadUserSettingsFromFirestore,
  reorderPartsInFirestore,
  SaveNaskahPayload,
  saveNaskahToFirestore,
  SavePartPayload,
  savePartToFirestore,
  saveUserSettingsToFirestore,
  subscribeUserWorkspace,
  updateNaskahStatusInFirestore,
} from './lib/firestoreService';
import { readSpreadsheetForImport } from './lib/sheetsImport';
import {
  DEFAULT_SPREADSHEET_ID,
  NaskahItem,
  NaskahStatus,
  PartItem,
} from './shared/textEngine';

type ViewKey =
  | 'dashboard'
  | 'tambah'
  | 'isiteks'
  | 'daftar'
  | 'part'
  | 'final'
  | 'detail'
  | 'pengaturan';

function formatReadableError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  try {
    const parsed = JSON.parse(err.message);
    if (parsed && typeof parsed.error === 'string') {
      if (parsed.error.toLowerCase().includes('permission')) {
        return 'Izin akses Firestore ditolak. Pastikan Anda masuk dengan akun Google terverifikasi.';
      }
      return parsed.error;
    }
  } catch {
    // Plain error message
  }
  return err.message || fallback;
}

export default function App() {
  // Firebase Auth Readiness & User State
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Firestore Workspace Data State
  const [naskahList, setNaskahList] = useState<NaskahItem[]>([]);
  const [partsList, setPartsList] = useState<PartItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);

  // User Settings State (persisted in Firestore /settings/{uid})
  const [spreadsheetId, setSpreadsheetId] = useState<string>(DEFAULT_SPREADSHEET_ID);
  const [autosaveEnabled, setAutosaveEnabled] = useState(true);
  const [autosaveIntervalMs, setAutosaveIntervalMs] = useState(3000);
  const [defaultIsiTeks, setDefaultIsiTeks] = useState<string>(() => {
    try {
      return localStorage.getItem('naskahstudio_default_isi_teks') || '';
    } catch {
      return '';
    }
  });

  // Navigation State
  const [activeView, setActiveView] = useState<ViewKey>('dashboard');
  const [selectedNaskahId, setSelectedNaskahId] = useState<string | null>(null);
  const [editingNaskahId, setEditingNaskahId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Modals & Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    variant: 'danger' | 'primary';
    action: (() => Promise<void>) | null;
  }>({
    open: false,
    title: '',
    description: '',
    confirmLabel: 'Konfirmasi',
    variant: 'danger',
    action: null,
  });
  const [confirmLoading, setConfirmLoading] = useState(false);

  const notify = useCallback(
    (type: 'success' | 'error' | 'info', text: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, type, text }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsubscribe = subscribeAuthState((currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (!currentUser) {
        setNaskahList([]);
        setPartsList([]);
      }
    });
    return () => unsubscribe();
  }, []);

  // Subscribe to Firestore collections & load settings ONLY after authReady && user
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) return;
    setLoadingData(true);

    let firstNaskahLoaded = false;
    const unsubWorkspace = subscribeUserWorkspace(
      uid,
      (items) => {
        setNaskahList(items);
        if (!firstNaskahLoaded) {
          firstNaskahLoaded = true;
          setLoadingData(false);
        }
      },
      (parts) => {
        setPartsList(parts);
      },
      (err) => {
        setLoadingData(false);
        notify('error', formatReadableError(err, 'Gagal memuat data Firestore.'));
      }
    );

    loadUserSettingsFromFirestore(uid)
      .then((settings) => {
        if (settings) {
          setDefaultIsiTeks(settings.defaultIsiTeks);
          setAutosaveEnabled(settings.autosaveEnabled);
          setAutosaveIntervalMs(settings.autosaveIntervalMs);
          if (settings.spreadsheetId) {
            setSpreadsheetId(settings.spreadsheetId);
          }
          try {
            localStorage.setItem(
              'naskahstudio_default_isi_teks',
              settings.defaultIsiTeks
            );
          } catch {
            // Ignore local storage errors
          }
        }
      })
      .catch((err) => {
        notify('error', formatReadableError(err, 'Gagal memuat pengaturan pengguna.'));
      });

    return () => {
      unsubWorkspace();
    };
  }, [authReady, uid, notify]);

  const handleGoogleLogin = async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      const loggedInUser = await signInWithGoogle();
      notify('success', `Selamat datang, ${loggedInUser.displayName || loggedInUser.email || 'Pengguna'}.`);
    } catch (err: any) {
      const msg = err?.message || 'Gagal masuk dengan akun Google.';
      setAuthError(msg);
      notify('error', msg);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await signOutFirebase();
    } finally {
      setNaskahList([]);
      setPartsList([]);
      setActiveView('dashboard');
      setSelectedNaskahId(null);
      setEditingNaskahId(null);
    }
  };

  // CRUD Handlers (Firestore)
  const handleSaveNaskah = useCallback(
    async (payload: SaveNaskahPayload, silent = false): Promise<NaskahItem | null> => {
      if (!uid) return null;
      const saved = await saveNaskahToFirestore(uid, payload, partsList);
      if (!silent) {
        notify('success', 'Naskah berhasil disimpan ke Firebase Firestore.');
      }
      return saved;
    },
    [uid, partsList, notify]
  );

  const handleChangeStatus = async (id: string, status: NaskahStatus) => {
    setUpdatingStatusId(id);
    const prevSnapshot = naskahList;
    setNaskahList((prev) =>
      prev.map((n) => (n.id === id ? { ...n, status } : n))
    );
    try {
      const res = await updateNaskahStatusInFirestore(id, status);
      setNaskahList((prev) =>
        prev.map((n) =>
          n.id === id
            ? { ...n, status: res.status, tanggalDiperbarui: res.tanggalDiperbarui }
            : n
        )
      );
      notify('success', `Status diubah menjadi "${status}".`);
    } catch (err) {
      setNaskahList(prevSnapshot);
      notify('error', formatReadableError(err, 'Gagal memperbarui status.'));
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const handleDeleteNaskahRequest = (item: NaskahItem) => {
    const relatedCount = partsList.filter((p) => p.idNaskah === item.id).length;
    setConfirmState({
      open: true,
      title: 'Hapus Naskah Permanen?',
      description:
        relatedCount > 0
          ? `Naskah "${item.judul}" beserta ${relatedCount} Part terkait akan dihapus permanen dari Firebase Firestore. Tindakan ini tidak dapat dibatalkan.`
          : `Naskah "${item.judul}" akan dihapus permanen dari Firebase Firestore. Tindakan ini tidak dapat dibatalkan.`,
      confirmLabel: 'Ya, Hapus Naskah',
      variant: 'danger',
      action: async () => {
        if (!uid) return;
        await deleteNaskahFromFirestore(uid, item.id);
        setNaskahList((prev) => prev.filter((n) => n.id !== item.id));
        setPartsList((prev) => prev.filter((p) => p.idNaskah !== item.id));
        if (selectedNaskahId === item.id) {
          setSelectedNaskahId(null);
          setActiveView('daftar');
        }
        if (editingNaskahId === item.id) {
          setEditingNaskahId(null);
          setActiveView('daftar');
        }
        notify('success', `Naskah "${item.judul}" berhasil dihapus.`);
      },
    });
  };

  const handleSavePart = useCallback(
    async (payload: SavePartPayload): Promise<PartItem | null> => {
      if (!uid) return null;
      const res = await savePartToFirestore(uid, payload, partsList);
      notify('success', `Part "${res.part.judulPart}" tersimpan.`);
      return res.part;
    },
    [uid, partsList, notify]
  );

  const handleReorderParts = async (naskahId: string, orderedPartIds: string[]) => {
    if (!uid) return;
    try {
      await reorderPartsInFirestore(uid, naskahId, orderedPartIds, partsList);
      notify('success', 'Urutan Part diperbarui.');
    } catch (err) {
      notify('error', formatReadableError(err, 'Gagal mengubah urutan Part.'));
    }
  };

  const handleDeletePartRequest = (part: PartItem) => {
    setConfirmState({
      open: true,
      title: 'Hapus Part Ini?',
      description: `Part ${part.nomorPart} ("${part.judulPart}") akan dihapus dari Firebase Firestore. Naskah utama tidak akan terhapus.`,
      confirmLabel: 'Ya, Hapus Part',
      variant: 'danger',
      action: async () => {
        if (!uid) return;
        await deletePartFromFirestore(uid, part, partsList);
        setPartsList((prev) => prev.filter((p) => p.idPart !== part.idPart));
        notify('success', `Part "${part.judulPart}" berhasil dihapus.`);
      },
    });
  };

  const handleSaveAppSettings = async (
    autosave: boolean,
    intervalMs: number,
    nextSpreadsheetId: string
  ) => {
    if (!uid) return;
    setAutosaveEnabled(autosave);
    setAutosaveIntervalMs(intervalMs);
    setSpreadsheetId(nextSpreadsheetId);
    try {
      await saveUserSettingsToFirestore(uid, {
        defaultIsiTeks,
        autosaveEnabled: autosave,
        autosaveIntervalMs: intervalMs,
        spreadsheetId: nextSpreadsheetId,
      });
      notify('success', 'Pengaturan tersimpan di Firebase Firestore.');
    } catch (err) {
      notify('error', formatReadableError(err, 'Gagal menyimpan pengaturan.'));
    }
  };

  const handleSaveDefaultIsiTeks = async (newDefault: string) => {
    setDefaultIsiTeks(newDefault);
    try {
      localStorage.setItem('naskahstudio_default_isi_teks', newDefault);
    } catch {
      // Ignore storage errors
    }
    if (!uid) return;
    try {
      await saveUserSettingsToFirestore(uid, {
        defaultIsiTeks: newDefault,
        autosaveEnabled,
        autosaveIntervalMs,
        spreadsheetId,
      });
      notify('success', 'Isi Teks default disimpan ke Firebase Firestore.');
    } catch (err) {
      notify('error', formatReadableError(err, 'Gagal menyimpan Isi Teks default.'));
    }
  };

  const handleImportFromSpreadsheet = async (targetSpreadsheetId: string) => {
    if (!uid) return;
    try {
      const { accessToken } = await signInForSheetsImport();
      const bundle = await readSpreadsheetForImport(targetSpreadsheetId, accessToken);
      const res = await batchImportFromSpreadsheetToFirestore(
        uid,
        bundle.naskah,
        bundle.parts,
        bundle.defaultIsiTeks
      );
      if (bundle.defaultIsiTeks !== undefined) {
        setDefaultIsiTeks(bundle.defaultIsiTeks);
      }
      setSpreadsheetId(targetSpreadsheetId);
      notify(
        'success',
        `Berhasil mengimpor ${res.naskahCount} naskah dan ${res.partCount} Part ke Firebase Firestore.`
      );
    } catch (err) {
      notify('error', formatReadableError(err, 'Gagal mengimpor data dari Spreadsheet.'));
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify('success', `${label} berhasil disalin ke clipboard.`);
    } catch {
      notify('error', 'Gagal menyalin teks ke clipboard.');
    }
  };

  const navigateTo = (view: ViewKey, naskahId?: string | null) => {
    setMobileMenuOpen(false);
    if (view === 'tambah') {
      setEditingNaskahId(naskahId ?? null);
    } else if (view === 'detail' || view === 'final') {
      setSelectedNaskahId(naskahId ?? null);
    }
    setActiveView(view);
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9]">
        <div className="text-sm font-medium text-slate-600">
          Menyiapkan sesi Firebase...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <LoginView
          loading={authLoading}
          error={authError}
          onGoogleLogin={handleGoogleLogin}
        />
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) =>
            setToasts((prev) => prev.filter((t) => t.id !== id))
          }
        />
      </>
    );
  }

  const navItems: Array<{ key: ViewKey; label: string; icon: React.ComponentType<any> }> = [
    { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { key: 'tambah', label: 'Tambah Naskah', icon: FilePlus2 },
    { key: 'isiteks', label: 'Isi Teks', icon: FileEdit },
    { key: 'daftar', label: 'Daftar Naskah', icon: List },
    { key: 'part', label: 'Manajemen Part', icon: Layers },
    { key: 'final', label: 'Final Seluruh Teks', icon: FileText },
    { key: 'pengaturan', label: 'Pengaturan', icon: Settings },
  ];

  const editingNaskahObj = editingNaskahId
    ? naskahList.find((n) => n.id === editingNaskahId) ?? null
    : null;

  const detailNaskahObj = selectedNaskahId
    ? naskahList.find((n) => n.id === selectedNaskahId) ?? null
    : null;

  return (
    <div className="flex min-h-screen bg-[#F4F6F9] text-[#1E293B]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between bg-[#172554] text-white lg:flex">
        <div>
          <div className="flex items-center gap-3 border-b border-white/10 px-5 py-5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2563EB] text-white">
              <BookOpen className="h-4 w-4" />
            </div>
            <div>
              <span className="font-display block text-base font-bold tracking-tight whitespace-nowrap">
                NaskahStudio
              </span>
              <span className="block text-[11px] text-blue-200/75">
                Firebase Firestore
              </span>
            </div>
          </div>

          <nav className="space-y-1 px-3 py-4">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                activeView === item.key ||
                (activeView === 'detail' && item.key === 'daftar');
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => navigateTo(item.key, null)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#2563EB] text-white'
                      : 'text-blue-100/80 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-white/10 p-4">
          <div className="mb-3 px-1">
            <p className="text-xs text-blue-200/70">Masuk sebagai</p>
            <p className="truncate text-sm font-semibold text-white">
              {user.displayName || user.email || 'Pengguna Google'}
            </p>
            {user.email && user.displayName && (
              <p className="truncate text-[11px] text-blue-200/70">{user.email}</p>
            )}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/15"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 flex w-64 flex-col justify-between bg-[#172554] text-white">
            <div>
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
                <span className="font-display text-base font-bold">NaskahStudio</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded p-1 text-blue-100 hover:bg-white/10"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="space-y-1 px-3 py-4">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeView === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => navigateTo(item.key, null)}
                      className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-left text-sm font-medium ${
                        isActive
                          ? 'bg-[#2563EB] text-white'
                          : 'text-blue-100/80 hover:bg-white/10'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
            <div className="border-t border-white/10 p-4">
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Keluar</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka navigasi"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="text-xs text-slate-500">
              <span className="font-semibold text-[#0F172A]">
                {navItems.find((i) => i.key === activeView)?.label || 'Detail Naskah'}
              </span>
              <span className="mx-2 hidden sm:inline" aria-hidden="true">
                ·
              </span>
              <span className="hidden text-slate-500 sm:inline">
                Firebase Firestore (Real-Time)
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-600">
            {loadingData ? (
              <span>Memuat data...</span>
            ) : (
              <span className="hidden sm:inline">{user.email}</span>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="mx-auto w-full max-w-[1280px] flex-1 p-4 sm:p-6">
          {activeView === 'dashboard' && (
            <DashboardView
              naskahList={naskahList}
              partsList={partsList}
              databaseLabel="Firebase Firestore (Real-Time)"
              onNavigateAdd={() => navigateTo('tambah', null)}
              onNavigateList={() => navigateTo('daftar')}
              onSelectDetail={(id) => navigateTo('detail', id)}
              onChangeStatus={handleChangeStatus}
              onDeleteRequest={handleDeleteNaskahRequest}
              onCopy={handleCopyText}
              updatingStatusId={updatingStatusId}
            />
          )}

          {activeView === 'tambah' && (
            <NaskahFormView
              existingNaskah={editingNaskahObj}
              parts={partsList}
              defaultIsiTeks={defaultIsiTeks}
              autosaveEnabled={autosaveEnabled}
              autosaveIntervalMs={autosaveIntervalMs}
              onSaveNaskah={handleSaveNaskah}
              onDeleteNaskahRequest={handleDeleteNaskahRequest}
              onSavePart={handleSavePart}
              onDeletePartRequest={handleDeletePartRequest}
              onReorderParts={handleReorderParts}
              onCancel={() => navigateTo('daftar')}
              onCopy={handleCopyText}
            />
          )}

          {activeView === 'isiteks' && (
            <IsiTeksView
              naskahList={naskahList}
              partsList={partsList}
              defaultIsiTeks={defaultIsiTeks}
              onSaveDefaultIsiTeks={handleSaveDefaultIsiTeks}
              onSaveNaskah={handleSaveNaskah}
              onSavePart={handleSavePart}
              onCopy={handleCopyText}
            />
          )}

          {activeView === 'daftar' && (
            <DaftarNaskahView
              naskahList={naskahList}
              partsList={partsList}
              onAddNew={() => navigateTo('tambah', null)}
              onViewDetail={(id) => navigateTo('detail', id)}
              onViewFinal={(id) => navigateTo('final', id)}
              onEdit={(id) => navigateTo('tambah', id)}
              onDeleteRequest={handleDeleteNaskahRequest}
              onChangeStatus={handleChangeStatus}
              onCopyFinalText={handleCopyText}
              updatingStatusId={updatingStatusId}
            />
          )}

          {activeView === 'part' && (
            <PartManagerView
              naskahList={naskahList}
              partsList={partsList}
              defaultIsiTeks={defaultIsiTeks}
              onSaveNaskahMode={(p) => handleSaveNaskah(p, true)}
              onSavePart={handleSavePart}
              onDeletePartRequest={handleDeletePartRequest}
              onReorderParts={handleReorderParts}
            />
          )}

          {activeView === 'final' && (
            <FinalTextView
              naskahList={naskahList}
              partsList={partsList}
              initialSelectedId={selectedNaskahId}
              onCopy={handleCopyText}
            />
          )}

          {activeView === 'detail' && detailNaskahObj && (
            <DetailNaskahView
              naskah={detailNaskahObj}
              parts={partsList.filter(
                (p) => p.idNaskah === detailNaskahObj.id
              )}
              onBack={() => navigateTo('daftar')}
              onEdit={(id) => navigateTo('tambah', id)}
              onDeleteRequest={handleDeleteNaskahRequest}
              onChangeStatus={handleChangeStatus}
              onCopy={handleCopyText}
              updatingStatus={updatingStatusId === detailNaskahObj.id}
            />
          )}

          {activeView === 'pengaturan' && (
            <SettingsView
              userEmail={user.email}
              naskahCount={naskahList.length}
              partCount={partsList.length}
              spreadsheetId={spreadsheetId}
              autosaveEnabled={autosaveEnabled}
              autosaveIntervalMs={autosaveIntervalMs}
              onSaveAppSettings={handleSaveAppSettings}
              onImportFromSpreadsheet={handleImportFromSpreadsheet}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Confirmation Modal */}
      <ConfirmModal
        open={confirmState.open}
        title={confirmState.title}
        description={confirmState.description}
        confirmLabel={confirmState.confirmLabel}
        variant={confirmState.variant}
        loading={confirmLoading}
        onCancel={() =>
          setConfirmState((prev) => ({ ...prev, open: false, action: null }))
        }
        onConfirm={async () => {
          if (!confirmState.action) return;
          setConfirmLoading(true);
          try {
            await confirmState.action();
            setConfirmState((prev) => ({ ...prev, open: false, action: null }));
          } catch (err) {
            notify('error', formatReadableError(err, 'Operasi gagal dijalankan.'));
          } finally {
            setConfirmLoading(false);
          }
        }}
      />

      {/* Toast Notifications */}
      <ToastContainer
        toasts={toasts}
        onDismiss={(id) =>
          setToasts((prev) => prev.filter((t) => t.id !== id))
        }
      />
    </div>
  );
}
