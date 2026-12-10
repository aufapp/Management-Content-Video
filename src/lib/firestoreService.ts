import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  DEFAULT_SPREADSHEET_ID,
  generateCaption,
  generateFinalText,
  generatePartFinalText,
  ModePart,
  NaskahItem,
  NaskahStatus,
  PartItem,
  sanitizeField,
} from '../shared/textEngine';
import { db, handleFirestoreError, OperationType } from './firebase';

export interface SaveNaskahPayload {
  id?: string;
  judul: string;
  subjudul?: string;
  deskripsi?: string;
  isiTeks?: string;
  naskah?: string;
  modePart?: ModePart;
  status?: NaskahStatus;
}

export interface SavePartPayload {
  idPart?: string;
  idNaskah: string;
  judulPart: string;
  subjudulPart?: string;
  deskripsiPart?: string;
  isiTeks?: string;
  naskah?: string;
}

export interface UserSettingsDoc {
  ownerId: string;
  defaultIsiTeks: string;
  autosaveEnabled: boolean;
  autosaveIntervalMs: number;
  spreadsheetId: string;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

function sanitizeDocId(rawId: string | undefined, prefix: string): string {
  const cleaned = sanitizeField(rawId)
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 120);
  if (cleaned.length >= 3 && VALID_ID_REGEX.test(cleaned)) {
    return cleaned;
  }
  const randomSuffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${randomSuffix}`.slice(0, 128);
}

function clampString(val: unknown, maxLen: number): string {
  return sanitizeField(val).slice(0, maxLen);
}

function mapNaskahDoc(data: Record<string, unknown>, fallbackId: string): NaskahItem {
  const judul = sanitizeField(data.judul);
  const subjudul = sanitizeField(data.subjudul);
  const deskripsi = sanitizeField(data.deskripsi);
  const caption = sanitizeField(data.caption) || generateCaption({ judul, subjudul, deskripsi });
  const statusRaw = sanitizeField(data.status);
  const status: NaskahStatus =
    statusRaw === 'Sudah Dibuat' || statusRaw === 'Sudah Upload' ? statusRaw : 'Belum Dibuat';
  const modePart: ModePart =
    sanitizeField(data.modePart) === 'Menggunakan Part' ? 'Menggunakan Part' : 'Tanpa Part';

  return {
    id: sanitizeField(data.id) || fallbackId,
    judul,
    subjudul,
    deskripsi,
    isiTeks: sanitizeField(data.isiTeks),
    naskah: sanitizeField(data.naskah),
    finalTeks: sanitizeField(data.finalTeks),
    caption,
    modePart,
    status,
    tanggalDibuat: sanitizeField(data.tanggalDibuat),
    tanggalDiperbarui: sanitizeField(data.tanggalDiperbarui),
  };
}

function mapPartDoc(data: Record<string, unknown>, fallbackId: string): PartItem {
  const nomorPart = Math.max(1, Math.min(9999, Math.trunc(Number(data.nomorPart) || 1)));
  const urutan = Math.max(1, Math.min(9999, Math.trunc(Number(data.urutan) || nomorPart)));
  return {
    idPart: sanitizeField(data.idPart) || fallbackId,
    idNaskah: sanitizeField(data.idNaskah),
    nomorPart,
    judulPart: sanitizeField(data.judulPart),
    subjudulPart: sanitizeField(data.subjudulPart),
    deskripsiPart: sanitizeField(data.deskripsiPart),
    isiTeks: sanitizeField(data.isiTeks),
    naskah: sanitizeField(data.naskah),
    finalTeks: sanitizeField(data.finalTeks),
    urutan,
  };
}

export function subscribeUserWorkspace(
  uid: string,
  onNaskah: (items: NaskahItem[]) => void,
  onParts: (items: PartItem[]) => void,
  onError: (err: Error) => void
): () => void {
  const naskahQ = query(collection(db, 'naskah'), where('ownerId', '==', uid), limit(300));
  const partsQ = query(collection(db, 'parts'), where('ownerId', '==', uid), limit(500));

  const unsubNaskah = onSnapshot(
    naskahQ,
    (snapshot) => {
      const list = snapshot.docs.map((d) =>
        mapNaskahDoc(d.data() as Record<string, unknown>, d.id)
      );
      list.sort((a, b) => {
        const da = new Date(a.tanggalDiperbarui || a.tanggalDibuat).getTime() || 0;
        const dbTime = new Date(b.tanggalDiperbarui || b.tanggalDibuat).getTime() || 0;
        return dbTime - da;
      });
      onNaskah(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'naskah');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  const unsubParts = onSnapshot(
    partsQ,
    (snapshot) => {
      const list = snapshot.docs.map((d) =>
        mapPartDoc(d.data() as Record<string, unknown>, d.id)
      );
      list.sort((a, b) => a.urutan - b.urutan);
      onParts(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'parts');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  return () => {
    unsubNaskah();
    unsubParts();
  };
}

export async function saveNaskahToFirestore(
  uid: string,
  payload: SaveNaskahPayload,
  currentParts: PartItem[]
): Promise<NaskahItem> {
  const judul = clampString(payload.judul, 500).trim();
  if (!judul) {
    throw new Error('Judul wajib diisi.');
  }

  const isExisting = Boolean(payload.id && payload.id.trim());
  const id = sanitizeDocId(payload.id, 'NSK');
  const nowIso = new Date().toISOString();

  const subjudul = clampString(payload.subjudul, 1000);
  const deskripsi = clampString(payload.deskripsi, 5000);
  const isiTeks = clampString(payload.isiTeks, 100000);
  const naskah = clampString(payload.naskah, 250000);
  const modePart: ModePart =
    payload.modePart === 'Menggunakan Part' ? 'Menggunakan Part' : 'Tanpa Part';
  const status: NaskahStatus =
    payload.status === 'Sudah Dibuat' || payload.status === 'Sudah Upload'
      ? payload.status
      : 'Belum Dibuat';

  const relatedParts = currentParts
    .filter((p) => p.idNaskah === id)
    .sort((a, b) => a.urutan - b.urutan);

  const caption = clampString(generateCaption({ judul, subjudul, deskripsi }), 7000);
  const finalTeks = clampString(
    generateFinalText(
      { id, judul, subjudul, deskripsi, isiTeks, naskah, modePart, status },
      relatedParts
    ),
    400000
  );

  const docPath = `naskah/${id}`;
  const docRef = doc(db, 'naskah', id);

  try {
    if (isExisting) {
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const existingData = snap.data() as Record<string, unknown>;
        await updateDoc(docRef, {
          judul,
          subjudul,
          deskripsi,
          isiTeks,
          naskah,
          finalTeks,
          caption,
          modePart,
          status,
          tanggalDiperbarui: nowIso,
          updatedAt: serverTimestamp(),
        });
        return {
          id,
          judul,
          subjudul,
          deskripsi,
          isiTeks,
          naskah,
          finalTeks,
          caption,
          modePart,
          status,
          tanggalDibuat: sanitizeField(existingData.tanggalDibuat) || nowIso,
          tanggalDiperbarui: nowIso,
        };
      }
    }

    await setDoc(docRef, {
      id,
      ownerId: uid,
      judul,
      subjudul,
      deskripsi,
      isiTeks,
      naskah,
      finalTeks,
      caption,
      modePart,
      status,
      tanggalDibuat: nowIso,
      tanggalDiperbarui: nowIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      id,
      judul,
      subjudul,
      deskripsi,
      isiTeks,
      naskah,
      finalTeks,
      caption,
      modePart,
      status,
      tanggalDibuat: nowIso,
      tanggalDiperbarui: nowIso,
    };
  } catch (error) {
    handleFirestoreError(
      error,
      isExisting ? OperationType.UPDATE : OperationType.CREATE,
      docPath
    );
  }
}

export async function updateNaskahStatusInFirestore(
  id: string,
  status: NaskahStatus
): Promise<{ status: NaskahStatus; tanggalDiperbarui: string }> {
  const nowIso = new Date().toISOString();
  const docPath = `naskah/${id}`;
  try {
    await updateDoc(doc(db, 'naskah', id), {
      status,
      tanggalDiperbarui: nowIso,
      updatedAt: serverTimestamp(),
    });
    return { status, tanggalDiperbarui: nowIso };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function deleteNaskahFromFirestore(
  uid: string,
  naskahId: string
): Promise<void> {
  const docPath = `naskah/${naskahId}`;
  try {
    const partsQ = query(collection(db, 'parts'), where('ownerId', '==', uid), limit(500));
    const partsSnap = await getDocs(partsQ);
    const matchingParts = partsSnap.docs.filter(
      (d) => sanitizeField((d.data() as Record<string, unknown>).idNaskah) === naskahId
    );

    const batch = writeBatch(db);
    matchingParts.forEach((partDoc) => {
      batch.delete(partDoc.ref);
    });
    batch.delete(doc(db, 'naskah', naskahId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

async function syncParentNaskahFinalInFirestore(
  uid: string,
  idNaskah: string,
  partsOverride?: PartItem[]
): Promise<NaskahItem | null> {
  const docPath = `naskah/${idNaskah}`;
  try {
    const parentRef = doc(db, 'naskah', idNaskah);
    const parentSnap = await getDoc(parentRef);
    if (!parentSnap.exists()) return null;

    const parent = mapNaskahDoc(parentSnap.data() as Record<string, unknown>, idNaskah);
    let relatedParts = partsOverride;
    if (!relatedParts) {
      const partsQ = query(collection(db, 'parts'), where('ownerId', '==', uid), limit(500));
      const snap = await getDocs(partsQ);
      relatedParts = snap.docs
        .map((d) => mapPartDoc(d.data() as Record<string, unknown>, d.id))
        .filter((p) => p.idNaskah === idNaskah)
        .sort((a, b) => a.urutan - b.urutan);
    }

    const modePart: ModePart =
      relatedParts.length > 0 ? 'Menggunakan Part' : parent.modePart;
    const caption = clampString(generateCaption(parent), 7000);
    const finalTeks = clampString(
      generateFinalText({ ...parent, modePart }, relatedParts),
      400000
    );
    const nowIso = new Date().toISOString();

    await updateDoc(parentRef, {
      modePart,
      finalTeks,
      caption,
      tanggalDiperbarui: nowIso,
      updatedAt: serverTimestamp(),
    });

    return {
      ...parent,
      modePart,
      finalTeks,
      caption,
      tanggalDiperbarui: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function savePartToFirestore(
  uid: string,
  payload: SavePartPayload,
  currentParts: PartItem[]
): Promise<{ part: PartItem; parentNaskah: NaskahItem | null }> {
  const judulPart = clampString(payload.judulPart, 500).trim();
  if (!payload.idNaskah || !judulPart) {
    throw new Error('ID Naskah dan Judul Part wajib diisi.');
  }

  const isExisting = Boolean(payload.idPart && payload.idPart.trim());
  const idPart = sanitizeDocId(payload.idPart, 'PRT');
  const docPath = `parts/${idPart}`;
  const partRef = doc(db, 'parts', idPart);

  const siblingParts = currentParts
    .filter((p) => p.idNaskah === payload.idNaskah)
    .sort((a, b) => a.urutan - b.urutan);
  const existingPart = siblingParts.find((p) => p.idPart === idPart);

  const nomorPart = existingPart ? existingPart.nomorPart : siblingParts.length + 1;
  const urutan = existingPart ? existingPart.urutan : siblingParts.length + 1;

  const subjudulPart = clampString(payload.subjudulPart, 1000);
  const deskripsiPart = clampString(payload.deskripsiPart, 5000);
  const isiTeks = clampString(payload.isiTeks, 100000);
  const naskah = clampString(payload.naskah, 250000);
  const finalTeks = clampString(
    generatePartFinalText(
      { idPart, idNaskah: payload.idNaskah, nomorPart, judulPart, subjudulPart, deskripsiPart, isiTeks, naskah, urutan },
      nomorPart
    ),
    400000
  );

  const savedPart: PartItem = {
    idPart,
    idNaskah: payload.idNaskah,
    nomorPart,
    judulPart,
    subjudulPart,
    deskripsiPart,
    isiTeks,
    naskah,
    finalTeks,
    urutan,
  };

  try {
    if (isExisting && existingPart) {
      await updateDoc(partRef, {
        nomorPart,
        judulPart,
        subjudulPart,
        deskripsiPart,
        isiTeks,
        naskah,
        finalTeks,
        urutan,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(partRef, {
        idPart,
        idNaskah: payload.idNaskah,
        ownerId: uid,
        nomorPart,
        judulPart,
        subjudulPart,
        deskripsiPart,
        isiTeks,
        naskah,
        finalTeks,
        urutan,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const updatedSiblings = siblingParts.some((p) => p.idPart === idPart)
      ? siblingParts.map((p) => (p.idPart === idPart ? savedPart : p))
      : [...siblingParts, savedPart];

    const parentNaskah = await syncParentNaskahFinalInFirestore(
      uid,
      payload.idNaskah,
      updatedSiblings
    );
    return { part: savedPart, parentNaskah };
  } catch (error) {
    handleFirestoreError(
      error,
      isExisting ? OperationType.UPDATE : OperationType.CREATE,
      docPath
    );
  }
}

export async function reorderPartsInFirestore(
  uid: string,
  idNaskah: string,
  orderedPartIds: string[],
  currentParts: PartItem[]
): Promise<{ parts: PartItem[]; parentNaskah: NaskahItem | null }> {
  const docPath = `parts/${idNaskah}`;
  try {
    const siblingParts = currentParts.filter((p) => p.idNaskah === idNaskah);
    const byId = new Map(siblingParts.map((p) => [p.idPart, p]));

    const batch = writeBatch(db);
    const reordered: PartItem[] = [];

    orderedPartIds.forEach((partId, idx) => {
      const existingPart = byId.get(partId);
      if (!existingPart) return;
      const nomorPart = idx + 1;
      const urutan = idx + 1;
      const finalTeks = clampString(
        generatePartFinalText({ ...existingPart, nomorPart, urutan }, nomorPart),
        400000
      );
      const updatedPart: PartItem = {
        ...existingPart,
        nomorPart,
        urutan,
        finalTeks,
      };
      reordered.push(updatedPart);
      batch.update(doc(db, 'parts', partId), {
        nomorPart,
        urutan,
        finalTeks,
        updatedAt: serverTimestamp(),
      });
    });

    await batch.commit();
    const parentNaskah = await syncParentNaskahFinalInFirestore(uid, idNaskah, reordered);
    return { parts: reordered, parentNaskah };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function deletePartFromFirestore(
  uid: string,
  part: PartItem,
  currentParts: PartItem[]
): Promise<{ parentNaskah: NaskahItem | null }> {
  const docPath = `parts/${part.idPart}`;
  try {
    await deleteDoc(doc(db, 'parts', part.idPart));

    const remaining = currentParts
      .filter((p) => p.idNaskah === part.idNaskah && p.idPart !== part.idPart)
      .sort((a, b) => a.urutan - b.urutan);

    if (remaining.length > 0) {
      const batch = writeBatch(db);
      const renumbered: PartItem[] = [];
      remaining.forEach((p, idx) => {
        const nomorPart = idx + 1;
        const urutan = idx + 1;
        const finalTeks = clampString(
          generatePartFinalText({ ...p, nomorPart, urutan }, nomorPart),
          400000
        );
        renumbered.push({ ...p, nomorPart, urutan, finalTeks });
        batch.update(doc(db, 'parts', p.idPart), {
          nomorPart,
          urutan,
          finalTeks,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      const parentNaskah = await syncParentNaskahFinalInFirestore(
        uid,
        part.idNaskah,
        renumbered
      );
      return { parentNaskah };
    }

    const parentNaskah = await syncParentNaskahFinalInFirestore(uid, part.idNaskah, []);
    return { parentNaskah };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function loadUserSettingsFromFirestore(
  uid: string
): Promise<UserSettingsDoc | null> {
  const docPath = `settings/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'settings', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      ownerId: sanitizeField(data.ownerId) || uid,
      defaultIsiTeks: sanitizeField(data.defaultIsiTeks),
      autosaveEnabled: data.autosaveEnabled !== false,
      autosaveIntervalMs: Math.max(
        1500,
        Math.min(600000, Math.trunc(Number(data.autosaveIntervalMs) || 3000))
      ),
      spreadsheetId: sanitizeField(data.spreadsheetId) || DEFAULT_SPREADSHEET_ID,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function saveUserSettingsToFirestore(
  uid: string,
  nextSettings: Omit<UserSettingsDoc, 'ownerId'>
): Promise<UserSettingsDoc> {
  const docPath = `settings/${uid}`;
  const settingsRef = doc(db, 'settings', uid);
  const payload = {
    defaultIsiTeks: clampString(nextSettings.defaultIsiTeks, 100000),
    autosaveEnabled: Boolean(nextSettings.autosaveEnabled),
    autosaveIntervalMs: Math.max(
      1500,
      Math.min(600000, Math.trunc(Number(nextSettings.autosaveIntervalMs) || 3000))
    ),
    spreadsheetId: clampString(nextSettings.spreadsheetId, 200),
    updatedAt: serverTimestamp(),
  };

  try {
    const snap = await getDoc(settingsRef);
    if (snap.exists()) {
      await updateDoc(settingsRef, payload);
    } else {
      await setDoc(settingsRef, {
        ownerId: uid,
        ...payload,
      });
    }
    return {
      ownerId: uid,
      defaultIsiTeks: payload.defaultIsiTeks,
      autosaveEnabled: payload.autosaveEnabled,
      autosaveIntervalMs: payload.autosaveIntervalMs,
      spreadsheetId: payload.spreadsheetId,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function batchImportFromSpreadsheetToFirestore(
  uid: string,
  importedNaskah: NaskahItem[],
  importedParts: PartItem[],
  importedDefaultIsiTeks?: string
): Promise<{ naskahCount: number; partCount: number }> {
  const idMap = new Map<string, string>();

  // 1. Write Naskah docs first (required by security rules before child Parts exist)
  const sanitizedNaskah: NaskahItem[] = importedNaskah
    .filter((n) => sanitizeField(n.judul).trim().length > 0)
    .map((n) => {
      const safeId = sanitizeDocId(n.id, 'NSK');
      idMap.set(n.id, safeId);
      const judul = clampString(n.judul, 500).trim();
      const subjudul = clampString(n.subjudul, 1000);
      const deskripsi = clampString(n.deskripsi, 5000);
      const isiTeks = clampString(n.isiTeks, 100000);
      const naskah = clampString(n.naskah, 250000);
      const caption = clampString(
        n.caption || generateCaption({ judul, subjudul, deskripsi }),
        7000
      );
      const finalTeks = clampString(n.finalTeks, 400000);
      return {
        ...n,
        id: safeId,
        judul,
        subjudul,
        deskripsi,
        isiTeks,
        naskah,
        caption,
        finalTeks,
        tanggalDibuat: clampString(n.tanggalDibuat || new Date().toISOString(), 64),
        tanggalDiperbarui: clampString(n.tanggalDiperbarui || new Date().toISOString(), 64),
      };
    });

  try {
    for (let i = 0; i < sanitizedNaskah.length; i += 400) {
      const chunk = sanitizedNaskah.slice(i, i + 400);
      const batch = writeBatch(db);
      chunk.forEach((n) => {
        batch.set(doc(db, 'naskah', n.id), {
          id: n.id,
          ownerId: uid,
          judul: n.judul,
          subjudul: n.subjudul,
          deskripsi: n.deskripsi,
          isiTeks: n.isiTeks,
          naskah: n.naskah,
          finalTeks: n.finalTeks,
          caption: n.caption,
          modePart: n.modePart,
          status: n.status,
          tanggalDibuat: n.tanggalDibuat,
          tanggalDiperbarui: n.tanggalDiperbarui,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }

    const validNaskahIds = new Set(sanitizedNaskah.map((n) => n.id));
    const sanitizedParts = importedParts
      .map((p) => {
        const mappedParent = idMap.get(p.idNaskah) || sanitizeDocId(p.idNaskah, 'NSK');
        const safePartId = sanitizeDocId(p.idPart, 'PRT');
        const nomorPart = Math.max(1, Math.min(9999, Math.trunc(Number(p.nomorPart) || 1)));
        const urutan = Math.max(1, Math.min(9999, Math.trunc(Number(p.urutan) || nomorPart)));
        const judulPart = clampString(p.judulPart || `Part ${nomorPart}`, 500).trim();
        return {
          ...p,
          idPart: safePartId,
          idNaskah: mappedParent,
          nomorPart,
          urutan,
          judulPart,
          subjudulPart: clampString(p.subjudulPart, 1000),
          deskripsiPart: clampString(p.deskripsiPart, 5000),
          isiTeks: clampString(p.isiTeks, 100000),
          naskah: clampString(p.naskah, 250000),
          finalTeks: clampString(
            p.finalTeks || generatePartFinalText({ ...p, nomorPart, judulPart }, nomorPart),
            400000
          ),
        };
      })
      .filter((p) => validNaskahIds.has(p.idNaskah));

    for (let i = 0; i < sanitizedParts.length; i += 400) {
      const chunk = sanitizedParts.slice(i, i + 400);
      const batch = writeBatch(db);
      chunk.forEach((p) => {
        batch.set(doc(db, 'parts', p.idPart), {
          idPart: p.idPart,
          idNaskah: p.idNaskah,
          ownerId: uid,
          nomorPart: p.nomorPart,
          judulPart: p.judulPart,
          subjudulPart: p.subjudulPart,
          deskripsiPart: p.deskripsiPart,
          isiTeks: p.isiTeks,
          naskah: p.naskah,
          finalTeks: p.finalTeks,
          urutan: p.urutan,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }

    if (importedDefaultIsiTeks) {
      const currentSettings = await loadUserSettingsFromFirestore(uid);
      await saveUserSettingsToFirestore(uid, {
        defaultIsiTeks: importedDefaultIsiTeks,
        autosaveEnabled: currentSettings?.autosaveEnabled ?? true,
        autosaveIntervalMs: currentSettings?.autosaveIntervalMs ?? 3000,
        spreadsheetId: currentSettings?.spreadsheetId ?? DEFAULT_SPREADSHEET_ID,
      });
    }

    return {
      naskahCount: sanitizedNaskah.length,
      partCount: sanitizedParts.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'naskah');
  }
}
