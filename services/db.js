// services/db.js â€” backwards-compatible facade
const { initDB, closeDB, getDbPath } = require("./db/connection");
const users = require("./db/users");
const members = require("./db/members");
const skills = require("./db/skills");
const preferences = require("./db/preferences");
const events = require("./db/events");
const training = require("./db/training");
const backup = require("./db/backup");
const surveys = require("./db/surveys");
const apiKeys = require("./db/api-keys");
const knowledgebase = require("./db/knowledgebase");
const scheduledBackup = require("./db/scheduled-backup");
const remoteBackupServers = require("./db/remote-backup-servers");
const quiz = require("./db/quiz");
const bookings = require("./db/bookings");
const extractionSnapshots = require("./db/extraction-snapshots");
const memberSourceAliases = require("./db/member-source-aliases");
const ams = require("./db/ams");

module.exports = {
  initDB,
  closeDB,
  getDbPath,
  ...users,
  ...members,
  ...skills,
  ...preferences,
  ...events,
  ...training,
  ...backup,
  ...surveys,
  ...apiKeys,
  ...knowledgebase,
  ...scheduledBackup,
  ...remoteBackupServers,
  ...quiz,
  ...bookings,
  ...extractionSnapshots,
  ...memberSourceAliases,
  ...ams,
};
