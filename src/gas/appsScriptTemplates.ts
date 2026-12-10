export function buildCodeGsTemplate(spreadsheetId: string): string {
  const safeId = spreadsheetId.trim() || '16evSaR8JBr8FMzlwGdL0JgpbbS17DtCMoF1EhtNVy50';
  return `/**
 * ============================================================================
 * APLIKASI MANAJEMEN NASKAH DAN KONTEN — GOOGLE APPS SCRIPT (Code.gs)
 * ============================================================================
 * Spreadsheet ID Utama: ${safeId}
 */

var CONFIG = {
  SPREADSHEET_ID: '${safeId}',
  SHEETS: {
    NASKAH: 'NASKAH',
    PART: 'PART',
    PENGATURAN: 'PENGATURAN'
  },
  HEADERS: {
    NASKAH: [
      'ID', 'Judul', 'Subjudul', 'Deskripsi', 'Isi_Teks', 'Naskah',
      'Final_Teks', 'Mode_Part', 'Status', 'Tanggal_Dibuat', 'Tanggal_Diperbarui', 'Caption'
    ],
    PART: [
      'ID_Part', 'ID_Naskah', 'Nomor_Part', 'Judul_Part', 'Subjudul_Part',
      'Deskripsi_Part', 'Isi_Teks', 'Naskah', 'Final_Teks', 'Urutan'
    ],
    PENGATURAN: ['Key', 'Value']
  },
  SESSION_TTL_SEC: 21600 // 6 jam
};

/**
 * Entry point Web App
 */
function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('NaskahStudio — Manajemen Naskah & Konten')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function getSpreadsheet_() {
  return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
}

function cleanStr_(val) {
  if (val === null || val === undefined) return '';
  var str = String(val);
  var trimmed = str.trim();
  if (trimmed === 'null' || trimmed === 'NULL' || trimmed === 'undefined') {
    return '';
  }
  return str.replace(/\\r\\n/g, '\\n');
}

function hashWithSalt_(password, salt) {
  var raw = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    salt + ':' + password,
    Utilities.Charset.UTF_8
  );
  return raw.map(function(b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

function ensureSheetWithHeader_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * Inisialisasi Database Google Spreadsheet secara otomatis.
 * Jalankan fungsi ini 1x dari Apps Script Editor sebelum deploy.
 */
function initializeDatabase() {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = getSpreadsheet_();
    ensureSheetWithHeader_(ss, CONFIG.SHEETS.NASKAH, CONFIG.HEADERS.NASKAH);
    ensureSheetWithHeader_(ss, CONFIG.SHEETS.PART, CONFIG.HEADERS.PART);
    var settingSheet = ensureSheetWithHeader_(ss, CONFIG.SHEETS.PENGATURAN, CONFIG.HEADERS.PENGATURAN);

    if (settingSheet.getLastRow() <= 1) {
      settingSheet.getRange(2, 1, 3, 2).setValues([
        ['SPREADSHEET_ID', CONFIG.SPREADSHEET_ID],
        ['NAMA_APLIKASI', 'NaskahStudio'],
        ['AUTOSAVE_MS', '3000']
      ]);
    }

    return { success: true, message: 'Database Spreadsheet (NASKAH, PART, PENGATURAN) siap digunakan.' };
  } catch (err) {
    throw new Error('Gagal inisialisasi database: ' + err.message);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Inisialisasi akun administrator pertama kali ke Script Properties (password di-hash SHA-256 + salt).
 * Dapat dipanggil via UI Setup Pertama atau langsung dari Apps Script Editor:
 * Contoh: initializeAdmin('administrator', 'Admin@123456')
 */
function initializeAdmin(usernameInput, passwordInput) {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('ADMIN_HASH')) {
    return { success: false, message: 'Akun administrator sudah diinisialisasi sebelumnya.' };
  }

  var username = cleanStr_(usernameInput).trim() || 'administrator';
  var password = cleanStr_(passwordInput);
  if (username.length < 3) {
    throw new Error('Username administrator minimal 3 karakter.');
  }
  if (password.length < 8) {
    throw new Error('Password administrator minimal 8 karakter.');
  }

  var salt = Utilities.getUuid();
  var hash = hashWithSalt_(password, salt);

  props.setProperties({
    ADMIN_USER: username,
    ADMIN_SALT: salt,
    ADMIN_HASH: hash
  });

  return { success: true, username: username };
}

function getAdminSetupStatus() {
  var props = PropertiesService.getScriptProperties();
  return {
    initialized: Boolean(props.getProperty('ADMIN_HASH')),
    usernameHint: props.getProperty('ADMIN_USER') || 'administrator'
  };
}

/**
 * Ganti password administrator (memerlukan sesi valid)
 */
function changeAdminPassword(token, currentPassword, newPassword) {
  requireAuth_(token);
  var props = PropertiesService.getScriptProperties();
  var storedSalt = props.getProperty('ADMIN_SALT');
  var storedHash = props.getProperty('ADMIN_HASH');

  if (!storedSalt || !storedHash) {
    throw new Error('Akun administrator belum dikonfigurasi.');
  }
  if (hashWithSalt_(cleanStr_(currentPassword), storedSalt) !== storedHash) {
    throw new Error('Password saat ini tidak sesuai.');
  }
  if (cleanStr_(newPassword).length < 8) {
    throw new Error('Password baru minimal 8 karakter.');
  }

  var newSalt = Utilities.getUuid();
  var newHash = hashWithSalt_(cleanStr_(newPassword), newSalt);
  props.setProperties({
    ADMIN_SALT: newSalt,
    ADMIN_HASH: newHash
  });

  return { success: true, message: 'Password administrator berhasil diperbarui.' };
}

/**
 * Login administrator & membuat session token di CacheService
 */
function login(username, password) {
  var props = PropertiesService.getScriptProperties();
  var storedUser = props.getProperty('ADMIN_USER');
  var storedSalt = props.getProperty('ADMIN_SALT');
  var storedHash = props.getProperty('ADMIN_HASH');

  if (!storedHash || !storedSalt || !storedUser) {
    throw new Error('Akun administrator belum diinisialisasi.');
  }

  var inputUser = cleanStr_(username).trim();
  var inputPass = cleanStr_(password);
  var computedHash = hashWithSalt_(inputPass, storedSalt);

  if (inputUser !== storedUser || computedHash !== storedHash) {
    throw new Error('Username atau password salah.');
  }

  var token = Utilities.getUuid() + '-' + Utilities.getUuid();
  var sessionObj = {
    username: storedUser,
    createdAt: new Date().toISOString()
  };

  CacheService.getScriptCache().put(
    'SESSION_' + token,
    JSON.stringify(sessionObj),
    CONFIG.SESSION_TTL_SEC
  );

  return { success: true, token: token, username: storedUser };
}

function validateSession(token) {
  if (!token) return null;
  var key = 'SESSION_' + cleanStr_(token);
  var raw = CacheService.getScriptCache().get(key);
  if (!raw) return null;
  try {
    var session = JSON.parse(raw);
    CacheService.getScriptCache().put(key, raw, CONFIG.SESSION_TTL_SEC);
    return session;
  } catch (e) {
    return null;
  }
}

function requireAuth_(token) {
  var session = validateSession(token);
  if (!session) {
    throw new Error('UNAUTHORIZED: Sesi berakhir atau belum login.');
  }
  return session;
}

function logout(token) {
  if (token) {
    CacheService.getScriptCache().remove('SESSION_' + cleanStr_(token));
  }
  return { success: true };
}

/**
 * Mengambil seluruh data dashboard dalam 1 batch read
 */
function getDashboardData(token) {
  requireAuth_(token);
  try {
    var ss = getSpreadsheet_();
    if (!ss.getSheetByName(CONFIG.SHEETS.NASKAH) || !ss.getSheetByName(CONFIG.SHEETS.PART)) {
      initializeDatabase();
    }

    var naskahList = readAllNaskahRows_();
    var partList = readAllPartRows_();
    var settings = readAllSettings_();

    var totalJudul = naskahList.length;
    var totalNaskah = naskahList.filter(function(n) {
      return cleanStr_(n.naskah).trim().length > 0 || n.modePart === 'Menggunakan Part';
    }).length;
    var totalSudahDibuat = naskahList.filter(function(n) { return n.status === 'Sudah Dibuat'; }).length;
    var totalSudahUpload = naskahList.filter(function(n) { return n.status === 'Sudah Upload'; }).length;
    var totalBelumDibuat = naskahList.filter(function(n) { return n.status === 'Belum Dibuat'; }).length;

    return {
      stats: {
        totalJudul: totalJudul,
        totalNaskah: totalNaskah,
        totalSudahDibuat: totalSudahDibuat,
        totalSudahUpload: totalSudahUpload,
        totalBelumDibuat: totalBelumDibuat,
        totalPart: partList.length
      },
      naskah: naskahList,
      parts: partList,
      settings: settings
    };
  } catch (err) {
    throw new Error('Gagal memuat data dashboard: ' + err.message);
  }
}

function getAllNaskah(token) {
  requireAuth_(token);
  return readAllNaskahRows_();
}

function getNaskahById(token, id) {
  requireAuth_(token);
  var targetId = cleanStr_(id).trim();
  var list = readAllNaskahRows_();
  var found = list.filter(function(n) { return n.id === targetId; })[0] || null;
  if (!found) return null;
  var parts = getPartsByNaskahId(token, targetId);
  return { naskah: found, parts: parts };
}

function getPartsByNaskahId(token, idNaskah) {
  requireAuth_(token);
  var target = cleanStr_(idNaskah).trim();
  return readAllPartRows_()
    .filter(function(p) { return p.idNaskah === target; })
    .sort(function(a, b) { return a.urutan - b.urutan; });
}

function generatePartFinalText_(part, idxFallback) {
  var sections = [];
  var nomor = part.nomorPart || idxFallback || 1;
  var judulPart = cleanStr_(part.judulPart).trim();
  var subjudulPart = cleanStr_(part.subjudulPart).trim();
  var deskripsiPart = cleanStr_(part.deskripsiPart).trim();
  var isiTeks = cleanStr_(part.isiTeks).trim();
  var naskah = cleanStr_(part.naskah).trim();

  sections.push(judulPart ? 'PART ' + nomor + ': ' + judulPart : 'PART ' + nomor);
  if (subjudulPart) sections.push('SUBJUDUL PART:\\n' + subjudulPart);
  if (deskripsiPart) sections.push('DESKRIPSI PART:\\n' + deskripsiPart);
  if (isiTeks) sections.push('ISI TEKS:\\n' + isiTeks);
  if (naskah) sections.push('NASKAH:\\n' + naskah);

  return sections.join('\\n\\n');
}

function generateCaption_(naskahObj) {
  var parts = [
    cleanStr_(naskahObj.judul).trim(),
    cleanStr_(naskahObj.subjudul).trim(),
    cleanStr_(naskahObj.deskripsi).trim()
  ].filter(function(x) { return x.length > 0; });
  return parts.join('\\n\\n');
}

function generateFinalText(naskahObj, partsArray) {
  var sections = [];
  var judul = cleanStr_(naskahObj.judul).trim();
  var subjudul = cleanStr_(naskahObj.subjudul).trim();
  var deskripsi = cleanStr_(naskahObj.deskripsi).trim();
  var isiTeks = cleanStr_(naskahObj.isiTeks).trim();
  var naskah = cleanStr_(naskahObj.naskah).trim();

  if (judul) sections.push('JUDUL: ' + judul);
  if (subjudul) sections.push('SUBJUDUL:\\n' + subjudul);
  if (deskripsi) sections.push('DESKRIPSI:\\n' + deskripsi);
  if (isiTeks) sections.push('ISI TEKS:\\n' + isiTeks);
  if (naskah) sections.push('NASKAH:\\n' + naskah);

  if (naskahObj.modePart === 'Menggunakan Part' && partsArray && partsArray.length > 0) {
    var sorted = partsArray.slice().sort(function(a, b) { return a.urutan - b.urutan; });
    sorted.forEach(function(part, idx) {
      var partText = generatePartFinalText_(part, idx + 1);
      if (partText) sections.push(partText);
    });
  }

  return sections.join('\\n\\n');
}

function saveNaskah(token, payload) {
  requireAuth_(token);
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var judul = cleanStr_(payload.judul).trim();
    if (!judul) throw new Error('Judul wajib diisi.');

    var ss = getSpreadsheet_();
    var sheet = ss.getSheetByName(CONFIG.SHEETS.NASKAH);
    if (!sheet) {
      sheet = ensureSheetWithHeader_(ss, CONFIG.SHEETS.NASKAH, CONFIG.HEADERS.NASKAH);
    } else if (sheet.getLastColumn() < CONFIG.HEADERS.NASKAH.length) {
      sheet.getRange(1, 1, 1, CONFIG.HEADERS.NASKAH.length).setValues([CONFIG.HEADERS.NASKAH]);
      sheet.getRange(1, 1, 1, CONFIG.HEADERS.NASKAH.length).setFontWeight('bold');
    }
    var id = cleanStr_(payload.id).trim() || 'NSK-' + Utilities.getUuid();
    var now = new Date().toISOString();

    var allRows = sheet.getDataRange().getValues();
    var existingRowIdx = -1;
    var existingCreated = '';
    for (var i = 1; i < allRows.length; i++) {
      if (cleanStr_(allRows[i][0]).trim() === id) {
        existingRowIdx = i + 1;
        existingCreated = cleanStr_(allRows[i][9]);
        break;
      }
    }

    var modePart = payload.modePart === 'Menggunakan Part' ? 'Menggunakan Part' : 'Tanpa Part';
    var status = ['Belum Dibuat', 'Sudah Dibuat', 'Sudah Upload'].indexOf(payload.status) !== -1
      ? payload.status
      : 'Belum Dibuat';

    var parts = readAllPartRows_().filter(function(p) { return p.idNaskah === id; });

    var item = {
      id: id,
      judul: judul,
      subjudul: cleanStr_(payload.subjudul),
      deskripsi: cleanStr_(payload.deskripsi),
      isiTeks: cleanStr_(payload.isiTeks),
      naskah: cleanStr_(payload.naskah),
      finalTeks: '',
      modePart: modePart,
      status: status,
      tanggalDibuat: existingCreated || now,
      tanggalDiperbarui: now,
      caption: ''
    };
    item.caption = generateCaption_(item);
    item.finalTeks = generateFinalText(item, parts);

    var rowValues = [
      item.id, item.judul, item.subjudul, item.deskripsi, item.isiTeks,
      item.naskah, item.finalTeks, item.modePart, item.status,
      item.tanggalDibuat, item.tanggalDiperbarui, item.caption
    ];

    if (existingRowIdx !== -1) {
      sheet.getRange(existingRowIdx, 1, 1, rowValues.length).setValues([rowValues]);
    } else {
      sheet.appendRow(rowValues);
    }

    return item;
  } finally {
    lock.releaseLock();
  }
}

function updateNaskah(token, payload) {
  if (!payload || !cleanStr_(payload.id).trim()) {
    throw new Error('ID Naskah wajib disertakan untuk pembaruan.');
  }
  return saveNaskah(token, payload);
}

function updateStatus(token, id, status) {
  requireAuth_(token);
  if (['Belum Dibuat', 'Sudah Dibuat', 'Sudah Upload'].indexOf(status) === -1) {
    throw new Error('Status tidak valid.');
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = getSpreadsheet_().getSheetByName(CONFIG.SHEETS.NASKAH);
    var rows = sheet.getDataRange().getValues();
    var targetId = cleanStr_(id).trim();
    var now = new Date().toISOString();

    for (var i = 1; i < rows.length; i++) {
      if (cleanStr_(rows[i][0]).trim() === targetId) {
        sheet.getRange(i + 1, 9).setValue(status);
        sheet.getRange(i + 1, 11).setValue(now);
        return { success: true, id: targetId, status: status, tanggalDiperbarui: now };
      }
    }
    throw new Error('Naskah tidak ditemukan.');
  } finally {
    lock.releaseLock();
  }
}

function safeDeleteSheetRow_(sheet, rowNumber) {
  var frozen = sheet.getFrozenRows();
  if (sheet.getMaxRows() <= Math.max(2, frozen + 1)) {
    sheet.insertRowAfter(sheet.getMaxRows());
  }
  sheet.deleteRow(rowNumber);
}

function deleteNaskah(token, id) {
  requireAuth_(token);
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = getSpreadsheet_();
    var naskahSheet = ss.getSheetByName(CONFIG.SHEETS.NASKAH);
    if (!naskahSheet) throw new Error('Sheet NASKAH tidak ditemukan.');
    var partSheet = ss.getSheetByName(CONFIG.SHEETS.PART);
    var targetId = cleanStr_(id).trim();

    if (partSheet && partSheet.getLastRow() > 1) {
      var partRows = partSheet.getDataRange().getValues();
      for (var p = partRows.length - 1; p >= 1; p--) {
        if (cleanStr_(partRows[p][1]).trim() === targetId) {
          safeDeleteSheetRow_(partSheet, p + 1);
        }
      }
    }

    var naskahRows = naskahSheet.getDataRange().getValues();
    for (var i = naskahRows.length - 1; i >= 1; i--) {
      if (cleanStr_(naskahRows[i][0]).trim() === targetId) {
        safeDeleteSheetRow_(naskahSheet, i + 1);
        return { success: true, deletedId: targetId };
      }
    }

    throw new Error('Naskah tidak ditemukan.');
  } finally {
    lock.releaseLock();
  }
}

function savePart(token, payload) {
  requireAuth_(token);
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var idNaskah = cleanStr_(payload.idNaskah).trim();
    var judulPart = cleanStr_(payload.judulPart).trim();
    if (!idNaskah || !judulPart) {
      throw new Error('ID Naskah dan Judul Part wajib diisi.');
    }

    var ss = getSpreadsheet_();
    var partSheet = ss.getSheetByName(CONFIG.SHEETS.PART);
    var idPart = cleanStr_(payload.idPart).trim() || 'PRT-' + Utilities.getUuid();

    var rows = partSheet.getDataRange().getValues();
    var existingRowIdx = -1;
    var parentCount = 0;
    for (var i = 1; i < rows.length; i++) {
      if (cleanStr_(rows[i][1]).trim() === idNaskah) parentCount++;
      if (cleanStr_(rows[i][0]).trim() === idPart) existingRowIdx = i + 1;
    }

    var nomor = existingRowIdx !== -1
      ? Number(rows[existingRowIdx - 1][2]) || 1
      : parentCount + 1;
    var urutan = existingRowIdx !== -1
      ? Number(rows[existingRowIdx - 1][9]) || nomor
      : parentCount + 1;

    var partObj = {
      idPart: idPart,
      idNaskah: idNaskah,
      nomorPart: nomor,
      judulPart: judulPart,
      subjudulPart: cleanStr_(payload.subjudulPart),
      deskripsiPart: cleanStr_(payload.deskripsiPart),
      isiTeks: cleanStr_(payload.isiTeks),
      naskah: cleanStr_(payload.naskah),
      finalTeks: '',
      urutan: urutan
    };
    partObj.finalTeks = generatePartFinalText_(partObj, nomor);

    var rowValues = [
      partObj.idPart, partObj.idNaskah, partObj.nomorPart, partObj.judulPart,
      partObj.subjudulPart, partObj.deskripsiPart, partObj.isiTeks,
      partObj.naskah, partObj.finalTeks, partObj.urutan
    ];

    if (existingRowIdx !== -1) {
      partSheet.getRange(existingRowIdx, 1, 1, rowValues.length).setValues([rowValues]);
    } else {
      partSheet.appendRow(rowValues);
    }

    syncParentNaskahFinal_(ss, idNaskah);
    return partObj;
  } finally {
    lock.releaseLock();
  }
}

function updatePart(token, payload) {
  if (!payload || !cleanStr_(payload.idPart).trim()) {
    throw new Error('ID Part wajib disertakan.');
  }
  return savePart(token, payload);
}

function reorderParts(token, idNaskah, orderedPartIds) {
  requireAuth_(token);
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = getSpreadsheet_();
    var partSheet = ss.getSheetByName(CONFIG.SHEETS.PART);
    var rows = partSheet.getDataRange().getValues();

    orderedPartIds.forEach(function(partId, idx) {
      for (var i = 1; i < rows.length; i++) {
        if (cleanStr_(rows[i][0]).trim() === partId && cleanStr_(rows[i][1]).trim() === idNaskah) {
          var nomor = idx + 1;
          var updatedObj = {
            nomorPart: nomor,
            judulPart: cleanStr_(rows[i][3]),
            subjudulPart: cleanStr_(rows[i][4]),
            deskripsiPart: cleanStr_(rows[i][5]),
            isiTeks: cleanStr_(rows[i][6]),
            naskah: cleanStr_(rows[i][7])
          };
          partSheet.getRange(i + 1, 3).setValue(nomor);
          partSheet.getRange(i + 1, 9).setValue(generatePartFinalText_(updatedObj, nomor));
          partSheet.getRange(i + 1, 10).setValue(nomor);
          break;
        }
      }
    });

    syncParentNaskahFinal_(ss, idNaskah);
    return { success: true };
  } finally {
    lock.releaseLock();
  }
}

function deletePart(token, idPart) {
  requireAuth_(token);
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = getSpreadsheet_();
    var partSheet = ss.getSheetByName(CONFIG.SHEETS.PART);
    var rows = partSheet.getDataRange().getValues();
    var targetPart = cleanStr_(idPart).trim();
    var parentId = '';

    for (var i = 1; i < rows.length; i++) {
      if (cleanStr_(rows[i][0]).trim() === targetPart) {
        parentId = cleanStr_(rows[i][1]).trim();
        safeDeleteSheetRow_(partSheet, i + 1);
        break;
      }
    }

    if (!parentId) throw new Error('Part tidak ditemukan.');

    var remaining = readAllPartRows_().filter(function(p) { return p.idNaskah === parentId; });
    var updatedRows = partSheet.getDataRange().getValues();
    remaining.forEach(function(p, idx) {
      for (var r = 1; r < updatedRows.length; r++) {
        if (cleanStr_(updatedRows[r][0]).trim() === p.idPart) {
          var nomor = idx + 1;
          var regenerated = generatePartFinalText_({
            nomorPart: nomor,
            judulPart: p.judulPart,
            subjudulPart: p.subjudulPart,
            deskripsiPart: p.deskripsiPart,
            isiTeks: p.isiTeks,
            naskah: p.naskah
          }, nomor);
          partSheet.getRange(r + 1, 3).setValue(nomor);
          partSheet.getRange(r + 1, 9).setValue(regenerated);
          partSheet.getRange(r + 1, 10).setValue(nomor);
          break;
        }
      }
    });

    syncParentNaskahFinal_(ss, parentId);
    return { success: true, deletedPartId: targetPart, parentId: parentId };
  } finally {
    lock.releaseLock();
  }
}

function getFinalText(token, id) {
  requireAuth_(token);
  var detail = getNaskahById(token, id);
  if (!detail) throw new Error('Naskah tidak ditemukan.');
  return generateFinalText(detail.naskah, detail.parts);
}

function syncParentNaskahFinal_(ss, idNaskah) {
  var naskahSheet = ss.getSheetByName(CONFIG.SHEETS.NASKAH);
  var rows = naskahSheet.getDataRange().getValues();
  var parts = readAllPartRows_().filter(function(p) { return p.idNaskah === idNaskah; });

  for (var i = 1; i < rows.length; i++) {
    if (cleanStr_(rows[i][0]).trim() === idNaskah) {
      var obj = {
        judul: cleanStr_(rows[i][1]),
        subjudul: cleanStr_(rows[i][2]),
        deskripsi: cleanStr_(rows[i][3]),
        isiTeks: cleanStr_(rows[i][4]),
        naskah: cleanStr_(rows[i][5]),
        modePart: cleanStr_(rows[i][7])
      };
      var finalTeks = generateFinalText(obj, parts);
      var captionText = generateCaption_(obj);
      naskahSheet.getRange(i + 1, 7).setValue(finalTeks);
      naskahSheet.getRange(i + 1, 11).setValue(new Date().toISOString());
      naskahSheet.getRange(i + 1, 12).setValue(captionText);
      break;
    }
  }
}

function readAllNaskahRows_() {
  var sheet = getSpreadsheet_().getSheetByName(CONFIG.SHEETS.NASKAH);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  var values = sheet.getDataRange().getValues();
  var items = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    var id = cleanStr_(r[0]).trim();
    if (!id) continue;
    var judul = cleanStr_(r[1]);
    var subjudul = cleanStr_(r[2]);
    var deskripsi = cleanStr_(r[3]);
    var rawCaption = cleanStr_(r[11]);
    items.push({
      id: id,
      judul: judul,
      subjudul: subjudul,
      deskripsi: deskripsi,
      isiTeks: cleanStr_(r[4]),
      naskah: cleanStr_(r[5]),
      finalTeks: cleanStr_(r[6]),
      modePart: cleanStr_(r[7]) === 'Menggunakan Part' ? 'Menggunakan Part' : 'Tanpa Part',
      status: cleanStr_(r[8]) || 'Belum Dibuat',
      tanggalDibuat: cleanStr_(r[9]),
      tanggalDiperbarui: cleanStr_(r[10]),
      caption: rawCaption || generateCaption_({ judul: judul, subjudul: subjudul, deskripsi: deskripsi })
    });
  }
  return items;
}

function readAllPartRows_() {
  var sheet = getSpreadsheet_().getSheetByName(CONFIG.SHEETS.PART);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  var values = sheet.getDataRange().getValues();
  var items = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    var idPart = cleanStr_(r[0]).trim();
    if (!idPart) continue;
    items.push({
      idPart: idPart,
      idNaskah: cleanStr_(r[1]).trim(),
      nomorPart: Number(r[2]) || i,
      judulPart: cleanStr_(r[3]),
      subjudulPart: cleanStr_(r[4]),
      deskripsiPart: cleanStr_(r[5]),
      isiTeks: cleanStr_(r[6]),
      naskah: cleanStr_(r[7]),
      finalTeks: cleanStr_(r[8]),
      urutan: Number(r[9]) || Number(r[2]) || i
    });
  }
  return items.sort(function(a, b) { return a.urutan - b.urutan; });
}

function readAllSettings_() {
  var sheet = getSpreadsheet_().getSheetByName(CONFIG.SHEETS.PENGATURAN);
  var out = {};
  if (!sheet || sheet.getLastRow() <= 1) return out;
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    var k = cleanStr_(values[i][0]).trim();
    if (k) out[k] = cleanStr_(values[i][1]);
  }
  return out;
}

function saveSettings(token, incoming) {
  requireAuth_(token);
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = getSpreadsheet_();
    var sheet = ensureSheetWithHeader_(ss, CONFIG.SHEETS.PENGATURAN, CONFIG.HEADERS.PENGATURAN);
    var merged = readAllSettings_();
    if (incoming && typeof incoming === 'object') {
      Object.keys(incoming).forEach(function(k) {
        var cleanKey = cleanStr_(k).trim();
        if (cleanKey) {
          merged[cleanKey] = cleanStr_(incoming[k]);
        }
      });
    }

    var rows = [CONFIG.HEADERS.PENGATURAN];
    Object.keys(merged).forEach(function(k) {
      rows.push([k, merged[k]]);
    });

    sheet.clearContents();
    sheet.getRange(1, 1, rows.length, 2).setValues(rows);
    sheet.getRange(1, 1, 1, 2).setFontWeight('bold');
    sheet.setFrozenRows(1);

    return { success: true, settings: merged };
  } finally {
    lock.releaseLock();
  }
}
`;
}

export function buildGasIndexHtmlTemplate(): string {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>NaskahStudio — Manajemen Naskah & Konten</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@600;700;800&family=Roboto:ital,wght@0,400;0,500;0,700;1,400&display=swap" rel="stylesheet" />
  <style>
    :root {
      --bg: #F4F6F9;
      --sidebar: #172554;
      --primary: #2563EB;
      --success: #93C47D;
      --light-success: #D9EAD3;
      --text: #1E293B;
      --heading: #0F172A;
      --white: #FFFFFF;
      --border: #E2E8F0;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: 'Roboto', system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); line-height: 1.6; -webkit-font-smoothing: antialiased; }
    h1, h2, h3, h4, .brand-title { font-family: 'Montserrat', system-ui, -apple-system, sans-serif; color: var(--heading); letter-spacing: -0.015em; }
    .hidden { display: none !important; }
    .btn { border: 1px solid #CBD5E1; background: var(--white); color: var(--text); padding: 8px 14px; border-radius: 8px; cursor: pointer; font-family: 'Roboto', sans-serif; font-size: 13px; font-weight: 500; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; transition: background-color 0.15s ease, border-color 0.15s ease; }
    .btn:hover:not(:disabled) { background: #F8FAFC; border-color: #94A3B8; }
    .btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-primary { background: var(--primary); color: #fff; border-color: var(--primary); font-weight: 600; }
    .btn-primary:hover:not(:disabled) { background: #1D4ED8; border-color: #1D4ED8; }
    .btn-dark { background: var(--sidebar); color: #fff; border-color: var(--sidebar); font-weight: 600; }
    .btn-dark:hover:not(:disabled) { background: #1E3A8A; }
    .btn-danger { background: #FEF2F2; color: #B91C1C; border-color: #FECACA; font-weight: 500; }
    .btn-danger:hover:not(:disabled) { background: #FEE2E2; border-color: #FCA5A5; }
    .btn-sm { padding: 5px 10px; font-size: 12px; }
    .card { background: var(--white); border: 1px solid var(--border); border-radius: 12px; padding: 20px; }
    input, textarea, select { width: 100%; padding: 9px 12px; border: 1px solid #CBD5E1; border-radius: 8px; font-size: 14px; line-height: 1.6; font-family: 'Roboto', sans-serif; color: var(--text); background: #fff; }
    input:focus, textarea:focus, select:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 2px rgba(37,99,235,0.12); }
    label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 5px; color: var(--heading); }
    .layout { display: flex; min-height: 100vh; }
    .sidebar { width: 245px; background: var(--sidebar); color: #fff; padding: 20px 14px; flex-shrink: 0; display: flex; flex-direction: column; justify-content: space-between; }
    .nav-btn { width: 100%; text-align: left; background: transparent; border: none; color: #CBD5E1; padding: 10px 12px; border-radius: 8px; cursor: pointer; font-family: 'Roboto', sans-serif; font-size: 14px; font-weight: 500; margin-bottom: 4px; display: block; }
    .nav-btn.active, .nav-btn:hover { background: var(--primary); color: #fff; }
    .main { flex: 1; padding: 24px; max-width: 1360px; margin: 0 auto; width: 100%; }
    .topbar { background: #fff; border-bottom: 1px solid var(--border); padding: 12px 24px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .grid-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-bottom: 20px; }
    .grid-2 { display: grid; grid-template-columns: 1.15fr 0.85fr; gap: 20px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { padding: 12px 12px; border-bottom: 1px solid var(--border); text-align: left; vertical-align: middle; line-height: 1.55; }
    th { background: #F8FAFC; font-family: 'Montserrat', sans-serif; font-size: 12px; font-weight: 700; color: #475569; }
    tr.status-Belum { background: #FFFFFF; }
    tr.status-Dibuat { background: #D9EAD3; }
    tr.status-Upload { background: #93C47D; color: #14230E; }
    .caption-preview { white-space: pre-wrap; background: #EFF6FF; padding: 12px 14px; border-radius: 8px; border: 1px solid #DBEAFE; font-family: 'Roboto', sans-serif; font-size: 13.5px; line-height: 1.7; color: #1E293B; margin: 0; }
    .caption-clamp { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; white-space: pre-line; font-size: 12.5px; line-height: 1.55; max-width: 260px; }
    pre.final-box { white-space: pre-wrap; background: #F8FAFC; padding: 16px; border-radius: 8px; border: 1px solid var(--border); font-family: 'Roboto', sans-serif; font-size: 14.5px; line-height: 1.75; color: #1E293B; max-height: 540px; overflow-y: auto; margin: 0; }
    .modal-backdrop { position: fixed; inset: 0; background: rgba(15,23,42,0.5); display: flex; align-items: center; justify-content: center; padding: 16px; z-index: 1000; }
    .toast { position: fixed; right: 16px; bottom: 16px; background: var(--sidebar); color: #fff; padding: 12px 16px; border-radius: 8px; font-size: 13px; z-index: 1100; box-shadow: 0 8px 20px rgba(0,0,0,0.15); }
    .toast.error { background: #991B1B; }
    .toast.success { background: #166534; }
    .muted-meta { font-size: 12px; color: #64748B; font-variant-numeric: tabular-nums; }
    .part-card { border: 1px solid var(--border); border-radius: 10px; padding: 14px; margin-top: 10px; background: #F8FAFC; }
    @media (max-width: 900px) {
      .layout { flex-direction: column; }
      .sidebar { width: 100%; }
      .grid-2 { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <!-- LOGIN / SETUP -->
  <div id="authScreen" style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px;">
    <div class="card" style="width:100%;max-width:410px;padding:28px;">
      <p style="margin:0 0 4px;font-size:12px;font-weight:700;color:var(--primary);">NaskahStudio</p>
      <h2 id="authTitle" style="margin:0 0 6px;">Login Administrator</h2>
      <p id="authSubtitle" style="margin:0 0 18px;font-size:13px;color:#4B5563;">Masukkan username dan password administrator.</p>
      <div id="authError" class="hidden" style="background:#FEF2F2;color:#B91C1C;border:1px solid #FECACA;padding:9px 12px;border-radius:8px;font-size:13px;margin-bottom:14px;"></div>
      <form id="authForm">
        <div style="margin-bottom:12px;">
          <label for="loginUser">Username</label>
          <input id="loginUser" type="text" value="administrator" required />
        </div>
        <div style="margin-bottom:16px;">
          <label for="loginPass">Password</label>
          <input id="loginPass" type="password" placeholder="Masukkan password" required />
        </div>
        <button id="authSubmitBtn" class="btn btn-primary" style="width:100%;justify-content:center;" type="submit">Masuk Dashboard</button>
      </form>
    </div>
  </div>

  <!-- MAIN WORKSPACE -->
  <div id="appScreen" class="layout hidden">
    <aside class="sidebar">
      <div>
        <div style="padding:4px 8px 18px;border-bottom:1px solid rgba(255,255,255,0.12);margin-bottom:14px;">
          <strong style="font-size:17px;">NaskahStudio</strong>
          <div style="font-size:11px;color:#93C5FD;margin-top:2px;">Google Sheets Database</div>
        </div>
        <button class="nav-btn active" data-nav="dashboard" onclick="showView('dashboard', this)">Dashboard</button>
        <button class="nav-btn" data-nav="form" onclick="openForm(null, this)">Tambah Naskah</button>
        <button class="nav-btn" data-nav="isiteks" onclick="showView('isiteks', this)">Isi Teks</button>
        <button class="nav-btn" data-nav="list" onclick="showView('list', this)">Daftar Naskah</button>
        <button class="nav-btn" data-nav="parts" onclick="showView('parts', this)">Manajemen Part</button>
        <button class="nav-btn" data-nav="final" onclick="showView('final', this)">Final Seluruh Teks</button>
        <button class="nav-btn" data-nav="settings" onclick="showView('settings', this)">Pengaturan</button>
      </div>
      <div style="border-top:1px solid rgba(255,255,255,0.12);padding-top:14px;">
        <div id="activeUserLabel" style="font-size:12px;color:#CBD5E1;margin-bottom:10px;padding:0 4px;">administrator</div>
        <button class="btn" style="width:100%;justify-content:center;background:rgba(255,255,255,0.1);color:#fff;border-color:rgba(255,255,255,0.2);" onclick="doLogout()">Keluar</button>
      </div>
    </aside>

    <div style="flex:1;min-width:0;display:flex;flex-direction:column;">
      <header class="topbar">
        <div id="topbarTitle" style="font-weight:700;font-size:14px;">Dashboard</div>
        <div style="display:flex;align-items:center;gap:10px;">
          <span id="loadingIndicator" class="muted-meta hidden">Memproses data...</span>
          <button class="btn btn-sm" onclick="refreshData()">Sinkronkan Spreadsheet</button>
        </div>
      </header>

      <main class="main">
        <!-- DASHBOARD -->
        <div id="view-dashboard">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px;flex-wrap:wrap;">
            <h1 style="margin:0;font-size:22px;">Ringkasan Manajemen Naskah</h1>
            <button class="btn btn-primary" onclick="openForm(null, document.querySelector('[data-nav=form]'))">+ Tambah Naskah</button>
          </div>
          <div id="statsGrid" class="grid-stats"></div>
          <div class="card">
            <h3 style="margin:0 0 12px;font-size:16px;">Naskah Terbaru</h3>
            <div style="overflow-x:auto;"><table id="dashTable"></table></div>
          </div>
        </div>

        <!-- DAFTAR NASKAH -->
        <div id="view-list" class="hidden">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;flex-wrap:wrap;">
            <h1 style="margin:0;font-size:22px;">Daftar Naskah</h1>
            <button class="btn btn-primary" onclick="openForm(null, document.querySelector('[data-nav=form]'))">+ Tambah Naskah</button>
          </div>
          <div class="card" style="margin-bottom:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;">
            <input id="searchInput" type="text" placeholder="Cari judul..." oninput="currentPage=1;renderList()" />
            <select id="statusFilter" onchange="currentPage=1;renderList()">
              <option value="Semua">Semua Status</option>
              <option value="Belum Dibuat">Belum Dibuat</option>
              <option value="Sudah Dibuat">Sudah Dibuat</option>
              <option value="Sudah Upload">Sudah Upload</option>
            </select>
            <input id="dateFrom" type="date" onchange="currentPage=1;renderList()" title="Dari tanggal" />
            <input id="dateTo" type="date" onchange="currentPage=1;renderList()" title="Sampai tanggal" />
            <select id="sortOrder" onchange="renderList()">
              <option value="tanggal_desc">Tanggal Terbaru</option>
              <option value="tanggal_asc">Tanggal Terlama</option>
              <option value="judul_asc">Judul A-Z</option>
              <option value="judul_desc">Judul Z-A</option>
            </select>
          </div>
          <div class="card" style="overflow-x:auto;">
            <table id="listTable"></table>
            <div id="paginationBar" style="display:flex;justify-content:space-between;align-items:center;padding-top:12px;font-size:12px;color:#4B5563;"></div>
          </div>
        </div>

        <!-- FORM INPUT & EDIT NASKAH -->
        <div id="view-form" class="hidden">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;flex-wrap:wrap;">
            <div>
              <h1 id="formHeading" style="margin:0;font-size:22px;">Tambah Naskah</h1>
              <div id="autosaveStatus" class="muted-meta" style="margin-top:3px;">Siap menyimpan ke Spreadsheet</div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="btn" onclick="showView('list', document.querySelector('[data-nav=list]'))">Kembali</button>
              <button id="formDeleteBtn" class="btn btn-danger hidden" onclick="confirmDeleteNaskah(document.getElementById('fId').value)">Hapus Naskah</button>
              <button class="btn btn-primary" onclick="saveCurrentNaskah(false)">Simpan ke Spreadsheet</button>
            </div>
          </div>

          <div class="grid-2">
            <div>
              <div class="card" style="margin-bottom:16px;">
                <input type="hidden" id="fId" />
                <div style="display:grid;grid-template-columns:2fr 1fr;gap:12px;margin-bottom:12px;">
                  <div><label>Judul *</label><input id="fJudul" oninput="onFormEdited()" placeholder="Judul naskah" /></div>
                  <div><label>Status</label><select id="fStatus" onchange="onFormEdited()"><option>Belum Dibuat</option><option>Sudah Dibuat</option><option>Sudah Upload</option></select></div>
                </div>
                <div style="margin-bottom:12px;"><label>Subjudul (Opsional)</label><input id="fSubjudul" oninput="onFormEdited()" /></div>
                <div style="margin-bottom:12px;"><label>Deskripsi (Opsional)</label><textarea id="fDeskripsi" rows="2" oninput="onFormEdited()"></textarea></div>
                <div style="margin-bottom:12px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                    <label style="margin:0;">Isi Teks</label>
                    <div style="display:flex;align-items:center;gap:10px;">
                      <button type="button" class="btn btn-sm" onclick="applyDefaultToFormIsi()">Terapkan Default</button>
                      <span id="isiCounter" class="muted-meta">0 kata · 0 karakter</span>
                    </div>
                  </div>
                  <textarea id="fIsiTeks" rows="4" oninput="onFormEdited()" style="margin-top:5px;"></textarea>
                </div>
                <div style="margin-bottom:12px;">
                  <div style="display:flex;justify-content:space-between;"><label>Naskah</label><span id="naskahCounter" class="muted-meta">0 kata · 0 karakter</span></div>
                  <textarea id="fNaskah" rows="6" oninput="onFormEdited()"></textarea>
                </div>
                <div>
                  <label>Mode Part</label>
                  <select id="fModePart" onchange="onModePartChanged()">
                    <option value="Tanpa Part">Tanpa Part</option>
                    <option value="Menggunakan Part">Menggunakan Part</option>
                  </select>
                </div>
              </div>

              <!-- PART SECTION IN FORM -->
              <div id="formPartSection" class="card hidden">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                  <strong style="font-size:15px;">Pengelolaan Part</strong>
                  <button class="btn btn-dark btn-sm" onclick="openInlinePartEditor(null)">+ Tambah Part</button>
                </div>

                <div id="inlinePartEditor" class="hidden" style="background:#EFF6FF;border:1px solid #BFDBFE;padding:12px;border-radius:8px;margin-bottom:12px;">
                  <input type="hidden" id="fpIdPart" />
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
                    <div><label>Judul Part *</label><input id="fpJudul" /></div>
                    <div><label>Subjudul Part</label><input id="fpSubjudul" /></div>
                  </div>
                  <div style="margin-bottom:8px;"><label>Deskripsi Part</label><textarea id="fpDeskripsi" rows="2"></textarea></div>
                  <div style="margin-bottom:8px;"><label>Isi Teks Part</label><textarea id="fpIsi" rows="3"></textarea></div>
                  <div style="margin-bottom:10px;"><label>Naskah Part</label><textarea id="fpNaskah" rows="4"></textarea></div>
                  <div style="display:flex;justify-content:flex-end;gap:8px;">
                    <button class="btn btn-sm" onclick="closeInlinePartEditor()">Batal</button>
                    <button class="btn btn-primary btn-sm" onclick="saveInlinePart()">Simpan Part</button>
                  </div>
                </div>

                <div id="formPartsList"></div>
              </div>
            </div>

            <!-- LIVE CAPTION & FINAL PREVIEW -->
            <div style="display:flex;flex-direction:column;gap:14px;align-self:start;">
              <div class="card">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;">
                  <div>
                    <strong style="font-family:'Montserrat',sans-serif;">Caption Otomatis</strong>
                    <div class="muted-meta">Dari Judul, Subjudul &amp; Deskripsi</div>
                  </div>
                  <button class="btn btn-sm" onclick="copyText(getLiveCaptionText())">Salin Caption</button>
                </div>
                <pre id="liveCaptionBox" class="caption-preview"></pre>
              </div>

              <div class="card">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                  <strong style="font-family:'Montserrat',sans-serif;">Preview Final Seluruh Teks</strong>
                  <span id="finalCounter" class="muted-meta">0 kata · 0 karakter</span>
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
                  <button class="btn btn-dark btn-sm" onclick="copyText(getLivePreviewText())">Salin Seluruh Teks</button>
                  <button class="btn btn-sm" onclick="copyText(getCombinedIsi())">Salin Isi Teks</button>
                  <button class="btn btn-sm" onclick="copyText(getCombinedNaskah())">Salin Naskah</button>
                  <button class="btn btn-primary btn-sm" onclick="downloadTxt(document.getElementById('fJudul').value, getLivePreviewText())">Unduh TXT</button>
                </div>
                <pre id="livePreviewBox" class="final-box"></pre>
              </div>
            </div>
          </div>
        </div>

        <!-- DETAIL NASKAH -->
        <div id="view-detail" class="hidden">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:14px;flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:10px;">
              <button class="btn btn-sm" onclick="showView('list', document.querySelector('[data-nav=list]'))">Kembali</button>
              <h1 id="detailTitle" style="margin:0;font-size:20px;"></h1>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;" id="detailActions"></div>
          </div>
          <div class="grid-2">
            <div class="card" id="detailInfoCard"></div>
            <div class="card">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                <strong>Final Seluruh Teks</strong>
                <span id="detailCounter" class="muted-meta"></span>
              </div>
              <pre id="detailFinalBox" class="final-box"></pre>
            </div>
          </div>
        </div>

        <!-- MANAJEMEN PART -->
        <div id="view-parts" class="hidden">
          <h1 style="margin:0 0 14px;font-size:22px;">Manajemen Part</h1>
          <div class="card" style="margin-bottom:14px;">
            <label>Pilih Naskah Utama</label>
            <select id="partParentSelect" onchange="renderPartsManager()"></select>
          </div>
          <div id="partManagerArea" class="card"></div>
        </div>

        <!-- FINAL SELURUH TEKS -->
        <div id="view-final" class="hidden">
          <h1 style="margin:0 0 14px;font-size:22px;">Final Seluruh Teks</h1>
          <div class="card" style="margin-bottom:14px;">
            <label>Pilih Naskah</label>
            <select id="finalSelect" onchange="renderFinalView()"></select>
          </div>
          <div class="card">
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
              <button class="btn btn-sm" onclick="copyFinalCaption()">Salin Caption</button>
              <button class="btn btn-dark btn-sm" onclick="copyText(document.getElementById('finalViewerBox').textContent)">Salin Seluruh Teks</button>
              <button class="btn btn-sm" onclick="copyFinalOnlyIsi()">Salin Isi Teks</button>
              <button class="btn btn-sm" onclick="copyFinalOnlyNaskah()">Salin Naskah</button>
              <button class="btn btn-primary btn-sm" onclick="downloadCurrentFinal()">Unduh TXT</button>
            </div>
            <div style="margin-bottom:14px;">
              <div class="muted-meta" style="margin-bottom:5px;font-weight:600;">Caption (Judul, Subjudul &amp; Deskripsi)</div>
              <pre id="finalCaptionBox" class="caption-preview"></pre>
            </div>
            <pre id="finalViewerBox" class="final-box"></pre>
          </div>
        </div>

        <!-- ISI TEKS & TEMPLATE DEFAULT -->
        <div id="view-isiteks" class="hidden">
          <h1 style="margin:0 0 14px;font-size:22px;">Halaman Isi Teks &amp; Template Default</h1>
          <div class="card" style="margin-bottom:16px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
              <div>
                <strong style="font-size:15px;">Isi Teks Default (Otomatis Terisi pada Naskah Baru)</strong>
                <div class="muted-meta">Tersimpan di sheet PENGATURAN dan dapat diubah kapan saja.</div>
              </div>
              <button class="btn btn-dark btn-sm" onclick="saveDefaultIsiTeks()">Simpan Default Isi Teks</button>
            </div>
            <textarea id="defaultIsiTeksInput" rows="4" placeholder="Tulis template Isi Teks default..."></textarea>
          </div>

          <div class="card">
            <h3 style="margin-top:0;">Edit Isi Teks per Naskah</h3>
            <div style="margin-bottom:12px;">
              <label>Pilih Naskah</label>
              <select id="isiTeksNaskahSelect" onchange="loadSelectedIsiTeksEditor()"></select>
            </div>
            <div style="margin-bottom:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;flex-wrap:wrap;gap:8px;">
                <label style="margin:0;">Isi Teks</label>
                <span id="isiPageCounter" class="muted-meta">0 kata · 0 karakter</span>
              </div>
              <textarea id="isiTeksPageInput" rows="7" oninput="updateIsiPageCounter()"></textarea>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="btn btn-sm" onclick="applyDefaultToIsiPage()">Gunakan Default</button>
              <button class="btn btn-sm" onclick="copyText(document.getElementById('isiTeksPageInput').value)">Salin Isi Teks</button>
              <button class="btn btn-primary btn-sm" onclick="saveIsiTeksFromPage()">Simpan Isi Teks</button>
            </div>
          </div>
        </div>

        <!-- PENGATURAN -->
        <div id="view-settings" class="hidden">
          <h1 style="margin:0 0 14px;font-size:22px;">Pengaturan Aplikasi</h1>
          <div class="grid-2">
            <div class="card">
              <h3 style="margin-top:0;">Database Google Spreadsheet</h3>
              <p style="font-size:13px;color:#4B5563;">Pastikan sheet <strong>NASKAH</strong>, <strong>PART</strong>, dan <strong>PENGATURAN</strong> tersedia dengan header kolom yang benar.</p>
              <button class="btn btn-primary" onclick="reinitDatabase()">Inisialisasi / Verifikasi Sheet Otomatis</button>
            </div>
            <div class="card">
              <h3 style="margin-top:0;">Ganti Password Administrator</h3>
              <div style="margin-bottom:10px;"><label>Password Saat Ini</label><input id="curPass" type="password" /></div>
              <div style="margin-bottom:10px;"><label>Password Baru (min 8 karakter)</label><input id="newPass" type="password" /></div>
              <button class="btn btn-dark" onclick="submitChangePassword()">Perbarui Password</button>
            </div>
          </div>
        </div>
      </main>
    </div>
  </div>

  <!-- MODAL KONFIRMASI -->
  <div id="confirmModal" class="modal-backdrop hidden">
    <div class="card" style="max-width:420px;width:100%;">
      <h3 id="confirmTitle" style="margin:0 0 8px;font-size:16px;">Konfirmasi</h3>
      <p id="confirmDesc" style="margin:0 0 18px;font-size:13px;color:#4B5563;line-height:1.5;"></p>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button class="btn" onclick="closeConfirmModal()">Batal</button>
        <button id="confirmActionBtn" class="btn btn-danger">Hapus</button>
      </div>
    </div>
  </div>

  <div id="toast" class="toast hidden"></div>

  <script>
    var SESSION_TOKEN = '';
    var ADMIN_INITIALIZED = true;
    var STATE = { stats: {}, naskah: [], parts: [], settings: {} };
    var currentPage = 1;
    var pageSize = 10;
    var autosaveTimer = null;
    var autosaveInFlight = false;
    var confirmCallback = null;

    function setLoading(flag) {
      document.getElementById('loadingIndicator').classList.toggle('hidden', !flag);
    }

    function notify(msg, type) {
      var t = document.getElementById('toast');
      t.textContent = msg;
      t.className = 'toast ' + (type || '');
      t.classList.remove('hidden');
      setTimeout(function() { t.classList.add('hidden'); }, 3500);
    }

    function openConfirm(title, desc, btnLabel, onYes) {
      document.getElementById('confirmTitle').textContent = title;
      document.getElementById('confirmDesc').textContent = desc;
      var btn = document.getElementById('confirmActionBtn');
      btn.textContent = btnLabel || 'Hapus';
      confirmCallback = onYes;
      btn.onclick = function() {
        var cb = confirmCallback;
        closeConfirmModal();
        if (cb) cb();
      };
      document.getElementById('confirmModal').classList.remove('hidden');
    }

    function closeConfirmModal() {
      document.getElementById('confirmModal').classList.add('hidden');
      confirmCallback = null;
    }

    window.onload = function() {
      google.script.run.withSuccessHandler(function(res) {
        ADMIN_INITIALIZED = res.initialized;
        document.getElementById('loginUser').value = res.usernameHint || 'administrator';
        if (!ADMIN_INITIALIZED) {
          document.getElementById('authTitle').textContent = 'Inisialisasi Admin Awal';
          document.getElementById('authSubtitle').textContent = 'Buat password administrator awal (minimal 8 karakter).';
          document.getElementById('authSubmitBtn').textContent = 'Simpan & Masuk Dashboard';
        }
      }).getAdminSetupStatus();
    };

    document.getElementById('authForm').addEventListener('submit', function(e) {
      e.preventDefault();
      var u = document.getElementById('loginUser').value.trim();
      var p = document.getElementById('loginPass').value;
      var errBox = document.getElementById('authError');
      errBox.classList.add('hidden');

      if (!ADMIN_INITIALIZED) {
        google.script.run.withSuccessHandler(function() {
          ADMIN_INITIALIZED = true;
          performLogin(u, p);
        }).withFailureHandler(function(err) {
          errBox.textContent = err.message;
          errBox.classList.remove('hidden');
        }).initializeAdmin(u, p);
      } else {
        performLogin(u, p);
      }
    });

    function performLogin(u, p) {
      google.script.run.withSuccessHandler(function(res) {
        SESSION_TOKEN = res.token;
        document.getElementById('activeUserLabel').textContent = res.username;
        document.getElementById('authScreen').classList.add('hidden');
        document.getElementById('appScreen').classList.remove('hidden');
        refreshData();
      }).withFailureHandler(function(err) {
        var errBox = document.getElementById('authError');
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }).login(u, p);
    }

    function doLogout() {
      google.script.run.withSuccessHandler(function() {
        SESSION_TOKEN = '';
        document.getElementById('appScreen').classList.add('hidden');
        document.getElementById('authScreen').classList.remove('hidden');
        document.getElementById('loginPass').value = '';
      }).logout(SESSION_TOKEN);
    }

    function refreshData(cb) {
      setLoading(true);
      google.script.run.withSuccessHandler(function(data) {
        setLoading(false);
        STATE = data;
        renderDashboard();
        renderList();
        populateSelectors();
        renderFormPartsList();
        updateLivePreview();
        if (cb) cb();
      }).withFailureHandler(function(err) {
        setLoading(false);
        notify(err.message, 'error');
      }).getDashboardData(SESSION_TOKEN);
    }

    function showView(viewName, btn) {
      ['dashboard','list','form','isiteks','detail','parts','final','settings'].forEach(function(v) {
        document.getElementById('view-' + v).classList.add('hidden');
      });
      document.getElementById('view-' + viewName).classList.remove('hidden');
      var titles = {
        dashboard: 'Dashboard',
        list: 'Daftar Naskah',
        form: 'Input / Edit Naskah',
        isiteks: 'Isi Teks & Default',
        detail: 'Detail Naskah',
        parts: 'Manajemen Part',
        final: 'Final Seluruh Teks',
        settings: 'Pengaturan'
      };
      document.getElementById('topbarTitle').textContent = titles[viewName] || 'NaskahStudio';
      if (btn) {
        document.querySelectorAll('.nav-btn').forEach(function(b) { b.classList.remove('active'); });
        btn.classList.add('active');
      }
    }

    function statusClass(s) {
      if (s === 'Sudah Dibuat') return 'status-Dibuat';
      if (s === 'Sudah Upload') return 'status-Upload';
      return 'status-Belum';
    }

    function countWordsChars(txt) {
      var clean = String(txt || '');
      var trimmed = clean.trim();
      return {
        words: trimmed ? trimmed.split(/\\s+/).length : 0,
        chars: clean.length
      };
    }

    function fmtDate(iso) {
      if (!iso) return '-';
      var d = new Date(iso);
      if (isNaN(d.getTime())) return iso;
      return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
    }

    function renderDashboard() {
      var s = STATE.stats || {};
      var items = [
        ['Total Judul', s.totalJudul || 0],
        ['Total Naskah', s.totalNaskah || 0],
        ['Total Sudah Dibuat', s.totalSudahDibuat || 0],
        ['Total Sudah Upload', s.totalSudahUpload || 0],
        ['Total Belum Dibuat', s.totalBelumDibuat || 0],
        ['Total Part', s.totalPart || 0]
      ];
      document.getElementById('statsGrid').innerHTML = items.map(function(it) {
        return '<div class="card"><div class="muted-meta">' + it[0] + '</div><div style="font-size:24px;font-weight:700;margin-top:6px;font-variant-numeric:tabular-nums;">' + it[1] + '</div></div>';
      }).join('');

      var recent = STATE.naskah.slice().sort(function(a, b) {
        return new Date(b.tanggalDiperbarui || b.tanggalDibuat) - new Date(a.tanggalDiperbarui || a.tanggalDibuat);
      }).slice(0, 8);
      renderTable('dashTable', recent, 1);
    }

    function renderList() {
      var q = (document.getElementById('searchInput').value || '').toLowerCase();
      var st = document.getElementById('statusFilter').value;
      var dFrom = document.getElementById('dateFrom').value;
      var dTo = document.getElementById('dateTo').value;
      var sortBy = document.getElementById('sortOrder').value;

      var rows = STATE.naskah.filter(function(n) {
        if (q && n.judul.toLowerCase().indexOf(q) === -1 && (n.subjudul || '').toLowerCase().indexOf(q) === -1) return false;
        if (st !== 'Semua' && n.status !== st) return false;
        if (dFrom && new Date(n.tanggalDibuat) < new Date(dFrom + 'T00:00:00')) return false;
        if (dTo && new Date(n.tanggalDibuat) > new Date(dTo + 'T23:59:59')) return false;
        return true;
      }).sort(function(a, b) {
        if (sortBy === 'judul_asc') return a.judul.localeCompare(b.judul, 'id');
        if (sortBy === 'judul_desc') return b.judul.localeCompare(a.judul, 'id');
        var da = new Date(a.tanggalDibuat).getTime() || 0;
        var db = new Date(b.tanggalDibuat).getTime() || 0;
        return sortBy === 'tanggal_asc' ? da - db : db - da;
      });

      var totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
      if (currentPage > totalPages) currentPage = totalPages;
      var pageRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

      renderTable('listTable', pageRows, (currentPage - 1) * pageSize + 1);
      document.getElementById('paginationBar').innerHTML =
        '<span>Menampilkan ' + pageRows.length + ' dari ' + rows.length + ' naskah (Hal ' + currentPage + '/' + totalPages + ')</span>' +
        '<div style="display:flex;gap:6px;">' +
          '<button class="btn btn-sm" ' + (currentPage <= 1 ? 'disabled' : '') + ' onclick="currentPage--;renderList()">Sebelumnya</button>' +
          '<button class="btn btn-sm" ' + (currentPage >= totalPages ? 'disabled' : '') + ' onclick="currentPage++;renderList()">Berikutnya</button>' +
        '</div>';
    }

    function getCaptionForItem(n) {
      if (!n) return '';
      if ((n.caption || '').trim()) return n.caption.trim();
      var parts = [
        String(n.judul || '').trim(),
        String(n.subjudul || '').trim(),
        String(n.deskripsi || '').trim()
      ].filter(function(x) { return x.length > 0; });
      return parts.join('\\n\\n');
    }

    function renderTable(tableId, rows, startNo) {
      if (!rows.length) {
        document.getElementById(tableId).innerHTML = '<tbody><tr><td colspan="8" style="text-align:center;padding:24px;color:#6B7280;">Belum ada data naskah.</td></tr></tbody>';
        return;
      }
      var html = '<thead><tr><th>No</th><th>Judul</th><th>Subjudul</th><th>Caption</th><th>Part</th><th>Status</th><th>Tanggal Dibuat</th><th>Aksi</th></tr></thead><tbody>';
      rows.forEach(function(n, idx) {
        var pCount = STATE.parts.filter(function(p) { return p.idNaskah === n.id; }).length;
        var cap = getCaptionForItem(n);
        var safeId = escapeHtml(n.id);
        html += '<tr class="' + statusClass(n.status) + '">' +
          '<td class="muted-meta">' + (startNo + idx) + '</td>' +
          '<td><a href="#" data-id="' + safeId + '" onclick="openDetail(this.getAttribute(\\'data-id\\'));return false;" style="font-weight:700;color:#172554;text-decoration:none;">' + escapeHtml(n.judul) + '</a></td>' +
          '<td>' + escapeHtml(n.subjudul || '-') + '</td>' +
          '<td><div style="display:flex;align-items:flex-start;justify-content:space-between;gap:6px;"><span class="caption-clamp">' + escapeHtml(cap || '-') + '</span>' + (cap ? '<button class="btn btn-sm" data-id="' + safeId + '" onclick="copyCaptionById(this.getAttribute(\\'data-id\\'))">Salin</button>' : '') + '</div></td>' +
          '<td class="muted-meta">' + (n.modePart === 'Menggunakan Part' ? pCount + ' Part' : 'Tanpa Part') + '</td>' +
          '<td><select data-id="' + safeId + '" style="width:auto;padding:5px 8px;font-size:12px;" onchange="changeRowStatus(this.getAttribute(\\'data-id\\'), this.value)">' +
            '<option ' + (n.status === 'Belum Dibuat' ? 'selected' : '') + '>Belum Dibuat</option>' +
            '<option ' + (n.status === 'Sudah Dibuat' ? 'selected' : '') + '>Sudah Dibuat</option>' +
            '<option ' + (n.status === 'Sudah Upload' ? 'selected' : '') + '>Sudah Upload</option>' +
          '</select></td>' +
          '<td class="muted-meta">' + fmtDate(n.tanggalDibuat) + '</td>' +
          '<td style="white-space:nowrap;">' +
            '<button class="btn btn-sm" data-id="' + safeId + '" onclick="openDetail(this.getAttribute(\\'data-id\\'))">Detail</button> ' +
            '<button class="btn btn-sm" data-id="' + safeId + '" onclick="copyById(this.getAttribute(\\'data-id\\'))">Salin</button> ' +
            '<button class="btn btn-sm" data-id="' + safeId + '" onclick="openEdit(this.getAttribute(\\'data-id\\'))">Edit</button> ' +
            '<button class="btn btn-danger btn-sm" data-id="' + safeId + '" onclick="confirmDeleteNaskah(this.getAttribute(\\'data-id\\'))">Hapus</button>' +
          '</td>' +
        '</tr>';
      });
      html += '</tbody>';
      document.getElementById(tableId).innerHTML = html;
    }

    function changeRowStatus(id, status) {
      setLoading(true);
      google.script.run.withSuccessHandler(function() {
        notify('Status diperbarui menjadi "' + status + '".', 'success');
        refreshData();
      }).withFailureHandler(function(err) {
        setLoading(false);
        notify(err.message, 'error');
      }).updateStatus(SESSION_TOKEN, id, status);
    }

    function openDetail(id) {
      var n = STATE.naskah.filter(function(item) { return item.id === id; })[0];
      if (!n) return;
      var parts = STATE.parts.filter(function(p) { return p.idNaskah === id; });
      var cap = getCaptionForItem(n);
      var safeId = escapeHtml(n.id);
      document.getElementById('detailTitle').textContent = n.judul;
      document.getElementById('detailActions').innerHTML =
        '<button class="btn btn-sm" data-id="' + safeId + '" onclick="copyCaptionById(this.getAttribute(\\'data-id\\'))">Salin Caption</button>' +
        '<button class="btn btn-sm" data-id="' + safeId + '" onclick="copyText(getIsiByNaskahId(this.getAttribute(\\'data-id\\')))">Salin Isi Teks</button>' +
        '<button class="btn btn-sm" data-id="' + safeId + '" onclick="copyText(getNaskahOnlyById(this.getAttribute(\\'data-id\\')))">Salin Naskah</button>' +
        '<button class="btn btn-dark btn-sm" data-id="' + safeId + '" onclick="copyById(this.getAttribute(\\'data-id\\'))">Salin Final Seluruh Teks</button>' +
        '<button class="btn btn-primary btn-sm" data-id="' + safeId + '" onclick="downloadById(this.getAttribute(\\'data-id\\'))">Unduh TXT</button>' +
        '<button class="btn btn-sm" data-id="' + safeId + '" onclick="openEdit(this.getAttribute(\\'data-id\\'))">Edit</button>' +
        '<button class="btn btn-danger btn-sm" data-id="' + safeId + '" onclick="confirmDeleteNaskah(this.getAttribute(\\'data-id\\'))">Hapus</button>';

      var infoHtml =
        '<p><strong>Subjudul:</strong><br/>' + escapeHtml(n.subjudul || '-') + '</p>' +
        '<p><strong>Deskripsi:</strong><br/>' + escapeHtml(n.deskripsi || '-') + '</p>' +
        '<div style="margin:12px 0;"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;"><strong>Caption (Judul, Subjudul &amp; Deskripsi):</strong><button class="btn btn-sm" data-id="' + safeId + '" onclick="copyCaptionById(this.getAttribute(\\'data-id\\'))">Salin Caption</button></div><pre class="caption-preview">' + escapeHtml(cap || '-') + '</pre></div>' +
        '<p><strong>Isi Teks:</strong><br/><span style="white-space:pre-wrap;">' + escapeHtml(n.isiTeks || '-') + '</span></p>' +
        '<p><strong>Naskah:</strong><br/><span style="white-space:pre-wrap;">' + escapeHtml(n.naskah || '-') + '</span></p>' +
        '<p class="muted-meta">Status: ' + escapeHtml(n.status) + ' · Dibuat: ' + fmtDate(n.tanggalDibuat) + ' · Diperbarui: ' + fmtDate(n.tanggalDiperbarui) + '</p>';

      if (parts.length > 0) {
        infoHtml += '<hr style="border:none;border-top:1px solid #E5E7EB;margin:14px 0;"/><strong>Daftar Part (' + parts.length + ')</strong>';
        parts.forEach(function(p) {
          infoHtml += '<div class="part-card"><strong>Part ' + p.nomorPart + ': ' + escapeHtml(p.judulPart) + '</strong><pre style="white-space:pre-wrap;font-size:12px;margin:6px 0 0;">' + escapeHtml(p.finalTeks) + '</pre></div>';
        });
      }
      document.getElementById('detailInfoCard').innerHTML = infoHtml;
      document.getElementById('detailFinalBox').textContent = n.finalTeks || '';
      var st = countWordsChars(n.finalTeks);
      document.getElementById('detailCounter').textContent = st.words + ' kata · ' + st.chars + ' karakter';
      showView('detail');
    }

    function openForm(item, btn) {
      document.getElementById('formHeading').textContent = item ? 'Edit Naskah' : 'Tambah Naskah';
      document.getElementById('fId').value = item ? item.id : '';
      document.getElementById('formDeleteBtn').classList.toggle('hidden', !item);
      document.getElementById('fJudul').value = item ? item.judul : '';
      document.getElementById('fSubjudul').value = item ? item.subjudul : '';
      document.getElementById('fDeskripsi').value = item ? item.deskripsi : '';
      document.getElementById('fIsiTeks').value = item ? item.isiTeks : (STATE.settings.DEFAULT_ISI_TEKS || '');
      document.getElementById('fNaskah').value = item ? item.naskah : '';
      document.getElementById('fModePart').value = item ? item.modePart : 'Tanpa Part';
      document.getElementById('fStatus').value = item ? item.status : 'Belum Dibuat';
      document.getElementById('autosaveStatus').textContent = item ? 'Terakhir diperbarui: ' + fmtDate(item.tanggalDiperbarui) : 'Naskah baru';
      closeInlinePartEditor();
      onModePartChanged();
      renderFormPartsList();
      updateLivePreview();
      showView('form', btn);
    }

    function openEdit(id) {
      var found = STATE.naskah.filter(function(n) { return n.id === id; })[0];
      if (found) openForm(found, document.querySelector('[data-nav=form]'));
    }

    function onModePartChanged() {
      var mode = document.getElementById('fModePart').value;
      document.getElementById('formPartSection').classList.toggle('hidden', mode !== 'Menggunakan Part');
      updateLivePreview();
    }

    function onFormEdited() {
      updateLivePreview();
      var existingId = document.getElementById('fId').value.trim();
      var judul = document.getElementById('fJudul').value.trim();
      if (!existingId || !judul) return;
      clearTimeout(autosaveTimer);
      document.getElementById('autosaveStatus').textContent = 'Menunggu penyimpanan otomatis...';
      autosaveTimer = setTimeout(function() {
        if (!autosaveInFlight) saveCurrentNaskah(true);
      }, 3000);
    }

    function buildPartPreview(p, idx) {
      var arr = [p.judulPart ? 'PART ' + (p.nomorPart || idx) + ': ' + p.judulPart : 'PART ' + (p.nomorPart || idx)];
      if ((p.subjudulPart || '').trim()) arr.push('SUBJUDUL PART:\\n' + p.subjudulPart.trim());
      if ((p.deskripsiPart || '').trim()) arr.push('DESKRIPSI PART:\\n' + p.deskripsiPart.trim());
      if ((p.isiTeks || '').trim()) arr.push('ISI TEKS:\\n' + p.isiTeks.trim());
      if ((p.naskah || '').trim()) arr.push('NASKAH:\\n' + p.naskah.trim());
      return arr.join('\\n\\n');
    }

    function getLivePreviewText() {
      var parts = [];
      var j = document.getElementById('fJudul').value.trim();
      var s = document.getElementById('fSubjudul').value.trim();
      var d = document.getElementById('fDeskripsi').value.trim();
      var i = document.getElementById('fIsiTeks').value.trim();
      var n = document.getElementById('fNaskah').value.trim();
      if (j) parts.push('JUDUL: ' + j);
      if (s) parts.push('SUBJUDUL:\\n' + s);
      if (d) parts.push('DESKRIPSI:\\n' + d);
      if (i) parts.push('ISI TEKS:\\n' + i);
      if (n) parts.push('NASKAH:\\n' + n);

      var id = document.getElementById('fId').value.trim();
      var mode = document.getElementById('fModePart').value;
      if (mode === 'Menggunakan Part' && id) {
        var rel = STATE.parts.filter(function(p) { return p.idNaskah === id; });
        rel.forEach(function(p, idx) {
          parts.push(buildPartPreview(p, idx + 1));
        });
      }
      return parts.join('\\n\\n');
    }

    function getCombinedIsi() {
      var id = document.getElementById('fId').value.trim();
      var mode = document.getElementById('fModePart').value;
      var chunks = [];
      var main = document.getElementById('fIsiTeks').value.trim();
      if (main) chunks.push(main);
      if (mode === 'Menggunakan Part' && id) {
        STATE.parts.filter(function(p) { return p.idNaskah === id; }).forEach(function(p) {
          if ((p.isiTeks || '').trim()) chunks.push('[' + p.judulPart + ']\\n' + p.isiTeks.trim());
        });
      }
      return chunks.join('\\n\\n');
    }

    function getCombinedNaskah() {
      var id = document.getElementById('fId').value.trim();
      var mode = document.getElementById('fModePart').value;
      var chunks = [];
      var main = document.getElementById('fNaskah').value.trim();
      if (main) chunks.push(main);
      if (mode === 'Menggunakan Part' && id) {
        STATE.parts.filter(function(p) { return p.idNaskah === id; }).forEach(function(p) {
          if ((p.naskah || '').trim()) chunks.push('[' + p.judulPart + ']\\n' + p.naskah.trim());
        });
      }
      return chunks.join('\\n\\n');
    }

    function getLiveCaptionText() {
      return [
        document.getElementById('fJudul').value.trim(),
        document.getElementById('fSubjudul').value.trim(),
        document.getElementById('fDeskripsi').value.trim()
      ].filter(function(x) { return x.length > 0; }).join('\\n\\n');
    }

    function updateLivePreview() {
      var isiStat = countWordsChars(document.getElementById('fIsiTeks').value);
      var naskahStat = countWordsChars(document.getElementById('fNaskah').value);
      var finalTxt = getLivePreviewText();
      var finalStat = countWordsChars(finalTxt);
      document.getElementById('isiCounter').textContent = isiStat.words + ' kata · ' + isiStat.chars + ' karakter';
      document.getElementById('naskahCounter').textContent = naskahStat.words + ' kata · ' + naskahStat.chars + ' karakter';
      document.getElementById('finalCounter').textContent = finalStat.words + ' kata · ' + finalStat.chars + ' karakter';
      document.getElementById('liveCaptionBox').textContent = getLiveCaptionText() || 'Caption akan terisi otomatis dari Judul, Subjudul, dan Deskripsi.';
      document.getElementById('livePreviewBox').textContent = finalTxt;
    }

    function saveCurrentNaskah(isSilent, afterSaveCb) {
      var judul = document.getElementById('fJudul').value.trim();
      if (!judul) {
        if (!isSilent) notify('Judul wajib diisi.', 'error');
        return;
      }
      if (autosaveInFlight) return;
      autosaveInFlight = true;
      if (isSilent) {
        document.getElementById('autosaveStatus').textContent = 'Menyimpan otomatis...';
      } else {
        setLoading(true);
      }

      var payload = {
        id: document.getElementById('fId').value.trim(),
        judul: judul,
        subjudul: document.getElementById('fSubjudul').value,
        deskripsi: document.getElementById('fDeskripsi').value,
        isiTeks: document.getElementById('fIsiTeks').value,
        naskah: document.getElementById('fNaskah').value,
        modePart: document.getElementById('fModePart').value,
        status: document.getElementById('fStatus').value
      };

      google.script.run.withSuccessHandler(function(saved) {
        autosaveInFlight = false;
        document.getElementById('fId').value = saved.id;
        document.getElementById('formDeleteBtn').classList.remove('hidden');
        document.getElementById('formHeading').textContent = 'Edit Naskah';
        document.getElementById('autosaveStatus').textContent = 'Tersimpan pada ' + new Date().toLocaleTimeString('id-ID');
        if (!isSilent) notify('Naskah berhasil disimpan.', 'success');
        refreshData(afterSaveCb);
      }).withFailureHandler(function(err) {
        autosaveInFlight = false;
        setLoading(false);
        document.getElementById('autosaveStatus').textContent = 'Gagal menyimpan';
        notify(err.message, 'error');
      }).saveNaskah(SESSION_TOKEN, payload);
    }

    function confirmDeleteNaskah(id) {
      var targetId = String(id || '').trim();
      var n = STATE.naskah.filter(function(item) { return item.id === targetId; })[0];
      if (!n) return;
      openConfirm(
        'Hapus Naskah?',
        'Naskah "' + n.judul + '" beserta seluruh Part terkait akan dihapus permanen dari Spreadsheet.',
        'Ya, Hapus',
        function() {
          setLoading(true);
          google.script.run.withSuccessHandler(function() {
            notify('Naskah dihapus.', 'success');
            refreshData(function() {
              if (
                !document.getElementById('view-detail').classList.contains('hidden') ||
                !document.getElementById('view-form').classList.contains('hidden')
              ) {
                showView('list', document.querySelector('[data-nav=list]'));
              }
            });
          }).withFailureHandler(function(err) {
            setLoading(false);
            notify(err.message, 'error');
          }).deleteNaskah(SESSION_TOKEN, targetId);
        }
      );
    }

    function openInlinePartEditor(partObj) {
      var idNaskah = document.getElementById('fId').value.trim();
      if (!idNaskah) {
        saveCurrentNaskah(true, function() { openInlinePartEditor(partObj); });
        return;
      }
      document.getElementById('fpIdPart').value = partObj ? partObj.idPart : '';
      document.getElementById('fpJudul').value = partObj ? partObj.judulPart : '';
      document.getElementById('fpSubjudul').value = partObj ? partObj.subjudulPart : '';
      document.getElementById('fpDeskripsi').value = partObj ? partObj.deskripsiPart : '';
      document.getElementById('fpIsi').value = partObj ? partObj.isiTeks : (STATE.settings.DEFAULT_ISI_TEKS || '');
      document.getElementById('fpNaskah').value = partObj ? partObj.naskah : '';
      document.getElementById('inlinePartEditor').classList.remove('hidden');
    }

    function closeInlinePartEditor() {
      document.getElementById('inlinePartEditor').classList.add('hidden');
    }

    function saveInlinePart() {
      var idNaskah = document.getElementById('fId').value.trim();
      var judulPart = document.getElementById('fpJudul').value.trim();
      if (!judulPart) {
        notify('Judul Part wajib diisi.', 'error');
        return;
      }
      setLoading(true);
      google.script.run.withSuccessHandler(function() {
        closeInlinePartEditor();
        notify('Part berhasil disimpan.', 'success');
        refreshData();
      }).withFailureHandler(function(err) {
        setLoading(false);
        notify(err.message, 'error');
      }).savePart(SESSION_TOKEN, {
        idPart: document.getElementById('fpIdPart').value.trim(),
        idNaskah: idNaskah,
        judulPart: judulPart,
        subjudulPart: document.getElementById('fpSubjudul').value,
        deskripsiPart: document.getElementById('fpDeskripsi').value,
        isiTeks: document.getElementById('fpIsi').value,
        naskah: document.getElementById('fpNaskah').value
      });
    }

    function renderFormPartsList() {
      var id = document.getElementById('fId').value.trim();
      var container = document.getElementById('formPartsList');
      if (!id) {
        container.innerHTML = '<p class="muted-meta">Simpan naskah atau klik Tambah Part untuk memulai.</p>';
        return;
      }
      var rel = STATE.parts.filter(function(p) { return p.idNaskah === id; });
      if (!rel.length) {
        container.innerHTML = '<p class="muted-meta">Belum ada Part pada naskah ini.</p>';
        return;
      }
      container.innerHTML = rel.map(function(p, idx) {
        return '<div class="part-card">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
            '<strong>Part ' + p.nomorPart + ': ' + escapeHtml(p.judulPart) + '</strong>' +
            '<div style="display:flex;gap:4px;">' +
              '<button class="btn btn-sm" ' + (idx === 0 ? 'disabled' : '') + ' onclick="movePartOrder(\\'' + id + '\\',' + idx + ',-1)">Naik</button>' +
              '<button class="btn btn-sm" ' + (idx === rel.length - 1 ? 'disabled' : '') + ' onclick="movePartOrder(\\'' + id + '\\',' + idx + ',1)">Turun</button>' +
              '<button class="btn btn-sm" onclick="editPartFromId(\\'' + p.idPart + '\\')">Edit</button>' +
              '<button class="btn btn-danger btn-sm" onclick="confirmDeletePart(\\'' + p.idPart + '\\')">Hapus</button>' +
            '</div>' +
          '</div>' +
          '<div class="muted-meta" style="margin-top:4px;">' + escapeHtml((p.naskah || p.isiTeks || '').slice(0, 120)) + '</div>' +
        '</div>';
      }).join('');
    }

    function editPartFromId(idPart) {
      var p = STATE.parts.filter(function(item) { return item.idPart === idPart; })[0];
      if (p) openInlinePartEditor(p);
    }

    function movePartOrder(idNaskah, idx, dir) {
      var rel = STATE.parts.filter(function(p) { return p.idNaskah === idNaskah; });
      var next = idx + dir;
      if (next < 0 || next >= rel.length) return;
      var moved = rel.splice(idx, 1)[0];
      rel.splice(next, 0, moved);
      setLoading(true);
      google.script.run.withSuccessHandler(function() {
        notify('Urutan Part diperbarui.', 'success');
        refreshData();
      }).withFailureHandler(function(err) {
        setLoading(false);
        notify(err.message, 'error');
      }).reorderParts(SESSION_TOKEN, idNaskah, rel.map(function(p) { return p.idPart; }));
    }

    function confirmDeletePart(idPart) {
      var p = STATE.parts.filter(function(item) { return item.idPart === idPart; })[0];
      if (!p) return;
      openConfirm(
        'Hapus Part?',
        'Part ' + p.nomorPart + ' ("' + p.judulPart + '") akan dihapus. Naskah utama tidak akan terhapus.',
        'Hapus Part',
        function() {
          setLoading(true);
          google.script.run.withSuccessHandler(function() {
            notify('Part dihapus.', 'success');
            refreshData();
          }).withFailureHandler(function(err) {
            setLoading(false);
            notify(err.message, 'error');
          }).deletePart(SESSION_TOKEN, idPart);
        }
      );
    }

    function populateSelectors() {
      var prevPart = document.getElementById('partParentSelect').value;
      var prevFinal = document.getElementById('finalSelect').value;
      var prevIsi = document.getElementById('isiTeksNaskahSelect').value;
      var opts = STATE.naskah.map(function(n) {
        return '<option value="' + n.id + '">' + escapeHtml(n.judul) + ' (' + n.modePart + ')</option>';
      }).join('');
      document.getElementById('partParentSelect').innerHTML = opts;
      document.getElementById('finalSelect').innerHTML = opts;
      document.getElementById('isiTeksNaskahSelect').innerHTML = opts;
      document.getElementById('defaultIsiTeksInput').value = STATE.settings.DEFAULT_ISI_TEKS || '';
      if (prevPart) document.getElementById('partParentSelect').value = prevPart;
      if (prevFinal) document.getElementById('finalSelect').value = prevFinal;
      if (prevIsi) document.getElementById('isiTeksNaskahSelect').value = prevIsi;
      renderPartsManager();
      renderFinalView();
      loadSelectedIsiTeksEditor();
    }

    function applyDefaultToFormIsi() {
      document.getElementById('fIsiTeks').value = STATE.settings.DEFAULT_ISI_TEKS || '';
      onFormEdited();
    }

    function loadSelectedIsiTeksEditor() {
      var id = document.getElementById('isiTeksNaskahSelect').value;
      var found = STATE.naskah.filter(function(n) { return n.id === id; })[0];
      document.getElementById('isiTeksPageInput').value = found ? (found.isiTeks || '') : '';
      updateIsiPageCounter();
    }

    function updateIsiPageCounter() {
      var st = countWordsChars(document.getElementById('isiTeksPageInput').value);
      document.getElementById('isiPageCounter').textContent = st.words + ' kata · ' + st.chars + ' karakter';
    }

    function applyDefaultToIsiPage() {
      document.getElementById('isiTeksPageInput').value = STATE.settings.DEFAULT_ISI_TEKS || '';
      updateIsiPageCounter();
    }

    function saveDefaultIsiTeks() {
      var val = document.getElementById('defaultIsiTeksInput').value;
      setLoading(true);
      google.script.run.withSuccessHandler(function() {
        notify('Isi Teks default tersimpan di Spreadsheet.', 'success');
        refreshData();
      }).withFailureHandler(function(err) {
        setLoading(false);
        notify(err.message, 'error');
      }).saveSettings(SESSION_TOKEN, { DEFAULT_ISI_TEKS: val });
    }

    function saveIsiTeksFromPage() {
      var id = document.getElementById('isiTeksNaskahSelect').value;
      var found = STATE.naskah.filter(function(n) { return n.id === id; })[0];
      if (!found) {
        notify('Pilih naskah terlebih dahulu.', 'error');
        return;
      }
      setLoading(true);
      google.script.run.withSuccessHandler(function() {
        notify('Isi Teks naskah berhasil diperbarui.', 'success');
        refreshData();
      }).withFailureHandler(function(err) {
        setLoading(false);
        notify(err.message, 'error');
      }).saveNaskah(SESSION_TOKEN, {
        id: found.id,
        judul: found.judul,
        subjudul: found.subjudul,
        deskripsi: found.deskripsi,
        isiTeks: document.getElementById('isiTeksPageInput').value,
        naskah: found.naskah,
        modePart: found.modePart,
        status: found.status
      });
    }

    function renderPartsManager() {
      var pid = document.getElementById('partParentSelect').value;
      var area = document.getElementById('partManagerArea');
      if (!pid) {
        area.innerHTML = '<p class="muted-meta">Belum ada naskah.</p>';
        return;
      }
      var parts = STATE.parts.filter(function(p) { return p.idNaskah === pid; });
      var html = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;"><strong>Daftar Part (' + parts.length + ')</strong><button class="btn btn-primary btn-sm" onclick="openEdit(\\'' + pid + '\\')">Kelola / Tambah di Editor</button></div>';
      if (!parts.length) {
        html += '<p class="muted-meta">Naskah ini belum memiliki Part.</p>';
      } else {
        parts.forEach(function(p, idx) {
          html += '<div class="part-card"><div style="display:flex;justify-content:space-between;align-items:center;"><strong>Part ' + p.nomorPart + ': ' + escapeHtml(p.judulPart) + '</strong><div style="display:flex;gap:4px;"><button class="btn btn-sm" ' + (idx === 0 ? 'disabled' : '') + ' onclick="movePartOrder(\\'' + pid + '\\',' + idx + ',-1)">Naik</button><button class="btn btn-sm" ' + (idx === parts.length - 1 ? 'disabled' : '') + ' onclick="movePartOrder(\\'' + pid + '\\',' + idx + ',1)">Turun</button><button class="btn btn-danger btn-sm" onclick="confirmDeletePart(\\'' + p.idPart + '\\')">Hapus</button></div></div><pre style="white-space:pre-wrap;font-size:12px;margin:8px 0 0;">' + escapeHtml(p.finalTeks) + '</pre></div>';
        });
      }
      area.innerHTML = html;
    }

    function renderFinalView() {
      var id = document.getElementById('finalSelect').value;
      var found = STATE.naskah.filter(function(n) { return n.id === id; })[0];
      document.getElementById('finalCaptionBox').textContent = found ? getCaptionForItem(found) : '';
      document.getElementById('finalViewerBox').textContent = found ? found.finalTeks : '';
    }

    function copyFinalCaption() {
      var id = document.getElementById('finalSelect').value;
      copyCaptionById(id);
    }

    function copyCaptionById(id) {
      var found = STATE.naskah.filter(function(n) { return n.id === id; })[0];
      if (found) copyText(getCaptionForItem(found));
    }

    function getIsiByNaskahId(id) {
      var n = STATE.naskah.filter(function(item) { return item.id === id; })[0];
      if (!n) return '';
      var arr = [];
      if ((n.isiTeks || '').trim()) arr.push(n.isiTeks.trim());
      if (n.modePart === 'Menggunakan Part') {
        STATE.parts.filter(function(p) { return p.idNaskah === id; }).forEach(function(p) {
          if ((p.isiTeks || '').trim()) arr.push('[' + p.judulPart + ']\\n' + p.isiTeks.trim());
        });
      }
      return arr.join('\\n\\n');
    }

    function getNaskahOnlyById(id) {
      var n = STATE.naskah.filter(function(item) { return item.id === id; })[0];
      if (!n) return '';
      var arr = [];
      if ((n.naskah || '').trim()) arr.push(n.naskah.trim());
      if (n.modePart === 'Menggunakan Part') {
        STATE.parts.filter(function(p) { return p.idNaskah === id; }).forEach(function(p) {
          if ((p.naskah || '').trim()) arr.push('[' + p.judulPart + ']\\n' + p.naskah.trim());
        });
      }
      return arr.join('\\n\\n');
    }

    function copyFinalOnlyIsi() { copyText(getIsiByNaskahId(document.getElementById('finalSelect').value)); }
    function copyFinalOnlyNaskah() { copyText(getNaskahOnlyById(document.getElementById('finalSelect').value)); }

    function copyById(id) {
      var found = STATE.naskah.filter(function(n) { return n.id === id; })[0];
      if (found) copyText(found.finalTeks);
    }

    function downloadById(id) {
      var found = STATE.naskah.filter(function(n) { return n.id === id; })[0];
      if (found) downloadTxt(found.judul, found.finalTeks);
    }

    function copyText(txt) {
      navigator.clipboard.writeText(txt || '').then(function() {
        notify('Teks berhasil disalin ke clipboard.', 'success');
      });
    }

    function downloadTxt(title, content) {
      var blob = new Blob([content || ''], { type: 'text/plain;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = ((title || 'naskah').toLowerCase().replace(/[^a-z0-9]+/g, '-')) + '.txt';
      a.click();
    }

    function downloadCurrentFinal() {
      downloadById(document.getElementById('finalSelect').value);
    }

    function reinitDatabase() {
      setLoading(true);
      google.script.run.withSuccessHandler(function(r) {
        setLoading(false);
        notify(r.message, 'success');
      }).withFailureHandler(function(err) {
        setLoading(false);
        notify(err.message, 'error');
      }).initializeDatabase();
    }

    function submitChangePassword() {
      var cur = document.getElementById('curPass').value;
      var nw = document.getElementById('newPass').value;
      google.script.run.withSuccessHandler(function(r) {
        document.getElementById('curPass').value = '';
        document.getElementById('newPass').value = '';
        notify(r.message, 'success');
      }).withFailureHandler(function(err) {
        notify(err.message, 'error');
      }).changeAdminPassword(SESSION_TOKEN, cur, nw);
    }

    function escapeHtml(s) {
      return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }
  </script>
</body>
</html>`;
}
