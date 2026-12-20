// routes/views.js
const express = require("express");
const path    = require("path");
const router  = express.Router();
const config  = require("../config");
const { RANKS } = require("../services/rank-config");
const logger  = require("../services/logger");
/**
 * Middleware to handle HTML page role checks.
 * Redirects unauthorized users to the dashboard instead of sending a JSON error.
 */
const requirePageAccess = (allowedRoles) => {
  return (req, res, next) => {
    const userRole = req.session?.user?.role;
    if (allowedRoles.includes(userRole)) {
      next();
    } else {
      res.redirect("/");
    }
  };
};

const adminAndSuper = ["admin", "superadmin"];
const allAuthenticated = ["simple", "admin", "superadmin"];


router.get("/ui-config", async (req, res) => {
  // Lazy require: the engine loads the extraction plugin, which only the running app needs.
  const plugin = require("../services/extraction-engine").getActivePlugin();
  // AI answer evaluation is on when the provider chosen in System Tools → AI is usable.
  let aiEnabled = false;
  try {
    const aiSettings = require("../services/ai-settings");
    aiEnabled = (await aiSettings.getActiveProviderId()) !== aiSettings.NONE;
  } catch (e) {
    logger.warn("[UI Config] Could not read the AI provider setting", { error: e.message });
  }
  res.json({
    ...config.ui,
    appMode: config.appMode,
    locale: config.locale,
    timezone: config.timezone,
    defaultMinScore: config.defaultMinScore,
    defaultMinScoreType: config.defaultMinScoreType,
    defaultMaxTries: config.defaultMaxTries,
    aiEnabled,
    kbDefaultExpiryDays: config.kbDefaultExpiryDays || 365,
    ranks: RANKS,
    scheduledBackupSupported: config.scheduledBackupSupported,
    deploymentType: config.deploymentType,
    // Skills data source: active extraction plugin, and how many months ahead it covers (null = complete data)
    extractionPlugin: plugin.name,
    extractionWindowMonths: plugin.coverage?.windowMonths || null,
  });
});

router.get("/system-tools.html", requirePageAccess(["superadmin"]));
router.get("/backup-restore.html", requirePageAccess(["superadmin"]));
router.get("/users.html", requirePageAccess(adminAndSuper));
router.get("/event-log.html", requirePageAccess(adminAndSuper));
router.get("/third-parties.html", requirePageAccess(adminAndSuper));
router.get("/templates.html", requirePageAccess(adminAndSuper));
router.get("/live-forms.html", requirePageAccess(adminAndSuper));
router.get("/live-surveys.html", requirePageAccess(adminAndSuper));
router.get("/live-quiz.html", requirePageAccess(adminAndSuper));
router.get("/bookings-manage.html", requirePageAccess(adminAndSuper));
router.get("/live-bookings.html", requirePageAccess(adminAndSuper));
router.get("/bookings-dashboard.html", requirePageAccess(adminAndSuper));
router.get("/statistics.html", requirePageAccess(allAuthenticated));
router.get("/knowledgebase.html", requirePageAccess(adminAndSuper));
router.get("/data-source.html", requirePageAccess(adminAndSuper));

// Public viewer — no auth; slug is the access control
router.get("/knowledgebase/:slug", (_req, res) => {
  res.sendFile(path.join(__dirname, "../public/knowledgebase-view.html"));
});

// Public booking page — no auth; the event GUID (plus a personal code) is the access control
router.get("/booking/:slug", (_req, res) => {
  res.sendFile(path.join(__dirname, "../public/bookings-view.html"));
});

// Short, easy-to-say slug for the quiz join landing page (e.g. "yourserver/quiz")
router.get("/quiz", (_req, res) => {
  res.sendFile(path.join(__dirname, "../public/quiz-join.html"));
});

// Note: You can easily add protections for /members.html, /skills.html, and /forms-manage.html here if needed.

module.exports = router;