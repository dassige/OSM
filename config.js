require("dotenv").config();
const packageJson = require("./package.json");
const crypto = require("crypto");
const nodemailer = require("nodemailer");
const path = require("path");

const timezone = process.env.APP_TIMEZONE || "Pacific/Auckland";
const locale = process.env.APP_LOCALE || "en-NZ";

const appMode = process.env.APP_MODE || "production";

const auth = {
  // Demo fallback keeps the server running without a SESSION_SECRET; a fresh
  // random secret is generated each startup (invalidates sessions on restart,
  // which is acceptable in demo mode). Production requires a real secret —
  // the validator exits(1) before express-session is reached.
  sessionSecret: process.env.SESSION_SECRET ||
    (appMode === 'demo' ? crypto.randomBytes(32).toString('hex') : undefined),
  // H-16: HMAC secret for API key hashing. Falls back to SESSION_SECRET so
  // existing deployments without this env var work without change. Demo mode
  // uses a static string (not random) to keep hashes stable across restarts.
  apiKeyHashSecret: process.env.API_KEY_HASH_SECRET ||
    process.env.SESSION_SECRET ||
    (appMode === 'demo' ? 'opready-demo-apikey-hmac-do-not-use-in-production' : undefined),
  maxLoginAttempts: parseInt(process.env.MAX_LOGIN_ATTEMPTS) || 5,
  superuserEmail: process.env.SMTP_USER // Alert recipient
};

if (appMode === "demo") {
  auth.username = process.env.DEMO_SUPERADMIN_USERNAME || "demo";
  auth.password = process.env.DEMO_SUPERADMIN_PASSWORD || "demo";
} else {
  auth.username = process.env.APP_USERNAME;
  auth.password = process.env.APP_PASSWORD;
}

const ui = {
  appBackground: process.env.UI_BACKGROUND_URL || "resources/background.png",
  loginLogo: process.env.UI_LOGO_URL || "resources/logo.png",
  loginTitle: process.env.UI_LOGIN_TITLE || "OpReady",
  version: packageJson.version,
  deployDate: packageJson.versionDate,
  parentCommitId: packageJson["git-parentCommit-ID"] || "",
  trainingDayIndex: getDayIndex(process.env.TRAINING_DAY_OF_WEEK),
  trainingDayName: process.env.TRAINING_DAY_OF_WEEK || "Monday",
  timezone: timezone,
  locale: locale,
};

let url;
if (appMode === "demo") {
  url = path.join(__dirname, "public/demo/demo_osm_dasboard.html");
} else {
  const defaultBuId = "87FF646A-FCBC-49A1-9BAC-XXXXXXXXX";
  const buId = process.env.OSM_BU_ID || defaultBuId;
  url =
    process.env.DASHBOARD_URL ||
    `https://www.dashboardlive.nz/osm.php?bu={${buId.replace(/[{}]/g, "")}}`;
}

const scrapingInterval = parseInt(process.env.SCRAPING_INTERVAL) || 60;

// ETL plugin selection — determines which services/plugins/<name>.plugin.js is loaded.
// Available: html-scraper (default) | pdf-report | rest-api (stub, not yet implemented)
const extractionPlugin = process.env.EXTRACTION_PLUGIN || 'html-scraper';

// pdf-report plugin — FENZ "Skills Expiring in the Next Six Months" PDF
// source: local (watch PDF_LOCAL_PATH) | gcs (watch a GCS object) | upload (UI/API uploads only)
const pdfReport = {
  source:        process.env.PDF_SOURCE || 'local',
  localPath:     process.env.PDF_LOCAL_PATH || path.join(__dirname, 'storage', 'extraction', 'OSM-Status-6-months.pdf'),
  gcsBucket:     process.env.PDF_GCS_BUCKET || process.env.GCS_BUCKET_NAME || '',
  gcsObject:     process.env.PDF_GCS_OBJECT || 'OSM-Status-6-months.pdf',
  maxSizeMb:     parseInt(process.env.PDF_MAX_SIZE_MB) || 10,
  staleWarnDays: parseInt(process.env.PDF_STALE_WARN_DAYS) || 35,
};

const transporter = nodemailer.createTransport({
  service: process.env.SMTP_SERVICE || "gmail",
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

const proxyMode = process.env.PROXY_MODE || "none";
const fixedProxyUrl = process.env.PROXY_URL || null;
const dynamicProxySource = process.env.DYNAMIC_PROXY_SOURCE || null;

const enableWhatsApp = process.env.ENABLE_WHATSAPP === "true";


const gcsConfig = {
  bucketName: process.env.GCS_BUCKET_NAME || null,
  dataFilename: process.env.GCS_DATA_FILENAME || "osm_dashboard_export.html",
};

const kbDefaultExpiryDays = parseInt(process.env.KB_DEFAULT_EXPIRY_DAYS) || 365;

const kbStorage = {
  type:      process.env.KB_STORAGE_TYPE || 'local',
  localPath: process.env.KB_LOCAL_PATH   || path.join(__dirname, 'storage', 'knowledgebase'),
  s3: {
    bucket:          process.env.KB_S3_BUCKET            || '',
    region:          process.env.KB_S3_REGION            || 'us-east-1',
    accessKeyId:     process.env.KB_S3_ACCESS_KEY_ID     || '',
    secretAccessKey: process.env.KB_S3_SECRET_ACCESS_KEY || '',
    endpoint:        process.env.KB_S3_ENDPOINT          || '',
  },
  gcs: {
    bucket:      process.env.KB_GCS_BUCKET   || '',
    keyFilename: process.env.KB_GCS_KEY_FILE || '',
  },
};

function getDayIndex(dayName) {
  const days = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ];
  const index = days.indexOf((dayName || "").toLowerCase().trim());
  return index === -1 ? null : index;
}

const acceptedFormVisibilityDays =
  parseInt(process.env.ACCEPTED_FORM_VISIBILITY_DAYS) || 30;

const defaultMinScore = parseFloat(process.env.DEFAULT_MIN_SCORE) || 80;
const defaultMinScoreType = process.env.DEFAULT_MIN_SCORE_TYPE || "percentage";
const defaultMaxTries = parseInt(process.env.DEFAULT_MAX_TRIES) || 1;

const rateLimits = {
  login:         { windowMin: parseInt(process.env.RATE_LIMIT_LOGIN_WINDOW_MIN)          || 15,  max: parseInt(process.env.RATE_LIMIT_LOGIN_MAX)          || 10  },
  mfa:           { windowMin: parseInt(process.env.RATE_LIMIT_MFA_WINDOW_MIN)            || 5,   max: parseInt(process.env.RATE_LIMIT_MFA_MAX)            || 5   },
  forgotPassword:{ windowMin: parseInt(process.env.RATE_LIMIT_FORGOT_WINDOW_MIN)         || 30,  max: parseInt(process.env.RATE_LIMIT_FORGOT_MAX)         || 3   },
  api:           { windowMin: parseInt(process.env.RATE_LIMIT_API_WINDOW_MIN)            || 1,   max: parseInt(process.env.RATE_LIMIT_API_MAX)            || 300 },
  publicSubmit:  { windowMin: parseInt(process.env.RATE_LIMIT_PUBLIC_SUBMIT_WINDOW_MIN)  || 5,   max: parseInt(process.env.RATE_LIMIT_PUBLIC_SUBMIT_MAX)  || 30  },
  liveQuiz:      { windowMin: parseInt(process.env.RATE_LIMIT_LIVE_QUIZ_WINDOW_MIN)      || 1,   max: parseInt(process.env.RATE_LIMIT_LIVE_QUIZ_MAX)      || 300 },
  publicBooking: { windowMin: parseInt(process.env.RATE_LIMIT_PUBLIC_BOOKING_WINDOW_MIN) || 5,   max: parseInt(process.env.RATE_LIMIT_PUBLIC_BOOKING_MAX) || 150 },
  externalKb:    { windowMin: parseInt(process.env.RATE_LIMIT_EXT_KB_WINDOW_MIN)         || 1,   max: parseInt(process.env.RATE_LIMIT_EXT_KB_MAX)         || 10  },
};

// Default true so production (always behind HTTPS proxy) works out of the box.
// Set COOKIE_SECURE=false only for local HTTP development.
const cookieSecure = process.env.COOKIE_SECURE !== 'false';

// Restrict Socket.IO CORS to a specific origin when the frontend is served from
// a separate domain. Leave unset for the typical same-origin deployment.
const corsOrigin = process.env.CORS_ORIGIN || null;

// AI answer evaluation. The .env holds each provider's connection settings (keys, URL,
// model); which provider is active is chosen by a superadmin in System Tools → AI and
// stored in the database (services/ai-settings.js). Providers missing a required
// setting are shown there as unavailable.
// Legacy: ENABLE_AI_EVALUATION + AI_PROVIDER (+ AI_MODEL) only set the initial active
// provider until one is chosen in the page, so existing installs keep working on upgrade.
// The legacy provider is AI_PROVIDER, or "gemini" (the old default) while
// ENABLE_AI_EVALUATION=true; with neither set there is none, and a leftover AI_MODEL
// is ignored instead of becoming the Gemini model.
const legacyAiProvider =
  process.env.AI_PROVIDER || (process.env.ENABLE_AI_EVALUATION === "true" ? "gemini" : null);
const legacyAiModelFor = (provider) =>
  legacyAiProvider === provider ? process.env.AI_MODEL : undefined;
// .example.env placeholders such as "your_gemini_api_key_here" count as not set.
const aiSecret = (value) => (value && !/^your_.*_here$/i.test(value) ? value : undefined);
const confidenceOr = (value, fallback) => {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : fallback;
};

const aiConfig = {
  initialProvider: process.env.ENABLE_AI_EVALUATION === "true" ? legacyAiProvider : "none",
  geminiKey: aiSecret(process.env.GEMINI_API_KEY),
  geminiModel: process.env.GEMINI_MODEL || legacyAiModelFor("gemini"),
  geminiDecisionModel:
    process.env.GEMINI_DECISION_MODEL || legacyAiModelFor("gemini-decision") || "gemini-decision-2",
  // Decision-model scores below this confidence (0–1) are flagged "manual review suggested"
  geminiDecisionMinConfidence: confidenceOr(process.env.GEMINI_DECISION_MIN_CONFIDENCE, 0.6),
  ollamaUrl: process.env.OLLAMA_BASE_URL || "http://localhost:11434",
  // Ollama counts as configured only when its URL is set explicitly (or it was the legacy provider)
  ollamaConfigured: !!process.env.OLLAMA_BASE_URL || process.env.AI_PROVIDER === "ollama",
  ollamaModel: process.env.OLLAMA_MODEL || legacyAiModelFor("ollama"),
  jevKey: aiSecret(process.env.JEV_API_KEY),
  jevModel: process.env.JEV_MODEL || legacyAiModelFor("jev") || "jev-latest",
  jevMinConfidence: confidenceOr(process.env.JEV_MIN_CONFIDENCE, 0.6),
};

// External Knowledge Base — an admin chat assistant that forwards questions to any
// webhook (e.g. a RAG workflow) and shows its answers. Off unless explicitly enabled.
const extKbTimeoutMs = parseInt(process.env.EXT_KB_TIMEOUT_MS);
const extKbMaxChars = parseInt(process.env.EXT_KB_MAX_QUESTION_CHARS);
const externalKb = {
  enabled: process.env.EXT_KB_ENABLED === "true",
  name: process.env.EXT_KB_NAME || "Knowledge Base Assistant",
  webhookUrl: process.env.EXT_KB_WEBHOOK_URL || "",
  authHeader: process.env.EXT_KB_AUTH_HEADER || "X-API-Key",
  apiKey: process.env.EXT_KB_API_KEY || "",
  // Optional Cloudflare Access service token, when the webhook sits behind Cloudflare Access
  cfAccessClientId: process.env.EXT_KB_CF_ACCESS_CLIENT_ID || "",
  cfAccessClientSecret: process.env.EXT_KB_CF_ACCESS_CLIENT_SECRET || "",
  timeoutMs: extKbTimeoutMs > 0 ? extKbTimeoutMs : 90000,
  maxQuestionChars: extKbMaxChars > 0 ? extKbMaxChars : 2000,
};

// Deployment platform — determines whether the scheduled backup feature is available.
// Ephemeral platforms (Cloud Run, App Runner, Fargate) may be scaled to zero and
// therefore cannot guarantee a cron job fires on schedule.
const deploymentType = process.env.DEPLOYMENT_TYPE || 'local';
const ephemeralDeployments = ['cloud-run', 'app-runner', 'fargate'];
const scheduledBackupSupported = !ephemeralDeployments.includes(deploymentType);

// M-07: Root directory that remote backup files are allowed to be written into.
// Remote backup save paths are validated against this root at save time.
const backupRootDir = process.env.BACKUP_ROOT_DIR
  ? path.resolve(process.env.BACKUP_ROOT_DIR)
  : path.resolve(__dirname, 'backups');

module.exports = {
  appMode,
  auth,
  ui,
  timezone,
  locale,
  url,
  scrapingInterval,
  extractionPlugin,
  pdfReport,
  transporter,
  proxyMode,
  fixedProxyUrl,
  dynamicProxySource,
  enableWhatsApp,
  acceptedFormVisibilityDays,
  defaultMinScore,
  defaultMinScoreType,
  defaultMaxTries,
  aiConfig,
  externalKb,
  gcsConfig,
  kbStorage,
  kbDefaultExpiryDays,
  rateLimits,
  cookieSecure,
  corsOrigin,
  deploymentType,
  scheduledBackupSupported,
  backupRootDir,
};
