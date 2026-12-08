// public/js/reports-controller.js
const registry = window.ReportRegistry || {};
const reportSelect = document.getElementById("reportSelect");
const descTitle = document.getElementById("descTitle");
const descBody = document.getElementById("descBody");
const reportPanel = document.getElementById("reportPanel");

// [NEW] Container for dynamic inputs (will be injected into descCard)
let paramContainer = null;

let appConfig = {};
let userPrefs = {};
let currentReportData = null;
let currentPage = 1;
let currentPageSize = 25;
let lastRunParams = {}; // parameter values the shown report was run with (used for the PDF file name)

async function initReports() {
  try {
    const c = await (await fetch("/ui-config")).json();
    appConfig = c;
    if (c.appBackground)
      document.body.style.backgroundImage = `url('${c.appBackground}')`;
    initPageTitle("Reports", "Reports Console");
    if (c.appMode === "demo")
      document.getElementById("demoBanner").style.display = "block";

    const user = await (await fetch("/api/user-session")).json();
    if (user.role === "guest") window.location.href = "/";

    // Load User Preferences once
    const prefsRes = await fetch("/api/user-preferences");
    if (prefsRes.ok) userPrefs = await prefsRes.json();

    // Restore saved page size
    const savedSize = userPrefs["rptPageSize"];
    if (savedSize) {
      currentPageSize = savedSize === "all" ? Infinity : parseInt(savedSize);
      const sel = document.getElementById("rptRowsPerPage");
      if (sel) sel.value = String(savedSize);
    }
  } catch (e) {
    console.error("Init Error:", e);
  }
}

function loadReportDescription() {
  const key = reportSelect.value;
  const report = registry[key];

  // 1. Clear dynamic inputs from the sidebar/description card
  if (paramContainer) paramContainer.innerHTML = "";

  // Clear pagination state and panel
  currentReportData = null;
  currentPage = 1;
  document.getElementById('reportPagination').style.display = 'none';
  if (reportPanel) {
    reportPanel.innerHTML = `
            <div style="text-align:center; color:#ccc; padding-top:100px;">
                Select a report and click "Run Report"
            </div>`;
  }

  const oldNote = document.getElementById("rptDataNote");
  if (oldNote) oldNote.remove();

  if (report) {
    descTitle.textContent = report.title;
    descBody.textContent = report.description;

    // Optional: a report can add a live note about its data (e.g. the AMS data range)
    if (typeof report.describeData === "function") {
      Promise.resolve(report.describeData(appConfig))
        .then((html) => {
          if (!html || reportSelect.value !== key) return; // another report was chosen meanwhile
          const note = document.createElement("div");
          note.id = "rptDataNote";
          note.style.marginTop = "8px";
          note.style.fontSize = "13px";
          note.innerHTML = html;
          descBody.insertAdjacentElement("afterend", note);
        })
        .catch(() => {});
    }

    // Render new parameters if the report has them
    if (report.params && report.params.length > 0) {
      renderParams(report.params);
    }
  } else {
    descTitle.textContent = "Unknown Report";
    descBody.textContent = "Select a report to view details.";
  }
}
// [NEW] Render Parameter Inputs
function renderParams(params) {
  const card = document.getElementById("descCard");

  // Create container if missing
  if (!document.getElementById("rptParamContainer")) {
    paramContainer = document.createElement("div");
    paramContainer.id = "rptParamContainer";
    paramContainer.style.marginTop = "15px";
    paramContainer.style.paddingTop = "10px";
    paramContainer.style.borderTop = "1px dashed rgba(0,0,0,0.1)";
    card.appendChild(paramContainer);
  } else {
    paramContainer = document.getElementById("rptParamContainer");
    paramContainer.innerHTML = ""; // Clear old inputs
  }

  params.forEach((p) => {
    const wrapper = document.createElement("div");
    wrapper.style.marginBottom = "10px";

    const label = document.createElement("label");
    label.textContent = p.label + ": ";
    label.style.fontSize = "13px";
    label.style.fontWeight = "bold";
    label.style.display = "block";

    // type "select" renders a dropdown from p.options [{ value, label }]; "date" uses datepicker.js
    const input = document.createElement(p.type === "select" ? "select" : "input");
    if (p.type === "select") {
      (p.options || []).forEach((o) => {
        const opt = document.createElement("option");
        opt.value = o.value;
        opt.textContent = o.label;
        input.appendChild(opt);
      });
    } else {
      input.type = p.type || "text";
    }
    input.id = `param_${p.key}`; // e.g. param_days
    input.title = p.title || p.label;
    input.style.width = p.type === "select" ? "auto" : (p.type === "date" ? "135px" : "100px");
    input.style.padding = "4px";
    input.style.borderRadius = "4px";
    input.style.border = "1px solid #ccc";
    label.htmlFor = input.id;

    // Load value from Prefs OR Default (a default may be a function, e.g. "today")
    const savedVal = userPrefs[p.prefKey];
    const def = typeof p.default === "function" ? p.default(appConfig) : p.default;
    input.value = savedVal !== undefined && savedVal !== "" ? savedVal : def;
    if (p.type === "select" && input.value === "" && def !== undefined) input.value = def;

    wrapper.appendChild(label);
    wrapper.appendChild(input);
    paramContainer.appendChild(wrapper);
  });
  if (window.DatePicker) window.DatePicker.attachAll();
}

async function runReport() {
  const key = reportSelect.value;
  if (!key) {
    if (window.showToast) showToast("Please select a report first.", "error");
    return;
  }

  if (window.showContainerLoader) showContainerLoader(reportPanel, 'Loading report data...');
  else reportPanel.innerHTML = '<div style="text-align:center;padding:30px;">Loading...</div>';

  // [NEW] Gather Parameters
  const reportDef = registry[key];
  const queryParams = new URLSearchParams();
  lastRunParams = {};

  if (reportDef.params) {
    for (const p of reportDef.params) {
      const input = document.getElementById(`param_${p.key}`);
      if (input) {
        const val = input.value;
        queryParams.append(p.key, val); // Add to URL query
        lastRunParams[p.key] = val;

        // Save to Preferences immediately (Fire and Forget)
        if (p.prefKey) {
          userPrefs[p.prefKey] = val; // Update local cache
          fetch("/api/user-preferences", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ key: p.prefKey, value: val }),
          });
        }
      }
    }
  }

  try {
    // [UPDATED] Append Query String
    const res = await fetch(
      `/api/reports/data/${key}?${queryParams.toString()}`,
    );
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || "Failed to load data");
    }

    const data = await res.json();
    if (reportDef.paginate) {
      currentReportData = data;
      // honour saved preference; fall back to the report's own default
      const sel = document.getElementById("rptRowsPerPage");
      const selVal = sel ? sel.value : String(reportDef.pageSize || 10);
      currentPageSize = selVal === "all" ? Infinity : parseInt(selVal);
      renderPage(1);
    } else {
      currentReportData = null;
      document.getElementById('reportPagination').style.display = 'none';
      reportPanel.innerHTML = reportDef.render(data, appConfig);
    }
  } catch (e) {
    reportPanel.innerHTML = `<p style="color:red; text-align:center;">Error: ${e.message}</p>`;
  }
}

function renderPage(page) {
  const key = reportSelect.value;
  const reportDef = registry[key];
  if (!reportDef || !reportDef.paginate || !currentReportData) return;

  const items = reportDef.getItems(currentReportData);
  const total = items.length;
  const isAll = currentPageSize === Infinity;
  const effectiveSize = isAll ? total : currentPageSize;
  const totalPages = Math.max(1, Math.ceil(total / effectiveSize));
  currentPage = Math.max(1, Math.min(page, totalPages));

  const start = (currentPage - 1) * effectiveSize;
  const end = Math.min(start + effectiveSize, total);
  reportPanel.innerHTML =
    reportDef.renderHeader(currentReportData, appConfig) +
    reportDef.renderItems(items.slice(start, end), currentReportData, appConfig);

  const paginationEl = document.getElementById('reportPagination');
  paginationEl.style.display = 'flex';
  document.getElementById('rptPageInfo').textContent =
    `${currentPage} of ${totalPages}`;
  document.getElementById('btnRptFirst').disabled = currentPage <= 1;
  document.getElementById('btnRptPrev').disabled = currentPage <= 1;
  document.getElementById('btnRptNext').disabled = currentPage >= totalPages || isAll;
  document.getElementById('btnRptLast').disabled = currentPage >= totalPages || isAll;
}

function changePage(delta) {
  renderPage(currentPage + delta);
}

function goToFirstPage() {
  if (currentPage !== 1) renderPage(1);
}

function goToLastPage() {
  const key = reportSelect.value;
  const reportDef = registry[key];
  if (!reportDef || !currentReportData) return;
  const items = currentReportData.rows || currentReportData;
  const total = items.length;
  const isAll = !isFinite(currentPageSize);
  if (!isAll) {
    const totalPages = Math.ceil(total / currentPageSize) || 1;
    if (currentPage !== totalPages) renderPage(totalPages);
  }
}

function changeRowsPerPage(value) {
  currentPageSize = value === "all" ? Infinity : parseInt(value);
  userPrefs["rptPageSize"] = value;
  fetch("/api/user-preferences", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key: "rptPageSize", value }),
  });
  if (currentReportData) renderPage(1);
}

// ... (keep downloadPdf and init calls) ...
async function downloadPdf() {
  const key = reportSelect.value;
  const reportDef = registry[key];
  const content = (currentReportData && reportDef && reportDef.render)
    ? reportDef.render(currentReportData, appConfig)
    : reportPanel.innerHTML;
  if (!content || content.includes("Select a report")) {
    if (window.showToast) showToast("Please run a report first.", "warning");
    return;
  }
  // A report may build its own file name from the parameters it was run with
  // (e.g. AMS reports: name_from_to_grouping_order.pdf); otherwise Report-<key>.pdf.
  let fileName = `Report-${key}.pdf`;
  if (reportDef && typeof reportDef.pdfFileName === "function") {
    try {
      fileName = reportDef.pdfFileName(lastRunParams) || fileName;
    } catch (e) { /* keep the default name */ }
  }
  fileName = fileName.replace(/[\\/:*?"<>|]+/g, "-");
  const btn = document.querySelector('button[onclick="downloadPdf()"]');
  const origText = btn.textContent;
  btn.textContent = "Generating...";
  btn.disabled = true;

  const fullHtml = `
        <html>
        <head>
            <style>
                body { font-family: sans-serif; font-size: 12px; color: #000; }
                .rpt-table { width: 100%; border-collapse: collapse; margin-bottom: 20px; page-break-inside: avoid; }
                .rpt-table th, .rpt-table td { padding: 6px 10px; border: 1px solid #ddd; text-align: left; }
                .rpt-table th { background-color: #eee; font-weight: bold; }
                .rpt-header { border-bottom: 2px solid #333; margin-bottom: 20px; padding-bottom: 10px; }
                .rpt-group-header { background-color: #343a40; color: white; padding: 5px; font-weight: bold; margin-top: 15px; page-break-after: avoid; }
                .critical { color: #dc3545; font-weight: bold; }
            </style>
        </head>
        <body>${content}</body>
        </html>
    `;

  try {
    const res = await fetch("/api/reports/pdf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ html: fullHtml, title: fileName.replace(/\.pdf$/, "") }),
    });
    if (!res.ok) throw new Error("Server failed to generate PDF");
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    if (window.showToast) showToast("PDF Downloaded successfully", "success");
  } catch (e) {
    if (window.showToast) showToast("Error: " + e.message, "error");
  } finally {
    btn.textContent = origText;
    btn.disabled = false;
  }
}

initReports();
