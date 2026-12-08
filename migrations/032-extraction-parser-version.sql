-- Parser version of each stored skills report snapshot (pdf-report plugin).
--
-- The parsed records are stored with the snapshot. When the PDF parser is
-- improved, PARSER_VERSION in services/pdf-report-service.js goes up and the
-- current snapshot is parsed again from its stored PDF the next time its
-- records are read - no re-upload needed. Existing rows were parsed by
-- version 1.
--
-- NOTE: the migration runner splits this file on semicolons, so comments must
-- never contain one.

ALTER TABLE extraction_snapshots ADD COLUMN parser_version INTEGER NOT NULL DEFAULT 1
