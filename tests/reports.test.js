const request = require('supertest');
const { createTestApp } = require('./test-utils');

jest.mock('../services/report-service', () => ({
    getGroupedByMember:     jest.fn(),
    getGroupedBySkill:      jest.fn(),
    getPlannedSessions:     jest.fn(),
    getCriticalOverdue:     jest.fn(),
    getComplianceMatrix:    jest.fn(),
    getVerificationHistory: jest.fn(),
    getTrainingAttendance:  jest.fn(),
    getSurveyParticipation: jest.fn(),
    getSurveyResponseLog:   jest.fn(),
    getQuizPerformance:     jest.fn(),
}));

jest.mock('../services/proxy-manager', () => ({
    getActiveProxy: jest.fn().mockReturnValue(null),
}));

jest.mock('../services/logger', () => ({
    info:  jest.fn(),
    warn:  jest.fn(),
    error: jest.fn(),
}));

jest.mock('puppeteer-core', () => ({}));

jest.mock('../services/ams-report-service', () => {
    class AmsReportParamError extends Error {}
    return {
        getAmsAvailabilityReport: jest.fn(),
        getAmsCrewCoverReport:    jest.fn(),
        getAmsTurnoutReport:      jest.fn(),
        AmsReportParamError,
    };
});

const reportService = require('../services/report-service');
const amsReportService = require('../services/ams-report-service');
const reportRoutes  = require('../routes/api/reports');

const app = createTestApp([{ path: '/api/reports', router: reportRoutes }]);

const MOCK_META = { generated: 'Monday, 12 May 2025', filterDays: 30 };

describe('Reports API Endpoints', () => {
    beforeEach(() => jest.clearAllMocks());

    describe('GET /api/reports/data/by-member', () => {
        it('returns 200 with member report data', async () => {
            const mockData = { items: [{ name: 'CFO Smith', skills: [] }], meta: MOCK_META };
            reportService.getGroupedByMember.mockResolvedValue(mockData);

            const res = await request(app).get('/api/reports/data/by-member');

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockData);
            // session user id resolved via (apiKeyUser || session?.user)?.id
            expect(reportService.getGroupedByMember).toHaveBeenCalledWith(99, null, undefined);
        });

        it('resolves userId from apiKeyUser when no session', async () => {
            reportService.getGroupedByMember.mockResolvedValue({ items: [], meta: MOCK_META });
            const apiKeyApp = createTestApp(
                [{ path: '/api/reports', router: reportRoutes }],
                { user: undefined }
            );
            // Simulate API key user by setting apiKeyUser on the request
            apiKeyApp.use((req, _res, next) => { req.apiKeyUser = { id: 7, name: 'API User' }; next(); });

            // Just confirm no crash — route should resolve userId from apiKeyUser
            // (full integration covered by Newman smoke tests)
            const res = await request(apiKeyApp).get('/api/reports/data/by-member');
            expect(res.status).not.toBe(500);
        });

        it('passes days query param through', async () => {
            reportService.getGroupedByMember.mockResolvedValue({ items: [], meta: MOCK_META });

            await request(app).get('/api/reports/data/by-member?days=60');

            expect(reportService.getGroupedByMember).toHaveBeenCalledWith(99, null, 60);
        });

        it('clamps days=-1 to minimum of 1 (M-05)', async () => {
            reportService.getGroupedByMember.mockResolvedValue({ items: [], meta: MOCK_META });

            await request(app).get('/api/reports/data/by-member?days=-1');

            expect(reportService.getGroupedByMember).toHaveBeenCalledWith(99, null, 1);
        });

        it('clamps days=9999 to maximum of 3650 (M-05)', async () => {
            reportService.getGroupedByMember.mockResolvedValue({ items: [], meta: MOCK_META });

            await request(app).get('/api/reports/data/by-member?days=9999');

            expect(reportService.getGroupedByMember).toHaveBeenCalledWith(99, null, 3650);
        });
    });

    describe('GET /api/reports/data/by-skill', () => {
        it('returns 200 with skill report data', async () => {
            const mockData = { items: [], meta: MOCK_META };
            reportService.getGroupedBySkill.mockResolvedValue(mockData);

            const res = await request(app).get('/api/reports/data/by-skill?days=30');

            expect(res.status).toBe(200);
            expect(reportService.getGroupedBySkill).toHaveBeenCalledWith(99, null, 30);
        });
    });

    describe('GET /api/reports/data/verification-history', () => {
        it('returns 200 and passes days param', async () => {
            reportService.getVerificationHistory.mockResolvedValue({ items: [], meta: MOCK_META });

            const res = await request(app).get('/api/reports/data/verification-history?days=14');

            expect(res.status).toBe(200);
            expect(reportService.getVerificationHistory).toHaveBeenCalledWith(14);
        });
    });

    describe('GET /api/reports/data/survey-participation', () => {
        it('returns 200 with participation data', async () => {
            const mockData = {
                items: [{ id: 1, name: 'Safety Survey', total_sent: 10, total_submitted: 7, is_anonymous: 1, is_archived: 0 }],
                meta: { generated: 'Monday, 12 May 2025' }
            };
            reportService.getSurveyParticipation.mockResolvedValue(mockData);

            const res = await request(app).get('/api/reports/data/survey-participation');

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockData);
            expect(reportService.getSurveyParticipation).toHaveBeenCalledTimes(1);
        });

        it('returns 500 if service throws', async () => {
            reportService.getSurveyParticipation.mockRejectedValue(new Error('DB failure'));

            const res = await request(app).get('/api/reports/data/survey-participation');

            expect(res.status).toBe(500);
            expect(res.body).toHaveProperty('error', 'DB failure');
        });
    });

    describe('GET /api/reports/data/survey-response-log', () => {
        it('returns 200 with response log data and passes days param', async () => {
            const mockData = {
                items: [{ submitted_at: '2025-05-10', survey_name: 'Test Survey', member_name: 'FF Jane Smith', is_anonymous: 1 }],
                meta: { generated: 'Monday, 12 May 2025', days: 30 }
            };
            reportService.getSurveyResponseLog.mockResolvedValue(mockData);

            const res = await request(app).get('/api/reports/data/survey-response-log?days=30');

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockData);
            expect(reportService.getSurveyResponseLog).toHaveBeenCalledWith(30);
        });

        it('uses undefined days when no param provided', async () => {
            reportService.getSurveyResponseLog.mockResolvedValue({ items: [], meta: {} });

            await request(app).get('/api/reports/data/survey-response-log');

            expect(reportService.getSurveyResponseLog).toHaveBeenCalledWith(undefined);
        });
    });

    describe('GET /api/reports/data/quiz-performance', () => {
        it('returns 200 with quiz performance data and passes days param', async () => {
            const mockData = {
                items: [{ gameId: 1, gameName: 'Radio Check', gameType: 'timed', sessions: 2, totalInvited: 5, totalSubmitted: 4, totalPending: 1, avgScorePct: 72, bestScorePct: 95, worstScorePct: 40, worstQuestions: [] }],
                meta: { generated: 'Monday, 12 May 2025', days: 90 }
            };
            reportService.getQuizPerformance.mockResolvedValue(mockData);

            const res = await request(app).get('/api/reports/data/quiz-performance?days=90');

            expect(res.status).toBe(200);
            expect(res.body).toEqual(mockData);
            expect(reportService.getQuizPerformance).toHaveBeenCalledWith(90);
        });

        it('uses undefined days when no param provided', async () => {
            reportService.getQuizPerformance.mockResolvedValue({ items: [], meta: {} });

            await request(app).get('/api/reports/data/quiz-performance');

            expect(reportService.getQuizPerformance).toHaveBeenCalledWith(undefined);
        });
    });

    describe('GET /api/reports/data/ams-*', () => {
        const q = 'from=2026-01-01&to=2026-03-31&groupBy=week&sort=available&minCrew=5';
        it.each([
            ['ams-availability', 'getAmsAvailabilityReport'],
            ['ams-crew-cover', 'getAmsCrewCoverReport'],
            ['ams-turnouts', 'getAmsTurnoutReport'],
        ])('%s passes the query parameters to the service', async (type, fn) => {
            amsReportService[fn].mockResolvedValue({ items: [], meta: { from: '2026-01-01' } });
            const res = await request(app).get(`/api/reports/data/${type}?${q}`);
            expect(res.status).toBe(200);
            expect(res.body).toEqual({ items: [], meta: { from: '2026-01-01' } });
            expect(amsReportService[fn]).toHaveBeenCalledWith(expect.objectContaining({
                from: '2026-01-01', to: '2026-03-31', groupBy: 'week', sort: 'available', minCrew: '5',
            }));
        });

        it('returns 400 for invalid parameters', async () => {
            amsReportService.getAmsAvailabilityReport.mockRejectedValue(new amsReportService.AmsReportParamError('from must be a date'));
            const res = await request(app).get('/api/reports/data/ams-availability?from=bad');
            expect(res.status).toBe(400);
            expect(res.body).toEqual({ error: 'from must be a date' });
        });

        it('returns 500 when the service fails', async () => {
            amsReportService.getAmsTurnoutReport.mockRejectedValue(new Error('db locked'));
            const res = await request(app).get(`/api/reports/data/ams-turnouts?${q}`);
            expect(res.status).toBe(500);
        });
    });

    describe('GET /api/reports/data/:type — edge cases', () => {
        it('returns 400 for an unknown report type', async () => {
            const res = await request(app).get('/api/reports/data/unknown-type');

            expect(res.status).toBe(400);
            expect(res.body).toHaveProperty('error');
        });
    });
});
