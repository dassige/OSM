// Integration test for services/ams-report-service.js against a throwaway SQLite file.
// DB_PATH MUST point at a temp file before anything requires the connection —
// never let this suite touch the real fenz.db / demo.db.
//
// Data (fictional): Mon 2 – Tue 3 Nov 2026, two people. Duty time = 13 h per weekday
// (00:00–06:30 + 17:30–24:00) → 26 h.
//   Han  (900011): Available all the time, with a callout on Tue 10:00 (weekday daytime —
//                  off duty, must be ignored) and one on Tue 20:00.
//   Leia (900012): Unavailable until Mon 20:00, then Available; joins the Tue 20:00 callout.
const fs = require('fs');
const os = require('os');
const path = require('path');

const TEST_DB = path.join(os.tmpdir(), `opready-ams-report-test-${process.pid}-${Date.now()}.db`);
process.env.DB_PATH = TEST_DB;

jest.mock('../config', () => ({ appMode: 'production', timezone: 'Pacific/Auckland', locale: 'en-NZ' }));
jest.mock('../services/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));

const { initDB, closeDB } = require('../services/db/connection');
const amsService = require('../services/ams-service');
const reports = require('../services/ams-report-service');

const HEADER = 'BrigadeName,FirstName,LastName,EmployeeNumber,FromDate,ToDate,Status,ReasonOfChange,ProfileUpdatedBy,ProfileUpdatedDate,CalendarUpdatedDate,CalendarUpdatedBy';
const row = (first, last, emp, from, to, status, reason, by, pud) =>
    `Testville,${first},${last},${emp},${from},${to},${status},${reason},${by},${pud}," ",`;
const CSV = ['Brigade: Testville', 'Start Date: 02/11/2026 12:00 AM', 'End Date: 03/11/2026 11:59 PM', '', HEADER,
    row('Han', 'Solo', '900011', '02/11/2026 00:00:00', '03/11/2026 10:00:00', 'Available', 'Status override', 'Han Solo', '01/11/2026 12:00:00'),
    row('Han', 'Solo', '900011', '03/11/2026 10:00:00', '03/11/2026 10:05:00', 'Responding to brigade', 'On incident', 'Han Solo', '03/11/2026 10:00:00'),
    row('Han', 'Solo', '900011', '03/11/2026 10:05:00', '03/11/2026 10:30:00', 'Arrived at brigade', 'On incident', 'Han Solo', '03/11/2026 10:05:00'),
    row('Han', 'Solo', '900011', '03/11/2026 10:30:00', '03/11/2026 20:00:00', 'Available', 'Status override', 'Threshold Worker', '03/11/2026 10:30:00'),
    row('Han', 'Solo', '900011', '03/11/2026 20:00:00', '03/11/2026 20:05:00', 'Responding to brigade', 'On incident', 'Han Solo', '03/11/2026 20:00:00'),
    row('Han', 'Solo', '900011', '03/11/2026 20:05:00', '03/11/2026 20:30:00', 'Arrived at brigade', 'On incident', 'Han Solo', '03/11/2026 20:05:00'),
    row('Han', 'Solo', '900011', '03/11/2026 20:30:00', '03/11/2026 23:59:00', 'Available', 'Status override', 'Threshold Worker', '03/11/2026 20:30:00'),
    row('Leia', 'Organa', '900012', '02/11/2026 00:00:00', '02/11/2026 20:00:00', 'Unavailable', 'Status override', 'Leia Organa', '30/10/2026 09:00:00'),
    row('Leia', 'Organa', '900012', '02/11/2026 20:00:00', '03/11/2026 20:01:00', 'Available', 'Status override', 'Leia Organa', '02/11/2026 20:00:00'),
    // zero-length AMS artefact: must not count as an arrival (time to arrive stays 19 min)
    row('Leia', 'Organa', '900012', '03/11/2026 20:01:00', '03/11/2026 20:01:00', 'Arrived at brigade', 'On incident', 'Leia Organa', '03/11/2026 20:01:00'),
    row('Leia', 'Organa', '900012', '03/11/2026 20:01:00', '03/11/2026 20:20:00', 'Responding to brigade', 'On incident', 'Leia Organa', '03/11/2026 20:01:00'),
    row('Leia', 'Organa', '900012', '03/11/2026 20:20:00', '03/11/2026 20:30:00', 'Arrived at brigade', 'On incident', 'Leia Organa', '03/11/2026 20:20:00'),
    row('Leia', 'Organa', '900012', '03/11/2026 20:30:00', '03/11/2026 23:59:00', 'Available', 'Status override', 'Threshold Worker', '03/11/2026 20:30:00'),
].join('\n');

const RANGE = { from: '2026-11-02', to: '2026-11-03', groupBy: 'week' };
const close = (v, expected) => expect(v).toBeCloseTo(expected, 1);

beforeAll(async () => {
    await initDB();
    await amsService.importAmsFile({ buffer: Buffer.from(CSV), fileName: 'two-days.csv', actor: 'Tester' });
});

afterAll(async () => {
    await closeDB();
    for (const suffix of ['', '-wal', '-shm']) {
        try { fs.unlinkSync(TEST_DB + suffix); } catch { /* not created */ }
    }
});

describe('parameters', () => {
    it('rejects bad or reversed dates and overly long ranges', () => {
        expect(() => reports.parseParams({ from: 'x', to: '2026-01-01' })).toThrow(reports.AmsReportParamError);
        expect(() => reports.parseParams({ from: '2026-02-01', to: '2026-01-01' })).toThrow(/before the start/);
        expect(() => reports.parseParams({ from: '2020-01-01', to: '2026-01-01' })).toThrow(/3 years/);
        expect(reports.parseParams({ from: '2026-01-01', to: '2026-01-02' }).groupBy).toBe('month');
    });
});

describe('Availability by Member', () => {
    let r;
    beforeAll(async () => { r = await reports.getAmsAvailabilityReport({ ...RANGE, sort: 'available' }); });

    it('counts duty time only and states the duty rule', () => {
        expect(r.meta.dutyHours).toBe(26);
        close(r.meta.coveredHours, 26);
        expect(r.meta.dutyRule).toMatch(/weekdays from 17:30 to 06:30/);
        expect(r.meta.periods).toHaveLength(1);
    });

    it('computes each member\'s availability, incident time counting as available', () => {
        const [han, leia] = r.items;
        expect(han.employeeNumber).toBe('900011');          // most available first
        close(han.total.pct, 100);
        close(han.total.incidentHours, 0.5);                // 20:00–20:30 only — the 10:00 callout is off duty
        close(leia.total.availableHours, 17);
        close(leia.total.unavailableHours, 9);
        close(leia.total.pct, (17 / 26) * 100);
        close(r.meta.brigade.total, (43 / 52) * 100);
    });

    it('orders by name when asked', async () => {
        const byName = await reports.getAmsAvailabilityReport({ ...RANGE, sort: 'name' });
        expect(byName.items.map((i) => i.lastName)).toEqual(['Organa', 'Solo']);
    });
});

describe('Crew Cover', () => {
    it('measures how often the minimum crew was available and lists the weakest stretches', async () => {
        const r = await reports.getAmsCrewCoverReport({ ...RANGE, minCrew: 2 });
        close(r.meta.total.pctAtLeastMin, (17 / 26) * 100);
        close(r.meta.total.hoursBelowMin, 9);
        expect(r.items[0]).toMatchObject({ minCrew: 1, maxCrew: 2 });
        expect(r.meta.weakest.map((w) => [w.start, w.hours, w.lowestCrew])).toEqual([
            ['2026-11-01T11:00:00Z', 6.5, 1],   // Mon 00:00–06:30
            ['2026-11-02T04:30:00Z', 2.5, 1],   // Mon 17:30–20:00
        ]);
        // Monday 01:00 averages 1 member, Tuesday 01:00 averages 2; weekday daytime is blank
        expect(r.meta.heatmap[0][1]).toBe(1);
        expect(r.meta.heatmap[1][1]).toBe(2);
        expect(r.meta.heatmap[1][10]).toBeNull();
    });
});

describe('Incident Turnouts', () => {
    it('finds the duty-time callout only, with responders and times to arrive', async () => {
        const r = await reports.getAmsTurnoutReport({ ...RANGE, sort: 'turnouts' });
        expect(r.meta.callouts).toHaveLength(1);
        const c = r.meta.callouts[0];
        expect(c).toMatchObject({ start: '2026-11-03T07:00:00Z', dayType: 'weekday', firstArrivalSecs: 300 });
        expect(c.responders.map((p) => p.employeeNumber).sort()).toEqual(['900011', '900012']);
        const han = r.items.find((i) => i.employeeNumber === '900011');
        const leia = r.items.find((i) => i.employeeNumber === '900012');
        expect(han).toMatchObject({ turnouts: 1, pctOfCallouts: 100, avgArriveSecs: 300 });
        expect(leia).toMatchObject({ turnouts: 1, avgArriveSecs: 1140 });
    });
});

describe('no data', () => {
    it('returns zero covered hours for a period without imports', async () => {
        const r = await reports.getAmsAvailabilityReport({ from: '2025-03-01', to: '2025-03-07' });
        expect(r.meta.coveredHours).toBe(0);
        expect(r.items).toEqual([]);
    });
});
