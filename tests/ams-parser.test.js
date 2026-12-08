// tests/ams-parser.test.js — FENZ AMS availability CSV parser (pure, no DB).
// Fixtures in tests/fixtures/ams/ are synthetic (fictional names and numbers).

const fs = require('fs');
const path = require('path');
const {
    parseAmsCsv, parseCsvText, parseDateTime, localDateToUtcIso, statusGroup, AmsFileError,
} = require('../services/ams-parser');

const fixture = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', 'ams', name));
const TZ = 'Pacific/Auckland';
const HEADER = 'BrigadeName,FirstName,LastName,EmployeeNumber,FromDate,ToDate,Status,ReasonOfChange,ProfileUpdatedBy,ProfileUpdatedDate,CalendarUpdatedDate,CalendarUpdatedBy';

describe('parseDateTime', () => {
    it('converts NZ daylight time (+13) to UTC', () => {
        expect(new Date(parseDateTime('09/11/2026 08:04:27', TZ)).toISOString()).toBe('2026-11-08T19:04:27.000Z');
    });

    it('converts NZ standard time (+12) to UTC', () => {
        expect(new Date(parseDateTime('15/06/2026 12:00:00', TZ)).toISOString()).toBe('2026-06-15T00:00:00.000Z');
    });

    it('reads the 12-hour header format', () => {
        expect(new Date(parseDateTime('09/12/2026 11:59 PM', TZ)).toISOString()).toBe('2026-12-09T10:59:00.000Z');
        expect(new Date(parseDateTime('09/11/2026 12:00 AM', TZ)).toISOString()).toBe('2026-11-08T11:00:00.000Z');
    });

    it('returns null for impossible or malformed dates', () => {
        expect(parseDateTime('31/02/2026 10:00:00', TZ)).toBeNull();
        expect(parseDateTime('2026-11-09 10:00', TZ)).toBeNull();
        expect(parseDateTime(' ', TZ)).toBeNull();
    });
});

describe('localDateToUtcIso', () => {
    it('returns the start of the local day in UTC', () => {
        expect(localDateToUtcIso('2026-11-10', TZ)).toBe('2026-11-09T11:00:00Z');
    });
    it('rejects invalid dates', () => {
        expect(localDateToUtcIso('2026-13-01', TZ)).toBeNull();
        expect(localDateToUtcIso('10/11/2026', TZ)).toBeNull();
    });
});

describe('statusGroup', () => {
    it.each([
        ['Available', 'available'], ['Unavailable', 'unavailable'], ['Standby', 'standby'],
        ['Responding to brigade', 'incident'], ['Arrived at brigade', 'incident'],
        ['Responding to incident', 'incident'], ['Arrived at incident', 'incident'],
        ['Active on appliance', 'incident'], ['Lunch', 'other'],
    ])('%s → %s', (status, group) => expect(statusGroup(status)).toBe(group));

    it('uses the "On incident" reason for unknown statuses', () => {
        expect(statusGroup('Something new', 'On incident')).toBe('incident');
    });
});

describe('parseCsvText', () => {
    it('handles quoted fields, escaped quotes and CRLF', () => {
        expect(parseCsvText('a,"b,c"," "\r\n"say ""hi""",x,\n')).toEqual([['a', 'b,c', ' '], ['say "hi"', 'x', '']]);
    });
});

describe('parseAmsCsv — fixture period 1', () => {
    const result = parseAmsCsv(fixture('ams-period-1.csv'), { timeZone: TZ });
    const eventsOf = (emp) => result.events.filter((e) => e.employeeNumber === emp);

    it('reads the brigade and the report period from the header', () => {
        expect(result.brigade).toBe('Testville');
        expect(result.windowStart).toBe('2026-10-31T11:00:00Z');
        expect(result.windowEnd).toBe('2026-11-15T10:59:00Z');
        expect(result.rowCount).toBe(10);
        expect(result.members.map((m) => m.employeeNumber)).toEqual(['900001', '900002', '900003']);
        expect(result.warnings).toEqual([]);
    });

    it('uses ProfileUpdatedDate as the real start of the first (clipped) row', () => {
        expect(eventsOf('900001')[0].startedAt).toBe('2026-10-30T05:00:00Z');
        expect(eventsOf('900003')[0].startedAt).toBe('2025-10-13T09:49:27Z');
    });

    it('marks only the last row ending at the report end as open', () => {
        const luke = eventsOf('900001');
        expect(luke.map((e) => e.isOpen)).toEqual([false, false, false, false, false, true]);
        expect(eventsOf('900003')[0].isOpen).toBe(true);
    });

    it('groups incident statuses and flags Threshold Worker changes as system', () => {
        const luke = eventsOf('900001');
        expect(luke[2]).toMatchObject({ status: 'Responding to brigade', statusGroup: 'incident', reason: 'On incident' });
        expect(luke[4]).toMatchObject({ updatedBy: 'Threshold Worker', isSystem: true });
    });

    it('keeps zero-length status changes', () => {
        const standby = eventsOf('900002').find((e) => e.status === 'Standby');
        expect(standby.startedAt).toBe(standby.endedAt);
    });
});

describe('parseAmsCsv — start times', () => {
    it('uses FromDate for every row but the clipped first one (ProfileUpdatedDate can be an earlier edit time)', () => {
        const csv = ['Brigade: A', 'Start Date: 01/11/2026 12:00 AM', 'End Date: 10/11/2026 11:59 PM', '', HEADER,
            'A,Jo,Bloggs,1,01/11/2026 00:00:00,03/11/2026 18:00:00,Available,Status override,Jo Bloggs,28/10/2026 09:00:00," ",',
            'A,Jo,Bloggs,1,03/11/2026 18:00:00,05/11/2026 07:00:00,Unavailable,Status override,Jo Bloggs,02/11/2026 20:15:00," ",',
            'A,Jo,Bloggs,1,05/11/2026 07:00:00,10/11/2026 23:59:00,Available,Status override,Jo Bloggs,02/11/2026 20:15:00," ",'].join('\n');
        const r = parseAmsCsv(csv, { timeZone: TZ });
        expect(r.events.map((e) => e.startedAt)).toEqual(['2026-10-27T20:00:00Z', '2026-11-03T05:00:00Z', '2026-11-04T18:00:00Z']);
        expect(r.events.map((e) => e.startClipped)).toEqual([true, false, false]);
        expect(r.events[0].clippedFrom).toBe('2026-10-31T11:00:00Z');
        expect(r.warnings).toEqual([]);
    });
});

describe('parseAmsCsv — repeated rows', () => {
    it('keeps the longest of rows with the same status starting at the same second', () => {
        const csv = ['Brigade: A', 'Start Date: 01/11/2026 12:00 AM', 'End Date: 01/11/2026 11:59 PM', '', HEADER,
            'A,Jo,Bloggs,1,01/11/2026 00:00:00,01/11/2026 14:17:10,Available,Status override,Jo Bloggs,30/10/2026 09:00:00," ",',
            'A,Jo,Bloggs,1,01/11/2026 14:17:10,01/11/2026 14:17:10,Responding to brigade,On incident,Jo Bloggs,01/11/2026 14:17:10," ",',
            'A,Jo,Bloggs,1,01/11/2026 14:17:10,01/11/2026 14:17:10,Arrived at brigade,On incident,Jo Bloggs,01/11/2026 14:17:10," ",',
            'A,Jo,Bloggs,1,01/11/2026 14:17:10,01/11/2026 14:20:57,Responding to brigade,On incident,Jo Bloggs,01/11/2026 14:17:10," ",',
            'A,Jo,Bloggs,1,01/11/2026 14:20:57,01/11/2026 23:59:00,Available,Status override,Threshold Worker,01/11/2026 14:20:57," ",'].join('\n');
        const r = parseAmsCsv(csv, { timeZone: TZ });
        const responding = r.events.filter((e) => e.status === 'Responding to brigade');
        expect(responding).toHaveLength(1);
        expect(responding[0].endedAt).toBe('2026-11-01T01:20:57Z');
        expect(r.events).toHaveLength(4);
        expect(r.warnings.join(' ')).toMatch(/1 row\(s\) repeat a status/);
    });
});

describe('parseAmsCsv — validation', () => {
    it('rejects a file without the AMS header row', () => {
        expect(() => parseAmsCsv('name,email\nx,y')).toThrow(AmsFileError);
    });

    it('rejects a file with missing columns', () => {
        expect(() => parseAmsCsv('BrigadeName,FirstName\nX,Y')).toThrow(/missing these columns/);
    });

    it('rejects a file with no rows', () => {
        expect(() => parseAmsCsv(`Brigade: X\n\n${HEADER}\n`)).toThrow(/no status rows/);
    });

    it('rejects a file with more than one brigade', () => {
        const csv = [HEADER,
            'A,Jo,Bloggs,1,01/11/2026 00:00:00,02/11/2026 00:00:00,Available,Status override,Jo Bloggs,01/11/2026 00:00:00," ",',
            'B,Al,Bloggs,2,01/11/2026 00:00:00,02/11/2026 00:00:00,Available,Status override,Al Bloggs,01/11/2026 00:00:00," ",'].join('\n');
        expect(() => parseAmsCsv(csv)).toThrow(/more than one brigade/);
    });

    it('takes the period from the rows when the header lines are missing, and skips bad rows with a warning', () => {
        const csv = [HEADER,
            'A,Jo,Bloggs,1,01/11/2026 00:00:00,02/11/2026 00:00:00,Available,Status override,Jo Bloggs,30/10/2026 09:00:00," ",',
            'A,Jo,Bloggs,1,02/11/2026 00:00:00,bad date,Unavailable,Status override,Jo Bloggs,02/11/2026 00:00:00," ",',
            'A,Jo,Bloggs,,02/11/2026 00:00:00,03/11/2026 00:00:00,Unavailable,Status override,Jo Bloggs,02/11/2026 00:00:00," ",'].join('\n');
        const r = parseAmsCsv(csv, { timeZone: TZ });
        expect(r.brigade).toBe('A');
        expect(r.events).toHaveLength(1);
        expect(r.events[0].isOpen).toBe(true);
        expect(r.warnings.join(' ')).toMatch(/period .* taken from the rows/);
        expect(r.warnings.join(' ')).toMatch(/unreadable FromDate or ToDate/);
        expect(r.warnings.join(' ')).toMatch(/no employee number/);
    });
});
