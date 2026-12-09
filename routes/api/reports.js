
const express = require("express");
const router = express.Router();
const puppeteer = require("puppeteer-core");
const { JSDOM } = require("jsdom");
const createDOMPurify = require("dompurify");
const logger = require("../../services/logger");

const reportService = require("../../services/report-service");
const amsReportService = require("../../services/ams-report-service");
const { getActiveProxy } = require("../../services/proxy-manager");
const { hasRole } = require("../../middleware/auth");

// Create a single DOMPurify instance using a jsdom window (server-side sanitizer)
const _domPurify = createDOMPurify(new JSDOM("").window);

router.get("/data/:type", hasRole("admin"), async (req, res) => {
  try {
    const type = req.params.type;
    const proxyUrl = getActiveProxy();
    const userId = (req.apiKeyUser || req.session?.user)?.id;

    // M-05: Clamp days to prevent full-history dump via large values.
    const days = req.query.days
      ? Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 3650)
      : undefined;

    if (type === "by-member")
      res.json(await reportService.getGroupedByMember(userId, proxyUrl, days));
    else if (type === "by-skill")
      res.json(await reportService.getGroupedBySkill(userId, proxyUrl, days));
    else if (type === "planned-sessions")
      res.json(await reportService.getPlannedSessions(userId, proxyUrl));
    else if (type === "critical-overdue")
      res.json(await reportService.getCriticalOverdue(userId, proxyUrl, days));
    else if (type === "compliance-matrix")
      res.json(await reportService.getComplianceMatrix(userId, proxyUrl, days));
    else if (type === "verification-history")
      res.json(await reportService.getVerificationHistory(days));
    else if (type === "training-attendance")
      res.json(await reportService.getTrainingAttendance(userId, proxyUrl));
    else if (type === "survey-participation")
      res.json(await reportService.getSurveyParticipation());
    else if (type === "survey-response-log")
      res.json(await reportService.getSurveyResponseLog(days));
    else if (type === "quiz-performance")
      res.json(await reportService.getQuizPerformance(days));
    // AMS Availability — duty time only; from/to are inclusive local dates (YYYY-MM-DD)
    else if (type === "ams-availability")
      res.json(await amsReportService.getAmsAvailabilityReport(req.query));
    else if (type === "ams-crew-cover")
      res.json(await amsReportService.getAmsCrewCoverReport(req.query));
    else if (type === "ams-turnouts")
      res.json(await amsReportService.getAmsTurnoutReport(req.query));
    else
      res.status(400).json({ error: "Unknown report type" });
  } catch (e) {
    if (e instanceof amsReportService.AmsReportParamError) return res.status(400).json({ error: e.message });
    logger.error("Report Error", e);
    res.status(500).json({ error: e.message });
  }
});

// Chrome settings for PDF export. Report HTML is self-contained (inline styles and
// SVG, nothing to download), so the page is ready at "load". Waiting for
// "networkidle0" and Chrome's software GPU process both stall when CPU is scarce
// (Cloud Run): the export then hung until the 30 s navigation timeout.
const PDF_LAUNCH_ARGS = [
  "--no-sandbox",
  "--disable-setuid-sandbox",
  "--disable-dev-shm-usage",
  "--disable-gpu",
];
const PDF_TIMEOUT_MS = 60000;

router.post("/pdf", hasRole("admin"), async (req, res) => {
  let browser;
  const started = Date.now();
  try {
    browser = await puppeteer.launch({
      headless: "new",
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || null,
      args: PDF_LAUNCH_ARGS,
    });

    const page = await browser.newPage();

    const safeHtml = _domPurify.sanitize(req.body.html || "", { WHOLE_DOCUMENT: true, FORCE_BODY: false });
    await page.setContent(safeHtml, { waitUntil: "load", timeout: PDF_TIMEOUT_MS });

    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      title: req.body.title,
      margin: { top: "10mm", bottom: "10mm" },
      timeout: PDF_TIMEOUT_MS,
    });

    logger.info("[PDF Export] Report PDF generated", { title: req.body.title, bytes: pdf.length, ms: Date.now() - started });
    res.contentType("application/pdf");
    res.send(pdf);
  } catch (e) {
    logger.error("[PDF Export Error]", { title: req.body.title, error: e.message, ms: Date.now() - started });
    res.status(500).json({ error: e.message });
  } finally {
    // Always close Chrome — a failed export used to leave it running.
    if (browser) await browser.close().catch(() => {});
  }
});

module.exports = router;