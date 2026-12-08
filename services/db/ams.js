// services/db/ams.js — AMS availability data (imports + status changes).
// See migrations/031-ams-availability.sql for the data model.

const { initDB } = require('./connection');

/**
 * How an incoming status change combines with the stored one that has the same
 * (employee_number, started_at, status) key.
 *
 *   insert    — not stored yet
 *   update    — the stored change was still open and the file knows more
 *               (a real end, or a later window end)
 *   unchanged — nothing new
 *   conflict  — the two files disagree about the end; the stored value is kept
 *
 * @param {{ ended_at: string, is_open: number }|undefined} existing
 * @param {{ endedAt: string, isOpen: boolean }} incoming
 */
function mergeDecision(existing, incoming) {
    if (!existing) return 'insert';
    // A stored zero-length status (AMS repeat artefact) is replaced by a longer one.
    if (existing.started_at && existing.ended_at === existing.started_at && incoming.endedAt > existing.ended_at) return 'update';
    const storedOpen = !!existing.is_open;
    if (storedOpen) {
        if (!incoming.isOpen) return incoming.endedAt >= existing.ended_at ? 'update' : 'conflict';
        return incoming.endedAt > existing.ended_at ? 'update' : 'unchanged';
    }
    if (!incoming.isOpen) return incoming.endedAt === existing.ended_at ? 'unchanged' : 'conflict';
    return incoming.endedAt <= existing.ended_at ? 'unchanged' : 'conflict';
}

function parseImportRow(row) {
    if (!row) return row;
    let warnings = [];
    try { warnings = JSON.parse(row.warnings || '[]'); } catch { /* keep [] */ }
    return { ...row, warnings };
}

async function getAmsImportByHash(fileHash) {
    const db = await initDB();
    return parseImportRow(await db.get('SELECT * FROM ams_imports WHERE file_hash = ? ORDER BY id DESC LIMIT 1', [fileHash]));
}

async function getAmsBrigadeNames() {
    const db = await initDB();
    const rows = await db.all('SELECT DISTINCT brigade_name FROM ams_imports ORDER BY brigade_name');
    return rows.map((r) => r.brigade_name);
}

/**
 * Store one parsed AMS file in a single transaction.
 * @returns {Promise<{ importId, inserted, updated, unchanged, conflicts, conflictSamples: object[] }>}
 */
async function importAmsEvents({ fileName, fileHash, brigade, windowStart, windowEnd, rowCount, memberCount, warnings = [], importedBy, events }) {
    const db = await initDB();
    await db.exec('BEGIN TRANSACTION');
    try {
        const { lastID: importId } = await db.run(
            `INSERT INTO ams_imports (file_name, file_hash, brigade_name, window_start, window_end,
                                      row_count, member_count, warnings, imported_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [fileName || null, fileHash, brigade, windowStart, windowEnd, rowCount, memberCount, JSON.stringify(warnings), importedBy || null],
        );

        const select = await db.prepare(
            'SELECT id, started_at, ended_at, is_open FROM ams_status_events WHERE employee_number = ? AND started_at = ? AND status = ?',
        );
        // A first row cut at the window start continues the stored status that covers that moment.
        const selectCovering = await db.prepare(
            `SELECT id, started_at, ended_at, is_open FROM ams_status_events
              WHERE employee_number = ? AND status = ? AND started_at <= ? AND ended_at >= ?
              ORDER BY started_at DESC LIMIT 1`,
        );
        const insert = await db.prepare(
            `INSERT INTO ams_status_events
               (employee_number, first_name, last_name, brigade_name, status, status_group, reason,
                updated_by, is_system, started_at, ended_at, is_open, import_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        const update = await db.prepare(
            `UPDATE ams_status_events
                SET ended_at = ?, is_open = ?, updated_import_id = ?, first_name = ?, last_name = ?
              WHERE id = ?`,
        );

        const counts = { inserted: 0, updated: 0, unchanged: 0, conflicts: 0 };
        const conflictSamples = [];
        try {
            for (const ev of events) {
                let e = ev;
                let existing = await select.get([e.employeeNumber, e.startedAt, e.status]);
                if (!existing && e.startClipped && e.clippedFrom) {
                    existing = await selectCovering.get([e.employeeNumber, e.status, e.clippedFrom, e.clippedFrom]);
                    if (existing) e = { ...e, startedAt: existing.started_at };
                }
                const decision = mergeDecision(existing, e);
                if (decision === 'insert') {
                    await insert.run([
                        e.employeeNumber, e.firstName || null, e.lastName || null, e.brigade || brigade,
                        e.status, e.statusGroup, e.reason || null, e.updatedBy || null, e.isSystem ? 1 : 0,
                        e.startedAt, e.endedAt, e.isOpen ? 1 : 0, importId,
                    ]);
                    counts.inserted++;
                } else if (decision === 'update') {
                    await update.run([e.endedAt, e.isOpen ? 1 : 0, importId, e.firstName || null, e.lastName || null, existing.id]);
                    counts.updated++;
                } else if (decision === 'conflict') {
                    counts.conflicts++;
                    if (conflictSamples.length < 20) {
                        conflictSamples.push({
                            employeeNumber: e.employeeNumber, status: e.status, startedAt: e.startedAt,
                            storedEnd: existing.ended_at, fileEnd: e.endedAt,
                        });
                    }
                } else {
                    counts.unchanged++;
                }
            }
        } finally {
            await select.finalize();
            await selectCovering.finalize();
            await insert.finalize();
            await update.finalize();
        }

        await db.run(
            `UPDATE ams_imports SET inserted_count = ?, updated_count = ?, unchanged_count = ?, conflict_count = ?
              WHERE id = ?`,
            [counts.inserted, counts.updated, counts.unchanged, counts.conflicts, importId],
        );
        await db.exec('COMMIT');
        return { importId, ...counts, conflictSamples };
    } catch (err) {
        await db.exec('ROLLBACK');
        throw err;
    }
}

async function listAmsImports() {
    const db = await initDB();
    const rows = await db.all('SELECT * FROM ams_imports ORDER BY id DESC');
    return rows.map(parseImportRow);
}

/** Merge import windows into the periods the stored data covers (gaps up to 60 s are joined). */
function mergeWindows(windows) {
    const sorted = [...windows].sort((a, b) => a.start.localeCompare(b.start));
    const out = [];
    for (const w of sorted) {
        const last = out[out.length - 1];
        if (last && Date.parse(w.start) - Date.parse(last.end) <= 60000) {
            if (w.end > last.end) last.end = w.end;
        } else {
            out.push({ start: w.start, end: w.end });
        }
    }
    return out;
}

async function getAmsCoverage() {
    const db = await initDB();
    const rows = await db.all('SELECT window_start AS start, window_end AS end FROM ams_imports');
    return mergeWindows(rows);
}

async function getAmsSummary() {
    const db = await initDB();
    const events = await db.get(
        `SELECT COUNT(*) AS eventCount, COUNT(DISTINCT employee_number) AS personCount,
                MIN(started_at) AS firstStart, MAX(ended_at) AS lastEnd
           FROM ams_status_events`,
    );
    const linked = await db.get(
        `SELECT COUNT(DISTINCT e.employee_number) AS n
           FROM ams_status_events e JOIN members m ON m.employee_number = e.employee_number`,
    );
    const imports = await db.get(
        'SELECT COUNT(*) AS n, MAX(imported_at) AS lastImportAt, MAX(window_end) AS latestDataEnd FROM ams_imports',
    );
    const lastChange = await db.get('SELECT MAX(started_at) AS lastChangeAt FROM ams_status_events');
    const brigades = await getAmsBrigadeNames();
    return {
        brigade: brigades[0] || null,
        eventCount: events.eventCount,
        personCount: events.personCount,
        linkedCount: linked.n,
        importCount: imports.n,
        lastImportAt: imports.lastImportAt,
        latestDataEnd: imports.latestDataEnd,     // end of the newest imported report period — start the next download here
        lastChangeAt: lastChange.lastChangeAt,    // most recent status change stored
        firstStart: events.firstStart,
        lastEnd: events.lastEnd,
        coverage: await getAmsCoverage(),
    };
}

/** People in the AMS data, with the member each one is linked to (by employee number). */
async function getAmsPeople() {
    const db = await initDB();
    // Bare first_name/last_name with MAX(started_at) take the values of the latest row (SQLite rule).
    return db.all(
        `SELECT p.employee_number, p.first_name, p.last_name, p.event_count, p.first_start, p.last_change,
                m.id AS member_id, m.name AS member_name, m.rank AS member_rank,
                m.first_name AS member_first_name, m.last_name AS member_last_name
           FROM (SELECT employee_number, first_name, last_name, MAX(started_at) AS last_change,
                        MIN(started_at) AS first_start, COUNT(*) AS event_count
                   FROM ams_status_events GROUP BY employee_number) p
           LEFT JOIN members m ON m.employee_number = p.employee_number
          ORDER BY p.last_name COLLATE NOCASE, p.first_name COLLATE NOCASE`,
    );
}

const STATUS_GROUPS = new Set(['available', 'unavailable', 'standby', 'incident', 'other']);

/**
 * Status changes overlapping [from, to) (UTC ISO), newest first.
 * @param {{ from?: string, to?: string, employeeNumber?: string, group?: string, limit?: number }} filters
 */
async function getAmsEvents({ from, to, employeeNumber, group, limit = 1000 } = {}) {
    const db = await initDB();
    const where = [];
    const params = [];
    if (from) { where.push('e.ended_at >= ?'); params.push(from); }
    if (to) { where.push('e.started_at < ?'); params.push(to); }
    if (employeeNumber) { where.push('e.employee_number = ?'); params.push(String(employeeNumber)); }
    if (group && STATUS_GROUPS.has(group)) { where.push('e.status_group = ?'); params.push(group); }
    params.push(Math.min(Math.max(Number(limit) || 1000, 1), 5000));
    return db.all(
        `SELECT e.id, e.employee_number, e.first_name, e.last_name, e.status, e.status_group, e.reason,
                e.updated_by, e.is_system, e.started_at, e.ended_at, e.is_open, e.import_id,
                m.id AS member_id, m.name AS member_name, m.rank AS member_rank,
                m.first_name AS member_first_name, m.last_name AS member_last_name
           FROM ams_status_events e
           LEFT JOIN members m ON m.employee_number = e.employee_number
          ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
          ORDER BY e.started_at DESC, e.ended_at DESC
          LIMIT ?`,
        params,
    );
}

/**
 * Every status change overlapping [fromIso, toIso), for reports — no row limit.
 * Ordered by person, then time.
 */
async function getAmsEventsBetween(fromIso, toIso) {
    const db = await initDB();
    return db.all(
        `SELECT employee_number, status, status_group, reason, updated_by, is_system, started_at, ended_at, is_open
           FROM ams_status_events
          WHERE ended_at > ? AND started_at < ?
          ORDER BY employee_number, started_at, ended_at`,
        [fromIso, toIso],
    );
}

/** Delete every AMS status change and import record. Returns the counts removed. */
async function purgeAmsData() {
    const db = await initDB();
    await db.exec('BEGIN TRANSACTION');
    try {
        const { changes: eventCount } = await db.run('DELETE FROM ams_status_events');
        const { changes: importCount } = await db.run('DELETE FROM ams_imports');
        await db.exec('COMMIT');
        return { eventCount, importCount };
    } catch (err) {
        await db.exec('ROLLBACK');
        throw err;
    }
}

module.exports = {
    mergeDecision,
    mergeWindows,
    getAmsImportByHash,
    getAmsBrigadeNames,
    importAmsEvents,
    listAmsImports,
    getAmsCoverage,
    getAmsSummary,
    getAmsPeople,
    getAmsEvents,
    getAmsEventsBetween,
    purgeAmsData,
};
