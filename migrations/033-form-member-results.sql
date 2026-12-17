-- Member results view for online forms.
--
-- member_results_view - what a member sees when they reopen the link of a form
-- they passed (form status accepted)
--   none    - nothing (the link says the form was already submitted)
--   answers - score plus their own answers marked right or wrong, and the AI
--             comments on paragraph answers. Correct answers are not shown.
--   full    - the same as answers plus the correct answers and reference text
-- member_results_hours - how many hours after the form was accepted the results
-- stay available. 0 means no limit.
--
-- Both are read from the current form, not from the copy taken when a form was
-- sent, so a change applies to forms already sent as well.
--
-- NOTE: the migration runner splits this file on semicolons, so comments must
-- never contain one.

ALTER TABLE forms ADD COLUMN member_results_view TEXT NOT NULL DEFAULT 'none';
ALTER TABLE forms ADD COLUMN member_results_hours INTEGER NOT NULL DEFAULT 0
