/**
 * Live search of the AP Government Orders Issue Register (goir.ap.gov.in), department "Agriculture and Cooperation".
 * Used by Sahakara Sahay (tool search_govt_orders). The site is an ASP.NET form: GET the page for the hidden fields and
 * the session cookie, then POST the search form. Only the G.O. number, date, section and abstract (subject) are read.
 */
var GOIR_URL = 'https://goir.ap.gov.in/';
var GOIR_P = 'ctl00$ContentPlaceHolder1$';

function goirClean_(h) {
  return String(h).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(+n); }).replace(/\s+/g, ' ').trim();
}

function goirSession_() {
  var r = UrlFetchApp.fetch(GOIR_URL, {muteHttpExceptions: true, headers: {'User-Agent': 'Mozilla/5.0'}, followRedirects: true, timeoutSeconds: 10});
  if (r.getResponseCode() !== 200) throw new Error('goir.ap.gov.in not reachable (' + r.getResponseCode() + ')');
  var html = r.getContentText(), hidden = {}, m, re = /<input type="hidden" name="([^"]+)" id="[^"]*" value="([^"]*)"/g;
  while ((m = re.exec(html))) hidden[m[1]] = m[2].replace(/&#43;/g, '+').replace(/&#61;/g, '=').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  var sc = r.getAllHeaders()['Set-Cookie'] || [];
  if (typeof sc === 'string') sc = [sc];
  var cookie = sc.map(function (c) { return String(c).split(';')[0]; }).join('; ');
  return {hidden: hidden, cookie: cookie};
}

function goirParse_(html) {
  var out = [], parts = html.split('<tr class="grivwrow"');
  for (var i = 1; i < parts.length; i++) {
    var row = parts[i].split('</tr>')[0], cells = [], m, re = /<td[^>]*>([\s\S]*?)<\/td>/g;
    while ((m = re.exec(row))) cells.push(m[1]);
    if (cells.length < 8) continue;
    var id = (/downloadFile\("(\d+)",\s*"E"\)/.exec(row) || [])[1] || '';
    out.push({no: goirClean_(cells[1]), date: goirClean_(cells[2]), cat: goirClean_(cells[3]), abstract: goirClean_(cells[4]), section: goirClean_(cells[6]),
      link: id ? GOIR_URL + 'dgo.ashx?gid=' + id + '&fileType=E' : ''});
  }
  return out;
}

/** keywords: array of short exact-text words (max 3 are searched); fromYear: first year to search (default 2024) -> array of G.O.s, newest first */
function goirSearch_(keywords, fromYear) {
  var s = goirSession_(), today = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MM-yyyy'), seen = {}, all = [], requests = [];
  var from = '01-01-' + (parseInt(fromYear, 10) || 2024);
  (keywords || []).slice(0, 3).forEach(function (kw) {
    kw = String(kw || '').replace(/[^\w .\-\/&()']/g, ' ').trim().slice(0, 70);
    if (!kw) return;
    var form = {};
    Object.keys(s.hidden).forEach(function (k) { form[k] = s.hidden[k]; });
    form[GOIR_P + 'DDLDeptname'] = 'AGLC'; form[GOIR_P + 'sectddl'] = '-1'; form[GOIR_P + 'txtGoNo'] = ''; form[GOIR_P + 'DDLGoType'] = '-1';
    form[GOIR_P + 'DdlGo_cat'] = '-1'; form[GOIR_P + 'txtfrmdate'] = from; form[GOIR_P + 'txttodate'] = today;
    form[GOIR_P + 'fAmount'] = ''; form[GOIR_P + 'tAmount'] = ''; form[GOIR_P + 'txtSearchText'] = kw; form[GOIR_P + 'BtnSearch'] = 'Search';
    requests.push({url: GOIR_URL, method: 'post', payload: form, muteHttpExceptions: true, followRedirects: true, timeoutSeconds: 10,
      headers: {'User-Agent': 'Mozilla/5.0', 'Cookie': s.cookie, 'Referer': GOIR_URL}});
  });
  if (requests.length) {
    UrlFetchApp.fetchAll(requests).forEach(function (r) {
      if (r.getResponseCode() !== 200) throw new Error('goir.ap.gov.in search failed (' + r.getResponseCode() + ')');
      goirParse_(r.getContentText()).forEach(function (g) { if (!seen[g.no + g.date]) { seen[g.no + g.date] = 1; all.push(g); } });
    });
  }
  function key(g) { var d = g.date.split('/'); return d.length === 3 ? d[2] + d[1] + d[0] : ''; }
  all.sort(function (a, b) { return key(b) < key(a) ? -1 : key(b) > key(a) ? 1 : 0; });
  return all;
}
