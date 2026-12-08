// tests/ams.test.js — route tests for /api/ams (AMS availability data).

const request = require('supertest');
const { createTestApp } = require('./test-utils');

jest.mock('../config', () => ({ appMode: 'production', timezone: 'Pacific/Auckland' }));
jest.mock('../services/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock('../services/db', () => ({
    getAmsSummary: jest.fn(),
    listAmsImports: jest.fn(),
    getAmsPeople: jest.fn(),
    getAmsEvents: jest.fn(),
    purgeAmsData: jest.fn(),
    getPreferences: jest.fn().mockResolvedValue({}),
    savePreference: jest.fn().mockResolvedValue(),
    logEvent: jest.fn().mockResolvedValue(),
}));
jest.mock('../middleware/auth', () => ({
    hasRole: () => (req, res, next) => next(),
    ROLES: { guest: 0, simple: 1, admin: 2, superadmin: 3 },
}));
jest.mock('../services/ams-service', () => {
    class AmsImportRejectedError extends Error {
        constructor(message, status = 400) { super(message); this.status = status; }
    }
    return { importAmsFile: jest.fn(), AmsImportRejectedError };
});

const config = require('../config');
const db = require('../services/db');
const amsService = require('../services/ams-service');
const amsRoutes = require('../routes/api/ams');

const app = createTestApp([{ path: '/api/ams', router: amsRoutes }]);
const CSV = Buffer.from('Brigade: Testville\n\nBrigadeName,FirstName\n');

beforeEach(() => {
    jest.clearAllMocks();
    config.appMode = 'production';
});

describe('POST /api/ams/import', () => {
    it('imports an uploaded CSV and returns the summary', async () => {
        amsService.importAmsFile.mockResolvedValue({ status: 'imported', importId: 3, inserted: 10 });
        const res = await request(app).post('/api/ams/import').attach('file', CSV, 'availabilityDetailReport.csv');
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ status: 'imported', importId: 3, inserted: 10 });
        expect(amsService.importAmsFile).toHaveBeenCalledWith(expect.objectContaining({
            fileName: 'availabilityDetailReport.csv', actor: 'Test Admin',
        }));
    });

    it('returns 400 when no file is sent', async () => {
        const res = await request(app).post('/api/ams/import');
        expect(res.status).toBe(400);
        expect(amsService.importAmsFile).not.toHaveBeenCalled();
    });

    it('returns 400 for a non-CSV file', async () => {
        const res = await request(app).post('/api/ams/import').attach('file', CSV, 'report.pdf');
        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/\.csv/);
    });

    it('passes on a rejection status from the service', async () => {
        amsService.importAmsFile.mockRejectedValue(new amsService.AmsImportRejectedError('Other brigade', 409));
        const res = await request(app).post('/api/ams/import').attach('file', CSV, 'a.csv');
        expect(res.status).toBe(409);
        expect(res.body).toEqual({ error: 'Other brigade' });
    });

    it('returns 500 on an unexpected failure', async () => {
        amsService.importAmsFile.mockRejectedValue(new Error('disk full'));
        const res = await request(app).post('/api/ams/import').attach('file', CSV, 'a.csv');
        expect(res.status).toBe(500);
    });

    it('is blocked in demo mode', async () => {
        config.appMode = 'demo';
        const res = await request(app).post('/api/ams/import').attach('file', CSV, 'a.csv');
        expect(res.status).toBe(403);
        expect(amsService.importAmsFile).not.toHaveBeenCalled();
    });
});

describe('GET endpoints', () => {
    it('GET /summary returns the summary object', async () => {
        db.getAmsSummary.mockResolvedValue({ eventCount: 5, coverage: [] });
        const res = await request(app).get('/api/ams/summary');
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ eventCount: 5, coverage: [] });
    });

    it('GET /imports returns a plain array', async () => {
        db.listAmsImports.mockResolvedValue([{ id: 1 }]);
        const res = await request(app).get('/api/ams/imports');
        expect(res.body).toEqual([{ id: 1 }]);
    });

    it('GET /people returns a plain array', async () => {
        db.getAmsPeople.mockResolvedValue([{ employee_number: '900001' }]);
        const res = await request(app).get('/api/ams/people');
        expect(res.body).toEqual([{ employee_number: '900001' }]);
    });

    it('GET /people returns 500 on DB error', async () => {
        db.getAmsPeople.mockRejectedValue(new Error('boom'));
        const res = await request(app).get('/api/ams/people');
        expect(res.status).toBe(500);
    });

    it('GET /events converts inclusive local dates to a UTC range', async () => {
        db.getAmsEvents.mockResolvedValue([]);
        const res = await request(app).get('/api/ams/events?from=2026-11-10&to=2026-11-10&group=incident&employeeNumber=900001');
        expect(res.status).toBe(200);
        expect(db.getAmsEvents).toHaveBeenCalledWith({
            from: '2026-11-09T11:00:00Z', to: '2026-11-10T11:00:00Z',
            employeeNumber: '900001', group: 'incident', limit: undefined,
        });
    });

    it('GET /events rejects bad dates and groups', async () => {
        expect((await request(app).get('/api/ams/events?from=10/11/2026')).status).toBe(400);
        expect((await request(app).get('/api/ams/events?from=2026-11-10&to=2026-11-01')).status).toBe(400);
        expect((await request(app).get('/api/ams/events?group=lunch')).status).toBe(400);
        expect(db.getAmsEvents).not.toHaveBeenCalled();
    });
});

describe('AMS settings and holidays', () => {
    it('GET /settings returns the region (default none), the options and the duty rule', async () => {
        db.getPreferences.mockResolvedValue({});
        const res = await request(app).get('/api/ams/settings');
        expect(res.status).toBe(200);
        expect(res.body.holidayRegion).toBe('none');
        expect(res.body.regions.map((r) => r.value)).toContain('auckland');
        expect(res.body.dutyRule).toMatch(/17:30 to 06:30/);
    });

    it('PUT /settings saves a valid region and logs the change', async () => {
        db.getPreferences.mockResolvedValue({ amsHolidayRegion: 'wellington' });
        const res = await request(app).put('/api/ams/settings').send({ holidayRegion: 'auckland' });
        expect(res.status).toBe(200);
        expect(db.savePreference).toHaveBeenCalledWith('amsHolidayRegion', 'auckland');
        expect(db.logEvent).toHaveBeenCalledWith('Test Admin', 'AMS', 'AMS Settings Updated',
            { holidayRegion: 'auckland', previousHolidayRegion: 'wellington' });
    });

    it('PUT /settings rejects an unknown region', async () => {
        const res = await request(app).put('/api/ams/settings').send({ holidayRegion: 'atlantis' });
        expect(res.status).toBe(400);
        expect(db.savePreference).not.toHaveBeenCalled();
    });

    it('PUT /settings is blocked in demo mode', async () => {
        config.appMode = 'demo';
        const res = await request(app).put('/api/ams/settings').send({ holidayRegion: 'auckland' });
        expect(res.status).toBe(403);
    });

    it('GET /holidays lists the holidays of a year with the saved region', async () => {
        db.getPreferences.mockResolvedValue({ amsHolidayRegion: 'auckland' });
        const res = await request(app).get('/api/ams/holidays?year=2026');
        expect(res.status).toBe(200);
        expect(res.body).toContainEqual({ date: '2026-01-26', name: 'Auckland Anniversary Day' });
        expect(res.body).toContainEqual({ date: '2026-07-10', name: 'Matariki' });
    });

    it('GET /holidays rejects an invalid year', async () => {
        expect((await request(app).get('/api/ams/holidays?year=1066')).status).toBe(400);
    });
});

describe('DELETE /api/ams/data', () => {
    it('purges the data and logs the event', async () => {
        db.purgeAmsData.mockResolvedValue({ eventCount: 13, importCount: 2 });
        const res = await request(app).delete('/api/ams/data');
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ success: true, deletedCount: 13, importCount: 2 });
        expect(db.logEvent).toHaveBeenCalledWith('Test Admin', 'AMS', 'AMS Data Purged', { deletedCount: 13, importCount: 2 });
    });

    it('is blocked in demo mode', async () => {
        config.appMode = 'demo';
        const res = await request(app).delete('/api/ams/data');
        expect(res.status).toBe(403);
        expect(db.purgeAmsData).not.toHaveBeenCalled();
    });

    it('returns 500 on DB error', async () => {
        db.purgeAmsData.mockRejectedValue(new Error('locked'));
        const res = await request(app).delete('/api/ams/data');
        expect(res.status).toBe(500);
        expect(db.logEvent).not.toHaveBeenCalled();
    });
});
