// services/ams-parser.js
// Parser for the FENZ AMS (Availability Management System) "availability detail"
// CSV export. Pure — no database or file-system access.
//
// File layout:
//   Brigade: Devonport
//   Start Date: 09/11/2026 12:00 AM
//   End Date: 09/12/2026 11:59 PM
//   <blank>
//   BrigadeName,FirstName,LastName,EmployeeNumber,FromDate,ToDate,Status,ReasonOfChange,
//   ProfileUpdatedBy,ProfileUpdatedDate,CalendarUpdatedDate,CalendarUpdatedBy
//   ...one row per status interval, grouped by member, times in brigade local time
//
// Quirks handled here:
//   • Each member's first row is cut at the report start: FromDate is the window
//     start, while ProfileUpdatedDate holds the time the status was last set.
//     Only for that row is ProfileUpdatedDate used as the start (startClipped =
//     true, so the import can match it to a status already stored). On every
//     other row FromDate is the start: ProfileUpdatedDate is an edit time and
//     can be earlier (e.g. a status scheduled in advance).
//   • Each member's last row is cut at the report end (ToDate = window end): the
//     status was still current, so the event is returned with isOpen = true.
//   • "Threshold Worker" changes are automatic resets after an incident.
//   • Local times are converted to UTC with the app timezone (DST-safe).

'use strict';

class AmsFileError extends Error {
    constructor(message) {
        super(message);
        this.name = 'AmsFileError';
    }
}

const REQUIRED_COLUMNS = [
    'BrigadeName', 'FirstName', 'LastName', 'EmployeeNumber', 'FromDate', 'ToDate',
    'Status', 'ReasonOfChange', 'ProfileUpdatedBy', 'ProfileUpdatedDate',
];

const SYSTEM_ACTORS = new Set(['threshold worker']);
const MAX_WARNINGS = 50;

/** Status (+ reason) → reporting group: available | unavailable | standby | incident | other. */
function statusGroup(status, reason) {
    const s = String(status || '').trim().toLowerCase();
    if (s === 'available') return 'available';
    if (s === 'unavailable') return 'unavailable';
    if (s === 'standby') return 'standby';
    if (/^(responding|arrived|active)\b/.test(s) || s.includes('incident') || s.includes('appliance')) return 'incident';
    if (String(reason || '').trim().toLowerCase() === 'on incident') return 'incident';
    return 'other';
}

/** RFC 4180-style CSV parser: quoted fields, "" escapes, CRLF/LF line ends. */
function parseCsvText(text) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"') {
                if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
            } else field += ch;
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            row.push(field); field = '';
        } else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && text[i + 1] === '\n') i++;
            row.push(field); rows.push(row);
            row = []; field = '';
        } else field += ch;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows;
}

const formatterCache = new Map();
function partsFormatter(timeZone) {
    if (!formatterCache.has(timeZone)) {
        formatterCache.set(timeZone, new Intl.DateTimeFormat('en-US', {
            timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit',
        }));
    }
    return formatterCache.get(timeZone);
}

/** Offset (ms) of `timeZone` from UTC at the instant `utcMs`. */
function tzOffsetMs(utcMs, timeZone) {
    const p = {};
    for (const { type, value } of partsFormatter(timeZone).formatToParts(new Date(utcMs))) p[type] = value;
    const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
    return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** Wall-clock time in `timeZone` → UTC epoch ms. */
function localToUtcMs(y, mo, d, h, mi, s, timeZone) {
    const naive = Date.UTC(y, mo - 1, d, h, mi, s);
    const first = naive - tzOffsetMs(naive, timeZone);
    return naive - tzOffsetMs(first, timeZone);
}

const DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?$/;

/** "DD/MM/YYYY HH:mm[:ss][ AM|PM]" in `timeZone` → UTC epoch ms, or null when unparseable. */
function parseDateTime(value, timeZone) {
    const m = DATE_RE.exec(String(value || '').trim());
    if (!m) return null;
    const [, d, mo, y, hRaw, mi, s = '0', ampm] = m;
    let h = Number(hRaw);
    if (ampm) {
        if (h < 1 || h > 12) return null;
        const pm = ampm.toLowerCase() === 'pm';
        h = (h % 12) + (pm ? 12 : 0);
    }
    const nums = [Number(y), Number(mo), Number(d), h, Number(mi), Number(s)];
    if (nums[1] < 1 || nums[1] > 12 || nums[2] < 1 || nums[2] > 31 || h > 23 || nums[4] > 59 || nums[5] > 59) return null;
    const check = new Date(Date.UTC(nums[0], nums[1] - 1, nums[2]));
    if (check.getUTCDate() !== nums[2]) return null;   // e.g. 31/02
    return localToUtcMs(...nums, timeZone);
}

const toIso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');

/** "YYYY-MM-DD" (start of that day in `timeZone`) → UTC ISO, or null when invalid. */
function localDateToUtcIso(dateStr, timeZone = 'Pacific/Auckland') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
    if (!m) return null;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const check = new Date(Date.UTC(y, mo - 1, d));
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
    return toIso(localToUtcMs(y, mo, d, 0, 0, 0, timeZone));
}

/**
 * Parse an AMS availability CSV.
 *
 * @param {Buffer|string} input
 * @param {{ timeZone?: string }} [options]
 * @returns {{ brigade: string, windowStart: string, windowEnd: string, rowCount: number,
 *             members: Array<{ employeeNumber, firstName, lastName, rowCount }>,
 *             events: Array<{ employeeNumber, firstName, lastName, brigade, status, statusGroup,
 *                             reason, updatedBy, isSystem, startedAt, endedAt, isOpen }>,
 *             warnings: string[] }}
 * @throws {AmsFileError} when the file is not a usable AMS export
 */
function parseAmsCsv(input, { timeZone = 'Pacific/Auckland' } = {}) {
    const text = (Buffer.isBuffer(input) ? input.toString('utf8') : String(input || '')).replace(/^﻿/, '');
    const rows = parseCsvText(text);

    const headerIdx = rows.findIndex((r) => (r[0] || '').trim().toLowerCase() === 'brigadename');
    if (headerIdx < 0) {
        throw new AmsFileError('This does not look like an AMS availability report: the BrigadeName header row is missing.');
    }
    const header = rows[headerIdx].map((h) => h.trim().toLowerCase());
    const col = {};
    const missing = [];
    for (const name of REQUIRED_COLUMNS) {
        const idx = header.indexOf(name.toLowerCase());
        if (idx < 0) missing.push(name);
        col[name] = idx;
    }
    if (missing.length) throw new AmsFileError(`The AMS report is missing these columns: ${missing.join(', ')}.`);

    const warnings = [];
    let suppressed = 0;
    const warn = (msg) => { if (warnings.length < MAX_WARNINGS) warnings.push(msg); else suppressed++; };

    // Preamble: "Key: value" lines before the header row.
    const meta = {};
    for (const r of rows.slice(0, headerIdx)) {
        const m = /^([^:]+):\s*(.*)$/.exec(r.join(',').trim());
        if (m) meta[m[1].trim().toLowerCase()] = m[2].trim();
    }

    const raw = [];
    rows.slice(headerIdx + 1).forEach((r, i) => {
        if (r.every((v) => !String(v).trim())) return;
        const rowNo = i + 1;
        const get = (name) => String(r[col[name]] ?? '').trim();
        const employeeNumber = get('EmployeeNumber');
        const status = get('Status');
        const from = parseDateTime(get('FromDate'), timeZone);
        const to = parseDateTime(get('ToDate'), timeZone);
        if (!employeeNumber) return warn(`Row ${rowNo}: no employee number, row skipped.`);
        if (!status) return warn(`Row ${rowNo}: no status, row skipped.`);
        if (from === null || to === null) return warn(`Row ${rowNo}: unreadable FromDate or ToDate, row skipped.`);
        if (to < from) return warn(`Row ${rowNo}: ToDate is before FromDate, row skipped.`);
        const profileRaw = get('ProfileUpdatedDate');
        raw.push({
            rowNo, employeeNumber, status, from, to,
            firstName: get('FirstName'), lastName: get('LastName'), brigade: get('BrigadeName'),
            reason: get('ReasonOfChange') || null, updatedBy: get('ProfileUpdatedBy') || null,
            profileUpdated: profileRaw ? parseDateTime(profileRaw, timeZone) : null,
        });
    });
    if (!raw.length) throw new AmsFileError('The AMS report contains no status rows.');

    const brigades = [...new Set(raw.map((r) => r.brigade).filter(Boolean))];
    if (brigades.length > 1) throw new AmsFileError(`The AMS report contains more than one brigade (${brigades.join(', ')}).`);
    const brigade = meta.brigade || brigades[0] || '';
    if (!brigade) throw new AmsFileError('The AMS report does not name the brigade.');
    if (brigades.length && meta.brigade && brigades[0].toLowerCase() !== meta.brigade.toLowerCase()) {
        throw new AmsFileError(`The report header names brigade "${meta.brigade}" but the rows are for "${brigades[0]}".`);
    }

    const minFrom = Math.min(...raw.map((r) => r.from));
    const maxTo = Math.max(...raw.map((r) => r.to));
    let windowStart = meta['start date'] ? parseDateTime(meta['start date'], timeZone) : null;
    let windowEnd = meta['end date'] ? parseDateTime(meta['end date'], timeZone) : null;
    if (windowStart === null || windowEnd === null) {
        warn('The report period (Start Date / End Date) is missing or unreadable: it was taken from the rows.');
        windowStart = minFrom;
        windowEnd = maxTo;
    }
    if (windowEnd < windowStart) throw new AmsFileError('The report End Date is before its Start Date.');
    if (minFrom < windowStart || maxTo > windowEnd) {
        warn('Some rows fall outside the report period: the period was widened to include them.');
        windowStart = Math.min(windowStart, minFrom);
        windowEnd = Math.max(windowEnd, maxTo);
    }

    // Group per member, keeping file order within the same start time.
    const byMember = new Map();
    for (const r of raw) {
        if (!byMember.has(r.employeeNumber)) byMember.set(r.employeeNumber, []);
        byMember.get(r.employeeNumber).push(r);
    }

    const events = [];
    const members = [];
    const unknownStatuses = new Set();
    let gaps = 0;
    let repeated = 0;
    for (const [employeeNumber, list] of byMember) {
        list.sort((a, b) => a.from - b.from || a.to - b.to || a.rowNo - b.rowNo);
        const last = list[list.length - 1];
        members.push({ employeeNumber, firstName: last.firstName, lastName: last.lastName, rowCount: list.length });
        // AMS sometimes writes a zero-length row followed by the real row with the same
        // status at the same second — the longer one is kept.
        const keys = new Map();
        list.forEach((r, idx) => {
            const isFirst = idx === 0;
            const isLast = idx === list.length - 1;
            // The first row is cut at the window start: its real start is ProfileUpdatedDate
            // (when present and not later). Every other row starts at FromDate.
            const startClipped = isFirst && r.from === windowStart;
            let start = r.from;
            if (startClipped && r.profileUpdated !== null && r.profileUpdated <= r.from) start = r.profileUpdated;
            if (!isFirst && r.from !== list[idx - 1].to) gaps++;

            const group = statusGroup(r.status, r.reason);
            if (group === 'other') unknownStatuses.add(r.status);
            const key = `${start}|${r.status.toLowerCase()}`;
            const event = {
                employeeNumber, firstName: r.firstName, lastName: r.lastName, brigade,
                status: r.status, statusGroup: group, reason: r.reason, updatedBy: r.updatedBy,
                isSystem: SYSTEM_ACTORS.has(String(r.updatedBy || '').toLowerCase()),
                startedAt: toIso(start), endedAt: toIso(r.to),
                isOpen: isLast && r.to === windowEnd,
                startClipped,
                clippedFrom: startClipped ? toIso(r.from) : null,
            };
            if (keys.has(key)) {
                const kept = keys.get(key);
                if (r.to > Date.parse(kept.endedAt)) Object.assign(kept, { endedAt: event.endedAt, isOpen: event.isOpen, updatedBy: event.updatedBy, isSystem: event.isSystem, reason: event.reason });
                repeated++;
                return;
            }
            keys.set(key, event);
            events.push(event);
        });
    }
    if (repeated) warn(`${repeated} row(s) repeat a status that starts at the same second (e.g. a zero-length row before the real one): the longest of each was kept.`);
    if (gaps) warn(`${gaps} row(s) do not start where the member's previous row ended (gap or overlap in the AMS data).`);
    if (unknownStatuses.size) warn(`Unknown status value(s) stored as "other": ${[...unknownStatuses].join(', ')}.`);
    if (suppressed) warnings.push(`…and ${suppressed} more warning(s).`);

    return {
        brigade,
        windowStart: toIso(windowStart),
        windowEnd: toIso(windowEnd),
        rowCount: raw.length,
        members,
        events,
        warnings,
    };
}

module.exports = { parseAmsCsv, parseCsvText, parseDateTime, localDateToUtcIso, statusGroup, AmsFileError, REQUIRED_COLUMNS };
