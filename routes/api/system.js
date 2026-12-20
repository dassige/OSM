// routes/api/system.js
const express  = require("express");
const router   = express.Router();
const multer   = require("multer");
const fs       = require("fs");
const path     = require("path");
const archiver = require("archiver");
const unzipper = require("unzipper");
const axios    = require("axios");
const { v4: uuidv4 } = require("uuid");

const db = require("../../services/db");
const { validateSqlDump } = require("../../services/db/backup");
const config = require("../../config");
const kbStorage = require("../../services/knowledgebase-storage");
const aiService = require("../../services/ai-service");
const aiSettings = require("../../services/ai-settings");
const whatsappService = require("../../services/whatsapp-service");
const { hasRole } = require("../../middleware/auth");
const { generateCsrfToken } = require("../../middleware/csrf");
const { backupLimiter, restoreLimiter, restoreChunkLimiter, aiTestLimiter } = require("../../middleware/rate-limiter");
const { version } = require("../../package.json");
const logger = require("../../services/logger");
const { assertSafeUrl, assertSafeBackupLocation } = require("../../services/url-utils");

const upload = multer({ dest: "uploads/", limits: { fileSize: 500 * 1024 * 1024 } });



router.get("/csrf-token", (req, res) => {
  res.json({ token: generateCsrfToken(req) });
});

router.get("/health", async (req, res) => {
  try {
    const database = await db.initDB();
    await database.get("SELECT 1");
    res.json({ status: "ok", version, uptime: Math.floor(process.uptime()), db: "ok" });
  } catch (e) {
    res.status(503).json({ status: "error", version, uptime: Math.floor(process.uptime()), db: "unreachable", error: e.message });
  }
});

router.get("/ready", async (req, res) => {
  try {
    const database = await db.initDB();
    await database.get("SELECT 1");
    const waStatus = config.enableWhatsApp ? whatsappService.getStatus() : null;
    const waReady = !config.enableWhatsApp || waStatus?.status === "ready";
    res.status(waReady ? 200 : 503).json({
      status: waReady ? "ready" : "starting",
      db: "ok",
      whatsapp: waStatus
        ? { status: waStatus.status, queueSize: waStatus.queueSize }
        : "disabled",
    });
  } catch (e) {
    res.status(503).json({ status: "error", error: e.message });
  }
});

router.get("/preferences", hasRole("admin"), async (req, res) => {
  res.json(await db.getPreferences());
});

router.post("/preferences", hasRole("admin"), async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
  await db.savePreference(req.body.key, req.body.value);
  res.json({ success: true });
});

router.get("/user-preferences", async (req, res) => {
  res.json(await db.getAllUserPreferences(req.session?.user?.id ?? 0));
});

router.get("/user-preferences/:key", async (req, res) => {
  res.json({
    value: await db.getUserPreference(req.session?.user?.id ?? 0, req.params.key),
  });
});

router.post("/user-preferences", async (req, res) => {
  await db.saveUserPreference(
    req.session?.user?.id ?? 0,
    req.body.key,
    req.body.value
  );
  res.json({ success: true });
});

router.get("/events", hasRole("admin"), async (req, res) => {
  res.json(await db.getEventLogs(req.query));
});

router.get("/events/meta", hasRole("admin"), async (req, res) => {
  res.json(await db.getEventLogMetadata());
});

router.get("/events/export", hasRole("admin"), async (req, res) => {
  try {
    const data = await db.getEventLogsExport(req.query);
    res.setHeader("Content-Disposition", 'attachment; filename="event_log.json"');
    res.setHeader("Content-Type", "application/json");
    res.send(JSON.stringify(data, null, 2));
  } catch (e) {
    logger.error('[Events] Export failed', { error: e.message, stack: e.stack });
    res.status(500).json({ error: 'Export failed. Please try again.' });
  }
});

router.delete("/events/all", hasRole("superadmin"), async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
  await db.purgeEventLog();
  const actor = (req.apiKeyUser || req.session?.user)?.name || 'Unknown';
  await db.logEvent(actor, "System", "Event Log Purged", {
    action: "Full Wipe",
    reason: "Administrative reset",
  });
  res.json({ success: true });
});

router.post("/events/prune", hasRole("superadmin"), async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
  await db.pruneEventLog(parseInt(req.body.days) || 90);
  const actor = (req.apiKeyUser || req.session?.user)?.name || 'Unknown';
  await db.logEvent(actor, "System", "Event Log Pruned", {
    olderThanDays: parseInt(req.body.days) || 90,
    action: "Partial Deletion",
  });
  res.json({ success: true });
});

// H-12: POST /logs endpoint removed — all audit events must originate server-side.
// Frontend pages that previously called this endpoint should trigger the relevant
// server-side action instead, which logs the event as a side effect.

router.get("/system/ollama-models", hasRole("superadmin"), async (req, res) => {
  const baseUrl = req.query.baseUrl || config.aiConfig.ollamaUrl;
  try {
    assertSafeUrl(baseUrl);
    const response = await axios.get(`${baseUrl}/api/tags`, { timeout: 5000 });
    res.json(response.data.models || []);
  } catch (e) {
    res.status(500).json({ error: "Could not reach the Ollama endpoint." });
  }
});

// ── AI answer evaluation: active provider ───────────────────────────────────
// Connection settings (keys, URLs, models) live in the .env; the provider used for grading
// is chosen here. Providers missing a required setting are listed with `missing`.
router.get("/system/ai-settings", hasRole("superadmin"), async (req, res) => {
  try {
    const [selectedProvider, activeProvider] = await Promise.all([
      aiSettings.getSelectedProviderId(),
      aiSettings.getActiveProviderId(),
    ]);
    res.json({ activeProvider, selectedProvider, providers: aiSettings.getProviderCatalog() });
  } catch (e) {
    logger.error("[AI Settings] Read failed", { error: e.message });
    res.status(500).json({ error: e.message });
  }
});

router.put("/system/ai-settings", hasRole("superadmin"), async (req, res) => {
  if (config.appMode === "demo") return res.status(403).json({ error: "Disabled in demo mode." });
  const provider = req.body?.provider;
  if (typeof provider !== "string" || !provider)
    return res.status(400).json({ error: "provider is required." });
  try {
    const previousProvider = await aiSettings.getActiveProviderId();
    await aiSettings.setActiveProvider(provider);
    const actor = (req.apiKeyUser || req.session?.user)?.name || "Unknown";
    const model = provider === aiSettings.NONE ? null : aiSettings.getProviderConfig(provider).model;
    await db.logEvent(actor, "System", "AI Provider Changed", {
      previousProvider,
      newProvider: provider,
      model,
    });
    logger.info("[AI Settings] Active provider changed", { previousProvider, newProvider: provider, model, changedBy: actor });
    res.json({ success: true, activeProvider: provider });
  } catch (e) {
    if (e.status === 400) return res.status(400).json({ error: e.message });
    logger.error("[AI Settings] Update failed", { error: e.message });
    res.status(500).json({ error: e.message });
  }
});

// AI Evaluator Test Lab — tries a provider without changing the active one. The provider
// must have its server key / URL; only the model (and, for a configured Ollama, its URL)
// can be overridden. API keys always come from the server.
router.post("/system/ai-test", hasRole("superadmin"), aiTestLimiter, async (req, res) => {
  const { question, reference, answer, maxPoints } = req.body || {};
  const requested = req.body?.configOverride || {};

  const base = aiSettings.getProviderConfig(requested.provider);
  if (!base) return res.status(400).json({ success: false, error: "Unknown AI provider." });

  // Server settings this provider still lacks, apart from the model (the test can supply one).
  const missing = aiSettings.getProviderCatalog()
    .find((p) => p.id === requested.provider).missing
    .filter((name) => !name.endsWith("_MODEL"));
  if (requested.provider === "ollama" && requested.ollamaUrl) {
    // A test Ollama URL replaces the server one — checked against SSRF first.
    try { assertSafeUrl(requested.ollamaUrl); } catch {
      return res.status(400).json({ success: false, error: "Invalid Ollama URL." });
    }
  }
  if (missing.length) {
    return res.status(400).json({
      success: false,
      error: "This AI provider is not configured on the server. It must be enabled by the system administrator.",
    });
  }

  const configOverride = {
    ...base,
    model: requested.model || base.model,
    ...(requested.provider === "ollama" && requested.ollamaUrl && { ollamaUrl: requested.ollamaUrl }),
  };
  if (!configOverride.model) return res.status(400).json({ success: false, error: "No model set for this provider." });

  try {
    const start = Date.now();
    const evaluation = await aiService.evaluateTextAnswer(
      question,
      reference,
      answer,
      maxPoints,
      configOverride
    );
    const duration = Date.now() - start;

    res.json({
      success: true,
      ...evaluation,
      metadata: { duration: `${duration}ms` },
    });
  } catch (e) {
    logger.error('[AI Test] Evaluation failed', { error: e.message, stack: e.stack });
    res.status(500).json({ success: false, error: "AI evaluation failed." });
  }
});

// ── Backup ────────────────────────────────────────────────────────────────────
// ?type=db   (default) → SQL dump only
// ?type=full           → ZIP: manifest.json + database.sql + storage/knowledgebase/*
router.get("/system/backup", hasRole("superadmin"), backupLimiter, async (req, res) => {
  const actor     = (req.apiKeyUser || req.session?.user)?.name || 'Unknown';
  const backupType = req.query.type === 'full' ? 'full' : 'db';
  const stamp      = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

  try {
    if (backupType === 'db') {
      // ── DB-only: SQL dump ──────────────────────────────────────────────
      const dump     = await db.generateSqlDump();
      const filename = `opready-db-backup-${stamp}.sql`;
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.send(dump);
      await db.logEvent(actor, "System", "SQL Dump Exported", { filename, type: 'db' });

    } else {
      // ── Full backup: ZIP with DB + local KB storage ────────────────────
      const kbType  = config.kbStorage?.type || 'local';
      const kbPath  = config.kbStorage?.localPath;
      const filename = `opready-full-backup-${stamp}.zip`;

      const dump = await db.generateSqlDump();

      // Collect KB file count and (for cloud storage) all doc records
      let kbFileCount = 0;
      let kbDocs      = [];
      if (kbType === 'local' && kbPath && fs.existsSync(kbPath)) {
        kbFileCount = fs.readdirSync(kbPath).filter(f =>
          fs.statSync(path.join(kbPath, f)).isFile()
        ).length;
      } else if (kbType === 's3' || kbType === 'gcs') {
        kbDocs      = await db.getKbDocuments();
        kbFileCount = kbDocs.length;
      }

      const manifest = {
        appVersion:  version,
        date:        new Date().toISOString(),
        backupType:  'full',
        storageType: kbType,
        kbFileCount,
      };

      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.setHeader("Content-Type", "application/zip");

      const archive = archiver('zip', { zlib: { level: 6 } });
      archive.on('error', err => { logger.error('[Backup] ZIP error', { error: err.message }); });
      archive.pipe(res);

      archive.append(JSON.stringify(manifest, null, 2), { name: 'manifest.json' });
      archive.append(dump, { name: 'database.sql' });

      if (kbType === 'local' && kbPath && fs.existsSync(kbPath)) {
        archive.directory(kbPath, 'storage/knowledgebase');
      } else if (kbType === 's3' || kbType === 'gcs') {
        for (const doc of kbDocs) {
          try {
            const stream = await kbStorage.getFileStream(doc.storage_type, doc.storage_path);
            const chunks = [];
            for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            archive.append(Buffer.concat(chunks), { name: `storage/knowledgebase/${path.basename(doc.storage_path)}` });
          } catch (e) {
            logger.warn('[Backup] Skipped KB file from cloud storage', { storagePath: doc.storage_path, error: e.message });
          }
        }
      }

      await archive.finalize();
      await db.logEvent(actor, "System", "Full Backup Exported", { filename, kbFileCount, storageType: kbType });
    }
  } catch (e) {
    logger.error('[Backup] Failed', { error: e.message });
    if (!res.headersSent) res.status(500).json({ error: e.message });
  }
});

// ── Restore ───────────────────────────────────────────────────────────────────
// Shared by the direct single-request endpoint below and the chunked-upload
// finalize endpoint (large backups can't fit in one Cloud Run request — see
// POST /system/restore/chunk). Throws with `.status` set for a 4xx-worthy
// failure (bad file); any other error is a 500.
async function performRestore(req, filePath, originalFilename) {
  const actor = (req.apiKeyUser || req.session?.user)?.name || 'Unknown';
  const ext   = path.extname(originalFilename).toLowerCase();
  const isZip = ext === '.zip';

  if (!isZip) {
    // ── SQL-only restore ──────────────────────────────────────────────
    if (ext !== '.sql') {
      const e = new Error('Unsupported file type. Upload a .sql or .zip backup file.');
      e.status = 400;
      throw e;
    }
    const sqlContent = fs.readFileSync(filePath, 'utf8');
    try {
      validateSqlDump(sqlContent);
    } catch (ve) {
      ve.status = 400;
      throw ve;
    }
    await db.restoreFromSqlDump(sqlContent);
    await db.logEvent(actor, "System", "Database Restored via SQL", { sourceFile: originalFilename });
    req.session?.destroy?.(() => {});
    return { message: "Database reconstructed successfully. Please log in again." };
  }

  // ── Full ZIP restore ───────────────────────────────────────────────
  const directory  = await unzipper.Open.file(filePath);
  const manifestEntry = directory.files.find(f => f.path === 'manifest.json');
  const sqlEntry      = directory.files.find(f => f.path === 'database.sql');

  if (!sqlEntry) {
    const e = new Error('Invalid backup file: database.sql not found in ZIP.');
    e.status = 400;
    throw e;
  }

  // Parse manifest (optional — older zips may not have it)
  let manifest = {};
  if (manifestEntry) {
    try { manifest = JSON.parse((await manifestEntry.buffer()).toString('utf8')); }
    catch { /* ignore malformed manifest */ }
  }

  // Restore database
  const sqlContent = (await sqlEntry.buffer()).toString('utf8');
  await db.restoreFromSqlDump(sqlContent);

  // Restore local KB files (only when our storage is also local)
  const kbType  = config.kbStorage?.type || 'local';
  const kbPath  = config.kbStorage?.localPath;
  let   kbRestored = 0;
  let   kbReconciled = 0;

  if (kbType === 'local' && kbPath) {
    fs.mkdirSync(kbPath, { recursive: true });
    const kbFiles = directory.files.filter(f =>
      f.path.startsWith('storage/knowledgebase/') && f.type === 'File'
    );
    const resolvedKbPath = path.resolve(kbPath);
    const restoredBasenames = new Set();
    for (const entry of kbFiles) {
      const basename = path.basename(entry.path);
      const dest = path.resolve(kbPath, basename);
      // M-11: Zip slip guard — reject any entry whose resolved path escapes kbPath.
      if (!dest.startsWith(resolvedKbPath + path.sep) && dest !== resolvedKbPath) {
        logger.warn('[Restore] Skipping KB entry with traversal path', { entryPath: entry.path });
        entry.autodrain();
        continue;
      }
      await new Promise((resolve, reject) => {
        entry.stream()
          .pipe(fs.createWriteStream(dest))
          .on('finish', resolve)
          .on('error', reject);
      });
      kbRestored++;
      restoredBasenames.add(basename);
    }

    // The just-restored knowledgebase_documents rows still carry whatever
    // storage_type/storage_path the SOURCE environment used. If that backup was
    // taken on a different storage backend (e.g. PROD on GCS, this environment on
    // local), the files above land correctly on local disk but the DB still points
    // at the old backend — the app can't find a file it just wrote. Repoint every
    // document whose file we actually restored to the local path it now lives at.
    const kbDocs = await db.getKbDocuments();
    for (const doc of kbDocs) {
      const basename = path.basename(doc.storage_path || '');
      if (!restoredBasenames.has(basename)) continue;
      if (doc.storage_type === 'local' && doc.storage_path === basename) continue;
      await db.updateKbDocumentStorage(doc.id, 'local', basename);
      kbReconciled++;
    }
    if (kbReconciled > 0) {
      logger.info('[Restore] Reconciled KB document storage metadata to local', { kbReconciled });
    }
  } else if (kbType === 's3' || kbType === 'gcs') {
    // The backup already bundled every KB file's bytes into the zip regardless of
    // the SOURCE environment's backend (see GET /system/backup). Restoring the DB
    // rows alone would leave them pointing at whatever bucket/keys the source used
    // (e.g. PROD's bucket), which this environment has no access to. Push each
    // bundled file into THIS environment's own bucket and repoint the record.
    const kbFiles = directory.files.filter(f =>
      f.path.startsWith('storage/knowledgebase/') && f.type === 'File'
    );
    const bufferByBasename = new Map();
    for (const entry of kbFiles) {
      bufferByBasename.set(path.basename(entry.path), await entry.buffer());
    }

    const kbDocs = await db.getKbDocuments();
    for (const doc of kbDocs) {
      const buffer = bufferByBasename.get(path.basename(doc.storage_path || ''));
      if (!buffer) continue;
      try {
        const { storageType, storagePath } = await kbStorage.upload(
          uuidv4().toUpperCase(), doc.original_filename, buffer, doc.mime_type
        );
        await db.updateKbDocumentStorage(doc.id, storageType, storagePath);
        kbRestored++;
        kbReconciled++;
      } catch (e) {
        logger.warn('[Restore] Failed to upload KB file to this environment\'s storage', { documentId: doc.id, error: e.message });
      }
    }
    if (kbReconciled > 0) {
      logger.info('[Restore] Uploaded and reconciled KB documents to this environment\'s cloud storage', { kbReconciled });
    }
  }

  await db.logEvent(actor, "System", "Full Backup Restored", {
    sourceFile:     originalFilename,
    backupVersion:  manifest.appVersion,
    backupDate:     manifest.date,
    kbFilesRestored: kbRestored,
    kbStorageReconciled: kbReconciled,
  });

  req.session?.destroy?.(() => {});

  const kbNote = kbRestored > 0
    ? ` ${kbRestored} Knowledge Base document${kbRestored !== 1 ? 's' : ''} restored${kbReconciled > 0 ? ' (storage metadata updated to match this environment)' : ''}.`
    : '';

  return { message: `Database reconstructed successfully.${kbNote} Please log in again.` };
}

router.post("/system/restore", hasRole("superadmin"), restoreLimiter, upload.single("databaseFile"), async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
  if (!req.file)                return res.status(400).json({ error: "No file uploaded." });

  try {
    const result = await performRestore(req, req.file.path, req.file.originalname);
    res.json(result);
  } catch (e) {
    logger.error('[Restore] Failed', { error: e.message });
    res.status(e.status || 500).json({ error: e.message });
  } finally {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
  }
});

// ── Chunked restore upload (large backups on Cloud Run) ────────────────────────
// Cloud Run enforces a hard ~32MB request-body limit at the load-balancer layer,
// below the app entirely — a full backup with a healthy Knowledge Base easily
// exceeds that. The browser splits large files into chunks and POSTs each one
// here, then calls /system/restore/finalize to reassemble and run the normal
// restore. Small files (the common case, and any non-browser API caller) keep
// using the single-request /system/restore endpoint above unchanged.
const UPLOAD_ID_RE = /^[a-f0-9-]{36}$/i;
const chunkUpload = multer({
  dest: "uploads/chunks/",
  limits: { fileSize: 20 * 1024 * 1024 }, // one chunk only — comfortably under the 32MB platform ceiling
});

function chunkDir(uploadId) {
  return path.join("uploads", "chunks", uploadId);
}

router.post("/system/restore/chunk", hasRole("superadmin"), restoreChunkLimiter, chunkUpload.single("chunk"), async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });

  const { uploadId, chunkIndex, totalChunks } = req.body;
  const cleanup = () => { if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path); };

  try {
    if (!req.file) return res.status(400).json({ error: 'No chunk uploaded.' });
    if (!UPLOAD_ID_RE.test(uploadId || '')) { cleanup(); return res.status(400).json({ error: 'Invalid uploadId.' }); }
    const index = parseInt(chunkIndex, 10);
    const total = parseInt(totalChunks, 10);
    if (!Number.isInteger(index) || index < 0 || !Number.isInteger(total) || total < 1 || total > 200 || index >= total) {
      cleanup();
      return res.status(400).json({ error: 'Invalid chunkIndex/totalChunks.' });
    }

    const dir = chunkDir(uploadId);
    fs.mkdirSync(dir, { recursive: true });
    // Zero-padded so a plain lexical directory listing sorts chunks in upload order.
    fs.renameSync(req.file.path, path.join(dir, String(index).padStart(5, '0')));
    res.json({ success: true, received: index + 1, total });
  } catch (e) {
    cleanup();
    logger.error('[Restore] Chunk upload failed', { error: e.message });
    res.status(500).json({ error: e.message });
  }
});

router.post("/system/restore/finalize", hasRole("superadmin"), restoreLimiter, async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });

  const { uploadId, filename, totalChunks } = req.body || {};
  if (!UPLOAD_ID_RE.test(uploadId || '')) return res.status(400).json({ error: 'Invalid uploadId.' });
  const total = parseInt(totalChunks, 10);
  if (!Number.isInteger(total) || total < 1 || total > 200) return res.status(400).json({ error: 'Invalid totalChunks.' });
  if (!filename || typeof filename !== 'string') return res.status(400).json({ error: 'Missing filename.' });

  const dir = chunkDir(uploadId);
  const reassembledPath = path.join("uploads", `${uploadId}-reassembled${path.extname(filename).toLowerCase()}`);

  try {
    if (!fs.existsSync(dir)) return res.status(400).json({ error: 'Unknown or expired uploadId.' });
    const parts = Array.from({ length: total }, (_, i) => path.join(dir, String(i).padStart(5, '0')));
    const missing = parts.find(p => !fs.existsSync(p));
    if (missing) return res.status(400).json({ error: `Missing chunk(s) — upload did not complete (expected ${total}).` });

    const outFd = fs.openSync(reassembledPath, 'w');
    try {
      for (const part of parts) fs.writeSync(outFd, fs.readFileSync(part));
    } finally {
      fs.closeSync(outFd);
    }

    const result = await performRestore(req, reassembledPath, filename);
    res.json(result);
  } catch (e) {
    logger.error('[Restore] Finalize failed', { error: e.message });
    res.status(e.status || 500).json({ error: e.message });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    if (fs.existsSync(reassembledPath)) fs.unlinkSync(reassembledPath);
  }
});

// ── Directory Browser (for backup location picker) ───────────────────────────
// M-14: Replaced blocklist with an allowlist. Only paths inside the configured
// backup root (BACKUP_ROOT_DIR env var, defaulting to <cwd>/backups) are browsable.
// This prevents superadmins from enumerating /etc, /home, /root, etc.

router.get("/system/browse-directory", hasRole("superadmin"), (req, res) => {
  const requested = req.query.path || config.backupRootDir;
  try {
    // realpathSync resolves symlinks so callers cannot traverse into symlink targets
    const resolved = fs.realpathSync(path.resolve(requested));
    const root     = path.resolve(config.backupRootDir);

    // Allowlist: only permit browsing within the configured backup root.
    const isAllowed = resolved === root ||
      resolved.startsWith(root + path.sep);
    if (!isAllowed) return res.status(403).json({ error: `Directory browsing is restricted to the backup root (${root}).` });

    const entries  = fs.readdirSync(resolved, { withFileTypes: true });
    const dirs = entries
      .filter(e => { try { return e.isDirectory(); } catch { return false; } })
      .map(e => e.name)
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

    const parent = path.dirname(resolved);
    res.json({
      path:    resolved,
      parent:  resolved !== parent ? parent : null,
      entries: dirs,
    });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.get("/demo-credentials", (req, res) => {
  if (config.appMode !== "demo")
    return res.status(403).json({ error: "Not in demo mode" });
  res.json({ username: config.auth.username, password: config.auth.password });
});

// ── Scheduled Backup ──────────────────────────────────────────────────────────

router.get("/system/scheduled-backup", hasRole("superadmin"), async (req, res) => {
  try {
    const schedConfig = await db.getScheduledBackupConfig();
    const history     = await db.getScheduledBackupHistory(20);
    res.json({ config: schedConfig, history });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post("/system/scheduled-backup", hasRole("superadmin"), async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
  if (!config.scheduledBackupSupported) return res.status(403).json({ error: 'Scheduled backups are not supported on this deployment type.' });
  try {
    // N-BR-2: reject a backup location outside the configured backup root — the
    // same guard already applied to the Remote Servers backup path.
    try { assertSafeBackupLocation(req.body.backupLocation, config.backupRootDir); } catch (e) {
      return res.status(400).json({ error: e.message });
    }
    await db.saveScheduledBackupConfig(req.body);
    const scheduledBackupService = require('../../services/scheduled-backup-service');
    await scheduledBackupService.restart();
    if (req.body.enabled) {
      const nextRunAt = scheduledBackupService.computeNextRun({
        schedule_type:  req.body.scheduleType,
        schedule_time:  req.body.scheduleTime,
        schedule_days:  req.body.scheduleDays,
        interval_value: req.body.intervalValue,
      });
      await db.updateScheduledBackupNextRun(nextRunAt);
    }
    const actor = (req.apiKeyUser || req.session?.user)?.name || 'Unknown';
    await db.logEvent(actor, 'System',
      req.body.enabled ? 'Scheduled Backup Configured' : 'Scheduled Backup Disabled',
      {
        enabled:        !!req.body.enabled,
        scheduleType:   req.body.scheduleType,
        backupType:     req.body.backupType,
        retentionType:  req.body.retentionType,
        retentionValue: req.body.retentionValue,
      }
    );
    res.json({ success: true });
  } catch (e) {
    logger.error('[ScheduledBackup] Save config failed', { error: e.message });
    res.status(500).json({ error: e.message });
  }
});

router.post("/system/scheduled-backup/run-now", hasRole("superadmin"), async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
  if (!config.scheduledBackupSupported) return res.status(403).json({ error: 'Not supported on this deployment type.' });
  try {
    const scheduledBackupService = require('../../services/scheduled-backup-service');
    await scheduledBackupService.executeScheduledBackup();
    const actor = (req.apiKeyUser || req.session?.user)?.name || 'Unknown';
    await db.logEvent(actor, 'System', 'Scheduled Backup Run Manually', {});
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.delete("/system/scheduled-backup/history", hasRole("superadmin"), async (req, res) => {
  if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
  try {
    await db.clearScheduledBackupHistory();
    const actor = (req.apiKeyUser || req.session?.user)?.name || 'Unknown';
    await db.logEvent(actor, 'System', 'Scheduled Backup History Cleared', {});
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;