# Changelog

All notable changes to this project will be documented in this file.

## [4.5.0] - 2026/12/21

- feat: AI grading of quiz Paragraph questions

Score-based quiz games scored Paragraph questions as zero, yet still
counted their points in the maximum, so a quiz with Paragraph questions
could never reach 100%. The editor's reference answer was collected but
never used.

Scoring
- calculateQuizScore (services/quiz-scoring.js) is now async and hands
  off to forms-service's calculateFormScore, since quiz questions share
  the form question schema. Choice questions score as before, and
  Paragraph answers with a reference answer are graded by the AI
  provider chosen in System Tools → AI. It returns
  { achieved, maximum, feedback, aiProvider }. Feedback is kept only
  when AI actually graded (quizzes have no manual review).

Storage and routes
- Migration 034: ai_feedback TEXT on quiz_players and quiz_teams.
- db/quiz.js: submitQuizPlayerResponse / submitTeamResponse store the
  feedback; the player and team review getters return it as aiFeedback.
- live-quiz.js: player and team submits await AI scoring, store the
  feedback, and log aiUsed / aiProvider in "Quiz Submitted & Scored" /
  "Quiz Team Submitted & Scored". The review endpoints return
  aiFeedback.
- New POST /api/quiz/games/test-score (admin, AI test rate limit):
  scoring simulator for unsaved Score-based questions, with AI grading
  of Paragraph answers when a provider is active. Read-only.

UI
- quiz-play.html review: Paragraph answers show "AI: N / P pts" with
  the AI's reasoning (escaped) and a "Review suggested" tag when it was
  unsure. Ungraded answers say "Not graded by AI — no points awarded".
- quiz-games: the Test simulator gives Paragraph questions an answer
  box and grades them server-side when AI is on, and explains the
  no-AI case. The Paragraph field is relabelled "Reference Answer
  (graded by AI)", with a matching tooltip on the + Paragraph button.
- help.js: quiz editor and review help updated; the review help now
  also shows on team reviews (reviewTeamId), which it didn't before.

Docs and tests
- OpenAPI (new test-score path, aiFeedback in the review responses,
  submit description), Postman (Scoring Simulator in the Quiz folder),
  README, UAT T27-21, T28-39 and T28-40 (md + csv).
- quiz-scoring tests cover AI grading, AI off, and skipAi; live-quiz
  tests cover AI-graded submits and aiFeedback in reviews; quiz route
  tests cover the simulator; a Playwright test covers the review page.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## [4.4.2] - 2026/12/21

- feat: AI survey generation prompt built from the live survey schema

The Manage Surveys AI help had a hand-written prompt. It asked for a
survey id that doesn't exist and left out is_anonymous and status. There
was also nothing to keep it in line with the app: the server had no
survey validator, and save and import only checked that a name and a
structure existed.

Survey schema (middleware/validation.js)
- New Joi surveySchema with a .description() on every field: name,
  intro, status, is_anonymous, and questions (id fld_…, type text_multi
  | radio | checkboxes | boolean, description, required, options only
  for radio/checkboxes, renderAs). The name/label the builder derives
  for each question are accepted but marked internal.
- As lenient as the builder: surveys with no questions yet and empty
  question text still save. Existing surveys in the DEV and demo
  databases pass.
- Enforced on POST /api/surveys, PUT /api/surveys/:id (status-only
  updates still allowed, no defaults filled in) and
  POST /api/surveys/import/all (nothing is imported if any survey
  fails).

Schema publishing
- services/form-schema-doc.js: getSurveyAuthoringSchema() and
  SURVEY_EXAMPLE (one question of each type), next to the form schema.
- New GET /api/surveys/schema (admin) returns { schema, example }.

Manage Surveys
- AI help: the prompt is built when the window opens from the live
  schema and example. It has labelled sections (role, task, a
  my_instructions slot for purpose and anonymity, process, question
  rules, output format, final check) with rules written for surveys:
  neutral single-topic questions, balanced scales, under 5 minutes, and
  no identifying questions in anonymous surveys. Adds a Copy Prompt
  button and an updated workflow.
- A rejected save shows the server's reason in the toast instead of
  "Check console for details".

Docs and tests
- OpenAPI: /api/surveys/schema, plus POST /api/surveys,
  PUT /api/surveys/{id} and POST /api/surveys/import/all, which weren't
  documented before. Postman: four new Surveys requests. Newman: GET
  survey schema.
- help.js, README, AI_FORM_GENERATION.md, CLAUDE.md; UAT T07-13 to
  T07-15 (md + csv).
- New tests/survey-validation.test.js; survey schema cases in
  form-schema-doc.test.js; surveys.test.js covers the schema endpoint
  and rejected saves and imports; a Playwright test of the survey AI
  help.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## [4.4.1] - 2026/12/21

- fix: Test Lab lists only AI providers that can run a test

The AI Evaluator Test Lab listed every provider. One without its API key
was shown greyed out ("— not configured"), and Ollama stayed selectable
without OLLAMA_BASE_URL. A typed test URL is almost always a private
address that the SSRF check blocks, so that test could never run.

- system-tools.html: the provider list is built from the server's
  provider catalog. It shows fully configured providers and those
  missing only their model (Model Name supplies it), and leaves out
  providers missing a key or OLLAMA_BASE_URL. A saved choice that is no
  longer listed falls back to the first available provider. With none
  available, the list says so and the Run button is disabled. The
  hard-coded options are replaced by a loading placeholder, and the list
  is right whichever of the saved choice or the catalog loads first.
- POST /api/system/ai-test: Ollama without OLLAMA_BASE_URL is refused
  (400) even with a test URL. A blocked test URL is still reported as
  "Invalid Ollama URL." first. A configured Ollama can still be tested
  against another public URL.
- Docs: OpenAPI and Postman ai-test descriptions, help.js Test Lab
  section, UAT T17-42 updated and new T17-50 (md + csv).
- Tests: route cases for Ollama without a server URL and for a blocked
  test URL; the Playwright AI tab test checks which providers are listed.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
- chore: ignore .generated.env
- chore: ignore every .env copy (.env.*)
- feat: Gemini Decision AI provider, chosen in System Tools → AI

## [4.4.0] - 2026/12/21

- feat: Gemini Decision AI provider, chosen in System Tools → AI

Adds Google's Gemini Decisions API as a fourth AI provider for grading
paragraph answers, alongside TypeSafe Jev, Gemini (LLM) and Ollama. The
active provider is now chosen by a superadmin in System Tools → AI
instead of in the .env. The .env keeps only each provider's connection
settings.

Providers
- New gemini-decision provider (ai-service.js): POST
  generativelanguage.googleapis.com/v1beta/decisions with
  x-goog-api-key. The question, reference and member answer are sent as
  one JSON text input; the instructions and the five grading levels are
  fixed strings, so member text can't change the question. A request
  blocked by Google's safety filter scores 0 and is flagged for review.
- Jev and Gemini Decision share the grading scale and the result logic
  (half-point rounding, closest level, confidence, review flag). Jev's
  prompt wording is unchanged.

Active provider
- New services/ai-settings.js: a provider catalog built from the .env
  (configured yes/no, missing settings, model) and the active provider,
  stored as the global preference `ai_provider`. A saved provider that
  loses its settings counts as off.
- New GET/PUT /api/system/ai-settings (superadmin). PUT refuses unknown
  or unconfigured providers, is blocked in demo mode, and logs
  "AI Provider Changed" (category System).
- Grading, the scoring simulator, /ui-config (aiEnabled) and the live
  form submission log read the active provider. The submission log
  entry now records aiProvider.

Configuration
- Per-provider settings: GEMINI_API_KEY, GEMINI_DECISION_MODEL
  (default gemini-decision-2), GEMINI_DECISION_MIN_CONFIDENCE,
  GEMINI_MODEL, JEV_API_KEY, JEV_MODEL, JEV_MIN_CONFIDENCE,
  OLLAMA_BASE_URL, OLLAMA_MODEL.
- Legacy ENABLE_AI_EVALUATION / AI_PROVIDER / AI_MODEL only set the
  initial provider until one is saved in the page, so existing installs
  keep grading after the upgrade. A leftover AI_MODEL on its own is
  ignored.
- .example.env placeholder keys (your_..._here) count as not set.
- A missing provider setting no longer stops startup: env-validator
  logs a warning and AI evaluation stays off.

UI (system-tools.html)
- New "AI Answer Evaluation" card: Off plus the four providers, with
  descriptions and Decision/Language model tags. Unconfigured providers
  are greyed out with "Must be enabled by the system administrator" and
  the missing settings listed. Save asks for confirmation. A red notice
  shows when the saved provider has lost its settings.
- Test Lab: Gemini Decision added; unconfigured providers can't be
  picked; an empty model uses the server's model. API keys now always
  come from the server (browser-sent keys are ignored).

Docs and tests
- OpenAPI, Postman and Newman (GET ai-settings), help.js, README,
  CLAUDE.md, .example.env (with a description for every legacy
  variable), setup-env options, UAT T17-41 to T17-49 (md + csv) and
  Appendix A/B.
- New tests: ai-settings, ai-settings routes, config-ai, Gemini Decision
  adapter cases, and a Playwright test of the AI tab. Updated the
  forms, forms-service, env-validator and ai-service suites.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## [4.3.3] - 2026/12/21

- feat: AI form generation prompt built from the live form schema

The AI help in Manage Forms had a hand-written prompt that no longer
matched the form schema. It asked for a form id that doesn't exist and
left out points, pass mark and pass-mark type, so Import All rejected
AI-generated files. It also gave no answer-key or marking-guide rules.

- Validator: each field in the Joi formSchema
  (middleware/validation.js) now has a .description(). The form's
  database id is marked .meta({ internal: true }) and left out of the
  schema.
- New services/form-schema-doc.js: turns the Joi rules into a JSON
  Schema (draft 2020-12), including the conditional options rule as
  if/then/else. Also holds a small valid example form that uses every
  question type.
- New GET /api/forms/schema (admin): returns { schema, example }.
- Manage Forms AI help: the prompt is built when the window opens from
  the live schema, the example and the brigade's default pass mark and
  attempts. It is organised in labelled sections (role, task, own
  instructions, process, question rules, marking guide for paragraph
  questions, output format, final check). Adds a Copy Prompt button and
  an updated workflow.
- Fix: Import into Editor now keeps the pass mark, attempts and
  member-results settings from the imported file instead of dropping
  them.
- Tests: new tests/form-schema-doc.test.js checks the schema against
  the validator, that every field has a description, and that the
  example passes and uses every question type. Route tests added in
  tests/forms.test.js, and a Playwright test opens the AI help.
- Docs: OpenAPI, Postman and Newman collections, help.js, UAT T05-21 and
  T05-22 (md + csv), README, CLAUDE.md. AI_FORM_GENERATION.md now points
  to the in-app prompt and explains how to maintain the schema
  descriptions.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## [4.3.2] - 2026/12/21

- 

## [4.3.1] - 2026/12/18

- fix: knowledge base chat button — firefighter icon, next to the help button

The chat button showed no icon: the global button padding squashed its
SVG to nothing.

- New stylised firefighter icon (helmet with front badge and brim, face),
  line style like the other app icons.
- Desktop: round teal button at the top right, just left of the floating
  ? help button, same size and colour; the chat opens below the buttons.
- Mobile: the button sits in the top banner just before the help icon;
  the chat fills the screen below the banner.
- The button stays visible and toggles the chat (shown as active while
  open). Reopening the chat after moving to another page no longer
  focuses the text box, so phones don't pop up the keyboard.
- Mobile banner help icon now centred (it inherited the global button
  margins). Service worker cache v11 (styles.css changed).
- Help, README, guide and UAT T32-01 / T32-14 updated; Playwright checks
  the position on desktop and mobile.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## [4.3.0] - 2026/12/18

- feat: External Knowledge Base assistant (admin chat over a webhook)

Admins and superadmins can ask questions about an external knowledge base
(for example a RAG workflow in n8n, or any HTTP service) from a floating
chat window on every page. Off unless EXT_KB_ENABLED=true; always off in
demo mode. Nothing is stored in OpReady.

Chat window (public/js/external-kb-chat.js)
- Round chat button at the bottom right for admin and superadmin only,
  shown only when the server reports the assistant as enabled.
- Enter to send, Shift+Enter for a new line, character counter near the
  limit, typing indicator, + for a new conversation, Esc to close.
- The conversation stays open across pages and is cleared when the tab
  closes (sessionStorage only).
- Answers are escaped, then rendered from a small Markdown subset:
  paragraphs, nested bullet and numbered lists, bold, italic, code and
  http(s) links. Sources returned by the webhook are listed under the
  answer.
- Full screen below the top banner on mobile; dark mode.

Server
- GET /api/external-kb/status and POST /api/external-kb/chat (admin).
- Webhook contract: POST { question, session_id } → { answer, sources? }
  (output or text accepted in place of answer). session_id is built on
  the server from the caller and a conversation UUID, so a user can only
  continue their own conversations.
- Header-auth key and an optional Cloudflare Access service token are
  sent from the server only. Redirects are not followed; failures map to
  clear messages (credentials rejected, busy, timed out, unexpected
  response).
- Per-user rate limit (RATE_LIMIT_EXT_KB_*, default 10 per minute) and a
  question length cap (EXT_KB_MAX_QUESTION_CHARS, default 2000).
- New settings: EXT_KB_ENABLED, EXT_KB_NAME, EXT_KB_WEBHOOK_URL,
  EXT_KB_AUTH_HEADER, EXT_KB_API_KEY, EXT_KB_CF_ACCESS_CLIENT_ID,
  EXT_KB_CF_ACCESS_CLIENT_SECRET, EXT_KB_TIMEOUT_MS. Startup warns (never
  exits) when enabled but incomplete, or when the URL is not https.
- No migration; no event-log entries (read-only). Winston logs question
  length and timing only, not the text.
- Service worker cache v10 (sidebar.js changed).

Docs and tests
- New guide external-knowledge-base.md (webhook contract, n8n example,
  publishing the webhook safely with Cloudflare Tunnel + Access,
  troubleshooting). README, help.js (Dashboard section 5), OpenAPI,
  Postman, Newman smoke (status), UAT plan T32.
- Jest tests for the route, the webhook client and the env validator;
  Playwright test for the chat window (asking, conversation id,
  persistence across pages, nested lists, HTML and javascript: links not
  rendered).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## [4.2.0] - 2026/12/18

- feat: members can see their results after passing a live form

A new per-form setting lets a member who passed a form reopen their form
link and see their results, read-only, for a limited time.

Form builder (Manage Forms)
- Member Results View: Not shown (default) / Score & own answers /
  Full review (incl. correct answers).
- Available For (hours): how long after acceptance the results stay
  visible (0 = no limit). Defaults to 48 when the view is first switched
  on. Greyed out while the view is Not shown.
- Read from the current form, not the copy taken when the form was sent,
  so a change also applies to forms already sent.

Member view (forms-view.html)
- After a pass, the success screen shows "View My Results" and the
  deadline. Reopening the link inside the window opens the results.
- The page shows score, pass mark, attempt and deadline, then the
  answers. No admin actions, contact details or "Review suggested" tags.
- "Score & own answers": the member's choices are marked right/wrong.
  Correct answers and reference text are removed on the server, so they
  never reach the browser.
- After the deadline, the link says until when the results were
  available. Rejected, unfinished and Not shown forms keep the plain
  "already submitted" message. Archiving doesn't hide the results.
- The window counts from acceptance, so an admin acceptance starts a
  new one.

Backend
- Migration 033: forms.member_results_view, forms.member_results_hours.
- New public GET /api/live-forms/result/:code (public submit rate
  limit, no login): 403 with reason not_accepted / disabled / expired.
  Logs "Form Results Viewed" (actor System, no access code).
- GET /access/:code and POST /submit/:code report resultsAvailable and
  the deadline.
- Accepted notification: {{url}} is the member's results link and
  {{results_until}} the deadline, both blank when results aren't
  available. New Results Link / Results Until chips in the Form Accepted
  templates. Without a saved template, the default message includes the
  link.

Fixes
- Turning a form's Active switch on or off wiped its intro and reset
  Max Attempts to 1. On PUT, the validator no longer fills in defaults
  for fields that weren't sent.
- Creating a form, and single and bulk form imports, ignored the pass
  mark and Max Attempts (they fell back to 70% / 3). Single-form export
  now includes these settings.

Docs and tests
- OpenAPI (accurate Form schema, new endpoint), Postman, help.js,
  README, UAT plan (T05-18..20, T06-22..26, T13-13, appendices A and B).
- Jest tests for results access and payload, the result, access, submit
  and accept routes, form settings, and validation (new
  form-validation.test.js).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## [4.1.10] - 2026/12/17

- fix: PDF header says the Submitted filter includes reviewed records

On the Live Forms page, the Status = Submitted filter also matches
Accepted and Rejected records. The PDF header still said only
"Status: Submitted", so a reader could take the Accepted and Rejected
rows in the report for a mistake.

- The header now says "Status: Submitted (incl. Accepted/Rejected)".
  The other statuses and "None" are unchanged.
- UAT T06-20 now says what the header should show (.md and .csv).

The status filter itself is unchanged.

Tested: on a scratch demo server, the label is correct for
Submitted, Accepted and no filter. The Live Forms UI smoke test passes.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## [4.1.9] - 2026/12/17

- feat: archive accepted live forms from the list, and export the list as PDF

Live Forms Management page:

- Accepted records now have an Archive icon in the Actions column
  (an Archive button on the mobile card). Before, you had to open the
  review page to archive a record. It shows only on Accepted records
  in the Active view. It uses the existing PUT /api/live-forms/:id
  call, so the event log still records "Record Archived".
- New Export PDF button in the toolbar (an icon button on mobile). It
  downloads a PDF of every record matching the current filters and
  view (Active or Archived), from all pages, in the table's sort
  order. The header shows the view, record count, filters used and
  when it was generated. The PDF is made by the existing
  POST /api/reports/pdf route. If no records match, a warning toast
  appears and no file is downloaded.
- Archive and Restore now show a "Disabled in demo mode" toast in
  demo mode. Before, the server refused them and the page showed a
  vague "Update failed".

No backend or API changes.

Docs: help panel (Live Forms), README (Live Forms workflow), UAT
plan T06-18 to T06-21 (.md and .csv).

Tested: npm run test:ui passes. Checked in the browser on a copy of
the demo database at desktop and phone width: the Archive button,
the demo guard and the PDF download all work.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## [4.1.8] - 2026/12/09

- fix: report PDF export hung on Cloud Run

On Cloud Run the instance gives Chrome only a fraction of a CPU.
Waiting for "networkidle0", together with Chrome's software GPU
process, then never finished, so every report PDF export failed with
"Navigation timeout of 30000 ms exceeded". This happened on UAT and
PROD, for all reports.

- Wait for "load": report HTML is self-contained (inline styles and
  SVG), so there is nothing to download.
- Launch Chrome with --disable-gpu.
- Always close Chrome in a finally block. A failed export used to
  leave Chrome running.
- Log export size and duration; errors now include the report title.
- Tests for the PDF route: launch options, sanitising, closing Chrome
  on failure, and launch failure.

Verified with the same image limited to 0.25 and 0.1 CPU. Before this
fix the export hung; with it, it completes.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
- fix: remove UTF-8 BOM from start.sh

## [4.1.7] - 2026/12/09

- feat: fictional AMS availability data for the demo database

Add a generator for a year of made-up AMS availability data. The demo
instance can now show the AMS tab and the three AMS reports without
any real member data.

- scripts/lib/demo-ams.js: buildDemoAmsCsv() writes a file in the real
  FENZ AMS CSV format, including the 3-line header and both clipped
  edge rows. The same seed always gives the same data. Each member has
  their own pattern of work hours, evenings, weekends, leave, standby
  and short toggles. About two callouts a week are added, each with
  Responding/Arrived responders and the Threshold Worker reset back to
  Available. No status changes fall between 02:00 and 03:00, so
  daylight-saving days stay consistent.
- scripts/generate-demo-ams.js (npm run generate-demo-ams): gives every
  enabled member without an employee number a fictional one (9 + id,
  5 digits). It then purges existing AMS data and imports the generated
  file through the normal AMS import. Options: --db, --days, --seed,
  --csv. It refuses to run against fenz.db or a file that does not
  exist.
- scripts/generate-demo-db.js: the demo database is copied from
  fenz.db, so it now always deletes the copied AMS status changes,
  imports and employee numbers. This stops real availability data and
  real employee numbers from reaching demo.db. Fictional AMS data is
  added as the last step.
- tests/demo-ams.test.js: tests that output is repeatable, that the
  CSV parses cleanly, that callouts and DST days are handled, that the
  generator refuses fenz.db, and that a full generate-and-import runs
  on a temporary database.
- scripts/scripts.md and README: document the new script and the
  changed generate-demo-db steps.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## [4.1.6] - 2026/12/09

- feat: progress spinner for AMS import and purge

Importing a large AMS availability file (e.g. a whole year) took several
seconds with no visible feedback, so the page looked frozen.

- System Tools -> AMS Availability:
  - Import shows the shared full-screen spinner (utils.js) with
    "Importing AMS report…", the file name and a live elapsed-seconds
    counter.
  - Once the server answers it switches to "Refreshing AMS data…" and
    stays until the tables have reloaded.
  - The Import button reads "Importing…" and is disabled meanwhile.
- Purge All AMS Data shows the same spinner after the PURGE
  confirmation.
- The spinner always closes, including on errors.
- UAT plan (.md and .csv): T17-21 checks the spinner.
- Playwright: a stubbed slow import checks the spinner text, file name
  and button label, and that they reset when the import finishes.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## [4.1.5] - 2026/12/09

- fix: skills PDF parser joins names split across a page break

In the 8 Dec 2026 "Skills Expiring in the Next Six Months" report, the
name "Matthew Walkinshaw" (Personal protective clothing, Jan column)
was cut by the page break: "Matthew" was the last line of page 6 and
"Walkinshaw" the first line of page 7. The parser only merged wrapped
lines within one page, so it produced two unmatched names.

Parser (services/plugins/pdf/grid-parser.js)
- A column's last line on one page and the same column's first line on
  the next page are joined when:
  - the skill and the text colour are the same, and
  - one part is a single word, or the joined name appears whole
    elsewhere in the report.
- Two full names that happen to sit either side of a page break stay
  separate.
- Each join is listed in the report warnings; any remaining one-word
  name is flagged as possibly part of a name.
- Red (#ff0000) names in the Lapsed column are expected (newer reports
  print lapsed names in red); red elsewhere still warns.

Re-parsing stored reports
- Migration 032: extraction_snapshots.parser_version (existing rows =
  1).
- pdf-report-service: PARSER_VERSION = 2, stored with each new
  snapshot. refreshCurrentSnapshot() re-parses the current snapshot
  from its stored PDF when it was read by an older parser, updates the
  records and counts, clears the extraction cache and logs "Skills
  Report Re-parsed" (System, with before/after counts).
  - Concurrent callers share one run.
  - On failure the old records are kept and the version is recorded,
    so it is not retried.
- Called before the current records are read: the pdf-report plugin's
  extract, GET /api/extraction/status and GET
  /api/extraction/name-matches. Existing environments pick up the fix
  without re-uploading the report.
- db/extraction-snapshots: parser_version in summaries,
  updateExtractionSnapshotParse(), setExtractionSnapshotParserVersion().

Docs and tests
- README, help.js (Skills Data Source), UAT plan (.md and .csv:
  T31-38, T31-39, Appendix B event).
- Jest:
  - page-break join, full names kept apart, join confirmed by a whole
    name, no join across columns, red Lapsed names;
  - refreshCurrentSnapshot: re-parsed, current, failed, concurrent;
  - DB parser_version and update.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## [4.1.4] - 2026/12/09

- feat: export/import a single member as JSON in the member dialog

Add Export and Import buttons to the Add/Edit Member dialog, following
the booking template editor pattern. Browser-only, no API change.

- Export downloads the member currently in the form as
  member_export_<name>.json: { type: "opready-member", version: 1,
  exportedAt, member }. The member fields are name, member_osm_id,
  employee_number, rank, last_name, first_name, email, mobile,
  notificationPreference and enabled. Unsaved edits are included, so
  it also works for a new member.
- Import fills the form from such a file and keeps the open member's
  id. Nothing is saved until Save: in Edit mode Save updates that
  member, in Add mode it creates a new one. The existing validation
  and event logging ("Member Created" / "Member Updated") apply.
  Files that are not an OpReady member file are refused with an error
  toast.
- Docs: help.js (Members), UAT plan (.md and .csv: T03-18, T03-19).
- Playwright: export a member, clear the form, import the file and
  check the fields; an unrelated JSON file is refused.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## [4.1.3] - 2026/12/09

- fix: AMS import keeps the longest of repeated same-second rows

AMS sometimes writes a zero-length row followed by the real row with
the same status at the same second (e.g. "Responding to brigade"
14:17:10 -> 14:17:10, then 14:17:10 -> 14:20:57). The parser treated
the second row as a duplicate and skipped it. On the Jan-Nov 2026
data, 17 real rows were lost this way, leaving gaps of a few minutes
of incident time.

## [4.1.2] - 2026/12/09

- feat: AMS report PDF names, data range note, "data loaded from" date

PDF file names
- Reports can define pdfFileName(params). The Reports page builds the
  PDF download name from the parameter values the report was last run
  with, so editing a field afterwards does not change the name.
- AMS reports use name, date range, grouping and order, e.g.
  AMS-Availability_2026-01-01_to_2026-11-30_monthly_by-availability.pdf
  AMS-Crew-Cover_2026-01-01_to_2026-11-30_weekly_min-crew-8.pdf
  AMS-Turnouts_2026-09-01_to_2026-11-30_by-turnouts.pdf
- Other reports keep Report-<key>.pdf. Characters not allowed in file
  names are replaced.

AMS data range in report descriptions
- Reports can define describeData(uiConfig), which returns HTML shown
  under the description when the report is selected.
- The AMS reports show "AMS data stored: <first> – <last>" from the
  imported report periods, list any gaps between imports, or say
  "none yet".

System Tools -> AMS Availability
- "Data loaded from" is now shown next to "Data loaded up to", above
  the upload box and in Stored Data.
- "From" is the start of the earliest imported file, not the earliest
  status (which can start long before it).

Docs and tests
- help.js, CLAUDE.md (new report registry hooks), UAT plan (.md and
  .csv: T11-18, T11-23, T17-37).
- Playwright: checks the PDF file names, the data range note (with a
  gap) and the from/up to dates, using stubbed data.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## [4.1.1] - 2026/12/09

- feat: AMS availability reports (duty time only) + import start-time fix

Add three AMS Availability reports to the Reports page. They count
brigade duty time only: weekdays 17:30-06:30, weekends and public
holidays. Fix how the AMS import works out start times.

Import fix (services/ams-parser.js, services/db/ams.js)
- ProfileUpdatedDate is an edit time, not the status start. Only a
  member's first row (cut at the report start) now uses it; every
  other row starts at FromDate. Using it for every row caused
  overlapping statuses and rows skipped as duplicates.
- A cut first row is matched to the stored status that covers the
  report start, so overlapping uploads still don't duplicate.
- "Active on appliance" (and any status with reason "On incident")
  now counts as an incident status.
- Data imported before this fix should be purged and re-imported.

Duty time and public holidays
- services/ams-duty.js: per-day duty schedule in the brigade timezone
  (handles daylight saving). Weekday duty is 00:00-06:30 and
  17:30-24:00; weekends and holidays are on duty all day.
- services/nz-holidays.js: NZ public holidays under the Holidays Act,
  moved to the next weekday when they fall on a weekend. Matariki
  uses the confirmed dates up to 2035. Optional regional anniversary
  day.
- GET/PUT /api/ams/settings: holiday region (PUT is superadmin only,
  blocked in demo mode; event "AMS Settings Updated").
- GET /api/ams/holidays: observed holidays for a year.

Reports (services/ams-report-service.js, /api/reports/data/ams-*)
- ams-availability: % of duty time available per member, by month or
  week, ordered by name or most available, with hours per status.
  Incident time counts as available; Standby is separate.
- ams-crew-cover: members available at the same time - average crew,
  share of duty time at or above a minimum crew, distribution, a day
  x hour heatmap, and the longest stretches below the minimum.
- ams-turnouts: callouts during duty time worked out from incident
  statuses (less than 10 min apart = one callout), turnouts, share of
  callouts and time from responding to arriving per member.
- Common rules for all three:
  - Only time inside imported report periods counts as data; the
    rest is shown as no data.
  - Statuses shorter than 60 s are ignored.
  - Every report takes a from/to date range (at most 3 years).
- Front end: public/reports/ams-common.js plus three registry modules.
  Each report states the duty rule in its description and header.
  Charts are inline SVG so they survive the PDF export; the palette
  was checked for colour-blind safety.
- reports-controller.js: parameters can now be dropdowns or date
  pickers, defaults can be functions, and server error messages are
  shown.

System Tools -> AMS Availability
- "Data loaded up to" date with a hint to start the next AMS download
  from there; latest status change in Stored Data.
- New "Duty Time & Public Holidays" card: duty rule, regional
  anniversary day setting, holiday list per year.

Docs and tests
- OpenAPI spec, both Postman collections (smoke: read-only GETs),
  help.js, README, CLAUDE.md (AMS category, report parameter types,
  inline-SVG charts), UAT plan (.md and .csv: T11-18..25,
  T17-37..40).
- Jest: holidays and duty schedule, report calculations on a
  hand-checked two-day dataset, route tests for reports, settings and
  holidays, regression tests for the start-time fix.
- Playwright: smoke test that runs the three AMS reports.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## [4.1.0] - 2026/12/09

- feat: AMS availability import (phase 1) and member employee numbers

Import the FENZ AMS "Availability Detail Report" CSV and store the
brigade's availability history for upcoming AMS Availability reports.

Database (migration 031)
- members.employee_number: FENZ employee number, unique when set.
- ams_imports: one row per uploaded file (brigade, report period,
  counts, warnings, SHA-256).
- ams_status_events: one row per status change, unique on
  (employee_number, started_at, status).

Import (services/ams-parser.js, services/ams-service.js, db/ams.js)
- Parses the AMS CSV, including the "Brigade / Start Date / End Date"
  lines above the header.
- AMS cuts each member's first and last status at the report period.
  The real start time is taken from ProfileUpdatedDate, and the last
  status is marked open.
- Converts NZ local times to UTC using APP_TIMEZONE, so daylight
  saving is handled.
- Overlapping uploads are merged without duplicates:
  - new changes are inserted;
  - open statuses are closed or extended by a later file;
  - an end time that differs from the stored one is reported as a
    conflict and the stored value is kept.
- Re-uploading the same file is detected by hash and changes nothing.
- Files for another brigade, and files that are not AMS reports, are
  refused.
- People are linked to members by employee number. A missing number
  is saved automatically when the AMS name matches exactly one
  member; anyone else is reported as not linked.
- Status groups: available, unavailable, standby, incident, other.
  Threshold Worker resets are flagged as system changes.

API (routes/api/ams.js)
- POST /api/ams/import and DELETE /api/ams/data: superadmin only,
  blocked in demo mode.
- GET /api/ams/summary, /imports, /people, /events: admin.
- Event log category AMS: "AMS Report Imported", "AMS Data Purged".
- Member category: "Employee Number Linked" (actor System).

UI
- New System Tools tab "AMS Availability": upload with result
  summary, stored data and covered periods, import history, people
  and their member links, status changes with filters, and purge
  (type PURGE to confirm).
- Members page: FENZ Employee Number field, employee_number column
  in CSV import/export, error message when a number is already used.

Members API
- Validates employee_number and returns 409 when the number is
  already used by another member.

Docs and tests
- OpenAPI spec, both Postman collections (smoke: read-only GETs),
  help.js, README, UAT plan (.md and .csv: T03-14..17, T17-20..36),
  CLAUDE.md event categories.
- Jest: parser, DB/import integration, API routes, member
  employee-number cases.
- Playwright: smoke test that opens the AMS tab.
- Test files in tests/fixtures/ams/ use fictional people only.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
- chore: read credentials from shared ../keys folder

## [4.0.2] - 2026/10/08

- feat: implement skill sorting functionality in dashboard and update help documentation

## [4.0.1] - 2026/10/07

- feat: add import/export functionality for booking templates and update About window to show skill data source

## [4.0.0] - 2026/10/07

- new version
- feat(setup-env): enhance Save As functionality for .env file generation
- Remove @napi-rs/canvas dependency from Dockerfile and implement AffineDOMMatrix for PDF text processing without rendering
- Handle PDF library loading errors gracefully and update tests for error reporting
- Phase 4: Implement month-only due dates and compliance reporting for six-month skills report
- Phase 3: implement member name matching for PDF report extraction
- Phase 2: Add integration tests for extraction snapshots and API routes
- Phase 1: Add comprehensive tests for pdf-report ETL plugin functionality
- upd
- feat(bookings): implement configurable maximum bookings per member
- STEP 7: add booking invitations templates and public access controls
- Step 6: add public booking page and related functionality
- STEP 5:Add live bookings functionality with event listing and filtering
- STEP 4: add bookings management functionality with template creation, editing, and publishing features
- STEP 3: add public live bookings API with booking management
- feat(bookings): add database layer and admin API for booking events

## [3.14.0] - 2026/09/30

- feat: Implement AI evaluation for scoring simulator and enhance feedback

- Added support for AI evaluation in the scoring simulator, allowing paragraph answers to be graded by AI when enabled.
- Updated UI to reflect AI evaluation capabilities, including tooltips for buttons and additional information in help sections.
- Enhanced feedback display for AI evaluations, indicating when manual review is suggested due to low confidence scores.
- Introduced TypeSafe Jev as a new AI provider, including necessary configurations and validations.
- Updated API documentation to include new endpoints and response structures for AI evaluations.
- Implemented tests for the new AI evaluation features, ensuring proper functionality and error handling.
- chore: add .vscode directory to .gitignore
- chore: remove VSCode configuration files for action buttons and tasks
- feat: add VSCode configuration files for action buttons and tasks

## [3.13.9] - 2026/09/18

- Add Penetration Test Report (Pass 4) for OpReady application

This commit introduces a comprehensive security assessment report detailing findings from the fourth penetration test of the OpReady application. The report includes an executive summary, scope and methodology, re-verification of previous findings, and a detailed account of new vulnerabilities identified during the assessment. Key highlights include the remediation status of prior findings, the discovery of new high-severity issues, and recommendations for immediate fixes to enhance application security.

## [3.13.8] - 2026/09/18

- feat: implement chunked restore functionality for large backups

- Added support for chunked uploads of backup files exceeding 32MB limit.
- Introduced new endpoints: /api/system/restore/chunk and /api/system/restore/finalize.
- Updated existing restore logic to handle .sql and .zip files, including Knowledge Base documents.
- Enhanced rate limiting for chunk uploads.
- Updated frontend to manage chunked uploads automatically.
- Improved documentation and help content regarding backup restoration.
- Added tests for chunked restore functionality.

## [3.13.7] - 2026/09/18

- feat: chunked upload for large full-backup restores — Cloud Run enforces a hard ~32MB request-body limit at the platform layer, which a full backup with a healthy Knowledge Base easily exceeds. The Backup & Restore UI now automatically splits large `.zip` files into chunks (`POST /api/system/restore/chunk`) and reassembles them server-side (`POST /api/system/restore/finalize`) before running the normal restore. Small files and direct API callers are unaffected.

## [3.13.6] - 2026/09/18

- feat: enhance full backup restore functionality with Knowledge Base document reconciliation for S3/GCS storage

## [3.13.5] - 2026/09/18

- fix: full backup restore now reconciles Knowledge Base documents when restoring into S3/GCS storage too, not just local — every bundled file is uploaded into this environment's own bucket and its record repointed, regardless of the source backup's storage type or bucket
- fix: `replaceFile()` in `services/knowledgebase-storage.js` referenced an undefined `gcsParts()` function in its GCS branch, breaking the "replace document file" admin feature for any GCS-backed environment

## [3.13.4] - 2026/09/17

- feat: implement full backup restore with knowledge base storage reconciliation

## [3.13.3] - 2026/09/17

- feat: add HTML sanitizer for rich text fields

- Implemented a new service for sanitizing TinyMCE-authored rich text to prevent XSS vulnerabilities.
- Added `sanitizeRichText` function to clean HTML input by stripping out dangerous tags and attributes.
- Introduced `sanitizeQuestionStructure` function to sanitize the `description` field of questions in forms/surveys.
- Created unit tests for both sanitization functions to ensure proper functionality and security.
- Added a migration to introduce a `resolver_token` column in the `knowledgebase_documents` table to enhance security.
- Developed a script to sanitize production database copies for testing environments, ensuring no real user data is exposed.

## [3.13.2] - 2026/09/16

- feat: add support for linking Knowledge Base documents to skills as refresher material

- Updated UAT testing plan to include new test cases for linking and unlinking Knowledge Base documents.
- Modified API to accept `kb_document_id` for skills, allowing optional linking to refresher materials.
- Enhanced validation to ensure proper handling of `kb_document_id`.
- Updated mailer service to include refresher material links in notifications for expiring skills.
- Added UI components for selecting and displaying linked Knowledge Base documents in the skills management interface.
- Implemented database migration to add `kb_document_id` column to the skills table.
- Created tests to verify the functionality of the new refresher material feature in member notifications and skills management.
- feat(guide-builder): implement PDF generation for Quiz Games guide
- feat: Add PDF rendering and quiz capture functionality for guide builder

## [3.13.1] - 2026/09/16

- feat: add example quiz games seeding to demo database script
- feat: enhance live quiz session management with email notification options
- feat: update cache version to v6 for service worker
- feat: add quiz performance report and host disconnection handling
- feat: implement live quiz rate limiting and enhance quiz functionality
- feat: Implement live-hosted timed quiz functionality (Phase 4)
- feat: Implement team session management for both score-based and timed quizzes

## [3.13.0] - 2026/09/16

- feat: enhance live quiz session management with email notification options
- feat: update cache version to v6 for service worker
- feat: add quiz performance report and host disconnection handling
- feat: implement live quiz rate limiting and enhance quiz functionality
- feat: Implement live-hosted timed quiz functionality (Phase 4)
- feat: Implement team session management for both score-based and timed quizzes

## [3.13.0-alpha.1] - 2026/09/14

- feat: add live quiz functionality with player submission and scoring

- Implemented the quiz play HTML interface for users to participate in quizzes.
- Created API routes for managing quiz sessions, including creation, player invitations, and score submissions.
- Developed scoring logic for quizzes, handling various question types and calculating scores based on user responses.
- Added unit tests for the live quiz API endpoints to ensure functionality and reliability.
- Included manual UI tests for mobile player views, ensuring proper rendering and interaction.
- feat: add quiz games management and preview functionality
- feat: add Water Dragon Ejector Pump questionnaire with detailed questions and options

## [3.12.1] - 2026/09/11

- feat: enhance Knowledge Base link picker with category filtering and improved UI

## [3.12.0] - 2026/09/11

- refactor: update Litestream configuration and session handling logic
- Implement code changes to enhance functionality and improve performance

## [3.11.1] - 2026/09/11

- release
- fix: filter Live Forms member dropdown to active members; drop redundant proxy-init event log

## [3.11.0] - 2026/09/11

- Refactor document upload and handling: 
- Updated API documentation and request handling to support additional file types (TXT, Markdown, PNG, JPG, BMP).
- Enhanced front-end file upload interface with category tabs for better user experience.
- Improved file validation to ensure correct content type matches declared types.
- Added support for inline viewing of text and image files in the knowledge base.
- Implemented expiry handling for documents, ensuring expired documents are not accessible.
- Updated tests to cover new file types and expiry scenarios.
- more gitignore
- more gitignore
- gitignore

## [3.10.6] - 2026/06/12

- fix: update Content Security Policy to allow images from Google Cloud Storage

## [3.10.5] - 2026/06/12

- feat(release): implement release notes modal with markdown rendering and caching
- refactor: remove unused backfill and generate UAT ETL fields scripts
- feat(release): enhance release notes generation with structured markdown and conventional commit grouping

## [3.10.4] - 2026/06/12

- feat(release): improve commit range determination by querying GitHub releases
- fix(release): correct commit range reference for tag handling

## [3.10.3] - 2026/06/12

- feat(release): enhance release script to display commit range and improve release notes handling
- feat(release): add commit range determination and auto-generate release notes
- feat(release): update release notes handling to include full commit messages
- feat(release): enhance tag creation logic and update documentation for existing tags

## [3.10.2] - 2026/06/12

- feat: update .example.env and documentation for variable declaration conventions

## [3.10.1] - 2026/06/11

- feat: enhance environment configuration options and documentation for APP_MODE

## [3.10.0] - 2026/06/11

- feat(ai-service): refactor prompt structure to enhance security against injection attacks
feat(api-keys): implement HMAC-SHA256 for API key hashing to improve security
fix(backup): update allowed SQL statement prefixes to enhance security
fix(users): use constant-time comparison for password verification to prevent timing attacks
fix(env-validator): enforce secure cookie settings in production environment
feat(mailer): sanitize email header values to prevent SMTP header injection
fix(html-scraper): enforce TLS certificate validation for secure connections
test(auth): add tests for login attempts and account blocking logic
test(knowledgebase): validate file content type during document upload
test(members): clamp pagination limits in API requests
test(reports): enforce limits on days parameter in report requests
test(skills): validate URL schemes in skill creation
test(ui): skip mutations in demo mode for various UI tests
feat(remote-backup): implement path traversal guards for backup location validation
- feat: Implement SSRF protection and URL validation
- Add URL validation utility to prevent SSRF vulnerabilities

## [3.9.1] - 2026/06/11

- feat: add parent commit ID to configuration and update about modal
- Implement code changes to enhance functionality and improve performance
- chore: update version metadata
- feat: add loading spinner during template save process
- feat: add geo-location support for API calls
- Update cloudflared-tunnel.md
- Update cloudflared-tunnel.md

