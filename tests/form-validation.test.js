// validateForm middleware - member-results settings and partial (PUT) updates.
const { validateForm } = require('../middleware/validation');

function run(method, body) {
    const req = { method, body };
    const res = { statusCode: 200, payload: null, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; return this; } };
    let passed = false;
    validateForm(req, res, () => { passed = true; });
    return { passed, req, res };
}

const fullForm = {
    name: 'Pump Ops',
    min_score: 70,
    min_score_type: 'percentage',
    structure: [{ id: 'fld_a1', type: 'boolean', description: 'Q', required: true, options: [], correctAnswer: 'Yes', points: 1 }],
};

describe('validateForm - member results settings', () => {
    it('defaults the settings to off / no limit when a new form leaves them out', () => {
        const { passed, req } = run('POST', { ...fullForm });
        expect(passed).toBe(true);
        expect(req.body.member_results_view).toBe('none');
        expect(req.body.member_results_hours).toBe(0);
    });

    it('accepts the valid levels and hours', () => {
        for (const view of ['none', 'answers', 'full']) {
            const { passed, req } = run('POST', { ...fullForm, member_results_view: view, member_results_hours: 36 });
            expect(passed).toBe(true);
            expect(req.body.member_results_view).toBe(view);
            expect(req.body.member_results_hours).toBe(36);
        }
    });

    it.each([
        [{ member_results_view: 'everything' }],
        [{ member_results_hours: -1 }],
        [{ member_results_hours: 1.5 }],
        [{ member_results_hours: 9000 }],
    ])('rejects %o', (bad) => {
        const { passed, res } = run('POST', { ...fullForm, ...bad });
        expect(passed).toBe(false);
        expect(res.statusCode).toBe(400);
    });
});

describe('validateForm - partial PUT updates', () => {
    it('does not fill in defaults for fields a status toggle leaves out', () => {
        const { passed, req } = run('PUT', { status: 1 });
        expect(passed).toBe(true);
        expect(req.body).toEqual({ status: 1 });
    });
});
