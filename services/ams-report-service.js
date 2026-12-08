// services/ams-report-service.js — AMS Availability reports (Reports → AMS Availability).
//
// Every report works on DUTY TIME only (see services/ams-duty.js): weekdays
// 17:30–06:30, weekends and public holidays. Statuses outside duty time are
// ignored. Only time inside the imported report periods counts as data; duty
// time outside them is "not covered". Statuses shorter than MIN_STATUS_SECS are
// ignored (quick toggles), except for incident statuses in the turnout report.
//
// "Available" in the reports means the AMS status Available or an incident
// status (responding to / arrived at / active on an incident) — a member
// attending a call was available for it. Standby is its own category.

'use strict';

const db = require('./db');
const config = require('../config');
const { localDateToUtcIso, statusGroup } = require('./ams-parser');
const { buildDutySchedule, intersectSegments, findSegment, DUTY_RULE_TEXT } = require('./ams-duty');
const { holidayMap, REGION_OPTIONS } = require('./nz-holidays');

const MIN_STATUS_SECS = 60;
const MAX_RANGE_DAYS = 3 * 366;
const CALLOUT_GAP_MS = 10 * 60 * 1000;   // incident statuses closer than this belong to the same callout
const SAMPLE_MS = 60 * 1000;             // crew-cover sampling step
const MIN_WEAK_RUN_SECS = 30 * 60;       // shortest "below minimum crew" stretch listed
const GROUPS = ['available', 'incident', 'standby', 'unavailable', 'other'];

class AmsReportParamError extends Error {}

const tz = () => config.timezone || 'Pacific/Auckland';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function addDays(day, n) {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function generatedDate() {
    return new Date().toLocaleString(config.locale || 'en-NZ', {
        timeZone: tz(), weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
    });
}

/** Validate the shared report parameters. Throws AmsReportParamError. */
function parseParams({ from, to, groupBy }) {
    if (!DATE_RE.test(from || '') || !localDateToUtcIso(from, tz())) throw new AmsReportParamError('from must be a date in YYYY-MM-DD format.');
    if (!DATE_RE.test(to || '') || !localDateToUtcIso(to, tz())) throw new AmsReportParamError('to must be a date in YYYY-MM-DD format.');
    if (to < from) throw new AmsReportParamError('The end date must not be before the start date.');
    const days = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
    if (days > MAX_RANGE_DAYS) throw new AmsReportParamError('The date range can be at most 3 years.');
    return { from, to, groupBy: groupBy === 'week' ? 'week' : 'month' };
}

const personSortKey = (p) => `${p.memberLastName || p.lastName || ''} ${p.memberFirstName || p.firstName || ''}`.toLowerCase();
const byName = (a, b) => personSortKey(a).localeCompare(personSortKey(b), undefined, { sensitivity: 'base' });

/** Load everything a report needs for a date range. */
async function loadContext(params) {
    const { from, to, groupBy } = parseParams(params);
    const prefs = await db.getPreferences();
    const region = prefs.amsHolidayRegion || 'none';
    const years = [];
    for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) years.push(y);
    const holidays = holidayMap(years, region);
    const schedule = buildDutySchedule({ from, to, timeZone: tz(), holidays, groupBy });

    const rangeStartIso = localDateToUtcIso(from, tz());
    const rangeEndIso = localDateToUtcIso(addDays(to, 1), tz());
    // Report windows end at 23:59:00 — extend each by a minute so the last minute of the day is covered.
    const coverage = (await db.getAmsCoverage()).map((c) => ({ start: Date.parse(c.start), end: Date.parse(c.end) + 60000 }));
    const covered = intersectSegments(schedule.segments, coverage);
    for (const p of schedule.periods) p.coveredSecs = 0;
    for (const s of covered) schedule.periods[s.period].coveredSecs += (s.end - s.start) / 1000;

    const people = new Map();
    for (const p of await db.getAmsPeople()) {
        people.set(p.employee_number, {
            employeeNumber: p.employee_number,
            firstName: p.first_name,
            lastName: p.last_name,
            memberId: p.member_id || null,
            memberName: p.member_name || null,
            memberRank: p.member_rank || null,
            memberFirstName: p.member_first_name || null,
            memberLastName: p.member_last_name || null,
        });
    }

    const events = new Map();
    for (const e of await db.getAmsEventsBetween(rangeStartIso, rangeEndIso)) {
        if (!events.has(e.employee_number)) events.set(e.employee_number, []);
        events.get(e.employee_number).push({
            status: e.status,
            group: statusGroup(e.status, e.reason),
            start: Date.parse(e.started_at),
            // Still current at the end of a report (23:59:00) → it also covers that last minute, like the coverage above.
            end: Date.parse(e.ended_at) + (e.is_open ? 60000 : 0),
            isSystem: !!e.is_system,
        });
    }

    const holidaysInRange = [...holidays.entries()].filter(([d]) => d >= from && d <= to).map(([date, name]) => ({ date, name }));
    const dutySecs = schedule.periods.reduce((t, p) => t + p.dutySecs, 0);
    const coveredSecs = schedule.periods.reduce((t, p) => t + p.coveredSecs, 0);
    return {
        from, to, groupBy, schedule, covered, people, events,
        meta: {
            generated: generatedDate(),
            from, to, groupBy,
            dutyRule: DUTY_RULE_TEXT,
            holidayRegion: (REGION_OPTIONS.find((r) => r.value === region) || REGION_OPTIONS[0]).label,
            holidays: holidaysInRange,
            minStatusSecs: MIN_STATUS_SECS,
            dutyHours: dutySecs / 3600,
            coveredHours: coveredSecs / 3600,
            periods: schedule.periods.map((p) => ({ key: p.key, from: p.from, to: p.to, dutyHours: p.dutySecs / 3600, coveredHours: p.coveredSecs / 3600 })),
        },
    };
}

/** A person's statuses as sorted, non-overlapping intervals; drops statuses shorter than minSecs. */
function cleanIntervals(list, { minSecs = MIN_STATUS_SECS, groups = null } = {}) {
    const out = [];
    let prevEnd = -Infinity;
    for (const e of list) {
        if ((e.end - e.start) / 1000 < minSecs) continue;
        const start = Math.max(e.start, prevEnd);
        if (e.end <= start) continue;
        prevEnd = e.end;
        if (groups && !groups.includes(e.group)) continue;
        out.push({ start, end: e.end, group: e.group });
    }
    return out;
}

/** First segment index whose end is after t. */
function lowerBound(segments, t) {
    let lo = 0;
    let hi = segments.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (segments[mid].end <= t) lo = mid + 1; else hi = mid;
    }
    return lo;
}

/** Seconds per period and status group of the intervals inside the segments. */
function sumByPeriod(intervals, segments, periodCount) {
    const sums = Array.from({ length: periodCount }, () => Object.fromEntries(GROUPS.map((g) => [g, 0])));
    for (const iv of intervals) {
        for (let i = lowerBound(segments, iv.start); i < segments.length && segments[i].start < iv.end; i++) {
            const s = segments[i];
            const secs = (Math.min(iv.end, s.end) - Math.max(iv.start, s.start)) / 1000;
            if (secs > 0) sums[s.period][iv.group] += secs;
        }
    }
    return sums;
}

function availabilityCell(g, coveredSecs) {
    const known = GROUPS.reduce((t, k) => t + g[k], 0);
    const available = g.available + g.incident;
    return {
        knownHours: known / 3600,
        availableHours: available / 3600,
        incidentHours: g.incident / 3600,
        standbyHours: g.standby / 3600,
        unavailableHours: (g.unavailable + g.other) / 3600,
        noDataHours: Math.max(0, coveredSecs - known) / 3600,
        pct: known > 0 ? (available / known) * 100 : null,
    };
}

function addCells(a, b) {
    const g = {};
    for (const k of GROUPS) g[k] = (a[k] || 0) + (b[k] || 0);
    return g;
}

/**
 * Availability by Member — share of duty time each member was available, per week or month.
 * @param {{ from, to, groupBy, sort: 'name'|'available' }} params
 */
async function getAmsAvailabilityReport(params) {
    const ctx = await loadContext(params);
    const { periods } = ctx.schedule;
    const totalCovered = periods.reduce((t, p) => t + p.coveredSecs, 0);
    const items = [];
    const brigade = periods.map(() => Object.fromEntries(GROUPS.map((g) => [g, 0])));

    for (const [emp, list] of ctx.events) {
        const sums = sumByPeriod(cleanIntervals(list), ctx.covered, periods.length);
        const total = sums.reduce(addCells, {});
        if (GROUPS.every((g) => !total[g])) continue;
        sums.forEach((g, i) => { brigade[i] = addCells(brigade[i], g); });
        items.push({
            ...(ctx.people.get(emp) || { employeeNumber: emp }),
            periods: sums.map((g, i) => availabilityCell(g, periods[i].coveredSecs)),
            total: availabilityCell(total, totalCovered),
        });
    }
    const sort = params.sort === 'available' ? 'available' : 'name';
    items.sort(sort === 'available'
        ? (a, b) => (b.total.pct ?? -1) - (a.total.pct ?? -1) || byName(a, b)
        : byName);

    const brigadeTotal = brigade.reduce(addCells, {});
    const pct = (g) => { const k = GROUPS.reduce((t, x) => t + g[x], 0); return k ? ((g.available + g.incident) / k) * 100 : null; };
    return {
        items,
        meta: {
            ...ctx.meta,
            sort,
            brigade: { periods: brigade.map(pct), total: pct(brigadeTotal) },
        },
    };
}

// ── Crew cover ─────────────────────────────────────────────────────────────

const offsetCache = new Map();
function tzOffsetMs(ms) {
    const hourKey = Math.floor(ms / 3600000);
    if (!offsetCache.has(hourKey)) {
        const parts = {};
        for (const { type, value } of new Intl.DateTimeFormat('en-US', {
            timeZone: tz(), hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
        }).formatToParts(new Date(hourKey * 3600000))) parts[type] = value;
        const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute);
        offsetCache.set(hourKey, asUtc - hourKey * 3600000);
    }
    return offsetCache.get(hourKey);
}

/**
 * Crew Cover — how many members were available at the same time during duty time.
 * @param {{ from, to, groupBy, minCrew }} params
 */
async function getAmsCrewCoverReport(params) {
    const minCrew = Math.min(Math.max(parseInt(params.minCrew, 10) || 4, 1), 30);
    const ctx = await loadContext(params);
    const { periods, days } = ctx.schedule;

    const people = [...ctx.events.values()]
        .map((list) => cleanIntervals(list, { groups: ['available', 'incident'] }))
        .filter((l) => l.length);
    const pointers = people.map(() => 0);

    const stats = periods.map(() => ({ secs: 0, crewSecs: 0, atLeastSecs: 0, minCrew: null, maxCrew: null, hist: [0, 0, 0, 0, 0, 0, 0] }));
    const heat = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ secs: 0, crewSecs: 0 })));
    const runs = [];
    let run = null;

    for (const seg of ctx.covered) {
        for (let t = seg.start; t < seg.end; t += SAMPLE_MS) {
            const w = Math.min(SAMPLE_MS, seg.end - t);
            const mid = t + w / 2;
            let crew = 0;
            for (let i = 0; i < people.length; i++) {
                const list = people[i];
                while (pointers[i] < list.length && list[pointers[i]].end <= mid) pointers[i]++;
                if (pointers[i] < list.length && list[pointers[i]].start <= mid) crew++;
            }
            const secs = w / 1000;
            const st = stats[seg.period];
            st.secs += secs;
            st.crewSecs += crew * secs;
            if (crew >= minCrew) st.atLeastSecs += secs;
            st.hist[Math.min(crew, 6)] += secs;
            st.minCrew = st.minCrew === null ? crew : Math.min(st.minCrew, crew);
            st.maxCrew = st.maxCrew === null ? crew : Math.max(st.maxCrew, crew);

            const local = new Date(mid + tzOffsetMs(mid));
            const dow = (local.getUTCDay() + 6) % 7;            // Monday = 0
            const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
            const weekdayDaytime = dow < 5 && minutes >= 390 && minutes < 1050;
            if (!(days[seg.day].type === 'holiday' && weekdayDaytime)) {
                const cell = heat[dow][local.getUTCHours()];
                cell.secs += secs;
                cell.crewSecs += crew * secs;
            }

            if (crew < minCrew) {
                if (run && run.end === t) {
                    run.end = t + w;
                    run.lowest = Math.min(run.lowest, crew);
                } else {
                    if (run) runs.push(run);
                    run = { start: t, end: t + w, lowest: crew };
                }
            } else if (run) {
                runs.push(run);
                run = null;
            }
        }
    }
    if (run) runs.push(run);

    const items = periods.map((p, i) => {
        const s = stats[i];
        return {
            key: p.key, from: p.from, to: p.to,
            dutyHours: p.dutySecs / 3600,
            coveredHours: s.secs / 3600,
            avgCrew: s.secs ? s.crewSecs / s.secs : null,
            pctAtLeastMin: s.secs ? (s.atLeastSecs / s.secs) * 100 : null,
            hoursBelowMin: (s.secs - s.atLeastSecs) / 3600,
            minCrew: s.minCrew,
            maxCrew: s.maxCrew,
            histPct: s.secs ? s.hist.map((h) => (h / s.secs) * 100) : null,
        };
    });
    const total = stats.reduce((a, s) => ({
        secs: a.secs + s.secs, crewSecs: a.crewSecs + s.crewSecs, atLeastSecs: a.atLeastSecs + s.atLeastSecs,
        hist: a.hist.map((h, k) => h + s.hist[k]),
    }), { secs: 0, crewSecs: 0, atLeastSecs: 0, hist: [0, 0, 0, 0, 0, 0, 0] });

    const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
    const weakest = runs
        .filter((r) => (r.end - r.start) / 1000 >= MIN_WEAK_RUN_SECS)
        .sort((a, b) => (b.end - b.start) - (a.end - a.start))
        .slice(0, 10)
        .map((r) => ({ start: iso(r.start), end: iso(r.end), hours: (r.end - r.start) / 3600000, lowestCrew: r.lowest }));

    return {
        items,
        meta: {
            ...ctx.meta,
            minCrew,
            peopleCount: people.length,
            total: {
                coveredHours: total.secs / 3600,
                avgCrew: total.secs ? total.crewSecs / total.secs : null,
                pctAtLeastMin: total.secs ? (total.atLeastSecs / total.secs) * 100 : null,
                hoursBelowMin: (total.secs - total.atLeastSecs) / 3600,
                histPct: total.secs ? total.hist.map((h) => (h / total.secs) * 100) : null,
            },
            heatmap: heat.map((row) => row.map((c) => (c.secs ? Math.round((c.crewSecs / c.secs) * 10) / 10 : null))),
            weakest,
        },
    };
}

// ── Turnouts ───────────────────────────────────────────────────────────────

const isResponding = (status) => /^responding\b/i.test(status);
const isArrived = (status) => /^arrived\b/i.test(status);

/**
 * Incident Turnouts — callouts during duty time, worked out from the incident statuses.
 * @param {{ from, to, groupBy, sort: 'name'|'turnouts' }} params
 */
async function getAmsTurnoutReport(params) {
    const ctx = await loadContext(params);
    const { segments, days, periods } = ctx.schedule;
    const rangeStart = segments.length ? Date.parse(localDateToUtcIso(ctx.from, tz())) : 0;
    const rangeEnd = Date.parse(localDateToUtcIso(addDays(ctx.to, 1), tz()));

    const incidents = [];
    for (const [emp, list] of ctx.events) {
        for (const e of list) if (e.group === 'incident') incidents.push({ emp, ...e });
    }
    incidents.sort((a, b) => a.start - b.start);

    const clusters = [];
    for (const e of incidents) {
        const last = clusters[clusters.length - 1];
        if (last && e.start <= last.end + CALLOUT_GAP_MS) {
            last.events.push(e);
            last.end = Math.max(last.end, e.end);
        } else {
            clusters.push({ start: e.start, end: e.end, events: [e] });
        }
    }

    const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
    const callouts = [];
    const perPerson = new Map();
    for (const c of clusters) {
        if (c.start < rangeStart || c.start >= rangeEnd) continue;
        const segIdx = findSegment(segments, c.start);
        if (segIdx < 0) continue;                          // callout outside duty time — ignored
        const responders = new Map();
        for (const e of c.events) {
            const r = responders.get(e.emp) || { responding: null, arrived: null };
            responders.set(e.emp, r);
            if (e.end === e.start) continue;   // zero-length AMS artefact: counts as a turnout, not as a time
            if (isResponding(e.status) && (r.responding === null || e.start < r.responding)) r.responding = e.start;
            if (isArrived(e.status) && (r.arrived === null || e.start < r.arrived)) r.arrived = e.start;
            responders.set(e.emp, r);
        }
        const arrivals = [...responders.values()].map((r) => r.arrived).filter((a) => a !== null);
        const day = days[segments[segIdx].day];
        const callout = {
            start: iso(c.start),
            end: iso(c.end),
            period: segments[segIdx].period,
            dayType: day.type,
            holiday: day.holiday || null,
            responders: [...responders.keys()],
            firstArrivalSecs: arrivals.length ? (Math.min(...arrivals) - c.start) / 1000 : null,
        };
        callouts.push(callout);
        for (const [emp, r] of responders) {
            const p = perPerson.get(emp) || { turnouts: 0, arriveSecs: [] };
            p.turnouts++;
            if (r.responding !== null && r.arrived !== null && r.arrived >= r.responding) p.arriveSecs.push((r.arrived - r.responding) / 1000);
            perPerson.set(emp, p);
        }
    }

    const items = [];
    for (const emp of ctx.events.keys()) {
        const p = perPerson.get(emp) || { turnouts: 0, arriveSecs: [] };
        items.push({
            ...(ctx.people.get(emp) || { employeeNumber: emp }),
            turnouts: p.turnouts,
            pctOfCallouts: callouts.length ? (p.turnouts / callouts.length) * 100 : null,
            avgArriveSecs: p.arriveSecs.length ? p.arriveSecs.reduce((a, b) => a + b, 0) / p.arriveSecs.length : null,
        });
    }
    const sort = params.sort === 'turnouts' ? 'turnouts' : 'name';
    items.sort(sort === 'turnouts' ? (a, b) => b.turnouts - a.turnouts || byName(a, b) : byName);

    const names = new Map(items.map((i) => [i.employeeNumber, i]));
    return {
        items,
        meta: {
            ...ctx.meta,
            sort,
            calloutGapMinutes: CALLOUT_GAP_MS / 60000,
            calloutsPerPeriod: periods.map((_, i) => callouts.filter((c) => c.period === i).length),
            callouts: callouts.map((c) => ({
                ...c,
                responders: c.responders.map((emp) => names.get(emp) || { employeeNumber: emp }),
            })),
        },
    };
}

module.exports = {
    getAmsAvailabilityReport,
    getAmsCrewCoverReport,
    getAmsTurnoutReport,
    AmsReportParamError,
    // exported for tests
    cleanIntervals,
    sumByPeriod,
    parseParams,
};
