# Generating Forms with AI

OpReady can turn an operational document (an OI, manual or procedure) into a skill verification form with the help of any AI chat assistant (Gemini, ChatGPT, Claude, …).

The prompt is **not** kept in this file. It is built inside the app, so it always matches the running version:

- The **JSON Schema** in the prompt is generated at runtime from the server's form validation rules (`middleware/validation.js` → `services/form-schema-doc.js` → `GET /api/forms/schema`). Each field's explanation comes from the `.description()` text on the Joi rule.
- The **example form** in the prompt is checked against the same rules by `tests/form-schema-doc.test.js`, so it can't go stale.
- The **pass mark, pass mark type and attempts** default to the brigade settings (`DEFAULT_MIN_SCORE`, `DEFAULT_MIN_SCORE_TYPE`, `DEFAULT_MAX_TRIES`).

## Workflow

1. Open **Manage Forms** and click the purple **AI** button.
2. Click **Copy Prompt**. Paste it into an AI chat and attach the source document. Optionally replace the line inside `<my_instructions>` with your own requirements (number of questions, sections to focus on, a different pass mark).
3. Save the AI's reply as a `.json` file.
4. In Manage Forms click **+**, then **Import into Editor** and choose the file.
5. Check every question and answer key against the source, use **Test** to try the scoring, then **Save**. The form is imported as a draft (disabled). Enable it once it has been reviewed.

## Using the schema directly

AI tools with a structured-output (JSON Schema) mode can be given the schema itself, which guarantees well-formed output:

```
GET /api/forms/schema      (admin session or X-API-Key with admin role)
→ { "schema": { …JSON Schema… }, "example": { …valid form… } }
```

## Surveys

Manage Surveys has the same assistant behind its purple **AI** button. Its prompt embeds the survey schema (`surveySchema` in `middleware/validation.js` → `GET /api/surveys/schema`) and `SURVEY_EXAMPLE` from `services/form-schema-doc.js`. Surveys aren't scored, so there are no points or answer keys. The same schema now validates survey saves and Import All. Replace the `<my_instructions>` line with what the survey is about, who answers it and whether it is anonymous.

## Changing the form schema

When you add or change a rule in `formSchema` (`middleware/validation.js`):

- Give every new field a `.description()`: it becomes the field's explanation in the AI prompt. `tests/form-schema-doc.test.js` fails if a published field has none.
- Mark fields that authors must not set with `.meta({ internal: true })` to leave them out of the schema.
- If you add a question type, add it to `FORM_EXAMPLE` in `services/form-schema-doc.js`. The test checks that the example covers every type.
- The prompt's writing guidance (question rules, rubric style) lives in `buildAiPrompt()` in `public/js/forms-manage.js`.
- The same rules apply to `surveySchema` / `SURVEY_EXAMPLE`; the survey prompt's guidance is in `buildAiPrompt()` in `public/js/surveys-manage.js`.
