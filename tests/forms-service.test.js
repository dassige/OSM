jest.mock('../services/db', () => ({
    initDB: jest.fn().mockResolvedValue({})
}));
jest.mock('../services/ai-service', () => ({
    evaluateTextAnswer: jest.fn()
}));
jest.mock('../services/ai-settings', () => ({
    getActiveAiConfig: jest.fn().mockResolvedValue({ enabled: false, provider: 'none' }),
}));

const { calculateFormScore } = require('../services/forms-service');

describe('calculateFormScore', () => {

    describe('Radio / Boolean questions', () => {
        it('awards full points for a correct radio answer', async () => {
            const structure = [{ id: 'q1', type: 'radio', points: '2', correctAnswer: 'yes' }];
            const result = await calculateFormScore(structure, { q1: 'yes' }, true);
            expect(result.achieved).toBe(2);
            expect(result.maximum).toBe(2);
        });

        it('awards zero points for a wrong radio answer', async () => {
            const structure = [{ id: 'q1', type: 'radio', points: '2', correctAnswer: 'yes' }];
            const result = await calculateFormScore(structure, { q1: 'no' }, true);
            expect(result.achieved).toBe(0);
            expect(result.maximum).toBe(2);
        });

        it('awards full points for a correct boolean answer', async () => {
            const structure = [{ id: 'q1', type: 'boolean', points: '1', correctAnswer: 'true' }];
            const result = await calculateFormScore(structure, { q1: 'true' }, true);
            expect(result.achieved).toBe(1);
            expect(result.maximum).toBe(1);
        });

        it('awards zero points when no answer is submitted', async () => {
            const structure = [{ id: 'q1', type: 'radio', points: '3', correctAnswer: 'A' }];
            const result = await calculateFormScore(structure, {}, true);
            expect(result.achieved).toBe(0);
            expect(result.maximum).toBe(3);
        });
    });

    describe('Checkboxes questions', () => {
        it('awards full points when all correct options are selected', async () => {
            const structure = [{
                id: 'q1', type: 'checkboxes', points: '3',
                correctAnswer: ['A', 'B', 'C']
            }];
            const result = await calculateFormScore(structure, { 'q1[]': ['A', 'B', 'C'] }, true);
            expect(result.achieved).toBe(3);
            expect(result.maximum).toBe(3);
        });

        it('deducts one share per wrong selection (pro-rata)', async () => {
            // 3 options, 3 pts → 1 pt each. Select 2 correct + 1 wrong → (2×1) − (1×1) = 1
            const structure = [{
                id: 'q1', type: 'checkboxes', points: '3',
                correctAnswer: ['A', 'B', 'C']
            }];
            const result = await calculateFormScore(structure, { 'q1[]': ['A', 'B', 'D'] }, true);
            expect(result.achieved).toBe(1);
            expect(result.maximum).toBe(3);
        });

        it('clamps score to 0 and never goes negative', async () => {
            const structure = [{
                id: 'q1', type: 'checkboxes', points: '2',
                correctAnswer: ['A', 'B']
            }];
            const result = await calculateFormScore(structure, { 'q1[]': ['X', 'Y', 'Z'] }, true);
            expect(result.achieved).toBe(0);
            expect(result.maximum).toBe(2);
        });
    });

    describe('Text multi questions', () => {
        it('gives 0 score and marks for manual review when AI is skipped', async () => {
            const structure = [{
                id: 'q1', type: 'text_multi', points: '5',
                correctAnswer: 'Expected answer', description: 'Explain this'
            }];
            const result = await calculateFormScore(structure, { q1: 'my answer' }, true);
            expect(result.achieved).toBe(0);
            expect(result.maximum).toBe(5);
            expect(result.feedback.q1.reason).toMatch(/manual review/i);
        });

        describe('with AI enabled', () => {
            const aiSettings = require('../services/ai-settings');
            const aiService = require('../services/ai-service');
            const ACTIVE = { enabled: true, provider: 'gemini-decision', model: 'gemini-decision-2' };
            const structure = [{
                id: 'q1', type: 'text_multi', points: '3',
                correctAnswer: 'Expected answer', description: 'Explain this'
            }];

            beforeEach(() => { aiSettings.getActiveAiConfig.mockResolvedValue(ACTIVE); });
            afterEach(() => { aiSettings.getActiveAiConfig.mockResolvedValue({ enabled: false, provider: 'none' }); });

            it('grades with the active provider and reports which one was used', async () => {
                aiService.evaluateTextAnswer.mockResolvedValueOnce({ result: { score: 3, justification: 'Correct' } });
                const result = await calculateFormScore(structure, { q1: 'my answer' }, false);
                expect(aiService.evaluateTextAnswer).toHaveBeenLastCalledWith('Explain this', 'Expected answer', 'my answer', 3, ACTIVE);
                expect(result.aiProvider).toBe('gemini-decision');
            });

            it('does not grade with AI when skipAi is set', async () => {
                aiService.evaluateTextAnswer.mockClear();
                const result = await calculateFormScore(structure, { q1: 'my answer' }, true);
                expect(aiService.evaluateTextAnswer).not.toHaveBeenCalled();
                expect(result.aiProvider).toBeNull();
            });

            it('passes the review-suggested flag through to the stored feedback', async () => {
                aiService.evaluateTextAnswer.mockResolvedValueOnce({
                    result: { score: 2.5, justification: 'Closest match: "Mostly correct"', reviewSuggested: true },
                });
                const result = await calculateFormScore(structure, { q1: 'my answer' }, false);
                expect(result.achieved).toBe(2.5);
                expect(result.feedback.q1).toEqual({
                    score: 2.5, reason: 'Closest match: "Mostly correct"', reviewSuggested: true,
                });
            });

            it('omits the flag when the AI is confident', async () => {
                aiService.evaluateTextAnswer.mockResolvedValueOnce({
                    result: { score: 3, justification: 'Correct', reviewSuggested: false },
                });
                const result = await calculateFormScore(structure, { q1: 'my answer' }, false);
                expect(result.feedback.q1).toEqual({ score: 3, reason: 'Correct' });
            });
        });
    });

    describe('Mixed field sets', () => {
        it('correctly totals achieved and maximum across multiple question types', async () => {
            const structure = [
                { id: 'q1', type: 'radio',   points: '2', correctAnswer: 'yes' },
                { id: 'q2', type: 'boolean',  points: '1', correctAnswer: 'true' },
                { id: 'q3', type: 'radio',   points: '2', correctAnswer: 'B' },
            ];
            // q1 correct (+2), q2 correct (+1), q3 wrong (+0) → achieved=3, maximum=5
            const result = await calculateFormScore(
                structure,
                { q1: 'yes', q2: 'true', q3: 'A' },
                true
            );
            expect(result.achieved).toBe(3);
            expect(result.maximum).toBe(5);
        });

        it('returns zero achieved and correct maximum when all answers are wrong', async () => {
            const structure = [
                { id: 'q1', type: 'radio', points: '3', correctAnswer: 'yes' },
                { id: 'q2', type: 'radio', points: '2', correctAnswer: 'B' },
            ];
            const result = await calculateFormScore(
                structure,
                { q1: 'no', q2: 'A' },
                true
            );
            expect(result.achieved).toBe(0);
            expect(result.maximum).toBe(5);
        });
    });
});

// ── Member results view ──────────────────────────────────────────────────────
const { getMemberResultsAccess, buildMemberResults } = require('../services/forms-service');

describe('getMemberResultsAccess', () => {
    const ACCEPTED_AT = '2026-12-01T10:00:00.000Z';
    const acceptedMs = Date.parse(ACCEPTED_AT);
    const base = {
        form_status: 'accepted',
        form_reviewed_datetime: ACCEPTED_AT,
        member_results_view: 'answers',
        member_results_hours: 36,
    };

    it('is available inside the time limit, counted from acceptance', () => {
        const a = getMemberResultsAccess(base, acceptedMs + 35 * 3600 * 1000);
        expect(a.available).toBe(true);
        expect(a.level).toBe('answers');
        expect(a.availableUntil).toBe('2026-12-02T22:00:00.000Z');
    });

    it('is expired once the time limit has passed', () => {
        const a = getMemberResultsAccess(base, acceptedMs + 36 * 3600 * 1000);
        expect(a.available).toBe(false);
        expect(a.reason).toBe('expired');
        expect(a.availableUntil).toBe('2026-12-02T22:00:00.000Z');
    });

    it('has no deadline when the limit is 0', () => {
        const a = getMemberResultsAccess({ ...base, member_results_hours: 0 }, acceptedMs + 9999 * 3600 * 1000);
        expect(a.available).toBe(true);
        expect(a.availableUntil).toBeNull();
    });

    it('is disabled when the form shows no results (or the form template is gone)', () => {
        expect(getMemberResultsAccess({ ...base, member_results_view: 'none' }).reason).toBe('disabled');
        expect(getMemberResultsAccess({ ...base, member_results_view: null }).reason).toBe('disabled');
        expect(getMemberResultsAccess({ ...base, member_results_view: 'bogus' }).level).toBe('none');
    });

    it.each(['sent', 'submitted', 'rejected', 'disabled'])('is not available for a %s form', (status) => {
        const a = getMemberResultsAccess({ ...base, form_status: status }, acceptedMs);
        expect(a.available).toBe(false);
        expect(a.reason).toBe('not_accepted');
    });

    it('treats a missing acceptance time as expired when a limit is set', () => {
        const a = getMemberResultsAccess({ ...base, form_reviewed_datetime: null });
        expect(a.available).toBe(false);
        expect(a.reason).toBe('expired');
    });
});

describe('buildMemberResults', () => {
    const liveForm = {
        form_name: 'Pump Ops',
        intro: '<p>Intro</p>',
        skill_name: 'Pumps',
        member_email: 'secret@example.com',
        member_mobile: '021000000',
        structure: [
            { id: 'q1', type: 'radio', points: 1, options: ['A', 'B'], correctAnswer: 'A', description: 'Pick' },
            { id: 'q2', type: 'checkboxes', points: 2, options: ['X', 'Y', 'Z'], correctAnswer: ['X', 'Y'], description: 'Tick' },
            { id: 'q3', type: 'text_multi', points: 3, correctAnswer: 'Rubric text', description: 'Explain' },
        ],
        form_submitted_data: { q1: 'B', 'q2[]': ['X', 'Z'], q3: 'My answer' },
        ai_feedback: JSON.stringify({ q3: { score: 2, reason: 'Good', reviewSuggested: true } }),
        current_score: 3,
        min_score: 50,
        min_score_type: 'percentage',
        tries: 1,
        max_tries: 3,
        form_submitted_datetime: '2026-12-01T09:59:00.000Z',
        form_reviewed_datetime: '2026-12-01T10:00:00.000Z',
    };

    it('at the "answers" level, sends right/wrong marks but no correct answers', async () => {
        const r = await buildMemberResults(liveForm, { level: 'answers', availableUntil: '2026-12-03T10:00:00.000Z' });
        const json = JSON.stringify(r);
        expect(json).not.toMatch(/correctAnswer/);
        expect(json).not.toMatch(/Rubric text/);
        expect(r.structure[0].answerMarks).toEqual({ B: false });
        expect(r.structure[1].answerMarks).toEqual({ X: true, Z: false });
        expect(r.structure[2].answerMarks).toBeUndefined();
        expect(r.max_score).toBe(6);
        expect(r.availableUntil).toBe('2026-12-03T10:00:00.000Z');
    });

    it('at the "full" level, includes the correct answers', async () => {
        const r = await buildMemberResults(liveForm, { level: 'full', availableUntil: null });
        expect(r.structure[0].correctAnswer).toBe('A');
        expect(r.structure[2].correctAnswer).toBe('Rubric text');
        expect(r.structure[0].answerMarks).toBeUndefined();
    });

    it('never includes contact details or the internal review flag', async () => {
        const r = await buildMemberResults(liveForm, { level: 'full', availableUntil: null });
        const json = JSON.stringify(r);
        expect(json).not.toMatch(/secret@example.com/);
        expect(json).not.toMatch(/021000000/);
        expect(r.ai_feedback).toEqual({ q3: { score: 2, reason: 'Good' } });
    });
});
