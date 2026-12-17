const Joi = require("joi");

const formSchema = Joi.object({
  id: Joi.alternatives()
    .try(Joi.number(), Joi.string().pattern(/^fld_[a-z0-9]+$/))
    .optional(),
  name: Joi.string().required().trim().max(255),
  intro: Joi.string().allow("").default(""),
  status: Joi.number().valid(0, 1).default(0),
  min_score: Joi.number().min(0).required(),
  min_score_type: Joi.string().valid("number", "percentage").required(),
  max_tries: Joi.number().min(1).default(1),
  // What a member sees when they reopen the link of a form they passed, and for how
  // many hours after it was accepted (0 = no limit).
  member_results_view: Joi.string().valid("none", "answers", "full").default("none"),
  member_results_hours: Joi.number().integer().min(0).max(8760).default(0),
  structure: Joi.array()
    .items(
      Joi.object({
        id: Joi.string()
          .pattern(/^fld_[a-z0-9]+$/)
          .required(),
        type: Joi.string()
          .valid("text_multi", "radio", "checkboxes", "boolean")
          .required(),
        description: Joi.string().required(),
        required: Joi.boolean().required(),
        options: Joi.when("type", {
          is: Joi.valid("radio", "checkboxes"),
          then: Joi.array().items(Joi.string()).min(1).required(),
          otherwise: Joi.array().max(0),
        }),
        renderAs: Joi.string().valid("radio", "dropdown").optional(),
        correctAnswer: Joi.alternatives()
          .try(Joi.string().allow("", null), Joi.array().items(Joi.string()))
          .optional(),
        points: Joi.number().min(0).default(1), // Weight for this question
      })
    )
    .required(),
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

module.exports = { validateForm, validateBulkData, validateMember, validateSkill, validateQuizGame };
