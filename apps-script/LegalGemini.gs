/**
 * Gemini provider for Sahakara Sahay.
 * Free-tier limits are per model, so every question is tried on a list of Gemini models: when one is out of quota (429),
 * busy (503) or cannot do something (search / function calling), it is put to rest for a while and the next model is used.
 * The list is read from the Gemini API (models that support generateContent), best first; SS_MODEL can pin the first choice
 * ("gemini-2.5-flash") or give the complete order ("a,b,c"). SS_MODELS_AUTO=off uses only the models named in SS_MODEL.
 * Each search and answer phase tries at most three available models.
 */
var SS_GSTATIC = ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-2.0-flash-lite'];
var SS_GBASE = 'https://generativelanguage.googleapis.com/v1beta/';
var SS_GSAFE = ['HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT'].map(function (c) { return {category: c, threshold: 'BLOCK_ONLY_HIGH'}; });
var SS_G_MAX_AUTO_MODELS = 3;

function ssTimeoutSeconds_(deadline, maxSeconds) {
  return Math.max(0, Math.min(maxSeconds, Math.floor((deadline - Date.now()) / 1000)));
}
function ssIsFetchTimeout_(e) {
  return /timed?\s*out|timeout|deadline exceeded/i.test(String(e && e.message || e));
}

function ssGSchema_(s) {   // JSON-schema (Claude tool format) -> Gemini function schema
  if (Array.isArray(s)) return s.map(ssGSchema_);
  if (!s || typeof s !== 'object') return s;
  var o = {};
  Object.keys(s).forEach(function (k) {
    if (k === 'additionalProperties') return;
    o[k] = k === 'type' && typeof s[k] === 'string' ? s[k].toUpperCase() : (k === 'enum' ? s[k] : ssGSchema_(s[k]));
  });
  return o;
}
function ssGTools_(includeGoir) {
  return [{functionDeclarations: SS_TOOLS.filter(function (t) {
    return t.input_schema && (includeGoir || t.name !== 'search_govt_orders');
  }).map(function (t) {
    return {name: t.name, description: t.description, parameters: ssGSchema_(t.input_schema)};
  })}];
}
function ssGText_(resp) {
  var c = resp.candidates && resp.candidates[0];
  return c && c.content && c.content.parts ? c.content.parts.filter(function (x) { return x.text && !x.thought; }).map(function (x) { return x.text; }).join('') : '';
}

function ssNeedsJudgmentSearch_(question) {
  return /judg(?:e)?ments?|case\s+law|\bcases?\s+(?:on|about|where|that|involving|decided|by)\b|precedents?|court|tribunal|citation|ruling|న్యాయస్థాన|హైకోర్టు|సుప్రీంకోర్టు|తీర్పు|న్యాయనిర్ణయ/i.test(String(question || ''));
}

// ---------------------------------------------------------------- model list + cooling
function ssGCool_(model, secs) { try { CacheService.getScriptCache().put('SS_COOL_' + model, '1', Math.min(secs, 21600)); } catch (e) {} }
function ssGIsCool_(model) { try { return !!CacheService.getScriptCache().get('SS_COOL_' + model); } catch (e) { return false; } }

function ssGRank_(name) {   // [tier, previewFlag, -version] or null when it is not a general text model
  var m = /^gemini-(\d+(?:\.\d+)?)-(flash-lite|flash|pro)(.*)$/.exec(name);
  if (!m || /image|tts|audio|live|embed|exp|thinking|robot|computer|vision|learn|custom|native|latest/i.test(m[3])) return null;
  return [{flash: 0, pro: 1, 'flash-lite': 2}[m[2]], /preview/i.test(m[3]) ? 1 : 0, -parseFloat(m[1])];
}
function ssGDiscover_(key) {
  var cache = null;
  try { cache = CacheService.getScriptCache(); var c = cache.get('SS_GMODELS'); if (c) return JSON.parse(c); } catch (e) {}
  var out = SS_GSTATIC.slice();
  try {
    var r = UrlFetchApp.fetch(SS_GBASE + 'models?pageSize=200', {headers: {'x-goog-api-key': key}, muteHttpExceptions: true, timeoutSeconds: 5});
    if (r.getResponseCode() === 200) {
      var found = [];
      (JSON.parse(r.getContentText()).models || []).forEach(function (m) {
        var n = String(m.name || '').replace(/^models\//, '');
        if ((m.supportedGenerationMethods || []).indexOf('generateContent') >= 0 && ssGRank_(n)) found.push(n);
      });
      found.sort(function (a, b) {
        var x = ssGRank_(a), y = ssGRank_(b);
        return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || (a < b ? -1 : 1);
      });
      if (found.length) out = found;
    }
  } catch (e) { console.error('model list failed: ' + e.message); }
  try { cache.put('SS_GMODELS', JSON.stringify(out), 21600); } catch (e) {}
  return out;
}
/** models in the order to try (models resting after a quota error are left out) */
function ssGModels_(key, p) {
  var want = String(p.getProperty('SS_MODEL') || '').split(',').map(function (x) { return x.trim(); }).filter(function (x) { return /^gemini/i.test(x); });
  var auto = String(p.getProperty('SS_MODELS_AUTO') || '').toLowerCase() !== 'off';
  var list = want.length > 1 || !auto ? want.slice() : want.concat(ssGDiscover_(key));
  if (!list.length) list = SS_GSTATIC.slice();
  var seen = {}, all = list.filter(function (m) { return seen[m] ? false : (seen[m] = 1); });
  return all.filter(function (m) { return !ssGIsCool_(m); });
}

// ---------------------------------------------------------------- one request on one model
/** -> {ok:true, json} or {ok:false, kind:'quota'|'busy'|'timeout'|'unsupported'|'fatal', msg} */
function ssGTry_(model, body, key, deadline, maxSeconds) {
  var timeout = ssTimeoutSeconds_(deadline, maxSeconds);
  if (!timeout) return {ok: false, kind: 'timeout', msg: 'Gemini time limit reached'};
  var r;
  try {
    r = UrlFetchApp.fetch(SS_GBASE + 'models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'post', contentType: 'application/json', headers: {'x-goog-api-key': key}, payload: JSON.stringify(body), muteHttpExceptions: true, timeoutSeconds: timeout});
  } catch (e) {
    if (!ssIsFetchTimeout_(e)) throw e;
    console.error('Gemini ' + model + ' request timed out');
    ssGCool_(model, 25);
    return {ok: false, kind: 'timeout', msg: 'Gemini request timed out'};
  }
  var code = r.getResponseCode(), txt = r.getContentText();
  if (code === 200) return {ok: true, json: JSON.parse(txt)};
  console.error('Gemini ' + model + ' ' + code + ': ' + txt.slice(0, 400));
  var msg = (txt.match(/"message"\s*:\s*"([^"]{0,300})/) || [])[1] || '';
  if (code === 429 && /high demand|overload|temporarily unavailable/i.test(msg)) { ssGCool_(model, 25); return {ok: false, kind: 'busy', msg: msg}; }
  if (code === 429) { ssGCool_(model, /per ?day|daily|limit: 0/i.test(txt) ? 21600 : 75); return {ok: false, kind: 'quota', msg: msg}; }
  if (code === 500 || code === 503 || code === 504) { ssGCool_(model, 25); return {ok: false, kind: 'busy', msg: msg}; }
  if (code === 404) { ssGCool_(model, 21600); return {ok: false, kind: 'unsupported', msg: msg}; }
  if (code === 400 && /not supported|unsupported|not enabled|tool|function|google_search|grounding|multi-turn|thought/i.test(msg)) {
    if (!(body.tools || []).some(function (t) { return !!t.google_search; })) ssGCool_(model, 3600);
    return {ok: false, kind: 'unsupported', msg: msg};
  }
  return {ok: false, kind: 'fatal', code: code, msg: msg};
}
function ssGFatal_(r) {
  if (r.code === 401 || r.code === 403) return 'The Gemini API key is not accepted (' + r.code + '). Ask the administrator to check GEMINI_API_KEY.';
  return 'AI service error (' + r.code + ')' + (r.msg ? ': ' + r.msg : '');
}

// ---------------------------------------------------------------- phase 1: web search (judgments, G.O.s, other online information)
function ssGJudgments_(question, models, key, web, deadline) {
  var prompt = 'Search the web (not only one site) for information relevant to this question from a cooperative-department officer in Andhra Pradesh. Find: ' +
    '(A) Indian court judgments: prefer the Supreme Court of India, Andhra Pradesh High Court, Telangana / Hyderabad High Court and the Co-operative Tribunal (useful sites: indiankanoon.org, sci.gov.in, aphc.gov.in); ' +
    '(B) Andhra Pradesh Government Orders, circulars or instructions on the subject (goir.ap.gov.in, cooperation department); ' +
    '(C) any other authoritative information that shows what the question is really about.\n' +
    'Write three short parts headed "JUDGMENTS", "GOVERNMENT ORDERS / CIRCULARS" and "OTHER INFORMATION", at most 4 items each. For a judgment give case name, court, year, citation if shown, and what it held EXACTLY as the source says (write "holding not confirmed" if unsure). ' +
    'For a G.O. give number, date and subject. Name the source of each item. Write "none found" for a part with nothing relevant. No legal analysis, no invented citations. Write in English.\n\nQUESTION:\n' + question;
  deadline = Math.min(deadline, Date.now() + 12000);
  for (var i = 0, tried = 0; i < models.length && tried < SS_G_MAX_AUTO_MODELS && ssTimeoutSeconds_(deadline, 12); i++) {
    if (ssGIsCool_(models[i])) continue;
    tried++;
    var r = ssGTry_(models[i], {contents: [{role: 'user', parts: [{text: prompt}]}], tools: [{google_search: {}}], generationConfig: {temperature: 0.1, maxOutputTokens: 2048}, safetySettings: SS_GSAFE}, key, deadline, 12);
    if (!r.ok) { if (r.kind === 'fatal') break; continue; }
    var c = r.json.candidates && r.json.candidates[0], gm = c && c.groundingMetadata, txt = ssGText_(r.json).trim();
    ((gm && gm.groundingChunks) || []).forEach(function (g) { if (g.web && g.web.uri) web[g.web.uri] = {type: 'web', title: g.web.title || g.web.uri, url: g.web.uri}; });
    if (!txt || /^\W*none found\W*$/i.test(txt)) return {text: '', html: ''};
    return {text: txt, html: (gm && gm.searchEntryPoint && gm.searchEntryPoint.renderedContent) || ''};
  }
  return {text: '', html: '', failed: true};
}

// ---------------------------------------------------------------- phase 2: answer with our database tools
function ssGAttachmentParts_(attachments) {
  var parts = [];
  (attachments || []).forEach(function (a) {
    try {
      var file = DriveApp.getFileById(a.id);
      var blob = file.getBlob();
      var mime = String(a.mime || blob.getContentType() || '').toLowerCase();
      if (/^image\/(png|jpeg|webp|gif)$/.test(mime) || mime === 'application/pdf') {
        if (blob.getBytes().length > 8 * 1024 * 1024) throw new Error(a.name + ' exceeds 8 MB');
        parts.push({inlineData: {mimeType: mime, data: Utilities.base64Encode(blob.getBytes())}});
        parts.push({text: 'The uploaded file name is ' + a.name + '. Inspect this file and answer the question based on it.'});
      } else if (/^(text\/plain|text\/csv|application\/json)$/.test(mime)) {
        var text = blob.getDataAsString('UTF-8').slice(0, 120000);
        parts.push({text: 'Uploaded file ' + a.name + ' contents:\n' + text});
      } else {
        throw new Error(a.name + ' has unsupported MIME type ' + mime);
      }
    } catch (e) {
      parts.push({text: 'The uploaded file ' + (a.name || 'attachment') + ' could not be read: ' + e.message});
    }
  });
  return parts;
}

function ssGLoop_(model, msgs, jud, key, sources, attachments, goirNeeded, deadline) {
  var contents = msgs.map(function (m) { return {role: m.role === 'assistant' ? 'model' : 'user', parts: [{text: m.content}]}; });
  if (attachments && attachments.length) {
    var last = contents[contents.length - 1];
    if (last && last.role === 'user') last.parts = last.parts.concat(ssGAttachmentParts_(attachments));
  }
  contents[contents.length - 1].parts.push({text: jud.text
    ? '\n\n[WEB SEARCH RESULT - judgments, G.O.s and other online information. UNVERIFIED: mention a judgment only with its court/year/source and say "not verified" unless the text below states the holding; do not add judgments or G.O.s that are not listed here; use it for relevance.]\n' + jud.text
    : jud.searched
      ? jud.failed
        ? '\n\n[COURT JUDGMENT SEARCH FAILED. Say "Judgment search failed; no judgment verified" and do not imply that no relevant judgment exists.]'
        : '\n\n[WEB SEARCH RESULT - no relevant court judgment was verified online. In the Judgments section write: No relevant judgment verified.]'
      : jud.skipReason === 'disabled'
        ? '\n\n[COURT JUDGMENTS WERE NOT SEARCHED because judgment search is disabled in site settings. Do not imply that no relevant judgment exists; say "Not searched (search disabled)" in the Judgments section.]'
        : '\n\n[COURT JUDGMENTS WERE NOT SEARCHED because the question did not ask about case law. Do not imply that no relevant judgment exists; say "Not searched (not requested)" in the Judgments section.]'});
  contents[contents.length - 1].parts.push({text: goirNeeded
    ? '\n\n[Government Orders register search is available because recent departmental directions may be relevant. Search it with short relevant keywords before answering.]'
    : '\n\n[Government Orders register was not searched because the question did not ask about G.O.s or a topic likely to depend on recent directions. Say "Not searched (not requested)"; do not say no relevant G.O. exists.]'});
  for (var it = 0; it < SS_MAX_TOOL_TURNS; it++) {
    var r = ssGTry_(model, {
      systemInstruction: {parts: [{text: ssSystem_('gemini', jud.failed ? 'failed' : jud.searched ? 'searched' : jud.skipReason, goirNeeded ? 'requested' : 'not-requested')}]}, contents: contents, tools: ssGTools_(goirNeeded), toolConfig: {functionCallingConfig: {mode: 'AUTO'}},
      generationConfig: {temperature: 0.2, maxOutputTokens: 8192}, safetySettings: SS_GSAFE}, key, deadline, 20);
    if (!r.ok) return r;
    var cand = r.json.candidates && r.json.candidates[0];
    if (!cand) return {ok: true, error: r.json.promptFeedback && r.json.promptFeedback.blockReason ? 'The AI could not answer this question (blocked). Please rephrase it.' : 'No answer received. Please try again.'};
    var parts = (cand.content && cand.content.parts) || [];
    var calls = parts.filter(function (x) { return x.functionCall; });
    if (calls.length) {
      if (calls.length > 3) return {ok: true, error: 'The AI requested too many source searches at once. Please try a more specific question.'};
      contents.push({role: 'model', parts: parts});     // keep the parts exactly as received (thought signatures)
      contents.push({role: 'user', parts: calls.map(function (x) {
        return {functionResponse: {name: x.functionCall.name, response: {result: ssTool_(x.functionCall.name, x.functionCall.args || {}, sources)}}};
      })});
      continue;
    }
    var answer = parts.filter(function (x) { return x.text && !x.thought; }).map(function (x) { return x.text; }).join('').trim();
    if (!answer && cand.finishReason === 'MAX_TOKENS') answer = 'The answer was too long and got cut. Please ask a narrower question.';
    if (answer) return {ok: true, answer: answer};
    break;
  }
  return {ok: true, error: 'Could not complete the answer. Please try a shorter, more specific question.'};
}

function ssRunGemini_(msgs, p, attachments) {
  var deadline = Date.now() + 50000;
  var key = p.getProperty('GEMINI_API_KEY'), models = ssGModels_(key, p), web = {};
  if (!models.length) return ssGroqFallback_(msgs, p, attachments, null, web,
    'No configured Gemini model is available right now (models may be cooling down after quota, demand or compatibility errors). Please try again later.');
  var q = msgs[msgs.length - 1].content;
  var prev = msgs.length > 1 ? 'Earlier in the conversation the user asked: ' + ssClip_(msgs.filter(function (m) { return m.role === 'user'; }).slice(-3, -1).map(function (m) { return m.content; }).join(' | '), 600) + '\n' : '';
  var judgmentsEnabled = String(p.getProperty('SS_JUDGMENTS') || '').toLowerCase() !== 'off';
  var wantsJudgmentSearch = ssNeedsJudgmentSearch_(prev + q);
  var needsJudgmentSearch = judgmentsEnabled && wantsJudgmentSearch;
  var goirNeeded = ssNeedsGoirSearch_(prev + q);
  var jud = needsJudgmentSearch
    ? ssGJudgments_(prev + q, models, key, web, deadline)
    : {text: '', html: '', searched: false, skipReason: judgmentsEnabled ? 'not-requested' : 'disabled'};
  if (needsJudgmentSearch) jud.searched = true;
  var last = '', kinds = {}, tried = 0;
  for (var i = 0; i < models.length && tried < SS_G_MAX_AUTO_MODELS; i++) {
    if (ssGIsCool_(models[i])) continue;
    tried++;
    var sources = {}, res = ssGLoop_(models[i], msgs, jud, key, sources, attachments, goirNeeded, deadline);
    if (!res.ok) {
      if (res.kind === 'fatal') return {error: ssGFatal_(res)};
      kinds[res.kind] = true; last = res.msg;
      if (!ssTimeoutSeconds_(deadline, 20)) break;
      continue;
    }
    if (res.error) return {error: res.error};
    var src = Object.keys(sources).map(function (k) { return sources[k]; }).concat(Object.keys(web).map(function (k) { return web[k]; }));
    var evidence = src.length > 0;
    return {answer: res.answer, sources: src, searchHtml: jud.html || '', model: models[i],
      sourceStatus: evidence ? 'verified' : 'unverified',
      sourceNote: evidence ? 'Reply includes references returned by the source database/web search.' : 'No source was returned; verify this answer before acting.'};
  }
  var reason = kinds.timeout ? 'Gemini did not respond within the available time.' :
    !tried ? 'No configured Gemini model is currently available after the search attempt.' :
    kinds.busy && !kinds.quota && !kinds.unsupported ? 'The Gemini models tried are temporarily busy due to demand.' :
    kinds.quota && !kinds.busy && !kinds.unsupported ? 'The Gemini models tried have reached a rate or usage limit.' :
    kinds.unsupported && !kinds.busy && !kinds.quota ? 'The Gemini models tried do not support the required features.' :
    'The Gemini models tried are unavailable because of demand, usage limits or unsupported features.';
  return ssGroqFallback_(msgs, p, attachments, jud, web, reason + ' Please try again later.' + (last ? ' (' + last.slice(0, 120) + ')' : ''));
}

// ---------------------------------------------------------------- Groq fallback for text questions
function ssGroqCompact_(convo, historyLength, hasWeb) {
  var remaining = convo.slice(1 + historyLength), count = remaining.filter(function (m) { return m.role === 'tool'; }).length;
  var perTool = Math.max(100, Math.min(1200, Math.floor(3000 / Math.max(count, 1))));
  if (hasWeb && remaining.length && typeof remaining[0].content === 'string') remaining[0].content = ssClip_(remaining[0].content, 1200);
  remaining.forEach(function (m) {
    if (m.role === 'tool' && typeof m.content === 'string') m.content = ssClip_(m.content, perTool);
  });
  return [convo[0], convo[historyLength]].concat(remaining);
}

function ssGroqVisibleSources_(convo, sources) {
  var toolText = convo.filter(function (m) { return m.role === 'tool'; }).map(function (m) { return m.content; }).join('\n');
  return Object.keys(sources).map(function (k) { return sources[k]; }).filter(function (s) {
    return s.type === 'db' ? toolText.indexOf('### ' + s.id + ' ') >= 0 || toolText.indexOf('### ' + s.id + '\n') >= 0 :
      s.type === 'go' && toolText.indexOf(s.id) >= 0;
  });
}

function ssGroqRetryAfter_(response) {
  var headers = response.getAllHeaders(), retry = '';
  Object.keys(headers).forEach(function (name) {
    if (name.toLowerCase() === 'retry-after') retry = String(headers[name]);
  });
  var seconds = Number(retry);
  return retry && isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds) : null;
}
function ssGroqLimitType_(response) {
  var body;
  try { body = JSON.parse(response.getContentText()); } catch (e) {
    console.error('Groq rate-limit response was not valid JSON');
    return '';
  }
  var message = body && body.error && typeof body.error.message === 'string' ? body.error.message : '';
  var match = /\b(tokens|requests) per (minute|day)\b/i.exec(message);
  return match ? match[1].toLowerCase() + ' per ' + match[2].toLowerCase() : '';
}

function ssGroqFallback_(msgs, p, attachments, jud, web, geminiError) {
  var key = p.getProperty('GROQ_API_KEY'), cfKey = p.getProperty('CF_API_TOKEN'), cfAccount = p.getProperty('CF_ACCOUNT_ID');
  if (!!cfKey !== !!cfAccount) return {error: 'Cloudflare fallback requires both CF_ACCOUNT_ID and CF_API_TOKEN in Script Properties.'};
  if (cfAccount && !/^[a-f0-9]{32}$/i.test(cfAccount)) return {error: 'CF_ACCOUNT_ID is invalid; use the Cloudflare account ID, not your login.'};
  if (!key && !cfKey) return {error: geminiError};
  if (attachments && attachments.length) return {error: geminiError + ' Text fallback cannot analyze attachments; please retry with Gemini.'};
  if (msgs[msgs.length - 1].content.length > 6000) return {error: 'The question is too long for text fallback. Please shorten it and try again.'};

  var question = msgs.filter(function (m) { return m.role === 'user'; }).map(function (m) { return m.content; }).join('\n');
  var goirNeeded = ssNeedsGoirSearch_(question);
  if (!jud) {
    var enabled = String(p.getProperty('SS_JUDGMENTS') || '').toLowerCase() !== 'off';
    jud = {text: '', html: '', searched: false,
      skipReason: !enabled ? 'disabled' : ssNeedsJudgmentSearch_(question) ? 'unavailable' : 'not-requested'};
  }
  var status = jud.failed ? 'failed' : jud.searched ? 'searched' : jud.skipReason;
  var tools = SS_TOOLS.filter(function (t) {
    return t.input_schema && (goirNeeded || t.name !== 'search_govt_orders');
  }).map(function (t) {
    return {type: 'function', function: {name: t.name, description: t.description, parameters: t.input_schema}};
  });
  var models = [];
  if (key) models.push({provider: 'Groq', model: 'openai/gpt-oss-20b'}, {provider: 'Groq', model: 'openai/gpt-oss-120b'});
  if (cfKey) models.push({provider: 'Cloudflare', model: '@cf/openai/gpt-oss-20b'});
  var deadline = Date.now() + 60000, timedOut = false, limited = false, otherFailure = false, retryAfter = null, limitTypes = {};
  var autoWaits = 0, autoWaitSeconds = 0;
  var history = msgs.slice(), historySize = history.reduce(function (n, m) { return n + m.content.length; }, 0);
  while (history.length > 1 && historySize > 6000) historySize -= history.shift().content.length;
  while (history.length > 1 && history[0].role !== 'user') history.shift();
  var historyTrimmed = history.length < msgs.length;
  var sources = {}, convo = [{role: 'system', content: ssSystem_('gemini', status, goirNeeded ? 'requested' : 'not-requested') +
    '\nSource passages may be marked [cut]. Treat those passages as incomplete, quote only visible text, and tell the user to verify the complete provision.' +
    (historyTrimmed ? '\nEarlier chat messages were omitted. Ask for clarification if they are needed.' : '')}].concat(history.map(function (m) {
    return {role: m.role, content: m.content};
  }));
  if (jud.text) convo.push({role: 'user', content: 'Unverified web search result; cite only information actually present, and verify holdings:\n' + jud.text});
  var searchedDb = false, compacted = false, turn = 0, finalPromptAdded = false;
  for (var i = 0; i < models.length; i++) {
    var cf = models[i].provider === 'Cloudflare', provider = models[i].provider;
    if (cf) deadline = Date.now() + 60000;
    for (; turn <= SS_MAX_TOOL_TURNS; turn++) {
      var finalTurn = turn === SS_MAX_TOOL_TURNS;
      if (finalTurn && !ssGroqVisibleSources_(convo, sources).some(function (s) { return s.type === 'db'; })) {
        return {error: 'No legal database provision was found within the search limit. Please rephrase the question.'};
      }
      if (finalTurn && !finalPromptAdded) {
        convo[0].content += '\nThe source-search limit has been reached. Answer only from the retrieved sources; state which searches were incomplete or not performed. If the evidence is insufficient, say so and do not guess.';
        finalPromptAdded = true;
      }
      var timeout = ssTimeoutSeconds_(deadline, 20);
      if (!timeout) { timedOut = true; break; }
      var response;
      try {
        var body = {model: models[i].model, messages: convo, tools: tools, tool_choice: finalTurn ? 'none' : 'auto', temperature: 0.2};
        if (cf) body.max_tokens = compacted ? 1024 : 2048;
        else { body.include_reasoning = false; body.max_completion_tokens = compacted ? 1024 : 2048; }
        response = UrlFetchApp.fetch(cf ? 'https://api.cloudflare.com/client/v4/accounts/' + cfAccount + '/ai/v1/chat/completions' : 'https://api.groq.com/openai/v1/chat/completions', {
          method: 'post', contentType: 'application/json', headers: {Authorization: 'Bearer ' + (cf ? cfKey : key)},
          payload: JSON.stringify(body),
          muteHttpExceptions: true, timeoutSeconds: timeout
        });
      } catch (e) {
        if (!ssIsFetchTimeout_(e)) throw e;
        console.error(provider + ' ' + models[i].model + ' request timed out');
        timedOut = true;
        break;
      }
      var code = response.getResponseCode();
      if (code !== 200) {
        console.error(provider + ' ' + models[i].model + ' HTTP ' + code);
        if (code === 413 && !compacted) {
          convo = ssGroqCompact_(convo, history.length, !!jud.text);
          if (history.length > 1 && !historyTrimmed) {
            historyTrimmed = true;
            convo[0].content += '\nEarlier chat messages were omitted. Ask for clarification if they are needed.';
          }
          compacted = true;
          turn--;
          continue;
        }
        if (code === 413 && !cf && cfKey) { otherFailure = true; break; }
        if (code === 413) return {error: 'The question and retrieved legal material exceed the ' + provider + ' request limit. Please start a new chat or ask a narrower question.'};
        if (code === 429) {
          limited = true;
          var limitType = cf ? '' : ssGroqLimitType_(response);
          if (limitType) { limitTypes[limitType] = true; console.error(provider + ' ' + models[i].model + ' limit: ' + limitType); }
          var wait = ssGroqRetryAfter_(response);
          if (wait !== null) {
            retryAfter = retryAfter === null ? wait : Math.min(retryAfter, wait);
            console.error(provider + ' ' + models[i].model + ' retry-after ' + wait + ' seconds');
          }
          var pause = wait === null ? 0 : Math.max(1, wait);
          if (i === models.length - 1 && / per minute$/.test(limitType) && pause > 0 && pause <= 10 &&
              autoWaits < 2 && autoWaitSeconds + pause <= 20 && deadline - Date.now() >= (pause + 5) * 1000) {
            Utilities.sleep(pause * 1000);
            autoWaits++;
            autoWaitSeconds += pause;
            turn--;
            continue;
          }
          break;
        }
        if (code === 404 || code === 500 || code === 502 || code === 503 || code === 504) { otherFailure = true; break; }
        if (code === 401 || code === 403) return {error: provider + ' credentials or permissions were not accepted (' + code + '). Ask the administrator to check ' + (cf ? 'CF_API_TOKEN and CF_ACCOUNT_ID.' : 'GROQ_API_KEY.')};
        return {error: provider + ' service error (' + code + '). Please try again later.'};
      }
      var result = JSON.parse(response.getContentText());
      var choice = result.choices && result.choices[0], message = choice && choice.message;
      if (!message) return {error: provider + ' returned no answer. Please try again.'};
      if (message.tool_calls && message.tool_calls.length) {
        if (finalTurn) return {error: provider + ' could not complete the answer without further source searches. Please try a more specific question.'};
        if (message.tool_calls.length > 3) return {error: provider + ' requested too many source searches at once. Please try a more specific question.'};
        convo.push(message);
        for (var j = 0; j < message.tool_calls.length; j++) {
          var call = message.tool_calls[j], fn = call.function || {};
          if (!call.id || !tools.some(function (t) { return t.function.name === fn.name; })) {
            return {error: provider + ' requested an unsupported legal database tool.'};
          }
          var args;
          try { args = JSON.parse(fn.arguments || '{}'); } catch (e) {
            return {error: provider + ' returned invalid legal database tool arguments.'};
          }
          if (!args || typeof args !== 'object' || Array.isArray(args)) return {error: 'Groq returned invalid legal database tool arguments.'};
          if (fn.name === 'search_legal_db' && (typeof args.query !== 'string' || !args.query.trim())) return {error: 'Groq returned an invalid legal search query.'};
          if (fn.name === 'get_provision' && (SS_ACTS.indexOf(args.act) < 0 || typeof args.number !== 'string' || !args.number.trim())) return {error: 'Groq returned an invalid provision request.'};
          if (fn.name === 'search_govt_orders' && (!Array.isArray(args.keywords) || !args.keywords.length || !args.keywords.every(function (k) { return typeof k === 'string' && k.trim(); }))) return {error: 'Groq returned invalid Government Order search keywords.'};
          var toolResult = String(ssTool_(fn.name, args, sources, true));
          if (/^Tool error:/.test(toolResult)) return {error: 'Legal source lookup failed: ' + toolResult.slice(12)};
          if (fn.name === 'search_legal_db' || fn.name === 'get_provision') searchedDb = true;
          convo.push({role: 'tool', tool_call_id: call.id, name: fn.name, content: toolResult});
        }
        continue;
      }
      if (!searchedDb) return {error: provider + ' did not search the legal database. Please try again.'};
      if (choice.finish_reason === 'length') return {error: 'The answer was too long and got cut. Please ask a narrower question.'};
      var answer = typeof message.content === 'string' ? message.content.trim() : '';
      if (!answer) return {error: provider + ' returned no answer. Please try again.'};
      var src = ssGroqVisibleSources_(convo, sources).concat(Object.keys(web).map(function (k) { return web[k]; }));
      var shortened = convo.some(function (m) { return typeof m.content === 'string' && m.content.indexOf('...[cut]') >= 0; });
      return {answer: answer, sources: src, searchHtml: jud.html || '', model: models[i].model,
        sourceStatus: src.length && !shortened && !finalTurn ? 'verified' : 'unverified',
        sourceNote: (shortened ? 'Some source text was shortened; verify complete provisions before acting.' :
          src.length ? 'Reply includes references returned by the source database/web search.' : 'No source was returned; verify this answer before acting.') +
          (finalTurn ? ' The source-search limit was reached; verify the answer and any missing sources.' : '') +
          (historyTrimmed ? ' Earlier chat messages were omitted; repeat any important details.' : '')};
    }
    if (turn > SS_MAX_TOOL_TURNS) return {error: 'Groq could not complete the answer within the tool limit. Please try a shorter question.'};
  }
  var types = Object.keys(limitTypes);
  if (cfKey) return {error: 'Text fallback providers are unavailable, timed out or rate-limited. Please try again later.'};
  return {error: limited && !timedOut && !otherFailure ?
    'Groq has reached a ' + (types.length === 1 ? types[0] : 'request or token usage') + ' limit.' + (retryAfter !== null ? ' Please try again in at least ' + retryAfter + ' seconds.' : ' Please try again later.') :
    timedOut && !limited && !otherFailure ? 'Groq did not respond within the available time. Please try again.' :
    'Groq models are unavailable, timed out or rate-limited. Please try again later.'};
}
