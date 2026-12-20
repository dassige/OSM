const Joi = require("joi");

// The .description() texts below are also published as the form JSON Schema
// (GET /api/forms/schema → services/form-schema-doc.js) that the Manage Forms
// "AI Form Generation" prompt embeds. Keep them accurate when changing a rule, and give
// any new field a description so AI-generated forms learn about it. Fields marked
// .meta({ internal: true }) are left out of that schema (not for authors to set).
const formSchema = Joi.object({
  id: Joi.alternatives()
    .try(Joi.number(), Joi.string().pattern(/^fld_[a-z0-9]+$/))
    .optional()
    .meta({ internal: true }),
  name: Joi.string().required().trim().max(255)
    .description('Form title shown to members, e.g. "IS1 - Operational Safety".'),
  intro: Joi.string().allow("").default("")
    .description("Introduction shown above the questions, as simple HTML (<p>, <strong>, <em>, <ul>/<li>, <a>). State what the form verifies and name the source document."),
  status: Joi.number().valid(0, 1).default(0)
    .description("1 = active (can be issued to members), 0 = draft. Use 0 so an admin reviews the form before enabling it."),
  min_score: Joi.number().min(0).required()
    .description("Pass mark, read according to min_score_type."),
  min_score_type: Joi.string().valid("number", "percentage").required()
    .description('"percentage" = min_score is a % of the total points; "number" = min_score is a raw points total.'),
  max_tries: Joi.number().min(1).default(1)
    .description("How many attempts a member gets before the form is failed."),
  // What a member sees when they reopen the link of a form they passed, and for how
  // many hours after it was accepted (0 = no limit).
  member_results_view: Joi.string().valid("none", "answers", "full").default("none")
    .description('What a member who passed sees when reopening the link: "none" = nothing, "answers" = score and own answers marked right/wrong, "full" = also the correct answers.'),
  member_results_hours: Joi.number().integer().min(0).max(8760).default(0)
    .description("For how many hours after acceptance the results can be seen (0 = no limit)."),
  structure: Joi.array()
    .items(
      Joi.object({
        id: Joi.string()
          .pattern(/^fld_[a-z0-9]+$/)
          .required()
          .description('Unique question id: "fld_" followed by lowercase letters and digits only (no further underscores), e.g. "fld_is1hazard01".'),
        type: Joi.string()
          .valid("text_multi", "radio", "checkboxes", "boolean")
          .required()
          .description('"radio" = single choice (exactly one correct option); "checkboxes" = multiple response (several correct options; each wrong pick deducts points); "boolean" = Yes/No; "text_multi" = paragraph answer graded by AI against the reference answer.'),
        description: Joi.string().required()
          .description("The question text, as simple HTML (<p>, <strong>, <em>, <ul>/<li>, <br>)."),
        required: Joi.boolean().required()
          .description("Whether the member must answer. Use true for scored questions."),
        options: Joi.when("type", {
          is: Joi.valid("radio", "checkboxes"),
          then: Joi.array().items(Joi.string()).min(1).required(),
          otherwise: Joi.array().max(0),
        }).description('Answer options as plain text (no HTML). Required for "radio" and "checkboxes"; must be empty or left out for "boolean" and "text_multi".'),
        renderAs: Joi.string().valid("radio", "dropdown").optional()
          .description('How "radio" and "boolean" questions are displayed: "radio" buttons (default) or a "dropdown". Ignored for other types.'),
        correctAnswer: Joi.alternatives()
          .try(Joi.string().allow("", null), Joi.array().items(Joi.string()))
          .optional()
          .description('The answer key. "radio": the correct option text, character for character. "checkboxes": an array of the correct option texts, character for character. "boolean": "Yes" or "No". "text_multi": the reference answer / marking guide the AI examiner grades against (key points a full-marks answer contains, with their share of the points).'),
        points: Joi.number().min(0).default(1) // Weight for this question
          .description("Weight of this question in the total score. Checkboxes split the points across the correct options."),
      })
    )
    .required()
    .description("The questions, in the order they are shown."),
}).unknown(true); // Allow other DB fields like public_id during validation

const bulkFormSchema = Joi.array().items(formSchema).min(1).required();

const validateForm = (req, res, next) => {
  // PUT allows partial updates so individual fields (e.g. status toggle) can be patched without resending the full structure
  const schema = req.method === 'PUT' 
    ? formSchema.fork(['name', 'structure', 'min_score', 'min_score_type'], (s) => s.optional())
    : formSchema;

  // noDefaults on PUT: a partial update (e.g. the status toggle sends only { status })
  // must not fill in defaults for the fields it left out - that wiped the intro and
  // reset max attempts and the member results settings.
  const { error, value } = schema.validate(req.body, {
    abortEarly: false,
    stripUnknown: true,
    noDefaults: req.method === 'PUT',
  });
  if (error) return res.status(400).json({ error: 'Validation Failed', details: error.details.map(d => d.message) });
  req.body = value;
  next();
};
const validateBulkData = (data) => {
  return bulkFormSchema.validate(data, {
    abortEarly: false,
    stripUnknown: true,
  });
};

// ── Survey template ─────────────────────────────────────────────────────────
// Like formSchema, the .description() texts are published as the survey JSON Schema
// (GET /api/surveys/schema → services/form-schema-doc.js) used by the Manage Surveys
// "AI Survey Generation" prompt. Surveys are not scored: no answer key or points.
// Kept lenient where the builder already allows it (empty question text, no questions
// yet), so saving existing surveys keeps working.
const surveyQuestionSchema = Joi.object({
  id: Joi.string()
    .pattern(/^fld_[a-z0-9]+$/)
    .required()
    .description('Unique question id: "fld_" followed by lowercase letters and digits only (no further underscores), e.g. "fld_trainingtimes01".'),
  type: Joi.string()
    .valid("text_multi", "radio", "checkboxes", "boolean")
    .required()
    .description('"radio" = single choice; "checkboxes" = multiple choice (select all that apply); "boolean" = Yes/No; "text_multi" = free-text paragraph answer.'),
  description: Joi.string().allow("").required()
    .description("The question text, as simple HTML (<p>, <strong>, <em>, <ul>/<li>, <br>)."),
  required: Joi.boolean().default(false)
    .description("Whether the member must answer before submitting."),
  options: Joi.when("type", {
    is: Joi.valid("radio", "checkboxes"),
    then: Joi.array().items(Joi.string()).min(1).required(),
    otherwise: Joi.array().max(0),
  }).description('Answer options as plain text (no HTML). Required for "radio" and "checkboxes"; must be empty or left out for "boolean" and "text_multi".'),
  renderAs: Joi.string().valid("radio", "dropdown").optional()
    .description('How "radio" and "boolean" questions are displayed: "radio" buttons (default) or a "dropdown". Ignored for other types.'),
  // Derived by the survey builder on save (name = id, label = plain-text question);
  // accepted and kept, but not for authors to set.
  name: Joi.string().allow("").optional().meta({ internal: true }),
  label: Joi.string().allow("").optional().meta({ internal: true }),
});

const surveySchema = Joi.object({
  name: Joi.string().required().trim().max(255)
    .description('Survey title shown to members, e.g. "Training Night Feedback".'),
  intro: Joi.string().allow("").default("")
    .description("Introduction shown above the questions, as simple HTML (<p>, <strong>, <em>, <ul>/<li>, <a>). Say what the survey is for and roughly how long it takes."),
  status: Joi.number().valid(0, 1).default(0)
    .description("1 = active (can be published to members), 0 = draft. Use 0 so an admin reviews the survey before enabling it."),
  is_anonymous: Joi.number().valid(0, 1).optional()
    .description("1 = anonymous: responses are not linked to the member who gave them; 0 = identified: admins see who answered what."),
  structure: Joi.array().items(surveyQuestionSchema).required()
    .description("The questions, in the order they are shown."),
}).unknown(true); // Allow other DB fields like id / public_id during validation

const bulkSurveySchema = Joi.array().items(surveySchema).min(1).required();

const validateSurvey = (req, res, next) => {
  // PUT allows partial updates (e.g. the status toggle sends only { status }); noDefaults
  // keeps the fields it left out untouched.
  const schema = req.method === 'PUT'
    ? surveySchema.fork(['name', 'structure'], (s) => s.optional())
    : surveySchema;
  const { error, value } = schema.validate(req.body, {
    abortEarly: false,
    stripUnknown: true,
    noDefaults: req.method === 'PUT',
  });
  if (error) return res.status(400).json({ error: 'Validation Failed', details: error.details.map(d => d.message) });
  req.body = value;
  next();
};

const validateSurveyBulkData = (data) => bulkSurveySchema.validate(data, { abortEarly: false, stripUnknown: true });

// ── Member ──────────────────────────────────────────────────────────────────

const memberSchema = Joi.object({
    name: Joi.string().required().trim().max(255),
    email: Joi.string().email({ tlds: { allow: false } }).allow('', null).optional(),
    mobile: Joi.string().allow('', null).max(30).optional(),
    messengerId: Joi.string().allow('', null).optional(),
    notificationPreference: Joi.string().valid('email', 'whatsapp', 'email,whatsapp', 'whatsapp,email', 'both', 'none').default('email'),
    enabled: Joi.alternatives().try(Joi.boolean(), Joi.number().valid(0, 1)).optional(),
    // ETL enrichment fields
    rank:          Joi.string().allow('', null).max(10).optional(),
    first_name:    Joi.string().allow('', null).max(100).optional(),
    last_name:     Joi.string().allow('', null).max(100).optional(),
    member_osm_id: Joi.string().allow('', null).max(255).optional(),
    // FENZ employee number — links the member to AMS availability data
    employee_number: Joi.string().allow('', null).trim().max(20).pattern(/^[A-Za-z0-9-]+$/)
        .messages({ 'string.pattern.base': 'Employee number may only contain letters, digits and dashes' }).optional(),
});

const validateMember = (req, res, next) => {
    const schema = req.method === 'PUT'
        ? memberSchema.fork(['name'], s => s.optional())
        : memberSchema;
    const { error, value } = schema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) return res.status(400).json({ error: 'Validation Failed', details: error.details.map(d => d.message) });
    req.body = value;
    next();
};

// ── Skill ───────────────────────────────────────────────────────────────────

const skillSchema = Joi.object({
    name: Joi.string().required().trim().max(255),
    url_type: Joi.string().valid('internal', 'external', 'none').required(),
    // M-09: Restrict URL scheme to http/https to prevent javascript: URIs — only applies
    // when url_type is 'external'. For 'internal' skills, `url` holds the linked form's
    // public_id (a UUID, not a URL), so it just needs to be a non-empty string.
    url: Joi.when('url_type', {
        is: 'external',
        then: Joi.string().uri({ scheme: ['http', 'https'] }).allow('', null).optional(),
        otherwise: Joi.string().allow('', null).optional(),
    }),
    critical_skill: Joi.alternatives().try(Joi.boolean(), Joi.number().valid(0, 1)).optional(),
    enabled: Joi.alternatives().try(Joi.boolean(), Joi.number().valid(0, 1)).optional(),
    // ETL enrichment fields
    skill_osm_id:  Joi.string().allow('', null).max(255).optional(),
    skill_category: Joi.string().allow('', null).max(100).optional(),
    // Linked refresher material — a Knowledge Base document id (see kb-link-picker.js)
    kb_document_id: Joi.number().integer().allow(null, '').optional(),
});

const validateSkill = (req, res, next) => {
    const schema = req.method === 'PUT'
        ? skillSchema.fork(['name', 'url_type'], s => s.optional())
        : skillSchema;
    const { error, value } = schema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) return res.status(400).json({ error: 'Validation Failed', details: error.details.map(d => d.message) });
    req.body = value;
    next();
};

// ── Quiz Game ────────────────────────────────────────────────────────────────

// Mirrors the forms.structure question schema (score-based games are "basically a form").
// Timed games reuse the same shape but the UI restricts them to type 'radio' with a
// fixed 4-option layout and uses timeLimitSeconds instead of points.
const quizQuestionSchema = Joi.object({
    id: Joi.string().required(),
    type: Joi.string().valid('text_multi', 'radio', 'checkboxes', 'boolean').default('radio'),
    description: Joi.string().required(),
    required: Joi.boolean().default(true),
    options: Joi.when('type', {
        is: Joi.valid('radio', 'checkboxes'),
        then: Joi.array().items(Joi.string()).min(1).required(),
        otherwise: Joi.array().max(0),
    }),
    renderAs: Joi.string().valid('radio', 'dropdown').optional(),
    correctAnswer: Joi.alternatives().try(Joi.string().allow('', null), Joi.array().items(Joi.string())).optional(),
    points: Joi.number().min(0).default(1),
    timeLimitSeconds: Joi.number().min(5).max(300).default(20),
});

const quizGameSchema = Joi.object({
    name: Joi.string().required().trim().max(255),
    description: Joi.string().allow('', null).max(1000).optional(),
    game_type: Joi.string().valid('score', 'timed').required(),
    enabled: Joi.alternatives().try(Joi.boolean(), Joi.number().valid(0, 1)).optional(),
    questions: Joi.array().items(quizQuestionSchema).default([]),
});

const validateQuizGame = (req, res, next) => {
    const schema = req.method === 'PUT'
        ? quizGameSchema.fork(['name', 'game_type'], s => s.optional())
        : quizGameSchema;
    const { error, value } = schema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) return res.status(400).json({ error: 'Validation Failed', details: error.details.map(d => d.message) });
    req.body = value;
    next();
};

module.exports = {
  formSchema, validateForm, validateBulkData,
  surveySchema, validateSurvey, validateSurveyBulkData,
  validateMember, validateSkill, validateQuizGame,
};
