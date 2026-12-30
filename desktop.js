const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbyP76tfLHwEEQFjD7PbMl5AntE7Ve2dWr5NElHurIDS_DLeUh9wAYLoDgB_sqM-dQlJ/exec";
const CACHE_KEY = "pacsDashboardDataV2";
const state = { payload: null, eod: null, snapshotScope: "district", only: "pending", div: "", q: "", bucket: "", type: "" };
const $ = id => document.getElementById(id);
function formatNumber(value) {
  return new Intl.NumberFormat("en-IN").format(Number(value) || 0);
}
function percentage(done, total) {
  return total ? Math.round(done * 1000 / total) / 10 : 0;
}
function modelRow(row) {
  if (!row || !row.v) return { ...row, reported: false, total: 0, eligible: 0, ekyc: 0, pct: null };
  const v = row.v;
  const total = v[0] + v[1];
  const eligible = v[2] + v[3];
  const ekyc = v[4] + v[5];
  return { ...row, reported: true, total, eligible, ekyc, pct: percentage(ekyc, total) };
}
function requestJsonp(api, date = "") {
  return new Promise((resolve, reject) => {
    const callback = `pacsCallback${Date.now()}_${Math.floor(Math.random() * 1e9)}`;
    const script = document.createElement("script");
    const timeout = setTimeout(() => finish(new Error("Dashboard request timed out.")), 25000);

    function finish(error, data) {
      clearTimeout(timeout);
      delete window[callback];
      script.remove();
      error ? reject(error) : resolve(data);
    }

    window[callback] = data => finish(null, data);
    script.src = `${SCRIPT_URL}?api=${encodeURIComponent(api)}&callback=${callback}${date ? `&date=${encodeURIComponent(date)}` : ""}`;
    script.onerror = () => finish(new Error("Unable to reach the dashboard service."));
    document.head.appendChild(script);
  });
}
function roundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}
function renderSnapshot() {
  const canvas = $("snapshotCanvas");
  const ctx = canvas.getContext("2d");
  const dash = state.payload.dashboard;
  const scope = state.snapshotScope;
  const scopedRows = scope === "district" ? dash.rows : dash.rows.filter(row => row.div === scope);
  const scopeData = scope === "district" ? dash.district : dash.div[scope];
  const sum = {
    ...scopeData,
    total: scopeData.v[0] + scopeData.v[1],
    eligible: scopeData.v[2] + scopeData.v[3],
    ekyc: scopeData.v[4] + scopeData.v[5]
  };
  const rows = scopedRows.map(modelRow).filter(row => row.reported).sort((a, b) => a.pct - b.pct);
  const pending = scopedRows.filter(row => !row.v).map(row => row.name.replace(/\s*(PACS|C\.A\.C\.S)\s*$/i, ""));
  const widths = [330, 330, 330];
  const values = [
    ["PACS REPORTED", `${sum.reported} / ${sum.n}`, `${percentage(sum.reported, sum.n)}% complete`, "#16a34a"],
    ["e-KYC DONE", formatNumber(sum.ekyc), `${percentage(sum.ekyc, sum.total)}% of members`, "#0ea5e9"],
    ["ELIGIBLE", formatNumber(sum.eligible), `${percentage(sum.eligible, sum.total)}% of members`, "#f59e0b"]
  ];

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#eef5f0";
  ctx.fillRect(0, 0, 1080, 1500);
  const header = ctx.createLinearGradient(0, 0, 1080, 0);
  header.addColorStop(0, "#08702f");
  header.addColorStop(1, "#16a34a");
  ctx.fillStyle = header;
  ctx.fillRect(0, 0, 1080, 230);
  ctx.fillStyle = "#ff9933"; ctx.fillRect(0, 0, 360, 9);
  ctx.fillStyle = "#fff"; ctx.fillRect(360, 0, 360, 9);
  ctx.fillStyle = "#138808"; ctx.fillRect(720, 0, 360, 9);
  ctx.fillStyle = "#eaf8ee";
  ctx.font = "700 30px Arial";
  ctx.fillText("COOPERATION DEPARTMENT • SPSR NELLORE DISTRICT", 48, 64);
  ctx.fillStyle = "#fff";
  ctx.font = "800 60px Arial";
  ctx.fillText("VOTER & e-KYC PROGRESS", 48, 132);
  ctx.fillStyle = "#fff7c2";
  ctx.font = "800 34px Arial";
  ctx.fillText(`${scope === "district" ? "DISTRICT" : `${scope.toUpperCase()} DIVISION`} • ${sum.n} PACS • AS ON ${dash.date}`, 48, 182);

  values.forEach((item, index) => {
    const x = 36 + index * 344;
    roundedRect(ctx, x, 266, widths[index], 160, 22);
    ctx.fillStyle = "#fff";
    ctx.shadowColor = "rgba(15,23,42,.12)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.fillStyle = item[3];
    ctx.font = "800 23px Arial";
    ctx.fillText(item[0], x + 24, 312);
    ctx.fillStyle = "#17261b";
    ctx.font = "800 42px Arial";
    ctx.fillText(item[1], x + 24, 365);
    ctx.fillStyle = "#5f7064";
    ctx.font = "600 23px Arial";
    ctx.fillText(item[2], x + 24, 401);
  });

  roundedRect(ctx, 36, 464, 1008, 280, 22);
  ctx.fillStyle = "#fff"; ctx.fill();
  ctx.fillStyle = "#33473b"; ctx.font = "800 28px Arial"; ctx.fillText("DIVISION-WISE PROGRESS", 64, 510);
  (scope === "district" ? ["Nellore", "Kavali"] : [scope]).forEach((name, index) => {
    const division = dash.div[name];
    const y = 570 + index * 82;
    ctx.fillStyle = "#17261b"; ctx.font = "800 32px Arial"; ctx.fillText(name, 64, y);
    ctx.fillStyle = "#65746a"; ctx.font = "600 23px Arial"; ctx.fillText(`${division.reported}/${division.n} reported`, 64, y + 32);
    const pct = percentage(division.v[4] + division.v[5], division.v[0] + division.v[1]);
    roundedRect(ctx, 300, y - 18, 650, 24, 12); ctx.fillStyle = "#e5eee8"; ctx.fill();
    roundedRect(ctx, 300, y - 18, Math.max(12, 650 * pct / 100), 24, 12); ctx.fillStyle = "#16a34a"; ctx.fill();
    ctx.fillStyle = "#17261b"; ctx.font = "800 25px Arial"; ctx.textAlign = "right"; ctx.fillText(`${pct}%`, 1018, y + 4); ctx.textAlign = "left";
  });

  roundedRect(ctx, 36, 780, 1008, 430, 22);
  ctx.fillStyle = "#fff"; ctx.fill();
  ctx.fillStyle = "#33473b"; ctx.font = "800 27px Arial"; ctx.fillText("NEEDS ATTENTION • LOWEST e-KYC %", 64, 828);
  rows.slice(0, 8).forEach((row, index) => {
    const y = 864 + index * 40;
    ctx.fillStyle = "#17261b"; ctx.font = "600 22px Arial";
    ctx.fillText(row.name.replace(/\s*(PACS|C\.A\.C\.S)\s*$/i, "").slice(0, 34), 64, y);
    roundedRect(ctx, 500, y - 18, 430, 18, 9); ctx.fillStyle = "#e5eee8"; ctx.fill();
    roundedRect(ctx, 500, y - 18, Math.max(12, 430 * row.pct / 100), 18, 9);
    ctx.fillStyle = row.pct >= 50 ? "#f59e0b" : "#e14b55"; ctx.fill();
    ctx.fillStyle = "#17261b"; ctx.font = "800 22px Arial"; ctx.textAlign = "right"; ctx.fillText(`${row.pct}%`, 1018, y - 2); ctx.textAlign = "left";
  });

  roundedRect(ctx, 36, 1248, 1008, 190, 22);
  ctx.fillStyle = "#fff"; ctx.fill();
  ctx.fillStyle = "#b42335"; ctx.font = "800 28px Arial"; ctx.fillText(`PENDING REPORTS • ${pending.length}`, 64, 1296);
  ctx.fillStyle = "#4f5f54"; ctx.font = "600 22px Arial";
  const pendingText = pending.length ? pending.slice(0, 8).join(", ") + (pending.length > 8 ? ` +${pending.length - 8} more` : "") : "All PACS have reported";
  ctx.fillText(pendingText.slice(0, 94), 64, 1340);
  ctx.fillStyle = "#33473b"; ctx.font = "700 24px Arial";
  ctx.fillText("SPSR NELLORE DISTRICT • PACS DASHBOARD", 64, 1460);
}
function snapshotText() {
  const dash = state.payload.dashboard;
const scope = state.snapshotScope;
const data = scope === "district" ? dash.district : dash.div[scope];
const total = data.v[0] + data.v[1];
const eligible = data.v[2] + data.v[3];
const ekyc = data.v[4] + data.v[5];
return `SPSR Nellore PACS Voter & e-KYC progress, ${scope === "district" ? "district" : `${scope} division`}, as on ${dash.date}: ${data.reported}/${data.n} PACS reported, e-KYC ${percentage(ekyc, total)}%, eligible ${percentage(eligible, total)}%.`;
}
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

const esc = escapeHtml, n = formatNumber;
const TARGET = 90, EOD_OK = 5;
const BUCKETS = { today: ["EOD as on date", d => d === 0], two: ["1–2 days", d => d >= 1 && d <= 2], six: ["3–6 days", d => d >= 3 && d <= 6], month: ["Over 30 days", d => d > 30] };
const inBucket = (r, key) => BUCKETS[key][1](r.cells[1]);
const bucketTiles = (d, tag) => `<div class="buckets">${Object.entries(BUCKETS).map(([key, [label]]) =>
  `<${tag} ${tag === "button" ? `type="button" data-bucket="${key}"` : ""} class="${tag === "button" && state.bucket === key ? "active" : ""}"><b>${d.rows.filter(r => inBucket(r, key)).length}</b><small>${label}</small></${tag}>`).join("")}</div>`;
const TITLES = { audit: "Audit", eod: "EOD", ekyc: "e-KYC", tickets: "Tickets" };

function showMessage(text) { $("message").textContent = text; $("message").hidden = !text; }

const table = rows => {
  const head = (rows && rows[0] || []).map(h => String(h).trim().toLowerCase());
  return (rows || []).slice(1).filter(r => r.some(v => String(v).trim()))
    .map(r => Object.fromEntries(head.map((h, i) => [h, String(r[i] ?? "").trim()])));
};
const short = name => name.replace(/\s*(PACS|C\.A\.C\.S)\s*$/i, "");

// Each topic: headline, division counts, and one row per PACS or ticket with a pending flag.
function topics() {
  const eod = state.eod || {};
  const B = table(eod.eod), T = table(eod.tickets), S = table(eod.status);
  const byErp = Object.fromEntries(B.map(r => [r["erp id"], r]));
  const ticketNote = erp => {
    const list = T.filter(t => t["erp id"] === erp);
    return list.length ? `Ticket pending (${list.length}): ${[...new Set(list.map(t => t.module))].join(", ")}` : "";
  };
  const out = {};
  const make = (key, o) => {
    const done = o.rows.filter(r => !r.pending).length;
    const rank = d => ({ Nellore: 0, Kavali: 1 })[d] ?? 2;
    const names = [...new Set(o.rows.map(r => r.div))].filter(Boolean).sort((a, b) => rank(a) - rank(b));
    out[key] = { key, done, total: o.rows.length, pct: percentage(done, o.rows.length),
      divs: names.map(d => { const list = o.rows.filter(r => r.div === d); const ok = list.filter(r => !r.pending).length; return [d, `${ok}/${list.length}`, percentage(ok, list.length)]; }), ...o };
  };

  if (S.length) {
    // Kandukur is left out; societies missing from the audit sheet (Gudur, Chillakur and Kota mandals) come from the EOD sheet.
    const listed = new Set(S.map(r => r["pacs id"]));
    const added = B.filter(r => !listed.has(r["erp id"])).map(r => ({ "pacs id": r["erp id"], pacs_name: r["pacs name"],
      division: r.division, status: r["final audit stage"], "reason for pendency": r["stage remark"] }));
    const rows = [...S, ...added].filter(r => !/kandukur/i.test(r.division)).map(r => {
      const pending = !/^completed$/i.test(r.status);
      const why = [r["reason for pendency"], ticketNote(r["pacs id"]), r["ticket no. if any"]].filter(Boolean).join(" · ");
      return { name: r.pacs_name, div: r.division, pending, cells: [r.status, why] };
    });
    make("audit", { rows, cols: ["Status", "Reason"] });
    const count = {};
    rows.filter(r => r.pending).forEach(r => count[r.cells[0]] = (count[r.cells[0]] || 0) + 1);
    out.audit.big = `${out.audit.pct}%`;
    out.audit.line = `${out.audit.done} of ${out.audit.total} complete · ${out.audit.total - out.audit.done} pending`;
    out.audit.note = Object.entries(count).map(([k, v]) => `${v} ${k}`).join(" · ");
  }

  if (B.length) {
    const rows = B.map(r => {
      const days = Number(r["days eod pending"]) || 0;
      return { name: r["pacs name"].replace(/,+$/, ""), div: r.division, pending: days > EOD_OK, order: -days,
        cells: [r["dynamic eod date"], days, r["reasons for delay in eod"] || (days > EOD_OK ? ticketNote(r["erp id"]) : "")] };
    }).sort((a, b) => a.order - b.order);
    make("eod", { rows, cols: ["EOD date", "Days", "Reason"] });
    out.eod.big = `${out.eod.pct}%`;
    out.eod.line = `${out.eod.done} of ${out.eod.total} up to date · ${out.eod.total - out.eod.done} delayed`;
    out.eod.note = `Up to date = ${EOD_OK} days or less · ${rows.filter(r => -r.order > 30).length} over 30 days`;
  }

  const dash = state.payload?.dashboard;
  if (dash) {
    const ceded = Object.fromEntries((state.payload.ekyc?.rows || []).map(r => [nameKey(r.name), r.ced ? "Ceded" : "Affiliated"]));
    const rows = dash.rows.map(modelRow).map(r => ({ name: short(r.name), div: r.div, order: r.reported ? r.pct : -1,
      pending: !r.reported || r.pct < TARGET, m: r.total, k: r.ekyc, el: r.eligible, full: r.name, type: ceded[nameKey(r.name)] || "",
      cells: r.reported ? [r.total, r.ekyc, r.total - r.ekyc, `${r.pct}%`] : ["-", "-", "-", "Not uploaded"] }))
      .sort((a, b) => a.order - b.order);
    make("ekyc", { rows, cols: ["Members", "Done", "Balance", "%"] });
    const sum = (list, key) => list.reduce((s, r) => s + r[key], 0);
    const members = sum(rows, "m"), done = sum(rows, "k");
    out.ekyc.kpis = [[members, "Members"], [done, "e-KYC done"], [members - done, "Pending"], [sum(rows, "el"), "Eligible voters"]];
    out.ekyc.pct = percentage(done, members);
    out.ekyc.big = `${out.ekyc.pct}%`;
    out.ekyc.line = `${n(done)} of ${n(members)} members · ${n(members - done)} pending`;
    out.ekyc.divs = ["Nellore", "Kavali"].map(d => { const l = rows.filter(r => r.div === d); const p = percentage(sum(l, "k"), sum(l, "m")); return [d, `${p}%`, p]; });
    out.ekyc.types = ["Affiliated", "Ceded"].map(type => {
      const l = rows.filter(r => r.type === type), m = sum(l, "m"), k = sum(l, "k");
      return { type, pct: percentage(k, m), pacs: l.length, members: m, done: k };
    }).filter(x => x.pacs);
    const notIn = rows.filter(r => r.order < 0).length;
    out.ekyc.note = `${out.ekyc.done} of ${out.ekyc.total} PACS reached ${TARGET}%${notIn ? ` · ${notIn} not uploaded` : ""}`;
  }

  if (eod.tickets) {
    const rows = T.map(t => ({ name: byErp[t["erp id"]]?.["pacs name"] || t["pacs name"], div: byErp[t["erp id"]]?.division || "",
      pending: /beyond/i.test(t["sla status"]), subject: t.subject,
      cells: [t["ticket id"], t.module, t.status, t["sla status"]] }))
      .sort((a, b) => b.pending - a.pending);
    const late = rows.filter(r => r.pending).length;
    out.tickets = { key: "tickets", rows, cols: ["Ticket", "Module", "Status", "SLA"], done: rows.length - late, total: rows.length,
      pct: percentage(late, rows.length), big: String(rows.length), line: `open tickets · ${late} beyond SLA`,
      note: `${new Set(rows.map(r => r.name)).size} PACS`,
      divs: ["Nellore", "Kavali"].map(d => { const c = rows.filter(r => r.div === d).length; return [d, c, percentage(c, rows.length)]; }) };
  }
  return out;
}

const PENDING_LABEL = { audit: "Pending", eod: "Delayed", ekyc: `Below ${TARGET}%`, tickets: "Beyond SLA" };

function cards(t) {
  return `<div class="cards">${Object.keys(TITLES).map(key => {
    const d = t[key];
    if (!d) return `<article class="card"><h2>${TITLES[key]}</h2><p class="muted">Loading…</p></article>`;
    return `<a class="card ${key} ${key === selected() ? "on" : ""}" href="#${key}"><h2>${TITLES[key]}<i>›</i></h2><strong>${d.big}</strong><p>${d.line}</p>
      <div class="meter"><i style="width:${Math.min(d.pct, 100)}%"></i></div>
      <ul>${d.divs.map(([name, v]) => `<li><span>${name}</span><b>${v}</b></li>`).join("")}</ul>${key === "eod" ? bucketTiles(d, "span") + `<h4>Least performance</h4><ul>${d.rows.slice(0, 5).map(r => `<li><span>${esc(r.name)}</span><b>${r.cells[1]} d</b></li>`).join("")}</ul>` : ""}
      ${key === "ekyc" ? `<ul class="types">${d.types.map(x => `<li><span>${x.type} (${x.pacs})</span><b>${x.pct}%</b></li>`).join("")}</ul>` : ""}
      ${key === "eod" ? "" : `<p class="muted">${esc(d.note)}</p>`}</a>`;
  }).join("")}</div>`;
}

const shown = d => d.rows.filter(r => (state.bucket ? inBucket(r, state.bucket) : state.only !== "pending" || r.pending) && (!state.div || r.div === state.div) && (!state.type || r.type === state.type) &&
  r.name.toLowerCase().includes(state.q));

function listHtml(d) {
  if (d.key === "ekyc" && state.only === "state") return stateHtml(d);
  const rows = shown(d);
  if (!rows.length) return `<p class="muted">Nothing here.</p>`;
  const extra = d.key === "tickets";
  const cell = v => `<td class="${typeof v === "number" ? "num" : ""}">${esc(typeof v === "number" ? n(v) : v)}</td>`;
  return `<table><thead><tr>${["S.No", "PACS", "Division", ...d.cols, ...(extra ? ["Subject"] : [])].map(h => `<th>${h}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td><td><b>${esc(r.name)}</b></td><td>${esc(r.div)}</td>${r.cells.map(cell).join("")}${extra ? cell(r.subject) : ""}</tr>`).join("")}</tbody></table>`;
}

const nameKey = s => s.toLowerCase().replace(/pacs|[^a-z0-9]/g, "");

// The State_eKYC sheet: dates in the first row, then PACS, A class, Associate, e-KYC done.
function stateData(d) {
  const sheet = state.eod?.state;
  if (!sheet?.length) return null;
  const ours = Object.fromEntries(d.rows.map(r => [nameKey(r.full), r]));
  const rows = sheet.slice(2).filter(r => r[0]).map(r => {
    const mine = ours[nameKey(r[0])], members = Number(r[1]) + Number(r[2]), done = Number(r[3]);
    return { name: short(r[0]), div: mine?.div || "", members, done, mine, diff: mine && mine.order >= 0 ? mine.k - done : null };
  }).sort((a, b) => Math.abs(b.diff ?? 0) - Math.abs(a.diff ?? 0));
  return { date: sheet[0][1], asOn: sheet[0][3], rows };
}

function stateHtml(d) {
  const s = stateData(d);
  if (!s) return `<p class="muted">State figures are not available from the data service yet.</p>`;
  const total = (list, f) => list.reduce((t, r) => t + f(r), 0);
  const members = total(s.rows, r => r.members), done = total(s.rows, r => r.done);
  const mine = d.kpis[1][0], mineMembers = d.kpis[0][0];
  const rows = s.rows.filter(r => (!state.div || r.div === state.div) && r.name.toLowerCase().includes(state.q));
  const num = v => `<td class="num">${v === null || v === undefined ? "-" : n(v)}</td>`;
  return `${tiles([[`${percentage(done, members)}%`, `State (${s.date})`], [`${percentage(mine, mineMembers)}%`, `District (${s.asOn})`],
    [done, "State e-KYC done"], [mine - done, "District minus State"]])}
    <table><thead><tr>${["S.No", "PACS", "Division", "State done", "District done", "Difference"].map(h => `<th>${h}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td><td><b>${esc(r.name)}</b></td><td>${esc(r.div)}</td>${num(r.done)}${num(r.diff === null ? null : r.mine.k)}${num(r.diff)}</tr>`).join("")}</tbody></table>`;
}

const tiles = list => `<div class="buckets">${list.map(([v, label]) => `<span><b>${typeof v === "number" ? n(v) : v}</b><small>${label}</small></span>`).join("")}</div>`;

const typeTiles = d => `<div class="types-row">${d.types.map(x => `<button type="button" data-type="${x.type}" class="${state.type === x.type ? "active" : ""}">
  <b>${x.type} · ${x.pct}%</b><small>${x.pacs} PACS · ${n(x.done)} of ${n(x.members)} · pending ${n(x.members - x.done)}</small><i><u style="width:${Math.min(x.pct, 100)}%"></u></i></button>`).join("")}</div>`;

function performance(d) {
  if (d.key !== "eod" && d.key !== "ekyc") return "";
  const item = (r, v) => `<li><span>${esc(r.name)} <em>${esc(r.div)}</em></span><b>${v}</b></li>`;
  const box = (title, tone, body) => `<div class="${tone}"><h3>${title}</h3>${body}</div>`;
  if (d.key === "ekyc") {
    const done = d.rows.filter(r => r.order >= 0).sort((a, b) => a.order - b.order);
    const list = l => `<ol>${l.map(r => item(r, `${r.order}%`)).join("")}</ol>`;
    return `<div class="perf">${box("Best 5", "best", list(done.slice(-5).reverse()))}${box("Least 5", "least", list(done.slice(0, 5)))}</div>`;
  }
  const best = d.rows.filter(r => r.cells[1] === 0);
  return `<div class="perf">${box(`Best: EOD as on date (${best.length})`, "best", `<p>${best.map(r => esc(r.name)).join(", ")}</p>`)}
    ${box("Least 5", "least", `<ol>${d.rows.slice(0, 5).map(r => item(r, `${r.cells[1]} days`)).join("")}</ol>`)}</div>`;
}

function planHtml() {
  const plan = state.payload?.actionPlan;
  if (!plan || plan.empty) return "";
  const sum = key => plan.rows.reduce((s, r) => s + r[key], 0);
  const balance = plan.rows.reduce((s, r) => s + Math.max(0, r.target - r.done), 0);
  return `<p class="plan">Target ${percentage(sum("target"), sum("m"))}% by 07-01-2027 · achieved <b>${percentage(sum("done"), sum("m"))}%</b> · balance <b>${n(balance)}</b></p>`;
}

function detail(d) {
  const tabs = [["pending", `${PENDING_LABEL[d.key]} (${d.rows.filter(r => r.pending).length})`], ["all", `All (${d.total})`], ...(d.key === "ekyc" ? [["state", "State vs District"]] : [])];
  return `<section class="detail"><div class="bar"><h2>${TITLES[d.key]}</h2><span><b>${d.big}</b> ${d.line}</span></div>${d.key === "ekyc" ? planHtml() : ""}${d.key === "eod" ? bucketTiles(d, "button") : ""}${d.key === "ekyc" ? tiles(d.kpis) + typeTiles(d) : ""}${performance(d)}
    <div class="controls"><div class="chips">${tabs.map(([v, l]) => `<button type="button" data-only="${v}" class="${!state.bucket && state.only === v ? "active" : ""}">${l}</button>`).join("")}</div>
    <div class="tools"><select id="div"><option value="">All divisions</option>${d.divs.map(([x]) => `<option ${state.div === x ? "selected" : ""}>${x}</option>`).join("")}</select>
    <input id="q" type="search" placeholder="Search PACS" value="${esc(state.q)}"></div></div><div id="list">${listHtml(d)}</div></section>`;
}

const REPORTS = { summary: "Daily summary", ...TITLES };
function reportsHtml() {
  return `<h2>Reports</h2><div class="reports">${Object.entries(REPORTS).map(([key, title]) => `<article class="report"><h3>${title}</h3><div>
    ${[["wa", "WhatsApp"], ["png", "Image"], ["pdf", "PDF"], ["xlsx", "Excel"]].map(([a, l]) => `<button type="button" class="${a}" data-report="${key}" data-as="${a}">${l}</button>`).join("")}</div></article>`).join("")}
    <article class="report"><h3>e-KYC poster</h3><select id="scope"><option value="district">District</option><option>Nellore</option><option>Kavali</option></select>
    <div><button type="button" class="wa" data-poster="wa">WhatsApp</button><button type="button" data-poster="png">Image</button></div></article></div>`;
}

const dateText = () => state.payload?.dashboard?.date || "";

// One report = title, summary lines and a table. Images carry only the pending rows; PDF and Excel carry all.
function report(key, all) {
  const t = topics();
  if (key === "summary") {
    const list = Object.keys(TITLES).filter(k => t[k]);
    return { title: "PACS daily summary", lines: [], head: ["Item", "Status", "Details", "Nellore", "Kavali"],
      rows: list.map(k => [TITLES[k], t[k].big, t[k].line, ...["Nellore", "Kavali"].map(d => (t[k].divs.find(x => x[0] === d) || [])[1] ?? "-")]) };
  }
  const d = t[key];
  if (!d) return null;
  const rows = d.rows.filter(r => all || r.pending);
  return { title: `${TITLES[key]} report${all ? "" : ` – ${PENDING_LABEL[key].toLowerCase()}`}`,
    lines: [`${d.big} ${d.line}`, d.divs.map(([x, v]) => `${x} ${v}`).join("   ")],
    head: ["S.No", "PACS", "Division", ...d.cols], rows: rows.map((r, i) => [i + 1, r.name, r.div, ...r.cells]) };
}

function draw(rep) {
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
  ctx.font = "22px Arial";
  const width = rep.head.map((h, i) => Math.min(520, Math.max(...[h, ...rep.rows.map(r => r[i])].map(v => ctx.measureText(String(v)).width)) + 28));
  const W = Math.max(900, width.reduce((a, b) => a + b, 0) + 40), top = 150 + rep.lines.length * 34;
  canvas.width = W; canvas.height = top + (rep.rows.length + 1) * 40 + 30;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, canvas.height);
  ctx.fillStyle = "#08702f"; ctx.fillRect(0, 0, W, 108);
  ctx.fillStyle = "#fff"; ctx.font = "bold 22px Arial"; ctx.fillText("COOPERATION DEPARTMENT, SPSR NELLORE", 20, 36);
  ctx.font = "bold 32px Arial"; ctx.fillText(`${rep.title} · ${dateText()}`, 20, 84);
  ctx.fillStyle = "#14231a"; ctx.font = "bold 24px Arial";
  rep.lines.forEach((l, i) => ctx.fillText(l, 20, 148 + i * 34));
  const scale = Math.min(1, (W - 40) / width.reduce((a, b) => a + b, 0));
  [rep.head, ...rep.rows].forEach((row, y) => {
    const at = top + y * 40;
    ctx.fillStyle = y ? (y % 2 ? "#fff" : "#f1f7f3") : "#dcece2"; ctx.fillRect(20, at, W - 40, 40);
    ctx.fillStyle = "#14231a"; ctx.font = y ? "22px Arial" : "bold 22px Arial";
    let x = 20;
    row.forEach((v, i) => { ctx.fillText(String(v), x + 12, at + 28, width[i] * scale - 16); x += width[i] * scale; });
  });
  return canvas;
}

function save(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function sendImage(canvas, name, text, share) {
  const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
  if (!share) return save(blob, name);
  const files = [new File([blob], name, { type: "image/png" })];
  if (navigator.canShare?.({ files })) {
    try { return await navigator.share({ files, text }); } catch (error) { if (error.name === "AbortError") return; }
  }
  save(blob, name);
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  showMessage("Image downloaded. Attach it in WhatsApp.");
}

const loadScript = src => new Promise((ok, no) => {
  const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s);
});

async function runReport(key, as) {
  const rep = report(key, as === "pdf" || as === "xlsx");
  if (!rep) return showMessage("Data is still loading.");
  const name = `${REPORTS[key].replace(/\s+/g, "_")}_${dateText()}`;
  if (as === "wa" || as === "png") return sendImage(draw(rep), `${name}.png`, [`PACS ${REPORTS[key]} – ${dateText()}`, ...rep.lines].join("\n"), as === "wa");
  if (as === "xlsx") {
    if (!window.XLSX) await loadScript("vendor/xlsx.full.min.js");
    const sheet = XLSX.utils.aoa_to_sheet([[`${rep.title} – ${dateText()}`], ...rep.lines.map(l => [l]), [], rep.head, ...rep.rows]);
    sheet["!cols"] = rep.head.map((h, i) => ({ wch: Math.min(60, Math.max(8, ...[h, ...rep.rows.map(r => r[i])].map(v => String(v).length + 2))) }));
    const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, "Report");
    return XLSX.writeFile(book, `${name}.xlsx`);
  }
  $("print").innerHTML = `<h3>COOPERATION DEPARTMENT, SPSR NELLORE</h3><h4>${rep.title} – ${dateText()}</h4>${rep.lines.map(l => `<p>${esc(l)}</p>`).join("")}
    <table><thead><tr>${rep.head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rep.rows.map(r => `<tr>${r.map(v => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const title = document.title; document.title = name; window.print(); document.title = title;
}

const page = () => TITLES[location.hash.slice(1)] || location.hash === "#reports" ? location.hash.slice(1) : "home";
const selected = () => TITLES[page()] ? page() : "audit";

function render() {
  const at = page(), t = topics();
  $("view").innerHTML = at === "reports" ? reportsHtml() : cards(t) + (t[selected()] ? detail(t[selected()]) : "");
  $("reportDate").textContent = dateText() ? `As on ${dateText()}` : "Latest report";
  if (dateText()) $("reportDateInput").value = dateText().split("-").reverse().join("-");
  document.querySelectorAll(".tabs a").forEach(a => a.classList.toggle("active", a.hash === (at === "reports" ? "#reports" : "#home")));
}

async function load(date = "") {
  $("refreshButton").classList.add("loading");
  let failed = false;
  // Each request shows its figures as soon as it arrives.
  await Promise.all([
    requestJsonp("dashboard", date).then(p => { state.payload = p; }),
    requestJsonp("eod").then(r => { state.eod = r.eod; })
  ].map(job => job.then(() => { if (!busy()) render(); }).catch(() => { failed = true; })));
  $("refreshButton").classList.remove("loading");
  $("connectionStatus").textContent = failed ? "Offline · saved data" : "Live data";
  $("connectionStatus").className = `status ${failed ? "offline" : "online"}`;
  showMessage(failed ? "Live data is unavailable. Showing the last saved report." : state.payload?.dashboard.note || "");
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ payload: state.payload, eod: state.eod })); } catch {}
}
const busy = () => document.activeElement?.id === "q";

function init() {
  try { Object.assign(state, JSON.parse(localStorage.getItem(CACHE_KEY)) || {}); } catch {}
  addEventListener("hashchange", () => { Object.assign(state, { only: "pending", div: "", q: "", bucket: "", type: "" }); render(); });
  $("refreshButton").addEventListener("click", () => load());
  $("reportDateInput").addEventListener("change", e => load(e.target.value.split("-").reverse().join("-")));
  $("view").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.only) { Object.assign(state, { only: b.dataset.only, bucket: "" }); render(); }
    if (b.dataset.type) { Object.assign(state, { type: state.type === b.dataset.type ? "" : b.dataset.type, only: "all" }); render(); }
    if (b.dataset.bucket) { state.bucket = state.bucket === b.dataset.bucket ? "" : b.dataset.bucket; render(); }
    if (b.dataset.report) runReport(b.dataset.report, b.dataset.as).catch(() => showMessage("Report failed. Try again."));
    if (b.dataset.poster) {
      if (!state.payload) return;
      state.snapshotScope = $("scope").value;
      renderSnapshot();
      sendImage($("snapshotCanvas"), `eKYC_${state.snapshotScope}_${dateText()}.png`, snapshotText(), b.dataset.poster === "wa");
    }
  });
  $("view").addEventListener("input", e => {
    if (e.target.id !== "q" && e.target.id !== "div") return;
    state[e.target.id] = e.target.id === "q" ? e.target.value.trim().toLowerCase() : e.target.value;
    $("list").innerHTML = listHtml(topics()[selected()]);
  });
  render();
  load();
  setInterval(() => { if (!document.hidden && navigator.onLine) load(); }, 15 * 60 * 1000);
}

// Inside the Google Site, which already has its own header and menus.
if (new URLSearchParams(location.search).has("embed")) document.body.classList.add("embed");
addEventListener("scroll", () => { $("top").hidden = scrollY < 300; });
$("top").addEventListener("click", () => { scrollTo({ top: 0, behavior: "smooth" }); $("list")?.scrollTo({ top: 0 }); });
init();

document.querySelectorAll('header img').forEach(img => {
  img.tabIndex = 0;
  img.title = 'Home';
  img.setAttribute('role', 'link');
  img.onclick = () => location.href = 'https://connectcoops.sivapnlr80.workers.dev/';
  img.onkeydown = e => { if (e.key === 'Enter') img.onclick(); };
});
