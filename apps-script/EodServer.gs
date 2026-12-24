var EOD_HUB = '1IAr0dPg9NDKuA3ija9HkDV45t3E6B9hM_9Dp_4S0Mg4';

function eodPage_() {
  return HtmlService.createHtmlOutputFromFile('EodEntry').setTitle('PACS EOD Entry')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function eodHub_() { return SpreadsheetApp.openById(EOD_HUB); }
function eodIso_(v) {
  return v instanceof Date ? Utilities.formatDate(v, eodHub_().getSpreadsheetTimeZone(), 'yyyy-MM-dd') : '';
}
function eodDate_(iso) { return Utilities.parseDate(iso, eodHub_().getSpreadsheetTimeZone(), 'yyyy-MM-dd'); }
function eodDays_(a, b) { return Math.round((Date.parse(a) - Date.parse(b)) / 86400000); }

/* PINs and entries live in a private sheet: the hub is readable by anyone with the link */
function eodStore_() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('EOD_STORE');
  if (id) return SpreadsheetApp.openById(id);
  var ss = SpreadsheetApp.create('PACS EOD Entry (private)');
  ss.setSpreadsheetTimeZone(eodHub_().getSpreadsheetTimeZone());
  p.setProperty('EOD_STORE', ss.getId());
  return ss;
}

function eodTab_(name, head) {
  var ss = eodStore_(), s = ss.getSheetByName(name);
  if (!s) { s = ss.insertSheet(name); s.appendRow(head); s.setFrozenRows(1); }
  return s;
}

/* EOD is expected up to the day before the report date */
function eodTarget_() {
  var p = String(eodHub_().getSheetByName('Summary').getRange('B2').getDisplayValue()).split('-');
  return new Date(Date.UTC(+p[2], p[1] - 1, +p[0] - 1)).toISOString().slice(0, 10);
}

/* Run once from the editor: creates the tabs, PINs and the 10-minute merge trigger */
function setupEodEntry() {
  var s = eodTab_('EOD_Officers', ['PACS ID', 'PACS', 'Division', 'Officer', 'PIN']);
  eodTab_('EOD_Manual', ['Time', 'PACS ID', 'Officer', 'EOD Date', 'Reason', 'Ticket No']);
  if (s.getLastRow() < 2) {
    var pins = {}, rows = eodHub_().getSheetByName('B_EOD').getDataRange().getValues().slice(1)
      .filter(function (r) { return r[6] instanceof Date && r[7] !== ''; })
      .map(function (r) {
        var name = String(r[1]).replace(/,$/, ''), off = EOD_SEED[name] || 'Unassigned';
        if (!pins[off]) pins[off] = String(Math.floor(100000 + Math.random() * 900000));
        return [String(r[2]), name, r[3], off, pins[off]];
      });
    s.getRange(2, 1, rows.length, 5).setNumberFormat('@').setValues(rows);
  }
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'applyManualEod') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('applyManualEod').timeBased().everyMinutes(10).create();
}

function eodOfficers_() {
  return eodStore_().getSheetByName('EOD_Officers').getDataRange().getDisplayValues().slice(1);
}

function eodLatest_() {
  var m = {};
  eodStore_().getSheetByName('EOD_Manual').getDataRange().getValues().slice(1).forEach(function (r) {
    m[String(r[1])] = {time: r[0], eod: eodIso_(r[3]), reason: String(r[4]), ticket: String(r[5])};
  });
  return m;
}

/* B_EOD: P keeps the ERP date, Q the value written here. G differing from Q means a fresh ERP upload. */
function applyManualEod() {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var s = eodHub_().getSheetByName('B_EOD');
    if (s.getMaxColumns() < 17) s.insertColumnsAfter(s.getMaxColumns(), 17 - s.getMaxColumns());
    var n = s.getLastRow() - 1, v = s.getRange(2, 1, n, 17).getValues(), man = eodLatest_(), target = eodTarget_();
    var gh = [], o = [], pq = [];
    v.forEach(function (r) {
      var g = eodIso_(r[6]), erp = eodIso_(r[15]), m = man[String(r[2])];
      if (!g || r[7] === '') { gh.push([r[6], r[7]]); o.push([r[14]]); pq.push([r[15], r[16]]); return; }
      if (g !== eodIso_(r[16])) erp = g;
      var eod = m && m.eod > erp ? m.eod : erp, d = Math.max(0, eodDays_(target, eod));
      gh.push([eodDate_(eod), d]);
      o.push([d <= 5 ? '1) 0-5 days' : d <= 30 ? '2) 6-30 days' : d <= 100 ? '3) 31-100 days' : '4) over 100 days']);
      pq.push([eodDate_(erp), eodDate_(eod)]);
    });
    s.getRange(1, 16, 1, 2).setValues([['ERP EOD Date', 'Applied EOD Date']]);
    s.getRange(2, 7, n, 2).setValues(gh);
    s.getRange(2, 15, n, 1).setValues(o);
    s.getRange(2, 16, n, 2).setValues(pq).setNumberFormat('dd-mm-yyyy');
  } finally { lock.releaseLock(); }
}

function eodAuth_(officer, pin) {
  var c = CacheService.getScriptCache(), k = 'eodfail_' + officer, fails = +c.get(k) || 0;
  if (fails >= 5) throw new Error('Chala sarlu thappu PIN. 15 nimishala tarvatha try cheyyandi.');
  var mine = eodOfficers_().filter(function (r) { return r[3] === officer; });
  if (!mine.length || mine[0][4] !== String(pin)) { c.put(k, String(fails + 1), 900); throw new Error('PIN thappu'); }
  return mine;
}

function eodNames() {
  return eodOfficers_().map(function (r) { return r[3]; })
    .filter(function (x, i, a) { return x !== 'Unassigned' && a.indexOf(x) === i; }).sort();
}

function eodErp_() {
  var m = {};
  eodHub_().getSheetByName('B_EOD').getDataRange().getValues().slice(1).forEach(function (r) {
    if (r[7] !== '') m[String(r[2])] = eodIso_(r[6]);
  });
  return m;
}

function eodMine(officer, pin) {
  var mine = eodAuth_(officer, pin), erp = eodErp_(), man = eodLatest_();
  return {target: eodTarget_(), rows: mine.map(function (r) {
    var m = man[r[0]] || {};
    return {id: r[0], name: r[1], eod: m.eod > erp[r[0]] ? m.eod : erp[r[0]], reason: m.reason || '', ticket: m.ticket || ''};
  })};
}

function eodSave(officer, pin, id, date, reason, ticket) {
  var mine = eodAuth_(officer, pin);
  if (!mine.some(function (r) { return r[0] === id; })) throw new Error('Ee PACS mee list lo ledu');
  var today = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || date < '2025-01-01') throw new Error('Date sariga ledu');
  function txt(x) { x = String(x || '').slice(0, 200); return /^[=+\-@]/.test(x) ? "'" + x : x; }
  eodStore_().getSheetByName('EOD_Manual').appendRow([new Date(), id, officer, eodDate_(date), txt(reason), txt(ticket)]);
  applyManualEod();
  return eodMine(officer, pin);
}

function eodReport() {
  var erp = eodErp_(), man = eodLatest_(), target = eodTarget_(), divs = {}, waiting = {};
  var today = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
  eodOfficers_().forEach(function (r) {
    if (!erp[r[0]]) return;
    var d = divs[r[2]] || (divs[r[2]] = {name: r[2], done: [], pending: []}), m = man[r[0]];
    var eod = m && m.eod > erp[r[0]] ? m.eod : erp[r[0]];
    if (eod >= target) d.done.push(r[1]);
    else d.pending.push({name: r[1], days: eodDays_(target, eod), reason: m ? m.reason : '', ticket: m ? m.ticket : ''});
    var reported = m && Utilities.formatDate(new Date(m.time), 'Asia/Kolkata', 'yyyy-MM-dd') === today;
    if (eod < target && !reported && r[3] !== 'Unassigned') waiting[r[3]] = 1;
  });
  return {target: target, waiting: Object.keys(waiting), divs: Object.keys(divs).sort().map(function (k) {
    divs[k].pending.sort(function (a, b) { return b.days - a.days; });
    return divs[k];
  })};
}
