// public/js/system-tools-ams.js — System Tools → AMS Availability tab.
// Upload FENZ AMS availability reports, review import history, the people in the
// data (and their link to members) and browse the stored status changes.
// Wrapped in an IIFE: system-tools.html already declares page-level globals
// (e.g. isDemo). Functions used by inline handlers are exposed on window.
(function () {
  'use strict';

  const U = window.BookingUtil;
  let uiConfig = {};
  let chosenFile = null;
  let summary = null;
  let people = [];
  let importsTable = null;
  let peopleTable = null;
  let eventsTable = null;
  let initialised = false;

  const EVENT_LIMIT = 5000;
  const locale = () => uiConfig.locale || 'en-NZ';
  const tz = () => uiConfig.timezone || 'Pacific/Auckland';
  const demo = () => uiConfig.appMode === 'demo';
  const $ = (id) => document.getElementById(id);

  const GROUPS = {
    available: { label: 'Available', tip: 'Available for callouts' },
    unavailable: { label: 'Unavailable', tip: 'Not available for callouts' },
    standby: { label: 'Standby', tip: 'On standby' },
    incident: { label: 'On incident', tip: 'Responding to or at an incident' },
    other: { label: 'Other', tip: 'Status not recognised by OpReady' },
  };

  // ── Formatting ───────────────────────────────────────────────────────────
  const dateTime = (utc) => (utc ? U.esc(U.formatDateTime(utc, locale(), tz())) : '—');
  const dateOnly = (utc) => (utc
    ? U.esc(new Date(utc).toLocaleDateString(locale(), { timeZone: tz(), day: 'numeric', month: 'short', year: 'numeric' }))
    : '—');
  const localDay = (utc) => new Intl.DateTimeFormat('en-CA', { timeZone: tz(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(utc));
  const period = (start, end) => `${dateOnly(start)} – ${dateOnly(end)}`;
  // ams_imports.imported_at is SQLite CURRENT_TIMESTAMP (UTC, "YYYY-MM-DD HH:MM:SS")
  const importedAt = (sqlUtc) => (sqlUtc ? U.esc(U.formatDateTime(sqlUtc, locale(), tz())) : '—');

  function duration(startUtc, endUtc) {
    let secs = Math.max(0, Math.round((Date.parse(endUtc) - Date.parse(startUtc)) / 1000));
    if (secs < 60) return `${secs}s`;
    const d = Math.floor(secs / 86400); secs -= d * 86400;
    const h = Math.floor(secs / 3600); secs -= h * 3600;
    const m = Math.floor(secs / 60);
    return [d ? `${d}d` : '', h ? `${h}h` : '', !d && m ? `${m}m` : ''].filter(Boolean).join(' ') || '0m';
  }

  const groupBadge = (g, label) => {
    const info = GROUPS[g] || GROUPS.other;
    return `<span class="ams-badge ams-${U.esc(g)}" title="${U.esc(info.tip)}">${U.esc(label || info.label)}</span>`;
  };
  const personName = (r) => U.esc(`${r.first_name || ''} ${r.last_name || ''}`.trim() || r.employee_number);
  const memberLabel = (r) => (window.formatMemberName
    ? window.formatMemberName(r.member_rank, r.member_last_name, r.member_first_name, r.member_name)
    : r.member_name);
  const linkCell = (r) => (r.member_id
    ? U.esc(memberLabel(r))
    : '<span class="ams-badge ams-unlinked" title="No member has this employee number — set it in Manage Members">Not linked</span>');

  async function getJson(url) {
    const res = await fetch(url);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
    return body;
  }

  // ── Table definitions ────────────────────────────────────────────────────
  const IMPORT_COLUMNS = [
    { key: 'imported_at', label: 'Imported', sortable: true,
      render: (r) => `${importedAt(r.imported_at)}<div class="ds-muted">by ${U.esc(r.imported_by || 'Unknown')}</div>` },
    { key: 'window_start', label: 'Report Period', sortable: true, tdStyle: 'white-space:nowrap;',
      render: (r) => period(r.window_start, r.window_end) },
    { key: 'file_name', label: 'File', sortable: true,
      render: (r) => `<span style="word-break:break-all;">${U.esc(r.file_name || '—')}</span>` },
    { key: 'row_count', label: 'Rows', sortable: true, tdStyle: 'text-align:center;' },
    { key: 'inserted_count', label: 'New / Updated / Same', mobileLabel: 'New / Updated / Same', sortable: true, tdStyle: 'text-align:center; white-space:nowrap;',
      render: (r) => `${r.inserted_count} / ${r.updated_count} / ${r.unchanged_count}` },
    { key: 'conflict_count', label: 'Conflicts', sortable: true, tdStyle: 'text-align:center;',
      render: (r) => (r.conflict_count ? `<span class="ams-badge ams-unlinked">${r.conflict_count}</span>` : '0') },
    { key: 'warnings', label: 'Warnings', sortable: true, sortValue: (r) => r.warnings.length, tdStyle: 'text-align:center;',
      render: (r) => (r.warnings.length
        ? `<span class="ams-badge ams-standby" title="${U.esc(r.warnings.join('\n'))}">${r.warnings.length}</span>`
        : '0') },
  ];

  const renderImportCard = (r) => ({
    title: period(r.window_start, r.window_end),
    badge: r.conflict_count ? `<span class="ams-badge ams-unlinked">${r.conflict_count} conflict(s)</span>` : '',
    rows: [
      ['Imported', importedAt(r.imported_at)],
      ['Imported by', U.esc(r.imported_by || '—')],
      ['File', U.esc(r.file_name || '—')],
      ['Rows', String(r.row_count)],
      ['New / Updated / Same', `${r.inserted_count} / ${r.updated_count} / ${r.unchanged_count}`],
      ['Warnings', r.warnings.length ? U.esc(r.warnings.join(' • ')) : '0'],
    ],
  });

  const PEOPLE_COLUMNS = [
    { key: 'employee_number', label: 'Employee No.', sortable: true, tdStyle: 'white-space:nowrap;' },
    { key: 'last_name', label: 'Name in AMS', sortable: true,
      sortValue: (r) => `${r.last_name || ''} ${r.first_name || ''}`, render: personName },
    { key: 'member_name', label: 'OpReady Member', sortable: true,
      sortValue: (r) => (r.member_id ? memberLabel(r) : ''), render: linkCell },
    { key: 'event_count', label: 'Status Changes', sortable: true, tdStyle: 'text-align:center;' },
    { key: 'last_change', label: 'Last Change', sortable: true, render: (r) => dateTime(r.last_change) },
  ];

  const renderPersonCard = (r) => ({
    title: personName(r),
    badge: r.member_id ? '' : '<span class="ams-badge ams-unlinked">Not linked</span>',
    rows: [
      ['Employee No.', U.esc(r.employee_number)],
      ['OpReady Member', r.member_id ? U.esc(memberLabel(r)) : '—'],
      ['Status Changes', String(r.event_count)],
      ['Last Change', dateTime(r.last_change)],
    ],
  });

  const endCell = (r) => (r.is_open
    ? `<span class="ds-muted" title="Still the current status at the end of the latest report covering it">Still current</span>`
    : dateTime(r.ended_at));
  const changedBy = (r) => (r.is_system
    ? `<span class="ams-badge ams-other" title="Automatic reset by AMS after an incident">System</span>`
    : U.esc(r.updated_by || '—'));
  const eventPerson = (r) => (r.member_id ? U.esc(memberLabel(r)) : personName(r));

  const EVENT_COLUMNS = [
    { key: 'person', label: 'Person', sortable: true,
      sortValue: (r) => (r.member_id ? memberLabel(r) : `${r.last_name || ''} ${r.first_name || ''}`), render: eventPerson },
    { key: 'status', label: 'Status', sortable: true, render: (r) => groupBadge(r.status_group, r.status) },
    { key: 'started_at', label: 'From', sortable: true, render: (r) => dateTime(r.started_at) },
    { key: 'ended_at', label: 'To', sortable: true, render: endCell },
    { key: 'duration', label: 'Duration', sortable: true, tdStyle: 'white-space:nowrap;',
      sortValue: (r) => Date.parse(r.ended_at) - Date.parse(r.started_at),
      render: (r) => duration(r.started_at, r.ended_at) + (r.is_open ? '+' : '') },
    { key: 'updated_by', label: 'Changed By', sortable: true, render: changedBy },
  ];

  const renderEventCard = (r) => ({
    title: eventPerson(r),
    badge: groupBadge(r.status_group, r.status),
    rows: [
      ['From', dateTime(r.started_at)],
      ['To', endCell(r)],
      ['Duration', duration(r.started_at, r.ended_at) + (r.is_open ? '+' : '')],
      ['Changed By', changedBy(r)],
      ['Reason', U.esc(r.reason || '—')],
    ],
  });

  // ── Loading ──────────────────────────────────────────────────────────────
  async function loadAll() {
    try {
      const [s, imports, ppl] = await Promise.all([
        getJson('/api/ams/summary'), getJson('/api/ams/imports'), getJson('/api/ams/people'),
      ]);
      summary = s;
      people = ppl;
      renderSummary();
      renderNextDownload();
      importsTable.setRows(imports);
      peopleTable.setRows(people);
      fillPersonFilter();
      if (!$('amsFilterFrom').value && !$('amsFilterTo').value && summary.lastEnd) setDefaultRange();
      await loadEvents();
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  function renderSummary() {
    const box = $('amsSummary');
    if (!summary || !summary.eventCount) {
      box.innerHTML = '<p class="ds-muted">No AMS data stored yet. Import a report above.</p>';
      $('amsPurgeBtn').disabled = true;
      return;
    }
    const unlinked = summary.personCount - summary.linkedCount;
    const coverage = summary.coverage.length
      ? summary.coverage.map((c) => period(c.start, c.end)).join('<br>')
      : '—';
    box.innerHTML = `
      <div class="ds-grid">
        <span class="ds-label">Brigade</span><span>${U.esc(summary.brigade || '—')}</span>
        <span class="ds-label">Periods covered</span><span>${coverage}${summary.coverage.length > 1
          ? '<div class="ds-muted">Gaps between periods have no data — reports show them as unknown.</div>' : ''}</span>
        <span class="ds-label">Status changes</span><span>${summary.eventCount.toLocaleString(locale())}</span>
        <span class="ds-label">People</span><span>${summary.personCount} — ${summary.linkedCount} linked to members${unlinked
          ? ` <span class="ams-badge ams-unlinked" title="Set their employee number in Manage Members">${unlinked} not linked</span>` : ''}</span>
        <span class="ds-label">Data loaded from</span><span><strong>${dateTime(firstDataStart())}</strong></span>
        <span class="ds-label">Data loaded up to</span><span><strong>${dateTime(summary.latestDataEnd)}</strong></span>
        <span class="ds-label">Latest status change</span><span>${dateTime(summary.lastChangeAt)}</span>
        <span class="ds-label">Imports</span><span>${summary.importCount} (last ${importedAt(summary.lastImportAt)})</span>
      </div>`;
    $('amsPurgeBtn').disabled = demo();
  }

  /** "Start the next download from …" hint above the upload box. */
  /** Start of the earliest imported report period (not the earliest status, which can begin long before). */
  const firstDataStart = () => (summary && summary.coverage && summary.coverage.length ? summary.coverage[0].start : null);

  function renderNextDownload() {
    const box = $('amsNextDownload');
    if (!summary || !summary.latestDataEnd) {
      box.style.display = 'none';
      return;
    }
    box.innerHTML = `Data is loaded from <strong>${dateTime(firstDataStart())}</strong> up to <strong>${dateTime(summary.latestDataEnd)}</strong>. Start the next AMS download from
      <strong>${dateOnly(summary.latestDataEnd)}</strong> — overlapping the previous report is fine, nothing is stored twice.`;
    box.style.display = 'block';
  }

  // ── Duty time & public holidays ──────────────────────────────────────────
  let settings = null;

  async function loadSettings() {
    try {
      settings = await getJson('/api/ams/settings');
      $('amsDutyRule').textContent = settings.dutyRule;
      const sel = $('amsHolidayRegion');
      sel.innerHTML = settings.regions.map((r) => `<option value="${U.esc(r.value)}">${U.esc(r.label)}</option>`).join('');
      sel.value = settings.holidayRegion;
      const yearSel = $('amsHolidayYear');
      if (!yearSel.options.length) {
        const now = new Date().getFullYear();
        for (let y = now + 1; y >= now - 3; y--) yearSel.insertAdjacentHTML('beforeend', `<option value="${y}">${y}</option>`);
        yearSel.value = String(now);
      }
      await loadHolidays();
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  async function loadHolidays() {
    const year = Number($('amsHolidayYear').value);
    const list = await getJson(`/api/ams/holidays?year=${year}`);
    $('amsHolidayList').innerHTML = list.map((h) => {
      const [y, m, d] = h.date.split('-').map(Number);
      const day = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale(), { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
      return `<li><span class="ams-hday">${U.esc(day)}</span><span>${U.esc(h.name)}</span></li>`;
    }).join('');
    const note = $('amsMatarikiNote');
    note.style.display = settings && year > settings.matarikiKnownUntil ? 'block' : 'none';
    note.textContent = settings ? `Matariki dates are only known up to ${settings.matarikiKnownUntil}: Matariki is missing from this year.` : '';
  }

  window.amsSaveRegion = async function () {
    if (demo()) return showToast('Disabled in demo mode.', 'warning');
    try {
      const res = await fetch('/api/ams/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ holidayRegion: $('amsHolidayRegion').value }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Save failed');
      showToast('Public holiday settings saved.', 'success');
      settings.holidayRegion = $('amsHolidayRegion').value;
      loadHolidays();
    } catch (e) {
      showToast(e.message, 'error');
    }
  };

  function fillPersonFilter() {
    const sel = $('amsFilterPerson');
    const current = sel.value;
    const sorted = [...people].sort((a, b) => `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`, undefined, { sensitivity: 'base' }));
    sel.innerHTML = '<option value="">All people</option>' + sorted
      .map((p) => `<option value="${U.esc(p.employee_number)}">${personName(p)} (${U.esc(p.employee_number)})</option>`).join('');
    sel.value = current;
  }

  function setDefaultRange() {
    const to = localDay(summary.lastEnd);
    const [y, m, d] = to.split('-').map(Number);
    const from = new Date(Date.UTC(y, m - 1, d - 13)).toISOString().slice(0, 10);
    $('amsFilterFrom').value = from;
    $('amsFilterTo').value = to;
    updateFilterCount();
  }

  async function loadEvents() {
    const params = new URLSearchParams({ limit: String(EVENT_LIMIT) });
    const add = (key, id) => { const v = $(id).value; if (v) params.set(key, v); };
    add('from', 'amsFilterFrom');
    add('to', 'amsFilterTo');
    add('employeeNumber', 'amsFilterPerson');
    add('group', 'amsFilterGroup');
    try {
      const rows = await getJson(`/api/ams/events?${params}`);
      eventsTable.setRows(rows);
      $('amsEventsNote').textContent = rows.length >= EVENT_LIMIT
        ? `Showing the newest ${EVENT_LIMIT.toLocaleString(locale())} status changes — narrow the filters to see the rest.`
        : `${rows.length.toLocaleString(locale())} status change(s).`;
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  // ── Filters ──────────────────────────────────────────────────────────────
  function updateFilterCount() {
    const n = ['amsFilterPerson', 'amsFilterGroup', 'amsFilterFrom', 'amsFilterTo'].filter((id) => $(id).value).length;
    const badge = $('amsFilterActiveCount');
    badge.textContent = n;
    badge.style.display = n ? 'inline-block' : 'none';
  }

  window.amsApplyFilters = function () {
    const from = $('amsFilterFrom').value;
    const to = $('amsFilterTo').value;
    if (from && to && to < from) return showToast('The "to" date must not be before the "from" date.', 'warning');
    updateFilterCount();
    loadEvents();
  };

  window.amsResetFilters = function () {
    ['amsFilterPerson', 'amsFilterGroup', 'amsFilterFrom', 'amsFilterTo'].forEach((id) => { $(id).value = ''; });
    if (summary && summary.lastEnd) setDefaultRange();
    updateFilterCount();
    loadEvents();
  };

  window.amsToggleFilters = function () {
    const expanded = $('amsFilterBar').classList.toggle('filter-expanded');
    $('amsFilterToggleBtn').classList.toggle('expanded', expanded);
  };

  // ── Upload ───────────────────────────────────────────────────────────────
  function chooseFile(file) {
    if (file && !/\.csv$/i.test(file.name)) {
      showToast('Please choose the AMS report .csv file.', 'warning');
      file = null;
    }
    chosenFile = file || null;
    const label = $('amsFileLabel');
    label.textContent = chosenFile ? chosenFile.name : 'No file chosen — or drop the CSV here';
    label.classList.toggle('has-file', !!chosenFile);
    $('amsImportBtn').disabled = !chosenFile || demo();
  }

  function renderImportResult(r) {
    const box = $('amsImportResult');
    const list = (items) => `<ul class="ds-warnings">${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
    let html = `
      <div class="ds-grid">
        <span class="ds-label">Report period</span><span>${period(r.windowStart, r.windowEnd)} (${U.esc(r.brigade)})</span>
        <span class="ds-label">Rows read</span><span>${r.rowCount} for ${r.memberCount} people</span>
        <span class="ds-label">Status changes</span><span>${r.inserted} new, ${r.updated} updated, ${r.unchanged} already stored${r.conflicts
          ? `, <strong>${r.conflicts} conflict(s)</strong>` : ''}</span>
        <span class="ds-label">Members</span><span>${r.members.alreadyLinked} already linked, ${r.members.newlyLinked.length} linked now by name${r.members.unlinked.length
          ? `, <strong>${r.members.unlinked.length} not linked</strong>` : ''}</span>
      </div>`;
    if (r.members.newlyLinked.length) {
      html += `<h4 class="ams-sub">Employee numbers saved on members</h4>${list(r.members.newlyLinked
        .map((l) => `${U.esc(l.name)} (${U.esc(l.employeeNumber)}) → ${U.esc(l.memberName)}`))}`;
    }
    if (r.members.unlinked.length) {
      html += `<h4 class="ams-sub">Not linked to a member</h4>
        <p class="ds-muted">Their data is stored. To include them under their member name, set the employee number in
        <a href="members.html">Manage Members</a>.</p>${list(r.members.unlinked
        .map((u) => `${U.esc(u.name)} (${U.esc(u.employeeNumber)})${u.reason === 'ambiguous' ? ' — more than one member matches the name' : ''}`))}`;
    }
    if (r.conflicts) {
      html += `<h4 class="ams-sub">Conflicts (stored value kept)</h4>${list(r.conflictSamples
        .map((c) => `${U.esc(c.employeeNumber)} — ${U.esc(c.status)} from ${dateTime(c.startedAt)}: stored end ${dateTime(c.storedEnd)}, file end ${dateTime(c.fileEnd)}`))}`;
    }
    if (r.warnings.length) html += `<h4 class="ams-sub">Warnings</h4>${list(r.warnings.map((w) => U.esc(w)))}`;
    box.innerHTML = html;
    box.style.display = 'block';
  }

  /**
   * Full-screen spinner (utils.js) with an elapsed-seconds line, so a long import
   * visibly keeps working. Returns a stop() function.
   */
  function startBusy(message, detail) {
    const started = Date.now();
    const sub = () => `${detail ? detail + ' — ' : ''}${Math.round((Date.now() - started) / 1000)} s`;
    if (window.showGlobalSpinner) showGlobalSpinner(message);
    if (window.updateGlobalSpinnerMessage) updateGlobalSpinnerMessage(message, sub());
    const timer = setInterval(() => {
      const text = document.getElementById('globalSpinnerText');
      if (window.updateGlobalSpinnerMessage && text) updateGlobalSpinnerMessage(text.textContent, sub());
    }, 1000);
    return () => {
      clearInterval(timer);
      if (window.hideGlobalSpinner) hideGlobalSpinner();
    };
  }

  window.amsImportReport = async function () {
    if (demo()) return showToast('Imports are disabled in demo mode.', 'warning');
    if (!chosenFile) return;
    const btn = $('amsImportBtn');
    const btnLabel = btn.lastChild;
    const label = btnLabel.textContent;
    btn.disabled = true;
    btnLabel.textContent = ' Importing…';
    const stopBusy = startBusy('Importing AMS report…', chosenFile.name);
    try {
      const form = new FormData();
      form.append('file', chosenFile);
      const res = await fetch('/api/ams/import', { method: 'POST', body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Import failed');
      if (body.status === 'duplicate') {
        const p = body.previousImport;
        showToast(`This exact file was already imported${p.importedAt ? ` on ${U.formatDateTime(p.importedAt, locale(), tz())}` : ''} — nothing changed.`, 'info');
      } else {
        showToast(`AMS report imported: ${body.inserted} new and ${body.updated} updated status changes.`, 'success');
        if (body.conflicts || body.warnings.length) showToast('The import has conflicts or warnings — see the result below.', 'warning');
        renderImportResult(body);
        $('amsFilterFrom').value = '';
        $('amsFilterTo').value = '';
      }
      $('amsFile').value = '';
      chooseFile(null);
      if (window.updateGlobalSpinnerMessage) updateGlobalSpinnerMessage('Refreshing AMS data…', '');
      await loadAll();
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      stopBusy();
      btnLabel.textContent = label;
      btn.disabled = !chosenFile || demo();
    }
  };

  window.amsPurgeData = async function () {
    if (demo()) return showToast('Disabled in demo mode.', 'warning');
    const count = summary ? summary.eventCount : 0;
    const ok = await promptAction('Purge AMS Data',
      `This will permanently delete <strong>all ${count.toLocaleString(locale())} AMS status changes</strong> and the import history. Members keep their employee numbers. This cannot be undone.<br><br>Type <strong>PURGE</strong> to confirm.`,
      'PURGE');
    if (!ok) return;
    const stopBusy = startBusy('Purging AMS data…');
    try {
      const res = await fetch('/api/ams/data', { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Purge failed');
      $('amsImportResult').style.display = 'none';
      if (window.updateGlobalSpinnerMessage) updateGlobalSpinnerMessage('Refreshing AMS data…', '');
      await loadAll();
      showToast(`Deleted ${body.deletedCount} status changes and ${body.importCount} imports.`, 'success');
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      stopBusy();
    }
  };

  window.amsRefresh = () => loadAll();

  // ── Init (lazy: on first open of the tab) ────────────────────────────────
  async function init() {
    if (initialised) return;
    initialised = true;
    try {
      uiConfig = await getJson('/ui-config');
    } catch { /* defaults */ }
    if (demo()) {
      ['amsChooseBtn', 'amsImportBtn', 'amsPurgeBtn', 'amsSaveRegionBtn', 'amsHolidayRegion'].forEach((id) => {
        $(id).disabled = true;
        $(id).title = 'Disabled in demo mode';
      });
    }
    importsTable = new BookingTable({
      root: $('amsImportsTable'), idPrefix: 'amsi', prefKey: 'amsImports', columns: IMPORT_COLUMNS,
      defaultSort: { col: 'imported_at', dir: 'desc' }, emptyMessage: 'No AMS reports imported yet.', renderCard: renderImportCard,
    });
    peopleTable = new BookingTable({
      root: $('amsPeopleTable'), idPrefix: 'amsp', prefKey: 'amsPeople', columns: PEOPLE_COLUMNS,
      defaultSort: { col: 'last_name', dir: 'asc' }, emptyMessage: 'No people in the AMS data yet.', renderCard: renderPersonCard,
    });
    eventsTable = new BookingTable({
      root: $('amsEventsTable'), idPrefix: 'amse', prefKey: 'amsEvents', columns: EVENT_COLUMNS,
      defaultSort: { col: 'started_at', dir: 'desc' }, emptyMessage: 'No status changes match the filters.', renderCard: renderEventCard,
    });
    await Promise.all([importsTable.init(), peopleTable.init(), eventsTable.init()]);
    loadAll();
    loadSettings();
  }

  document.addEventListener('DOMContentLoaded', () => {
    const input = $('amsFile');
    input.addEventListener('change', () => chooseFile(input.files[0]));
    const drop = $('amsDropZone');
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => {
      e.preventDefault();
      if (!demo()) drop.classList.add('dragging');
    }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => {
      e.preventDefault();
      drop.classList.remove('dragging');
    }));
    drop.addEventListener('drop', (e) => {
      if (!demo() && e.dataTransfer && e.dataTransfer.files.length) chooseFile(e.dataTransfer.files[0]);
    });
    ['amsFilterPerson', 'amsFilterGroup', 'amsFilterFrom', 'amsFilterTo'].forEach((id) => $(id).addEventListener('change', updateFilterCount));
    $('amsHolidayYear').addEventListener('change', () => loadHolidays().catch((e) => showToast(e.message, 'error')));

    const tabBtn = document.querySelector('.st-tab-btn[data-tab="ams"]');
    tabBtn.addEventListener('click', init);
    if (tabBtn.classList.contains('active')) init();
  });
})();
