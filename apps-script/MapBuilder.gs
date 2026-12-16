/**
 * PACS Map builder (Maps page > "PACS Map" tab): server side.
 *  - detectVillages(key, w, h)   the village names printed on a mandal map and where they are (Gemini vision, same GEMINI_API_KEY as Sahakara Sahay)
 *  - saveMapIndex / getMapIndex  the checked village list of a mandal map (sheet PACS_MapIdx)
 *  - savePacsVillages / listPacsVillages   which villages belong to which PACS (+ voters per village) (sheet PACS_Villages)
 * The regions of the villages and the customised PACS map are made in the browser.
 */
var MB_IDX_SHEET = 'PACS_MapIdx', MB_VIL_SHEET = 'PACS_Villages', MB_CHUNK = 40000;

function mbSheet_(name, head) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), s = ss.getSheetByName(name);
  if (!s) { s = ss.insertSheet(name); s.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold'); s.setFrozenRows(1); }
  return s;
}

/** the checked village list (JSON text) of one mandal map */
function saveMapIndex(key, json) {
  key = String(key || '').toLowerCase().trim();
  if (!/^[a-z0-9 .\-]{1,40}$/.test(key)) throw new Error('Bad map name');
  json = String(json || '');
  if (json.length > 400000) throw new Error('Village list is too big');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var s = mbSheet_(MB_IDX_SHEET, ['Map key', 'Part', 'JSON (do not edit)']), last = s.getLastRow();
    if (last >= 2) {
      var ks = s.getRange(2, 1, last - 1, 1).getValues(), del = [];
      ks.forEach(function (r, i) { if (String(r[0]) === key) del.push(i + 2); });
      for (var i = del.length - 1; i >= 0; i--) s.deleteRow(del[i]);
    }
    var rows = [];
    for (var p = 0, n = 0; p < json.length; p += MB_CHUNK, n++) rows.push([key, n, json.substr(p, MB_CHUNK)]);
    s.getRange(s.getLastRow() + 1, 1, rows.length, 3).setNumberFormat('@').setValues(rows);
  } finally { lock.releaseLock(); }
  return {ok: true, parts: Math.ceil(json.length / MB_CHUNK)};
}

function getMapIndex(key) {
  key = String(key || '').toLowerCase().trim();
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MB_IDX_SHEET);
  if (!s || s.getLastRow() < 2) return '';
  var v = s.getRange(2, 1, s.getLastRow() - 1, 3).getValues(), parts = [];
  v.forEach(function (r) { if (String(r[0]) === key) parts.push({n: +r[1], t: String(r[2])}); });
  parts.sort(function (a, b) { return a.n - b.n; });
  return parts.map(function (p) { return p.t; }).join('');
}

/** every PACS (division, name) for the PACS picker */
function mbPacsList() { return PACS.map(function (p) { return {d: p[0], n: p[3]}; }); }

/** villages of a PACS on a mandal map: data = JSON {villages:[names], voters:{village:count}, n:13} */
function savePacsVillages(mandal, pacs, dataJson) {
  mandal = String(mandal || '').toLowerCase().trim(); pacs = String(pacs || '').trim();
  if (!mandal || !pacs || pacs.length > 120) throw new Error('Mandal and PACS name are needed');
  dataJson = String(dataJson || '');
  if (dataJson.length > 45000) throw new Error('Too much data for one PACS');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var s = mbSheet_(MB_VIL_SHEET, ['Mandal key', 'PACS', 'JSON (do not edit)', 'Updated']), last = s.getLastRow(), row = 0;
    if (last >= 2) s.getRange(2, 1, last - 1, 2).getValues().forEach(function (r, i) { if (String(r[0]) === mandal && String(r[1]) === pacs) row = i + 2; });
    if (!row) row = last + 1;
    s.getRange(row, 1, 1, 4).setNumberFormat('@').setValues([[mandal, pacs, dataJson, Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm')]]);
  } finally { lock.releaseLock(); }
  return {ok: true};
}

function listPacsVillages(mandal) {
  mandal = String(mandal || '').toLowerCase().trim();
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MB_VIL_SHEET), out = [];
  if (s && s.getLastRow() >= 2) s.getRange(2, 1, s.getLastRow() - 1, 3).getValues().forEach(function (r) { if (String(r[0]) === mandal) out.push({pacs: String(r[1]), data: String(r[2])}); });
  return out;
}

/** Validate PACS-village assignments against the AI/manual village label index. */
function mbMapMismatch(mandal) {
  mandal = String(mandal || '').toLowerCase().trim();
  var norm = function (x) {
    return String(x || '').toLower().replace(/[0-9]+\s*[()\-]?\s*[0-9]*$/g, '').replace(/[^a-z0-9]/g, '').trim();
  };
  var issues = [], warnings = [];
  var indexJson = getMapIndex(mandal), labels = [];
  try { labels = indexJson ? JSON.parse(indexJson) : []; } catch (e) { warnings.push('Village label index could not be parsed.'); }
  var labelNames = {}, assignedNames = {}, pacsMap = {};
  (Array.isArray(labels) ? labels : []).forEach(function (x) {
    var n = norm(x.name);
    if (n) labelNames[n] = String(x.name || '');
  });
  listPacsVillages(mandal).forEach(function (row) {
    try {
      var data = JSON.parse(row.data || '{}'), villages = Array.isArray(data.villages) ? data.villages : [];
      villages.forEach(function (v) {
        var n = norm(v);
        if (!n) return;
        if (assignedNames[n]) issues.push('Village "' + v + '" is assigned to ' + assignedNames[n] + ' and ' + row.pacs + '.');
        else assignedNames[n] = row.pacs;
        pacsMap[row.pacs] = pacsMap[row.pacs] || [];
        pacsMap[row.pacs].push(v);
      });
    } catch (e) {
      warnings.push('Could not read saved villages for ' + row.pacs + '.');
    }
  });
  Object.keys(labelNames).forEach(function (n) {
    if (!assignedNames[n]) warnings.push('Village "' + labelNames[n] + '" is not assigned to any PACS.');
  });
  Object.keys(pacsMap).forEach(function (pacs) {
    var count = pacsMap[pacs].length;
    if (count < 1) warnings.push(pacs + ' has no villages.');
  });
  return {ok: issues.length === 0, issues: issues, warnings: warnings,
    counts: {labelNames: Object.keys(labelNames).length, assignedNames: Object.keys(assignedNames).length, pacs: Object.keys(pacsMap).length}};
}

/** Village labels of the stored mandal map (whole picture, one call). The page normally uses detectVillagesImg on tiles instead - small names are read much better that way. */
function detectVillages(key, w, h) {
  var url = getMapImage(key), m = /^data:image\/jpeg;base64,(.+)$/.exec(url);
  if (!m) throw new Error('Map image not found');
  return mbGeminiLabels_(m[1], +w || 1000, +h || 1000, false);
}

/** Village labels in ONE part (tile) of a map, sent by the page as a JPEG (base64, no prefix). w x h = size of that picture. */
function detectVillagesImg(b64, w, h) {
  b64 = String(b64 || '');
  if (b64.length < 100 || b64.length > 6000000) throw new Error('Bad picture');
  return mbGeminiLabels_(b64, +w || 1000, +h || 1000, true);
}

function mbGeminiLabels_(b64, w, h, tile) {
  var p = PropertiesService.getScriptProperties(), gk = p.getProperty('GEMINI_API_KEY');
  if (!gk) throw new Error('Auto detection needs GEMINI_API_KEY in Script properties. You can add the villages by hand instead.');
  var prompt = 'This image is ' + (tile ? 'one PART (a crop) of' : '') + ' a village map of one mandal of Andhra Pradesh. Village names are printed in small letters on or next to the coloured areas (often beside a small red dot).\n' +
    'List EVERY village name label you can read' + (tile ? ' completely (skip a name that is cut off by the edge of the picture)' : '') + '. Do NOT list: the title, names of neighbouring mandals (they end with MANDAL), district or state names, river or canal names, anything in the legend / REFERENCES box, the north arrow, the numbers, any Telugu text. Bold uppercase RSK cluster headings are not villages either.\n' +
    'If a village has several labels (for example "Chennuru II-1", "Chennuru II-2"), list each label separately with its exact printed text. Write names in normal capitalisation as printed; fix only obvious typos.\n' +
    'For every label give box_2d = [ymin, xmin, ymax, xmax] normalised to 0-1000 tightly around that label text.\n' +
    'Answer with a JSON array only: [{"name": "...", "box_2d": [ymin, xmin, ymax, xmax]}]';
  var body = {contents: [{role: 'user', parts: [{inlineData: {mimeType: 'image/jpeg', data: b64}}, {text: prompt}]}],
    generationConfig: {temperature: 0, maxOutputTokens: 8192, responseMimeType: 'application/json'}};
  // self-contained: no other script file needed. Models are tried in turn until one answers.
  var models = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.0-flash', 'gemini-2.5-flash-lite'], last = '';
  for (var i = 0; i < models.length; i++) {
    var resp;
    try {
      resp = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + models[i] + ':generateContent', {
        method: 'post', contentType: 'application/json', headers: {'x-goog-api-key': gk}, payload: JSON.stringify(body), muteHttpExceptions: true});
    } catch (e) { last = String(e.message || e); continue; }
    var code = resp.getResponseCode(), raw = resp.getContentText();
    if (code !== 200) {
      var em = ''; try { em = JSON.parse(raw).error.message; } catch (e2) { em = raw.slice(0, 160); }
      last = models[i] + ': ' + em;
      if (code === 400 && /API key/i.test(em) || code === 403) throw new Error('Gemini key problem: ' + em);
      continue;
    }
    var txt = '', arr;
    try { var j = JSON.parse(raw), ps = j.candidates[0].content.parts; txt = ps.map(function (q) { return q.text || ''; }).join(''); } catch (e3) { last = models[i] + ': empty answer'; continue; }
    try { arr = JSON.parse(String(txt).replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim()); } catch (e4) { last = models[i] + ': could not read the answer'; continue; }
    if (!Array.isArray(arr)) { last = models[i] + ': unexpected answer'; continue; }
    var out = [];
    arr.forEach(function (o) {
      var b = o && o.box_2d, nm = String(o && o.name || '').replace(/\s+/g, ' ').trim();
      if (!nm || !b || b.length !== 4 || /mandal\s*$/i.test(nm)) return;
      var y0 = Math.max(0, +b[0]), x0 = Math.max(0, +b[1]), y1 = Math.min(1000, +b[2]), x1 = Math.min(1000, +b[3]);
      if (!(y1 > y0 && x1 > x0)) return;
      out.push({name: nm.slice(0, 60), x: Math.round(x0 * w / 1000), y: Math.round(y0 * h / 1000), w: Math.max(8, Math.round((x1 - x0) * w / 1000)), h: Math.max(8, Math.round((y1 - y0) * h / 1000))});
    });
    if (out.length || tile) return {labels: out, model: models[i]};   // a part of a map may really have no village
    last = models[i] + ': no village found';
  }
  throw new Error('Could not detect villages (' + last + '). Use Add from list / Add by click instead.');
}

/** RSK (Rythu Seva Kendram) list of a mandal map: JSON [{n:'Name RSK', v:[villages]}] (sheet PACS_Rsk) */
function saveRsk(key, json) {
  key = String(key || '').toLowerCase().trim();
  if (!/^[a-z0-9 .\-]{1,40}$/.test(key)) throw new Error('Bad map name');
  json = String(json || '');
  if (json.length > 45000) throw new Error('RSK list is too big');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var s = mbSheet_('PACS_Rsk', ['Map key', 'JSON (do not edit)', 'Updated']), last = s.getLastRow(), row = 0;
    if (last >= 2) s.getRange(2, 1, last - 1, 1).getValues().forEach(function (r, i) { if (String(r[0]) === key) row = i + 2; });
    if (!row) row = last + 1;
    s.getRange(row, 1, 1, 3).setNumberFormat('@').setValues([[key, json, Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm')]]);
  } finally { lock.releaseLock(); }
  return {ok: true};
}
function getRsk(key) {
  key = String(key || '').toLowerCase().trim();
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('PACS_Rsk');
  if (!s || s.getLastRow() < 2) return '';
  var v = s.getRange(2, 1, s.getLastRow() - 1, 2).getValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === key) return String(v[i][1]);
  return '';
}

/** Telugu spelling of the villages of a mandal map: JSON {English name: Telugu} (sheet PACS_Telugu) */
function saveTelugu(key, json) {
  key = String(key || '').toLowerCase().trim();
  if (!/^[a-z0-9 .\-]{1,40}$/.test(key)) throw new Error('Bad map name');
  json = String(json || '');
  if (json.length > 45000) throw new Error('Too much data');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var s = mbSheet_('PACS_Telugu', ['Map key', 'JSON (do not edit)', 'Updated']), last = s.getLastRow(), row = 0;
    if (last >= 2) s.getRange(2, 1, last - 1, 1).getValues().forEach(function (r, i) { if (String(r[0]) === key) row = i + 2; });
    if (!row) row = last + 1;
    s.getRange(row, 1, 1, 3).setNumberFormat('@').setValues([[key, json, Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm')]]);
  } finally { lock.releaseLock(); }
  return {ok: true};
}
function getTelugu(key) {
  key = String(key || '').toLowerCase().trim();
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('PACS_Telugu');
  if (!s || s.getLastRow() < 2) return '';
  var v = s.getRange(2, 1, s.getLastRow() - 1, 2).getValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === key) return String(v[i][1]);
  return '';
}
