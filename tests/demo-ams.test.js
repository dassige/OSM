// tests/demo-ams.test.js — fictional AMS demo data (scripts/lib/demo-ams.js, scripts/generate-demo-ams.js).
// DB_PATH points at a throwaway SQLite file — never the real fenz.db / demo.db.
const fs = require('fs');
const os = require('os');
const path = require('path');

const TEST_DB = path.join(os.tmpdir(), `opready-demo-ams-test-${process.pid}-${Date.now()}.db`);
process.env.DB_PATH = TEST_DB;

jest.mock('../config', () => ({ appMode: 'demo', timezone: 'Pacific/Auckland', locale: 'en-NZ' }));
jest.mock('../services/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));

const { buildDemoAmsCsv } = require('../scripts/lib/demo-ams');
const { generateDemoAms } = require('../scripts/generate-demo-ams');
const { parseAmsCsv } = require('../services/ams-parser');
const { initDB, closeDB } = require('../services/db/connection');

const people = [
    { employeeNumber: '900001', firstName: 'Luke', lastName: 'Skywalker' },
    { employeeNumber: '900002', firstName: 'Leia', lastName: 'Organa' },
    { employeeNumber: '900003', firstName: 'Han', lastName: 'Solo' },
    { employeeNumber: '900004', firstName: 'Rey', lastName: 'Palpatine' },
];

afterAll(async () => {
    await closeDB();
    for (const suffix of ['', '-wal', '-shm']) {
        try { fs.unlinkSync(TEST_DB + suffix); } catch { /* not created */ }
    }
});

describe('buildDemoAmsCsv', () => {
    const range = { people, from: '2026-03-01', to: '2026-05-31', seed: 7 };
    const built = buildDemoAmsCsv(range);
    const parsed = parseAmsCsv(built.csv, { timeZone: 'Pacific/Auckland' });

    it('is deterministic for a seed', () => {
        expect(buildDemoAmsCsv(range).csv).toBe(built.csv);
        expect(buildDemoAmsCsv({ ...range, seed: 8 }).csv).not.toBe(built.csv);
    });

    it('produces a valid AMS report for the whole period, with no parser warnings', () => {
        expect(parsed.warnings).toEqual([]);
        expect(parsed.brigade).toBe('Demo Station');
        expect(parsed.windowStart).toBe('2026-02-28T11:00:00Z');   // 1 Mar 00:00 NZDT
        expect(parsed.windowEnd).toBe('2026-05-31T11:59:00Z');     // 31 May 23:59 NZST
        expect(parsed.members.map((m) => m.employeeNumber).sort()).toEqual(['900001', '900002', '900003', '900004']);
        expect(parsed.events.length).toBe(built.rowCount);
    });

    it('includes callouts, automatic resets, standby and quick toggles', () => {
        const statuses = new Set(parsed.events.map((e) => e.status));
        expect(statuses.has('Responding to brigade')).toBe(true);
        expect(statuses.has('Arrived at brigade')).toBe(true);
        expect(parsed.events.some((e) => e.isSystem && e.status === 'Available')).toBe(true);
        expect(built.calloutCount).toBeGreaterThan(15);
        expect(parsed.events.some((e) => Date.parse(e.endedAt) - Date.parse(e.startedAt) < 60000)).toBe(true);
    });

    it('never puts a change in the 02:00–03:00 hour (missing or repeated on daylight-saving days)', () => {
        const rows = built.csv.split('\n').slice(5).filter(Boolean);
        expect(rows.some((r) => / 02:\d\d:\d\d,/.test(r.split(',').slice(4, 6).join(',') + ','))).toBe(false);
    });
});

describe('generateDemoAms', () => {
    it('refuses fenz.db and missing files', async () => {
        await expect(generateDemoAms({ dbPath: path.join(os.tmpdir(), 'fenz.db'), log: () => {} })).rejects.toThrow(/Refusing/);
        await expect(generateDemoAms({ dbPath: path.join(os.tmpdir(), 'no-such-demo.db'), log: () => {} })).rejects.toThrow(/not found/);
    });

    it('numbers the members, replaces any AMS data and imports a fictional period', async () => {
        const db = await initDB();
        await db.run("INSERT INTO members (name, email, mobile, first_name, last_name, enabled) VALUES ('QFF Skywalker, L', '', '', 'L', 'Skywalker', 1)");
        await db.run("INSERT INTO members (name, email, mobile, last_name, enabled) VALUES ('SFF Chewbacca', '', '', 'Chewbacca', 1)");
        await db.run("INSERT INTO members (name, email, mobile, first_name, last_name, enabled, employee_number) VALUES ('FF Solo, H', '', '', 'H', 'Solo', 1, '123456')");
        await db.run("INSERT INTO members (name, email, mobile, first_name, last_name, enabled) VALUES ('RFF Gone, X', '', '', 'X', 'Gone', 0)");

        const first = await generateDemoAms({ dbPath: TEST_DB, days: 21, log: () => {} });
        expect(first).toMatchObject({ status: 'imported', memberCount: 3, conflicts: 0 });
        expect(first.warnings).toEqual([]);
        expect(first.members.alreadyLinked).toBe(3);

        const conn = await initDB();
        const nums = await conn.all('SELECT name, employee_number FROM members ORDER BY id');
        expect(nums.map((m) => m.employee_number)).toEqual([expect.stringMatching(/^9\d{5}$/), expect.stringMatching(/^9\d{5}$/), '123456', null]);

        // a second run replaces the data instead of adding to it
        const second = await generateDemoAms({ dbPath: TEST_DB, days: 21, seed: 99, log: () => {} });
        const conn2 = await initDB();
        const counts = await conn2.get('SELECT COUNT(*) AS events, (SELECT COUNT(*) FROM ams_imports) AS imports FROM ams_status_events');
        expect(counts).toEqual({ events: second.inserted, imports: 1 });
    });
});
