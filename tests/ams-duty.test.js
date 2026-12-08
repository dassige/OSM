// tests/ams-duty.test.js — NZ public holidays and the brigade duty schedule (pure).

const { getNzPublicHolidays, holidayMap, isValidRegion } = require('../services/nz-holidays');
const { buildDutySchedule, intersectSegments, findSegment, periodKey } = require('../services/ams-duty');

const TZ = 'Pacific/Auckland';
const H = 3600000;

describe('getNzPublicHolidays', () => {
    it('lists the 2026 holidays with Auckland Anniversary Day and Mondayised dates', () => {
        expect(getNzPublicHolidays(2026, 'auckland')).toEqual([
            { date: '2026-01-01', name: "New Year's Day" },
            { date: '2026-01-02', name: "Day after New Year's Day" },
            { date: '2026-01-26', name: 'Auckland Anniversary Day' },
            { date: '2026-02-06', name: 'Waitangi Day' },
            { date: '2026-04-03', name: 'Good Friday' },
            { date: '2026-04-06', name: 'Easter Monday' },
            { date: '2026-04-27', name: 'ANZAC Day (observed)' },
            { date: '2026-06-01', name: "King's Birthday" },
            { date: '2026-07-10', name: 'Matariki' },
            { date: '2026-10-26', name: 'Labour Day' },
            { date: '2026-12-25', name: 'Christmas Day' },
            { date: '2026-12-28', name: 'Boxing Day (observed)' },
        ]);
    });

    it('moves a Sunday Christmas behind a Monday Boxing Day (2022)', () => {
        const h = holidayMap([2022], 'none');
        expect(h.get('2022-12-26')).toBe('Boxing Day');
        expect(h.get('2022-12-27')).toBe('Christmas Day (observed)');
    });

    it('moves both New Year holidays when they fall on a weekend (2022)', () => {
        const h = holidayMap([2022], 'none');
        expect(h.get('2022-01-03')).toBe("New Year's Day (observed)");
        expect(h.get('2022-01-04')).toBe("Day after New Year's Day (observed)");
    });

    it('adds no anniversary day for region none, and knows the regions', () => {
        expect(getNzPublicHolidays(2026, 'none').some((h) => /Anniversary/.test(h.name))).toBe(false);
        expect(holidayMap([2026], 'canterbury').get('2026-11-13')).toMatch(/Canterbury/);
        expect(isValidRegion('auckland')).toBe(true);
        expect(isValidRegion('atlantis')).toBe(false);
    });
});

describe('buildDutySchedule', () => {
    // Fri 9 Jan 2026 → Mon 12 Jan 2026 (NZDT, +13), with a made-up holiday on Monday.
    const schedule = buildDutySchedule({
        from: '2026-01-09', to: '2026-01-12', timeZone: TZ, holidays: new Map([['2026-01-12', 'Test Holiday']]), groupBy: 'week',
    });

    it('covers weekday nights, whole weekends and whole holidays', () => {
        const hoursPerDay = schedule.days.map((d, i) => schedule.segments
            .filter((s) => s.day === i).reduce((t, s) => t + (s.end - s.start) / H, 0));
        expect(schedule.days.map((d) => d.type)).toEqual(['weekday', 'weekend', 'weekend', 'holiday']);
        expect(hoursPerDay).toEqual([13, 24, 24, 24]);
        // Friday: 00:00–06:30 and 17:30–24:00 local
        expect(new Date(schedule.segments[0].end).toISOString()).toBe('2026-01-08T17:30:00.000Z');
        expect(new Date(schedule.segments[1].start).toISOString()).toBe('2026-01-09T04:30:00.000Z');
    });

    it('groups days into ISO weeks starting on Monday', () => {
        expect(schedule.periods.map((p) => [p.key, p.from, p.to])).toEqual([
            ['2026-01-05', '2026-01-09', '2026-01-11'],
            ['2026-01-12', '2026-01-12', '2026-01-12'],
        ]);
        expect(periodKey('2026-03-15', 'month')).toBe('2026-03');
    });

    it('handles the daylight saving changes (25-hour and 23-hour Sundays)', () => {
        const dst = buildDutySchedule({ from: '2026-04-05', to: '2026-04-05', timeZone: TZ, holidays: new Map() });
        expect(dst.periods[0].dutySecs / 3600).toBe(25);
        const spring = buildDutySchedule({ from: '2026-09-27', to: '2026-09-27', timeZone: TZ, holidays: new Map() });
        expect(spring.periods[0].dutySecs / 3600).toBe(23);
    });

    it('intersects segments with coverage and finds the segment of a time', () => {
        const cover = [{ start: Date.parse('2026-01-09T00:00:00Z'), end: Date.parse('2026-01-09T12:00:00Z') }];
        const cut = intersectSegments(schedule.segments, cover);
        expect(cut.reduce((t, s) => t + (s.end - s.start) / H, 0)).toBe(7.5); // Fri 17:30–24:00 + Sat 00:00–01:00
        expect(findSegment(schedule.segments, Date.parse('2026-01-08T20:00:00Z'))).toBe(-1); // Fri 09:00 local — off duty
        expect(findSegment(schedule.segments, Date.parse('2026-01-09T06:00:00Z'))).toBe(1);  // Fri 19:00 local
    });
});
