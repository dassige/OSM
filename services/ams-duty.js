// services/ams-duty.js — brigade duty time for the AMS availability reports. Pure.
//
// The brigade is on duty every weekday from 17:30 to 06:30 the next morning,
// all weekend and all public holidays. Put the other way round: the only time
// NOT on duty is weekday daytime, 06:30–17:30, on days that are not public
// holidays. AMS statuses recorded outside duty time are ignored by every report.
//
// The schedule is built per local day (brigade timezone, DST-safe):
//   weekend / public holiday → [00:00, 24:00)
//   other weekday            → [00:00, 06:30) and [17:30, 24:00)
// and each piece is tagged with the report period (week or month) it falls in.

'use strict';

const { parseDateTime } = require('./ams-parser');

const DUTY_DAY_END = { h: 6, m: 30 };      // weekday duty ends 06:30
const DUTY_NIGHT_START = { h: 17, m: 30 }; // weekday duty starts 17:30
const DUTY_RULE_TEXT = 'Only duty time is counted: weekdays from 17:30 to 06:30 the next morning, all weekend and all public holidays. '
    + 'AMS statuses recorded outside duty time (weekdays 06:30–17:30, except public holidays) are not considered.';

const pad = (n) => String(n).padStart(2, '0');
const dateOnly = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** Local wall-clock time of a "YYYY-MM-DD" day → UTC ms. */
function localMs(dateStr, h, m, timeZone) {
    const [y, mo, d] = dateStr.split('-');
    return parseDateTime(`${d}/${mo}/${y} ${pad(h)}:${pad(m)}:00`, timeZone);
}

/** "YYYY-MM-DD" days from `from` to `to` inclusive. */
function eachDay(from, to) {
    const out = [];
    const [fy, fm, fd] = from.split('-').map(Number);
    for (let d = new Date(Date.UTC(fy, fm - 1, fd)); dateOnly(d) <= to; d = new Date(d.getTime() + 86400000)) out.push(dateOnly(d));
    return out;
}

/** Period key for a day: ISO-week Monday ("YYYY-MM-DD") or month ("YYYY-MM"). */
function periodKey(day, groupBy) {
    if (groupBy === 'month') return day.slice(0, 7);
    const [y, m, d] = day.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const back = (dt.getUTCDay() + 6) % 7; // days since Monday
    return dateOnly(new Date(dt.getTime() - back * 86400000));
}

/**
 * Duty schedule between two local dates (inclusive).
 *
 * @param {{ from: string, to: string, timeZone: string, holidays: Map<string,string>, groupBy?: 'week'|'month' }} opts
 * @returns {{ periods: Array<{ key, from, to, dutySecs }>,
 *             days: Array<{ date, type: 'weekday'|'weekend'|'holiday', holiday?: string }>,
 *             segments: Array<{ start: number, end: number, period: number, day: number }> }}
 *          segments are sorted, non-overlapping UTC-ms intervals of duty time.
 */
function buildDutySchedule({ from, to, timeZone, holidays, groupBy = 'month' }) {
    const periods = [];
    const periodIndex = new Map();
    const days = [];
    const segments = [];

    for (const day of eachDay(from, to)) {
        const key = periodKey(day, groupBy);
        if (!periodIndex.has(key)) {
            periodIndex.set(key, periods.length);
            periods.push({ key, from: day, to: day, dutySecs: 0 });
        }
        const pIdx = periodIndex.get(key);
        periods[pIdx].to = day;

        const [y, m, d] = day.split('-').map(Number);
        const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
        const next = dateOnly(new Date(Date.UTC(y, m - 1, d + 1)));
        const dayStart = localMs(day, 0, 0, timeZone);
        const dayEnd = localMs(next, 0, 0, timeZone);
        const holiday = holidays && holidays.get(day);
        const type = holiday ? 'holiday' : (dow === 0 || dow === 6 ? 'weekend' : 'weekday');
        days.push({ date: day, type, ...(holiday ? { holiday } : {}) });
        const dIdx = days.length - 1;

        const pieces = type === 'weekday'
            ? [[dayStart, localMs(day, DUTY_DAY_END.h, DUTY_DAY_END.m, timeZone)],
               [localMs(day, DUTY_NIGHT_START.h, DUTY_NIGHT_START.m, timeZone), dayEnd]]
            : [[dayStart, dayEnd]];
        for (const [start, end] of pieces) {
            if (end <= start) continue;
            segments.push({ start, end, period: pIdx, day: dIdx });
            periods[pIdx].dutySecs += (end - start) / 1000;
        }
    }
    return { periods, days, segments };
}

/** Intersect sorted segments with sorted, non-overlapping intervals [{start,end}] (ms). Keeps segment tags. */
function intersectSegments(segments, intervals) {
    const out = [];
    let j = 0;
    for (const s of segments) {
        while (j < intervals.length && intervals[j].end <= s.start) j++;
        for (let k = j; k < intervals.length && intervals[k].start < s.end; k++) {
            const start = Math.max(s.start, intervals[k].start);
            const end = Math.min(s.end, intervals[k].end);
            if (end > start) out.push({ ...s, start, end });
        }
    }
    return out;
}

/** Index of the segment containing t (ms), or -1. */
function findSegment(segments, t) {
    let lo = 0;
    let hi = segments.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (t < segments[mid].start) hi = mid - 1;
        else if (t >= segments[mid].end) lo = mid + 1;
        else return mid;
    }
    return -1;
}

module.exports = { buildDutySchedule, intersectSegments, findSegment, periodKey, eachDay, DUTY_RULE_TEXT };
