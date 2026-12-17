const request = require('supertest');
const { createTestApp } = require('./test-utils');

jest.mock('../services/db', () => ({
    logEvent: jest.fn().mockResolvedValue(),
    getPreferences: jest.fn().mockResolvedValue({}),
    initDB: jest.fn().mockResolvedValue({ run: jest.fn().mockResolvedValue() })
}));

jest.mock('../services/forms-service', () => ({
    getLiveForms: jest.fn(),
    setArchiveStatus: jest.fn().mockResolvedValue(),
    updateLiveFormStatus: jest.fn().mockResolvedValue(),
    getLiveFormByCode: jest.fn(),
    getLiveFormSubmission: jest.fn(),
    submitLiveForm: jest.fn().mockResolvedValue(),
    calculateFormScore: jest.fn(),
    incrementTries: jest.fn().mockResolvedValue(),
    createRetryLiveForm: jest.fn(),
    // Member results view - default: the form shows no results to members
    getMemberResultsAccess: jest.fn().mockReturnValue({ available: false, reason: 'disabled', level: 'none', availableUntil: null }),
    buildMemberResults: jest.fn()
}));

// We mock config since the submit/accept routes check app modes and AI settings
jest.mock('../config', () => ({
    appMode: 'testing',
    ui: { loginTitle: 'Test App' },
    aiConfig: { enabled: false },
    enableWhatsApp: false,
    transporter: { sendMail: jest.fn().mockResolvedValue() }
}));

jest.mock('../middleware/auth', () => ({
    hasRole: () => (req, res, next) => next()
}));

jest.mock('../middleware/rate-limiter', () => ({
    publicSubmitLimiter: (req, res, next) => next()
}));

jest.mock('../services/whatsapp-service', () => ({
    sendMessage: jest.fn().mockResolvedValue()
}));

const formsService = require('../services/forms-service');
const liveFormRoutes = require('../routes/api/live-forms');

const app = createTestApp({ path: '/api/live-forms', router: liveFormRoutes });

describe('Live Forms API Endpoints (Isolated)', () => {
    
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('GET /api/live-forms (Admin Data Table)', () => {
        it('should fetch forms and correctly pass pagination and filter parameters to the service', async () => {
            const mockReturn = { total: 100, records: [{ id: 1, skill_name: 'Driving' }] };
            formsService.getLiveForms.mockResolvedValue(mockReturn);

            const response = await request(app).get('/api/live-forms?status=accepted&page=2&limit=50');

            expect(response.status).toBe(200);
            expect(response.body.records.length).toBe(1);
            expect(response.body.page).toBe(2);
            expect(response.body.limit).toBe(50);
            
            // Verify the router parsed and passed the correct filters to the service
            expect(formsService.getLiveForms).toHaveBeenCalledWith(
                expect.objectContaining({ status: 'accepted' }), // Filters object
                { limit: 50, offset: 50 } // Pagination object: (page 2 - 1) * 50 = offset 50
            );
        });
    });

    describe('PUT /api/live-forms/:id (Status & Archiving)', () => {
        it('should update the archive status of a form', async () => {
            const response = await request(app)
                .put('/api/live-forms/99')
                .send({ isArchived: true });

            expect(response.status).toBe(200);
            expect(formsService.setArchiveStatus).toHaveBeenCalledWith("99", true);
        });
    });

    describe('GET /api/live-forms/access/:code (Public Form Access)', () => {
        it('should return 404 if the form code is invalid', async () => {
            formsService.getLiveFormByCode.mockResolvedValue(null);
            
            const response = await request(app).get('/api/live-forms/access/INVALID_CODE');
            expect(response.status).toBe(404);
            expect(response.body.error).toMatch(/invalid or expired/);
        });

        it('should return 403 Forbidden if the form has already been submitted', async () => {
            formsService.getLiveFormByCode.mockResolvedValue({ 
                form_status: 'accepted', // Already completed
                member_name: 'Test Member'
            });

            const response = await request(app).get('/api/live-forms/access/VALID_CODE');
            expect(response.status).toBe(403);
            expect(response.body.error).toMatch(/already submitted/);
        });

        it('should return 200 and the form structure if the form is open (sent)', async () => {
            formsService.getLiveFormByCode.mockResolvedValue({ 
                form_status: 'sent',
                form_name: 'Driving Test',
                structure: '[]',
                member_name: 'John Doe',
                skill_name: 'Driving'
            });

            const response = await request(app).get('/api/live-forms/access/VALID_CODE');
            expect(response.status).toBe(200);
            expect(response.body.name).toBe('Driving Test');
        });
    });

    describe('POST /api/live-forms/submit/:code (Public Form Submission)', () => {
        it('should accept the form if the score meets the percentage threshold', async () => {
            formsService.getLiveFormByCode.mockResolvedValue({
                id: 5,
                form_status: 'sent',
                min_score: 80,
                min_score_type: 'percentage',
                tries: 1,
                max_tries: 3
            });
            formsService.calculateFormScore.mockResolvedValue({
                achieved: 9,
                maximum: 10,
                feedback: {}
            });

            const response = await request(app)
                .post('/api/live-forms/submit/VALID_CODE')
                .send({ "q1": "answer" });

            expect(response.status).toBe(200);
            expect(response.body.status).toBe('accepted');
            expect(response.body.score).toBe(9);
            
            // Prove the router updated the DB state to 'accepted'
            expect(formsService.updateLiveFormStatus).toHaveBeenCalledWith(5, 'accepted', 9, {});
        });

        it('should force a retry (400) if the score is too low and max_tries is not reached', async () => {
            formsService.getLiveFormByCode.mockResolvedValue({
                id: 5,
                form_status: 'sent',
                min_score: 80,
                min_score_type: 'percentage',
                tries: 1,
                max_tries: 3
            });
            formsService.calculateFormScore.mockResolvedValue({
                achieved: 5,
                maximum: 10,
                feedback: {}
            });

            const response = await request(app)
                .post('/api/live-forms/submit/VALID_CODE')
                .send({ "q1": "bad answer" });

            expect(response.status).toBe(400);
            expect(response.body.status).toBe('retry');
            expect(response.body.currentTry).toBe(1);
        });
    });

    // Shared mock used by review/accept/reject tests below
    const mockSubmission = {
        id: 5,
        form_status: 'submitted',
        form_name: 'First Aid Form',
        intro: '',
        structure: [],
        member_name: 'John Doe',
        member_email: 'john@fenz.osm',
        member_mobile: '021123456',
        member_prefs: 'email',
        skill_name: 'First Aid',
        form_submitted_data: { q1: 'yes' },
        form_submitted_datetime: '2026-01-01T00:00:00.000Z',
        ai_feedback: {},
        current_score: 8,
        max_tries: 3,
        tries: 1,
        min_score: 80,
        min_score_type: 'percentage',
        is_archived: 0
    };

    describe('GET /api/live-forms/review/:id (Admin Review)', () => {
        it('should return 404 when the record does not exist', async () => {
            formsService.getLiveFormSubmission.mockResolvedValue(null);

            const response = await request(app).get('/api/live-forms/review/999');
            expect(response.status).toBe(404);
            expect(response.body.error).toMatch(/not found/i);
        });

        it('should return submission details with computed max score', async () => {
            formsService.getLiveFormSubmission.mockResolvedValue(mockSubmission);
            formsService.calculateFormScore.mockResolvedValue({ achieved: 8, maximum: 10, feedback: {} });

            const response = await request(app).get('/api/live-forms/review/5');

            expect(response.status).toBe(200);
            expect(response.body.member).toBe('John Doe');
            expect(response.body.skill).toBe('First Aid');
            expect(response.body.max_score).toBe(10);
            expect(response.body.achieved_score).toBe(8);
        });
    });

    describe('POST /api/live-forms/accept/:id', () => {
        it('should accept a submission and return success', async () => {
            formsService.getLiveFormSubmission.mockResolvedValue(mockSubmission);

            const response = await request(app)
                .post('/api/live-forms/accept/5')
                .send({ notifyEmail: false, notifyWa: false });

            expect(response.status).toBe(200);
            expect(response.body.success).toBe(true);
            expect(formsService.updateLiveFormStatus).toHaveBeenCalledWith('5', 'accepted');
        });
    });

    describe('POST /api/live-forms/reject/:id', () => {
        it('should reject a submission without generating a retry link', async () => {
            formsService.getLiveFormSubmission.mockResolvedValue(mockSubmission);

            const response = await request(app)
                .post('/api/live-forms/reject/5')
                .send({ notifyEmail: false, notifyWa: false, generateNew: false });

            expect(response.status).toBe(200);
            expect(formsService.updateLiveFormStatus).toHaveBeenCalledWith('5', 'rejected');
            expect(formsService.createRetryLiveForm).not.toHaveBeenCalled();
        });

        it('should reject and generate a new retry link when generateNew is true', async () => {
            formsService.getLiveFormSubmission.mockResolvedValue(mockSubmission);
            formsService.createRetryLiveForm.mockResolvedValue('new-access-code-abc');

            const response = await request(app)
                .post('/api/live-forms/reject/5')
                .send({ notifyEmail: false, notifyWa: false, generateNew: true });

            expect(response.status).toBe(200);
            expect(formsService.setArchiveStatus).toHaveBeenCalledWith('5', true);
            expect(formsService.createRetryLiveForm).toHaveBeenCalledWith('5');
        });
    });

    // ─── F28: Demo-mode guard fires BEFORE DB write ──────────────────────────────

    describe('Demo-mode guard on accept / reject (F28)', () => {
        const config = require('../config');

        beforeEach(() => { config.appMode = 'demo'; });
        afterEach(() => { config.appMode = 'testing'; });

        it('POST /accept/:id returns 403 in demo mode without touching the DB', async () => {
            const res = await request(app)
                .post('/api/live-forms/accept/5')
                .send({ notifyEmail: false, notifyWa: false });

            expect(res.status).toBe(403);
            expect(formsService.updateLiveFormStatus).not.toHaveBeenCalled();
        });

        it('POST /reject/:id returns 403 in demo mode without touching the DB', async () => {
            const res = await request(app)
                .post('/api/live-forms/reject/5')
                .send({ notifyEmail: false, notifyWa: false, generateNew: false });

            expect(res.status).toBe(403);
            expect(formsService.updateLiveFormStatus).not.toHaveBeenCalled();
        });
    });

    // ─── F29: Status allowlist + anti-downgrade on PUT /:id ─────────────────────

    describe('PUT /api/live-forms/:id — status validation (F29)', () => {
        it('returns 400 for an unrecognised status value', async () => {
            const res = await request(app)
                .put('/api/live-forms/5')
                .send({ status: 'hacked' });

            expect(res.status).toBe(400);
            expect(res.body.error).toMatch(/invalid status/i);
            expect(formsService.updateLiveFormStatus).not.toHaveBeenCalled();
        });

        it('returns 409 when attempting to revert an accepted form back to sent', async () => {
            formsService.getLiveFormSubmission.mockResolvedValue({ form_status: 'accepted' });

            const res = await request(app)
                .put('/api/live-forms/5')
                .send({ status: 'sent' });

            expect(res.status).toBe(409);
            expect(res.body.error).toMatch(/terminal/i);
            expect(formsService.updateLiveFormStatus).not.toHaveBeenCalled();
        });

        it('returns 409 when attempting to revert a rejected form back to sent', async () => {
            formsService.getLiveFormSubmission.mockResolvedValue({ form_status: 'rejected' });

            const res = await request(app)
                .put('/api/live-forms/5')
                .send({ status: 'sent' });

            expect(res.status).toBe(409);
        });

        it('allows setting a valid non-terminal status', async () => {
            const res = await request(app)
                .put('/api/live-forms/5')
                .send({ status: 'disabled' });

            expect(res.status).toBe(200);
            expect(formsService.updateLiveFormStatus).toHaveBeenCalledWith('5', 'disabled');
        });
    });

    // ─── Member results view ─────────────────────────────────────────────────────

    describe('Member results view', () => {
        const db = require('../services/db');
        const config = require('../config');
        const acceptedForm = {
            id: 7,
            form_status: 'accepted',
            form_access_code: 'CODE-123',
            member_name: 'Jane Smith',
            skill_name: 'Pumps',
            member_email: 'jane@example.com',
        };
        const availableAccess = { available: true, reason: null, level: 'answers', availableUntil: '2026-12-03T10:00:00.000Z' };
        const disabledAccess = { available: false, reason: 'disabled', level: 'none', availableUntil: null };

        afterEach(() => {
            formsService.getMemberResultsAccess.mockReturnValue(disabledAccess);
        });

        describe('GET /api/live-forms/result/:code', () => {
            it('returns 404 for an unknown link', async () => {
                formsService.getLiveFormByCode.mockResolvedValue(null);
                const res = await request(app).get('/api/live-forms/result/NOPE');
                expect(res.status).toBe(404);
            });

            it('returns the results and logs the view when available', async () => {
                formsService.getLiveFormByCode.mockResolvedValue(acceptedForm);
                formsService.getMemberResultsAccess.mockReturnValue(availableAccess);
                formsService.buildMemberResults.mockResolvedValue({ level: 'answers', structure: [], availableUntil: availableAccess.availableUntil });

                const res = await request(app).get('/api/live-forms/result/CODE-123');

                expect(res.status).toBe(200);
                expect(res.body.member).toBe('Jane Smith');
                expect(res.body.level).toBe('answers');
                expect(formsService.buildMemberResults).toHaveBeenCalledWith(acceptedForm, availableAccess);
                expect(db.logEvent).toHaveBeenCalledWith('System', 'Live Forms', 'Form Results Viewed', expect.objectContaining({
                    formId: 7, memberName: 'Jane Smith', skillName: 'Pumps', resultsView: 'answers',
                }));
                // The access code is a credential - never logged
                expect(JSON.stringify(db.logEvent.mock.calls)).not.toMatch(/CODE-123/);
            });

            it.each([
                ['not_accepted', /only available for forms that have been passed/],
                ['disabled', /not available for this form/],
                ['expired', /no longer available/],
            ])('returns 403 when the reason is %s', async (reason, msg) => {
                formsService.getLiveFormByCode.mockResolvedValue(acceptedForm);
                formsService.getMemberResultsAccess.mockReturnValue({
                    available: false, reason, level: 'answers',
                    availableUntil: reason === 'expired' ? '2026-12-03T10:00:00.000Z' : null,
                });

                const res = await request(app).get('/api/live-forms/result/CODE-123');

                expect(res.status).toBe(403);
                expect(res.body.reason).toBe(reason);
                expect(res.body.error).toMatch(msg);
                if (reason === 'expired') expect(res.body.resultsExpiredAt).toBe('2026-12-03T10:00:00.000Z');
                expect(formsService.buildMemberResults).not.toHaveBeenCalled();
            });
        });

        describe('GET /api/live-forms/access/:code with results', () => {
            it('flags that results are available for a passed form', async () => {
                formsService.getLiveFormByCode.mockResolvedValue(acceptedForm);
                formsService.getMemberResultsAccess.mockReturnValue(availableAccess);

                const res = await request(app).get('/api/live-forms/access/CODE-123');

                expect(res.status).toBe(403);
                expect(res.body.resultsAvailable).toBe(true);
                expect(res.body.resultsAvailableUntil).toBe('2026-12-03T10:00:00.000Z');
            });

            it('says when results expired', async () => {
                formsService.getLiveFormByCode.mockResolvedValue(acceptedForm);
                formsService.getMemberResultsAccess.mockReturnValue({ available: false, reason: 'expired', level: 'answers', availableUntil: '2026-12-03T10:00:00.000Z' });

                const res = await request(app).get('/api/live-forms/access/CODE-123');

                expect(res.body.resultsAvailable).toBe(false);
                expect(res.body.resultsExpiredAt).toBe('2026-12-03T10:00:00.000Z');
            });

            it('adds nothing when the form shows no results', async () => {
                formsService.getLiveFormByCode.mockResolvedValue(acceptedForm);
                const res = await request(app).get('/api/live-forms/access/CODE-123');
                expect(res.body.resultsAvailable).toBeUndefined();
                expect(res.body.resultsExpiredAt).toBeUndefined();
            });
        });

        it('POST /submit/:code returns resultsAvailable on a pass', async () => {
            formsService.getLiveFormByCode.mockResolvedValue({
                id: 5, form_status: 'sent', min_score: 50, min_score_type: 'percentage', tries: 1, max_tries: 3,
            });
            formsService.calculateFormScore.mockResolvedValue({ achieved: 9, maximum: 10, feedback: {} });
            formsService.getMemberResultsAccess.mockReturnValue(availableAccess);

            const res = await request(app).post('/api/live-forms/submit/CODE-123').send({ q1: 'A' });

            expect(res.status).toBe(200);
            expect(res.body.resultsAvailable).toBe(true);
            expect(res.body.resultsAvailableUntil).toBe('2026-12-03T10:00:00.000Z');
        });

        describe('POST /accept/:id notification', () => {
            const accepted = {
                ...mockSubmission,
                form_status: 'accepted',
                form_access_code: 'CODE-123',
                member_email: 'john@fenz.osm',
            };

            afterEach(() => { db.getPreferences.mockResolvedValue({}); });

            it('fills {{url}} and {{results_until}} when results are available', async () => {
                formsService.getLiveFormSubmission.mockResolvedValue(accepted);
                formsService.getMemberResultsAccess.mockReturnValue(availableAccess);
                db.getPreferences.mockResolvedValue({
                    tpl_accepted: JSON.stringify({ email: { subject: 'Passed', body: '<p>See {{url}} until {{results_until}}</p>' } }),
                });

                const res = await request(app).post('/api/live-forms/accept/5').send({ notifyEmail: true, notifyWa: false });

                expect(res.status).toBe(200);
                const mail = config.transporter.sendMail.mock.calls[0][0];
                expect(mail.html).toMatch(/\/forms-view\.html\?code=CODE-123/);
                expect(mail.html).not.toMatch(/\{\{results_until\}\}/);
                expect(mail.html).toMatch(/2026/);
                expect(db.logEvent).toHaveBeenCalledWith(expect.any(String), 'Live Forms', 'Submission Approved',
                    expect.objectContaining({ resultsLinkSent: true }));
            });

            it('leaves {{url}} empty when the form shows no results', async () => {
                formsService.getLiveFormSubmission.mockResolvedValue(accepted);
                db.getPreferences.mockResolvedValue({
                    tpl_accepted: JSON.stringify({ email: { subject: 'Passed', body: '<p>See [{{url}}]</p>' } }),
                });

                await request(app).post('/api/live-forms/accept/5').send({ notifyEmail: true, notifyWa: false });

                const mail = config.transporter.sendMail.mock.calls[0][0];
                expect(mail.html).toContain('See []');
            });
        });
    });
});