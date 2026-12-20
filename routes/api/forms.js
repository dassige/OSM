
const express = require("express");
const router = express.Router();
const fs = require("fs");
const multer = require("multer");
const crypto = require("crypto");

const db = require("../../services/db");
const config = require("../../config");
const formsService = require("../../services/forms-service");
const formSchemaDoc = require("../../services/form-schema-doc");
const aiSettings = require("../../services/ai-settings");
const { hasRole } = require("../../middleware/auth");
const { validateForm, validateBulkData } = require("../../middleware/validation");
const { aiTestLimiter } = require("../../middleware/rate-limiter");
const logger = require("../../services/logger");

const upload = multer({ dest: "uploads/" });

router.get("/", hasRole("admin"), async (req, res) => {
  try {
    res.json(await formsService.getAllForms());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Scoring Simulator (Manage Forms → Test). Scores an unsaved form structure with the same
// logic as a live submission, including AI evaluation of paragraph answers when enabled.
// Read-only: nothing is stored, so no event log entry.
router.post("/test-score", hasRole("admin"), aiTestLimiter, async (req, res) => {
  try {
    const { structure, answers } = req.body || {};
    if (!Array.isArray(structure) || structure.length === 0 || structure.length > 200)
      return res.status(400).json({ error: "structure must be an array of 1–200 questions." });
    if (!answers || typeof answers !== "object" || Array.isArray(answers))
      return res.status(400).json({ error: "answers must be an object keyed by question id." });

    const provider = await aiSettings.getActiveProviderId();
    const aiEnabled = provider !== aiSettings.NONE;
    const { achieved, maximum, feedback } = await formsService.calculateFormScore(structure, answers, !aiEnabled);

    logger.info("[Forms] Scoring simulation run", {
      questions: structure.length,
      aiEvaluated: aiEnabled ? Object.keys(feedback).length : 0,
      provider: aiEnabled ? provider : null,
      user: (req.apiKeyUser || req.session?.user)?.name || "Unknown",
    });
    res.json({ achieved, maximum, feedback, aiEnabled });
  } catch (e) {
    logger.error("[Forms] Scoring simulation failed", { error: e.message });
    res.status(500).json({ error: e.message });
  }
});

// JSON Schema of a form definition file, generated from the server's validation rules,
// plus a valid example. Used by the AI Form Generation prompt in Manage Forms.
// Read-only: no event log entry. Must stay above GET /:id.
router.get("/schema", hasRole("admin"), (req, res) => {
  try {
    res.json(formSchemaDoc.getFormAuthoringSchema());
  } catch (e) {
    logger.error("[Forms] Form schema generation failed", { error: e.message });
    res.status(500).json({ error: e.message });
  }
});

router.get("/export/all", hasRole("admin"), async (req, res) => {
  try {
    const forms = await formsService.getAllFormsFull();
    const filename = `all_forms_export_${new Date().toISOString().split("T")[0]}.json`;
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Type", "application/json");
    res.send(JSON.stringify(forms, null, 2));
  } catch (e) {
    res.status(500).send(e.message);
  }
});

router.post("/import/all", hasRole("admin"), upload.single("formsFile"), async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
  if (!req.file) return res.status(400).json({ error: "No file uploaded." });
  try {
    const fileContent = fs.readFileSync(req.file.path, "utf8");
    const data = JSON.parse(fileContent);

    const { error, value } = validateBulkData(data);
    if (error) {
      return res.status(400).json({
        error: "Import Failed: Schema Mismatch",
        details: error.details.map((d) => d.message),
      });
    }

    await formsService.importBulkForms(value);
    const actor = (req.apiKeyUser || req.session?.user)?.name || 'Unknown';
    await db.logEvent(actor, "Forms", "Bulk Import (Wipe & Replace)", {
      formsImportedCount: value.length,
      sourceFile: req.file.originalname,
    });
    fs.unlinkSync(req.file.path);
    res.json({ success: true, count: value.length });
  } catch (e) {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ error: "Import failed: " + e.message });
  }
});

router.get("/:id", async (req, res) => {
  // This route has no hasRole() guard so that members can fetch their own form; the session check below prevents unauthenticated access
  if (!req.session.loggedIn) return res.status(401).json({ error: "Unauthorized" });
  try {
    const form = await formsService.getFormById(req.params.id);
    if (!form) return res.status(404).json({ error: "Form not found" });

    // H-10: Strip correctAnswer from all question fields for non-admin callers to
    // prevent answer-key disclosure. Admins need correctAnswer for the review panel.
    const callerRole = (req.apiKeyUser || req.session?.user)?.role;
    const isAdmin = callerRole === 'admin' || callerRole === 'superadmin';
    if (!isAdmin && form.structure) {
      let structure = form.structure;
      if (typeof structure === 'string') structure = JSON.parse(structure);
      if (Array.isArray(structure)) {
        form.structure = structure.map(({ correctAnswer, ...rest }) => rest);
      }
    }

    res.json(form);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post("/", hasRole("admin"), validateForm, async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
  try {
    const { name, status, intro, structure } = req.body;
    // Scoring and member-results settings are saved with the new form (picked from req.body by the service).
    const id = await formsService.createForm(name, status, intro, structure, req.body);
    const newForm = await formsService.getFormById(id);
    const actor = (req.apiKeyUser || req.session?.user)?.name || 'Unknown';
    await db.logEvent(actor, "Forms", "Created Form", {
      formId: id,
      formName: name,
      questionCount: structure.length,
      status: status ? "Active" : "Draft",
      memberResultsView: newForm?.member_results_view,
      memberResultsHours: newForm?.member_results_hours,
    });
    res.json(newForm);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.put("/:id", hasRole("admin"), validateForm, async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
  try {
    await formsService.updateForm(req.params.id, req.body);
    const actor = (req.apiKeyUser || req.session?.user)?.name || 'Unknown';
    await db.logEvent(actor, "Forms", "Updated Form", {
      formId: req.params.id,
      formName: req.body.name || "N/A",
      updateType: req.body.structure ? "Full Content Edit" : "Status Change",
      newStatus: req.body.status !== undefined ? (req.body.status ? "Enabled" : "Disabled") : "Unchanged",
      ...(req.body.member_results_view !== undefined && { memberResultsView: req.body.member_results_view }),
      ...(req.body.member_results_hours !== undefined && { memberResultsHours: req.body.member_results_hours }),
    });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.delete("/:id", hasRole("admin"), async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
  try {
    const formToDelete = await formsService.getFormById(req.params.id);
    if (formToDelete) {
      await formsService.deleteForm(req.params.id);
      const actor = (req.apiKeyUser || req.session?.user)?.name || 'Unknown';
      await db.logEvent(actor, "Forms", "Deleted Form", {
        formId: req.params.id,
        formName: formToDelete.name,
      });
    }
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get("/:id/export", hasRole("admin"), async (req, res) => {
  try {
    const form = await formsService.getFormById(req.params.id);
    if (!form) return res.status(404).send("Form not found");
    const filename = `form_export_${form.id}_${form.name.replace(/[^a-z0-9]/gi, "_").toLowerCase()}.json`;
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Type", "application/json");
    
    const exportData = {
      name: form.name,
      intro: form.intro,
      status: form.status,
      min_score: form.min_score,
      min_score_type: form.min_score_type,
      max_tries: form.max_tries,
      member_results_view: form.member_results_view,
      member_results_hours: form.member_results_hours,
      structure: form.structure,
    };
    res.send(JSON.stringify(exportData, null, 2));
  } catch (e) {
    res.status(500).send(e.message);
  }
});

router.post("/import", hasRole("admin"), upload.single("formFile"), async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
  if (!req.file) return res.status(400).json({ error: "No file uploaded." });
  try {
    const fileContent = fs.readFileSync(req.file.path, "utf8");
    const data = JSON.parse(fileContent);
    if (!data.name || !Array.isArray(data.structure)) {
      throw new Error("Invalid form structure file.");
    }
    // Older export files have no settings - the service keeps the column defaults then.
    const settings = {
      min_score: Number.isFinite(Number(data.min_score)) && data.min_score !== null && data.min_score !== "" ? Number(data.min_score) : undefined,
      min_score_type: ["number", "percentage"].includes(data.min_score_type) ? data.min_score_type : undefined,
      max_tries: parseInt(data.max_tries, 10) >= 1 ? parseInt(data.max_tries, 10) : undefined,
      member_results_view: ["none", "answers", "full"].includes(data.member_results_view) ? data.member_results_view : undefined,
      member_results_hours: parseInt(data.member_results_hours, 10) >= 0 ? Math.min(parseInt(data.member_results_hours, 10), 8760) : undefined,
    };
    const id = await formsService.createForm(data.name, data.status, data.intro, data.structure, settings);
    const actor = (req.apiKeyUser || req.session?.user)?.name || 'Unknown';
    await db.logEvent(actor, "Forms", "Form Imported", {
      formId: id,
      formName: data.name,
      sourceFile: req.file.originalname,
    });
    fs.unlinkSync(req.file.path);
    res.json({ success: true, id });
  } catch (e) {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ error: "Import failed: " + e.message });
  }
});

router.get("/public/:publicId", async (req, res) => {
  try {
    const form = await formsService.getFormByPublicId(req.params.publicId);
    if (!form) return res.status(404).json({ error: "Form not found" });

    const isAdmin = req.session?.user?.role === "admin" || req.session?.user?.role === "superadmin";
    // Correct answers are stripped for non-admins so members can't see rubric answers before submitting
    const structure = (form.structure || []).map((field) => {
      const { correctAnswer, ...publicField } = field;
      return isAdmin ? field : publicField;
    });

    res.json({
      name: form.name,
      intro: form.intro,
      status: form.status,
      structure: structure,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get("/:id/usage", hasRole("admin"), async (req, res) => {
  try {
    const usage = await formsService.getFormUsage(req.params.id);
    res.json({ count: usage.length, skills: usage });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;