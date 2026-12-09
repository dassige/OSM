/**
 * Fills a DEMO database with fictional AMS availability data.
 *
 * What it does:
 *  - Gives every enabled member without one a fictional FENZ employee number
 *    (9 + member id, e.g. 900012) so the AMS data links to the demo members
 *  - Deletes all existing AMS status changes and import history in that database
 *  - Generates a fictional AMS "Availability Detail Report" (scripts/lib/demo-ams.js)
 *    for the last N days up to yesterday and imports it through the normal AMS
 *    import (same parser and merge rules as a real upload)
 *
 * Usage:
 *   node scripts/generate-demo-ams.js --db <path-to-demo.db> [--days 365] [--seed 42] [--csv out.csv]
 *   npm run generate-demo-ams -- --db demo.db
 *
 * Safety: refuses to run against fenz.db — it is meant for demo databases only.
 * Also used by scripts/generate-demo-db.js.
 */

'use strict';

const path = require('path');
const fs = require('fs');

function parseArgs(argv) {
    const out = {};
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a.startsWith('--')) out[a.slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    }
    return out;
}

const localDate = (date, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
const addDays = (day, n) => {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/**
 * @param {{ dbPath: string, days?: number, seed?: number, csvOut?: string, log?: Function }} options
 * @returns {Promise<object>} the AMS import summary
 */
async function generateDemoAms({ dbPath, days = 365, seed = 42, csvOut = null, log = console.log }) {
    if (!dbPath) throw new Error('--db <path> is required (the demo database to fill).');
    const resolved = path.resolve(dbPath);
    if (path.basename(resolved).toLowerCase() === 'fenz.db') {
        throw new Error('Refusing to write fictional AMS data into fenz.db — use a demo database.');
    }
    if (!fs.existsSync(resolved)) throw new Error(`Database not found: ${resolved}`);

    // DB_PATH must be set before anything requires the DB connection.
    process.env.DB_PATH = resolved;
    const db = require('../services/db');
    const config = require('../config');
    const amsService = require('../services/ams-service');
    const { buildDemoAmsCsv } = require('./lib/demo-ams');
    const timeZone = config.timezone || 'Pacific/Auckland';

    const members = (await db.getMembers()).filter((m) => m.enabled);
    if (!members.length) throw new Error('The database has no enabled members.');
    let numbered = 0;
    for (const m of members) {
        if (!m.employee_number) {
            m.employee_number = `9${String(m.id).padStart(5, '0')}`;
            await db.setMemberEmployeeNumber(m.id, m.employee_number);
            numbered++;
        }
    }
    log(`Employee numbers: ${numbered} assigned, ${members.length - numbered} already set`);

    const purged = await db.purgeAmsData();
    log(`Cleared existing AMS data: ${purged.eventCount} status changes, ${purged.importCount} imports`);

    const to = addDays(localDate(new Date(), timeZone), -1);
    const from = addDays(to, -(Number(days) - 1));
    const people = members.map((m) => ({
        employeeNumber: m.employee_number,
        firstName: m.first_name || (m.name || '').split(/[\s,]+/).slice(-1)[0] || 'Member',
        lastName: m.last_name || (m.name || '').split(/[\s,]+/)[1] || String(m.id),
    }));
    const { csv, rowCount, calloutCount } = buildDemoAmsCsv({ people, from, to, seed: Number(seed) });
    if (csvOut) fs.writeFileSync(csvOut, csv);
    log(`Generated ${rowCount} status rows for ${people.length} members, ${calloutCount} callouts, ${from} → ${to}`);

    const result = await amsService.importAmsFile({
        buffer: Buffer.from(csv), fileName: 'demo-ams-fictional.csv', actor: 'Demo data generator',
    });
    log(`Imported: ${result.inserted} status changes, ${result.members.alreadyLinked} people linked, ` +
        `${result.warnings.length} warning(s)${result.warnings.length ? ': ' + result.warnings.join(' | ') : ''}`);
    await db.closeDB();
    return result;
}

if (require.main === module) {
    const args = parseArgs(process.argv.slice(2));
    generateDemoAms({ dbPath: args.db, days: args.days ? Number(args.days) : 365, seed: args.seed ? Number(args.seed) : 42, csvOut: args.csv || null })
        .then(() => process.exit(0))
        .catch((e) => { console.error(e.message); process.exit(1); });
}

module.exports = { generateDemoAms };
