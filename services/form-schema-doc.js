'use strict';

/**
 * Publishes the form and survey definition schemas for authors and AI tools.
 *
 * Each JSON Schema is generated at runtime from a Joi schema in
 * middleware/validation.js (`formSchema`, `surveySchema`) — the same rules the server
 * enforces on save/import — so the Manage Forms and Manage Surveys AI generation
 * prompts follow schema changes without edits.
 * Field explanations come from the Joi `.description()` texts; fields marked
 * `.meta({ internal: true })` are left out.
 *
 * Pure module: no DB, no I/O.
 */

const { formSchema, surveySchema } = require('../middleware/validation');

// "/^fld_[a-z0-9]+$/i" → "^fld_[a-z0-9]+$" (JSON Schema patterns carry no slashes/flags)
function regexToPattern(str) {
    const m = /^\/(.*)\/[a-z]*$/s.exec(String(str));
    return m ? m[1] : String(str);
}

function isInternal(desc) {
    return Array.isArray(desc && desc.metas) && desc.metas.some((m) => m && m.internal === true);
}

/**
 * Converts the output of a Joi schema's describe() into a JSON Schema fragment.
 * Covers the Joi features used by the form schema (string/number/boolean/array/object,
 * alternatives, valid/allow, pattern/min/max/integer, defaults, descriptions and
 * conditional keys via Joi.when on a sibling key); anything else becomes an open schema.
 *
 * @param {object} desc - result of joiSchema.describe()
 * @returns {object} JSON Schema
 */
function joiDescToJsonSchema(desc) {
    if (!desc) return {};
    const flags = desc.flags || {};
    const rules = desc.rules || [];
    const rule = (name) => rules.find((r) => r.name === name);
    const out = {};

    switch (desc.type) {
        case 'string': {
            out.type = 'string';
            const pattern = rule('pattern');
            if (pattern) out.pattern = regexToPattern(pattern.args.regex);
            if (rule('min')) out.minLength = rule('min').args.limit;
            if (rule('max')) out.maxLength = rule('max').args.limit;
            break;
        }
        case 'number':
            out.type = rule('integer') ? 'integer' : 'number';
            if (rule('min')) out.minimum = rule('min').args.limit;
            if (rule('max')) out.maximum = rule('max').args.limit;
            break;
        case 'boolean':
            out.type = 'boolean';
            break;
        case 'array': {
            out.type = 'array';
            const items = (desc.items || []).map(joiDescToJsonSchema);
            if (items.length === 1) out.items = items[0];
            else if (items.length > 1) out.items = { anyOf: items };
            if (rule('min')) out.minItems = rule('min').args.limit;
            if (rule('max')) out.maxItems = rule('max').args.limit;
            break;
        }
        case 'object':
            Object.assign(out, objectToJsonSchema(desc));
            break;
        case 'alternatives':
            out.anyOf = (desc.matches || []).filter((m) => m.schema).map((m) => joiDescToJsonSchema(m.schema));
            break;
        default:
            // 'any' (e.g. a Joi.when() key) — constraints are added by the parent object
            break;
    }

    // valid() → enum; allow(null) on a plain type → nullable
    if (Array.isArray(desc.allow) && desc.allow.length) {
        if (flags.only) {
            out.enum = desc.allow;
        } else if (desc.allow.includes(null) && typeof out.type === 'string') {
            out.type = [out.type, 'null'];
        }
    }
    if (flags.default !== undefined && typeof flags.default !== 'function' && typeof flags.default !== 'object') {
        out.default = flags.default;
    }
    if (flags.description) out.description = flags.description;
    if (Array.isArray(desc.examples) && desc.examples.length) out.examples = desc.examples;
    return out;
}

function objectToJsonSchema(desc) {
    const out = { type: 'object', properties: {} };
    const required = [];
    const conditions = [];

    for (const [key, child] of Object.entries(desc.keys || {})) {
        if (isInternal(child)) continue;
        out.properties[key] = joiDescToJsonSchema(child);
        if ((child.flags || {}).presence === 'required') required.push(key);

        // Joi.when('<sibling>', { is, then, otherwise }) → if/then/else on this object
        for (const w of child.whens || []) {
            const refPath = w.ref && w.ref.path;
            if (!Array.isArray(refPath) || refPath.length !== 1 || !w.is) continue;
            const sibling = refPath[0];
            const condition = { if: { properties: { [sibling]: joiDescToJsonSchema(w.is) }, required: [sibling] } };
            if (w.then) {
                condition.then = { properties: { [key]: joiDescToJsonSchema(w.then) } };
                if ((w.then.flags || {}).presence === 'required') condition.then.required = [key];
            }
            if (w.otherwise) {
                condition.else = { properties: { [key]: joiDescToJsonSchema(w.otherwise) } };
                if ((w.otherwise.flags || {}).presence === 'required') condition.else.required = [key];
            }
            conditions.push(condition);
        }
    }

    if (required.length) out.required = required;
    if (conditions.length) out.allOf = conditions;
    return out;
}

/**
 * A small valid form showing every question type. tests/form-schema-doc.test.js checks
 * that it passes the live validator and covers every question type the schema allows —
 * so a schema change that breaks it fails the build instead of shipping a stale example.
 */
const FORM_EXAMPLE = {
    name: 'IS1 - Operational Safety',
    intro: '<p>This form verifies your understanding of personal and crew safety responsibilities at incidents, as set out in <strong>IS1 - Operational Safety</strong>.</p>',
    status: 0,
    min_score: 80,
    min_score_type: 'percentage',
    max_tries: 2,
    structure: [
        {
            id: 'fld_is1hazard01',
            type: 'radio',
            description: '<p>You identify a hazard at an incident that others may not be aware of. What must you do?</p>',
            required: true,
            options: [
                'Bring the hazard to the attention of your OIC or the OIC Fire',
                'Note the hazard and raise it at the debrief',
                'Deal with the hazard yourself before telling anyone',
            ],
            renderAs: 'radio',
            correctAnswer: 'Bring the hazard to the attention of your OIC or the OIC Fire',
            points: 1,
        },
        {
            id: 'fld_is1oicduties02',
            type: 'checkboxes',
            description: '<p>Which of these are responsibilities of the OIC Crew? Select <strong>all</strong> that apply.</p>',
            required: true,
            options: [
                'Evaluate priorities, give direction and maintain control',
                'Monitor progress in their area of operations',
                'Operate the main pump',
                'Apply the nominal roll and BA entry control procedures',
            ],
            correctAnswer: [
                'Evaluate priorities, give direction and maintain control',
                'Monitor progress in their area of operations',
                'Apply the nominal roll and BA entry control procedures',
            ],
            points: 2,
        },
        {
            id: 'fld_is1ppe03',
            type: 'boolean',
            description: '<p>Must PPE be worn as required by the incident risk assessment, even for a short task?</p>',
            required: true,
            options: [],
            renderAs: 'radio',
            correctAnswer: 'Yes',
            points: 1,
        },
        {
            id: 'fld_is1dynamicrisk04',
            type: 'text_multi',
            description: '<p>Explain what a dynamic risk assessment is and when you must review it.</p>',
            required: true,
            options: [],
            correctAnswer: '- Continuous assessment of hazards and risks as the incident develops (1 pt)\n- Review it whenever conditions, tasks or resources change (1 pt)\n- Act on the outcome: adjust control measures or withdraw if the risk is too high (1 pt)\nAccept equivalent wording.',
            points: 3,
        },
    ],
};

/**
 * A small valid survey showing every question type. tests/form-schema-doc.test.js checks
 * it against the live validator, like FORM_EXAMPLE.
 */
const SURVEY_EXAMPLE = {
    name: 'Training Night Feedback',
    intro: '<p>Help us plan next term\'s training nights. This short survey takes about two minutes and your answers are anonymous.</p>',
    status: 0,
    is_anonymous: 1,
    structure: [
        {
            id: 'fld_trainingvalue01',
            type: 'radio',
            description: '<p>How useful were this term\'s training nights for your operational skills?</p>',
            required: true,
            options: ['Very useful', 'Useful', 'Somewhat useful', 'Not useful'],
            renderAs: 'radio',
        },
        {
            id: 'fld_topics02',
            type: 'checkboxes',
            description: '<p>Which topics would you like more training on? Select <strong>all</strong> that apply.</p>',
            required: false,
            options: ['Breathing apparatus', 'Pumps and hydrants', 'Road crash rescue', 'Hazardous materials', 'Other'],
        },
        {
            id: 'fld_nighttime03',
            type: 'boolean',
            description: '<p>Does the current 7:00 pm start time suit you?</p>',
            required: true,
            options: [],
            renderAs: 'radio',
        },
        {
            id: 'fld_suggestions04',
            type: 'text_multi',
            description: '<p>Any other suggestions for training nights?</p>',
            required: false,
            options: [],
        },
    ],
};

function buildAuthoringSchema(joiSchema, title) {
    return {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        title,
        ...joiDescToJsonSchema(joiSchema.describe()),
    };
}

/**
 * @returns {{ schema: object, example: object }} JSON Schema for a form definition file
 *   and a valid example form.
 */
function getFormAuthoringSchema() {
    return { schema: buildAuthoringSchema(formSchema, 'OpReady skill verification form'), example: FORM_EXAMPLE };
}

/**
 * @returns {{ schema: object, example: object }} JSON Schema for a survey definition file
 *   and a valid example survey.
 */
function getSurveyAuthoringSchema() {
    return { schema: buildAuthoringSchema(surveySchema, 'OpReady member survey'), example: SURVEY_EXAMPLE };
}

module.exports = { getFormAuthoringSchema, getSurveyAuthoringSchema, joiDescToJsonSchema, FORM_EXAMPLE, SURVEY_EXAMPLE };
