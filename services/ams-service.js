// services/ams-service.js — imports FENZ AMS availability reports.
//
// One upload = parse (ams-parser) → refuse exact re-uploads and other brigades →
// store/merge the status changes (db/ams) → link AMS people to members by
// employee number, filling in missing employee numbers by name match.

'use strict';

const crypto = require('crypto');
const db = require('./db');
const config = require('../config');
const logger = require('./logger');
const { parseAmsCsv, AmsFileError } = require('./ams-parser');
const { analyseNames } = require('./member-name-resolver');

class AmsImportRejectedError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.name = 'AmsImportRejectedError';
        this.status = status;
    }
}

const fullName = (p) => `${p.firstName || ''} ${p.lastName || ''}`.trim();

/**
 * Link AMS people to members. People whose employee number is already on a
 * member are linked. The rest are matched by name against members that have no
 * employee number yet; an unambiguous match stores the employee number on the
 * member.
 *
 * @param {Array<{ employeeNumber, firstName, lastName }>} people
 * @returns {Promise<{ alreadyLinked: number, newlyLinked: object[], unlinked: object[] }>}
 */
async function linkMembers(people) {
    const members = await db.getMembers();
    const linkedNumbers = new Set(members.filter((m) => m.employee_number).map((m) => String(m.employee_number)));
    const pending = people.filter((p) => !linkedNumbers.has(String(p.employeeNumber)));
    const result = { alreadyLinked: people.length - pending.length, newlyLinked: [], unlinked: [] };
    if (!pending.length) return result;

    const free = members.filter((m) => !m.employee_number);
    const aliases = await db.getMemberSourceAliases();
    const analysis = analyseNames(pending.map(fullName), free, aliases);
    const used = new Set();

    for (const person of pending) {
        const name = fullName(person);
        const match = analysis.get(name);
        const member = match && match.member;
        if (member && !used.has(member.id) && ['manual', 'auto', 'suggested'].includes(match.status)) {
            used.add(member.id);
            await db.setMemberEmployeeNumber(member.id, person.employeeNumber);
            await db.logEvent('System', 'Member', 'Employee Number Linked', {
                memberId: member.id,
                memberName: member.name,
                employeeNumber: person.employeeNumber,
                source: 'AMS import',
                matchedBy: match.status === 'suggested' ? 'name' : 'saved name link',
            });
            result.newlyLinked.push({ employeeNumber: person.employeeNumber, name, memberId: member.id, memberName: member.name });
        } else {
            result.unlinked.push({
                employeeNumber: person.employeeNumber,
                name,
                reason: match && match.status === 'ambiguous' ? 'ambiguous' : 'unmatched',
            });
        }
    }
    if (result.newlyLinked.length) {
        logger.info('[AMS] Employee numbers linked to members by name', { count: result.newlyLinked.length });
    }
    return result;
}

/**
 * Import one AMS availability CSV.
 *
 * @param {{ buffer: Buffer, fileName: string, actor: string }} args
 * @returns {Promise<object>} { status: 'duplicate', previousImport } or the import summary
 * @throws {AmsImportRejectedError}
 */
async function importAmsFile({ buffer, fileName, actor }) {
    const fileHash = crypto.createHash('sha256').update(buffer).digest('hex');
    const previous = await db.getAmsImportByHash(fileHash);
    if (previous) {
        return {
            status: 'duplicate',
            previousImport: { id: previous.id, fileName: previous.file_name, importedAt: previous.imported_at, importedBy: previous.imported_by },
        };
    }

    let parsed;
    try {
        parsed = parseAmsCsv(buffer, { timeZone: config.timezone || 'Pacific/Auckland' });
    } catch (e) {
        if (e instanceof AmsFileError) throw new AmsImportRejectedError(e.message);
        throw e;
    }

    const brigades = await db.getAmsBrigadeNames();
    if (brigades.length && !brigades.some((b) => b.toLowerCase() === parsed.brigade.toLowerCase())) {
        throw new AmsImportRejectedError(
            `This report is for brigade "${parsed.brigade}" but the stored AMS data is for "${brigades.join(', ')}".`, 409);
    }

    const stored = await db.importAmsEvents({
        fileName,
        fileHash,
        brigade: parsed.brigade,
        windowStart: parsed.windowStart,
        windowEnd: parsed.windowEnd,
        rowCount: parsed.rowCount,
        memberCount: parsed.members.length,
        warnings: parsed.warnings,
        importedBy: actor,
        events: parsed.events,
    });

    const links = await linkMembers(parsed.members);

    await db.logEvent(actor, 'AMS', 'AMS Report Imported', {
        importId: stored.importId,
        fileName,
        brigade: parsed.brigade,
        windowStart: parsed.windowStart,
        windowEnd: parsed.windowEnd,
        rowCount: parsed.rowCount,
        insertedCount: stored.inserted,
        updatedCount: stored.updated,
        unchangedCount: stored.unchanged,
        conflictCount: stored.conflicts,
        warningCount: parsed.warnings.length,
        newlyLinkedCount: links.newlyLinked.length,
        unlinkedCount: links.unlinked.length,
    });
    logger.info('[AMS] Report imported', {
        importId: stored.importId, rows: parsed.rowCount, inserted: stored.inserted, updated: stored.updated,
        unchanged: stored.unchanged, conflicts: stored.conflicts, warnings: parsed.warnings.length,
    });

    return {
        status: 'imported',
        importId: stored.importId,
        brigade: parsed.brigade,
        windowStart: parsed.windowStart,
        windowEnd: parsed.windowEnd,
        rowCount: parsed.rowCount,
        memberCount: parsed.members.length,
        inserted: stored.inserted,
        updated: stored.updated,
        unchanged: stored.unchanged,
        conflicts: stored.conflicts,
        conflictSamples: stored.conflictSamples,
        warnings: parsed.warnings,
        members: links,
    };
}

module.exports = { importAmsFile, linkMembers, AmsImportRejectedError };
