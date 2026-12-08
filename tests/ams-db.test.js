// Integration test for AMS import (services/ams-service.js + services/db/ams.js)
// against a throwaway SQLite file.
// DB_PATH MUST point at a temp file before anything requires the connection â€”
// never let this suite touch the real fenz.db / demo.db.
const fs = require('fs');
const os = require('os');
const path = require('path');

const TEST_DB = path.join(os.tmpdir(), `opready-ams-test-${process.pid}-${Date.now()}.db`);
process.env.DB_PATH = TEST_DB;

jest.mock('../config', () => ({ appMode: 'production', timezone: 'Pacific/Auckland' }));
jest.mock('../services/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));

const { initDB, closeDB } = require('../services/db/connection');
const db = require('../services/db');
const { mergeDecision, mergeWindows } = require('../services/db/ams');
const amsService = require('../services/ams-service');

const fixture = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', 'ams', name));
const eventKey = (e) => `${e.employee_number}|${e.status}|${e.started_at}`;

let lukeId;
let leiaId;
let hanId;

beforeAll(async () => {
    const conn = await initDB();
    lukeId = (await conn.run("INSERT INTO members (name, email, mobile, first_name, last_name) VALUES ('QFF Skywalker, L', '', '', 'L', 'Skywalker')")).lastID;
    leiaId = (await conn.run("INSERT INTO members (name, email, mobile, first_name, last_name, employee_number) VALUES ('SFF Organa, L', '', '', 'L', 'Organa', '900002')")).lastID;
    // Two Solos with the same initial â†’ ambiguous, must not be auto-linked.
    hanId = (await conn.run("INSERT INTO members (name, email, mobile, first_name, last_name) VALUES ('FF Solo, H', '', '', 'H', 'Solo')")).lastID;
    await conn.run("INSERT INTO members (name, email, mobile, first_name, last_name) VALUES ('RCFF Solo, H', '', '', 'H', 'Solo')");
});

afterAll(async () => {
    await closeDB();
    for (const suffix of ['', '-wal', '-shm']) {
        try { fs.unlinkSync(TEST_DB + suffix); } catch { /* not created */ }
    }
});

describe('mergeDecision', () => {
    const open = { ended_at: '2026-11-15T10:59:00Z', is_open: 1 };
    const closed = { ended_at: '2026-11-12T09:00:00Z', is_open: 0 };
    it.each([
        ['nothing stored', undefined, { endedAt: '2026-11-15T10:59:00Z', isOpen: true }, 'insert'],
        ['open + real later end', open, { endedAt: '2026-11-20T00:00:00Z', isOpen: false }, 'update'],
        ['open + real end before stored window end', open, { endedAt: '2026-11-14T00:00:00Z', isOpen: false }, 'conflict'],
        ['open + later window end', open, { endedAt: '2026-11-30T10:59:00Z', isOpen: true }, 'update'],
        ['open + same window end', open, { endedAt: '2026-11-15T10:59:00Z', isOpen: true }, 'unchanged'],
        ['closed + same end', closed, { endedAt: '2026-11-12T09:00:00Z', isOpen: false }, 'unchanged'],
        ['closed + different end', closed, { endedAt: '2026-11-12T10:00:00Z', isOpen: false }, 'conflict'],
        ['closed + open earlier window end', closed, { endedAt: '2026-11-10T00:00:00Z', isOpen: true }, 'unchanged'],
        ['closed + open later window end', closed, { endedAt: '2026-11-13T00:00:00Z', isOpen: true }, 'conflict'],
        ['zero-length stored + longer', { started_at: '2026-11-12T09:00:00Z', ended_at: '2026-11-12T09:00:00Z', is_open: 0 }, { endedAt: '2026-11-12T09:03:47Z', isOpen: false }, 'update'],
    ])('%s â†’ %s', (_label, existing, incoming, expected) => {
        expect(mergeDecision(existing, incoming)).toBe(expected);
    });
});

describe('mergeWindows', () => {
    it('joins overlapping and back-to-back windows, keeps real gaps', () => {
        expect(mergeWindows([
            { start: '2026-11-10T11:00:00Z', end: '2026-11-30T10:59:00Z' },
            { start: '2026-10-31T11:00:00Z', end: '2026-11-15T10:59:00Z' },
            { start: '2026-11-30T11:00:00Z', end: '2026-12-31T10:59:00Z' },
            { start: '2027-02-01T11:00:00Z', end: '2027-02-28T10:59:00Z' },
        ])).toEqual([
            { start: '2026-10-31T11:00:00Z', end: '2026-12-31T10:59:00Z' },
            { start: '2027-02-01T11:00:00Z', end: '2027-02-28T10:59:00Z' },
        ]);
    });
});

describe('AMS import â€” overlapping uploads', () => {
    let first;
    let second;

    beforeAll(async () => {
        first = await amsService.importAmsFile({ buffer: fixture('ams-period-1.csv'), fileName: 'p1.csv', actor: 'Tester' });
        second = await amsService.importAmsFile({ buffer: fixture('ams-period-2.csv'), fileName: 'p2.csv', actor: 'Tester' });
    });

    it('stores every status change of the first file', () => {
        expect(first).toMatchObject({ status: 'imported', brigade: 'Testville', rowCount: 10, inserted: 10, updated: 0, unchanged: 0, conflicts: 0 });
    });

    it('merges the overlapping second file without duplicates', () => {
        // New: Luke Available 20/11, Leia Unavailable 18/11, Rey Available.
        // Updated: Luke Unavailable 12/11 (closed), Leia Available 05/11 (closed), Han Unavailable (extended).
        // Unchanged: Luke's 4 rows already closed in file 1.
        expect(second).toMatchObject({ status: 'imported', inserted: 3, updated: 3, unchanged: 4, conflicts: 0 });
        const rows = [];
        return db.getAmsEvents({ limit: 5000 }).then((events) => {
            rows.push(...events);
            expect(rows).toHaveLength(13);
            expect(new Set(rows.map(eventKey)).size).toBe(13);
        });
    });

    it('closes statuses that were open at the end of the first file', async () => {
        const events = await db.getAmsEvents({ employeeNumber: '900001' });
        const unavailable = events.find((e) => e.status === 'Unavailable' && e.started_at === '2026-11-11T20:00:00Z');
        expect(unavailable).toMatchObject({ ended_at: '2026-11-19T18:00:00Z', is_open: 0 });
        const han = (await db.getAmsEvents({ employeeNumber: '900003' }))[0];
        expect(han).toMatchObject({ ended_at: '2026-11-30T10:59:00Z', is_open: 1 });
    });

    it('refuses the exact same file a second time', async () => {
        const again = await amsService.importAmsFile({ buffer: fixture('ams-period-1.csv'), fileName: 'p1-copy.csv', actor: 'Tester' });
        expect(again.status).toBe('duplicate');
        expect(again.previousImport.fileName).toBe('p1.csv');
        expect(await db.listAmsImports()).toHaveLength(2);
    });

    it('re-importing old data with a changed file is all unchanged', async () => {
        const edited = fixture('ams-period-1.csv').toString('utf8') + '\n';
        const r = await amsService.importAmsFile({ buffer: Buffer.from(edited), fileName: 'p1-edited.csv', actor: 'Tester' });
        expect(r).toMatchObject({ inserted: 0, updated: 0, conflicts: 0 });
    });

    it('rejects a report for another brigade', async () => {
        const other = fixture('ams-period-1.csv').toString('utf8').replace(/Testville/g, 'Elsewhere');
        await expect(amsService.importAmsFile({ buffer: Buffer.from(other), fileName: 'x.csv', actor: 'Tester' }))
            .rejects.toMatchObject({ name: 'AmsImportRejectedError', status: 409 });
    });

    it('links people to members by employee number or unambiguous name', async () => {
        expect(first.members.alreadyLinked).toBe(1);               // Leia â€” number already on the member
        expect(first.members.newlyLinked).toEqual([
            expect.objectContaining({ employeeNumber: '900001', memberId: lukeId }),
        ]);
        expect(first.members.unlinked).toEqual([
            expect.objectContaining({ employeeNumber: '900003', reason: 'ambiguous' }),
        ]);
        expect((await db.getMemberById(lukeId)).employee_number).toBe('900001');
        expect((await db.getMemberById(leiaId)).employee_number).toBe('900002');
        expect((await db.getMemberById(hanId)).employee_number).toBeNull();
        expect(second.members.unlinked.map((u) => u.employeeNumber).sort()).toEqual(['900003', '900004']);
    });

    it('reports the people, the summary and the merged coverage', async () => {
        const people = await db.getAmsPeople();
        expect(people.map((p) => p.employee_number)).toEqual(['900002', '900004', '900001', '900003']);
        expect(people.find((p) => p.employee_number === '900001')).toMatchObject({ member_id: lukeId, event_count: 7 });

        const summary = await db.getAmsSummary();
        expect(summary).toMatchObject({ brigade: 'Testville', eventCount: 13, personCount: 4, linkedCount: 2, importCount: 3 });
        expect(summary.coverage).toEqual([{ start: '2026-10-31T11:00:00Z', end: '2026-11-30T10:59:00Z' }]);
    });

    it('filters status changes by period and group', async () => {
        const incident = await db.getAmsEvents({ group: 'incident' });
        expect(incident).toHaveLength(2);
        const window = await db.getAmsEvents({ from: '2026-11-25T00:00:00Z', to: '2026-11-26T00:00:00Z' });
        expect(window.map((e) => e.employee_number).sort()).toEqual(['900001', '900002', '900003', '900004']);
    });

    it('matches a clipped first row to the stored status even when its edit time differs', async () => {
        const csv = ['Brigade: Testville', 'Start Date: 25/11/2026 12:00 AM', 'End Date: 05/12/2026 11:59 PM', '',
            'BrigadeName,FirstName,LastName,EmployeeNumber,FromDate,ToDate,Status,ReasonOfChange,ProfileUpdatedBy,ProfileUpdatedDate,CalendarUpdatedDate,CalendarUpdatedBy',
            'Testville,Luke,Skywalker,900001,25/11/2026 00:00:00,05/12/2026 23:59:00,Available,Status override,Luke Skywalker,18/11/2026 21:00:00," ",',
        ].join('\n');
        const r = await amsService.importAmsFile({ buffer: Buffer.from(csv), fileName: 'p3.csv', actor: 'Tester' });
        expect(r).toMatchObject({ inserted: 0, updated: 1, conflicts: 0 });
        const luke = (await db.getAmsEvents({ employeeNumber: '900001' }))[0];
        expect(luke).toMatchObject({ status: 'Available', started_at: '2026-11-19T18:00:00Z', ended_at: '2026-12-05T10:59:00Z', is_open: 1 });
    });

    it('purges all AMS data', async () => {
        expect(await db.purgeAmsData()).toEqual({ eventCount: 13, importCount: 4 });
        expect(await db.getAmsEvents()).toEqual([]);
    });
});
