/**
 * TPP Call & Chat Tracker — backend for the GitHub Pages app.
 *
 * Lives in the BTY workbook (Extensions > Apps Script) and is deployed as a web app:
 *   Execute as: Me   ·   Who has access: Anyone
 * No Google Cloud project is needed.
 *
 * Every input from the app is saved here:
 *   - the "Proofs" tab of this workbook (one row per photo, video or link)
 *   - proof files in a Drive folder owned by the script's account (created by setup())
 * The Chat_Call_Tracker tab of the Order Control sheet is read, never written.
 *
 * Access is by PIN (Project Settings > Script Properties):
 *   VIEW_PIN  — can see the tracker and watch proof
 *   EDIT_PIN  — can also add and remove proof
 * Run setup() once from the editor to create random PINs (they appear in the execution log).
 */

var TRACKER_SPREADSHEET_ID = '1DLpMwiA8t-oUS6x9TVe90cbEUltBOe63_IgsRNaL7y0';
var TRACKER_TAB = 'Chat_Call_Tracker';
var TRACKER_HEADER_ROW = 4;
var PROOF_TAB = 'Proofs';
var PROOF_FOLDER_NAME = 'TPP Call & Chat Tracker – Proof Videos';
var PROOF_HEADERS = ['Proof ID', 'Order ID', 'Type', 'File Name', 'Drive File ID', 'Link', 'Note', 'Uploaded By', 'Uploaded At', 'Status'];
var MAX_UPLOAD_MB = 25;
// BTY workbook tabs read live so call results typed there show on the site without a manual sync.
var BTY_HOLD_TAB = 'HOLD_FOR_VERIFICATION';
var BTY_REGISTER_TAB = 'CALL_RECON_REGISTER';
// The site's "last update" follows this report's "Report generated (PHT)" line.
var REPORT_TAB = 'FULFILLMENT_HOLD_REPORT';

/** Run once from the editor: creates PINs (if missing) and the Proofs tab. */
function setup() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('VIEW_PIN')) props.setProperty('VIEW_PIN', randomPin_(8));
  if (!props.getProperty('EDIT_PIN')) props.setProperty('EDIT_PIN', randomPin_(10));
  proofSheet_();
  var folder = proofFolder_();
  SpreadsheetApp.openById(TRACKER_SPREADSHEET_ID).getSheetByName(TRACKER_TAB).getName(); // confirms tracker access
  Logger.log('VIEW_PIN: ' + props.getProperty('VIEW_PIN'));
  Logger.log('EDIT_PIN: ' + props.getProperty('EDIT_PIN'));
  Logger.log('PROOF_FOLDER_URL: ' + folder.getUrl());
}

function doGet() {
  return json_({ ok: true, service: 'tpp-call-chat-tracker', time: new Date().toISOString() });
}

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var role = roleFor_(req.pin);
    if (!role) {
      Utilities.sleep(1500); // slows down PIN guessing
      return json_({ ok: false, error: 'Wrong PIN.' , code: 'PIN' });
    }
    switch (req.action) {
      case 'data':
        return json_({ ok: true, role: role, tracker: readTracker_(), proofs: readProofs_(), bty: readBty_(), report: readReport_(), loadedAt: new Date().toISOString() });
      case 'proofs':
        return json_({ ok: true, role: role, proofs: readProofs_() });
      case 'addProof':
        if (role !== 'edit') return json_({ ok: false, error: 'This PIN can view only. Use the editor PIN to add proof.' });
        return json_({ ok: true, proof: addProof_(req) });
      case 'removeProof':
        if (role !== 'edit') return json_({ ok: false, error: 'This PIN can view only. Use the editor PIN to remove proof.' });
        removeProof_(req);
        return json_({ ok: true });
      default:
        return json_({ ok: false, error: 'Unknown action.' });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

/* ---------------- reads ---------------- */

function readTracker_() {
  var sh = SpreadsheetApp.openById(TRACKER_SPREADSHEET_ID).getSheetByName(TRACKER_TAB);
  if (!sh) throw new Error('Tab ' + TRACKER_TAB + ' not found in the tracker sheet.');
  var last = sh.getLastRow();
  if (last < TRACKER_HEADER_ROW) return [];
  return sh.getRange(TRACKER_HEADER_ROW, 1, last - TRACKER_HEADER_ROW + 1, 21).getDisplayValues();
}

/** HOLD_FOR_VERIFICATION and CALL_RECON_REGISTER of this workbook: header row + order rows (display values). */
function readReport_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(REPORT_TAB);
  if (!sh) return null;
  var v = sh.getRange(1, 1, Math.min(40, sh.getMaxRows()), 2).getDisplayValues();
  var out = {};
  for (var i = 0; i < v.length; i++) {
    var k = String(v[i][0]).trim();
    if (k === 'Report generated (PHT)') out.generated = String(v[i][1]).trim();
    else if (k === 'Report ID') out.reportId = String(v[i][1]).trim();
    else if (k === 'Session') out.session = String(v[i][1]).trim();
  }
  return out.generated ? out : null;
}

function readBty_() {
  var ss = SpreadsheetApp.getActive();
  return { hold: table_(ss.getSheetByName(BTY_HOLD_TAB), 18), register: table_(ss.getSheetByName(BTY_REGISTER_TAB), 22) };
}

function table_(sh, width) {
  if (!sh) return [];
  var v = sh.getDataRange().getDisplayValues();
  var h = -1;
  for (var i = 0; i < Math.min(v.length, 20); i++) {
    if (String(v[i][0]).trim() === 'Order ID') { h = i; break; }
  }
  if (h < 0) return [];
  var out = [v[h].slice(0, width)];
  for (var j = h + 1; j < v.length; j++) {
    if (/^\d{15,}$/.test(String(v[j][0]).trim())) out.push(v[j].slice(0, width));
  }
  return out;
}

function readProofs_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(PROOF_TAB);
  if (!sh || sh.getLastRow() < 2) return [];
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, PROOF_HEADERS.length).getDisplayValues();
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (!r[1] || /^removed/i.test(r[9])) continue;
    out.push({ proof_id: r[0], order_id: r[1], type: r[2], name: r[3], drive_id: r[4], link: r[5], note: r[6], uploaded_by: r[7], uploaded_at: r[8], status: r[9] });
  }
  return out;
}

/* ---------------- writes (all into this workbook / the proof folder) ---------------- */

function addProof_(req) {
  var orderId = String(req.orderId || '').trim();
  if (!/^\d{6,}$/.test(orderId)) throw new Error('Invalid order ID.');
  var by = clean_(req.by, 80) || 'Unknown';
  var note = clean_(req.note, 200);
  var now = new Date();
  var proof = { proof_id: Utilities.getUuid().slice(0, 18), order_id: orderId, type: 'link', name: '', drive_id: '', link: '', note: note, uploaded_by: by, uploaded_at: now.toISOString() };

  if (req.base64) {
    var bytes = Utilities.base64Decode(req.base64);
    if (bytes.length > MAX_UPLOAD_MB * 1024 * 1024) throw new Error('File is over ' + MAX_UPLOAD_MB + ' MB.');
    var mime = String(req.mimeType || 'application/octet-stream');
    proof.type = /^video\//.test(mime) ? 'video' : /^image\//.test(mime) ? 'photo' : 'file';
    var original = clean_(req.fileName, 120) || 'proof';
    var ext = original.indexOf('.') >= 0 ? original.slice(original.lastIndexOf('.')) : '';
    var driveName = orderId + ' - ' + proof.type + ' - ' + Utilities.formatDate(now, 'Asia/Manila', 'yyyy-MM-dd HHmm') + ext;
    var file = proofFolder_().createFile(Utilities.newBlob(bytes, mime, driveName));
    file.setDescription('Proof for order ' + orderId + ' — added by ' + by + (note ? ' — ' + note : ''));
    proof.name = original;
    proof.drive_id = file.getId();
    proof.link = file.getUrl();
  } else {
    var link = String(req.link || '').trim();
    if (!/^https:\/\//i.test(link)) throw new Error('The link must start with https://');
    proof.name = link;
    proof.link = link;
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    proofSheet_().appendRow([proof.proof_id, "'" + orderId, proof.type, proof.name, proof.drive_id, proof.link, note, by, Utilities.formatDate(now, 'Asia/Manila', 'M/d/yyyy h:mm a'), 'Active']);
  } finally {
    lock.releaseLock();
  }
  return proof;
}

function removeProof_(req) {
  var id = String(req.proofId || '');
  var by = clean_(req.by, 80) || 'Unknown';
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = proofSheet_();
    if (sh.getLastRow() < 2) throw new Error('Proof not found.');
    var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getDisplayValues();
    for (var i = 0; i < ids.length; i++) {
      if (ids[i][0] === id) {
        var row = i + 2;
        var driveId = sh.getRange(row, 5).getDisplayValue();
        sh.getRange(row, 10).setValue('Removed by ' + by + ' on ' + Utilities.formatDate(new Date(), 'Asia/Manila', 'M/d/yyyy h:mm a'));
        if (driveId) { try { DriveApp.getFileById(driveId).setTrashed(true); } catch (e) { /* already gone */ } }
        return;
      }
    }
    throw new Error('Proof not found. Refresh and try again.');
  } finally {
    lock.releaseLock();
  }
}

/* ---------------- helpers ---------------- */

function proofSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(PROOF_TAB);
  if (!sh) {
    sh = ss.insertSheet(PROOF_TAB);
    sh.getRange(1, 1, 1, PROOF_HEADERS.length).setValues([PROOF_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('B:B').setNumberFormat('@'); // keep 18-digit order IDs exact
  }
  return sh;
}

/** Proof folder: the one saved in Script Properties, or a new one in this account's Drive. */
function proofFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('PROOF_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* recreate below */ } }
  var folder = DriveApp.createFolder(PROOF_FOLDER_NAME);
  props.setProperty('PROOF_FOLDER_ID', folder.getId());
  return folder;
}

function roleFor_(pin) {
  var props = PropertiesService.getScriptProperties();
  var p = String(pin || '');
  if (!p) return '';
  if (p === props.getProperty('EDIT_PIN')) return 'edit';
  if (p === props.getProperty('VIEW_PIN')) return 'view';
  return '';
}

function clean_(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').replace(/^[=+\-@]/, "'$&").trim().slice(0, max);
}

function randomPin_(n) {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var s = '';
  for (var i = 0; i < n; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
