// services/nz-holidays.js — New Zealand public holidays (Holidays Act 2003), pure.
//
// Returns the weekday dates on which each holiday is observed. When a holiday
// falls on a weekend it is "Mondayised" (moved to the next working day). The
// weekend date itself is not returned — for AMS duty time it makes no
// difference, because weekends are on duty all day anyway.
//
// Matariki dates are set by Te Kāhui o Matariki Public Holiday Act 2022
// (Schedule 1). Only the dates confirmed by MBIE are listed — add later years
// from the Act's schedule when needed.
//
// Regional anniversary days follow the usual observance rules published by
// Employment New Zealand; the region is chosen by the superadmin.

'use strict';

const MATARIKI = {
    2022: '2022-06-24', 2023: '2023-07-14', 2024: '2024-06-28', 2025: '2025-06-20',
    2026: '2026-07-10', 2027: '2027-06-25', 2028: '2028-07-14', 2029: '2029-07-06',
    2030: '2030-06-21', 2031: '2031-07-11', 2032: '2032-07-02', 2033: '2033-06-24',
    2034: '2034-07-07', 2035: '2035-06-29',
};

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const utc = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
const isWeekend = (d) => d.getUTCDay() === 0 || d.getUTCDay() === 6;

/** Easter Sunday (Gregorian, anonymous algorithm). */
function easterSunday(year) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return utc(year, month, day);
}

/** n-th (1-based) given weekday (0 = Sunday) of a month. */
function nthWeekday(year, month, weekday, n) {
    const first = utc(year, month, 1);
    const offset = (weekday - first.getUTCDay() + 7) % 7;
    return addDays(first, offset + (n - 1) * 7);
}

/** Monday nearest a date: Tue–Thu → the Monday before, Fri–Sun → the Monday after. */
function nearestMonday(d) {
    const shift = { 0: 1, 1: 0, 2: -1, 3: -2, 4: -3, 5: 3, 6: 2 }[d.getUTCDay()];
    return addDays(d, shift);
}

/** A single holiday moved to Monday when it falls on a weekend. */
function mondayised(d) {
    if (d.getUTCDay() === 6) return { date: addDays(d, 2), moved: true };
    if (d.getUTCDay() === 0) return { date: addDays(d, 1), moved: true };
    return { date: d, moved: false };
}

/** Two consecutive holidays (New Year / Christmas pairs): weekend ones move to the next free weekdays. */
function mondayisedPair(d1, d2) {
    const taken = new Set([d1, d2].filter((d) => !isWeekend(d)).map(iso));
    return [d1, d2].map((d) => {
        if (!isWeekend(d)) return { date: d, moved: false };
        let next = addDays(d2, 1);
        while (isWeekend(next) || taken.has(iso(next))) next = addDays(next, 1);
        taken.add(iso(next));
        return { date: next, moved: true };
    });
}

const REGIONS = {
    none: { label: 'None (national holidays only)' },
    auckland: { label: 'Auckland Anniversary Day', rule: (y) => nearestMonday(utc(y, 1, 29)) },
    wellington: { label: 'Wellington Anniversary Day', rule: (y) => nearestMonday(utc(y, 1, 22)) },
    nelson: { label: 'Nelson Anniversary Day', rule: (y) => nearestMonday(utc(y, 2, 1)) },
    taranaki: { label: 'Taranaki Anniversary Day', rule: (y) => nthWeekday(y, 3, 1, 2) },
    otago: {
        label: 'Otago Anniversary Day',
        rule: (y) => {
            const d = nearestMonday(utc(y, 3, 23));
            return iso(d) === iso(addDays(easterSunday(y), 1)) ? addDays(d, 1) : d;
        },
    },
    southland: { label: 'Southland Anniversary Day', rule: (y) => addDays(easterSunday(y), 2) },
    'south-canterbury': { label: 'South Canterbury Anniversary Day', rule: (y) => nthWeekday(y, 9, 1, 4) },
    'hawkes-bay': { label: "Hawke's Bay Anniversary Day", rule: (y) => addDays(nthWeekday(y, 10, 1, 4), -3) },
    marlborough: { label: 'Marlborough Anniversary Day', rule: (y) => addDays(nthWeekday(y, 10, 1, 4), 7) },
    canterbury: { label: 'Canterbury Anniversary Day (Show Day)', rule: (y) => addDays(nthWeekday(y, 11, 2, 1), 10) },
    westland: { label: 'Westland Anniversary Day', rule: (y) => nearestMonday(utc(y, 12, 1)) },
    'chatham-islands': { label: 'Chatham Islands Anniversary Day', rule: (y) => nearestMonday(utc(y, 11, 30)) },
};

/**
 * Observed public holidays of a year.
 * @param {number} year
 * @param {string} [region] key of REGIONS (default 'none')
 * @returns {Array<{ date: string, name: string }>} sorted by date
 */
function getNzPublicHolidays(year, region = 'none') {
    const list = [];
    const push = ({ date, moved }, name) => list.push({ date: iso(date), name: moved ? `${name} (observed)` : name });

    const [ny1, ny2] = mondayisedPair(utc(year, 1, 1), utc(year, 1, 2));
    push(ny1, "New Year's Day");
    push(ny2, "Day after New Year's Day");
    push(mondayised(utc(year, 2, 6)), 'Waitangi Day');
    const easter = easterSunday(year);
    push({ date: addDays(easter, -2), moved: false }, 'Good Friday');
    push({ date: addDays(easter, 1), moved: false }, 'Easter Monday');
    push(mondayised(utc(year, 4, 25)), 'ANZAC Day');
    push({ date: nthWeekday(year, 6, 1, 1), moved: false }, "King's Birthday");
    if (MATARIKI[year]) {
        const [y, m, d] = MATARIKI[year].split('-').map(Number);
        push({ date: utc(y, m, d), moved: false }, 'Matariki');
    }
    push({ date: nthWeekday(year, 10, 1, 4), moved: false }, 'Labour Day');
    const [xmas, boxing] = mondayisedPair(utc(year, 12, 25), utc(year, 12, 26));
    push(xmas, 'Christmas Day');
    push(boxing, 'Boxing Day');

    const reg = REGIONS[region];
    if (reg && reg.rule) push({ date: reg.rule(year), moved: false }, reg.label);

    return list.sort((a, b) => a.date.localeCompare(b.date));
}

/** Holidays of several years as a Map date → name. */
function holidayMap(years, region) {
    const map = new Map();
    for (const y of years) for (const h of getNzPublicHolidays(y, region)) map.set(h.date, h.name);
    return map;
}

const REGION_OPTIONS = Object.entries(REGIONS).map(([value, r]) => ({ value, label: r.label }));
const MATARIKI_LAST_YEAR = Math.max(...Object.keys(MATARIKI).map(Number));

module.exports = { getNzPublicHolidays, holidayMap, easterSunday, REGION_OPTIONS, MATARIKI_LAST_YEAR, isValidRegion: (r) => r in REGIONS };
