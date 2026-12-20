// services/forms-service.js
const db = require("./db");
const crypto = require("crypto");
const aiService = require("./ai-service");
const aiSettings = require("./ai-settings");
const logger = require("./logger");
const { sanitizeRichText, sanitizeQuestionStructure } = require("./html-sanitizer");

// Scoring and member-results settings of a form. Only the keys present in `data`
// are returned, so a partial update leaves the other columns alone.
const FORM_SETTING_COLUMNS = [
  "min_score",
  "min_score_type",
  "max_tries",
  "member_results_view",
  "member_results_hours",
];
function pickFormSettings(data = {}) {
  const out = {};
  for (const col of FORM_SETTING_COLUMNS) {
    if (data[col] !== undefined && data[col] !== null) out[col] = data[col];
  }
  return out;
}

async function getAllForms() {
  const database = await db.initDB();
  return await database.all(
    "SELECT id, public_id, name, status, created_at FROM forms ORDER BY name ASC",
  );
}

async function getAllFormsFull() {
  const database = await db.initDB();
  const forms = await database.all("SELECT * FROM forms ORDER BY name ASC");
  return forms.map((f) => {
    try {
      f.structure = JSON.parse(f.structure);
    } catch (e) {
      f.structure = [];
    }
    return f;
  });
}

async function importBulkForms(formsArray) {
  const database = await db.initDB();
  await database.exec("BEGIN TRANSACTION");
  try {
    await database.run("DELETE FROM forms");
    for (const f of formsArray) {
      const structure =
        typeof f.structure === "string"
          ? (() => { try { return JSON.parse(f.structure); } catch { return []; } })()
          : (f.structure || []);
      const structureStr = JSON.stringify(sanitizeQuestionStructure(structure));
      const pubId = f.public_id || crypto.randomUUID();
      const status = f.status !== undefined ? f.status : 0;
      const createdAt = f.created_at || new Date().toISOString();
      // Scoring and member-results settings travel with the export - without them
      // every imported form fell back to the column defaults.
      const settings = pickFormSettings(f);
      const cols = ["public_id", "name", "status", "intro", "structure", "created_at", ...Object.keys(settings)];
      await database.run(
        `INSERT INTO forms (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
        pubId,
        f.name,
        status,
        sanitizeRichText(f.intro || ""),
        structureStr,
        createdAt,
        ...Object.values(settings),
      );
    }
    await database.exec("COMMIT");
    return true;
  } catch (e) {
    await database.exec("ROLLBACK");
    throw e;
  }
}

async function getFormByPublicId(publicId) {
  const database = await db.initDB();
  const form = await database.get(
    "SELECT * FROM forms WHERE public_id = ?",
    publicId,
  );
  if (form) {
    try {
      form.structure = JSON.parse(form.structure);
    } catch (e) {
      form.structure = [];
    }
  }
  return form;
}

async function getFormById(id) {
  const database = await db.initDB();
  const form = await database.get("SELECT * FROM forms WHERE id = ?", id);
  if (form) {
    try {
      form.structure = JSON.parse(form.structure);
    } catch (e) {
      form.structure = [];
    }
  }
  return form;
}

// `settings` may carry min_score, min_score_type, max_tries, member_results_view and
// member_results_hours. Any left out take the column defaults.
async function createForm(name, status = 0, intro = "", structure = [], settings = {}) {
  const database = await db.initDB();
  // H-04/N-XSS-1: sanitize rich text at write time so every consumer of this
  // form (forms-view.html's public rendering, exports, reports) reads safe HTML.
  const jsonStructure = JSON.stringify(sanitizeQuestionStructure(structure));
  const publicId = crypto.randomUUID();
  const extra = pickFormSettings(settings);
  const cols = ["public_id", "name", "status", "intro", "structure", ...Object.keys(extra)];
  const result = await database.run(
    `INSERT INTO forms (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
    publicId,
    name,
    status ? 1 : 0,
    sanitizeRichText(intro || ""),
    jsonStructure,
    ...Object.values(extra),
  );
  return result.lastID;
}

async function updateForm(id, data) {
  const database = await db.initDB();
  const {
    name,
    status,
    intro,
    structure,
    min_score,
    min_score_type,
    max_tries,
    member_results_view,
    member_results_hours,
  } = data;
  const updates = [];
  const params = [];
  if (name !== undefined) {
    updates.push("name = ?");
    params.push(name);
  }
  if (status !== undefined) {
    updates.push("status = ?");
    params.push(status ? 1 : 0);
  }
  if (intro !== undefined) {
    updates.push("intro = ?");
    params.push(sanitizeRichText(intro));
  }
  if (structure !== undefined) {
    updates.push("structure = ?");
    params.push(JSON.stringify(sanitizeQuestionStructure(structure)));
  }
  if (min_score !== undefined) {
    updates.push("min_score = ?");
    params.push(min_score);
  }
  if (min_score_type !== undefined) {
    updates.push("min_score_type = ?");
    params.push(min_score_type);
  }
  if (max_tries !== undefined) {
    updates.push("max_tries = ?");
    params.push(max_tries);
  }
  if (member_results_view !== undefined) {
    updates.push("member_results_view = ?");
    params.push(member_results_view);
  }
  if (member_results_hours !== undefined) {
    updates.push("member_results_hours = ?");
    params.push(member_results_hours);
  }

  if (updates.length === 0) return;
  params.push(id);
  await database.run(
    `UPDATE forms SET ${updates.join(", ")} WHERE id = ?`,
    params,
  );
}

async function getFormUsage(id) {
  const database = await db.initDB();
  const form = await database.get(
    "SELECT public_id FROM forms WHERE id = ?",
    id,
  );
  if (!form) return [];

  const skills = await database.all(
    "SELECT name FROM skills WHERE url = ? AND url_type = 'internal'",
    form.public_id,
  );
  return skills.map((s) => s.name);
}

async function deleteForm(id) {
  const database = await db.initDB();
  const form = await database.get(
    "SELECT public_id FROM forms WHERE id = ?",
    id,
  );
  if (!form) return;

  await database.exec("BEGIN TRANSACTION");
  try {
    await database.run(
      "UPDATE skills SET url = '', url_type = 'external' WHERE url = ? AND url_type = 'internal'",
      form.public_id,
    );
    await database.run("DELETE FROM forms WHERE id = ?", id);

    await database.exec("COMMIT");
  } catch (e) {
    await database.exec("ROLLBACK");
    throw e;
  }
}
async function ensureLiveForm(
  memberId,
  skillId,
  skillExpiringDate,
  formPublicId,
) {
  const database = await db.initDB();
  const existing = await database.get(
    `SELECT form_access_code FROM live_forms WHERE is_archived = 0 AND member_id = ? AND skill_id = ? AND form_status = 'sent'`,
    memberId,
    skillId,
  );
  if (existing) {
    return existing.form_access_code;
  }

  // Snapshot the form template at issuance time so future edits don't affect this record
  const form = await getFormByPublicId(formPublicId);
  const snapshot = form
    ? JSON.stringify({
        name: form.name,
        intro: form.intro,
        structure: form.structure,
        min_score: form.min_score,
        min_score_type: form.min_score_type,
        max_tries: form.max_tries,
      })
    : null;

  const accessCode = crypto.randomUUID();
  const now = new Date().toISOString();

  await database.run(
    `INSERT INTO live_forms (skill_id, skill_expiring_date, member_id, skill_form_public_id, form_access_code, form_status, form_sent_datetime, form_snapshot)
     VALUES (?, ?, ?, ?, ?, 'sent', ?, ?)`,
    skillId,
    skillExpiringDate,
    memberId,
    formPublicId,
    accessCode,
    now,
    snapshot,
  );
  return accessCode;
}

//  Create a retry form based on a previous attempt
async function createRetryLiveForm(previousId) {
  const database = await db.initDB();
  const prev = await database.get(
    `SELECT * FROM live_forms WHERE id = ?`,
    previousId,
  );
  if (!prev) throw new Error("Original form not found");

  const accessCode = crypto.randomUUID();
  const newTries = 1;

  await database.run(
    `INSERT INTO live_forms (skill_id, skill_expiring_date, member_id, skill_form_public_id, form_access_code, form_status, tries, form_snapshot)
         VALUES (?, ?, ?, ?, ?, 'sent', ?, ?)`,
    prev.skill_id,
    prev.skill_expiring_date,
    prev.member_id,
    prev.skill_form_public_id,
    accessCode,
    newTries,
    prev.form_snapshot,
  );

  return accessCode;
}

function buildLiveFormsWhere(filters) {
  let clauses = ["1=1"];
  let params = [];

  // Ensure "true", "1", or boolean true all map to 1 (Archived)
  const archVal =
    filters.isArchived === "true" ||
    filters.isArchived === 1 ||
    filters.isArchived === true
      ? 1
      : 0;

  clauses.push("lf.is_archived = ?");
  params.push(archVal);

  if (filters.memberId) {
    clauses.push("lf.member_id = ?");
    params.push(filters.memberId);
  }
  if (filters.skillId) {
    clauses.push("lf.skill_id = ?");
    params.push(filters.skillId);
  }
  if (filters.status) {
    if (filters.status === "submitted") {
      // Treat 'submitted' as an umbrella for all completed/reviewed states
      clauses.push("lf.form_status IN ('submitted', 'accepted', 'rejected')");
    } else {
      // Maintain specific filtering for 'sent', 'accepted', 'rejected', or 'disabled'
      clauses.push("lf.form_status = ?");
      params.push(filters.status);
    }
  }

  if (filters.sentStart) {
    clauses.push("lf.form_sent_datetime >= ?");
    params.push(filters.sentStart + " 00:00:00");
  }
  if (filters.sentEnd) {
    clauses.push("lf.form_sent_datetime <= ?");
    params.push(filters.sentEnd + " 23:59:59");
  }

  if (filters.subStart) {
    clauses.push("lf.form_submitted_datetime >= ?");
    params.push(filters.subStart + " 00:00:00");
  }
  if (filters.subEnd) {
    clauses.push("lf.form_submitted_datetime <= ?");
    params.push(filters.subEnd + " 23:59:59");
  }
  if (filters.tries) {
    clauses.push("lf.tries = ?");
    params.push(filters.tries);
  }
  return { where: clauses.join(" AND "), params };
}

async function setArchiveStatus(id, isArchived) {
  const database = await db.initDB();
  await database.run(
    "UPDATE live_forms SET is_archived = ? WHERE id = ?",
    isArchived ? 1 : 0,
    id,
  );
}
async function getLiveForms(filters = {}, pagination = null) {
  const database = await db.initDB();
  const { where, params } = buildLiveFormsWhere(filters);

  const countResult = await database.get(
    `SELECT COUNT(*) as total FROM live_forms lf WHERE ${where}`,
    params,
  );
  const total = countResult.total;

  let query = `
        SELECT lf.*, m.name as member_name,
               m.rank as member_rank, m.first_name as member_first_name, m.last_name as member_last_name,
               s.name as skill_name
        FROM live_forms lf
        LEFT JOIN members m ON lf.member_id = m.id
        LEFT JOIN skills s ON lf.skill_id = s.id
        WHERE ${where}
        ORDER BY lf.form_sent_datetime DESC
    `;

  const dataParams = [...params];

  if (pagination && pagination.limit) {
    query += ` LIMIT ? OFFSET ?`;
    dataParams.push(pagination.limit, pagination.offset || 0);
  }

  const records = await database.all(query, dataParams);

  return { records, total };
}

// Purge Live Forms based on filters
async function purgeLiveForms(filters) {
  const database = await db.initDB();
  const { where, params } = buildLiveFormsWhere(filters);

  // Note: buildLiveFormsWhere prefixes columns with 'lf.'.
  // For DELETE, we need to be careful with aliases in SQLite.
  // However, since we filter on ID/Status/Date which exist on the main table,
  // we can strip the 'lf.' prefix for the DELETE query or use a subquery.
  // Subquery is safer to reuse logic.

  const deleteQuery = `DELETE FROM live_forms WHERE id IN (SELECT lf.id FROM live_forms lf WHERE ${where})`;
  const result = await database.run(deleteQuery, params);
  return result.changes;
}

//  Delete Live Form
async function deleteLiveForm(id) {
  const database = await db.initDB();
  await database.run(`DELETE FROM live_forms WHERE id = ?`, id);
}

async function getLiveFormByCode(code) {
  const database = await db.initDB();
  const result = await database.get(
    `
        SELECT lf.*, 
               f.name as form_name, f.intro, f.structure, 
               f.max_tries, f.min_score, f.min_score_type,
               f.member_results_view, f.member_results_hours,
               m.name as member_name, m.email as member_email,
               m.rank as member_rank, m.first_name as member_first_name, m.last_name as member_last_name,
               s.name as skill_name
        FROM live_forms lf
        LEFT JOIN forms f ON lf.skill_form_public_id = f.public_id
        LEFT JOIN members m ON lf.member_id = m.id
        LEFT JOIN skills s ON lf.skill_id = s.id
        WHERE lf.form_access_code = ?
    `,
    code,
  );

  if (result) {
    if (result.form_snapshot) {
      try {
        const snap = JSON.parse(result.form_snapshot);
        result.form_name = snap.name;
        result.intro = snap.intro;
        result.structure = snap.structure;
        result.min_score = snap.min_score;
        result.min_score_type = snap.min_score_type;
        result.max_tries = snap.max_tries;
      } catch (e) {
        try { result.structure = JSON.parse(result.structure); } catch (e2) { result.structure = []; }
      }
    } else {
      try { result.structure = JSON.parse(result.structure); } catch (e) { result.structure = []; }
    }

    if (result.form_submitted_data) {
      try {
        result.form_submitted_data = JSON.parse(result.form_submitted_data);
      } catch (e) {}
    }
  }
  return result;
}
async function submitLiveForm(code, formData) {
  const database = await db.initDB();
  const now = new Date().toISOString();
  await database.run(
    `UPDATE live_forms 
     SET form_status = 'submitted', 
         form_submitted_datetime = ?, 
         form_submitted_data = ?
     WHERE form_access_code = ?`,
    now,
    JSON.stringify(formData),
    code,
  );
}
async function getLiveFormSubmission(id) {
  const database = await db.initDB();
  const result = await database.get(
    `
        SELECT lf.*, 
               f.name as form_name, f.intro, f.structure, 
               f.max_tries, f.min_score, f.min_score_type, lf.ai_feedback,
               f.member_results_view, f.member_results_hours,
               m.name as member_name, m.email as member_email, m.mobile as member_mobile, m.notificationPreference as member_prefs,
               m.rank as member_rank, m.first_name as member_first_name, m.last_name as member_last_name,
               s.name as skill_name
        FROM live_forms lf
        LEFT JOIN forms f ON lf.skill_form_public_id = f.public_id
        LEFT JOIN members m ON lf.member_id = m.id
        LEFT JOIN skills s ON lf.skill_id = s.id
        WHERE lf.id = ?
    `,
    id,
  );
  if (result) {
    if (result.form_snapshot) {
      try {
        const snap = JSON.parse(result.form_snapshot);
        result.form_name = snap.name;
        result.intro = snap.intro;
        result.structure = snap.structure;
        result.min_score = snap.min_score;
        result.min_score_type = snap.min_score_type;
        result.max_tries = snap.max_tries;
      } catch (e) {
        try { result.structure = JSON.parse(result.structure); } catch (e2) { result.structure = []; }
      }
    } else {
      try { result.structure = JSON.parse(result.structure); } catch (e) { result.structure = []; }
    }

    if (result.form_submitted_data) {
      try {
        result.form_submitted_data = JSON.parse(result.form_submitted_data);
      } catch (e) {}
    }

    if (result.ai_feedback) {
      try {
        result.ai_feedback = JSON.parse(result.ai_feedback);
      } catch (e) {
        result.ai_feedback = {};
      }
    }
  }

  return result;
}
async function checkSubmittedStatus(memberId, skillId) {
  const database = await db.initDB();
  const record = await database.get(
    `SELECT id FROM live_forms WHERE is_archived = 0 AND member_id = ? AND skill_id = ? AND form_status IN ('submitted', 'accepted', 'rejected')`,
    memberId,
    skillId,
  );
  return !!record;
}
async function getAllActiveStatuses(visibilityDays) {
  const database = await db.initDB();
  return await database.all(
    `
        SELECT member_id, skill_id, form_status 
        FROM live_forms 
        WHERE is_archived = 0 AND (
            form_status IN ('sent', 'submitted')
            OR (form_status IN ('accepted', 'rejected') AND form_reviewed_datetime >= datetime('now', '-' || ? || ' days'))
        )
    `,
    visibilityDays,
  );
}
async function calculateFormScore(structure, submittedData, skipAi = false) {
  let totalAchieved = 0;
  let totalPossible = 0;
  const aiFeedback = {};
  // The provider chosen in System Tools → AI, read once per scoring run.
  const hasTextQuestions = structure.some((f) => f.type === "text_multi" && f.correctAnswer);
  const ai = !skipAi && hasTextQuestions ? await aiSettings.getActiveAiConfig() : { enabled: false };

  for (const field of structure) {
    const weight = parseFloat(field.points) || 0;
    totalPossible += weight;
    // Handle both array (checkboxes) and string inputs
    const submitted = submittedData[field.id] || submittedData[`${field.id}[]`];

    if (!submitted) continue;

    if (field.type === "radio" || field.type === "boolean") {
      if (submitted === field.correctAnswer) {
        totalAchieved += weight;
      }
    } else if (field.type === "checkboxes") {
      const correctArr = Array.isArray(field.correctAnswer)
        ? field.correctAnswer
        : [];
      const subArr = Array.isArray(submitted) ? submitted : [submitted];

      if (correctArr.length === 0) continue;

      const pointsPerOption = weight / correctArr.length;
      let questionScore = 0;

      subArr.forEach((val) => {
        if (correctArr.includes(val)) {
          questionScore += pointsPerOption;
        } else {
          questionScore -= pointsPerOption;
        }
      });
      totalAchieved += Math.max(0, questionScore);
    } else if (field.type === "text_multi") {
      if (ai.enabled && field.correctAnswer) {
        try {
          const aiResponse = await aiService.evaluateTextAnswer(
            field.description,
            field.correctAnswer,
            submitted,
            weight,
            ai,
          );

          const evalResult = aiResponse.result || {
            score: 0,
            justification: "AI Error",
          };

          totalAchieved += evalResult.score || 0;
          aiFeedback[field.id] = {
            score: evalResult.score || 0,
            reason: evalResult.justification,
          };
          if (evalResult.reviewSuggested) aiFeedback[field.id].reviewSuggested = true;
        } catch (e) {
          logger.error("AI Eval Failed", e);
          aiFeedback[field.id] = { score: 0, reason: "AI Service Unavailable" };
        }
      } else {
        // Fallback for manual review
aiFeedback[field.id] = { score: 0, reason: "Manual review required (or cached)." };      }
    }
  }

  return {
    achieved: totalAchieved,
    maximum: totalPossible,
    feedback: aiFeedback,
    aiProvider: ai.enabled ? ai.provider : null, // provider that graded paragraph answers, if any
  };
}

async function updateLiveFormStatus(
  id,
  status,
  score = undefined,
  feedback = undefined,
) {
  const database = await db.initDB();
  const reviewedDate =
    status === "accepted" || status === "rejected"
      ? new Date().toISOString()
      : null;

  let query = `UPDATE live_forms SET form_status = ?, form_reviewed_datetime = ?`;
  const params = [status, reviewedDate];

  if (score !== undefined) {
    query += `, current_score = ?`;
    params.push(score);
  }

  if (feedback !== undefined) {
    query += `, ai_feedback = ?`;
    params.push(JSON.stringify(feedback));
  }

  query += ` WHERE id = ?`;
  params.push(id);

  await database.run(query, params);
}
async function incrementTries(id) {
  const database = await db.initDB();
  await database.run(
    "UPDATE live_forms SET tries = tries + 1 WHERE id = ?",
    id,
  );
}

// ── Member results view ─────────────────────────────────────────────────────
// A member who passed a form can reopen its link and see their results, when the
// form allows it. The view level and time limit are read from the current form
// (not the copy taken when the form was sent), so changing them applies to forms
// already sent. The time limit counts from when the form was accepted.

const MEMBER_RESULTS_LEVELS = new Set(["answers", "full"]);

/**
 * Whether the member may see the results of a live form.
 * @param {object} liveForm row from getLiveFormByCode / getLiveFormSubmission
 * @param {number} [now] epoch ms, for tests
 * @returns {{ available: boolean, reason: string|null, level: string, availableUntil: string|null }}
 *   reason: 'not_accepted' | 'disabled' | 'expired' | null
 */
function getMemberResultsAccess(liveForm, now = Date.now()) {
  const level = MEMBER_RESULTS_LEVELS.has(liveForm?.member_results_view)
    ? liveForm.member_results_view
    : "none";
  const hours = Math.max(0, parseInt(liveForm?.member_results_hours, 10) || 0);

  let availableUntil = null;
  if (hours > 0) {
    const acceptedAt = Date.parse(liveForm?.form_reviewed_datetime || "");
    // No acceptance time on record: with a time limit set, treat it as expired.
    availableUntil = Number.isNaN(acceptedAt)
      ? new Date(0).toISOString()
      : new Date(acceptedAt + hours * 3600 * 1000).toISOString();
  }

  let reason = null;
  if (!liveForm || liveForm.form_status !== "accepted") reason = "not_accepted";
  else if (level === "none") reason = "disabled";
  else if (availableUntil && Date.parse(availableUntil) <= now) reason = "expired";

  return { available: reason === null, reason, level, availableUntil };
}

/**
 * The results payload shown to the member. Built for a public, unauthenticated
 * caller: no contact details, no internal review flags, and at the 'answers' level
 * no correct answers or reference text.
 */
async function buildMemberResults(liveForm, access) {
  const structure = Array.isArray(liveForm.structure) ? liveForm.structure : [];
  const submitted = liveForm.form_submitted_data && typeof liveForm.form_submitted_data === "object"
    ? liveForm.form_submitted_data
    : {};
  const { maximum } = await calculateFormScore(structure, submitted, true);

  let aiFeedback = liveForm.ai_feedback;
  if (typeof aiFeedback === "string") {
    try { aiFeedback = JSON.parse(aiFeedback); } catch (e) { aiFeedback = {}; }
  }
  const feedback = {};
  for (const [fieldId, fb] of Object.entries(aiFeedback || {})) {
    if (fb && typeof fb === "object") feedback[fieldId] = { score: fb.score, reason: fb.reason };
  }

  const showAnswers = access.level === "full";
  const memberStructure = structure.map((field) => {
    const { correctAnswer, ...rest } = field;
    if (!showAnswers) {
      // Right/wrong marks for the choice questions are worked out here, so the
      // correct answers never reach the browser.
      const sub = submitted[field.id] ?? submitted[`${field.id}[]`];
      const subArr = (Array.isArray(sub) ? sub : [sub])
        .filter((v) => v !== undefined && v !== null && v !== "")
        .map((v) => String(v).trim());
      const corrArr = (Array.isArray(correctAnswer) ? correctAnswer : [correctAnswer])
        .filter((v) => v !== undefined && v !== null)
        .map((v) => String(v).trim());
      if (field.type !== "text_multi") {
        rest.answerMarks = Object.fromEntries(subArr.map((v) => [v, corrArr.includes(v)]));
      }
      return rest;
    }
    return { ...rest, correctAnswer };
  });

  return {
    level: access.level,
    availableUntil: access.availableUntil,
    name: liveForm.form_name,
    intro: liveForm.intro,
    structure: memberStructure,
    member: null, // filled in by the route (it owns the name formatting)
    skill: liveForm.skill_name,
    submittedData: submitted,
    submittedAt: liveForm.form_submitted_datetime,
    acceptedAt: liveForm.form_reviewed_datetime,
    ai_feedback: feedback,
    achieved_score: liveForm.current_score,
    max_score: maximum,
    min_score: liveForm.min_score,
    min_score_type: liveForm.min_score_type,
    tries: liveForm.tries,
    max_tries: liveForm.max_tries,
  };
}

module.exports = {
  getMemberResultsAccess,
  buildMemberResults,
  getAllForms,
  getAllFormsFull,
  importBulkForms,
  getFormById,
  getFormByPublicId,
  createForm,
  updateForm,
  deleteForm,
  ensureLiveForm,
  getLiveForms,
  purgeLiveForms,
  updateLiveFormStatus,
  deleteLiveForm,
  getLiveFormByCode,
  submitLiveForm,
  getLiveFormSubmission,
  createRetryLiveForm,
  checkSubmittedStatus,
  getAllActiveStatuses,
  getFormUsage,
  incrementTries,
  calculateFormScore,
  setArchiveStatus,
};
