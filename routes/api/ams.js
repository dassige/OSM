// routes/api/ams.js — AMS availability data (FENZ Availability Management System).
//
// Uploading a report and purging the data are superadmin-only (System Tools →
// AMS Availability). Reading the stored data is open to admins, who use it
// through the AMS Availability reports.

const express = require('express');
const multer = require('multer');
const router = express.Router();
const db = require('../../services/db');
const config = require('../../config');
const logger = require('../../services/logger');
const { hasRole } = require('../../middleware/auth');
const amsService = require('../../services/ams-service');
const { localDateToUtcIso } = require('../../services/ams-parser');
const { getNzPublicHolidays, REGION_OPTIONS, MATARIKI_LAST_YEAR, isValidRegion } = require('../../services/nz-holidays');
const { DUTY_RULE_TEXT } = require('../../services/ams-duty');

const HOLIDAY_REGION_KEY = 'amsHolidayRegion';
async function currentRegion() {
    const prefs = await db.getPreferences();
    return isValidRegion(prefs[HOLIDAY_REGION_KEY]) ? prefs[HOLIDAY_REGION_KEY] : 'none';
}

const MAX_FILE_MB = 10;
const actorOf = (req) => (req.apiKeyUser || req.session?.user)?.name || 'Unknown';

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 1 },
});

// Wrap multer so its errors come back as JSON instead of Express's HTML error page.
function receiveFile(req, res, next) {
    upload.single('file')(req, res, (err) => {
        if (!err) return next();
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(413).json({ error: `The file is larger than the ${MAX_FILE_MB} MB limit.` });
        }
        return res.status(400).json({ error: err.message });
    });
}

function rejectInDemo(req, res, next) {
    if (config.appMode === 'demo') return res.status(403).json({ error: 'Disabled in demo mode.' });
    next();
}

const timeZone = () => config.timezone || 'Pacific/Auckland';

/** "YYYY-MM-DD" + n days, as "YYYY-MM-DD". */
function addDays(dateStr, n) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

// ── POST /api/ams/import ───────────────────────────────────────────────────
router.post('/import', hasRole('superadmin'), rejectInDemo, receiveFile, async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });
        if (!/\.csv$/i.test(req.file.originalname || '')) {
            return res.status(400).json({ error: 'Please upload the AMS availability report as a .csv file.' });
        }
        const result = await amsService.importAmsFile({
            buffer: req.file.buffer,
            fileName: req.file.originalname,
            actor: actorOf(req),
        });
        res.json(result);
    } catch (e) {
        if (e instanceof amsService.AmsImportRejectedError) {
            logger.warn('[AMS] Import rejected', { reason: e.message });
            return res.status(e.status).json({ error: e.message });
        }
        logger.error('[AMS] Import failed', { error: e.message });
        res.status(500).json({ error: e.message });
    }
});

// ── GET /api/ams/summary ───────────────────────────────────────────────────
router.get('/summary', hasRole('admin'), async (req, res) => {
    try {
        res.json(await db.getAmsSummary());
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ── GET /api/ams/imports ───────────────────────────────────────────────────
router.get('/imports', hasRole('admin'), async (req, res) => {
    try {
        res.json(await db.listAmsImports());
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ── GET /api/ams/people ────────────────────────────────────────────────────
router.get('/people', hasRole('admin'), async (req, res) => {
    try {
        res.json(await db.getAmsPeople());
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ── GET /api/ams/events ────────────────────────────────────────────────────
// ?from=YYYY-MM-DD&to=YYYY-MM-DD (inclusive local dates) &employeeNumber= &group= &limit=
router.get('/events', hasRole('admin'), async (req, res) => {
    try {
        const { from, to, employeeNumber, group, limit } = req.query;
        let fromIso = null;
        let toIso = null;
        if (from) {
            fromIso = localDateToUtcIso(from, timeZone());
            if (!fromIso) return res.status(400).json({ error: 'from must be a date in YYYY-MM-DD format.' });
        }
        if (to) {
            toIso = localDateToUtcIso(/^\d{4}-\d{2}-\d{2}$/.test(to) ? addDays(to, 1) : to, timeZone());
            if (!toIso) return res.status(400).json({ error: 'to must be a date in YYYY-MM-DD format.' });
        }
        if (fromIso && toIso && toIso <= fromIso) return res.status(400).json({ error: 'to must not be before from.' });
        if (group && !['available', 'unavailable', 'standby', 'incident', 'other'].includes(group)) {
            return res.status(400).json({ error: 'group must be one of available, unavailable, standby, incident, other.' });
        }
        res.json(await db.getAmsEvents({ from: fromIso, to: toIso, employeeNumber, group, limit }));
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ── GET /api/ams/settings ──────────────────────────────────────────────────
router.get('/settings', hasRole('admin'), async (req, res) => {
    try {
        res.json({
            holidayRegion: await currentRegion(),
            regions: REGION_OPTIONS,
            dutyRule: DUTY_RULE_TEXT,
            matarikiKnownUntil: MATARIKI_LAST_YEAR,
        });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ── PUT /api/ams/settings ──────────────────────────────────────────────────
router.put('/settings', hasRole('superadmin'), rejectInDemo, async (req, res) => {
    try {
        const region = req.body && req.body.holidayRegion;
        if (!isValidRegion(region)) return res.status(400).json({ error: 'holidayRegion must be one of the listed regions.' });
        const previous = await currentRegion();
        await db.savePreference(HOLIDAY_REGION_KEY, region);
        await db.logEvent(actorOf(req), 'AMS', 'AMS Settings Updated', { holidayRegion: region, previousHolidayRegion: previous });
        logger.info('[AMS] Holiday region updated', { region, actor: actorOf(req) });
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ── GET /api/ams/holidays?year=YYYY ────────────────────────────────────────
router.get('/holidays', hasRole('admin'), async (req, res) => {
    try {
        const year = req.query.year ? Number(req.query.year) : new Date().getFullYear();
        if (!Number.isInteger(year) || year < 2000 || year > 2100) return res.status(400).json({ error: 'year must be between 2000 and 2100.' });
        res.json(getNzPublicHolidays(year, await currentRegion()));
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ── DELETE /api/ams/data ───────────────────────────────────────────────────
router.delete('/data', hasRole('superadmin'), rejectInDemo, async (req, res) => {
    try {
        const { eventCount, importCount } = await db.purgeAmsData();
        await db.logEvent(actorOf(req), 'AMS', 'AMS Data Purged', { deletedCount: eventCount, importCount });
        logger.info('[AMS] Data purged', { eventCount, importCount, actor: actorOf(req) });
        res.json({ success: true, deletedCount: eventCount, importCount });
    } catch (e) {
        logger.error('[AMS] Purge failed', { error: e.message });
        res.status(500).json({ error: e.message });
    }
});

module.exports = router;
