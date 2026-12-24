/**
 * PACS Election Daily Report - Nellore (33) + Kavali (38) = 71 PACS
 * Layouts follow the DCO office report "Progress report on voter & e-KYC of members of PACS":
 *   Daily_Data / PACS wise Nellore / PACS wise Kavali  = DCO "PACS wise" sheet (4-row block per PACS)
 *   Abstract                                           = DCO "Abstract" sheet (Nellore, Kavali, District)
 * Run setup() once, then Deploy > Web app (Execute as: Me, Access: Anyone).
 *
 * PACS wise columns: A S.No | B Name | C Ready | D-F ERP | G-I eligible | J-L e-KYC done | M criteria label |
 *                    N-P in-eligible (A, Assoc, Total) | Q-S difference.   Daily_Data adds T date, U division, V at, W by, X key.
 */
var START_DATE = new Date(2026, 10, 23); // tracker starts 23-Nov-2026 (month is 0-based)
var DAYS = 60;                           // tracker columns
var FIRST_ROW = 5;                       // first data row on Daily_Data and PACS wise
var CRIT = ['No ekyc', 'Short SC', 'membership<30 days', 'Others'];
var SUBS = {D: 'General (A) members', E: 'Associate members', F: 'Total', G: 'A Class members', H: 'Associate members', I: 'Total',
  J: 'A Class members', K: 'Associate members', L: 'Total', N: 'A Class members', O: 'Associate members', P: 'Total',
  Q: 'A Class members', R: 'Associate members', S: 'Total'};
var PW_SHEETS = {Nellore: 'PACS wise Nellore', Kavali: 'PACS wise Kavali'};

function onOpen() {
  SpreadsheetApp.getUi().createMenu('PACS Tools')
    .addItem('Rebuild report sheets (keeps data)', 'rebuildReports')
    .addItem('Check data (diagnose)', 'diagnose')
    .addSeparator()
    .addItem('Setup progress WhatsApp triggers', 'setupProgressTriggers')
    .addItem('Send district progress Excel now', 'sendDistrictProgressNow')
    .addItem('Remove progress WhatsApp triggers', 'removeProgressTriggers')
    .addToUi();
}

function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  buildDailyData_(ss);
  rebuildReports();
  var def = ss.getSheetByName('Sheet1');
  if (def && ss.getSheets().length > 1) ss.deleteSheet(def);
  ss.setActiveSheet(ss.getSheetByName('Tracker'));
}

/** Keep only one copy of each progress-report trigger. */
function setupProgressTriggers() {
  removeNamedProgressTriggers_();
  ScriptApp.newTrigger('dailyDistrictProgressTrigger')
    .timeBased()
    .everyDays(1)
    .atHour(18)
    .nearMinute(30)
    .create();
  try {
    SpreadsheetApp.getUi().alert(
      'Triggers added:\n' +
      '- Time: daily at 18:30 IST\n' +
      '- Event: after each upload, when all 71 PACS report\n\n' +
      'Set optional Script Properties WHATSAPP_NUMBER (country code, digits only) and WA_* Cloud API properties if direct sending is required.'
    );
  } catch (e) {}
}

function removeProgressTriggers() {
  removeNamedProgressTriggers_();
  try { SpreadsheetApp.getUi().alert('Progress report triggers removed.'); } catch (e) {}
}

function removeNamedProgressTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'dailyDistrictProgressTrigger') ScriptApp.deleteTrigger(t);
  });
}

/** Time-driven fallback: share only if all 71 PACS have uploaded the latest report date. */
function dailyDistrictProgressTrigger() {
  maybeSendDistrictProgress_(true);
}

/** Event-driven check called after a successful PACS upload. */
function maybeSendDistrictProgressOnUpload() {
  maybeSendDistrictProgress_(false);
}

/** Manual menu action. */
function sendDistrictProgressNow() {
  var out = maybeSendDistrictProgress_(true, true);
  try {
    SpreadsheetApp.getUi().alert(
      out.sent
        ? 'District progress Excel prepared and WhatsApp sharing opened.\nExcel: ' + out.url
        : out.message
    );
  } catch (e) {}
  return out;
}

function maybeSendDistrictProgress_(timeDriven, force) {
  var p = getProgress('district', '', '');
  var total = p && p.agg ? p.agg.reported : 0;
  var dateKey = p ? p.date : '';
  var sentKey = 'WA_DISTRICT_SENT_' + dateKey.replace(/-/g, '');
  var props = PropertiesService.getScriptProperties();
  var result = {sent: false, total: total, date: dateKey, message: ''};
  if (total < 71 && !force) {
    result.message = total + ' of 71 PACS uploaded for ' + dateKey + '; report waiting.';
    return result;
  }

  if (!force && props.getProperty(sentKey) === '1') {
    result.message = 'Report for ' + dateKey + ' was already sent.';
    return result;
  }

  try {
    var report = buildDistrictProgressExcel_(p);
    result.url = report.url;
    var text = 'SPSR Nellore District Progress - ' + dateKey + '\n' +
      'All 71 PACS uploads completed.\nDistrict progress Excel: ' + report.url;
    result.message = text;

    var recipient = String(props.getProperty('WHATSAPP_NUMBER') || '').replace(/\D/g, '');
    var phoneId = props.getProperty('WHATSAPP_PHONE_NUMBER_ID');
    var token = props.getProperty('WHATSAPP_ACCESS_TOKEN');
    if (phoneId && token && recipient) {
      result.directApi = sendWhatsAppDocument_(phoneId, token, recipient, report.blob, text);
    } else {
      var waUrl = 'https://wa.me/' + (recipient ? recipient : '') + '?text=' + encodeURIComponent(text);
      result.waUrl = waUrl;
      result.message = 'Excel prepared. Open WhatsApp from the returned link and attach the downloaded Excel.';
    }
    props.setProperty(sentKey, '1');
    result.sent = true;
  } catch (e) {
    result.message = 'District progress report failed: ' + e.message;
  }
  return result;
}

function buildDistrictProgressExcel_(progress) {
  var ss = SpreadsheetApp.create('SPSR Nellore District Progress ' + progress.date);
  var summary = ss.getSheets()[0];
  summary.setName('District Summary');
  var uploaded = progress.uploaded || [];
  var uploadedMap = {};
  uploaded.forEach(function (x) { uploadedMap[x.n] = x; });
  var rows = [['District', 'SPSR Nellore'], ['Report date', progress.date],
    ['Uploaded PACS', progress.agg.reported], ['Total PACS', progress.agg.n],
    ['Pending PACS', progress.pending.length], ['Ready for elections', progress.agg.ready]];
  summary.getRange(1, 1, rows.length, 2).setValues(rows);
  summary.getRange(1, 1, 1, 2).setFontWeight('bold');
  summary.setFrozenRows(1);

  var status = ss.insertSheet('PACS Status');
  status.getRange(1, 1, 1, 6).setValues([['Sl.No', 'Division', 'PACS', 'Status', 'Uploaded at', 'Report date']]);
  var out = [];
  PACS.forEach(function (p, i) {
    var u = uploadedMap[p[3]];
    out.push([i + 1, p[0], p[3], u ? 'Uploaded' : 'Pending', u ? u.at : '', u ? progress.date : '']);
  });
  if (out.length) status.getRange(2, 1, out.length, 6).setValues(out);
  status.getRange(1, 1, 1, 6).setFontWeight('bold').setBackground('#1e3a8a').setFontColor('#ffffff');
  status.setFrozenRows(1);
  [80, 100, 260, 100, 130, 100].forEach(function (w, i) { status.setColumnWidth(i + 1, w); });
  SpreadsheetApp.flush();

  var blob = UrlFetchApp.fetch(
    'https://docs.google.com/spreadsheets/d/' + ss.getId() + '/export?format=xlsx',
    {headers: {Authorization: 'Bearer ' + ScriptApp.getOAuthToken()}, muteHttpExceptions: true}
  ).getBlob();
  if (blob.getContentType().indexOf('spreadsheet') < 0 && blob.getContentType().indexOf('excel') < 0 &&
      blob.getDataAsString().indexOf('<!DOCTYPE') >= 0) throw new Error('Could not export Excel report');
  blob.setName('SPSR Nellore District Progress ' + progress.date.replace(/-/g, '') + '.xlsx');

  var props = PropertiesService.getScriptProperties();
  var folderId = props.getProperty('REPORT_FOLDER_ID');
  var file;
  if (folderId) file = DriveApp.getFolderById(folderId).createFile(blob);
  else file = DriveApp.createFile(blob);
  ss.setTrashed(true);
  return {url: file.getUrl(), id: file.getId(), blob: blob};
}

/** Optional Meta WhatsApp Cloud API sender. Configure WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN. */
function sendWhatsAppDocument_(phoneNumberId, token, recipient, blob, caption) {
  var media = UrlFetchApp.fetch(
    'https://graph.facebook.com/v21.0/' + encodeURIComponent(phoneNumberId) + '/media',
    {
      method: 'post',
      headers: {Authorization: 'Bearer ' + token},
      payload: {
        messaging_product: 'whatsapp',
        type: blob.getContentType(),
        file: blob
      },
      muteHttpExceptions: true
    }
  );
  var mediaJson = JSON.parse(media.getContentText());
  if (!mediaJson.id) return {ok: false, error: mediaJson.error || 'Media upload failed'};
  var response = UrlFetchApp.fetch(
    'https://graph.facebook.com/v21.0/' + encodeURIComponent(phoneNumberId) + '/messages',
    {
      method: 'post',
      contentType: 'application/json',
      headers: {Authorization: 'Bearer ' + token},
      payload: JSON.stringify({
        messaging_product: 'whatsapp',
        to: recipient,
        type: 'document',
        document: {id: mediaJson.id, filename: blob.getName(), caption: caption}
      }),
      muteHttpExceptions: true
    }
  );
  return {ok: response.getResponseCode() >= 200 && response.getResponseCode() < 300,
    response: JSON.parse(response.getContentText())};
}

/** Receives the browser-generated PNG/PDF and sends both as WhatsApp documents. */
function sendDistrictProgressAttachments(files, caption, dateKey) {
  var props = PropertiesService.getScriptProperties();
  var recipient = String(props.getProperty('WHATSAPP_NUMBER') || '').replace(/\D/g, '');
  var phoneId = props.getProperty('WHATSAPP_PHONE_NUMBER_ID');
  var token = props.getProperty('WHATSAPP_ACCESS_TOKEN');
  var sentKey = 'WA_ATTACHMENTS_SENT_' + String(dateKey || '').replace(/-/g, '');
  if (props.getProperty(sentKey) === '1') {
    return {sent: false, message: 'The snapshot and Ceded PACS PDF for ' + dateKey + ' were already sent.'};
  }
  if (!recipient || !phoneId || !token) {
    return {
      sent: false,
      waUrl: 'https://wa.me/' + recipient + '?text=' + encodeURIComponent(caption),
      message: 'Both files downloaded. Configure the WhatsApp API to send automatically.'
    };
  }
  var results = [];
  (files || []).forEach(function (file, i) {
    var raw = Utilities.base64Decode(String(file.base64 || ''));
    var blob = Utilities.newBlob(raw, file.mime || 'application/octet-stream', file.name);
    var result = sendWhatsAppDocument_(phoneId, token, recipient, blob, i === 0 ? caption : '');
    results.push(result);
  });
  var allOk = results.length === 2 && results.every(function (r) { return r && r.ok; });
  if (allOk) props.setProperty(sentKey, '1');
  return {
    sent: allOk,
    message: allOk ? 'WhatsApp snapshot and Ceded PACS PDF sent.' : 'One or both WhatsApp attachments failed.',
    results: results
  };
}

/** Safe integration check: reports configuration presence only, never credential values. */
function checkWhatsAppIntegration() {
  var props = PropertiesService.getScriptProperties();
  var recipient = String(props.getProperty('WHATSAPP_NUMBER') || '').replace(/\D/g, '');
  var phoneId = String(props.getProperty('WHATSAPP_PHONE_NUMBER_ID') || '');
  var token = String(props.getProperty('WHATSAPP_ACCESS_TOKEN') || '');
  return {
    recipientConfigured: recipient.length >= 10,
    phoneNumberIdConfigured: phoneId.length > 0,
    accessTokenConfigured: token.length > 0,
    recipientDigits: recipient ? recipient.length : 0,
    ready: recipient.length >= 10 && phoneId.length > 0 && token.length > 0
  };
}

/** Rebuild Tracker / PACS wise (2 sheets) / Abstract from the current code. Daily_Data rows are kept. */
function rebuildReports() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var dd = ss.getSheetByName('Daily_Data');   // S.No column must show numbers, not dates
  if (dd) dd.getRange(FIRST_ROW, 1, Math.max(1, dd.getMaxRows() - FIRST_ROW + 1), 1).setNumberFormat('0');
  buildDailyData_(ss);                        // refresh the header row (data rows are kept)
  buildTracker_(ss);
  var info = {};
  ['Nellore', 'Kavali'].forEach(function (d) { info[d] = buildPacsWise_(ss, d); });
  buildAbstract_(ss, info);
  ['District_Report', 'PACS_Wise', 'PACS wise'].forEach(function (n) {
    var o = ss.getSheetByName(n); if (o && ss.getSheets().length > 1) ss.deleteSheet(o);
  });
  SpreadsheetApp.flush();
  try { SpreadsheetApp.getUi().alert('Report sheets rebuilt. PACS-day blocks in Daily_Data: ' + Math.max(0, Math.floor((ss.getSheetByName('Daily_Data').getLastRow() - FIRST_ROW + 1) / 4))); } catch (e) {}
}

function diagnose() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), d = ss.getSheetByName('Daily_Data'), NL = String.fromCharCode(10);
  var last = d.getLastRow(), msg = 'Daily_Data last row: ' + last + NL;
  if (last >= FIRST_ROW) {
    var r = d.getRange(last, 1, 1, 24).getValues()[0];
    msg += 'Last row -> B="' + r[1] + '"  M="' + r[12] + '"  T(date serial)=' + r[19] + ' = ' + d.getRange(last, 20).getDisplayValue() + '  X(key)="' + r[23] + '"' + NL;
    msg += 'Report date cell (PACS wise Nellore W2) = ' + ss.getSheetByName(PW_SHEETS.Nellore).getRange('W2').getDisplayValue();
  } else msg += 'No data rows yet (rows start at ' + FIRST_ROW + ').';
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) {}
  Logger.log(msg);
}

// ---------- helpers ----------
function sheet_(ss, name) { return ss.getSheetByName(name) || ss.insertSheet(name); }

function colLetter_(n) {
  var s = '';
  while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = (n - m - 1) / 26; }
  return s;
}

// Calendar day -> Google Sheets date serial number (time-zone independent, so the date can never shift)
function serial_(y, m, d) { return Date.UTC(y, m - 1, d) / 86400000 + 25569; }

function pad2_(n) { return ('0' + n).slice(-2); }

function keyOf_(name, y, m, d) { return name + '|' + y + '-' + pad2_(m) + '-' + pad2_(d); }

function box_(rg) { return rg.setBorder(true, true, true, true, true, true, '#000000', SpreadsheetApp.BorderStyle.SOLID); }

function reset_(s) {
  s.getRange(1, 1, s.getMaxRows(), s.getMaxColumns()).breakApart();
  s.clear(); s.clearConditionalFormatRules();
  s.getRange(1, 1, s.getMaxRows(), s.getMaxColumns()).setFontFamily('Calibri').setFontSize(11).setVerticalAlignment('middle');
}

// DCO "PACS wise" header (rows 1-4)
function drawPwHeader_(s, titleFormula) {
  s.getRange('A1:S1').merge().setFormula(titleFormula).setFontWeight('bold').setHorizontalAlignment('center');
  [['A2:A3', 'S.No.'], ['B2:B3', 'Name of the PACS'], ['C2:C3', 'PACS ready for elections' + String.fromCharCode(10) + '(Yes/No)'],
    ['D2:F2', 'Out of Col.3, Membership in ERP'], ['G2:I2', 'No of membes in e-voters list eligible to Vote as on date'],
    ['J2:L2', 'No. of members e-KYC done as on  date'], ['M2:P2', 'No. of In-eligible member as on date'],
    ['Q2:S2', 'Difference in members eligible for voting in comparison to previous day report']].forEach(function (t) {
    s.getRange(t[0]).merge().setValue(t[1]);
  });
  Object.keys(SUBS).forEach(function (k) { s.getRange(k + '3').setValue(SUBS[k]); });
  var nums = []; for (var i = 1; i <= 19; i++) nums.push(i);
  s.getRange('A4:S4').setValues([nums]).setFontWeight('bold');
  s.getRange('A2:S4').setHorizontalAlignment('center').setWrap(true);
  box_(s.getRange('A2:S4'));
  s.setRowHeight(2, 58);
  var w = [7, 30, 11, 9, 10, 7, 9, 10, 7, 10, 10, 7, 18, 10, 10, 7, 9, 9, 7];
  w.forEach(function (x, i) { s.setColumnWidth(i + 1, x * 8 + 10); });
}

// ---------- Daily_Data: database in DCO PACS-wise block format (4 rows per PACS per day) ----------
function buildDailyData_(ss) {
  var s = sheet_(ss, 'Daily_Data');
  var last = s.getLastRow();
  var keepData = last >= FIRST_ROW && String(s.getRange(FIRST_ROW, 24).getValue()) !== '' &&
    CRIT.indexOf(String(s.getRange(FIRST_ROW, 13).getValue())) >= 0;   // other column layout -> cleared
  if (!keepData) reset_(s);
  else { s.getRange(1, 1, FIRST_ROW - 1, s.getMaxColumns()).breakApart().clear(); }
  drawPwHeader_(s, '="PROGRESS REPORT ON VOTER & E-KYC OF MEMBERS OF PACS - DAILY DATA (all dates, latest: "&IFERROR(TEXT(MAX($T$5:$T),"dd-mm-yyyy"),"-")&")"');
  [['T', 'Report Date'], ['U', 'Division'], ['V', 'Uploaded At'], ['W', 'Uploaded By'], ['X', 'Key']].forEach(function (x) {
    s.getRange(x[0] + '2:' + x[0] + '3').merge().setValue(x[1]);
  });
  s.getRange('T2:X3').setHorizontalAlignment('center').setFontWeight('bold');
  s.getRange('T4:X4').setValues([[20, 21, 22, 23, 24]]).setFontWeight('bold').setHorizontalAlignment('center');
  box_(s.getRange('A2:X4'));
  s.setFrozenRows(4);
  [95, 80, 130, 180, 200].forEach(function (x, i) { s.setColumnWidth(20 + i, x); });
  s.getRange(FIRST_ROW, 20, s.getMaxRows() - FIRST_ROW + 1, 1).setNumberFormat('dd-mm-yyyy');
  s.getRange(FIRST_ROW, 22, s.getMaxRows() - FIRST_ROW + 1, 1).setNumberFormat('dd-mm-yyyy hh:mm');
  s.hideColumns(24);
}

// ---------- Tracker: 71 PACS x dates, red = not uploaded (from START_DATE) ----------
function buildTracker_(ss) {
  var t = sheet_(ss, 'Tracker');
  t.getRange(1, 1, t.getMaxRows(), t.getMaxColumns()).breakApart();
  t.clear(); t.clearConditionalFormatRules();
  var n = PACS.length;
  t.getRange(1, 1, 1, 4).setValues([['Division', 'S.No', 'PACS', 'Days Missing']]);
  var dates = [];
  for (var i = 0; i < DAYS; i++) {
    var g = new Date(Date.UTC(START_DATE.getFullYear(), START_DATE.getMonth(), START_DATE.getDate() + i));
    dates.push(serial_(g.getUTCFullYear(), g.getUTCMonth() + 1, g.getUTCDate()));
  }
  t.getRange(1, 5, 1, DAYS).setValues([dates]).setNumberFormat('dd-mmm');
  t.getRange(2, 1, n, 3).setValues(PACS.map(function (p) { return [p[0], p[2], p[3]]; }));
  var first = colLetter_(5), last = colLetter_(4 + DAYS), f = [];
  for (var r = 2; r <= n + 1; r++) {
    var row = [];
    for (var c = 5; c < 5 + DAYS; c++)
      row.push('=IF(COUNTIFS(Daily_Data!$T:$T,' + colLetter_(c) + '$1,Daily_Data!$B:$B,$C' + r + ')>0,"✔","")');
    f.push(row);
  }
  t.getRange(2, 5, n, DAYS).setFormulas(f).setHorizontalAlignment('center');
  var miss = [];
  for (var r2 = 2; r2 <= n + 1; r2++)
    miss.push(['=COUNTIFS($' + first + r2 + ':$' + last + r2 + ',"",$' + first + '$1:$' + last + '$1,"<="&TODAY())']);
  t.getRange(2, 4, n, 1).setFormulas(miss).setHorizontalAlignment('center');
  t.getRange(1, 1, 1, 4 + DAYS).setFontWeight('bold').setBackground('#1a73e8').setFontColor('#fff').setHorizontalAlignment('center');
  t.setFrozenRows(1); t.setFrozenColumns(3);
  t.setColumnWidth(3, 280); t.setColumnWidths(5, DAYS, 55);
  var rng = t.getRange(2, 5, n, DAYS);
  t.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=AND(' + first + '$1<=TODAY(),' + first + '2="")').setBackground('#f4a6a6').setRanges([rng]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=' + first + '2="✔"').setBackground('#b7e1cd').setRanges([rng]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenNumberGreaterThan(0).setBackground('#e06666').setFontColor('#fff').setRanges([t.getRange(2, 4, n, 1)]).build()]);
  var nel = PACS.filter(function (p) { return p[0] === 'Nellore'; }).length;
  t.getRange(nel + 1, 1, 1, 4 + DAYS).setBorder(null, null, true, null, null, null, '#000', SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
}

// ---------- PACS wise (one sheet per division) = DCO "PACS wise" sheet for the selected date ----------
function buildPacsWise_(ss, d) {
  var s = sheet_(ss, PW_SHEETS[d]);
  reset_(s);
  drawPwHeader_(s, '="PROGRESS REPORT ON VOTER & E-KYC OF MEMBERS OF PACS AS ON "&TEXT($W$2,"dd-mm-yyyy")&" - ' + d.toUpperCase() + ' DIVISION"');
  s.getRange('W1').setValue('Report date:').setFontWeight('bold');
  if (d === 'Nellore') {
    s.getRange('W2').setFormula('=MAX(Daily_Data!T5:T)').setBackground('#fff2cc').setNote('Type any date to see that day\'s report (Kavali sheet and Abstract follow this date)');
  } else {
    s.getRange('W2').setFormula("='" + PW_SHEETS.Nellore + "'!W2").setNote('Change the date in the Nellore sheet (W2)');
  }
  s.getRange('W2').setNumberFormat('dd-mm-yyyy'); s.setColumnWidth(23, 130);
  var empty = function () { var a = []; for (var i = 0; i < 21; i++) a.push(''); return a; };
  var sum = function (col, r, crit) {
    return '=SUMIFS(Daily_Data!' + col + ':' + col + ',Daily_Data!$X:$X,$T' + r + (crit ? ',Daily_Data!$M:$M,$M' + r : '') + ')';
  };
  var list = PACS.filter(function (p) { return p[0] === d; });
  var start = FIRST_ROW, row = start, lines = [], blocks = [];
  list.forEach(function (p) {
    var top = row;
    for (var i = 0; i < 4; i++) {
      var r = top + i, ln = empty();
      ln[19] = '=$B' + top + '&"|"&TEXT($W$2,"yyyy-mm-dd")';
      ln[20] = '=IF(COUNTIF(Daily_Data!$X:$X,$T' + r + ')=0,1,0)';
      ln[12] = CRIT[i]; ln[13] = sum('N', r, true); ln[14] = sum('O', r, true); ln[15] = '=N' + r + '+O' + r;
      if (i === 0) {
        ln[0] = p[2]; ln[1] = p[3];
        ln[2] = '=IFERROR(INDEX(Daily_Data!$C:$C,MATCH($T' + r + ',Daily_Data!$X:$X,0)),"")';
        ln[3] = sum('D', r); ln[4] = sum('E', r); ln[5] = '=D' + r + '+E' + r;
        ln[6] = sum('G', r); ln[7] = sum('H', r); ln[8] = '=G' + r + '+H' + r;
        ln[9] = sum('J', r); ln[10] = sum('K', r); ln[11] = '=J' + r + '+K' + r;
        ln[16] = sum('Q', r); ln[17] = sum('R', r); ln[18] = '=SUM(Q' + r + ':R' + r + ')';
      }
      lines.push(ln);
    }
    blocks.push(top); row += 4;
  });
  var end = row - 1, tr = row, tl = empty();
  // ready for elections = all PACS of the division except those reported "No"
  tl[1] = 'TOTAL:'; tl[2] = '=COUNTIF(C' + start + ':C' + end + ',"Yes")';
  for (var c = 3; c <= 18; c++) if (c !== 12) { var L = colLetter_(c + 1); tl[c] = '=SUM(' + L + start + ':' + L + end + ')'; }
  lines.push(tl);
  lines.push(empty());
  var ab = tr + 2;
  var h1 = empty(); h1[1] = 'ABSTRACT'; lines.push(h1);
  var h2 = empty(); h2[2] = 'A Class members'; h2[3] = 'Associate members'; h2[4] = 'Total'; lines.push(h2);
  CRIT.forEach(function (cr, i) {
    var q = empty(), r = ab + 2 + i; q[1] = cr;
    ['N', 'O', 'P'].forEach(function (L2, k) {
      q[2 + k] = '=SUMIFS(' + L2 + '$' + start + ':' + L2 + '$' + end + ',$M$' + start + ':$M$' + end + ',$B' + r + ')';
    });
    lines.push(q);
  });
  var qt = empty(); qt[1] = 'Total';
  ['C', 'D', 'E'].forEach(function (L3, i) { qt[2 + i] = '=SUM(' + L3 + (ab + 2) + ':' + L3 + (ab + 5) + ')'; });
  lines.push(qt);
  s.getRange(start, 1, lines.length, 21).setValues(lines);
  blocks.forEach(function (top) {
    s.getRange(top, 1, 4, 12).mergeVertically();    // A..L
    s.getRange(top, 17, 4, 3).mergeVertically();    // Q..S
  });
  box_(s.getRange(start, 1, tr - start + 1, 19));
  s.getRange(start, 1, tr - start + 1, 19).setHorizontalAlignment('center');
  [13, 14, 16].forEach(function (c2) { s.getRange(start, c2, tr - start, 1).setHorizontalAlignment('left'); });
  s.getRange(tr, 1, 1, 19).setFontWeight('bold');
  s.getRange(ab, 2, 1, 4).merge().setFontWeight('bold').setHorizontalAlignment('center');
  s.getRange(ab + 1, 3, 1, 3).setHorizontalAlignment('center').setWrap(true);
  box_(s.getRange(ab + 1, 2, 6, 4));
  s.getRange(ab + 6, 2, 1, 4).setFontWeight('bold');
  s.getRange(ab + 2, 3, 5, 3).setHorizontalAlignment('center');
  s.getRange(FIRST_ROW, 20, tr + 12, 2).setFontColor('#999999').setFontSize(8);
  s.hideColumns(20, 2);
  s.setConditionalFormatRules([SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=$U' + start + '=1')
    .setBackground('#f4a6a6').setRanges([s.getRange(start, 1, end - start + 1, 19)]).build()]);
  s.setFrozenRows(4);
  return {sheet: PW_SHEETS[d], total: tr, abs: ab + 2, count: list.length};
}

// ---------- Abstract = DCO "Abstract" sheet: Nellore / Kavali / District ----------
function buildAbstract_(ss, info) {
  var s = sheet_(ss, 'Abstract');
  reset_(s);
  s.getRange('U1').setValue('Report date is taken from "' + PW_SHEETS.Nellore + '" W2').setFontColor('#888888');
  var w = [7, 14, 11, 9, 10, 7, 9, 10, 7, 18, 10, 10, 7, 10, 10, 7, 9, 9, 7];
  w.forEach(function (x, i) { s.setColumnWidth(i + 1, x * 8 + 10); });
  var DT = "'" + PW_SHEETS.Nellore + "'!$W$2";
  var sub = {D: 'General (A) members', E: 'Associate members', F: 'Total', G: 'A Class members', H: 'Associate members', I: 'Total',
    K: 'A Class members', L: 'Associate members', M: 'Total', N: 'A Class members', O: 'Associate members', P: 'Total',
    Q: 'A Class members', R: 'Associate members', S: 'Total'};
  // Abstract column <- PACS wise column  (e-KYC N,O,P <- J,K,L ; the rest same)
  var map = {D: 'D', E: 'E', F: 'F', G: 'G', H: 'H', I: 'I', N: 'J', O: 'K', P: 'L', Q: 'Q', R: 'R', S: 'S'};
  // District consolidated block first (rows 1-10), then Nellore (14-24), Kavali (28-38)
  [{o: 0, div: null}, {o: 14, div: 'Nellore'}, {o: 28, div: 'Kavali'}].forEach(function (b) {
    var o = b.o, hd = o + 3, b0 = o + 6, tot = o + 10, src = b.div ? info[b.div] : null;
    var G = b.div ? "'" + src.sheet + "'!" : '';
    s.getRange(o + 1, 1, 1, 19).merge().setFormula('="PROGRESS REPORT ON VOTER & E-KYC OF MEMBERS OF PACS AS ON "&TEXT(' + DT + ',"dd-mm-yyyy")')
      .setFontWeight('bold').setHorizontalAlignment('center');
    s.getRange(o + 2, 1, 1, 19).merge().setValue(b.div ? 'Name of the Division: ' + b.div : 'Name of the District: SPSR Nellore  (CONSOLIDATED: Nellore + Kavali Divisions)').setFontWeight('bold');
    [['A', 'S.No.'], ['B', 'Total No. of PACS in the ' + (b.div ? 'Division' : 'District')], ['C', 'Total No. of PACS ready for elections']].forEach(function (x) {
      s.getRange(x[0] + hd + ':' + x[0] + (hd + 1)).merge().setValue(x[1]);
    });
    [['D', 'F', 'Out of Col.3, Membership in ERP (4)'], ['G', 'I', 'No of membes in e-voters list eligible to Vote as on date (5)'],
      ['J', 'M', 'No. of In-eligible member as on date (6)'], ['N', 'P', 'Out of col. No.4, No. of members e-KYC done as on  date (7)'],
      ['Q', 'S', 'Difference in members eligible for voting in comparison to previous day report (8)']].forEach(function (x) {
      s.getRange(x[0] + hd + ':' + x[1] + hd).merge().setValue(x[2]);
    });
    Object.keys(sub).forEach(function (k) { s.getRange(k + (hd + 1)).setValue(sub[k]); });
    s.getRange(o + 5, 1, 1, 19).setValues([[1, 2, 3, '4(a)', '4(b)', '4c', '5(a)', '5(b)', '5c', 'Criteria', '6(a)', '6(b)', '6c', '7(a)', '7(b)', '7c', '8(a)', '8(b)', '8c']]).setFontWeight('bold');
    s.getRange(hd, 1, 2, 19).setHorizontalAlignment('center').setWrap(true);
    s.getRange(o + 5, 1, 1, 19).setHorizontalAlignment('center');
    s.setRowHeight(hd, 59); s.setRowHeight(hd + 1, 48);
    s.getRange(b0, 1).setValue(1);
    s.getRange(b0, 2).setValue(b.div ? info[b.div].count : PACS.length);
    s.getRange(b0, 3).setFormula(b.div ? '=' + G + 'C' + src.total : '=C20+C34');
    Object.keys(map).forEach(function (k) {
      s.getRange(b0, k.charCodeAt(0) - 64).setFormula(b.div ? '=' + G + map[k] + src.total : '=' + k + '20+' + k + '34');
    });
    CRIT.forEach(function (cr, i) {
      var r = b0 + i;
      s.getRange(r, 10).setValue(cr);
      s.getRange(r, 11).setFormula(b.div ? '=' + G + 'C' + (src.abs + i) : '=K' + (20 + i) + '+K' + (34 + i));
      s.getRange(r, 12).setFormula(b.div ? '=' + G + 'D' + (src.abs + i) : '=L' + (20 + i) + '+L' + (34 + i));
      s.getRange(r, 13).setFormula('=SUM(K' + r + ':L' + r + ')');
    });
    ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'N', 'O', 'P', 'Q', 'R', 'S'].forEach(function (k) { s.getRange(k + b0 + ':' + k + (b0 + 3)).merge(); });
    s.getRange(tot, 1).setValue('TOTAL:');
    ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'N', 'O', 'P', 'Q', 'R', 'S'].forEach(function (k) { s.getRange(k + tot).setFormula('=' + k + b0); });
    ['K', 'L', 'M'].forEach(function (k) { s.getRange(k + tot).setFormula('=SUM(' + k + b0 + ':' + k + (b0 + 3) + ')'); });
    s.getRange(tot, 1, 1, 19).setFontWeight('bold');
    box_(s.getRange(hd, 1, tot - hd + 1, 19));
    s.getRange(b0, 1, 5, 19).setHorizontalAlignment('center');
    s.getRange(b0, 10, 4, 1).setHorizontalAlignment('left');
    s.setRowHeights(o + 5, 6, 30);
  });
}

// ---------- Web app ----------
/** "Website Update:" red scrolling line shown on top of the web pages. Newest first. [date, English message, Telugu message] - edit here only. */
var WEB_UPDATES = [
  ['11-Dec', 'NEW: Maps > "PACS Map" - build a PACS village map from the mandal map, with constituency numbers from the North-East.',
   'కొత్తది: Maps > "PACS Map" - మండల్ మ్యాప్ నుండి PACS విలేజ్ మ్యాప్, NE నుండి కాన్స్టిట్యూయెన్సీ నంబర్లతో.'],
  ['09-Dec', 'NEW: Interactive Dashboard - filters, heat map, click any PACS for details, CSV download.',
   'కొత్తది: ఇంటరాక్టివ్ డ్యాష్‌బోర్డ్ - ఫిల్టర్లు, హీట్ మ్యాప్, PACS పై క్లిక్ చేస్తే వివరాలు, CSV డౌన్‌లోడ్.'],
  ['08-Dec', 'NEW: "AI Tools" - Sahakara Sahay answers cooperative-law questions with Act sections and judgments.',
   'కొత్తది: "AI Tools" - సహకార సహాయ్ సహకార చట్టం ప్రశ్నలకు సెక్షన్లు, తీర్పులతో సమాధానం ఇస్తుంది.'],
  ['04-Dec', 'NEW: "Generate eKYC Daily Progress Report" - upload 3 PDFs, get the report + Excel.',
   'కొత్తది: "Generate eKYC Daily Progress Report" - 3 PDF లు అప్‌లోడ్ చేసి రిపోర్ట్ + Excel పొందండి.'],
  ['01-Dec', 'Maps: Varikuntapadu and Kondapuram mandal maps added.',
   'మ్యాప్స్: వరికుంటపాడు, కొండాపురం మండల మ్యాప్‌లు చేర్చబడ్డాయి.'],
  ['30-Nov', 'NEW: "Voters list preparation" - constituency-wise voters list in Excel.',
   'కొత్తది: "Voters list preparation" - కాన్స్టిట్యూయెన్సీ వారీ ఓటర్ల జాబితా Excel లో.'],
  ['26-Nov', 'NEW Dashboard tab "PACS-wise eKYC" with 2-day change and PDF.',
   'కొత్త డాష్‌బోర్డ్ ట్యాబ్ "PACS-wise eKYC": 2 రోజుల మార్పు, PDF.'],
  ['26-Nov', 'NEW check: 8(a)/8(b) = today eligible - yesterday eligible.',
   'కొత్త చెక్: 8(a)/8(b) = ఈ రోజు eligible - నిన్నటి eligible.'],
  ['25-Nov', 'Upload checks added: 4 - 5 = 6 and 4 - 6 = 7.',
   'అప్‌లోడ్ చెక్‌లు: 4 - 5 = 6 మరియు 4 - 6 = 7.']
];

/** Updates shown in the scrolling line: rows of sheet "Web_Updates" (A date, B English, C Telugu; newest first) if the sheet has any, else WEB_UPDATES above. No redeploy needed for sheet edits. */
function webUpdates_() {
  var list = WEB_UPDATES;
  try {
    var sh = SpreadsheetApp.getActive().getSheetByName('Web_Updates');
    if (sh && sh.getLastRow() > 1) {
      var rows = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getDisplayValues().filter(function (r) { return String(r[1]).trim(); });
      if (rows.length) list = rows.map(function (r) { return [r[0], r[1], r[2]]; });
    }
  } catch (err) {}
  // updates older than UPDATE_DAYS days are dropped automatically (date as 'dd-Mon', 'dd-Mon-yyyy' or 'dd-mm-yyyy'; unreadable dates are kept)
  var now = new Date(), MON = {jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11};
  return list.filter(function (u) {
    var m = /^\s*(\d{1,2})[-\/ ]([A-Za-z]{3,}|\d{1,2})(?:[-\/ ](\d{2,4}))?\s*$/.exec(String(u[0]));
    if (!m) return true;
    var mo = isNaN(m[2]) ? MON[m[2].slice(0, 3).toLowerCase()] : +m[2] - 1;
    if (mo === undefined) return true;
    var yr = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : now.getFullYear(), d = new Date(yr, mo, +m[1]);
    if (!m[3] && d.getTime() > now.getTime() + 2 * 86400000) d = new Date(yr - 1, mo, +m[1]);
    return (now.getTime() - d.getTime()) / 86400000 <= UPDATE_DAYS;
  });
}
var UPDATE_DAYS = 25;

/** No. of visitors shown at the bottom of the home page: +1 for each new visit (one per browser per day). Seed it by setting Script property VISIT_COUNT. */
function recordVisit(isNew) {
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var p = PropertiesService.getScriptProperties(), n = parseInt(p.getProperty('VISIT_COUNT') || '0', 10) || 0;
    if (isNew === true) { n++; p.setProperty('VISIT_COUNT', String(n)); }
    return n;
  } finally { lock.releaseLock(); }
}

/** Template helper: <?!= include('Name') ?> pastes another HTML file (used by Dashboard.html for DashBI.html) */
function include(name) { return HtmlService.createHtmlOutputFromFile(name).getContent(); }
/** Same, but a missing file gives '' instead of an error (data files like RskData, GpData, VbLabels are optional) */
function includeOpt(name) { try { return HtmlService.createHtmlOutputFromFile(name).getContent(); } catch (e) { return ''; } }

/** HTML of a page for the Upload page to show inside itself (same origin, so its height can be measured and it never needs an inner scroll bar) */
function getPageHtml(page) {
  if (['dash', 'maps', 'cons', 'ekyc', 'sahay'].indexOf(page) < 0) throw new Error('bad page');
  return pageOutput_(page, true).getContent();
}

function doGet(e) {
  if (e && e.parameter && e.parameter.page === 'eodentry') return eodPage_();
  if (e && e.parameter && e.parameter.api === 'dashboard') {
    return dashboardApi_(e.parameter);
  }
  if (e && e.parameter && e.parameter.api === 'eod') {
    return eodApi_(e.parameter);
  }
  var page = (e && e.parameter && e.parameter.page) || '';
  return pageOutput_(page, !!(e && e.parameter && e.parameter.embed === '1'), !!(e && e.parameter && e.parameter.intro === '0'));
}

function dashboardApi_(params) {
  var data = getDashAll(params.date || '');
  var json = JSON.stringify({updatedAt: new Date().toISOString(), dashboard: data.dash, ekyc: data.ek});
  var callback = String(params.callback || '');
  if (callback) {
    if (!/^[A-Za-z_$][0-9A-Za-z_$]*(\.[A-Za-z_$][0-9A-Za-z_$]*)*$/.test(callback)) {
      throw new Error('Invalid callback');
    }
    return ContentService.createTextOutput(callback + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function eodApi_(params) {
  var json = JSON.stringify({updatedAt: new Date().toISOString(), eod: getEodSheet(false)});
  var callback = String(params.callback || '');
  if (callback) {
    if (!/^[A-Za-z_$][0-9A-Za-z_$]*(\.[A-Za-z_$][0-9A-Za-z_$]*)*$/.test(callback)) {
      throw new Error('Invalid callback');
    }
    return ContentService.createTextOutput(callback + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function pageOutput_(page, embed, skipIntro) {
  var url = ScriptApp.getService().getUrl();
  var name = page === 'dash' ? 'Dashboard' : page === 'monitor' ? 'Monitor' : page === 'maps' ? 'Maps' : page === 'cons' ? 'Constituency' : page === 'ekyc' ? 'Ekyc' : page === 'sahay' ? 'Sahay' : page === 'visitors' ? 'Visitors' : 'Upload';
  var t = HtmlService.createTemplateFromFile(name);
  t.pacsJson = JSON.stringify(PACS.map(function (p) { return { d: p[0], n: p[3] }; }));
  t.backUrl = url;
  t.dashUrl = url + '?page=dash';
  t.mapsUrl = url + '?page=maps';
  t.consUrl = url + '?page=cons';
  t.ekUrl = url + '?page=ekyc';
  t.sahayUrl = url + '?page=sahay';
  t.updatesJson = JSON.stringify(webUpdates_()).replace(/<\//g, '<\\/');
  t.embed = embed;
  t.showIntro = false;
  if (name === 'Monitor') t.data = JSON.stringify(getMonitorData_()).replace(/<\//g, '<\\/');
  return t.evaluate().setTitle(name === 'Monitor' ? 'Nellore PACS Monitor' : name === 'Dashboard' ? 'PACS Dashboard' : name === 'Maps' ? 'Mandal Maps' : name === 'Constituency' ? 'Voters list preparation' : name === 'Ekyc' ? 'Generate eKYC Daily Progress Report' : name === 'Sahay' ? 'Sahakara Sahay' : name === 'Visitors' ? 'Visitors' : 'PACS Daily Report')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)   // allow the page to be shown inside another page (overlay / Google Sites)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// ---------- Eligible-members check against the previous report (rule active for report dates from 26-11-2026) ----------
var REDUCE_FROM = serial_(2026, 11, 26);

/** PACS name -> [{ser, G, H}] : eligible A / Associate of every stored report (first row of each block). */
function eligHistory_(s) {
  var last = s.getLastRow(), map = {};
  if (last < FIRST_ROW) return map;
  var n = last - FIRST_ROW + 1;
  var keys = s.getRange(FIRST_ROW, 24, n, 1).getValues(), gh = s.getRange(FIRST_ROW, 7, n, 2).getValues(), rd = s.getRange(FIRST_ROW, 3, n, 1).getValues();
  for (var i = 0; i < n; i++) {
    var m = /^(.*)\|(\d{4})-(\d{2})-(\d{2})$/.exec(String(keys[i][0] || ''));
    if (!m || rd[i][0] === '') continue;
    (map[m[1]] = map[m[1]] || []).push({ser: serial_(+m[2], +m[3], +m[4]), G: +gh[i][0] || 0, H: +gh[i][1] || 0});
  }
  return map;
}

/** Rule for 8(a)/8(b) only (report dates from 26-11-2026): 8(a) = eligible A today - eligible A in the previous stored report, same for 8(b).
 *  null when the entered 8(a)/8(b) are right; otherwise the details for the popup. */
function diffCheck_(hist, pacs, dser, v) {
  if (dser < REDUCE_FROM) return null;
  var best = null;
  (hist[pacs] || []).forEach(function (r) { if (r.ser < dser && (!best || r.ser > best.ser)) best = r; });
  if (!best) return null;
  var eA = v[2] - best.G, eB = v[3] - best.H;
  if (v[14] === eA && v[15] === eB && eA >= 0 && eB >= 0) return null;
  return {pacs: pacs, prevDate: serialToStr_(best.ser), prevA: best.G, prevB: best.H, todayA: v[2], todayB: v[3],
    expA: eA, expB: eB, enteredA: v[14], enteredB: v[15], reduced: eA < 0 || eB < 0};
}

/** For the upload form: eligible A / Associate of the previous stored report of this PACS (null before the rule starts / no earlier report). */
function getPrevEligible(pacs, dateStr) {
  var d = parseDate_(dateStr);
  var hist = eligHistory_(SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Daily_Data')), best = null;
  (hist[pacs] || []).forEach(function (r) { if (r.ser < d.dser && (!best || r.ser > best.ser)) best = r; });
  return best ? {prevDate: serialToStr_(best.ser), G: best.G, H: best.H} : null;
}

/** payload: {pacs, dateStr 'dd-mm-yyyy', ready 'Yes'|'No',
 *  v: [D,E,G,H,J,K, N1,O1,N2,O2,N3,O3,N4,O4, Q,R]}  (J,K = e-KYC done A/Assoc; N/O = in-eligible A/Assoc for No ekyc, Short SC, membership<30, Others) */
function submitReport(payload) {
  var p = PACS.filter(function (x) { return x[3] === payload.pacs; })[0];
  if (!p) throw new Error('Unknown PACS');
  var m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(payload.dateStr));
  if (!m) throw new Error('Report date not found (dd-mm-yyyy)');
  var dd = +m[1], mm = +m[2], yy = +m[3];
  var chk = new Date(Date.UTC(yy, mm - 1, dd));
  if (chk.getUTCDate() !== dd || chk.getUTCMonth() !== mm - 1) throw new Error('Invalid report date');
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  var tp = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd').split('-');
  var dser = serial_(yy, mm, dd);
  if (dser > serial_(+tp[0], +tp[1], +tp[2])) throw new Error('Report date is in the future');
  var v = (payload.v || []).map(function (x) { var n = Number(x); return isFinite(n) ? n : 0; });
  if (v.length < 16) throw new Error('Data incomplete');
  if (v.some(function (x, i) { return i < 14 && x < 0; })) throw new Error('Negative values not allowed (only Difference columns may be negative)');
  if (v.some(function (x) { return x !== Math.floor(x); })) throw new Error('Only whole numbers are allowed');
  var tF = v[0] + v[1], tI = v[2] + v[3], tL = v[4] + v[5], tP1 = v[6] + v[7], tP2 = v[8] + v[9];
  var tPT = v[6] + v[7] + v[8] + v[9] + v[10] + v[11] + v[12] + v[13];
  if (v[0] - v[6] !== v[4]) throw new Error('Check 4(a) ' + v[0] + ' - 6(a) No ekyc ' + v[6] + ' = ' + (v[0] - v[6]) + ', but 7(a) = ' + v[4]);
  if (v[1] - v[7] !== v[5]) throw new Error('Check 4(b) ' + v[1] + ' - 6(b) No ekyc ' + v[7] + ' = ' + (v[1] - v[7]) + ', but 7(b) = ' + v[5]);
  if (tF - tP1 !== tL) throw new Error('Check 4(c) ' + tF + ' - 6(c) No ekyc ' + tP1 + ' = ' + (tF - tP1) + ', but 7(c) = ' + tL);
  var inA = v[6] + v[8] + v[10] + v[12], inB = v[7] + v[9] + v[11] + v[13];
  if (v[0] - v[2] !== inA) throw new Error('Check 4(a) ' + v[0] + ' - 5(a) ' + v[2] + ' = ' + (v[0] - v[2]) + ', but 6(a) (sum of the 4 criteria) = ' + inA);
  if (v[1] - v[3] !== inB) throw new Error('Check 4(b) ' + v[1] + ' - 5(b) ' + v[3] + ' = ' + (v[1] - v[3]) + ', but 6(b) (sum of the 4 criteria) = ' + inB);
  if (tF - tI !== tPT) throw new Error('Check col 4 - col 5: ERP total (' + tF + ') - eligible (' + tI + ') does not equal total In-eligible (' + tPT + ')');
  if (tI > tF || tL > tF) throw new Error('Eligible or e-KYC done is more than ERP members');
  var ready = payload.ready === 'No' ? 'No' : 'Yes';
  var user = '';
  try { user = Session.getActiveUser().getEmail(); } catch (e) {}
  var where = '';
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var s = ss.getSheetByName('Daily_Data');
    var dc = diffCheck_(eligHistory_(s), p[3], dser, v);
    if (dc) {
      if (payload.diffChoice === 'fix') { v[14] = dc.expA; v[15] = dc.expB; }      // user chose "Use corrected data"
      else if (payload.diffChoice !== 'accept') throw new Error('DIFF|' + JSON.stringify(dc));   // "Accept my data" -> saved as entered
    }
    var key = keyOf_(p[3], yy, mm, dd), last = s.getLastRow(), row = -1;
    if (last >= FIRST_ROW) {
      var keys = s.getRange(FIRST_ROW, 24, last - FIRST_ROW + 1, 1).getValues();
      for (var i = 0; i < keys.length; i++) if (keys[i][0] === key) { row = FIRST_ROW + i; break; }
    }
    if (row < 0) row = Math.max(last + 1, FIRST_ROW);
    var now = new Date(), lines = [];
    for (var k = 0; k < 4; k++) {
      var r = row + k, ln = [];
      for (var c2 = 0; c2 < 24; c2++) ln.push('');
      ln[1] = p[3]; ln[12] = CRIT[k]; ln[13] = v[6 + 2 * k]; ln[14] = v[7 + 2 * k]; ln[15] = '=N' + r + '+O' + r;
      ln[19] = dser; ln[20] = p[0]; ln[23] = key;
      if (k === 0) {
        ln[0] = p[2]; ln[2] = ready; ln[3] = v[0]; ln[4] = v[1]; ln[5] = '=D' + r + '+E' + r;
        ln[6] = v[2]; ln[7] = v[3]; ln[8] = '=G' + r + '+H' + r;
        ln[9] = v[4]; ln[10] = v[5]; ln[11] = '=J' + r + '+K' + r;
        ln[16] = v[14]; ln[17] = v[15]; ln[18] = '=SUM(Q' + r + ':R' + r + ')'; ln[21] = now; ln[22] = user;
      }
      lines.push(ln);
    }
    s.getRange(row, 1, 4, 24).setValues(lines).setFontFamily('Calibri').setFontSize(11)
      .setHorizontalAlignment('center').setVerticalAlignment('middle');
    box_(s.getRange(row, 1, 4, 23));
    s.getRange(row, 13, 4, 1).setHorizontalAlignment('left');
    s.getRange(row, 1, 4, 1).setNumberFormat('0');
    s.getRange(row, 20, 4, 1).setNumberFormat('dd-mm-yyyy');
    s.getRange(row, 22, 1, 1).setNumberFormat('dd-mm-yyyy hh:mm');
    SpreadsheetApp.flush();
    if (s.getRange(row, 2).getValue() !== p[3]) throw new Error('Write verification failed at row ' + row);
    where = ' (rows ' + row + '-' + (row + 3) + ' of "' + s.getName() + '", report date ' + s.getRange(row, 20).getDisplayValue() + ')';
    try { logUpload_({mode: 'Single', pacs: p[3], dateStr: payload.dateStr, file: payload.fileName, fileIn: payload.fileIn, ready: ready, v: v, snap: payload.snap, user: user}); } catch (e) {}
  } finally { lock.releaseLock(); }
  try { maybeSendDistrictProgressOnUpload(); } catch (e) { Logger.log('District progress trigger failed: ' + e.message); }
  return 'Saved: ' + p[3] + ' for ' + payload.dateStr + where;
}

// ---------- Progress views for the web page (same totals as the Abstract sheet) ----------
function serialToStr_(n) {
  var d = new Date(Math.round((n - 25569) * 86400000));
  return pad2_(d.getUTCDate()) + '-' + pad2_(d.getUTCMonth() + 1) + '-' + d.getUTCFullYear();
}

/** 8(a)/8(b) are calculated, not typed: eligible today - eligible in the previous stored report of the same PACS
 *  (the first report of a PACS keeps its entered value). Used by every web view, Excel and PDF. */
function applyDiff_(recs) {
  var by = {};
  Object.keys(recs).forEach(function (k) { var o = recs[k]; (by[o.name] = by[o.name] || []).push(o); });
  Object.keys(by).forEach(function (n) {
    var l = by[n].sort(function (a, b) { return a.date - b.date; });
    for (var i = 1; i < l.length; i++) { l[i].v[14] = l[i].v[2] - l[i - 1].v[2]; l[i].v[15] = l[i].v[3] - l[i - 1].v[3]; }
  });
}

/** scope 'district' | 'division' ; div 'Nellore'|'Kavali' ; dateStr 'dd-mm-yyyy' or '' (= today / latest available) */
function getProgress(scope, div, dateStr) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), s = ss.getSheetByName('Daily_Data');
  var tz = ss.getSpreadsheetTimeZone();
  var tp = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd').split('-');
  var today = serial_(+tp[0], +tp[1], +tp[2]);
  var last = s.getLastRow(), recs = {}, dates = {};
  if (last >= FIRST_ROW) {
    s.getRange(FIRST_ROW, 1, last - FIRST_ROW + 1, 24).getValues().forEach(function (r) {
      var key = String(r[23] || ''), km = /\|(\d{4})-(\d{2})-(\d{2})$/.exec(key);   // date comes from the key (never shifts)
      if (!km) return;
      var ser = serial_(+km[1], +km[2], +km[3]);
      var o = recs[key] || (recs[key] = {name: r[1], div: r[20], date: ser, ready: '', at: '', v: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]});
      dates[ser] = true;
      if (r[2] !== '') {   // first row of the block
        o.ready = r[2];
        if (r[21] instanceof Date) o.at = Utilities.formatDate(r[21], tz, 'dd-MM HH:mm');
        o.v[0] = +r[3] || 0; o.v[1] = +r[4] || 0; o.v[2] = +r[6] || 0; o.v[3] = +r[7] || 0; o.v[4] = +r[9] || 0; o.v[5] = +r[10] || 0;
        o.v[14] = +r[16] || 0; o.v[15] = +r[17] || 0;
      }
      var ci = CRIT.indexOf(String(r[12]));
      if (ci >= 0) { o.v[6 + 2 * ci] = +r[13] || 0; o.v[7 + 2 * ci] = +r[14] || 0; }
    });
  }
  applyDiff_(recs);
  var want = null, note = '';
  var m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(dateStr || ''));
  if (m) want = serial_(+m[3], +m[2], +m[1]);
  if (want === null) {
    want = today;
    if (!dates[want]) {   // nothing uploaded today yet -> latest earlier date
      var prev = Object.keys(dates).map(Number).filter(function (x) { return x <= today; }).sort(function (a, b) { return b - a; })[0];
      if (prev) { want = prev; note = 'No uploads on ' + serialToStr_(today) + ' yet - showing the latest date with data.'; }
    }
  }
  var inScope = PACS.filter(function (p) { return scope === 'district' || p[0] === div; });
  var agg = {n: inScope.length, ready: 0, reported: 0, v: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]}, noCount = 0;
  var pdate = function (ser) {
    var g = new Date(Math.round((ser - 25569) * 86400000));
    return keyOf_('', g.getUTCFullYear(), g.getUTCMonth() + 1, g.getUTCDate());
  };
  var up = function (ser) {
    var k = pdate(ser).slice(1), out = [];
    inScope.forEach(function (p) { var o = recs[p[3] + '|' + k.slice(0)]; if (o) out.push({n: p[3], d: p[0], at: o.at}); });
    return out;
  };
  var todayList = up(want), yList = up(want - 1);
  todayList.forEach(function (x) {
    var o = recs[x.n + '|' + pdate(want).slice(1)];
    agg.reported++; if (o.ready === 'No') noCount++;
    for (var i = 0; i < 16; i++) agg.v[i] += o.v[i];
  });
  agg.ready = agg.reported - noCount;   // ready for elections = PACS that uploaded on this date and are not 'No' (not a fixed number)
  var doneSet = {}; todayList.forEach(function (x) { doneSet[x.n] = true; });
  var pending = inScope.filter(function (p) { return !doneSet[p[3]]; }).map(function (p) { return {n: p[3], d: p[0]}; });
  // date-wise history (newest first): who uploaded and who is still pending on every date from the first data date up to the chosen date
  var startSer = serial_(START_DATE.getFullYear(), START_DATE.getMonth() + 1, START_DATE.getDate());   // history is shown only from the tracker start date (23-11-2026)
  var firstSer = startSer, history = [];
  if (firstSer) for (var ds = want; ds >= firstSer && history.length < 90; ds--) {
    var upl = up(ds), got = {}; upl.forEach(function (x) { got[x.n] = true; });
    history.push({date: serialToStr_(ds), uploaded: upl, pending: inScope.filter(function (q) { return !got[q[3]]; }).map(function (q) { return {n: q[3], d: q[0]}; })});
  }
  return {scope: scope, div: div, date: serialToStr_(want), yesterday: serialToStr_(want - 1), note: note, agg: agg,
    uploaded: todayList, uploadedYesterday: yList, pending: pending, history: history};
}

// ---------- Bulk upload + PACS-wise (date wise) data for the web page ----------
function parseDate_(dateStr) {
  var m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(dateStr));
  if (!m) throw new Error('Report date not found (dd-mm-yyyy)');
  var dd = +m[1], mm = +m[2], yy = +m[3];
  var chk = new Date(Date.UTC(yy, mm - 1, dd));
  if (chk.getUTCDate() !== dd || chk.getUTCMonth() !== mm - 1) throw new Error('Invalid report date');
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  var tp = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd').split('-');
  var dser = serial_(yy, mm, dd);
  if (dser > serial_(+tp[0], +tp[1], +tp[2])) throw new Error('Report date is in the future');
  return {dd: dd, mm: mm, yy: yy, dser: dser};
}

// returns an error text, or '' when the 16 values tally
function checkV_(v) {
  if (v.length < 16) return 'Data incomplete';
  if (v.some(function (x, i) { return i < 14 && x < 0; })) return 'Negative values not allowed';
  if (v.some(function (x) { return x !== Math.floor(x); })) return 'Only whole numbers are allowed';
  var tF = v[0] + v[1], tI = v[2] + v[3], tL = v[4] + v[5], tP1 = v[6] + v[7], tP2 = v[8] + v[9];
  var tPT = v[6] + v[7] + v[8] + v[9] + v[10] + v[11] + v[12] + v[13];
  if (v[0] - v[6] !== v[4]) return '4(a) ' + v[0] + ' - 6(a) No eKYC ' + v[6] + ' = ' + (v[0] - v[6]) + ', but 7(a) = ' + v[4];
  if (v[1] - v[7] !== v[5]) return '4(b) ' + v[1] + ' - 6(b) No eKYC ' + v[7] + ' = ' + (v[1] - v[7]) + ', but 7(b) = ' + v[5];
  if (tF - tP1 !== tL) return '4(c) ' + tF + ' - 6(c) No eKYC ' + tP1 + ' = ' + (tF - tP1) + ', but 7(c) = ' + tL;
  var inA = v[6] + v[8] + v[10] + v[12], inB = v[7] + v[9] + v[11] + v[13];
  if (v[0] - v[2] !== inA) return '4(a) ' + v[0] + ' - 5(a) ' + v[2] + ' = ' + (v[0] - v[2]) + ', but 6(a) (sum of the 4 criteria) = ' + inA;
  if (v[1] - v[3] !== inB) return '4(b) ' + v[1] + ' - 5(b) ' + v[3] + ' = ' + (v[1] - v[3]) + ', but 6(b) (sum of the 4 criteria) = ' + inB;
  if (tF - tI !== tPT) return 'Total Members ' + tF + ' - Eligible Voters ' + tI + ' = ' + (tF - tI) + ', but Ineligible Voters = ' + tPT;
  if (tI > tF || tL > tF) return 'Eligible or eKYC done is more than Total Members';
  return '';
}

function blockLines_(p, ready, v, row, dser, key, user, now) {
  var lines = [];
  for (var k = 0; k < 4; k++) {
    var r = row + k, ln = [];
    for (var c2 = 0; c2 < 24; c2++) ln.push('');
    ln[1] = p[3]; ln[12] = CRIT[k]; ln[13] = v[6 + 2 * k]; ln[14] = v[7 + 2 * k]; ln[15] = '=N' + r + '+O' + r;
    ln[19] = dser; ln[20] = p[0]; ln[23] = key;
    if (k === 0) {
      ln[0] = p[2]; ln[2] = ready; ln[3] = v[0]; ln[4] = v[1]; ln[5] = '=D' + r + '+E' + r;
      ln[6] = v[2]; ln[7] = v[3]; ln[8] = '=G' + r + '+H' + r;
      ln[9] = v[4]; ln[10] = v[5]; ln[11] = '=J' + r + '+K' + r;
      ln[16] = v[14]; ln[17] = v[15]; ln[18] = '=SUM(Q' + r + ':R' + r + ')'; ln[21] = now; ln[22] = user;
    }
    lines.push(ln);
  }
  return lines;
}

function writeBlock_(s, row, lines) {
  s.getRange(row, 1, 4, 24).setValues(lines).setFontFamily('Calibri').setFontSize(11)
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
  box_(s.getRange(row, 1, 4, 23));
  s.getRange(row, 13, 4, 1).setHorizontalAlignment('left');
  s.getRange(row, 20, 4, 1).setNumberFormat('dd-mm-yyyy');
  s.getRange(row, 22, 1, 1).setNumberFormat('dd-mm-yyyy hh:mm');
}

/** payload: {dateStr 'dd-mm-yyyy', items: [{pacs, ready, v[16]}]}  -> one report date, many PACS (same layout as the DCO "PACS wise" file) */
function submitBulk(payload) {
  var d = parseDate_(payload.dateStr);
  var items = payload.items || [];
  if (!items.length) throw new Error('Nothing to upload');
  var user = '';
  try { user = Session.getActiveUser().getEmail(); } catch (e) {}
  var results = [], saved = 0;
  var lock = LockService.getScriptLock(); lock.waitLock(60000);
  try {
    var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Daily_Data');
    var last = s.getLastRow(), rowOf = {};
    if (last >= FIRST_ROW) {
      s.getRange(FIRST_ROW, 24, last - FIRST_ROW + 1, 1).getValues().forEach(function (r, i) {
        if (r[0] && rowOf[r[0]] === undefined) rowOf[r[0]] = FIRST_ROW + i;
      });
    }
    var next = Math.max(last + 1, FIRST_ROW), now = new Date(), hist = eligHistory_(s);
    items.forEach(function (it) {
      var p = PACS.filter(function (x) { return x[3] === it.pacs; })[0];
      if (!p) { results.push({pacs: it.pacs, ok: false, msg: 'Unknown PACS'}); return; }
      var v = (it.v || []).map(function (x) { var n = Number(x); return isFinite(n) ? n : 0; });
      var bad = checkV_(v);
      if (bad) { results.push({pacs: p[3], ok: false, msg: bad}); return; }
      var dc = diffCheck_(hist, p[3], d.dser, v);
      if (dc) {
        if (it.diffChoice === 'fix') { v[14] = dc.expA; v[15] = dc.expB; }
        else if (it.diffChoice !== 'accept') { results.push({pacs: p[3], ok: false, diff: true, msg: '8(a)/8(b) does not match yesterday data', red: dc}); return; }
      }
      var key = keyOf_(p[3], d.yy, d.mm, d.dd), row = rowOf[key], replaced = row !== undefined;
      if (!replaced) { row = next; next += 4; rowOf[key] = row; }
      writeBlock_(s, row, blockLines_(p, it.ready === 'No' ? 'No' : 'Yes', v, row, d.dser, key, user, now));
      saved++; results.push({pacs: p[3], ok: true, msg: replaced ? 'updated' : 'saved'});
      try { logUpload_({mode: 'Bulk', pacs: p[3], dateStr: payload.dateStr, file: payload.fileName, fileIn: it.file, ready: it.ready === 'No' ? 'No' : 'Yes', v: v, user: user}); } catch (e) {}
    });
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  try { maybeSendDistrictProgressOnUpload(); } catch (e) { Logger.log('District progress trigger failed: ' + e.message); }
  return {saved: saved, failed: results.length - saved, results: results, date: payload.dateStr};
}

/** days (optional): read only the rows of the last `days` days before the newest stored date (1 cheap key-column read, then the 24 columns of the recent rows only). No argument = the whole sheet. */
function readRecs_(days) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), s = ss.getSheetByName('Daily_Data'), tz = ss.getSpreadsheetTimeZone();
  var tp = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd').split('-');
  var today = serial_(+tp[0], +tp[1], +tp[2]), last = s.getLastRow(), recs = {}, dates = {}, off = 0;
  if (last >= FIRST_ROW && days) {
    var ks = s.getRange(FIRST_ROW, 24, last - FIRST_ROW + 1, 1).getValues(), sers = [], mx = 0;
    for (var i = 0; i < ks.length; i++) {
      var m = /\|(\d{4})-(\d{2})-(\d{2})$/.exec(String(ks[i][0] || '')), v = m ? serial_(+m[1], +m[2], +m[3]) : 0;
      sers.push(v); if (v > mx) mx = v;
    }
    for (off = 0; off < sers.length && sers[off] < mx - days; off++);   // first row of the window
    if (off >= sers.length) off = 0;
  }
  if (last >= FIRST_ROW) {
    s.getRange(FIRST_ROW + off, 1, last - FIRST_ROW + 1 - off, 24).getValues().forEach(function (r, idx) {
      var key = String(r[23] || ''), km = /\|(\d{4})-(\d{2})-(\d{2})$/.exec(key);
      if (!km) return;
      var ser = serial_(+km[1], +km[2], +km[3]);
      var o = recs[key] || (recs[key] = {name: r[1], div: r[20], date: ser, row: FIRST_ROW + off + idx, ready: '', v: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]});
      dates[ser] = true;
      if (r[2] !== '') {
        o.ready = r[2];
        o.v[0] = +r[3] || 0; o.v[1] = +r[4] || 0; o.v[2] = +r[6] || 0; o.v[3] = +r[7] || 0; o.v[4] = +r[9] || 0; o.v[5] = +r[10] || 0;
        o.v[14] = +r[16] || 0; o.v[15] = +r[17] || 0;
      }
      var ci = CRIT.indexOf(String(r[12]));
      if (ci >= 0) { o.v[6 + 2 * ci] = +r[13] || 0; o.v[7 + 2 * ci] = +r[14] || 0; }
    });
  }
  applyDiff_(recs);
  return {recs: recs, dates: dates, today: today};
}

/** mode 'date': every PACS of the division for one date | mode 'pacs': one PACS for all stored dates */
function getPacsData(div, mode, dateStr, pacsName) {
  var R = readRecs_(), recs = R.recs, today = R.today;
  var kf = function (name, ser) {
    var g = new Date(Math.round((ser - 25569) * 86400000));
    return keyOf_(name, g.getUTCFullYear(), g.getUTCMonth() + 1, g.getUTCDate());
  };
  var allDates = Object.keys(R.dates).map(Number).sort(function (a, b) { return b - a; });
  var dateList = allDates.map(serialToStr_);
  if (mode === 'pacs') {
    var rows = [];
    Object.keys(recs).forEach(function (k) {
      var o = recs[k]; if (o.name === pacsName) rows.push({date: serialToStr_(o.date), ser: o.date, ready: o.ready, v: o.v, row: o.row});
    });
    rows.sort(function (a, b) { return b.ser - a.ser; });
    return {mode: 'pacs', name: pacsName, rows: rows, dates: dateList};
  }
  var want = null, note = '', m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(dateStr || ''));
  if (m) want = serial_(+m[3], +m[2], +m[1]);
  if (want === null) {
    var latest = allDates.filter(function (x) { return x <= today; })[0];
    if (latest === undefined) return {mode: 'date', div: div, date: '', note: 'No data stored yet.', rows: [], dates: dateList};
    want = latest;
  }
  var list = PACS.filter(function (p) { return p[0] === div; });
  var out = list.map(function (p) {
    var o = recs[kf(p[3], want)];
    return o ? {sno: p[2], name: p[3], ok: true, ready: o.ready, v: o.v, row: o.row} : {sno: p[2], name: p[3], ok: false};
  });
  // identical numbers under different PACS = almost certainly a copy/paste (or wrong-upload) error
  var sig = {};
  out.forEach(function (r) { if (r.ok && (r.v[0] + r.v[1]) > 0) { var k = r.v.join(','); (sig[k] = sig[k] || []).push(r.name); } });
  var dups = Object.keys(sig).filter(function (k) { return sig[k].length > 1; }).map(function (k) { return sig[k]; });
  return {mode: 'date', div: div, date: serialToStr_(want), note: note, rows: out, dates: dateList, dups: dups};
}

// ---------- Dashboard (separate page: ?page=dash) ----------
/** Ceded PACS (16). Every other PACS is an Affiliated PACS. */
var CEDED_PACS = ['Indukurpet C.A.C.S', 'Nidimusali PACS', 'Mamidipudi PACS', 'Kalivelapalem PACS', 'SFSCS, Atmakur', 'Budanam PACS',
  'SNVR PACS (ALLUR)', 'INDUPURU PACS', 'PURINI PACS', 'DAGADARTHI PACS', 'BUCHIREDDYPALEM COOP. AGRL. CREDIT SOCIETY', 'VAVVERU COOP. RURAL CREDIT SOCIETY',
  'TALAMANCHI PACS', 'YALLAYA PALEM PACS', 'VIDAVALURU PACS', 'PARLAPALLI PACS'];

/** Dashboard tab "PACS-wise eKYC": ERP members, eKYC done and No eKYC (A / Associate) per PACS + eKYC-done change of the last 2 days vs the day before. */
function getEkycTable(dateStr) { return ekFrom_(readRecs_(dashDays_(dateStr)), dateStr); }
function ekFrom_(R, dateStr) {
  var recs = R.recs, today = R.today;
  var asc = Object.keys(R.dates).map(Number).sort(function (a, b) { return a - b; });
  if (!asc.length) return {empty: true, note: 'No data stored yet. Upload reports first.'};
  var want = null, note = '', m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(dateStr || ''));
  if (m) want = serial_(+m[3], +m[2], +m[1]);
  else {
    var le = asc.filter(function (x) { return x <= today; });
    want = le.length ? le[le.length - 1] : asc[asc.length - 1];
    if (want !== today) note = 'No uploads on ' + serialToStr_(today) + ' yet - showing the latest date with data (' + serialToStr_(want) + ').';
  }
  var kf = function (name, ser) {
    var g = new Date(Math.round((ser - 25569) * 86400000));
    return keyOf_(name, g.getUTCFullYear(), g.getUTCMonth() + 1, g.getUTCDate());
  };
  // the two columns compare consecutive REPORT dates (a day without any upload, e.g. a holiday, is skipped)
  var rd = asc.filter(function (x) { return x <= want; });
  var d2 = rd.length ? rd[rd.length - 1] : want, d1 = rd.length > 1 ? rd[rd.length - 2] : null, d0 = rd.length > 2 ? rd[rd.length - 3] : null;
  var days = [d1 === null ? d2 : d1, d2];
  var rows = PACS.map(function (p) {
    var o = recs[kf(p[3], want)];
    var ek = function (ser) { var r = ser === null ? null : recs[kf(p[3], ser)]; return r ? r.v[4] + r.v[5] : null; };
    var diff = function (a, b) { var x = ek(a), y = ek(b); return x === null || y === null ? null : x - y; };
    var dl = [d0 === null || d1 === null ? null : diff(d1, d0), d1 === null ? null : diff(d2, d1)];
    return {sno: p[2], name: p[3], div: p[0], ced: CEDED_PACS.indexOf(p[3]) >= 0, has: !!o, v: o ? o.v.slice(0, 6) : null, dl: dl};   // v = [ERP A, ERP Assoc, eligible A, eligible Assoc, eKYC A, eKYC Assoc]
  });
  return {date: serialToStr_(want), note: note, days: days.map(serialToStr_), rows: rows};
}

/** Days of history the dashboards read: 45 normally, more when an older date is asked for. */
function dashDays_(dateStr) {
  var m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(dateStr || ''));
  if (!m) return 45;
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), tp = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd').split('-');
  return Math.max(45, serial_(+tp[0], +tp[1], +tp[2]) - serial_(+m[3], +m[2], +m[1]) + 20);
}
/** Voter & e-KYC dashboard + PACS-wise eKYC table from ONE sheet read (the page asks for both at once). */
function getDashAll(dateStr) {
  var R = readRecs_(dashDays_(dateStr));
  return {dash: dashFrom_(R, dateStr), ek: ekFrom_(R, dateStr)};
}
function getDashboard(dateStr) { return dashFrom_(readRecs_(dashDays_(dateStr)), dateStr); }
function dashFrom_(R, dateStr) {
  var recs = R.recs, today = R.today;
  var asc = Object.keys(R.dates).map(Number).sort(function (a, b) { return a - b; });
  if (!asc.length) return {empty: true, note: 'No data stored yet. Upload reports first.'};
  var want = null, note = '', m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(dateStr || ''));
  if (m) want = serial_(+m[3], +m[2], +m[1]);
  else {
    var le = asc.filter(function (x) { return x <= today; });
    want = le.length ? le[le.length - 1] : asc[asc.length - 1];
    if (want !== today) note = 'No uploads on ' + serialToStr_(today) + ' yet - showing the latest date with data (' + serialToStr_(want) + ').';
  }
  var kf = function (name, ser) {
    var g = new Date(Math.round((ser - 25569) * 86400000));
    return keyOf_(name, g.getUTCFullYear(), g.getUTCMonth() + 1, g.getUTCDate());
  };
  var z = function () { return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; };
  var mk = function (n) { return {n: n, reported: 0, no: 0, ready: 0, v: z()}; };
  var cnt = function (d) { return PACS.filter(function (p) { return p[0] === d; }).length; };
  var dist = mk(PACS.length), dv = {Nellore: mk(cnt('Nellore')), Kavali: mk(cnt('Kavali'))}, rows = [];
  PACS.forEach(function (p) {
    var o = recs[kf(p[3], want)], y = recs[kf(p[3], want - 1)];
    if (o) [dist, dv[p[0]]].forEach(function (a) {
      a.reported++; if (o.ready === 'No') a.no++;
      for (var i = 0; i < 16; i++) a.v[i] += o.v[i];
    });
    rows.push({sno: p[2], name: p[3], div: p[0], has: !!o, yd: !!y, ready: o ? o.ready : '', v: o ? o.v : null, pv: y ? y.v : null});
  });
  [dist, dv.Nellore, dv.Kavali].forEach(function (a) { a.ready = a.reported - a.no; });   // from the data uploaded for that date
  var by = {};
  Object.keys(recs).forEach(function (k) {
    var o = recs[k], v = o.v, t = by[o.date] || (by[o.date] = {n: 0, F: 0, I: 0, L: 0, PT: 0});
    t.n++; t.F += v[0] + v[1]; t.I += v[2] + v[3]; t.L += v[4] + v[5];
    t.PT += v[6] + v[7] + v[8] + v[9] + v[10] + v[11] + v[12] + v[13];
  });
  var last = asc.filter(function (s) { return s <= want; }).slice(-30);
  var trend = last.map(function (s) {
    var t = by[s]; return {d: serialToStr_(s).slice(0, 5), n: t.n, F: t.F, I: t.I, L: t.L, PT: t.PT};
  });
  var hist = {};
  PACS.forEach(function (p) {
    hist[p[3]] = last.map(function (s) {
      var o = recs[kf(p[3], s)]; if (!o) return null; var v = o.v;
      return [v[0] + v[1], v[2] + v[3], v[4] + v[5], v[6] + v[7] + v[8] + v[9] + v[10] + v[11] + v[12] + v[13]];   // members, eligible, e-KYC, in-eligible
    });
  });
  return {date: serialToStr_(want), yesterday: serialToStr_(want - 1), note: note, district: dist, div: dv, rows: rows, trend: trend,
    dates: last.map(function (s) { return serialToStr_(s).slice(0, 5); }), dfull: last.map(function (s) { return serialToStr_(s); }), hist: hist};
}

// ---------- Stored "PACS Dashboard dd-mm-yyyy.html" files (built daily by the Excel automation) shown inside the Dashboard page ----------
var EOD_SHEET = 'EOD_Dashboards', EOD_CHUNK = 40000;

function eodSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), s = ss.getSheetByName(EOD_SHEET);
  if (!s) {
    s = ss.insertSheet(EOD_SHEET);
    s.getRange(1, 1, 1, 3).setValues([['Date (yyyy-mm-dd)', 'Part', 'HTML chunk (do not edit)']]).setFontWeight('bold');
    s.setFrozenRows(1); s.setColumnWidth(1, 130); s.setColumnWidth(3, 400);
  }
  return s;
}

function eodKey_(dateStr) {
  var m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(dateStr || ''));
  if (!m) throw new Error('Date must be dd-mm-yyyy');
  return m[3] + '-' + m[2] + '-' + m[1];
}

/** Save (or replace) the dashboard HTML of one day. */
function saveEodDashboard(dateStr, html) {
  var key = eodKey_(dateStr);
  html = String(html || '');
  if (html.length < 200 || html.length > 600000) throw new Error('File size looks wrong');
  if (!/<(div|section|svg|table)\b/i.test(html)) throw new Error('This is not a dashboard HTML file');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var s = eodSheet_(), last = s.getLastRow();
    if (last >= 2) {
      var keys = s.getRange(2, 1, last - 1, 1).getValues(), del = [];
      keys.forEach(function (r, i) { if (String(r[0]) === key) del.push(i + 2); });
      for (var i = del.length - 1; i >= 0; i--) s.deleteRow(del[i]);
    }
    var rows = [];
    for (var p = 0, n = 0; p < html.length; p += EOD_CHUNK, n++) rows.push([key, n, html.substr(p, EOD_CHUNK)]);
    s.getRange(s.getLastRow() + 1, 1, rows.length, 3).setNumberFormat('@').setValues(rows);
  } finally { lock.releaseLock(); }
  return {ok: true, date: dateStr, parts: Math.ceil(html.length / EOD_CHUNK)};
}

/** dates (dd-mm-yyyy), newest first */
function listEodDashboards() {
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(EOD_SHEET);
  if (!s || s.getLastRow() < 2) return [];
  var seen = {};
  s.getRange(2, 1, s.getLastRow() - 1, 1).getValues().forEach(function (r) { seen[String(r[0])] = true; });
  return Object.keys(seen).sort().reverse().map(function (k) { return k.slice(8, 10) + '-' + k.slice(5, 7) + '-' + k.slice(0, 4); });
}

/** html of one day ('' = newest) */
function getEodDashboard(dateStr) {
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(EOD_SHEET);
  if (!s || s.getLastRow() < 2) return {date: '', html: ''};
  var key = dateStr ? eodKey_(dateStr) : null, meta = s.getRange(2, 1, s.getLastRow() - 1, 2).getValues();
  if (!key) key = meta.map(function (r) { return String(r[0]); }).sort().pop();
  var parts = [];
  meta.forEach(function (r, i) { if (String(r[0]) === key) parts.push({n: +r[1], row: i + 2}); });
  parts.sort(function (a, b) { return a.n - b.n; });
  var html = parts.map(function (p) { return String(s.getRange(p.row, 3).getValue()); }).join('');
  return {date: key.slice(8, 10) + '-' + key.slice(5, 7) + '-' + key.slice(0, 4), html: html};
}

// ---------- Live EOD dashboard = the "Nellore PACS Dashboard" Google Sheet (built by the Excel automation) ----------
var EOD_SS_ID = '1IAr0dPg9NDKuA3ija9HkDV45t3E6B9hM_9Dp_4S0Mg4';

function trimRows_(rows) {
  var n = rows.length;
  while (n > 0 && rows[n - 1].every(function (x) { return x === ''; })) n--;
  return rows.slice(0, n);
}

/** Summary + B_EOD + A_Tickets + PACS_Status of that spreadsheet (display values). Cached for 2 minutes. */
function getEodSheet(force) {
  var cache = CacheService.getScriptCache();
  if (!force) { var hit = cache.get('eodSheetV1'); if (hit) return JSON.parse(hit); }
  var ss;
  try { ss = SpreadsheetApp.openById(EOD_SS_ID); }
  catch (e) { throw new Error('Cannot open the "Nellore PACS Dashboard" sheet. Share it with the Google account that owns this web app.'); }
  var get = function (name, rng) {
    var s = ss.getSheetByName(name); if (!s) return [];
    return trimRows_((rng ? s.getRange(rng) : s.getDataRange()).getDisplayValues());
  };
  var out = {title: ss.getName(), url: ss.getUrl(), summary: get('Summary', 'A1:V60'), eod: get('B_EOD'), tickets: get('A_Tickets'), status: get('PACS_Status')};
  try { cache.put('eodSheetV1', JSON.stringify(out), 120); } catch (e) {}
  return out;
}

// ---------- Data for Monitor.html (same as the standalone Nellore PACS Monitor web app): read live from the hub sheet ----------
function getMonitorData_() {
  var ss = SpreadsheetApp.openById(EOD_SS_ID), tz = ss.getSpreadsheetTimeZone();
  var iso = function (v) { return (v instanceof Date) ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : String(v || ''); };
  var rows = function (name) { return ss.getSheetByName(name).getDataRange().getValues().slice(1).filter(function (r) { return r[1] !== '' && r[1] !== null; }); };
  var parts = String(ss.getSheetByName('Summary').getRange('B2').getDisplayValue()).split('-');   // dd-mm-yyyy
  return {
    date: parts.length === 3 ? parts[2] + '-' + parts[1] + '-' + parts[0] : '',
    societies: rows('B_EOD').map(function (r) {
      return {name: String(r[1]), erp: String(r[2]), div: String(r[3]), eaudit: String(r[4]), last: iso(r[5]), eod: iso(r[6]),
        days: Number(r[7]) || 0, inEod: String(r[7]) !== '', eodT: Number(r[8]) || 0, faT: Number(r[9]) || 0, stage: String(r[10]), reason: String(r[13] || '')};
    }),
    tickets: rows('A_Tickets').map(function (r) {
      return {erp: String(r[0]), id: String(r[1]), pacs: String(r[2]), module: String(r[5]), subject: String(r[6]), sla: String(r[9]), type: String(r[11])};
    })
  };
}

/** The Nellore PACS Monitor page as one HTML string (data already inside) - shown in an iframe by the Dashboard page. */
function getMonitorHtml() {
  var t = HtmlService.createTemplateFromFile('Monitor');
  t.data = JSON.stringify(getMonitorData_()).replace(/<\//g, '<\\/');
  return t.evaluate().getContent();
}

// ---------- Mandal maps: stored in the sheet "PACS_Maps" (uploaded once from the Maps page), shown division-wise ----------
var MAPS_SHEET = 'PACS_Maps', MAPS_CHUNK = 40000;
var MAPS_STRUCT = [
  {div: 'Nellore', subs: [
    {name: 'Nellore Sub-Division', maps: [['nellore', 'Nellore'], ['gudur', 'Gudur'], ['indukurpet', 'Indukurpeta'], ['manubolu', 'Manubolu'], ['muthukur', 'Muthukur'], ['tp gudur', 'T.P. Gudur'], ['venkatachalam', 'Venkatachalam'], ['chillakur', 'Chillakur'], ['kota', 'Kota']]},
    {name: 'Atmakur Sub-Division', maps: [['atmakur', 'Atmakur'], ['a.s. peta', 'A.S. Peta'], ['ananthasagaram', 'Ananthasagaram']]},
    {name: 'Rapur Sub-Division', maps: [['rapur', 'Rapur'], ['chejerla', 'Chejerla'], ['kaluvoy', 'Kaluvoy'], ['podalakur', 'Podalakur'], ['sydapuram', 'Sydapuram']]}]},
  {div: 'Kavali', subs: [
    {name: 'Kavali Sub-Division', maps: [['kavali', 'Kavali'], ['allur', 'Allur'], ['bogolu', 'Bogolu'], ['jaladanki', 'Jaladanki'], ['kaligiri', 'Kaligiri'], ['dagadarthi', 'Dagadarthi'], ['kondapuram', 'Kondapuram']]},
    {name: 'Udayagiri Sub-Division', maps: [['udayagiri', 'Udayagiri'], ['duttalur', 'Duttalur'], ['marripadu', 'Marripadu'], ['seetharamapuram', 'Seetharamapuram'], ['vinjamur', 'Vinjamur'], ['varikuntapadu', 'Varikuntapadu']]},
    {name: 'Kovur Sub-Division', maps: [['kovur', 'Kovur'], ['buchireddypalem', 'Buchireddypalem'], ['kodavalur', 'Kodavalur'], ['sangam', 'Sangam'], ['vidavalur', 'Vidavalur']]}]}
];

function mapsSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), s = ss.getSheetByName(MAPS_SHEET);
  if (!s) {
    s = ss.insertSheet(MAPS_SHEET);
    s.getRange(1, 1, 1, 3).setValues([['Map key', 'Part', 'JPEG data (do not edit)']]).setFontWeight('bold');
    s.setFrozenRows(1); s.setColumnWidth(1, 160); s.setColumnWidth(3, 300);
  }
  return s;
}

/* ---- map uploads wait for the admin: the picture goes to the sheet 'Maps_Pending'; only the admin (Script property MAP_ADMIN_PIN) can make it live, merge it or reject it ---- */
var MAPS_PEND_SHEET = 'Maps_Pending';
var MAP_ADMINS = ['sivapnlr80@gmail.com'];
function mapIsAdminUser_() {   // signed-in Google account of the visitor (empty when the web app runs only as its owner and does not see visitors)
  var e = ''; try { e = String(Session.getActiveUser().getEmail() || '').toLowerCase(); } catch (x) {}
  return !!e && MAP_ADMINS.indexOf(e) >= 0;
}
/** For the page: is this visitor the admin (by Google account)? needPin = true when the account cannot be seen and the PIN (Script property MAP_ADMIN_PIN) must be used. */
function mapAdminWho() {
  var e = ''; try { e = String(Session.getActiveUser().getEmail() || ''); } catch (x) {}
  return {admin: mapIsAdminUser_(), seen: !!e, hasPin: !!PropertiesService.getScriptProperties().getProperty('MAP_ADMIN_PIN')};
}
function mapAdminCheck_(pin) {
  if (mapIsAdminUser_()) return;
  var want = PropertiesService.getScriptProperties().getProperty('MAP_ADMIN_PIN');
  if (!want) throw new Error('Only the admin can do this. (Admin = ' + MAP_ADMINS[0] + '. If the page cannot see your Google account, add Script property MAP_ADMIN_PIN and enter it.)');
  pin = String(pin || ''); var bad = pin.length !== want.length ? 1 : 0;
  for (var i = 0; i < want.length; i++) if (pin.charAt(i) !== want.charAt(i)) bad = 1;
  Utilities.sleep(bad ? 1500 : 0);
  if (bad) throw new Error('Wrong admin PIN');
}
function mapsPendSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), s = ss.getSheetByName(MAPS_PEND_SHEET);
  if (!s) { s = ss.insertSheet(MAPS_PEND_SHEET); s.getRange(1, 1, 1, 7).setValues([['ID', 'Map key', 'Part', 'Time', 'File name', 'Uploaded by', 'JPEG data (do not edit)']]).setFontWeight('bold'); s.setFrozenRows(1); }
  return s;
}
function mapKeyOk_(key) { key = String(key || '').toLowerCase().trim(); if (!/^[a-z0-9 .\-]{1,40}$/.test(key)) throw new Error('Bad map name'); return key; }
function mapJpegOk_(d) { d = String(d || ''); if (d.indexOf('data:image/jpeg;base64,') !== 0 || d.length > 1500000) throw new Error('Image is not a (small enough) JPEG'); return d; }
/** Anyone: send a map picture for approval. It is NOT shown until the admin accepts it. */
function submitMapPending(key, dataUrl, fileName) {
  key = mapKeyOk_(key); dataUrl = mapJpegOk_(dataUrl);
  var user = ''; try { user = Session.getActiveUser().getEmail(); } catch (e) {}
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var s = mapsPendSheet_(), id = 'M' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyMMddHHmmss') + Math.floor(Math.random() * 90 + 10), t = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MM-yyyy HH:mm'), rows = [];
    for (var p = 0, n = 0; p < dataUrl.length; p += MAPS_CHUNK, n++) rows.push([id, key, n, t, String(fileName || '').slice(0, 80), user, dataUrl.substr(p, MAPS_CHUNK)]);
    s.getRange(s.getLastRow() + 1, 1, rows.length, 7).setNumberFormat('@').setValues(rows);
    return {ok: true, id: id};
  } finally { lock.releaseLock(); }
}
/** Admin: the waiting pictures (no image data). */
function adminListMapsPending(pin) {
  mapAdminCheck_(pin);
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MAPS_PEND_SHEET); if (!s || s.getLastRow() < 2) return [];
  var v = s.getRange(2, 1, s.getLastRow() - 1, 6).getDisplayValues(), seen = {}, out = [];
  v.forEach(function (r) { if (!seen[r[0]]) { seen[r[0]] = 1; out.push({id: r[0], key: r[1], time: r[3], file: r[4], by: r[5]}); } });
  return out;
}
function mapPendRows_(s, id) {   // [{row, n}] of one waiting picture
  var v = s.getRange(2, 1, s.getLastRow() - 1, 3).getValues(), o = [];
  v.forEach(function (r, i) { if (String(r[0]) === id) o.push({row: i + 2, n: +r[2]}); }); return o;
}
function adminGetMapPending(pin, id) {
  mapAdminCheck_(pin); id = String(id || '');
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MAPS_PEND_SHEET); if (!s || s.getLastRow() < 2) throw new Error('Nothing waiting');
  var rs = mapPendRows_(s, id); if (!rs.length) throw new Error('Not found (already decided?)');
  rs.sort(function (a, b) { return a.n - b.n; });
  return rs.map(function (r) { return String(s.getRange(r.row, 7).getValue()); }).join('');
}
/** Admin: decision = 'replace' (use the waiting picture), 'merge' (use mergedDataUrl made in the browser) or 'reject'. */
function adminDecideMap(pin, id, decision, mergedDataUrl) {
  mapAdminCheck_(pin); id = String(id || '');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MAPS_PEND_SHEET); if (!s || s.getLastRow() < 2) throw new Error('Nothing waiting');
    var rs = mapPendRows_(s, id); if (!rs.length) throw new Error('Not found (already decided?)');
    rs.sort(function (a, b) { return a.n - b.n; });
    var key = String(s.getRange(rs[0].row, 2).getValue());
    if (decision === 'replace' || decision === 'merge') {
      var data = decision === 'merge' ? mapJpegOk_(mergedDataUrl) : rs.map(function (r) { return String(s.getRange(r.row, 7).getValue()); }).join('');
      saveMapImage_(key, mapJpegOk_(data));
    } else if (decision !== 'reject') throw new Error('Unknown decision');
    for (var i = rs.length - 1; i >= 0; i--) s.deleteRow(rs[i].row);   // rows are in sheet order, bottom first
    return {ok: true, key: key, decision: decision};
  } finally { lock.releaseLock(); }
}
/** Admin only (kept for old callers). */
function saveMapImage(key, dataUrl, pin) { mapAdminCheck_(pin); return saveMapImage_(key, dataUrl); }

/** Store (or replace) one map. dataUrl = data:image/jpeg;base64,... (resized in the browser). */
function saveMapImage_(key, dataUrl) {
  key = String(key || '').toLowerCase().trim();
  if (!/^[a-z0-9 .\-]{1,40}$/.test(key)) throw new Error('Bad map name');
  dataUrl = String(dataUrl || '');
  if (dataUrl.indexOf('data:image/jpeg;base64,') !== 0 || dataUrl.length > 1500000) throw new Error('Image is not a (small enough) JPEG');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var s = mapsSheet_(), last = s.getLastRow();
    if (last >= 2) {
      var ks = s.getRange(2, 1, last - 1, 1).getValues(), del = [];
      ks.forEach(function (r, i) { if (String(r[0]) === key) del.push(i + 2); });
      for (var i = del.length - 1; i >= 0; i--) s.deleteRow(del[i]);
    }
    var rows = [];
    for (var p = 0, n = 0; p < dataUrl.length; p += MAPS_CHUNK, n++) rows.push([key, n, dataUrl.substr(p, MAPS_CHUNK)]);
    s.getRange(s.getLastRow() + 1, 1, rows.length, 3).setNumberFormat('@').setValues(rows);
  } finally { lock.releaseLock(); }
  return {ok: true, key: key, parts: Math.ceil(dataUrl.length / MAPS_CHUNK)};
}

/** Structure for the Maps page: divisions > sub-divisions > mandals (has = uploaded) + the district map + any other uploaded names. */
function listMaps() {
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MAPS_SHEET), have = {};
  if (s && s.getLastRow() >= 2) s.getRange(2, 1, s.getLastRow() - 1, 1).getValues().forEach(function (r) { have[String(r[0])] = true; });
  var known = {district: true};
  var divisions = MAPS_STRUCT.map(function (d) {
    return {div: d.div, other: [], subs: d.subs.map(function (sd) {
      var list = [];   // key/has = "District Site MAPS" (uploaded earlier); vbKey/vbHas = "Survey of India MAPS" (village boundary maps, key + ' vb'); soi = exists only in the Survey of India set
      sd.maps.forEach(function (m) { known[m[0]] = true; known[m[0] + ' vb'] = true; list.push({key: m[0], name: m[1], has: !!have[m[0]], vbKey: m[0] + ' vb', vbHas: !!have[m[0] + ' vb'], soi: m[2] === 'soi'}); });
      return {name: sd.name, maps: list};
    })};
  });
  var extra = Object.keys(have).filter(function (k) { return !known[k]; }).sort().map(function (k) {
    return {key: k, name: k.replace(/ vb$/, ' - village boundaries').replace(/\b[a-z]/g, function (x) { return x.toUpperCase(); }), has: true};
  });
  if (extra.length) divisions[0].other = extra;
  return {divisions: divisions, district: {key: 'district', name: 'S.P.S.R. Nellore District', has: !!have['district']}};
}

function getMapImage(key) {
  key = String(key || '').toLowerCase().trim();
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MAPS_SHEET);
  if (!s || s.getLastRow() < 2) throw new Error('No maps stored yet');
  var meta = s.getRange(2, 1, s.getLastRow() - 1, 2).getValues(), parts = [];
  meta.forEach(function (r, i) { if (String(r[0]) === key) parts.push({n: +r[1], row: i + 2}); });
  if (!parts.length) throw new Error('Map not found');
  parts.sort(function (a, b) { return a.n - b.n; });
  return parts.map(function (p) { return String(s.getRange(p.row, 3).getValue()); }).join('');
}

// ---------- Upload log: every upload is kept (values + file name + small thumbnail) so a wrong-PACS upload can be moved ----------
var LOG_SHEET = 'Upload_Log', SNAP_SHEET = 'Upload_Snap', SNAP_CHUNK = 40000, SNAP_MAX = 150000;
var LOG_HEAD = ['Log ID', 'Time', 'Uploaded by', 'Mode', 'PACS (saved under)', 'Report date', 'File name', 'PACS name inside file', 'Ready', 'Values (16)', 'Picture', 'Status'];

function logSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), s = ss.getSheetByName(LOG_SHEET);
  if (!s) {
    s = ss.insertSheet(LOG_SHEET);
    s.getRange(1, 1, 1, LOG_HEAD.length).setValues([LOG_HEAD]).setFontWeight('bold').setBackground('#e8f0fe');
    s.setFrozenRows(1); s.getRange(2, 1, 2000, LOG_HEAD.length).setNumberFormat('@');
  }
  return s;
}
function snapSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), s = ss.getSheetByName(SNAP_SHEET);
  if (!s) {
    s = ss.insertSheet(SNAP_SHEET);
    s.getRange(1, 1, 1, 3).setValues([['Picture ID', 'Part', 'Data (do not edit)']]).setFontWeight('bold');
    s.setFrozenRows(1); s.getRange(2, 1, 2000, 3).setNumberFormat('@');
  }
  return s;
}

/** Called while the caller already holds the script lock. */
function logUpload_(e) {
  var s = logSheet_(), tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  var id = e.picId || '', snap = String(e.snap || '');
  if (!id && snap && snap.length <= SNAP_MAX) {
    id = 'P' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    var rows = [];
    for (var p = 0, n = 0; p < snap.length; p += SNAP_CHUNK, n++) rows.push([id, n, snap.substr(p, SNAP_CHUNK)]);
    var ss2 = snapSheet_(), r0 = Math.max(ss2.getLastRow() + 1, 2);
    ss2.getRange(r0, 1, rows.length, 3).setNumberFormat('@').setValues(rows);
  }
  var last = s.getLastRow();
  if (last >= 2) {   // older active entries of the same PACS + date are now "replaced"
    var d = s.getRange(2, 5, last - 1, 2).getValues(), st = s.getRange(2, 12, last - 1, 1).getValues();
    for (var i = 0; i < d.length; i++) if (st[i][0] === 'active' && d[i][0] === e.pacs && d[i][1] === e.dateStr) s.getRange(i + 2, 12).setValue('replaced');
  }
  var lid = 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  var row = Math.max(s.getLastRow() + 1, 2);
  s.getRange(row, 1, 1, LOG_HEAD.length).setNumberFormat('@').setValues([[lid, Utilities.formatDate(new Date(), tz, 'dd-MM-yyyy HH:mm:ss'), e.user || '', e.mode || '', e.pacs, e.dateStr,
    String(e.file || ''), String(e.fileIn || ''), e.ready || 'Yes', (e.v || []).join(','), id, 'active']]);
}

function rowOfKey_(s, key) {
  var last = s.getLastRow();
  if (last < FIRST_ROW) return -1;
  var ks = s.getRange(FIRST_ROW, 24, last - FIRST_ROW + 1, 1).getValues();
  for (var i = 0; i < ks.length; i++) if (ks[i][0] === key) return FIRST_ROW + i;
  return -1;
}

/** Upload history for one division (newest first). dateStr 'dd-mm-yyyy' or '' for all dates. */
function getUploadLog(div, dateStr) {
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(LOG_SHEET);
  if (!s || s.getLastRow() < 2) return {rows: []};
  var inDiv = {}; PACS.forEach(function (p) { if (p[0] === div) inDiv[p[3]] = true; });
  var vals = s.getRange(2, 1, s.getLastRow() - 1, LOG_HEAD.length).getValues(), out = [];
  for (var i = vals.length - 1; i >= 0 && out.length < 300; i--) {
    var r = vals[i];
    if (!inDiv[r[4]] || (dateStr && r[5] !== dateStr)) continue;
    out.push({id: r[0], time: r[1], by: r[2], mode: r[3], pacs: r[4], date: r[5], file: r[6], fileIn: r[7], ready: r[8],
      v: String(r[9]).split(',').map(Number), pic: String(r[10] || ''), status: r[11]});
  }
  return {rows: out};
}

function getUploadSnap(id) {
  id = String(id || '');
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SNAP_SHEET);
  if (!id || !s || s.getLastRow() < 2) throw new Error('No picture stored for this upload');
  var d = s.getRange(2, 1, s.getLastRow() - 1, 3).getValues(), parts = [];
  d.forEach(function (r) { if (String(r[0]) === id) parts.push({n: +r[1], t: String(r[2])}); });
  if (!parts.length) throw new Error('Picture not found');
  parts.sort(function (a, b) { return a.n - b.n; });
  return parts.map(function (p) { return p.t; }).join('');
}

/** Move an upload to the correct PACS: the wrong PACS gets its previous data back (or the block is removed). */
function reassignUpload(logId, newPacs) {
  var np = PACS.filter(function (x) { return x[3] === newPacs; })[0];
  if (!np) throw new Error('Unknown PACS');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet(), ls = logSheet_(), s = ss.getSheetByName('Daily_Data');
    var data = ls.getRange(2, 1, Math.max(1, ls.getLastRow() - 1), LOG_HEAD.length).getValues(), me = -1;
    for (var i = 0; i < data.length; i++) if (data[i][0] === logId) { me = i; break; }
    if (me < 0) throw new Error('Upload not found in the log');
    var e = data[me];
    if (e[11] !== 'active') throw new Error('Only the current (active) upload can be moved');
    if (e[4] === newPacs) throw new Error('Already saved under this PACS');
    var d = parseDate_(String(e[5])), v = String(e[9]).split(',').map(Number), bad = checkV_(v);
    if (bad) throw new Error(bad);
    var user = ''; try { user = Session.getActiveUser().getEmail(); } catch (x) {}
    var oldP = PACS.filter(function (x) { return x[3] === e[4]; })[0], now = new Date();
    // 1. wrong PACS: restore its previous upload, else remove the block
    var oldKey = keyOf_(e[4], d.yy, d.mm, d.dd), oldRow = rowOfKey_(s, oldKey), prior = -1;
    for (var j = me - 1; j >= 0; j--) if (data[j][4] === e[4] && data[j][5] === e[5] && data[j][11] === 'replaced') { prior = j; break; }
    if (oldRow > 0) {
      if (prior >= 0 && oldP) {
        var pv = String(data[prior][9]).split(',').map(Number);
        writeBlock_(s, oldRow, blockLines_(oldP, data[prior][8] === 'No' ? 'No' : 'Yes', pv, oldRow, d.dser, oldKey, data[prior][2], now));
        ls.getRange(prior + 2, 12).setValue('active');
      } else s.deleteRows(oldRow, 4);
    }
    // 2. correct PACS
    var key = keyOf_(newPacs, d.yy, d.mm, d.dd), row = rowOfKey_(s, key);
    if (row < 0) row = Math.max(s.getLastRow() + 1, FIRST_ROW);
    writeBlock_(s, row, blockLines_(np, e[8] === 'No' ? 'No' : 'Yes', v, row, d.dser, key, user || e[2], now));
    s.getRange(row, 1, 4, 1).setNumberFormat('0');
    ls.getRange(me + 2, 12).setValue('moved to ' + newPacs);
    logUpload_({mode: 'Moved', pacs: newPacs, dateStr: e[5], file: e[6], fileIn: e[7], ready: e[8], v: v, picId: e[10], user: user});
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  return 'Moved to ' + newPacs;
}

// ---------- Image reading with Gemini (key in Project Settings > Script properties: GEMINI_API_KEY) ----------
var GEMINI_PROMPT = 'This is a Voter & e-KYC progress report of ONE PACS (Andhra Pradesh). Read the PACS data and answer ONLY with JSON: ' +
  '{"pacs_name":string,"date":"dd-mm-yyyy" (from "AS ON ..."),"ready":"Yes"|"No","erp_general":n,"erp_associate":n,"eligible_a":n,"eligible_assoc":n,' +
  '"ekyc_a":n,"ekyc_assoc":n,"noekyc_a":n,"noekyc_as":n,"shortsc_a":n,"shortsc_as":n,"member30_a":n,"member30_as":n,"others_a":n,"others_as":n,"diff_a":n,"diff_assoc":n}. ' +
  'ERP = col 4(a)/4(b); eligible = 5(a)/5(b); e-KYC done = the e-KYC done A Class / Associate columns; diff = Difference vs previous day A Class / Associate. ' +
  'In-eligible members are listed per criterion (No ekyc, Short SC, membership<30 days, Others), each with A Class and Associate values. Do NOT use Total columns. ' +
  'Use 0 for blank or "-". Diffs may be negative. Numbers only, no commas.';

function readImage(b64, mime) {
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('GEMINI_API_KEY');
  if (!key) throw new Error('NO_KEY');
  var model = props.getProperty('GEMINI_MODEL') || 'gemini-2.5-flash';
  var res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
    method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': key }, muteHttpExceptions: true,
    payload: JSON.stringify({
      contents: [{ parts: [{ text: GEMINI_PROMPT }, { inline_data: { mime_type: mime || 'image/jpeg', data: b64 } }] }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json' }
    })
  });
  if (res.getResponseCode() !== 200) throw new Error('AI error ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
  var j = JSON.parse(res.getContentText());
  var txt = j.candidates && j.candidates[0] && j.candidates[0].content.parts[0].text;
  if (!txt) throw new Error('AI returned no data');
  return JSON.parse(txt);
}

/** Structured Gemini helper for operational summaries. Returns a safe fallback when AI or the API key is unavailable. */
function aiOperationalJson_(prompt, fallback) {
  var p = PropertiesService.getScriptProperties();
  var key = p.getProperty('GEMINI_API_KEY');
  if (!key) return fallback;
  var models = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.0-flash'];
  for (var i = 0; i < models.length; i++) {
    try {
      var r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + models[i] + ':generateContent', {
        method: 'post',
        contentType: 'application/json',
        headers: {'x-goog-api-key': key},
        payload: JSON.stringify({
          contents: [{role: 'user', parts: [{text: prompt}]}],
          generationConfig: {temperature: 0.1, maxOutputTokens: 1200, responseMimeType: 'application/json'}
        }),
        muteHttpExceptions: true
      });
      if (r.getResponseCode() !== 200) continue;
      var j = JSON.parse(r.getContentText());
      var txt = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts ?
        j.candidates[0].content.parts.map(function (x) { return x.text || ''; }).join('').replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim() : '';
      if (txt) return JSON.parse(txt);
    } catch (e) {}
  }
  return fallback;
}

/** AI action summary for the dashboard, with a deterministic fallback. */
function aiDashboardSummary(dash) {
  var d = dash || {}, agg = d.agg || {}, ek = d.ek || null;
  var fallback = {
    headline: 'District reporting status',
    bullets: [
      agg.reported + ' of ' + (agg.n || 71) + ' PACS uploaded.',
      (agg.pending || []).length + ' PACS are pending.',
      ek ? 'Ceded PACS e-KYC: ' + ek.ced.pct + '%' : 'PACS-wise e-KYC data is available in the dashboard.'
    ],
    priority: 'Review PACS with missing or unusual e-KYC changes.'
  };
  var prompt = 'Analyze this JSON and answer only a JSON object with keys headline, bullets(array), priority. ' +
    'Use concise operational Telugu/English text, do not invent data, and do not mention pending-PACS escalation as an external WhatsApp action. DATA=' +
    JSON.stringify({date: d.date, agg: agg, ek: ek}).slice(0, 12000);
  var cacheKey = 'AI_DASH_' + String(d.date || 'unknown');
  var cache = CacheService.getScriptCache();
  var cached = cache.get(cacheKey);
  if (cached) { try { return JSON.parse(cached); } catch (e) {} }
  var out = aiOperationalJson_(prompt, fallback);
  try { cache.put(cacheKey, JSON.stringify(out), 600); } catch (e) {}
  return out;
}

/** AI review of unmatched/invalid bulk-upload PACS rows. */
function aiBulkExceptionSummary(items) {
  var exceptions = (items || []).filter(function (x) { return x && (x.errs && x.errs.length || x.dup); }).slice(0, 30);
  var fallback = {
    headline: exceptions.length ? 'Bulk upload needs review' : 'No bulk upload exceptions',
    items: exceptions.map(function (x) { return {pacs: x.pacs || x.file || '', issue: (x.errs || []).concat(x.dup ? ['Identical values match another PACS'] : []).join('; ')}; }),
    action: exceptions.length ? 'Review the source workbook and correct unmatched or mismatch rows before uploading.' : 'The selected PACS rows can be uploaded.'
  };
  var prompt = 'Analyze these bulk-upload exceptions and return JSON {headline:string,items:[{pacs:string,issue:string}],action:string}. ' +
    'Explain only data consistency issues; do not invent values. DATA=' + JSON.stringify(exceptions).slice(0, 12000);
  return aiOperationalJson_(prompt, fallback);
}

/** concise WhatsApp completion summary; no pending-PACS escalation or human approval workflow. */
function aiWhatsAppCompletionSummary(date, progress) {
  var fallback = {
    headline: 'SPSR Nellore District Progress - ' + date,
    text: 'All 71 PACS uploads completed.',
    attachmentNote: 'PACS-wise eKYC snapshot and Ceded PACS report attached.'
  };
  var prompt = 'Create a concise WhatsApp completion summary. Return JSON {headline:string,text:string,attachmentNote:string}. ' +
    'Do not include pending-PACS escalation or approval steps. DATA=' + JSON.stringify({date: date, progress: progress}).slice(0, 12000);
  return aiOperationalJson_(prompt, fallback);
}

/** Deterministic validation of the generated eKYC voters report, returned as JSON. */
function validateEkycReport(report) {
  var r = report || {}, g = r.g || {}, stats = r.stats || {}, vot = r.vot || [], recs = r.recs || [];
  var issues = [], warnings = [];
  var am = Number(g.amembers || 0), bm = Number(g.assocmembers || 0), ae = Number(g.aelig || 0), be = Number(g.assocelig || 0);
  var ain = Number(g.ainelig || 0), bin = Number(g.associnelig || 0);
  var aeKyc = Number(g.aekyc || 0), beKyc = Number(g.assocekyc || 0);
  if (ae + ain > am) issues.push('A-Class eligible + ineligible exceeds ERP A-Class members.');
  if (be + bin > bm) issues.push('Associate eligible + ineligible exceeds ERP Associate members.');
  if (aeKyc + ae > am) warnings.push('A-Class e-KYC plus eligible totals need a manual cross-check.');
  if (beKyc + be > bm) warnings.push('Associate e-KYC plus eligible totals need a manual cross-check.');
  var seen = {};
  recs.forEach(function (x) {
    var adm = String(x.adm || '').trim();
    if (adm && seen[adm]) issues.push('Duplicate admission number ' + adm + ' found.');
    seen[adm] = true;
  });
  if (!vot.length) issues.push('No eligible/ineligible voter rows found.');
  if (stats.notInShare) warnings.push(stats.notInShare + ' member(s) were not found in the share-capital file.');
  if (stats.missing) warnings.push(stats.missing + ' member(s) were missing KYC detail rows.');
  return {ok: issues.length === 0, issues: issues, warnings: warnings,
    counts: {members: am + bm, eligible: ae + be, ineligible: ain + bin, ekycDone: aeKyc + beKyc, voterRows: vot.length}};
}

/** Run once from the editor to grant the "connect to external service" permission. */
function authorizeFetch() {
  var r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/', { muteHttpExceptions: true });
  Logger.log('OK ' + r.getResponseCode());
}

/** English -> Telugu spelling of person / village name words (used by the eKYC report for the voters lists). words = array of strings (up to 200). Returns {english: telugu}. Needs GEMINI_API_KEY. */
function teluguNames(words) {
  var gk = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!gk) throw new Error('GEMINI_API_KEY is not set in Script properties');
  var list = [], seen = {};
  (words || []).forEach(function (w) { w = String(w || '').trim(); if (w && w.length <= 40 && !seen[w] && /[A-Za-z]/.test(w)) { seen[w] = 1; list.push(w); } });
  list = list.slice(0, 500);
  if (!list.length) return {};
  var cache = CacheService.getScriptCache();
  var cacheKeys = {}, uncached = [];
  list.forEach(function (w) {
    var hex = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, w).map(function (b) {
      b = b < 0 ? b + 256 : b;
      return ('0' + b.toString(16)).slice(-2);
    }).join('');
    cacheKeys[w] = 'TEL_' + hex;
  });
  var cached = cache.getAll(Object.keys(cacheKeys).map(function (w) { return cacheKeys[w]; }));
  var out = {};
  list.forEach(function (w) {
    var c = cached[cacheKeys[w]];
    if (typeof c === 'string' && /[\u0C00-\u0C7F]/.test(c)) out[w] = c;
    else uncached.push(w);
  });
  if (!uncached.length) return out;
  list = uncached;
  var prompt = 'Transliterate each of these words into Telugu script. They are parts of Indian personal names (given names, father names, surnames, initials like "K." or "B.V.") and village names of Andhra Pradesh written in English. ' +
    'Give the natural Telugu spelling a Telugu person would write (phonetic transliteration, NOT a translation). Keep initials as Telugu letters followed by a dot. Keep digits and punctuation as they are.\n' +
    'Answer with one JSON object only: {"<english word exactly as given>": "<Telugu>", ...} for every word.\nWords:\n' + JSON.stringify(list);
  var body = {contents: [{role: 'user', parts: [{text: prompt}]}], generationConfig: {temperature: 0, maxOutputTokens: 8192, responseMimeType: 'application/json'}};
  var models = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.0-flash', 'gemini-2.5-flash-lite'], last = '';
  for (var i = 0; i < models.length; i++) {
    var resp;
    try { resp = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + models[i] + ':generateContent', {method: 'post', contentType: 'application/json', headers: {'x-goog-api-key': gk}, payload: JSON.stringify(body), muteHttpExceptions: true}); } catch (e) { last = String(e.message || e); continue; }
    var raw = resp.getContentText();
    if (resp.getResponseCode() !== 200) { try { last = JSON.parse(raw).error.message; } catch (e2) { last = raw.slice(0, 150); } continue; }
    try {
      var txt = JSON.parse(raw).candidates[0].content.parts.map(function (p) { return p.text || ''; }).join('');
      var obj = JSON.parse(txt.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim()), out = {}, n = 0;
      list.forEach(function (w) { var t = obj && obj[w]; if (typeof t === 'string' && /[\u0C00-\u0C7F]/.test(t)) { out[w] = t.trim(); n++; } });
      if (n) {
        var puts = {};
        Object.keys(out).forEach(function (w) { puts[cacheKeys[w]] = out[w]; });
        try { cache.putAll(puts, 21600); } catch (e) {}
        return out;
      }
      last = 'no Telugu in the answer';
    } catch (e3) { last = 'could not read the answer'; }
  }
  throw new Error('Telugu conversion failed: ' + last);
}
