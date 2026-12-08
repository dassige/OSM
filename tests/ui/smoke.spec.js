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

  // AMS reports use select/date parameters and inline SVG charts rendered client-side.
  test('Reports — AMS reports run without JS errors', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await loadPage(page, '/reports.html');
    for (const key of ['ams-availability', 'ams-crew-cover', 'ams-turnouts']) {
      await page.selectOption('#reportSelect', key);
      await expect(page.locator('#param_from')).toBeAttached();
      await page.evaluate(() => runReport());
      await expect(page.locator('#reportPanel .rpt-header')).toBeVisible({ timeout: 10000 });
      await expect(page.locator('#reportPanel')).toContainText('Duty time only');
    }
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
