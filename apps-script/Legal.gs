/**
 * Sahakara Sahay - AI legal assistant for Cooperation Department officers.
 *
 * Setup (Project Settings > Script properties):
 *   GEMINI_API_KEY     free key from aistudio.google.com  (provider "gemini", the default when this key is set)
 *   ANTHROPIC_API_KEY  or a Claude API key (provider "claude")
 *   SS_DB_FILE_ID      Drive file id of sahakara_legal_db.json (Acts, Rules, amendments, G.O.s / instructions)
 * Optional:
 *   GROQ_API_KEY       enables Groq fallback when Gemini models are unavailable; never put the key in source code
 *   CF_ACCOUNT_ID and CF_API_TOKEN  enable Cloudflare Workers AI text fallback; store the token only in Script Properties
 *   SS_PROVIDER        "gemini" or "claude" (default: gemini if GEMINI_API_KEY exists, else claude)
 *   SS_MODEL           default gemini-2.5-flash  /  claude-opus-5-5
 *   SS_JUDGMENTS       "off" to skip the web search for judgments
 *   SS_DAILY_LIMIT     max questions per day for the whole site (default 150)
 *   SS_ACCESS_CODE     if set, users must type this code once
 *
 * How it works: the model gets two tools (search_legal_db, get_provision) over our own legal database and must answer only
 * from what they return. Judgments come from a web search (Google Search grounding on Gemini, web_search on Claude).
 */
var SS_DB_ = null, SS_IDX_ = null;

// ---------------------------------------------------------------- database + search
function ssTok_(s) {
  var m = String(s).toLowerCase().match(/[a-z0-9]+/g) || [], o = [], STOP = ssStop_();
  for (var i = 0; i < m.length; i++) if (m[i].length > 1 && !STOP[m[i]]) o.push(m[i]);
  return o;
}
function ssStop_() {
  if (ssStop_.c) return ssStop_.c;
  var c = {}; 'the of and to a in is be or by for on as at an that this which shall may any such from with it are not under'.split(' ').forEach(function (w) { c[w] = 1; });
  return (ssStop_.c = c);
}
function ssLoad_() {
  if (SS_DB_) return;
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty('SS_DB_FILE_ID');
  if (!id) throw new Error('SS_DB_FILE_ID not set');
  SS_DB_ = JSON.parse(DriveApp.getFileById(id).getBlob().getDataAsString('UTF-8'));
  var ragId = p.getProperty('SS_RAG_FILE_ID');
  if (ragId) {
    try {
      var rag = JSON.parse(DriveApp.getFileById(ragId).getBlob().getDataAsString('UTF-8'));
      (Array.isArray(rag) ? rag : []).forEach(function (r) {
        SS_DB_.push({
          i: r.id || r.citation || ('RAG p.' + (r.page || '?')),
          k: 'guide',
          a: r.doc || 'Uploaded PDF',
          n: String(r.page || ''),
          h: (r.heading ? r.heading + ' — ' : '') + (r.citation || ('page ' + r.page)),
          x: String(r.text || ''),
          page: r.page || null,
          citation: r.citation || ''
        });
      });
    } catch (e) {
      console.error('SS_RAG_FILE_ID could not be loaded: ' + e.message);
    }
  }
  var df = {}, docs = [], total = 0;
  SS_DB_.forEach(function (d) {
    var tf = {}, len = 0;
    var ts = ssTok_(d.h), tx = ssTok_(d.x), j;
    for (j = 0; j < ts.length; j++) { tf[ts[j]] = (tf[ts[j]] || 0) + 4; len += 4; }
    for (j = 0; j < tx.length; j++) { tf[tx[j]] = (tf[tx[j]] || 0) + 1; len += 1; }
    for (var w in tf) df[w] = (df[w] || 0) + 1;
    docs.push({tf: tf, len: len}); total += len;
  });
  SS_IDX_ = {docs: docs, df: df, avg: total / docs.length};
}
function ssExpandQuery_(query) {
  var q = ' ' + String(query || '').toLowerCase();
  var groups = [
    ['misappropriation','misuse','misuse of funds','embezzlement','defalcation'],
    ['supersede','supersession','committee dissolution','committee replaced'],
    ['surcharge','recovery','recovery of loss','financial loss'],
    ['loan','advance','overdue','recovery'],
    ['inquiry','section 51','investigation'],
    ['inspection','section 52','audit'],
    ['macs','mutually aided cooperative society'],
    ['limitation','time limit','period'],
    ['secretary','chief executive','secretary manager']
  ];
  var extra = [];
  groups.forEach(function (g) {
    var hit = g.some(function (term) { return q.indexOf(' ' + term + ' ') >= 0 || q.indexOf(term) >= 0; });
    if (hit) g.forEach(function (term) { extra.push(term); });
  });
  return extra.join(' ') + ' ' + String(query || '');
}
function ssSearch_(query, kinds, k) {
  ssLoad_();
  var expanded = ssExpandQuery_(query);
  var qt = ssTok_(expanded), N = SS_DB_.length, I = SS_IDX_, q = String(query);
  var nums = {}, mm, re = /(?:section|sec\.?|s\.|rule|r\.)\s*(\d{1,3}[a-z]{0,2})\b/gi;
  while ((mm = re.exec(q))) nums[mm[1].toUpperCase()] = 1;
  var hint = {macs: /macs|mutually aided/i.test(q), lim: /limitation/i.test(q), bns: /\bbns\b|nyaya sanhita/i.test(q), rules: /\brules?\b/i.test(q)};
  var sc = [];
  for (var i = 0; i < N; i++) {
    var d = SS_DB_[i];
    if (kinds && kinds.length && kinds.indexOf(d.k) < 0) continue;
    var c = I.docs[i], s = 0;
    for (var t = 0; t < qt.length; t++) {
      var f = c.tf[qt[t]];
      if (!f) continue;
      var df = I.df[qt[t]];
      s += Math.log(1 + (N - df + 0.5) / (df + 0.5)) * f * 2.2 / (f + 1.2 * (0.25 + 0.75 * c.len / I.avg));
    }
    if (d.k === 'act' || d.k === 'rules') s *= 1.3;   // statute text first, handbooks/instructions after
    if ((d.k === 'act' || d.k === 'rules') && nums[String(d.n).toUpperCase()]) s += 8;
    if (s > 0) {
      if (hint.macs && d.a.indexOf('MACS') >= 0) s *= 1.5;
      if (hint.lim && d.a.indexOf('Limitation') >= 0) s *= 1.5;
      if (hint.bns && d.a.indexOf('BNS') >= 0) s *= 1.5;
      sc.push([s, i]);
    }
  }
  sc.sort(function (a, b) { return b[0] - a[0]; });
  return sc.slice(0, k).map(function (x) { return SS_DB_[x[1]]; });
}
function ssClip_(s, n) { s = String(s); return s.length > n ? s.slice(0, n) + ' ...[cut]' : s; }
function ssTool_(name, input, sources, compact) {
  try {
    if (name === 'search_legal_db') {
      var r = ssSearch_(String(input.query || ''), input.kinds, compact ? 2 : 6);
      r.forEach(function (d) { sources[d.i] = {type: 'db', id: d.i, heading: d.h, kind: d.k, page: d.page || d.n || '', citation: d.citation || d.i}; });
      if (!r.length) return 'No match. Try other keywords.';
      return r.map(function (d) {
        return '### ' + d.i + (d.h ? ' - ' + d.h : '') + (d.o ? ' [scanned/OCR text]' : '') + '\n' + ssClip_(d.x, compact ? 1500 : d.k === 'guide' || d.k === 'amend' ? 2500 : 3500);
      }).join('\n\n');
    }
    if (name === 'search_govt_orders') {
      var g = goirSearch_(Array.isArray(input.keywords) ? input.keywords : [input.keywords], input.from_year);
      if (!g.length) return 'No Government Order in the register (Agriculture & Cooperation dept) matches these keywords since ' + (input.from_year || 2024) + '. Try other short keywords.';
      g = g.slice(0, compact ? 4 : 12);
      g.forEach(function (x) { sources['G.O. ' + x.no + ' ' + x.date] = {type: 'go', id: 'G.O. ' + x.no + ', ' + x.date, heading: x.abstract.slice(0, 90), url: x.link}; });
      return g.map(function (x) {
        return 'G.O. ' + x.no + ', dt ' + x.date + ' [' + x.section + ', ' + x.cat + ']: ' + ssClip_(x.abstract, 600) + (x.link ? ' | link: ' + x.link : '');
      }).join('\n\n') + '\n\n(Only the subject line is available here; the full G.O. must be read at goir.ap.gov.in.)';
    }
    if (name === 'get_provision') {
      ssLoad_();
      var num = String(input.number || '').toUpperCase().replace(/^(S|SEC|SECTION|R|RULE)\.?\s*/, '');
      var hit = SS_DB_.filter(function (d) { return d.a === input.act && String(d.n).toUpperCase() === num && (d.k === 'act' || d.k === 'rules'); })[0];
      if (!hit) return 'Not found: ' + input.act + ' ' + num + '. It may be omitted/repealed or missing from the database; try search_legal_db.';
      sources[hit.i] = {type: 'db', id: hit.i, heading: hit.h, kind: hit.k};
      var out = '### ' + hit.i + (hit.h ? ' - ' + hit.h : '') + '\n' + ssClip_(hit.x, compact ? 4000 : 14000);
      if (input.act === 'APCS Act 1964') {
        var re = new RegExp('section\\s*' + num + '(?![0-9A-Za-z-])', 'i');
        var am = SS_DB_.filter(function (d) { return d.k === 'amend' && re.test(d.x); }).slice(0, 8);
        if (am.length) out += '\n\nAMENDMENT PAGES THAT MENTION "section ' + num + '" (heuristic, OCR text; open with search_legal_db to read): ' + am.map(function (d) { return d.i; }).join('; ');
        else out += '\n\n(No amendment page in the database mentions this section number.)';
      }
      return out;
    }
    return 'Unknown tool';
  } catch (e) {
    return 'Tool error: ' + e.message;
  }
}

// ---------------------------------------------------------------- Claude call
function ssPost_(body, key, useFallback) {
  var headers = {'x-api-key': key, 'anthropic-version': '2023-06-01'};
  var b = JSON.parse(JSON.stringify(body));
  if (useFallback) { headers['anthropic-beta'] = 'server-side-fallback-2026-07-01'; b.fallbacks = 'default'; }
  var r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {method: 'post', contentType: 'application/json', headers: headers, payload: JSON.stringify(b), muteHttpExceptions: true});
  return {code: r.getResponseCode(), text: r.getContentText()};
}
function ssCall_(body, key) {
  var r = ssPost_(body, key, true);
  if (r.code === 400 && /fallback/i.test(r.text)) r = ssPost_(body, key, false);   // fallbacks not accepted for this key/model
  if (r.code === 429 || r.code === 529 || r.code >= 500) { Utilities.sleep(2500); r = ssPost_(body, key, false); }
  if (r.code !== 200) {
    console.error('Claude API ' + r.code + ': ' + r.text.slice(0, 600));
    var msg = (r.text.match(/"message"\s*:\s*"([^"]{0,300})/) || [])[1] || '';
    throw new Error('AI service error (' + r.code + ')' + (msg ? ': ' + msg : ''));
  }
  return JSON.parse(r.text);
}

function ssQuota_() {
  var p = PropertiesService.getScriptProperties(), lim = parseInt(p.getProperty('SS_DAILY_LIMIT') || '150', 10);
  var day = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd'), key = 'SS_COUNT_' + day;
  var lock = LockService.getScriptLock(); lock.waitLock(5000);
  try {
    var n = parseInt(p.getProperty(key) || '0', 10);
    if (n >= lim) return false;
    p.setProperty(key, String(n + 1));
    return true;
  } finally { lock.releaseLock(); }
}

/** Called from Sahay.html: what is missing in the setup (shown to the admin only) */
function sahakaraStatus() {
  var p = PropertiesService.getScriptProperties(), miss = [];
  if (!ssProvider_()) miss.push('GEMINI_API_KEY (or ANTHROPIC_API_KEY)');
  if (!p.getProperty('SS_DB_FILE_ID')) miss.push('SS_DB_FILE_ID');
  return {ok: miss.length === 0, missing: miss, needCode: !!p.getProperty('SS_ACCESS_CODE'),
    ragConfigured: !!p.getProperty('SS_RAG_FILE_ID')};
}
function ssProvider_() {
  var p = PropertiesService.getScriptProperties(), want = (p.getProperty('SS_PROVIDER') || '').toLowerCase();
  var g = p.getProperty('GEMINI_API_KEY'), c = p.getProperty('ANTHROPIC_API_KEY');
  if (want === 'claude') return c ? 'claude' : '';
  if (want === 'gemini') return g ? 'gemini' : '';
  return g ? 'gemini' : (c ? 'claude' : '');
}

/** Store a browser-selected attachment in Google Drive; the chat API receives JSON metadata only. */
function sahakaraUploadAttachment(payload) {
  try {
    var name = String(payload && payload.name || '').replace(/[<>:"\/\\|?*\u0000-\u001F]/g, '_').slice(0, 180);
    var mime = String(payload && payload.mime || '').toLower();
    var allowed = /^image\/(png|jpeg|webp|gif)$/.test(mime) || /^(application\/pdf|text\/plain|text\/csv|application\/json)$/.test(mime);
    if (!name || !allowed) return {ok: false, error: 'Unsupported file type. Upload an image, PDF, TXT, CSV or JSON file.'};
    var raw = Utilities.base64Decode(String(payload && payload.base64 || ''));
    if (!raw || !raw.length) return {ok: false, error: 'The file was empty.'};
    if (raw.length > 8 * 1024 * 1024) return {ok: false, error: 'File size must be 8 MB or less.'};
    var p = PropertiesService.getScriptProperties();
    var folder;
    var folderId = p.getProperty('SS_UPLOAD_FOLDER_ID');
    if (folderId) folder = DriveApp.getFolderById(folderId);
    else folder = DriveApp.createFolder('Sahakara Sahay Uploads');
    var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyyMMdd-HHmmss');
    var file = folder.createFile(Utilities.newBlob(raw, mime, stamp + '_' + name));
    file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    return {ok: true, id: file.getId(), name: name, mime: mime, size: raw.length, url: file.getUrl()};
  } catch (e) {
    return {ok: false, error: 'File upload failed: ' + e.message};
  }
}

/** Local RAG verification helper: returns exact retrieved chunks and page citations. */
function sahakaraRagTest(query) {
  try {
    ssLoad_();
    var hits = ssSearch_(String(query || ''), ['guide'], 8);
    return {ok: true, query: String(query || ''), results: hits.map(function (d) {
      return {citation: d.citation || d.i, doc: d.a || d.doc || '', page: d.page || d.n || '', heading: d.h || '', excerpt: ssClip_(d.x || '', 900)};
    })};
  } catch (e) {
    return {ok: false, error: e.message};
  }
}

/** req = {messages:[{role:'user'|'assistant', content:'text'}...], code:''}  ->  {answer, sources:[...]} or {error} */
function sahakaraAsk(req) {
  try {
    var p = PropertiesService.getScriptProperties(), prov = ssProvider_();
    if (!prov || !p.getProperty('SS_DB_FILE_ID')) return {error: 'Sahakara Sahay is not set up yet. Ask the administrator to add GEMINI_API_KEY (or ANTHROPIC_API_KEY) and SS_DB_FILE_ID in Script properties.'};
    var need = p.getProperty('SS_ACCESS_CODE');
    if (need && String(req && req.code || '') !== need) return {error: 'Access code is wrong.', badCode: true};
    var msgs = ((req && req.messages) || []).slice(-8).map(function (m) {
      return {role: m.role === 'assistant' ? 'assistant' : 'user', content: ssClip_(String(m.content || ''), 12000)};
    });
    while (msgs.length && msgs[0].role !== 'user') msgs.shift();
    if (!msgs.length || msgs[msgs.length - 1].role !== 'user' || !msgs[msgs.length - 1].content.trim()) return {error: 'Please type a question.'};
    if (!ssQuota_()) return {error: 'Daily question limit reached for this site. Please try tomorrow.'};
    var attachments = ((req && req.attachments) || []).filter(function (a) { return a && a.id && a.mime && a.name; }).slice(0, 3);
    if (attachments.length && prov !== 'gemini') return {error: 'File and image analysis is currently available when the Gemini provider is selected.'};
    return prov === 'gemini' ? ssRunGemini_(msgs, p, attachments) : ssRunClaude_(msgs, p);
  } catch (e) {
    console.error(e.stack || e);
    return {error: String(e.message || e)};
  }
}

// ---------------------------------------------------------------- Claude provider
function ssRunClaude_(msgs, p) {
  var key = p.getProperty('ANTHROPIC_API_KEY'), model = p.getProperty('SS_MODEL') || SS_DEFAULT_MODEL, sources = {}, web = {}, answer = '';
  var goirNeeded = ssNeedsGoirSearch_(msgs.filter(function (m) { return m.role === 'user'; }).map(function (m) { return m.content; }).join('\n'));
  var tools = SS_TOOLS.filter(function (t) { return goirNeeded || t.name !== 'search_govt_orders'; });
  var system = ssSystem_('claude', null, goirNeeded ? 'requested' : 'not-requested');
  var convo = msgs.slice();
  for (var it = 0; it < SS_MAX_TOOL_TURNS; it++) {
    var resp = ssCall_({model: model, max_tokens: 8000, system: system, tools: tools, messages: convo, output_config: {effort: 'medium'}}, key);
    if (resp.stop_reason === 'refusal') return {error: 'The AI declined to answer this request. Please rephrase the question.'};
    var texts = [], uses = [];
    (resp.content || []).forEach(function (b) {
      if (b.type === 'text') {
        texts.push(b.text);
        (b.citations || []).forEach(function (c) { if (c.url) web[c.url] = {type: 'web', title: c.title || c.url, url: c.url}; });
      } else if (b.type === 'tool_use') uses.push(b);
      else if (b.type === 'web_search_tool_result' && b.content && b.content.length) {
        b.content.forEach(function (r) { if (r.url) web[r.url] = web[r.url] || {type: 'web', title: r.title || r.url, url: r.url}; });
      }
    });
    convo.push({role: 'assistant', content: resp.content});
    if (resp.stop_reason === 'tool_use' && uses.length) {
      convo.push({role: 'user', content: uses.map(function (u) { return {type: 'tool_result', tool_use_id: u.id, content: ssTool_(u.name, u.input || {}, sources)}; })});
      continue;
    }
    if (resp.stop_reason === 'pause_turn') continue;
    answer = texts.join('').trim();
    break;
  }
  if (!answer) return {error: 'Could not complete the answer. Please try a shorter, more specific question.'};
  var src = Object.keys(sources).map(function (k) { return sources[k]; }).concat(Object.keys(web).map(function (k) { return web[k]; }));
  return {answer: answer, sources: src,
    sourceStatus: src.length ? 'verified' : 'unverified',
    sourceNote: src.length ? 'Reply includes references returned by the source database/web search.' : 'No source was returned; verify this answer before acting.'};
}
