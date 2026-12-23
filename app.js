const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbyP76tfLHwEEQFjD7PbMl5AntE7Ve2dWr5NElHurIDS_DLeUh9wAYLoDgB_sqM-dQlJ/exec";
const CACHE_KEY = "pacsDashboardDataV1";
const state = { payload: null, eod: null, filter: "all", sort: "low", query: "", listMode: "performance",
  eodBucket: "all", snapshotScope: "district", installPrompt: null };
const $ = id => document.getElementById(id);
const NOTIFICATION_KEY = "pacsNotificationEnabledV1";
const DESKTOP_INSTALL_KEY = "pacsDesktopInstallV1";
const FULL_SITE_URL = "https://sites.google.com/view/spsrnellore-dailyprogress/home";
let notificationTimer = null;

const installParams = new URLSearchParams(window.location.search);
if (installParams.get("desktop") === "1") {
  localStorage.setItem(DESKTOP_INSTALL_KEY, "1");
}

if (window.matchMedia("(display-mode: standalone)").matches &&
    window.matchMedia("(min-width: 800px)").matches &&
    localStorage.getItem(DESKTOP_INSTALL_KEY) === "1") {
  window.location.replace(FULL_SITE_URL);
}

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

function showMessage(text, isError = false) {
  const message = $("message");
  message.textContent = text;
  message.hidden = !text;
  message.style.color = isError ? "#a11d2b" : "";
  message.style.background = isError ? "#fff0f2" : "";
}

function setConnection(online) {
  const status = $("connectionStatus");
  status.textContent = online ? "Live data" : "Offline · saved data";
  status.className = `status ${online ? "online" : "offline"}`;
}

function requestDashboard(date = "") {
  return requestJsonp("dashboard", date);
}

function requestJsonp(api, date = "") {
  return new Promise((resolve, reject) => {
    const callback = `pacsCallback${Date.now()}`;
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

function savePayload(payload) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(payload)); } catch (error) {
    console.warn("Could not cache dashboard data.", error);
  }
}

function readSavedPayload() {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch (error) { return null; }
}

async function loadEodData(force = false) {
  if (state.eod && !force) return state.eod;
  const response = await requestJsonp("eod");
  state.eod = { ...response.eod, updatedAt: response.updatedAt };
  return state.eod;
}

async function loadDashboard(date = "", quiet = false) {
  $("refreshButton").classList.add("loading");
  if (!quiet) showMessage("");
  try {
    const payload = await requestDashboard(date);
    state.payload = payload;
    savePayload(payload);
    setConnection(true);
    render();
    scheduleDailyNotification();
  } catch (error) {
    const saved = state.payload || readSavedPayload();
    if (!saved) throw error;
    state.payload = saved;
    setConnection(false);
    showMessage("Live data is unavailable. Showing the last saved report.");
    render();
  } finally {
    $("refreshButton").classList.remove("loading");
  }
}

function totals() {
  const dash = state.payload.dashboard;
  const total = dash.district.v[0] + dash.district.v[1];
  const eligible = dash.district.v[2] + dash.district.v[3];
  const ekyc = dash.district.v[4] + dash.district.v[5];
  return { ...dash.district, total, eligible, ekyc };
}

function renderSummary() {
  const dash = state.payload.dashboard;
  const sum = totals();
  const ekycPct = percentage(sum.ekyc, sum.total);
  $("reportDate").textContent = `As on ${dash.date}`;
  const [day, month, year] = dash.date.split("-");
  $("reportDateInput").value = `${year}-${month}-${day}`;
  $("ekycValue").textContent = `${ekycPct}%`;
  $("ekycDetail").textContent = `${formatNumber(sum.ekyc)} of ${formatNumber(sum.total)}`;
  $("ekycMeter").style.width = `${Math.min(ekycPct, 100)}%`;
  $("pendingValue").textContent = sum.n - sum.reported;
  $("pendingDetail").textContent = `${dash.div.Nellore.n - dash.div.Nellore.reported} Nellore · ${dash.div.Kavali.n - dash.div.Kavali.reported} Kavali`;
  $("ekycReportedKpi").textContent = `${sum.reported} / ${sum.n}`;
  $("ekycReportedDetail").innerHTML = `<b>${percentage(sum.reported, sum.n)}%</b> reported`;
  $("ekycDoneKpi").textContent = formatNumber(sum.ekyc);
  $("ekycDoneDetail").innerHTML = `<b>${ekycPct}%</b> of members`;
  $("eligibleKpi").textContent = formatNumber(sum.eligible);
  $("eligibleDetail").innerHTML = `<b>${percentage(sum.eligible, sum.total)}%</b> of members`;
  $("pendingEkycKpi").textContent = formatNumber(sum.total - sum.ekyc);
  $("pendingEkycDetail").innerHTML = `<b>${percentage(sum.total - sum.ekyc, sum.total)}%</b> pending`;
}

function renderPendingInline() {
  const list = $("pendingInlineList");
  const pending = state.payload.dashboard.rows.filter(row => !row.v)
    .sort((a, b) => a.div.localeCompare(b.div) || a.name.localeCompare(b.name));
  $("pendingInlineTitle").textContent = `${pending.length} pending PACS`;
  list.innerHTML = "";
  let previous = "";
  pending.forEach(row => {
    if (row.div !== previous) {
      const count = pending.filter(item => item.div === row.div).length;
      list.insertAdjacentHTML("beforeend",
        `<div class="division-heading"><span>${escapeHtml(row.div)} Division</span><b>${count} pending</b></div>`);
      previous = row.div;
    }
    list.insertAdjacentHTML("beforeend",
      `<article class="pacs-card name-only"><h3>${escapeHtml(row.name)}</h3></article>`);
  });
}

function renderDivisionComparison() {
  const divisions = state.payload.dashboard.div;
  $("divisionComparison").innerHTML = ["Nellore", "Kavali"].map(name => {
    const division = divisions[name];
    const total = division.v[0] + division.v[1];
    const eligible = division.v[2] + division.v[3];
    const ekyc = division.v[4] + division.v[5];
    const ineligible = division.v.slice(6, 14).reduce((sum, value) => sum + value, 0);
    const pending = Math.max(0, total - ekyc);
    const metrics = [
      ["eligible", "Eligible Voters", eligible, percentage(eligible, total)],
      ["ineligible", "In-Eligible Voters", ineligible, percentage(ineligible, total)],
      ["ekyc", "eKYC Done", ekyc, percentage(ekyc, total)],
      ["pending", "Pending eKYC", pending, percentage(pending, total)]
    ];
    return `<article class="division-compare-card">
      <div class="division-compare-title"><span>${name}</span><small>${division.reported}/${division.n} PACS reported</small></div>
      ${metrics.map(metric => `<div class="division-metric ${metric[0]}">
        <span>${metric[1]}</span><i><b style="width:${Math.min(metric[3], 100)}%"></b></i><strong>${formatNumber(metric[2])}</strong>
      </div>`).join("")}
    </article>`;
  }).join("");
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

function dailyNotificationText() {
  const dash = state.payload.dashboard;
  const nellorePending = dash.div.Nellore.n - dash.div.Nellore.reported;
  const kavaliPending = dash.div.Kavali.n - dash.div.Kavali.reported;
  if (dash.district.reported === dash.district.n) {
    return "eKYC format uploaded successfully. You can check progress.";
  }
  return `Nellore: ${dash.div.Nellore.reported}/${dash.div.Nellore.n} uploaded, ${nellorePending} pending. Kavali: ${dash.div.Kavali.reported}/${dash.div.Kavali.n} uploaded, ${kavaliPending} pending.`;
}

async function showDailyNotification() {
  if (!("Notification" in window) || Notification.permission !== "granted" || !state.payload) return;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const sentKey = `pacsNotificationSent:${today}`;
  if (localStorage.getItem(sentKey)) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    await registration.showNotification("SPSR Nellore PACS progress", {
      body: dailyNotificationText(),
      icon: "icons/icon-192.png",
      badge: "icons/icon-192.png",
      tag: "pacs-daily-progress",
      data: { url: "./" }
    });
    localStorage.setItem(sentKey, "1");
  } catch (error) {
    showMessage(`Notification could not be shown: ${error.message}`, true);
  }
}

function scheduleDailyNotification() {
  clearTimeout(notificationTimer);
  if (!("Notification" in window) || Notification.permission !== "granted" ||
      localStorage.getItem(NOTIFICATION_KEY) !== "1") return;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
  }).formatToParts(new Date());
  const value = type => Number(parts.find(part => part.type === type).value);
  const current = Date.UTC(value("year"), value("month") - 1, value("day"), value("hour"), value("minute"), value("second"));
  let target = Date.UTC(value("year"), value("month") - 1, value("day"), 18, 30, 0);
  if (target <= current) target += 86400000;
  notificationTimer = setTimeout(async () => {
    await loadDashboard().catch(() => {});
    await showDailyNotification();
    scheduleDailyNotification();
  }, Math.max(1000, target - current));
}

function updateNotificationButton() {
  const enabled = "Notification" in window && Notification.permission === "granted" &&
    localStorage.getItem(NOTIFICATION_KEY) === "1";
  $("notificationButton").textContent = enabled
    ? "🔔 Daily 6:30 PM notification enabled"
    : "🔔 Enable 6:30 PM daily notification";
  $("notificationButton").classList.toggle("enabled", enabled);
}

function trackNavigationViewport() {
  const nav = document.querySelector(".bottom-nav");
  const viewport = window.visualViewport;
  if (!viewport || !nav) return;
  const update = () => {
    nav.classList.add("zoom-tracked");
    nav.style.left = `${viewport.offsetLeft}px`;
    nav.style.top = `${viewport.offsetTop + viewport.height}px`;
    nav.style.width = `${viewport.width}px`;
    nav.style.transform = "translateY(-100%)";
    document.body.style.setProperty("--nav-height", `${nav.offsetHeight}px`);
  };
  viewport.addEventListener("resize", update);
  viewport.addEventListener("scroll", update);
  update();
}

async function enableBackgroundCapability() {
  let background = "running";
  try {
    if (navigator.storage && navigator.storage.persist) {
      await navigator.storage.persist();
    }
    const registration = await navigator.serviceWorker.ready;
    if ("periodicSync" in registration) {
      await registration.periodicSync.register("pacs-daily-progress", {
        minInterval: 12 * 60 * 60 * 1000
      });
      background = "supported";
    }
  } catch (error) {
    console.warn("Background sync is unavailable:", error);
  }
  return background;
}

function snapshotBlob() {
  renderSnapshot();
  return new Promise(resolve => $("snapshotCanvas").toBlob(resolve, "image/png"));
}

function renderTrend() {
  const trend = state.payload.dashboard.trend.slice(-8);
  if (!trend.length) {
    $("trendChart").innerHTML = '<p class="empty">No trend data available.</p>';
    return;
  }
  const points = trend.map(item => percentage(item.L, item.F));
  const minimum = Math.max(0, Math.min(...points) - 10);
  const maximum = Math.min(100, Math.max(...points) + 4);
  $("trendChart").innerHTML = trend.map((item, index) => {
    const height = 18 + ((points[index] - minimum) / Math.max(1, maximum - minimum)) * 82;
    return `<div class="trend-day"><em>${points[index]}%</em><i style="height:${height}%"></i><b>${item.d}</b></div>`;
  }).join("");
  const previous = trend.length > 1 ? points[points.length - 2] : points[0];
  const change = Math.round((points[points.length - 1] - previous) * 10) / 10;
  $("trendChange").textContent = `${change > 0 ? "+" : ""}${change}%`;
}

function filteredRows() {
  let rows = state.payload.dashboard.rows.map(modelRow);
  if (state.filter === "pending") rows = rows.filter(row => !row.reported);
  else if (state.filter !== "all") rows = rows.filter(row => row.div === state.filter);
  if (state.query) rows = rows.filter(row => row.name.toLowerCase().includes(state.query));
  return rows.sort((a, b) => {
    if (state.filter === "pending") {
      const divisionOrder = a.div.localeCompare(b.div);
      if (divisionOrder) return divisionOrder;
      return a.name.localeCompare(b.name);
    }
    if (state.sort === "name") return a.name.localeCompare(b.name);
    const av = a.pct === null ? -1 : a.pct;
    const bv = b.pct === null ? -1 : b.pct;
    return state.sort === "high" ? bv - av || a.name.localeCompare(b.name) : av - bv || a.name.localeCompare(b.name);
  });
}

function renderPacs() {
  const rows = filteredRows();
  const list = $("pacsList");
  const template = $("pacsTemplate");
  list.textContent = "";
  list.classList.toggle("pacs-wise", state.listMode === "pacs");
  $("listTitle").textContent = state.listMode === "pacs" ? `PACS-wise list (${rows.length})` :
    state.filter === "pending" ? `Pending performance (${rows.length})` :
    state.filter === "all" ? `PACS performance (${rows.length})` : `${state.filter} performance (${rows.length})`;

  if (!rows.length) {
    list.innerHTML = '<p class="empty">No PACS match this filter.</p>';
    return;
  }
  let previousDivision = "";
  rows.forEach(row => {
    if (state.filter === "pending" && row.div !== previousDivision) {
      const heading = document.createElement("div");
      heading.className = "division-heading";
      const divisionTotal = rows.filter(item => item.div === row.div).length;
      heading.innerHTML = `<span>${escapeHtml(row.div)} Division</span><b>${divisionTotal} pending PACS</b>`;
      list.appendChild(heading);
      previousDivision = row.div;
    }
    const card = template.content.firstElementChild.cloneNode(true);
    card.classList.toggle("pending", !row.reported);
    card.querySelector("h3").textContent = row.name;
    card.querySelector(".division").textContent = row.div;
    card.querySelector(".percent").textContent = row.reported ? `${row.pct}%` : "PENDING";
    card.querySelector(".pacs-meter i").style.width = `${row.pct || 0}%`;
    card.querySelector(".pacs-meter i").style.background = row.pct >= 80 ? "#16a34a" : row.pct >= 50 ? "#f59e0b" : "#e14b55";
    const stats = card.querySelectorAll(".pacs-stats span");
    stats[0].innerHTML = `<b>${formatNumber(row.total)}</b> members`;
    stats[1].innerHTML = `<b>${formatNumber(row.eligible)}</b> eligible`;
    stats[2].innerHTML = `<b>${formatNumber(row.ekyc)}</b> e-KYC`;
    if (state.filter === "pending") {
      card.classList.add("name-only");
      card.querySelector(".division").remove();
      card.querySelector(".percent").remove();
      card.querySelector(".pacs-meter").remove();
      card.querySelector(".pacs-stats").remove();
    }
    list.appendChild(card);
  });
}

// ---------- Action Plan & Achievement (targets fixed by the plan; e-KYC done comes from the daily progress) ----------
const apView = { div: "All", type: "All" };
function renderActionPlan() {
  const plan = state.payload.actionPlan;
  const panel = $("actionPlanPanel");
  const tile = $("apCard");
  const onDashboard = $("pacsSection").hidden && $("operationsSection").hidden;
  if (!plan || plan.empty) { panel.hidden = true; tile.hidden = true; return; }
  tile.hidden = !onDashboard;
  panel.hidden = !onDashboard || tile.getAttribute("aria-expanded") !== "true";
  const share = list => percentage(list.reduce((t, r) => t + r.done, 0), list.reduce((t, r) => t + r.m, 0));
  const goalShare = list => percentage(list.reduce((t, r) => t + r.target, 0), list.reduce((t, r) => t + r.m, 0));
  const short = plan.rows.reduce((t, r) => t + Math.max(0, r.target - r.done), 0);
  $("apCardValue").textContent = `${share(plan.rows)}%`;
  $("apCardDetail").textContent = `target ${goalShare(plan.rows)}% · balance ${formatNumber(short)}`;
  const rows = plan.rows.filter(r => (apView.div === "All" || r.div === apView.div) &&
    (apView.type === "All" || (apView.type === "Ceded") === r.ced));
  const sum = rows.reduce((t, r) => {
    t.m += r.m; t.target += r.target; t.done += r.done; t.comp += r.target > r.base ? Math.min(r.done, r.target) - r.base : 0;
    t.bal += Math.max(0, r.target - r.done); t.due += r.base + Math.round((r.target - r.base) * plan.elapsed / plan.days);
    return t;
  }, { m: 0, target: 0, done: 0, comp: 0, bal: 0, due: 0 });
  const achieved = r => percentage(r.done, r.m);
  const gap = sum.done - sum.due;
  const dayIndex = plan.hist && plan.hist.length ? plan.hist[plan.hist.length - 1].k : 0;
  const step = (r, k) => r.base + Math.round((r.target - r.base) * k / plan.days);
  const dayTarget = rows.reduce((t, r) => t + step(r, dayIndex || 1) - step(r, (dayIndex || 1) - 1), 0);
  const dayDone = rows.reduce((t, r) => { const h = r.h || []; return h.length ? t + h[h.length - 1] - (h.length > 1 ? h[h.length - 2] : r.base) : t; }, 0);
  const card = (tone, label, value, detail, meter) => `<article class="summary-card ${tone}"><span>${label}</span><strong>${value}</strong><small>${detail}</small>` +
    (meter === undefined ? "" : `<div class="meter"><i style="width:${Math.max(0, Math.min(100, meter))}%"></i></div>`) + "</article>";
  $("apAsOn").textContent = `As on ${plan.date} · baseline 21-12-2026`;
  $("apKpis").innerHTML =
    card("blue", "Target (e-KYC)", formatNumber(sum.target), `${goalShare(rows)}% of ${formatNumber(sum.m)} members`) +
    card("green", "e-KYC done", formatNumber(sum.done), `done since 21-12: ${formatNumber(sum.comp)}`) +
    card("amber", "Achievement", `${share(rows)}%`, `target ${goalShare(rows)}%`, share(rows)) +
    card("blue", "Daily target", formatNumber(dayTarget), plan.hist && plan.hist.length && dayIndex ? `for ${plan.date}` : "plan starts 23-12") +
    card("green", `Achieved on ${plan.date.slice(0, 5)}`, formatNumber(dayDone), dayIndex && dayTarget ? `${percentage(dayDone, dayTarget)}% of daily target` : "before the plan start") +
    card("red", "Balance to target", formatNumber(sum.bal), plan.elapsed ? (gap >= 0 ? `ahead of due by ${formatNumber(gap)}` : `short of due by ${formatNumber(-gap)}`) : "plan starts 23-12");
  const least = rows.filter(r => r.done < r.target)
    .sort((a, b) => achieved(a) - achieved(b) || (b.target - b.done) - (a.target - a.done))
    .slice(0, 5);
  $("apLeast").innerHTML = least.length ? least.map(r => {
    const p = achieved(r);
    return `<li><div><b>${escapeHtml(r.name)}</b><small>${escapeHtml(r.div)} · ${r.ced ? "Ceded" : "Affiliated"} · balance ${formatNumber(r.target - r.done)}</small>` +
      `<div class="meter"><i style="width:${Math.max(0, Math.min(100, p))}%"></i></div></div><strong>${p}%</strong></li>`;
  }).join("") : "<li>All PACS in this view have reached the target.</li>";
}

function render() {
  if (!state.payload || !state.payload.dashboard) return;
  renderSummary();
  renderActionPlan();
  renderDivisionComparison();
  renderPendingInline();
  renderSnapshot();
  renderDashboardOperationsKpis();
  renderPacs();
  if (state.payload.dashboard.note) showMessage(state.payload.dashboard.note);
}

function chooseFilter(filter) {
  state.filter = filter;
  state.listMode = "performance";
  document.querySelectorAll(".filter").forEach(button => button.classList.toggle("active", button.dataset.filter === filter));
  renderPacs();
}

function showScreen(screen) {
  document.querySelectorAll(".dashboard-only").forEach(element => {
    if (element.id !== "pendingInline") element.hidden = screen !== "dashboard";
  });
  if (screen !== "dashboard") $("pendingInline").hidden = true;
  $("pacsSection").hidden = screen !== "ekyc";
  $("operationsSection").hidden = screen !== "eod" && screen !== "tickets";
  if (screen !== "dashboard") $("actionPlanPanel").hidden = true;
  if (state.payload) renderActionPlan();
}

async function renderDashboardOperationsKpis() {
  try {
    const data = await loadEodData();
    const rows = data.eod || [];
    const header = rows[0] || [];
    const body = rows.slice(1).filter(row => row.some(value => String(value ?? "").trim()));
    const index = pattern => header.findIndex(value => pattern.test(String(value)));
    const daysIndex = index(/days\s+eod\s+pending/i);
    const auditIndex = index(/final\s+audit\s+stage/i);
    const tickets = (data.tickets || []).slice(1).filter(row => row.some(value => String(value ?? "").trim())).length;
    const ticketHeader = (data.tickets || [])[0] || [];
    const ticketPacsIndex = ticketHeader.findIndex(value => /^pacs\s*name$/i.test(String(value).trim()));
    const ticketPacsCount = ticketPacsIndex < 0 ? 0 : new Set(
      (data.tickets || []).slice(1)
        .map(row => String(row[ticketPacsIndex] || "").trim().toLowerCase())
        .filter(Boolean)
    ).size;
    const knownDays = body.filter(row => Number.isFinite(Number(String(row[daysIndex] ?? "").replace(/,/g, ""))));
    const upToDate = knownDays.filter(row => Number(String(row[daysIndex]).replace(/,/g, "")) === 0).length;
    const auditDone = auditIndex < 0 ? 0 : body.filter(row =>
      /complete|completed|done|final audit done/i.test(String(row[auditIndex] || ""))).length;
    $("eodDashboardValue").textContent = `${upToDate} / ${knownDays.length}`;
    $("eodDashboardDetail").innerHTML = `<b>${percentage(upToDate, knownDays.length)}%</b> up to date`;
    $("eodDashboardMeter").style.width = `${percentage(upToDate, knownDays.length)}%`;
    $("auditDashboardValue").textContent = auditDone;
    $("auditDashboardDetail").textContent = "Out of 72 ePACS";
    $("auditDashboardMeter").style.width = `${percentage(auditDone, body.length)}%`;
    $("ticketsDashboardValue").textContent = tickets;
    $("ticketsDashboardDetail").textContent = `Tickets — PACS: ${ticketPacsCount}`;
    $("ticketsDashboardMeter").style.width = "100%";
  } catch (error) {
    $("eodDashboardValue").textContent = "—";
    $("auditDashboardValue").textContent = "—";
  }
}

function renderOperations(type) {
  const table = $("operationsTable");
  const title = type === "eod" ? "EOD data" : "Tickets data";
  $("operationsTitle").textContent = title;
  $("operationsStatus").textContent = "Loading data…";
  $("eodKpis").hidden = type !== "eod";
  table.innerHTML = "";
  return loadEodData().then(data => {
    let rows = (type === "eod" ? data.eod : data.tickets) || [];
    if (type === "eod") {
      rows = eodBucketRows(rows);
    } else {
      rows = ticketRows(rows);
    }
    const nonEmpty = rows.filter(row => row.some(value => String(value ?? "").trim()));
    if (!nonEmpty.length) {
      $("operationsStatus").textContent = `No ${title.toLowerCase()} available.`;
      return;
    }
    const header = nonEmpty[0];
    const body = nonEmpty.slice(1);
    $("operationsStatus").textContent = `${body.length} ${type === "eod" ? "PACS" : "records"} • Updated ${new Date(data.updatedAt || Date.now()).toLocaleString("en-IN")}`;
    table.innerHTML = `<thead><tr>${header.map(value => `<th>${escapeHtml(value)}</th>`).join("")}</tr></thead>` +
      `<tbody>${body.map((row, rowIndex) => `<tr${type === "tickets" ? ` class="ticket-row" data-row="${rowIndex}" tabindex="0"` : ""}>${header.map((_, index) => {
        const value = row[index] ?? "";
        const numeric = /^-?\d[\d,]*(\.\d+)?%?$/.test(String(value).trim());
        return `<td class="${numeric ? "numeric" : ""}">${escapeHtml(value)}</td>`;
      }).join("")}</tr>${type === "tickets" ? `<tr class="ticket-subject" id="ticket-subject-${rowIndex}" hidden><td colspan="${header.length}">${escapeHtml(row.subject || "")}</td></tr>` : ""}`).join("")}</tbody>`;
    table.querySelectorAll("th").forEach(cell => {
      cell.style.width = `${100 / Math.max(1, header.length)}%`;
    });
    if (type === "tickets") {
      const toggleTicket = row => {
        const subject = $(`ticket-subject-${row.dataset.row}`);
        subject.hidden = !subject.hidden;
        row.classList.toggle("open", !subject.hidden);
      };
      table.querySelectorAll(".ticket-row").forEach(row => {
        row.addEventListener("click", () => toggleTicket(row));
        row.addEventListener("keydown", event => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            toggleTicket(row);
          }
        });
      });
    }
  }).catch(error => {
    $("operationsStatus").textContent = `Unable to load ${title.toLowerCase()}: ${error.message}`;
  });
}

function ticketRows(rows) {
  if (!rows.length) return rows;
  const header = rows[0];
  const column = pattern => header.findIndex(value => pattern.test(String(value).trim()));
  const ticket = column(/^ticket\s*id$/i);
  const pacs = column(/^pacs\s*name$/i);
  const moduleIndex = column(/^module$/i);
  const status = column(/^status$/i);
  const subject = column(/^subject$/i);
  if ([ticket, pacs, moduleIndex, status, subject].some(index => index < 0)) return rows;
  return [["Ticket ID", "PACS Name", "Module", "Status"], ...rows.slice(1)
    .filter(row => String(row[ticket] || "").trim())
    .map(row => Object.assign([row[ticket], row[pacs], row[moduleIndex], row[status]], { subject: row[subject] }))];
}

function eodBucketFor(days) {
  if (days === 0) return "current";
  if (days >= 1 && days <= 5) return "1-5";
  if (days >= 6 && days <= 10) return "6-10";
  return days > 30 ? "30+" : "invalid";
}

function eodBucketRows(rows) {
  if (!rows.length) return rows;
  const header = rows[0];
  const nameIndex = header.findIndex(value => /^(pacs|pacs name|society|society name)$/i.test(String(value).trim()));
  const dateIndex = header.findIndex(value => /dynamic\s+eod\s+date/i.test(String(value)));
  const daysIndex = header.findIndex(value => /days\s+eod\s+pending/i.test(String(value)));
  if (nameIndex < 0 || dateIndex < 0 || daysIndex < 0) return rows;
  const body = rows.slice(1).filter(row => String(row[nameIndex] || "").trim() && !/^total\b/i.test(String(row[nameIndex])));
  const counts = { current: 0, "1-5": 0, "6-10": 0, "30+": 0 };
  body.forEach(row => {
    const days = Number(String(row[daysIndex] ?? "").replace(/,/g, ""));
    const bucket = eodBucketFor(days);
    if (counts[bucket] !== undefined) counts[bucket]++;
  });
  $("eodCurrent").textContent = counts.current;
  $("eodOneFive").textContent = counts["1-5"];
  $("eodSixThirty").textContent = counts["6-10"];
  $("eodOverThirty").textContent = counts["30+"];
  document.querySelectorAll("#eodKpis button").forEach(button =>
    button.classList.toggle("active", button.dataset.bucket === state.eodBucket));
  const filtered = state.eodBucket === "all" ? body : body.filter(row => {
    const days = Number(String(row[daysIndex] ?? "").replace(/,/g, ""));
    return eodBucketFor(days) === state.eodBucket;
  });
  return [["PACS Name", "Dynamic EOD Date", "Days EOD Pending"],
    ...filtered.map(row => [row[nameIndex], row[dateIndex], row[daysIndex]])];
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function init() {
  const todayButton = $("refreshButton");
  todayButton.addEventListener("click", () => loadDashboard().catch(error => showMessage(error.message, true)));
  $("reportDateInput").addEventListener("change", event => {
    const [year, month, day] = event.target.value.split("-");
    if (year) loadDashboard(`${day}-${month}-${year}`).catch(error => showMessage(error.message, true));
  });
  $("searchInput").addEventListener("input", event => {
    state.query = event.target.value.trim().toLowerCase();
    renderPacs();
  });
  $("sortSelect").addEventListener("change", event => {
    state.sort = event.target.value;
    renderPacs();
  });
  document.querySelectorAll(".filter").forEach(button => button.addEventListener("click", () => chooseFilter(button.dataset.filter)));
  $("pendingLink").addEventListener("click", () => {
    renderPendingInline();
    $("pendingInline").hidden = !$("pendingInline").hidden;
    $("pendingLink").setAttribute("aria-expanded", String(!$("pendingInline").hidden));
    if (!$("pendingInline").hidden) $("pendingInline").scrollIntoView({ behavior: "smooth" });
  });
  $("pendingClose").addEventListener("click", () => {
    $("pendingInline").hidden = true;
    $("pendingLink").setAttribute("aria-expanded", "false");
  });
  $("notificationButton").addEventListener("click", async () => {
    if (!("Notification" in window)) {
      showMessage("This browser does not support notifications.", true);
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission === "granted") {
      localStorage.setItem(NOTIFICATION_KEY, "1");
      updateNotificationButton();
      scheduleDailyNotification();
      const background = await enableBackgroundCapability();
      if (state.installPrompt) {
        try {
          if (window.matchMedia("(min-width: 800px)").matches) {
            localStorage.setItem(DESKTOP_INSTALL_KEY, "1");
          } else {
            localStorage.removeItem(DESKTOP_INSTALL_KEY);
          }
          state.installPrompt.prompt();
          const choice = await state.installPrompt.userChoice;
          if (choice.outcome === "accepted") {
            state.installPrompt = null;
            $("installButton").hidden = true;
            showMessage("Installed. Notification and supported background syncing are enabled.");
          } else {
            showMessage("Notification enabled, but installation was cancelled. Press the button again to install.");
          }
        } catch (error) {
          showMessage(`Notification enabled. Use the + button to finish installation. (${error.message})`);
        }
      } else {
        showMessage(background === "supported"
          ? "Notification and background syncing enabled. App is ready; use Add to Home Screen if installation is not automatic."
          : "Notification enabled. Use Add to Home Screen to install; keep the app running for the exact 6:30 PM alert.");
      }
    } else {
      localStorage.removeItem(NOTIFICATION_KEY);
      updateNotificationButton();
      showMessage("Notification permission was not granted.", true);
    }
  });
  $("snapshotDownload").addEventListener("click", async () => {
    const blob = await snapshotBlob();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `PACS_snapshot_${state.snapshotScope}_${state.payload.dashboard.date}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    $("snapshotMessage").textContent = "Image downloaded.";
  });
  $("snapshotShare").addEventListener("click", async () => {
    const blob = await snapshotBlob();
    const file = new File([blob], `PACS_snapshot_${state.snapshotScope}_${state.payload.dashboard.date}.png`, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], text: snapshotText() });
      return;
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(snapshotText())}`, "_blank", "noopener");
    $("snapshotMessage").textContent = "WhatsApp opened. Download the image to attach it.";
  });
  document.querySelectorAll(".snapshot-scope button").forEach(button => button.addEventListener("click", () => {
    state.snapshotScope = button.dataset.scope;
    document.querySelectorAll(".snapshot-scope button").forEach(item =>
      item.classList.toggle("active", item.dataset.scope === state.snapshotScope));
    renderSnapshot();
  }));
  $("operationsRefresh").addEventListener("click", async () => {
    await loadEodData(true);
    renderOperations($("operationsTitle").textContent === "EOD data" ? "eod" : "tickets");
  });
  document.querySelectorAll("#eodKpis button").forEach(button => button.addEventListener("click", () => {
    state.eodBucket = state.eodBucket === button.dataset.bucket ? "all" : button.dataset.bucket;
    renderOperations("eod");
  }));
  const activateCard = card => {
    if (card.dataset.action === "audit") {
      showMessage("Audit completion is included from the EOD/PACS audit source.");
    } else if (card.dataset.action === "ekyc") {
      chooseFilter("all");
      state.sort = "high";
      $("sortSelect").value = "high";
      renderPacs();
      showScreen("ekyc");
      document.querySelector('[data-nav="ekyc"]').click();
    } else if (card.dataset.action === "eod") {
      document.querySelector('[data-nav="eod"]').click();
    } else if (card.dataset.action === "tickets") {
      document.querySelector('[data-nav="tickets"]').click();
    }
  };
  document.querySelectorAll(".summary-card[data-action]").forEach(card => {
    card.addEventListener("click", event => {
      if (event.target.closest("a")) return;
      activateCard(card);
    });
    card.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activateCard(card);
      }
    });
  });
  document.querySelectorAll("[data-nav]").forEach(button => button.addEventListener("click", () => {
    document.querySelectorAll("[data-nav]").forEach(item => {
      item.classList.remove("active");
      item.removeAttribute("aria-current");
    });
    button.classList.add("active");
    button.setAttribute("aria-current", "page");
    if (button.dataset.nav === "top") {
      showScreen("dashboard");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    if (button.dataset.nav === "ekyc") {
      chooseFilter("all");
      showScreen("ekyc");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    if (button.dataset.nav === "eod" || button.dataset.nav === "tickets") {
      showScreen(button.dataset.nav);
      if (button.dataset.nav === "eod") state.eodBucket = "all";
      renderOperations(button.dataset.nav);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }));

  window.addEventListener("online", () => loadDashboard("", true));
  window.addEventListener("offline", () => setConnection(false));
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    state.installPrompt = event;
    $("installButton").hidden = false;
  });
  $("installButton").addEventListener("click", async () => {
    if (!state.installPrompt) return;
    if (window.matchMedia("(min-width: 800px)").matches) {
      localStorage.setItem(DESKTOP_INSTALL_KEY, "1");
    } else {
      localStorage.removeItem(DESKTOP_INSTALL_KEY);
    }
    state.installPrompt.prompt();
    const choice = await state.installPrompt.userChoice;
    if (choice.outcome === "accepted") {
      state.installPrompt = null;
      $("installButton").hidden = true;
      showMessage("App installed. Open it and allow notifications if your device asks.");
    } else {
      showMessage("Installation was cancelled. You can press Install again.");
    }
  });
  window.addEventListener("appinstalled", () => {
    $("installButton").hidden = true;
    if ("Notification" in window && Notification.permission === "granted") {
      localStorage.setItem(NOTIFICATION_KEY, "1");
      updateNotificationButton();
      scheduleDailyNotification();
      enableBackgroundCapability();
    }
  });
  const openPlan = open => {
    $("apCard").setAttribute("aria-expanded", String(open));
    $("actionPlanPanel").hidden = !open;
    if (open) $("actionPlanPanel").scrollIntoView({ behavior: "smooth" });
  };
  $("apCard").addEventListener("click", () => openPlan($("apCard").getAttribute("aria-expanded") !== "true"));
  $("apClose").addEventListener("click", () => openPlan(false));
  ["apDivToggle", "apTypeToggle"].forEach(id => $(id).addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || !state.payload) return;
    apView[id === "apDivToggle" ? "div" : "type"] = button.dataset.v;
    $(id).querySelectorAll("button").forEach(item => item.classList.toggle("active", item === button));
    renderActionPlan();
  }));
  updateNotificationButton();
  trackNavigationViewport();
  $("pendingInline").hidden = true;
  showScreen("dashboard");

  const saved = readSavedPayload();
  if (saved) { state.payload = saved; setConnection(navigator.onLine); render(); }
  loadDashboard().catch(error => showMessage(error.message, true));
  setInterval(async () => {
    if (document.hidden || !navigator.onLine || $("refreshButton").classList.contains("loading")) return;
    if (state.eod) await loadEodData(true).catch(() => {});
    await loadDashboard("", true).catch(() => {});
    if (!$("operationsSection").hidden) {
      renderOperations($("operationsTitle").textContent === "EOD data" ? "eod" : "tickets");
    }
  }, 15 * 60 * 1000);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(console.error);
}

init();
