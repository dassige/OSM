-- AI grading of quiz Paragraph questions.
--
-- Score-based quiz games now grade Paragraph answers that have a reference answer
-- with the AI provider chosen in System Tools -> AI, like skill verification forms.
-- ai_feedback holds the per-question result as JSON
--   { "<question id>": { "score": n, "reason": "...", "reviewSuggested": true } }
-- and is shown on the quiz review page. NULL when no AI grading took place
-- (AI off, no Paragraph questions, or submissions made before this migration).
--
-- NOTE: the migration runner splits this file on semicolons, so comments must
-- never contain one.

ALTER TABLE quiz_players ADD COLUMN ai_feedback TEXT;
ALTER TABLE quiz_teams ADD COLUMN ai_feedback TEXT
