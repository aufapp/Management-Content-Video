/**
 * ============================================================================
 * APLIKASI MANAJEMEN NASKAH DAN KONTEN — GOOGLE APPS SCRIPT (Code.gs)
 * ============================================================================
 * Spreadsheet ID Utama: 16evSaR8JBr8FMzlwGdL0JgpbbS17DtCMoF1EhtNVy50
 */

var CONFIG = {
  SPREADSHEET_ID: '16evSaR8JBr8FMzlwGdL0JgpbbS17DtCMoF1EhtNVy50',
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
  return str.replace(/\r\n/g, '\n');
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
  if (subjudulPart) sections.push('SUBJUDUL PART:\n' + subjudulPart);
  if (deskripsiPart) sections.push('DESKRIPSI PART:\n' + deskripsiPart);
  if (isiTeks) sections.push('ISI TEKS:\n' + isiTeks);
  if (naskah) sections.push('NASKAH:\n' + naskah);

  return sections.join('\n\n');
}

function generateCaption_(naskahObj) {
  var parts = [
    cleanStr_(naskahObj.judul).trim(),
    cleanStr_(naskahObj.subjudul).trim(),
    cleanStr_(naskahObj.deskripsi).trim()
  ].filter(function(x) { return x.length > 0; });
  return parts.join('\n\n');
}

function generateFinalText(naskahObj, partsArray) {
  var sections = [];
  var judul = cleanStr_(naskahObj.judul).trim();
  var subjudul = cleanStr_(naskahObj.subjudul).trim();
  var deskripsi = cleanStr_(naskahObj.deskripsi).trim();
  var isiTeks = cleanStr_(naskahObj.isiTeks).trim();
  var naskah = cleanStr_(naskahObj.naskah).trim();

  if (judul) sections.push('JUDUL: ' + judul);
  if (subjudul) sections.push('SUBJUDUL:\n' + subjudul);
  if (deskripsi) sections.push('DESKRIPSI:\n' + deskripsi);
  if (isiTeks) sections.push('ISI TEKS:\n' + isiTeks);
  if (naskah) sections.push('NASKAH:\n' + naskah);

  if (naskahObj.modePart === 'Menggunakan Part' && partsArray && partsArray.length > 0) {
    var sorted = partsArray.slice().sort(function(a, b) { return a.urutan - b.urutan; });
    sorted.forEach(function(part, idx) {
      var partText = generatePartFinalText_(part, idx + 1);
      if (partText) sections.push(partText);
    });
  }

  return sections.join('\n\n');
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
