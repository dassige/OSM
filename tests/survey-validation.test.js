// validateSurvey middleware — survey templates (POST / PUT) and bulk import data.
const { validateSurvey, validateSurveyBulkData } = require('../middleware/validation');

function run(method, body) {
    const req = { method, body };
    const res = { statusCode: 200, payload: null, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; return this; } };
    let passed = false;
    validateSurvey(req, res, () => { passed = true; });
    return { passed, req, res };
}

// The shape the survey builder saves (incl. the derived name / label).
const builderSurvey = {
    name: 'Training Night Feedback',
    status: 0,
    is_anonymous: 1,
    intro: '<p>Quick feedback.</p>',
    structure: [
        { id: 'fld_mj3k2a', name: 'fld_mj3k2a', label: 'How useful?', type: 'radio', description: '<p>How useful?</p>', required: true, options: ['Very', 'Not'], renderAs: 'radio' },
        { id: 'fld_mj3k2b', name: 'fld_mj3k2b', label: 'Comments', type: 'text_multi', description: '<p>Comments</p>', required: false, options: [], renderAs: 'radio' },
    ],
};

describe('validateSurvey', () => {
    it('accepts what the survey builder saves and keeps the derived name / label', () => {
        const { passed, req } = run('POST', builderSurvey);
        expect(passed).toBe(true);
        expect(req.body.structure[0]).toMatchObject({ name: 'fld_mj3k2a', label: 'How useful?' });
    });

    it('accepts a new survey with no questions yet and an empty question text', () => {
        expect(run('POST', { name: 'Draft', structure: [] }).passed).toBe(true);
        expect(run('POST', { name: 'Draft', structure: [{ id: 'fld_a1', type: 'boolean', description: '' }] }).passed).toBe(true);
    });

    it('defaults status and required on create', () => {
        const { req } = run('POST', { name: 'S', structure: [{ id: 'fld_a1', type: 'boolean', description: 'Q' }] });
        expect(req.body.status).toBe(0);
        expect(req.body.structure[0].required).toBe(false);
    });

    it('rejects a missing name or structure on create', () => {
        const { passed, res } = run('POST', { name: 'Only Name' });
        expect(passed).toBe(false);
        expect(res.statusCode).toBe(400);
        expect(res.payload.error).toBe('Validation Failed');
        expect(res.payload.details.join(' ')).toMatch(/structure/);
    });

    it('rejects a choice question without options and options on a Yes/No question', () => {
        const { res } = run('POST', { name: 'S', structure: [
            { id: 'fld_a1', type: 'radio', description: 'Q', options: [] },
            { id: 'fld_a2', type: 'boolean', description: 'Q', options: ['Yes', 'No'] },
        ] });
        expect(res.statusCode).toBe(400);
        expect(res.payload.details).toHaveLength(2);
    });

    it('rejects an invalid question id and an unknown question type', () => {
        const { res } = run('POST', { name: 'S', structure: [
            { id: 'q1', type: 'boolean', description: 'Q' },
            { id: 'fld_a2', type: 'rating', description: 'Q' },
        ] });
        expect(res.statusCode).toBe(400);
        expect(res.payload.details.join(' ')).toMatch(/pattern/);
        expect(res.payload.details.join(' ')).toMatch(/must be one of/);
    });

    it('allows a status-only PUT without filling in defaults', () => {
        const { passed, req } = run('PUT', { status: 1 });
        expect(passed).toBe(true);
        expect(req.body).toEqual({ status: 1 });
    });
});

describe('validateSurveyBulkData', () => {
    it('accepts exported surveys', () => {
        expect(validateSurveyBulkData([builderSurvey]).error).toBeUndefined();
    });

    it('rejects an empty list and invalid surveys', () => {
        expect(validateSurveyBulkData([]).error).toBeDefined();
        expect(validateSurveyBulkData([{ name: 'No structure' }]).error).toBeDefined();
    });
});
