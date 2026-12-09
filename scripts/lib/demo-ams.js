// scripts/lib/demo-ams.js — fictional FENZ AMS "Availability Detail Report" for demo databases.
//
// Pure: builds the CSV text only (same layout as the real AMS export, local times),
// so the demo data goes through the real parser and import. Deterministic for a seed.
//
// Each person gets a habit profile (how often they are available, whether they work
// weekday days, evening/weekend patterns, leave spells, the odd standby and quick
// toggle). Callouts (~2 a week) are then laid over the timeline: members who are
// available at the time respond with "Responding to brigade" → "Arrived at brigade",
// and AMS's "Threshold Worker" sets them back to Available afterwards.

'use strict';

const SLOT = 300;                       // seconds — the base timeline is built in 5-minute slots
const DAY = 86400;
const HEADER = 'BrigadeName,FirstName,LastName,EmployeeNumber,FromDate,ToDate,Status,ReasonOfChange,ProfileUpdatedBy,ProfileUpdatedDate,CalendarUpdatedDate,CalendarUpdatedBy';

/** Small deterministic PRNG (mulberry32). */
function rng(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// "Wall-clock" seconds: local date/time stored as if it were UTC (no timezone maths needed
// here — the CSV carries local times and the importer converts them).
const wall = (dateStr, h = 0, m = 0, s = 0) => {
    const [y, mo, d] = dateStr.split('-').map(Number);
    return Date.UTC(y, mo - 1, d, h, m, s) / 1000;
};
const pad = (n) => String(n).padStart(2, '0');
function fmt(sec) {
    const d = new Date(sec * 1000);
    return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}
function fmtHeader(sec, endOfDay) {
    const d = new Date(sec * 1000);
    return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${endOfDay ? '11:59 PM' : '12:00 AM'}`;
}
const hourOf = (sec) => new Date(sec * 1000).getUTCHours();
const dowOf = (sec) => new Date(sec * 1000).getUTCDay();   // 0 = Sunday

/** Base status per 5-minute slot for one person. */
function baseSlots(start, slots, rand, profile) {
    const out = new Array(slots);
    const leave = [];
    for (let k = 0; k < profile.leaveSpells; k++) {
        const from = Math.floor(rand() * slots);
        leave.push([from, from + Math.floor((3 + rand() * 11) * DAY / SLOT)]);
    }
    let dayPlan = null;
    for (let i = 0; i < slots; i++) {
        const t = start + i * SLOT;
        const minuteOfDay = (t % DAY) / 60;
        if (minuteOfDay === 0 || !dayPlan) {
            const dow = dowOf(t);
            const weekend = dow === 0 || dow === 6;
            const r = () => rand();
            const prevNightOn = dayPlan ? dayPlan.nightOn : null;
            dayPlan = {
                weekend,
                workStart: 7 * 60 + Math.floor((r() - 0.5) * 80),
                workEnd: 17 * 60 + 15 + Math.floor((r() - 0.5) * 90),
                nightOn: r() < profile.p,
                eveningFrom: r() < 0.25 ? 19 * 60 + Math.floor(r() * 180) : 17 * 60 + 30 + Math.floor((r() - 0.5) * 60),
                weekendBlocks: Array.from({ length: 4 }, () => r() < profile.p * 0.95),
                standbyAt: r() < 0.012 ? 9 * 60 + Math.floor(r() * 600) : null,
                standbyLen: 60 + Math.floor(r() * 120),
            };
            // the small hours continue the previous evening's choice
            dayPlan.morningOn = prevNightOn === null ? dayPlan.nightOn : prevNightOn;
        }
        let status;
        if (leave.some(([a, b]) => i >= a && i < b)) {
            status = 'Unavailable';
        } else if (dayPlan.standbyAt !== null && minuteOfDay >= dayPlan.standbyAt && minuteOfDay < dayPlan.standbyAt + dayPlan.standbyLen) {
            status = 'Standby';
        } else if (dayPlan.weekend) {
            status = dayPlan.weekendBlocks[Math.floor(minuteOfDay / 360)] ? 'Available' : 'Unavailable';
        } else if (profile.worker && minuteOfDay >= dayPlan.workStart && minuteOfDay < dayPlan.workEnd) {
            status = 'Unavailable';
        } else if (!profile.worker && minuteOfDay >= 8 * 60 && minuteOfDay < 17 * 60) {
            status = rand() < 0.002 ? (out[i - 1] === 'Available' ? 'Unavailable' : 'Available') : (out[i - 1] || 'Available');
        } else if (minuteOfDay < 6 * 60 + 30) {
            status = dayPlan.morningOn ? 'Available' : 'Unavailable';
        } else if (minuteOfDay >= dayPlan.eveningFrom) {
            status = dayPlan.nightOn ? 'Available' : 'Unavailable';
        } else {
            status = out[i - 1] || 'Unavailable';
        }
        // No changes between 02:00 and 03:00 — that hour does not exist / repeats on DST days.
        if (hourOf(t) === 2 && i > 0) status = out[i - 1];
        out[i] = status;
    }
    return out;
}

/** Slots → segments [{ start, end, status, by, reason }], with random seconds on each change. */
function toSegments(start, slots, rand, who) {
    const segs = [];
    for (let i = 0; i < slots.length; i++) {
        if (i > 0 && slots[i] === slots[i - 1]) continue;
        const t = start + i * SLOT + (i === 0 ? 0 : Math.floor(rand() * (SLOT - 1)));
        if (segs.length) segs[segs.length - 1].end = t;
        segs.push({ start: t, end: null, status: slots[i], by: who, reason: 'Status override' });
    }
    segs[segs.length - 1].end = start + slots.length * SLOT;
    return segs;
}

/** Replace [from, to) of a person's timeline with new segments (statuses after `to` continue). */
function overlay(segs, from, to, inserted) {
    const out = [];
    for (const s of segs) {
        if (s.end <= from || s.start >= to) { out.push(s); continue; }
        if (s.start < from) out.push({ ...s, end: from });
        if (s.end > to) out.push({ ...s, start: to, by: s.status === 'Available' ? 'Threshold Worker' : s.by });
    }
    out.push(...inserted);
    return out.sort((a, b) => a.start - b.start);
}

const statusAt = (segs, t) => (segs.find((s) => s.start <= t && t < s.end) || {}).status;

/**
 * @param {{ people: Array<{ employeeNumber: string, firstName: string, lastName: string }>,
 *           from: string, to: string, brigade?: string, seed?: number }} options
 *        from/to: inclusive local dates "YYYY-MM-DD"
 * @returns {{ csv: string, rowCount: number, calloutCount: number }}
 */
function buildDemoAmsCsv({ people, from, to, brigade = 'Demo Station', seed = 42 }) {
    if (!people.length) throw new Error('No people to generate AMS data for.');
    const start = wall(from);
    const end = wall(to) + DAY;                      // exclusive; the file shows 23:59:00
    const slots = Math.round((end - start) / SLOT);
    const shown = end - 60;                          // the report's End Date (23:59:00)

    const timelines = people.map((p, idx) => {
        const rand = rng(seed * 1000 + idx + 1);
        const profile = {
            p: 0.3 + rand() * 0.65,
            worker: rand() < 0.8,
            leaveSpells: Math.floor(rand() * 3),
            responder: 0.45 + rand() * 0.4,
            officer: rand() < 0.2,
        };
        const who = `${p.firstName} ${p.lastName}`.trim();
        const segs = toSegments(start, baseSlots(start, slots, rand, profile), rand, who);
        // a few quick toggles (AMS artefacts the importer must cope with)
        for (let k = 0; k < 3; k++) {
            const t = start + Math.floor(rand() * (slots - 2)) * SLOT + 60;
            if (hourOf(t) === 2) continue;
            const cur = statusAt(segs, t);
            const flip = cur === 'Available' ? 'Unavailable' : 'Available';
            const s = segs.find((x) => x.start <= t && t < x.end);
            if (!s || s.end - t < 120) continue;
            const blip = 1 + Math.floor(rand() * 15);
            segs.splice(segs.indexOf(s), 1,
                { ...s, end: t },
                { ...s, start: t, end: t + blip, status: flip },
                { ...s, start: t + blip });
        }
        return { person: p, who, profile, segs, rand };
    });

    // Callouts: ~2 a week, more in the evening and at weekends.
    const callRand = rng(seed * 7919 + 13);
    const days = (end - start) / DAY;
    const calloutCount = Math.round((days / 7) * 2);
    let made = 0;
    for (let n = 0; n < calloutCount * 3 && made < calloutCount; n++) {
        const day = Math.floor(callRand() * days);
        const hour = callRand() < 0.6 ? 17 + Math.floor(callRand() * 7) : Math.floor(callRand() * 24);
        const T = start + day * DAY + hour * 3600 + Math.floor(callRand() * 3600);
        const length = 1200 + Math.floor(callRand() * 5400);   // 20–110 min
        if (T + length + 900 >= end || [T, T + length + 900].some((x) => hourOf(x) === 2) || hourOf(T) === 1) continue;
        const available = timelines.filter((tl) => statusAt(tl.segs, T) === 'Available');
        let responders = available.filter((tl) => tl.rand() < tl.profile.responder);
        if (!responders.length && available.length) responders = [available[0]];
        if (!responders.length) continue;
        for (const tl of responders) {
            const r1 = T + Math.floor(tl.rand() * 180);
            const r2 = r1 + 90 + Math.floor(tl.rand() * 420);
            const stop = T + length;
            const where = tl.profile.officer && tl.rand() < 0.5 ? 'incident' : 'brigade';
            tl.segs = overlay(tl.segs, r1, stop, [
                { start: r1, end: r2, status: `Responding to ${where}`, by: tl.who, reason: 'On incident' },
                { start: r2, end: stop, status: `Arrived at ${where}`, by: tl.who, reason: 'On incident' },
            ]);
        }
        made++;
    }

    const lines = [`Brigade: ${brigade}`, `Start Date: ${fmtHeader(start, false)}`, `End Date: ${fmtHeader(shown, true)}`, '', HEADER];
    for (const tl of timelines) {
        const p = tl.person;
        const segs = tl.segs.filter((s) => s.end > s.start && s.start < shown);
        segs.forEach((s, i) => {
            const isFirst = i === 0;
            const isLast = i === segs.length - 1;
            const fromSec = isFirst ? start : s.start;
            const toSec = isLast ? shown : s.end;
            // the first row's real start is earlier than the report — AMS puts it in ProfileUpdatedDate
            const profileUpdated = isFirst ? start - 3600 * (2 + Math.floor(tl.rand() * 200)) : s.start;
            lines.push([brigade, p.firstName, p.lastName, p.employeeNumber, fmt(fromSec), fmt(toSec), s.status, s.reason,
                s.by, fmt(profileUpdated), '" "', ''].join(','));
        });
    }
    return { csv: lines.join('\n') + '\n', rowCount: lines.length - 5, calloutCount: made };
}

module.exports = { buildDemoAmsCsv };
