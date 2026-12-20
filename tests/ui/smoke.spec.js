const { test, expect } = require('@playwright/test');

// forms-view and surveys-view are included without an ID — the page shell should load without JS errors
const AUTH_PAGES = [
  { url: '/members.html',           name: 'Members' },
  { url: '/skills.html',            name: 'Skills' },
  { url: '/forms-manage.html',      name: 'Forms Manage' },
  { url: '/live-forms.html',        name: 'Live Forms' },
  { url: '/forms-view.html',        name: 'Forms View (no ID)' },
  { url: '/live-surveys.html',      name: 'Live Surveys' },
  { url: '/surveys-manage.html',    name: 'Surveys Manage' },
  { url: '/surveys-results.html',   name: 'Surveys Results' },
  { url: '/surveys-tracking.html',  name: 'Surveys Tracking' },
  { url: '/surveys-view.html',      name: 'Surveys View (no ID)' },
  { url: '/reports.html',           name: 'Reports' },
  { url: '/statistics.html',        name: 'Statistics' },
  { url: '/training-planner.html',  name: 'Training Planner' },
  { url: '/event-log.html',         name: 'Event Log' },
  { url: '/templates.html',         name: 'Templates' },
  { url: '/third-parties.html',     name: 'Third Parties' },
  { url: '/users.html',             name: 'Users' },
  { url: '/api-management.html',     name: 'API Management' },
  { url: '/system-tools.html',      name: 'System Tools' },
  { url: '/backup-restore.html',    name: 'Backup & Restore' },
  { url: '/profile.html',           name: 'Profile' },
  { url: '/knowledgebase.html',     name: 'Knowledge Base' },
  { url: '/quiz-games.html',        name: 'Quiz Games' },
  { url: '/quiz-preview.html',      name: 'Quiz Preview (no ID)' },
  { url: '/live-quiz.html',         name: 'Live Quiz' },
  { url: '/quiz-play.html',         name: 'Quiz Play (no code)' },
  { url: '/quiz-host.html',         name: 'Quiz Host (no session)' },
  { url: '/quiz-leaderboard.html',  name: 'Quiz Leaderboard (no session)' },
  { url: '/bookings-manage.html',   name: 'Bookings Manage' },
  { url: '/live-bookings.html',     name: 'Live Bookings' },
  { url: '/bookings-dashboard.html', name: 'Bookings Dashboard (no ID)' },
  { url: '/data-source.html',       name: 'Skills Data Source' },
];

function attachErrorListeners(page) {
  const errors = [];
  page.on('pageerror', err => errors.push(`[uncaught] ${err.message}`));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(`[console.error] ${msg.text()}`);
  });
  return errors;
}

// Socket.IO polling keeps the network active indefinitely, so a networkidle timeout here is expected
async function loadPage(page, url) {
  await page.goto(url);
  try {
    await page.waitForLoadState('networkidle', { timeout: 3000 });
  } catch {
    // Expected on pages with persistent Socket.IO connections
  }
}

test.describe('Smoke — authenticated pages', () => {
  for (const { url, name } of AUTH_PAGES) {
    test(`${name} loads without JS errors`, async ({ page }) => {
      const errors = attachErrorListeners(page);

      await loadPage(page, url);

      expect(page.url(), 'Page redirected to login — session may have expired').not.toContain('/login.html');
      expect(errors, `JS errors on ${name}:\n${errors.join('\n')}`).toEqual([]);
    });
  }

  // The AMS tab initialises lazily on first open, so the page-load check above does not run its code.
  test('System Tools — AMS Availability tab opens without JS errors', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await loadPage(page, '/system-tools.html');
    await page.click('.st-tab-btn[data-tab="ams"]');
    await expect(page.locator('#st-tab-ams')).toBeVisible();
    await expect(page.locator('#amsSummary')).not.toContainText('Loading', { timeout: 5000 });
    await expect(page.locator('#amsImportBtn')).toBeDisabled();
    expect(errors, `JS errors on the AMS tab:\n${errors.join('\n')}`).toEqual([]);
  });

  test('Members — export a member to JSON and import it back into the dialog', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await loadPage(page, '/members.html');
    await page.evaluate(() => openModal());
    await page.fill('#name', 'QFF Kenobi, O');
    await page.fill('#first_name', 'Obi-Wan');
    await page.fill('#last_name', 'Kenobi');
    await page.fill('#employee_number', '900077');
    await page.check('#prefWa');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.click('.member-io-bar button[onclick="exportMemberJson()"]'),
    ]);
    expect(download.suggestedFilename()).toBe('member_export_qff_kenobi_o.json');
    const file = await download.path();
    const json = JSON.parse(require('fs').readFileSync(file, 'utf8'));
    expect(json).toMatchObject({ type: 'opready-member', version: 1, member: {
      name: 'QFF Kenobi, O', first_name: 'Obi-Wan', employee_number: '900077', notificationPreference: 'email,whatsapp', enabled: true,
    } });

    await page.evaluate(() => openModal());                       // empty form
    await expect(page.locator('#name')).toHaveValue('');
    await page.setInputFiles('#memberJsonInput', file);
    await expect(page.locator('#name')).toHaveValue('QFF Kenobi, O');
    await expect(page.locator('#employee_number')).toHaveValue('900077');
    await expect(page.locator('#prefWa')).toBeChecked();

    await page.setInputFiles('#memberJsonInput', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"foo":1}') });
    await expect(page.locator('#toast-container, .toast').last()).toContainText('Import failed');
    expect(errors, `JS errors on Members:\n${errors.join('\n')}`).toEqual([]);
  });

  // The assistant is always off in demo mode, so the status and chat APIs are faked here.
  test('External Knowledge Base — chat window asks, renders safely and keeps the conversation', async ({ page }) => {
    const errors = attachErrorListeners(page);
    const asked = [];
    await page.route('**/api/external-kb/status', (route) => route.fulfill({ json: { enabled: true, name: 'Test KB', maxQuestionChars: 2000 } }));
    await page.route('**/api/external-kb/chat', (route) => {
      const body = route.request().postDataJSON();
      asked.push(body);
      route.fulfill({ json: {
        answer: 'You need:\n* **Chaps**\n* Helmet <img src=x onerror="window.__xss=1">\n    * with earmuffs\n    * and visor\n* Gloves',
        sources: [{ title: 'Chainsaw.pdf', url: 'javascript:alert(1)' }],
        conversationId: body.conversationId,
      } });
    });

    await loadPage(page, '/members.html');
    const fab = page.locator('#extKbFab');
    await expect(fab).toBeVisible();
    await expect(fab).toHaveAttribute('title', 'Ask the Test KB');
    const helpBox = await page.locator('#globalHelpBtn').boundingBox();
    const fabBox = await fab.boundingBox();
    expect(fabBox.x + fabBox.width).toBeLessThanOrEqual(helpBox.x);     // just left of the help button
    expect(helpBox.x - (fabBox.x + fabBox.width)).toBeLessThanOrEqual(10);
    expect(Math.abs(fabBox.y - helpBox.y)).toBeLessThanOrEqual(1);
    expect(fabBox.width).toBeGreaterThan(40);                           // not squashed by the global button padding
    await fab.click();
    await expect(page.locator('#extKbPanel')).toBeVisible();
    await expect(fab).toHaveClass(/active/);

    await page.fill('#extKbInput', 'What PPE?');
    await page.press('#extKbInput', 'Enter');
    const bot = page.locator('#extKbPanel .extkb-bot').first();
    await expect(bot.locator('li strong')).toHaveText('Chaps');
    await expect(bot.locator(':scope > ul > li')).toHaveCount(3);              // nested items stay inside "Helmet"
    await expect(bot.locator('li li')).toHaveText(['with earmuffs', 'and visor']);
    await expect(bot).toContainText('<img src=x');                 // shown as text, not rendered
    await expect(bot.locator('img')).toHaveCount(0);
    await expect(bot.locator('.extkb-sources a')).toHaveCount(0);  // javascript: URL is not a link
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();

    await page.fill('#extKbInput', 'And gloves?');
    await page.click('#extKbSend');
    await expect(page.locator('#extKbPanel .extkb-bot')).toHaveCount(2);
    expect(asked).toHaveLength(2);
    expect(asked[0].conversationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(asked[1].conversationId).toBe(asked[0].conversationId);

    await loadPage(page, '/skills.html');                           // conversation survives navigation
    await expect(page.locator('#extKbPanel')).toBeVisible();
    await expect(page.locator('#extKbPanel .extkb-user')).toHaveCount(2);

    await page.click('#extKbNew');
    await page.click('#btnConfirmYes');
    await expect(page.locator('#extKbPanel .extkb-msg')).toHaveCount(0);
    await page.click('#extKbClose');
    await expect(page.locator('#extKbPanel')).toBeHidden();
    await expect(fab).toBeVisible();
    expect(errors, `JS errors in the knowledge base chat:\n${errors.join('\n')}`).toEqual([]);
  });

  test('External Knowledge Base — mobile: chat button sits in the top banner before help', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await page.setViewportSize({ width: 375, height: 740 });
    await page.route('**/api/external-kb/status', (route) => route.fulfill({ json: { enabled: true, name: 'Test KB', maxQuestionChars: 2000 } }));
    await loadPage(page, '/members.html');
    const btn = page.locator('#mobilePageBanner #extKbBannerBtn');
    await expect(btn).toBeVisible();
    await expect(page.locator('#extKbFab')).toBeHidden();
    const [chat, help] = [await btn.boundingBox(), await page.locator('#mobileBannerHelp').boundingBox()];
    expect(chat.x + chat.width).toBeLessThanOrEqual(help.x + 1);        // just before the help icon
    expect(Math.abs(chat.y - help.y)).toBeLessThanOrEqual(1);           // same line
    await btn.click();
    const panel = page.locator('#extKbPanel');
    await expect(panel).toBeVisible();
    expect((await panel.boundingBox()).y).toBeGreaterThanOrEqual(56);   // below the banner
    await btn.click();
    await expect(panel).toBeHidden();
    expect(errors, `JS errors in the mobile knowledge base chat:\n${errors.join('\n')}`).toEqual([]);
  });

  test('Forms Manage — AI help builds the prompt from the live form schema', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await loadPage(page, '/forms-manage.html');
    await page.click('button[title="Generate a form from a document with AI"]');
    const prompt = page.locator('#aiPromptBlock');
    await expect(prompt).toContainText('<json_schema>');
    await expect(prompt).toContainText('"^fld_[a-z0-9]+$"');   // pattern taken from the server's validator
    await expect(prompt).toContainText('"checkboxes"');
    await expect(prompt).toContainText('<example>');
    await expect(page.locator('#btnCopyAiPrompt')).toBeEnabled();
    expect(errors, `JS errors in the AI form generation help:\n${errors.join('\n')}`).toEqual([]);
  });

  test('Surveys Manage — AI help builds the prompt from the live survey schema', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await loadPage(page, '/surveys-manage.html');
    await page.click('button[title="Generate a survey with AI"]');
    const prompt = page.locator('#aiPromptBlock');
    await expect(prompt).toContainText('<json_schema>');
    await expect(prompt).toContainText('"OpReady member survey"');   // title of the server-generated schema
    await expect(prompt).toContainText('"is_anonymous"');
    await expect(prompt).toContainText('<my_instructions>');
    await expect(prompt).not.toContainText('correctAnswer');         // surveys are not scored
    await expect(page.locator('#btnCopyAiPrompt')).toBeEnabled();
    expect(errors, `JS errors in the AI survey generation help:\n${errors.join('\n')}`).toEqual([]);
  });

  test('Quiz review — Paragraph answers show the AI score and reasoning', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await page.route('**/api/live-quiz/players/7/review', (route) => route.fulfill({ json: {
      sessionName: 'Pump Ops', member: 'Alice', achievedScore: 2.5, maxScore: 5, submittedAt: '2026-12-21 09:00:00',
      questions: [
        { id: 'fld_r', type: 'radio', description: 'Pick A', options: ['A', 'B'], correctAnswer: 'A', points: 1 },
        { id: 'fld_p', type: 'text_multi', description: 'Explain', correctAnswer: 'Ref', points: 2 },
        { id: 'fld_q', type: 'text_multi', description: 'Explain more', correctAnswer: 'Ref', points: 2 },
      ],
      answers: { fld_r: 'A', fld_p: 'Keep 8 m back', fld_q: 'Not sure' },
      aiFeedback: { fld_p: { score: 1.5, reason: 'Closest match: "<b>Mostly correct</b>"', reviewSuggested: true } },
    } }));
    await loadPage(page, '/quiz-play.html?reviewId=7');
    const graded = page.locator('.question-card', { hasText: 'Keep 8 m back' });
    await expect(graded).toContainText('AI: 1.5 / 2 pts');
    await expect(graded).toContainText('Closest match: "<b>Mostly correct</b>"'); // provider text shown escaped, not as HTML
    await expect(graded.locator('.ai-review-tag')).toHaveText('Review suggested');
    await expect(page.locator('.question-card', { hasText: 'Not sure' })).toContainText('Not graded by AI');
    expect(errors, `JS errors on the quiz review page:\n${errors.join('\n')}`).toEqual([]);
  });

  test('System Tools — AI tab: unconfigured providers are disabled, configured ones can be chosen', async ({ page }) => {
    const errors = attachErrorListeners(page);
    // The smoke server runs in demo mode (saving disabled) — pretend production for this page only.
    await page.route('**/ui-config', async (route) => {
      const res = await route.fetch();
      route.fulfill({ response: res, json: { ...(await res.json()), appMode: 'production' } });
    });
    await page.route('**/api/system/ai-settings', (route) => route.fulfill({ json: {
      activeProvider: 'none', selectedProvider: 'none',
      providers: [
        { id: 'gemini-decision', label: 'Google Gemini Decision', kind: 'decision', description: 'Decision model.', model: 'gemini-decision-2', configured: true, missing: [] },
        { id: 'jev', label: 'TypeSafe Jev', kind: 'decision', description: 'Decision model.', model: 'jev-latest', configured: false, missing: ['JEV_API_KEY'] },
        { id: 'gemini', label: 'Google Gemini (LLM)', kind: 'llm', description: 'LLM.', model: null, configured: false, missing: ['GEMINI_MODEL'] },
        { id: 'ollama', label: 'Ollama (self-hosted LLM)', kind: 'llm', description: 'LLM.', model: null, configured: false, missing: ['OLLAMA_BASE_URL', 'OLLAMA_MODEL'] },
      ],
    } }));
    await loadPage(page, '/system-tools.html');
    await page.click('.st-tab-btn[data-tab="ai"]');

    const jev = page.locator('.ai-provider', { hasText: 'TypeSafe Jev' });
    await expect(jev).toContainText('Must be enabled by the system administrator');
    await expect(jev).toContainText('JEV_API_KEY');
    await expect(jev.locator('input[type="radio"]')).toBeDisabled();
    await expect(page.locator('.ai-provider', { hasText: 'Off' })).toContainText('Active');

    const save = page.locator('#btnSaveAiProvider');
    await expect(save).toBeDisabled();
    await page.locator('.ai-provider', { hasText: 'Google Gemini Decision' }).locator('input[type="radio"]').check();
    await expect(save).toBeEnabled();

    // Test Lab lists only providers a test can run: configured, or missing only the model
    const labOptions = page.locator('#testAiProvider option');
    await expect(labOptions).toHaveCount(2);
    await expect(page.locator('#testAiProvider option[value="gemini-decision"]')).toHaveCount(1);
    await expect(page.locator('#testAiProvider option[value="gemini"]')).toHaveCount(1); // missing only GEMINI_MODEL
    await expect(page.locator('#testAiProvider option[value="jev"]')).toHaveCount(0);    // missing JEV_API_KEY
    await expect(page.locator('#testAiProvider option[value="ollama"]')).toHaveCount(0); // missing OLLAMA_BASE_URL
    expect(errors, `JS errors on the AI tab:\n${errors.join('\n')}`).toEqual([]);
  });

  test('System Tools — AMS tab shows the data loaded from / up to dates', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await page.route('**/api/ams/summary', (route) => route.fulfill({ json: {
      brigade: 'Testville', eventCount: 10, personCount: 2, linkedCount: 2, importCount: 1,
      lastImportAt: '2026-12-01 09:00:00', firstStart: '2025-10-13T09:49:27Z', lastEnd: '2026-11-30T10:59:00Z',
      latestDataEnd: '2026-11-30T10:59:00Z', lastChangeAt: '2026-11-30T09:00:00Z',
      coverage: [{ start: '2025-12-31T11:00:00Z', end: '2026-11-30T10:59:00Z' }],
    } }));
    await loadPage(page, '/system-tools.html');
    await page.click('.st-tab-btn[data-tab="ams"]');
    await expect(page.locator('#amsNextDownload')).toContainText('loaded from 1 Jan 2026');
    await expect(page.locator('#amsNextDownload')).toContainText('up to 30 Nov 2026');
    await expect(page.locator('#amsSummary')).toContainText('Data loaded from');
    expect(errors, `JS errors on the AMS tab:\n${errors.join('\n')}`).toEqual([]);
  });

  test('System Tools — AMS import shows a progress spinner until it finishes', async ({ page }) => {
    const errors = attachErrorListeners(page);
    // The smoke server runs in demo mode (imports disabled) — pretend production for this page only.
    await page.route('**/ui-config', async (route) => {
      const res = await route.fetch();
      route.fulfill({ response: res, json: { ...(await res.json()), appMode: 'production' } });
    });
    await page.route('**/api/ams/import', async (route) => {
      await new Promise((r) => setTimeout(r, 1500));   // a slow import
      route.fulfill({ json: {
        status: 'imported', importId: 1, brigade: 'Testville', windowStart: '2026-10-31T11:00:00Z', windowEnd: '2026-11-15T10:59:00Z',
        rowCount: 10, memberCount: 3, inserted: 10, updated: 0, unchanged: 0, conflicts: 0, conflictSamples: [], warnings: [],
        members: { alreadyLinked: 3, newlyLinked: [], unlinked: [] },
      } });
    });
    await loadPage(page, '/system-tools.html');
    await page.click('.st-tab-btn[data-tab="ams"]');
    await page.setInputFiles('#amsFile', { name: 'ams.csv', mimeType: 'text/csv', buffer: Buffer.from('BrigadeName\n') });
    await page.click('#amsImportBtn');
    await expect(page.locator('#globalSpinnerOverlay')).toBeVisible();
    await expect(page.locator('#globalSpinnerText')).toHaveText('Importing AMS report…');
    await expect(page.locator('#globalSpinnerSub')).toContainText('ams.csv');
    await expect(page.locator('#amsImportBtn')).toContainText('Importing…');
    await expect(page.locator('#globalSpinnerOverlay')).toBeHidden({ timeout: 10000 });
    await expect(page.locator('#amsImportBtn')).toContainText('Import Report');
    await expect(page.locator('#amsImportResult')).toContainText('10 new');
    expect(errors, `JS errors on the AMS import:\n${errors.join('\n')}`).toEqual([]);
  });

  // AMS reports use select/date parameters and inline SVG charts rendered client-side.
  test('Reports — AMS reports run without JS errors', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await loadPage(page, '/reports.html');
    for (const key of ['ams-availability', 'ams-crew-cover', 'ams-turnouts']) {
      await page.selectOption('#reportSelect', key);
      await expect(page.locator('#param_from')).toBeAttached();
      await expect(page.locator('#rptDataNote')).toContainText('AMS data stored');
      await page.evaluate(() => runReport());
      await expect(page.locator('#reportPanel .rpt-header')).toBeVisible({ timeout: 10000 });
      await expect(page.locator('#reportPanel')).toContainText('Duty time only');
    }
    // PDF file names carry the date range, grouping and order the report was run with
    const names = await page.evaluate(() => {
      const range = { from: '2026-01-01', to: '2026-11-30' };
      const R = window.ReportRegistry;
      return [
        R['ams-availability'].pdfFileName({ ...range, groupBy: 'week', sort: 'available' }),
        R['ams-crew-cover'].pdfFileName({ ...range, groupBy: 'month', minCrew: '8' }),
        R['ams-turnouts'].pdfFileName({ ...range, sort: 'turnouts' }),
      ];
    });
    // Data range note: first/last day of the imported periods (local time), with any gaps
    const note = await page.evaluate(async () => {
      const realFetch = window.fetch;
      window.fetch = async () => new Response(JSON.stringify({ coverage: [
        { start: '2025-12-31T11:00:00Z', end: '2026-06-30T11:59:00Z' },
        { start: '2026-07-14T12:00:00Z', end: '2026-11-30T10:59:00Z' },
      ] }), { status: 200 });
      try {
        return (await window.AmsReport.dataRangeNote({ locale: 'en-NZ', timezone: 'Pacific/Auckland' })).replace(/<[^>]+>/g, '');
      } finally {
        window.fetch = realFetch;
      }
    });
    expect(note).toBe('AMS data stored: 1 Jan 2026 – 30 Nov 2026 (1 gap with no data: 30 Jun 2026 – 15 Jul 2026)');
    expect(names).toEqual([
      'AMS-Availability_2026-01-01_to_2026-11-30_weekly_by-availability.pdf',
      'AMS-Crew-Cover_2026-01-01_to_2026-11-30_monthly_min-crew-8.pdf',
      'AMS-Turnouts_2026-01-01_to_2026-11-30_by-turnouts.pdf',
    ]);
    expect(errors, `JS errors on AMS reports:\n${errors.join('\n')}`).toEqual([]);
  });
});

test.describe('Smoke — public pages', () => {
  test('Login page loads without JS errors', async ({ page, context }) => {
    // Clear session so we are testing the page in its unauthenticated state
    await context.clearCookies();

    const errors = attachErrorListeners(page);

    await page.goto('/login.html');
    await page.waitForLoadState('domcontentloaded');

    expect(errors, `JS errors on Login:\n${errors.join('\n')}`).toEqual([]);
  });

  test('Reset-password page loads without JS errors (no token — shows invalid state)', async ({ page, context }) => {
    await context.clearCookies();

    const errors = attachErrorListeners(page);

    await page.goto('/reset-password.html');
    await page.waitForLoadState('domcontentloaded');

    expect(errors, `JS errors on Reset Password:\n${errors.join('\n')}`).toEqual([]);
  });

  test('KB viewer page loads without JS errors (no GUID — shows not-found state)', async ({ page, context }) => {
    // Public page — no auth required; load the shell without a real GUID
    await context.clearCookies();

    const errors = attachErrorListeners(page);

    // /knowledgebase-view.html is the static shell; the viewer JS handles the missing-GUID case gracefully
    await page.goto('/knowledgebase-view.html');
    await page.waitForLoadState('domcontentloaded');

    expect(errors, `JS errors on KB Viewer:\n${errors.join('\n')}`).toEqual([]);
  });

  test('Quiz Join page loads without JS errors (no code)', async ({ page, context }) => {
    // Public page — no auth required; the landing page a player/captain types a code into
    await context.clearCookies();

    const errors = attachErrorListeners(page);

    await page.goto('/quiz-join.html');
    await page.waitForLoadState('domcontentloaded');

    expect(errors, `JS errors on Quiz Join:\n${errors.join('\n')}`).toEqual([]);
  });

  test('Booking page loads without JS errors (no link — shows invalid state)', async ({ page, context }) => {
    // Public page — the static shell without a GUID must show its invalid-link message, not throw
    await context.clearCookies();

    const errors = attachErrorListeners(page);

    await page.goto('/bookings-view.html');
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('#errorBox')).toBeVisible();

    expect(errors, `JS errors on Booking page:\n${errors.join('\n')}`).toEqual([]);
  });

  test('Booking short link (/booking/<slug>) serves the public page without login', async ({ page, context }) => {
    // A malformed slug is rejected in the browser, so no API request (and no 404 console noise) is made
    await context.clearCookies();

    const errors = attachErrorListeners(page);

    await page.goto('/booking/not-a-real-link');
    await page.waitForLoadState('domcontentloaded');
    expect(page.url(), 'Public booking link redirected to login').not.toContain('/login.html');
    await expect(page.locator('#errorBox')).toContainText('not valid');

    expect(errors, `JS errors on /booking/<slug>:\n${errors.join('\n')}`).toEqual([]);
  });

  test('Quiz Join short slug (/quiz) loads without JS errors', async ({ page, context }) => {
    // Same page, served at a short, easy-to-say address — no auth required
    await context.clearCookies();

    const errors = attachErrorListeners(page);

    await page.goto('/quiz');
    await page.waitForLoadState('domcontentloaded');

    expect(errors, `JS errors on /quiz:\n${errors.join('\n')}`).toEqual([]);
  });
});
