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
// "Acknowledged by" on the site: who from Fulfillment has checked an order for verification.
// One row per pick (history kept); the newest row for an order is what the site shows.
var ACK_TAB = 'ACKNOWLEDGEMENTS';
var ACK_HEADERS = ['Order ID', 'Acknowledged By', 'Acknowledged At (PHT)', 'Entered By (name on the site)', 'PIN Type'];
var ACK_PEOPLE = ['Sir Nice', 'Sir Lawrence'];
// Fulfillment New Orders Tracker.
// Orders: tab NEW_ORDERS in the tracker sheet, kept current by the hourly Seller Center check (one row per order ID).
// Sync status: tab NEW_ORDERS_SYNC in the tracker sheet (label in column A, value in column B).
// Decisions: tab FULFILLMENT_DECISIONS in this workbook, one row per change (history kept; newest row wins).
var NEW_ORDERS_TAB = 'NEW_ORDERS';
var NEW_ORDERS_SYNC_TAB = 'NEW_ORDERS_SYNC';
var WATCHLIST_TAB = 'AFFILIATE_WATCHLIST';
var DECISION_TAB = 'FULFILLMENT_DECISIONS';
var DECISION_HEADERS = ['Order ID', 'Fulfillment Decision', 'Reason', 'Decided By (name on the site)', 'Decided At (PHT)', 'PIN Type', 'Previous Decision'];
var DECISIONS = ['HOLD', 'CANCELED', 'CONFIRM FOR SHIPOUT'];
var PROOF_FOLDER_NAME = 'TPP Call & Chat Tracker – Proof Videos';
var PROOF_HEADERS = ['Proof ID', 'Order ID', 'Type', 'File Name', 'Drive File ID', 'Link', 'Note', 'Uploaded By', 'Uploaded At', 'Status'];
var MAX_UPLOAD_MB = 25;
// BTY workbook tabs read live so call results typed there show on the site without a manual sync.
var BTY_HOLD_TAB = 'HOLD_FOR_VERIFICATION';
var BTY_REGISTER_TAB = 'CALL_RECON_REGISTER';
// The site's "last update" follows this report's "Report generated (PHT)" line.
var REPORT_TAB = 'FULFILLMENT_HOLD_REPORT';
// When someone types a call result in HOLD_FOR_VERIFICATION, onEdit() keeps the exact date and time here
// (Script Properties, one key per order) so the site always shows the latest call logged.
var CALL_TS_PREFIX = 'ct:';
var HOLD_EDIT_KEY = 'HOLD_LAST_EDIT';
var TS_FORMAT = 'M/d/yyyy h:mm am/pm';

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
        return json_({ ok: true, role: role, tracker: readTracker_(), proofs: readProofs_(), bty: readBty_(), report: readReport_(), acks: readAcks_(), loadedAt: new Date().toISOString() });
      case 'newOrders':
        return json_({ ok: true, role: role, newOrders: readNewOrders_() });
      case 'decide': // open to both the viewer and the editor PIN
        decide_(req, role);
        return json_({ ok: true, newOrders: readNewOrders_() });
      case 'acknowledge': // open to both the viewer and the editor PIN
        return json_({ ok: true, ack: acknowledge_(req, role), acks: readAcks_() });
      case 'proofs':
        return json_({ ok: true, role: role, proofs: readProofs_() });
      case 'version':
        return json_({ ok: true, role: role, version: dataVersion_() });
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
  var props = PropertiesService.getScriptProperties().getProperties();
  var callTimes = {};
  for (var k in props) {
    if (k.indexOf(CALL_TS_PREFIX) === 0) callTimes[k.slice(CALL_TS_PREFIX.length)] = Number(props[k]);
  }
  return {
    hold: table_(ss.getSheetByName(BTY_HOLD_TAB), 18),
    register: table_(ss.getSheetByName(BTY_REGISTER_TAB), 22),
    callTimes: callTimes,
    holdEditedAt: Number(props[HOLD_EDIT_KEY]) || null,
  };
}

/**
 * Changes whenever either sheet changes (any tab, by a person or a script), so the site can
 * check every few seconds and reload only when something is new.
 */
function dataVersion_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('ver');
  if (hit) return hit;
  var a = DriveApp.getFileById(SpreadsheetApp.getActive().getId()).getLastUpdated().getTime();
  var b = DriveApp.getFileById(TRACKER_SPREADSHEET_ID).getLastUpdated().getTime();
  var c = Number(PropertiesService.getScriptProperties().getProperty(HOLD_EDIT_KEY)) || 0;
  var v = [a, b, c].join('-');
  cache.put('ver', v, 10);
  return v;
}

/* ---------------- call date stamping (installable edit trigger) ---------------- */

/**
 * Run ONCE from the editor (select installHoldTrigger → Run). It sets up onHoldEdit to run on every edit
 * of this workbook as the script owner, which lets it also update the tracker sheet. Safe to run again.
 */
function installHoldTrigger() {
  var ss = SpreadsheetApp.getActive();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'onHoldEdit') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('onHoldEdit').forSpreadsheet(ss).onEdit().create();
  Logger.log('RESULT trigger installed; tracker Status Checked On rows updated now: ' + syncStatusFromHold());
}

/**
 * Brings Chat_Call_Tracker "Status Checked On" up to date with every dated Verification Timestamp
 * in HOLD_FOR_VERIFICATION (only where the hold-list time is newer). Returns how many rows changed.
 */
function syncStatusFromHold() {
  var sh = SpreadsheetApp.getActive().getSheetByName(BTY_HOLD_TAB);
  var tz = sh.getParent().getSpreadsheetTimeZone() || 'Asia/Manila';
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
  var colT = headerCol_(head, 'verification timestamp');
  if (colT < 1 || sh.getLastRow() < 2) return 0;
  var n = sh.getLastRow() - 1;
  var ids = sh.getRange(2, 1, n, 1).getDisplayValues();
  var ts = sh.getRange(2, colT, n, 1).getDisplayValues();
  var map = {};
  for (var i = 0; i < n; i++) {
    var id = String(ids[i][0]).trim();
    var d = /^\d{15,}$/.test(id) ? fullDate_(ts[i][0], tz) : null;
    if (d && (!map[id] || d > map[id])) map[id] = d;
  }
  return pushStatusChecked_(map, tz);
}

/**
 * Runs on every edit of this workbook (after installHoldTrigger). In HOLD_FOR_VERIFICATION:
 *   - a Call Result typed or changed → that order's call time = now; the Verification Timestamp
 *     is set to today's date and time if it is blank, time only, or from an earlier day;
 *   - a Verification Timestamp typed as a time only (e.g. "11:23 AM") → today's date is added.
 * Then the same date and time goes to that order's "Status Checked On" in Chat_Call_Tracker
 * (only when it is newer than what is there). Other columns and tabs are never touched.
 */
function onHoldEdit(e) {
  try {
    if (!e || !e.range) return;
    var sh = e.range.getSheet();
    if (sh.getName() !== BTY_HOLD_TAB) return;
    var now = new Date();
    var props = PropertiesService.getScriptProperties();
    props.setProperty(HOLD_EDIT_KEY, String(now.getTime()));
    var stamped = stampCalls_(sh, e.range, now, props);
    if (stamped) pushStatusChecked_(stamped, sh.getParent().getSpreadsheetTimeZone() || 'Asia/Manila');
  } catch (err) {
    console.error('onHoldEdit: ' + (err && err.message || err));
  }
}

function stampCalls_(sh, range, now, props) {
  var r1 = Math.max(range.getRow(), 2);
  var r2 = range.getLastRow();
  var n = r2 - r1 + 1;
  if (n < 1 || n > 200) return null; // a sort or a big paste: leave it alone
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
  var colR = headerCol_(head, 'call result');
  var colT = headerCol_(head, 'verification timestamp');
  if (colR < 1 || colT < 1) return null;
  var c1 = range.getColumn(), c2 = range.getLastColumn();
  var touchR = colR >= c1 && colR <= c2;
  var touchT = colT >= c1 && colT <= c2;
  if (!touchR && !touchT) return null;

  var tz = sh.getParent().getSpreadsheetTimeZone() || 'Asia/Manila';
  var today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  var ids = sh.getRange(r1, 1, n, 1).getDisplayValues();
  var results = sh.getRange(r1, colR, n, 1).getDisplayValues();
  var tsRange = sh.getRange(r1, colT, n, 1);
  var tsShown = tsRange.getDisplayValues();
  var keep = {};
  var stamped = {};
  for (var i = 0; i < n; i++) {
    var id = String(ids[i][0]).trim();
    if (!/^\d{15,}$/.test(id)) continue;
    var shown = String(tsShown[i][0]).trim();
    var cell = tsRange.getCell(i + 1, 1);
    var when = null;
    if (touchT && shown) {
      var full = fullDate_(shown, tz);
      if (full) when = full;
      else {
        var t = timeOnly_(shown);
        if (t) {
          when = Utilities.parseDate(today + ' ' + t, tz, 'yyyy-MM-dd HH:mm');
          cell.setNumberFormat(TS_FORMAT).setValue(when);
        }
      }
    } else if (touchR && String(results[i][0]).trim()) {
      when = now;
      var prev = fullDate_(shown, tz);
      if (!prev || Utilities.formatDate(prev, tz, 'yyyy-MM-dd') !== today) cell.setNumberFormat(TS_FORMAT).setValue(now);
      else when = prev; // already dated today: the call time typed there wins
    }
    if (when) {
      keep[CALL_TS_PREFIX + id] = String(when.getTime());
      stamped[id] = when;
    }
  }
  props.setProperties(keep);
  return stamped;
}

/** Writes each order's time into Chat_Call_Tracker "Status Checked On", only where it is newer. */
function pushStatusChecked_(map, tz) {
  var ids = Object.keys(map || {});
  if (!ids.length) return 0;
  var sh = SpreadsheetApp.openById(TRACKER_SPREADSHEET_ID).getSheetByName(TRACKER_TAB);
  if (!sh) return 0;
  var HEADER_ROW = 4;
  var last = sh.getLastRow();
  if (last <= HEADER_ROW) return 0;
  var head = sh.getRange(HEADER_ROW, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
  var colK = headerCol_(head, 'status checked');
  if (colK < 1) return 0;
  var n = last - HEADER_ROW;
  var col = sh.getRange(HEADER_ROW + 1, 1, n, 1).getDisplayValues();
  var cur = sh.getRange(HEADER_ROW + 1, colK, n, 1);
  var vals = cur.getValues(), shown = cur.getDisplayValues();
  var changed = 0;
  for (var i = 0; i < n; i++) {
    var id = String(col[i][0]).trim();
    var when = map[id];
    if (!when) continue;
    if (cur.getCell(i + 1, 1).getFormula()) continue;
    var v = vals[i][0];
    var have = v instanceof Date && v.getFullYear() > 1900 ? v : fullDate_(shown[i][0], tz);
    if (have && have.getTime() >= when.getTime()) continue;
    cur.getCell(i + 1, 1).setNumberFormat(TS_FORMAT).setValue(when);
    changed++;
  }
  return changed;
}

function headerCol_(head, name) {
  for (var i = 0; i < head.length; i++) {
    if (String(head[i]).replace(/[^a-z ]/gi, '').trim().toLowerCase().indexOf(name) === 0) return i + 1;
  }
  return -1;
}

/** "11:23 AM", "11:44:AM", "2:33 Pm", "13:05" → "HH:mm"; anything with a date → null. */
function timeOnly_(s) {
  var m = String(s).match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*:?\s*([ap]\.?m\.?)?$/i);
  if (!m) return null;
  var h = Number(m[1]) % 24;
  if (m[3]) h = (Number(m[1]) % 12) + (/^p/i.test(m[3]) ? 12 : 0);
  return (h < 10 ? '0' : '') + h + ':' + m[2];
}

/** A shown timestamp that carries a date ("12/17/2026 11:23 AM", "Dec 17, 2026 11:23 AM") → Date. */
function fullDate_(s, tz) {
  s = String(s).trim();
  var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]m)?)?/i);
  if (m) {
    var h = m[4] ? Number(m[4]) : 0;
    if (m[6]) h = (h % 12) + (/^p/i.test(m[6]) ? 12 : 0);
    var str = m[3] + '-' + pad2_(m[1]) + '-' + pad2_(m[2]) + ' ' + pad2_(h) + ':' + (m[5] || '00');
    return Utilities.parseDate(str, tz, 'yyyy-MM-dd HH:mm');
  }
  return null;
}

function pad2_(x) { x = String(x); return x.length < 2 ? '0' + x : x; }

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

/** Newest pick per order: { orderId: {by, at} }. A cleared pick (blank "Acknowledged By") hides the order. */
function readAcks_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(ACK_TAB);
  if (!sh || sh.getLastRow() < 2) return {};
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getDisplayValues();
  var out = {};
  for (var i = 0; i < rows.length; i++) {
    var id = String(rows[i][0]).trim();
    if (!/^\d{15,}$/.test(id)) continue;
    if (rows[i][1]) out[id] = { by: rows[i][1], at: rows[i][2] };
    else delete out[id];
  }
  return out;
}

/* ---------------- Fulfillment New Orders Tracker ---------------- */

function rowsOf_(sh) {
  if (!sh || sh.getLastRow() < 1) return [];
  return sh.getRange(1, 1, sh.getLastRow(), Math.max(1, sh.getLastColumn())).getDisplayValues();
}

/** Orders (one per ID, last row wins), sync status, watchlist, acknowledgements and decisions with their history. */
function readNewOrders_() {
  var tracker = SpreadsheetApp.openById(TRACKER_SPREADSHEET_ID);
  var rows = rowsOf_(tracker.getSheetByName(NEW_ORDERS_TAB));
  var head = rows.length ? rows[0] : [];
  var byId = {};
  var order = [];
  for (var i = 1; i < rows.length; i++) {
    var id = String(rows[i][0]).trim();
    if (!/^\d{15,}$/.test(id)) continue;
    if (!byId[id]) order.push(id);
    byId[id] = rows[i];
  }
  var sync = {};
  rowsOf_(tracker.getSheetByName(NEW_ORDERS_SYNC_TAB)).forEach(function (r) { if (r[0]) sync[String(r[0]).trim()] = r[1]; });

  var ss = SpreadsheetApp.getActive();
  var watch = rowsOf_(ss.getSheetByName(WATCHLIST_TAB)).slice(1)
    .filter(function (r) { return r[0] && /^ACTIVE/i.test(String(r[1] || '')); })
    .map(function (r) { return String(r[0]).trim(); });

  var acks = rowsOf_(ss.getSheetByName(ACK_TAB)).slice(1).filter(function (r) { return byId[String(r[0]).trim()]; })
    .map(function (r) { return { order_id: String(r[0]).trim(), by: r[1], at: r[2], who: r[3], pin: r[4] }; });
  var decisions = rowsOf_(ss.getSheetByName(DECISION_TAB)).slice(1).filter(function (r) { return byId[String(r[0]).trim()]; })
    .map(function (r) { return { order_id: String(r[0]).trim(), decision: r[1], reason: r[2], who: r[3], at: r[4], pin: r[5], previous: r[6] }; });

  return {
    header: head,
    orders: order.map(function (id) { return byId[id]; }),
    sync: sync,
    watchlist: watch,
    acks: acks,
    decisions: decisions,
    today: Utilities.formatDate(new Date(), 'Asia/Manila', 'M/d/yyyy'),
    serverTime: Utilities.formatDate(new Date(), 'Asia/Manila', 'yyyy-MM-dd HH:mm') + ' PHT',
  };
}

/** Records a fulfillment decision in the tracker only. Nothing is changed in TikTok Seller Center. */
function decide_(req, role) {
  var id = String(req.orderId || '').trim();
  if (!/^\d{15,}$/.test(id)) throw new Error('That order ID is not valid.');
  var decision = String(req.decision || '').trim().toUpperCase();
  if (decision && DECISIONS.indexOf(decision) < 0) throw new Error('Choose HOLD, CANCELED or CONFIRM FOR SHIPOUT.');
  var reason = String(req.reason || '').trim().slice(0, 500);
  if (decision === 'CANCELED' && !reason) throw new Error('A cancellation reason is required.');
  var name = String(req.name || '').trim().slice(0, 60);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = SpreadsheetApp.getActive().getSheetByName(DECISION_TAB);
    if (!sh) {
      sh = SpreadsheetApp.getActive().insertSheet(DECISION_TAB);
      sh.getRange(1, 1, 1, DECISION_HEADERS.length).setValues([DECISION_HEADERS]).setFontWeight('bold');
      sh.setFrozenRows(1);
      sh.getRange('A:A').setNumberFormat('@');
    }
    var prev = '';
    var rows = rowsOf_(sh);
    for (var i = rows.length - 1; i >= 1; i--) { if (String(rows[i][0]).trim() === id) { prev = rows[i][1]; break; } }
    var at = Utilities.formatDate(new Date(), 'Asia/Manila', 'yyyy-MM-dd HH:mm') + ' PHT';
    sh.appendRow([id, decision, reason, name, at, role === 'edit' ? 'Editor' : 'Viewer', prev]);
  } finally {
    lock.releaseLock();
  }
}

/* ---------------- writes (all into this workbook / the proof folder) ---------------- */

function acknowledge_(req, role) {
  var id = String(req.orderId || '').trim();
  if (!/^\d{15,}$/.test(id)) throw new Error('That order ID is not valid.');
  var by = String(req.by || '').trim();
  if (by && ACK_PEOPLE.indexOf(by) < 0) throw new Error('Choose Sir Nice or Sir Lawrence.');
  var name = String(req.name || '').trim().slice(0, 60);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = ackSheet_();
    var at = Utilities.formatDate(new Date(), 'Asia/Manila', 'yyyy-MM-dd HH:mm') + ' PHT';
    sh.appendRow([id, by, at, name, role === 'edit' ? 'Editor' : 'Viewer']);
    return { order_id: id, by: by, at: at };
  } finally {
    lock.releaseLock();
  }
}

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

function ackSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(ACK_TAB);
  if (!sh) {
    sh = ss.insertSheet(ACK_TAB);
    sh.getRange(1, 1, 1, ACK_HEADERS.length).setValues([ACK_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A:A').setNumberFormat('@'); // keep 18-digit order IDs exact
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
