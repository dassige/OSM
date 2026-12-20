// services/form-schema-doc.js — the JSON Schema published to the AI Form Generation
// prompt must follow the live Joi form validator, and its example must stay valid.
const Joi = require('joi');
const { formSchema } = require('../middleware/validation');
const { getFormAuthoringSchema, joiDescToJsonSchema, FORM_EXAMPLE } = require('../services/form-schema-doc');

describe('getFormAuthoringSchema', () => {
    const { schema, example } = getFormAuthoringSchema();
    const question = schema.properties.structure.items;

    it('mirrors the validator: required keys, enums and the question id pattern', () => {
        expect(schema.$schema).toMatch(/json-schema\.org/);
        expect(schema.required).toEqual(expect.arrayContaining(['name', 'min_score', 'min_score_type', 'structure']));
        expect(schema.properties.min_score_type.enum).toEqual(['number', 'percentage']);
        expect(question.required).toEqual(expect.arrayContaining(['id', 'type', 'description', 'required']));
        expect(question.properties.type.enum).toEqual(['text_multi', 'radio', 'checkboxes', 'boolean']);
        expect(question.properties.id.pattern).toBe('^fld_[a-z0-9]+$');
        expect(question.properties.points.default).toBe(1);
    });

    it('describes every published field, so the AI prompt explains it', () => {
        const undocumented = [
            ...Object.entries(schema.properties).filter(([, v]) => !v.description).map(([k]) => k),
            ...Object.entries(question.properties).filter(([, v]) => !v.description).map(([k]) => `structure[].${k}`),
        ];
        expect(undocumented).toEqual([]);
    });

    it('leaves out fields marked internal (the form database id)', () => {
        expect(schema.properties.id).toBeUndefined();
    });

    it('turns the conditional options rule into if/then/else', () => {
        expect(question.allOf).toEqual([{
            if: { properties: { type: { enum: ['radio', 'checkboxes'] } }, required: ['type'] },
            then: { properties: { options: { type: 'array', items: { type: 'string' }, minItems: 1 } }, required: ['options'] },
            else: { properties: { options: { type: 'array', maxItems: 0 } } },
        }]);
    });

    it('ships an example that passes the live validator', () => {
        const { error } = formSchema.validate(example, { abortEarly: false });
        expect(error).toBeUndefined();
        expect(example).toBe(FORM_EXAMPLE);
    });

    it('example covers every question type the schema allows', () => {
        const used = new Set(example.structure.map((q) => q.type));
        expect([...used].sort()).toEqual([...question.properties.type.enum].sort());
    });

    it('example answer keys match their options exactly', () => {
        for (const q of example.structure) {
            if (q.type === 'radio') expect(q.options).toContain(q.correctAnswer);
            if (q.type === 'checkboxes') q.correctAnswer.forEach((a) => expect(q.options).toContain(a));
            if (q.type === 'boolean') expect(['Yes', 'No']).toContain(q.correctAnswer);
        }
    });
});

describe('joiDescToJsonSchema', () => {
    it('converts integers, nullable strings, alternatives and defaults', () => {
        const desc = Joi.object({
            n: Joi.number().integer().min(1).max(5).default(2),
            s: Joi.string().allow(null).max(10),
            a: Joi.alternatives().try(Joi.string(), Joi.array().items(Joi.string())),
        }).describe();

        expect(joiDescToJsonSchema(desc)).toEqual({
            type: 'object',
            properties: {
                n: { type: 'integer', minimum: 1, maximum: 5, default: 2 },
                s: { type: ['string', 'null'], maxLength: 10 },
                a: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
            },
        });
    });

    it('returns an open schema for an empty description', () => {
        expect(joiDescToJsonSchema(undefined)).toEqual({});
    });
});
