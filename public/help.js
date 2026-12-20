/**
 * CENTRALIZED HELP CONFIGURATION
 * Detailed guide for OpReady
 */
const helpContent = {
    // --- Dashboard ---
    "index": {
        title: "Dashboard Overview & Workflow",
        body: `
            <p>The <strong>Dashboard</strong> is your command center for monitoring brigade readiness. It aggregates data from the OSM website and your local database to highlight expiring competencies.</p>
            
            <h3>1. Data Synchronization</h3>
            <ul>
                <li><strong>Reload Data:</strong> Connects to the OSM Dashboard to fetch the latest expiry dates. By default, data is cached for <strong>60 minutes</strong> to improve speed. Clicking this button forces a live refresh.</li>
                <li><strong>Days to Expiry:</strong> A look-ahead filter. Only skills expiring within this number of days (e.g., 30, 60, 90) will appear in the list.</li>
                <li>When skill data comes from the six-month skills report, due dates show the month only (e.g. "Nov 2026", or "Lapsed"), and skills due more than six months ahead are never listed — a note appears if Days to Expiry goes beyond that.</li>
                <li><strong>Report created</strong> (right of the list title) is the date printed on the skills report the data comes from — check it is recent.</li>
                <li>A yellow banner means some names in the skills report aren't matched to a member: their skills are missing from this list and they won't be notified. Admins can match them on <strong>Skills Data Source</strong>.</li>
            </ul>

            <h3>2. Understanding the List</h3>
            <ul>
                <li><span style="color:#dc3545; font-weight:bold;">Red Date:</span> The skill has already expired.</li>
                <li><strong>Bold Skill Name:</strong> Marked as 'Critical' in <em>Manage Skills</em>.</li>
                <li><strong>Sorting:</strong> <em>Rank</em> and <em>Name</em> order the members. <em>Expiring Skill</em> and <em>Expiring Date</em> order the skills <strong>within each member</strong> — members stay where they are. Date sorting uses the actual expiry date (Expired first), even when only the month is shown. Both choices are remembered.</li>
                <li><svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" fill="none" style="color: #007bff; vertical-align:middle;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path></svg> <strong>Blue Document:</strong> An online form (Internal or External) is linked to this skill.</li>
            </ul>

            <h3>3. Live Form Status Icons</h3>
            <p>If a skill is linked to an internal <strong>Live Form</strong>, you will see its real-time status:</p>
            <ul style="list-style: none; padding-left: 10px;">
                <li style="margin-bottom: 6px;"><span class="status-circle sent" style="width:18px; height:18px; font-size:10px;">✈</span> <strong>Sent:</strong> A unique link has been generated and emailed to the member. They have not yet submitted it.</li>
                <li style="margin-bottom: 6px;"><span class="status-circle submitted" style="width:18px; height:18px; font-size:10px;">👁</span> <strong>Submitted:</strong> The member has completed the form. It requires <strong>Admin Review</strong> in the <em>Live Forms</em> page.</li>
                <li style="margin-bottom: 6px;"><span class="status-circle accepted" style="width:18px; height:18px; font-size:10px;">✓</span> <strong>Accepted:</strong> The submission passed the score threshold or was manually approved.</li>
                <li><span class="status-circle rejected" style="width:18px; height:18px; font-size:10px;">✕</span> <strong>Rejected:</strong> The submission failed or was rejected by an admin.</li>
            </ul>

            <h3>4. Sending Notifications</h3>
            <ul>
                <li><strong>Selection:</strong> Check the <strong>Email</strong> or <strong>WhatsApp</strong> boxes for members you want to notify.</li>
                <li><strong>Defaults:</strong> Use the <strong>Reset Icon (↺)</strong> in the header to revert checkboxes to each member's saved preference (defined in <em>Manage Members</em>).</li>
                <li><strong>Send Button:</strong> Activates once at least one action is selected. It processes the queue sequentially.</li>
                <li><strong>Quick Send:</strong> Click the small circular <span style="color:#6f42c1;">✉</span> (Email) or <span style="color:#25D366;">✆</span> (WhatsApp) buttons in a row to send a single immediate reminder.</li>
            </ul>

            <h3>5. Knowledge Base Assistant (admins)</h3>
            <ul>
                <li>When your server is connected to an external knowledge base, admins and superadmins see a round <strong>chat button</strong> with a firefighter icon at the top right of every page, just left of the <strong>?</strong> help button (in the top banner on mobile). Click it again to hide the chat.</li>
                <li>Type a question and press <strong>Enter</strong> (Shift+Enter for a new line). Answers come from the connected documents and can take several seconds.</li>
                <li>Follow-up questions keep the context of the conversation. Use <strong>+</strong> to start a new conversation.</li>
                <li>The conversation stays open while you move between pages and is cleared when you close the browser tab — nothing is saved in OpReady.</li>
                <li>Answers are written by AI and can be wrong. Check the source document before acting on an answer.</li>
            </ul>
        `
    },

    // --- Forms Manager (Building) ---
    "forms-manage": {
        title: "Forms Manager: Builder & Scoring",
        body: `
            <p>Create internal verification questionnaires that replace external tools like Google Forms. These forms support <strong>Automatic Scoring</strong> and <strong>AI Generation</strong>.</p>
            
            <h3>1. Form Configuration</h3>
            <ul>
                <li><strong>Name:</strong> The internal title of the form.</li>
                <li><strong>Status:</strong> Use the toggle to Enable/Disable the form. Disabled forms cannot be accessed by members.</li>
            </ul>

            <h3>2. Automatic Scoring Rules</h3>
            <p>Define how the system grades submissions automatically:</p>
            <ul>
                <li><strong>Max Score Achievable:</strong> Auto-calculated sum of all question points.</li>
                <li><strong>Passing Threshold:</strong> The minimum score required to pass. Can be a <strong>Percentage (%)</strong> (e.g., 80%) or a <strong>Raw Number</strong> (e.g., 15 points).</li>
                <li><strong>Max Attempts:</strong> How many times a member can try. If they fail but have attempts left, the system automatically resets the form to "Sent" for a retry.</li>
            </ul>

            <h3>Member Results View</h3>
            <p>Lets a member who <strong>passed</strong> reopen their form link and see their results, read-only.</p>
            <ul>
                <li><strong>Not shown:</strong> the link only says the form was already submitted (default).</li>
                <li><strong>Score &amp; own answers:</strong> their score and their answers marked right or wrong, plus the AI comments on paragraph answers. The correct answers are <em>not</em> shown.</li>
                <li><strong>Full review:</strong> also shows the correct answers and reference text — anyone who sees it sees the answer key.</li>
                <li><strong>Available For (hours):</strong> how long after the form was accepted the results can still be seen (0 = no limit). Keep it short so old results can't be reused for the next renewal.</li>
                <li>Both settings apply straight away, also to forms already sent. Results are never shown for rejected or unfinished forms.</li>
            </ul>

            <h3>3. Building Questions</h3>
            <ul>
                <li><strong>Points:</strong> Assign a point value to every question (default is 1).</li>
                <li><strong>Correct Answer:</strong> Select the correct option(s) for auto-grading.
                    <ul>
                        <li><em>Radio/Boolean:</em> Exact match required.</li>
                        <li><em>Checkboxes:</em> Points are awarded proportionally for correct selections and deducted for incorrect ones.</li>
                        <li><em>Paragraph:</em> Requires manual review or <strong>AI Evaluation</strong>.</li>
                    </ul>
                </li>
                <li><strong>Test:</strong> Opens the Scoring Simulator — answer the current (even unsaved) questions and click <strong>Calculate Score</strong> to check the weighting and pass threshold. When AI evaluation is enabled on the server, paragraph questions with a reference answer get an answer box and are graded by AI, showing the points and reasoning (and a <strong>Review suggested</strong> tag when the AI is unsure). Limited to 10 AI tests per minute.</li>
            </ul>

            <h3>4. AI Assistance</h3>
            <ul>
                <li>Click the purple <strong>AI</strong> button and <strong>Copy Prompt</strong>. Paste it into an AI chat (Gemini, ChatGPT, Claude…) and attach the training document.</li>
                <li>The prompt's form schema is built from this server's current form rules, so it always matches this version. The pass mark and attempts default to the brigade settings.</li>
                <li>Save the AI's reply as a <code>.json</code> file, click <strong>+</strong>, then <strong>Import into Editor</strong>. The pass mark and attempts in the file are imported too.</li>
                <li>Check every question and answer key against the source, try it with <strong>Test</strong>, then <strong>Save</strong>. AI output can be wrong.</li>
            </ul>
        `
    },

    // --- Live Forms (Reviewing) ---
    "live-forms": {
        title: "Live Forms: Review & Grading",
        body: `
            <p>Monitor real-time submissions and perform quality assurance on member answers.</p>
            
            <h3>1. The Review Interface</h3>
            <p>Click the <strong>Eye Icon</strong> <span style="color:#17a2b8;">👁</span> to open a submission. The system visually grades the attempt:</p>
            <ul>
                <li><span style="background:#d4edda; border:1px solid #c3e6cb; padding:0 4px; border-radius:3px;">Green</span> <strong>Correct:</strong> Matches the answer key.</li>
                <li><span style="background:#f8d7da; border:1px solid #f5c6cb; padding:0 4px; border-radius:3px;">Red</span> <strong>Incorrect:</strong> Does not match the key.</li>
                <li><span style="background:#fff3cd; border:1px solid #ffeeba; padding:0 4px; border-radius:3px;">Yellow</span> <strong>Unanswered:</strong> The member left this field blank.</li>
            </ul>

            <h3>2. AI Evaluation</h3>
            <p>If enabled in <code>.env</code>, paragraph answers are analyzed by AI. It compares the member's text against the <strong>Reference Answer</strong> you provided in the builder and suggests a score (e.g., <em>"Score: 4/5. Reasoning: Covers main points but misses safety check."</em>). With the <strong>TypeSafe Jev</strong> provider the reasoning names the closest grading level instead, and low-confidence scores are tagged <strong>Review suggested</strong>.</p>

            <h3>3. Admin Actions</h3>
            <ul>
                <li><strong>Accept:</strong> Overrides any score and marks the competency as verified. Sends the "Accepted" email template.</li>
                <li><strong>Reject:</strong> Marks the attempt as failed. You can optionally:
                    <ul>
                        <li><strong>Generate New Attempt:</strong> Creates a fresh, unique link for the member immediately.</li>
                        <li><strong>Feedback:</strong> Enter a <em>Custom Comment</em> which is inserted into the rejection email.</li>
                    </ul>
                </li>
                <li><strong>Archive:</strong> Moves old or completed records to the "Archived" view to keep your main list clean. Accepted records have an <strong>Archive</strong> icon (box) directly in the list, so you don't need to open the review page first.</li>
            </ul>

            <h3>4. Exports</h3>
            <ul>
                <li><strong>Download JSON:</strong> Downloads all records matching the current filters as a JSON file.</li>
                <li><strong>Export PDF:</strong> Downloads a PDF report of all records matching the current filters and view (Active or Archived) — every page, not only the one on screen — in the current sort order. The report header lists the filters used.</li>
            </ul>
        `
    },

    // --- Surveys Manager (Building) ---
    "surveys-manage": {
        title: "Surveys Manager: Builder & Publishing",
        body: `
            <p>Create and distribute <strong>Anonymous Surveys</strong> for feedback, elections, or general polling.</p>
            
            <h3>1. Building the Survey</h3>
            <ul>
                <li><strong>Anonymous by Design:</strong> Unlike Live Forms, surveys do not calculate scores and do not link the member's identity to their answers.</li>
                <li><strong>Question Types:</strong> Add Multiple Choice, Checkboxes, Yes/No, or Free Text questions. Use the dropdown to choose display styles (Radio buttons vs Dropdown menus).</li>
                <li><strong>Sorting:</strong> Click the sort icon to toggle between Alphabetical, Active first, or Disabled first.</li>
            </ul>

            <h3>2. Publishing</h3>
            <ul>
                <li>Click <strong>Publish</strong> to distribute the survey.</li>
                <li>You can select specific members or send to all active members.</li>
                <li>Publishing generates a unique tracking link for each member and emails them an invitation (configured in <em>Templates</em>).</li>
            </ul>

            <h3>3. AI Assistance</h3>
            <ul>
                <li>Click the purple <strong>AI</strong> button and <strong>Copy Prompt</strong>. Paste it into an AI chat (Gemini, ChatGPT, Claude…) and replace the <em>my_instructions</em> line with what the survey is about and whether it is anonymous.</li>
                <li>The prompt's survey schema is built from this server's current survey rules, so it always matches this version.</li>
                <li>Save the AI's reply as a <code>.json</code> file, click <strong>+</strong>, then <strong>Import into Editor</strong>. Review the questions, then <strong>Save</strong>.</li>
                <li>A survey that breaks the rules (e.g. a choice question with no options) can't be saved; the error message says what to fix.</li>
            </ul>
        `
    },

    // --- Live Surveys ---
    "live-surveys": {
        title: "Live Surveys: Monitoring & Archiving",
        body: `
            <p>Monitor the status of your published surveys.</p>
            
            <h3>1. Tracking Progress</h3>
            <ul>
                <li><strong>Progress Bar:</strong> Shows the ratio of members who have submitted the survey versus how many invitations were sent.</li>
                <li><strong>Results:</strong> Click to view the aggregated, anonymous answers.</li>
                <li><strong>Tracking:</strong> Click to see who has (or hasn't) completed the survey so you can send reminders.</li>
            </ul>

            <h3>2. Management</h3>
            <ul>
                <li><strong>Archive:</strong> Moves the survey to the Archived tab so it doesn't clutter your active list. Archiving also blocks any further submissions from members.</li>
                <li><strong>Delete:</strong> Permanently destroys the survey instance, all tracking codes, and all submitted answers.</li>
            </ul>
        `
    },

    // --- Surveys Tracking ---
    "surveys-tracking": {
        title: "Survey Tracking: Reminders",
        body: `
            <p>Track which members have completed the survey without compromising their anonymity.</p>
            
            <h3>1. Status & Anonymity</h3>
            <ul>
                <li><strong>Pending / Submitted:</strong> The system tracks <em>if</em> a unique link was used, but it never links the tracking code to the actual answers in the database.</li>
            </ul>

            <h3>2. Sending Reminders</h3>
            <ul>
                <li><strong>Single Reminder:</strong> Click the mail icon next to a pending member to resend their unique link.</li>
                <li><strong>Remind All:</strong> Use the bulk action button to send reminders to everyone who is still "Pending".</li>
                <li><strong>Copy Link:</strong> Manually copy a member's unique link to send it via a different channel.</li>
            </ul>
        `
    },

    // --- Surveys Results ---
    "surveys-results": {
        title: "Survey Results: Analytics",
        body: `
            <p>View the aggregated, anonymous data from your survey.</p>
            <ul>
                <li><strong>Charts:</strong> Multiple choice and Yes/No questions are automatically tallied and displayed as percentage bar charts.</li>
                <li><strong>Free Text:</strong> Paragraph answers are listed anonymously one after another.</li>
                <li><strong>Participation:</strong> The top counter shows how many people submitted answers out of the total invited.</li>
            </ul>
        `
    },

    // --- Skills Management ---
    "skills": {
        title: "Manage Skills Configuration",
        body: `
            <p>Map the skill names from the FENZ Dashboard to your verification methods.</p>
            
            <h3>1. Import & Sync</h3>
            <p>Click <strong>Import from OSM</strong> to scan the dashboard. The dialog shows <strong>New</strong> skills not yet configured and <strong>Changed</strong> skills whose category has been updated. Select any combination and click <strong>Apply Selected</strong>. Critical skills (marked <code>(C)</code>) are flagged automatically.</p>

            <h3>2. Linking Forms</h3>
            <p>Each skill can be linked to a verification method:</p>
            <ul>
                <li><strong>External URL:</strong> A link to Google Forms, SurveyMonkey, etc. Must use <code>http://</code> or <code>https://</code> — other schemes are rejected. Use <code>{{member-name}}</code> and <code>{{member-email}}</code> placeholders to pre-fill data.</li>
                <li><strong>App Hosted Form:</strong> Select a form created in the <em>Forms Manager</em>. This enables the full tracking, scoring, and review lifecycle.</li>
            </ul>

            <h3>3. Refresher Material</h3>
            <p>Optionally link a <strong>Knowledge Base Document</strong> under Refresher Material. It's sent alongside the member's expiry notification (email and WhatsApp) so they can review it before a practical, in-person assessment — most useful for skills with no online form. Click <strong>Select Document</strong> to pick from the Knowledge Base, or <strong>Clear</strong> to unlink it.</p>

            <h3>4. Visibility</h3>
            <p>Use the <strong>Enabled</strong> toggle to hide skills you don't want to track (e.g., administrative items) without deleting them from the database.</p>
        `
    },

    // --- Members ---
    "members": {
        title: "Member Management",
        body: `
            <p>Manage your brigade roster and their communication preferences.</p>
            <ul>
                <li><strong>Import from OSM:</strong> Scans the live dashboard and shows two lists — <strong>New</strong> members not yet in your roster, and <strong>Changed</strong> members whose rank or name data differs. Select any combination and click <strong>Apply Selected</strong> to add or update them.</li>
                <li><strong>Notification Preferences:</strong> For each member, you can define if they should receive <strong>Email</strong>, <strong>WhatsApp</strong>, or both by default. This controls the pre-selected checkboxes on the main Dashboard.</li>
                <li><strong>Enabled Status:</strong> Disabled members are hidden from the dashboard and reports, preserving their data history without cluttering the view.</li>
                <li><strong>FENZ Employee Number:</strong> Links the member to their AMS availability data. Each number can belong to one member only. AMS imports fill it in automatically when the AMS name matches exactly one member; set it yourself for anyone shown as <em>Not linked</em> in System Tools → AMS Availability. It can also be included in CSV import/export as <code>employee_number</code>.</li>
                <li><strong>Export / Import (one member):</strong> in the Add/Edit Member dialog, <strong>Export</strong> downloads the member in the form as a JSON file and <strong>Import</strong> fills the form from such a file — e.g. to copy a member to another OpReady server. Nothing is saved until you click <strong>Save</strong>.</li>
            </ul>
        `
    },

    // --- Templates ---
    "templates": {
        title: "Communication Templates",
        body: `
            <p>Customize the messages sent by the system. Templates support <strong>Rich Text</strong> (Email) and <strong>Markdown</strong> (WhatsApp).</p>
            
            <h3>Template Types</h3>
            <ul>
                <li><strong>Expiring Skills:</strong> The primary notification listing all due competencies. Drag the <strong>KB Refresher Link</strong> chip into a Skill Row to include the skill's linked Knowledge Base document (set on the Skills page) — it renders blank automatically for skills with no document linked.</li>
                <li><strong>Form Accepted:</strong> Sent when a Live Form submission is approved. Drag <strong>Results Link</strong> and <strong>Results Until</strong> in to tell the member where and until when they can see their results — both are blank when the form doesn't show results to members.</li>
                <li><strong>Form Rejected:</strong> Sent when a submission fails. Includes logic for "Retry Links" if a new attempt was generated.</li>
                <li><strong>Survey Invitations:</strong> Sent when an anonymous survey is published or a reminder is triggered.</li>
                <li><strong>New User:</strong> Sent when an admin creates a new user account — includes the temporary password.</li>
                <li><strong>Password Reset:</strong> Sent by an admin when manually resetting a user's password — includes the new temporary password via <code>{{password}}</code>.</li>
                <li><strong>Forgot Password:</strong> Sent by the self-service forgot-password flow — includes a time-limited reset link via <code>{{resetlink}}</code>, which renders as a clickable "Reset link" anchor automatically.</li>
                <li><strong>Delete Account:</strong> Sent when an admin deletes a user account.</li>
            </ul>

            <h3>Dynamic Variables</h3>
            <p>Drag and drop chips from the palette into the editor. Key variables include:</p>
            <ul>
                <li><code>{{resetlink}}</code>: In the Forgot Password template, inserts a clickable "Reset link" anchor pointing to the 30-minute reset page.</li>
                <li><code>{{password}}</code>: In New User and Password Reset templates, inserts the temporary password.</li>
                <li><code>{{custom_comment}}</code>: Inserts the specific feedback you wrote during the review process.</li>
                <li><code>{{url}}</code>: In rejection templates, this inserts the <strong>new</strong> link for the retry attempt. In the accepted template, it inserts the member's results link.</li>
                <li><code>{{results_until}}</code>: In the accepted template, the date and time until which the member can see their results.</li>
                <li><code>{{surveyLink}}</code>: In survey templates, this inserts the unique, anonymous access URL.</li>
            </ul>
        `
    },

    // --- Training Planner ---
    "training-planner": {
        title: "Skills Renewal Planner",
        body: `
            <p><strong>Overview:</strong> A tool to schedule in-person training for skills that <em>don't</em> have online forms.</p>
            
            <h3>Calendar View</h3>
            <ul>
                <li><strong>Left Panel:</strong> Lists all expiring skills requiring in-person verification.</li>
                <li><strong>Drag & Drop:</strong> Drag a skill card onto a calendar day to schedule a session.</li>
                <li><strong>Training Day Filter:</strong> Toggle this to hide non-training days (e.g., show only Mondays) for a cleaner view.</li>
            </ul>

            <h3>Review List View</h3>
            <p>A chronological list of all upcoming sessions. Use the dropdown to control how many days are shown per page.</p>
        `
    },

    // --- Statistics ---
    "statistics": {
        title: "Brigade Statistics",
        body: `
            <p>High-level visual analytics of your brigade's operational readiness.</p>
            <ul>
                <li><strong>Member Compliance:</strong> A doughnut chart showing the percentage of members who are fully compliant vs. those with at least one expiring skill.</li>
                <li><strong>Skill Priority:</strong> A breakdown of expiring skills by "Critical" status to help prioritize training.</li>
                <li><strong>Export PDF:</strong> Generates a report containing snapshots of these charts for management meetings.</li>
            </ul>
        `
    },

    // --- Event Log ---
    "event-log": {
        title: "System Audit Log",
        body: `
            <p>A comprehensive history of all actions taken within the system.</p>
            <ul>
                <li><strong>Tracks:</strong> Login attempts (success/fail), emails sent, forms submitted, settings changed, and database backups.</li>
                <li><strong>Payloads:</strong> Click the <span style="color:#17a2b8;">ℹ</span> icon to view detailed JSON data (e.g., exact scores calculated for a form submission).</li>
                <li><strong>Login geo-location:</strong> Successful login events display a highlighted panel showing the originating IP address and its resolved geographic location (city and country) above the raw payload data.</li>
                <li><strong>Maintenance:</strong> Super Admins can <strong>Prune</strong> (delete old logs) or <strong>Purge</strong> (clear all logs) to save space.</li>
            </ul>
        `
    },

    // --- Backup & Restore ---
    "backup-restore": {
        title: "Backup &amp; Restore",
        body: `
            <h3>1. Backup</h3>
            <p>Two backup types are available:</p>
            <ul>
                <li><strong>Full Backup</strong> — downloads a <code>.zip</code> file containing the complete database <em>and</em> every uploaded Knowledge Base document, regardless of whether they're stored locally or in S3/GCS. Use this for a complete disaster-recovery snapshot.</li>
                <li><strong>Database Only</strong> — downloads a <code>.sql</code> file containing the database alone. Faster when you don't need a fresh copy of the Knowledge Base files themselves.</li>
            </ul>

            <h3>2. Restore</h3>
            <p>Upload a backup file to restore the system. <strong style="color:red;">Warning:</strong> This completely overwrites the current data and cannot be undone.</p>
            <ul>
                <li>Upload a <code>.zip</code> (Full Backup) to restore the database and Knowledge Base documents. Every bundled document is written into <em>this</em> environment's own configured storage (local disk, or your own S3/GCS bucket) and its record is repointed accordingly — this works even when the backup came from an environment using a different storage type or a different bucket (e.g. restoring a PROD backup onto UAT).</li>
                <li>Upload a <code>.sql</code> (Database Only) to restore the database only — Knowledge Base document records are restored, but no files move. Use <strong>Find Documents with Missing Files</strong> (System Tools &rarr; Knowledge Base tab) afterwards to see which documents need their file re-uploaded.</li>
            </ul>
            <p>The backup must have been created by the same or an earlier version of OpReady. All active sessions are cleared after restore — everyone must log in again.</p>
            <p>Large backup files are uploaded in the background automatically — no action needed. This matters most on Cloud Run deployments, which reject any single upload over ~32MB at the platform level.</p>

            <h3>3. Scheduled Backup</h3>
            <p>Automatically create and save backup files on a repeating schedule. Set the frequency, backup type, save location, and retention policy.</p>
            <ul>
                <li><strong>Frequency options:</strong> Once a day, selected days of the week, every N hours, or every N days.</li>
                <li><strong>Save location:</strong> An absolute path on the server within the configured backup root (e.g. <code>/app/backups/scheduled</code>). Paths outside the backup root are rejected for security. The directory is created automatically if it doesn't exist.</li>
                <li><strong>Retention:</strong> Keep the last N files, delete files older than N days, or keep everything.</li>
                <li><strong>Run Now:</strong> Trigger a backup immediately using the saved configuration without waiting for the next scheduled time.</li>
            </ul>
            <p><strong style="color:var(--warning, #e07b00);">&#9888; Ephemeral deployments:</strong> Scheduled backups require a persistently running server. They are automatically disabled on Cloud Run, App Runner, and Fargate. Use an external scheduler (Cloud Scheduler, EventBridge, or a cron job on a persistent machine) calling <code>GET /api/system/backup</code> with an API key instead.</p>

            <h3>4. Remote Servers</h3>
            <p>Pull and schedule backups from other OpReady server instances — useful for centralised backup storage.</p>
            <ul>
                <li><strong>Add server:</strong> Provide a name, the remote base URL, and a superadmin API key from that instance. The API key is stored securely and never re-displayed. Use <strong>Test Connection</strong> to verify reachability before saving — note that ephemeral servers (Cloud Run, etc.) may take up to 90 seconds to respond on a cold start.</li>
                <li><strong>Download Backup (manual):</strong> Click the Play (▶) button to immediately fetch a backup from the remote server. The file is delivered directly to your browser via the standard Save As dialog — nothing is written to the server filesystem.</li>
                <li><strong>Scheduled pull:</strong> Click the Clock (🕐) button to configure an automatic pull schedule. The schedule modal lets you set frequency, backup type, <strong>save location</strong> (the local path where pulled files are stored), and retention policy. A <strong>Run Now</strong> button inside the modal lets you test the configuration immediately — the file is saved to the configured location, exactly as the scheduler would do it.</li>
                <li><strong>Save location:</strong> Configured per-server in the Schedule modal (not in the server connection settings). Must be inside the configured backup root. Defaults to <code>/app/backups/remote/&lt;server-name&gt;/</code> if left blank. Mount <code>/app/backups</code> as a Docker volume so pulled files survive container recreation.</li>
                <li><strong>History:</strong> Click the List icon to view the last 20 pull runs — date, type, triggered by (manual or scheduler), filename, size, and status.</li>
                <li>Maximum of <strong>5</strong> remote servers. No restore operations — pull backups are for disaster-recovery storage only.</li>
            </ul>
        `
    },

    // --- System Tools ---
    "system-tools": {
        title: "System Tools",
        body: `
            <p>System Tools is organised into three tabs. Click a tab header to switch between tool groups.</p>

            <h3>Knowledge Base tab</h3>
            <p>Maintenance tools for the Knowledge Base document library.</p>
            <ul>
                <li><strong>Rotate Document Links</strong> — assigns a new GUID to every document, immediately invalidating all previously shared public links. Use periodically or whenever a link may have been shared with unintended recipients. Document content is unaffected; links embedded in forms and surveys update automatically.</li>
                <li><strong>Find Documents with Missing Files</strong> — scans every document record and checks whether its physical file is present in the configured storage backend. Useful after a database-only restore or a storage migration. The scan is read-only — no records are modified. Missing documents are listed in a table with an edit button to upload a replacement file.</li>
            </ul>

            <h3>AI tab — AI Answer Evaluation</h3>
            <ul>
                <li>Choose which AI grades members' paragraph answers: <strong>Google Gemini Decision</strong>, <strong>TypeSafe Jev</strong>, <strong>Google Gemini (LLM)</strong>, <strong>Ollama</strong>, or <strong>Off</strong>. Select one and click <strong>Save</strong>; it applies to answers submitted from then on.</li>
                <li><strong>Decision models</strong> (Gemini Decision, Jev) rate answers on a fixed five-level scale and report a confidence; low-confidence scores are marked <strong>Review suggested</strong>. <strong>Language models</strong> write a short justification instead.</li>
                <li>A greyed-out provider is missing its server settings (API key, address or model). It must be enabled by the system administrator; the card lists the missing settings.</li>
                <li>If the chosen provider loses its settings, a red notice appears and AI grading is off until it is fixed or another provider is chosen.</li>
            </ul>
            <h3>AI tab — Test Lab</h3>
            <p>Ad-hoc sandbox for testing the AI grading logic against custom question/answer pairs. It does not change the provider used for grading. Settings auto-save to your user profile.</p>
            <ul>
                <li>Only providers the server can run are listed: those fully configured, and those missing only a model (type one in Model Name to try it). Providers missing an API key or server address are left out.</li>
                <li>Leave the model empty to use the server's model, or type another one to compare.</li>
                <li>Decision models also report a <strong>confidence</strong> percentage; results below the server's threshold are marked for manual review.</li>
                <li>Enter a question, rubric (reference text), and a candidate answer.</li>
                <li>Click <strong>Execute Evaluation Test</strong> to see the score, justification, and raw provider response in the terminal log.</li>
                <li><strong>Rate limit:</strong> AI test evaluations are limited to <strong>10 per minute</strong> per IP to control AI provider costs. If you hit this limit, wait 60 seconds before retrying.</li>
            </ul>

            <h3>AMS Availability tab</h3>
            <p>Stores the brigade's availability history from the FENZ AMS app, for the AMS Availability reports.</p>
            <ul>
                <li><strong>Data loaded from / up to:</strong> shown above the upload box and in Stored Data — start the next AMS download from the "up to" date (an overlap is fine).</li>
                <li><strong>Import:</strong> download the <em>Availability Detail Report</em> CSV from AMS and import it here. Reports can overlap — status changes already stored are not duplicated, and statuses still current at the end of an older report are closed by the newer one. Importing the exact same file twice changes nothing.</li>
                <li><strong>Conflicts:</strong> when two reports disagree about when a status ended, the stored value is kept and the import result lists the conflict.</li>
                <li><strong>Periods covered:</strong> only the periods of the imported reports have data. Import reports back-to-back to avoid gaps.</li>
                <li><strong>People in AMS:</strong> people are linked to members by FENZ employee number. Imports save the number on a member automatically when the name matches exactly one member; set it in Manage Members for anyone <em>Not linked</em>.</li>
                <li><strong>Duty Time &amp; Public Holidays:</strong> the reports count duty time only (weekdays 17:30–06:30, weekends, public holidays). Choose your <strong>regional anniversary day</strong> so it counts as a public holiday, and check the holiday list per year.</li>
                <li><strong>Status Changes:</strong> browse the stored statuses by person, status and period. <em>System</em> changes are automatic resets by AMS after an incident.</li>
                <li><strong>Purge All AMS Data:</strong> deletes every stored status change and the import history (type <code>PURGE</code> to confirm). Members keep their employee numbers. Import and purge are disabled in demo mode.</li>
            </ul>
        `
    },

    // --- API Management ---
    "api-management": {
        title: "API Management",
        body: `
            <h3>1. API Key Management</h3>
            <p>API keys allow external systems to authenticate to the REST API using the <code>X-API-Key</code> header without a browser session.</p>
            <ul>
                <li><strong>Create:</strong> Give the key a name and a role — <em>superadmin</em>, <em>admin</em>, <em>simple</em>, or <em>guest</em>. The raw key is shown <strong>once</strong> at creation — copy it immediately.</li>
                <li><strong>Revoke / Enable:</strong> Toggle a key inactive without deleting it. Revoked keys are rejected immediately.</li>
                <li><strong>Delete:</strong> Permanently removes the key.</li>
                <li><strong>Role scope:</strong> Keys inherit the same role-hierarchy rules as browser users. An API key with <em>admin</em> role cannot access <em>superadmin</em>-only endpoints (backup, restore, event prune). Key the role as low as the integration actually needs.</li>
            </ul>
            <p>Sort the key list by clicking any column header. Sort preference is saved automatically. See the interactive API reference at <code>/api/docs</code> for all available endpoints.</p>

            <h3>Rate Limits for Sensitive Endpoints</h3>
            <p>Certain endpoints have additional per-IP rate limits on top of the global API limit:</p>
            <ul>
                <li><strong>User creation</strong> (<code>POST /api/users</code>): max <strong>10 per 15 minutes</strong>.</li>
                <li><strong>Database backup</strong> (<code>GET /api/system/backup</code>): max <strong>10 per hour</strong>.</li>
                <li><strong>Database restore</strong> (<code>POST /api/system/restore</code>): max <strong>3 per hour</strong>.</li>
                <li><strong>AI evaluation test</strong> (<code>POST /api/system/ai-test</code>): max <strong>10 per minute</strong>.</li>
            </ul>
            <p>Hitting any of these limits returns HTTP <strong>429 Too Many Requests</strong>. The response body includes a plain-English message with the window duration.</p>

            <h3>Audit Log Integrity</h3>
            <p>All event log entries are written exclusively by server-side route handlers. There is no client-facing endpoint for writing log entries — this ensures the audit trail cannot be forged or tampered with from the browser.</p>

            <h3>2. API Call Log</h3>
            <p>Every request authenticated via an API key is recorded with: key name, HTTP method, full endpoint URL (including query parameters), origin IP, <strong>geographic location</strong> (city and country resolved from the IP), user agent, and HTTP response code.</p>
            <ul>
                <li><strong>Sort:</strong> Click any column header — Timestamp, Key Name, Method, Endpoint, Origin IP, or Status — to sort. Direction and column are saved automatically.</li>
                <li><strong>Filter:</strong> Click <em>Filters</em> to expand the filter panel. Narrow results by key, method, endpoint text, and date range, then click <em>Apply</em>. Active filter fields are highlighted with a blue border.</li>
                <li><strong>Rows per page:</strong> Use the selector in the pagination bar to change how many rows are shown. Your choice is saved automatically.</li>
                <li><strong>Download JSON:</strong> Export all records matching the current filters as a <code>.json</code> file. The download includes every matching entry (no pagination limit) in the active sort order.</li>
                <li><strong>Call detail:</strong> Rows that include query parameters, path parameters, or a request body display a small round button in the action column. Click it to expand an inline detail panel showing up to three blocks — <em>Path Params</em>, <em>Query Params</em>, and <em>Request Body</em> — each formatted as JSON. Sensitive fields (e.g. <code>password</code>, <code>token</code>, <code>api_key</code>) are automatically masked as <code>***</code> before storage. Rows with no parameters show no button.</li>
                <li><strong>Refresh:</strong> Reload the log to see the latest entries.</li>
                <li><strong>Purge:</strong> Opens a single confirmation dialog where you enter the number of days to keep and type <em>PURGE</em> to confirm. Entries older than the specified threshold are permanently deleted.</li>
            </ul>
        `
    },

    // --- User Management ---
    "users": {
        title: "User Roles & Security",
        body: `
            <p>Manage access to {{appname}}.</p>
            <h3>Roles</h3>
            <ul>
                <li><strong>Guest:</strong> Read-only access.</li>
                <li><strong>Simple:</strong> Can view dashboard and send notifications. Restricted from configuration pages.</li>
                <li><strong>Admin:</strong> Full access to manage Members, Skills, Forms, and Users.</li>
                <li><strong>Super Admin:</strong> (Environment User) Has access to everything, including Database Restore and Log Purging.</li>
            </ul>
            <h3>Role Hierarchy Enforcement</h3>
            <p>Users can only manage accounts at a <strong>lower</strong> role level than their own. This means:</p>
            <ul>
                <li>An <strong>Admin</strong> can create, edit, or reset passwords for <em>Simple</em> and <em>Guest</em> accounts — but cannot modify other Admin accounts or the Super Admin account.</li>
                <li>No user can promote another account to a role <strong>equal to or higher</strong> than their own. For example, an Admin cannot create a new Admin or Super Admin.</li>
                <li>Only the <strong>Super Admin</strong> can manage all other accounts, including other Admins.</li>
            </ul>
            <p>Attempts to violate these rules return a clear error message and are rejected by the server.</p>
            <h3>Security</h3>
            <p>Users are automatically <strong>Blocked</strong> after a configurable number of failed login attempts (set via <code>MAX_LOGIN_ATTEMPTS</code> in the environment configuration, default 5). An admin must manually uncheck "Blocked" in the Edit User modal to restore access.</p>
        `
    },

    // --- Third Party Services ---
    "third-parties": {
        title: "WhatsApp Integration",
        body: `
            <p>Connects the server to a real WhatsApp account to send skill expiry notifications directly to members' phones.</p>

            <h3>1. Setup</h3>
            <ol>
                <li>Click <strong>Start Service</strong> to launch the headless browser.</li>
                <li>Wait for a <strong>QR Code</strong> to appear, then scan it using <em>Linked Devices</em> in your mobile WhatsApp app.</li>
                <li>Once connected, the status indicator turns <strong>Green (Ready)</strong> and shows your account name and number.</li>
            </ol>

            <h3>2. Connection Status</h3>
            <ul>
                <li><strong style="color:#6c757d;">Disconnected:</strong> Service is stopped. Click <em>Start Service</em> to begin.</li>
                <li><strong style="color:#fd7e14;">Initializing / QR Ready:</strong> Browser is starting up or waiting for QR scan.</li>
                <li><strong style="color:#fd7e14;">Reconnecting:</strong> Connection was lost unexpectedly. The service is automatically retrying (5 s → 15 s → 60 s → 5 min intervals). No action needed.</li>
                <li><strong style="color:#28a745;">Ready:</strong> Connected and able to send messages.</li>
            </ul>

            <h3>3. Automatic Resilience</h3>
            <ul>
                <li><strong>Auto-Reconnect:</strong> If the connection drops, the service retries automatically using an exponential backoff schedule. You do not need to click <em>Start Service</em> again unless the status stays stuck for an extended period.</li>
                <li><strong>Message Queue:</strong> Notifications triggered while disconnected are held in a server-side queue and delivered automatically once the connection is restored — up to 3 retry attempts per message.</li>
            </ul>

            <h3>4. Preferences</h3>
            <p><strong>Auto-disconnect:</strong> If enabled, logging out of the web app will automatically destroy the WhatsApp session. Recommended for shared computers — you will need to re-scan the QR code on the next login.</p>
        `
    },

    // --- Reports ---
    "reports": {
        title: "Reporting Console",
        body: `
            <p>Generate, print, and export compliance and verification reports. All reports respect your configured timezone and date format.</p>

            <h3>Competency Reports</h3>
            <ul>
                <li><strong>By Member:</strong> All expiring skills grouped per person. Useful for individual follow-up conversations.</li>
                <li><strong>By Skill:</strong> All affected members grouped per competency. Useful for planning training blocks.</li>
                <li><strong>Planned Sessions:</strong> A timeline of future in-person training sessions scheduled in the Training Planner.</li>
                <li><strong>Critical Overdue:</strong> Members with expired or imminently expiring <em>Critical</em> skills — the highest-priority action list.</li>
                <li><strong>Compliance Matrix:</strong> A full member × skill grid showing compliance status at a glance. With the six-month skills report as the data source, a skill not in the report shows <strong>6m+</strong> (not due within six months) instead of Missing.</li>
                <li>With the six-month skills report, due dates show the month only ("Nov 2026", "Lapsed"), and a note warns when the days threshold goes beyond six months.</li>
                <li>A red note in the report header means some names in the skills report aren't matched to a member and are left out of the report — match them on <strong>Skills Data Source</strong>.</li>
                <li><strong>Verification History:</strong> A chronological record of completed Live Form submissions and outcomes.</li>
                <li><strong>Training Attendance:</strong> Attendance records for past in-person training sessions.</li>
            </ul>

            <h3>Survey Reports</h3>
            <ul>
                <li><strong>Survey Participation Overview:</strong> All published survey campaigns with sent/responded counts and response rate percentage.</li>
                <li><strong>Survey Response Log:</strong> A chronological log of individual survey submissions for a configurable lookback period. Anonymous survey respondents are shown as <em>Anonymous</em>.</li>
            </ul>

            <h3>Quiz Reports</h3>
            <ul>
                <li><strong>Quiz Performance:</strong> For each Quiz Game with activity in a configurable lookback period — sessions run, members/teams invited vs. submitted, average/best/worst score, and that game's most-missed questions (lowest correct-answer rate) across both individual sessions and team setups.</li>
            </ul>

            <h3>AMS Availability Reports</h3>
            <p>Built from the AMS data imported in System Tools → AMS Availability. Every report has a <strong>From / To</strong> date range and ends with a chart. When you select one, the description shows the first and last day of the AMS data stored, so you know which range has data. <strong>Only duty time is counted</strong>: weekdays 17:30–06:30, all weekend and all public holidays — AMS statuses outside duty time are not considered. Status changes shorter than 60 seconds are ignored.</p>
            <ul>
                <li><strong>Availability by Member:</strong> % of duty time each member was available, per month or week, ordered by name or most available, with hours per status. Time responding to or at an incident counts as available; Standby is shown separately.</li>
                <li><strong>Crew Cover:</strong> how many members were available at the same time — average crew, share of duty time with at least the <em>Minimum crew</em>, a day-and-hour heatmap and the longest stretches below the minimum.</li>
                <li><strong>Incident Turnouts:</strong> callouts during duty time worked out from the incident statuses, with turnouts, share of callouts and average time from responding to arriving per member.</li>
                <li>Periods without imported AMS data show as <em>no data</em>, never as unavailable.</li>
                <li><strong>PDF file name</strong> includes the report, date range, grouping and order the report was run with — e.g. <code>AMS-Availability_2026-01-01_to_2026-11-30_monthly_by-availability.pdf</code>.</li>
            </ul>

            <h3>Export Options</h3>
            <ul>
                <li><strong>Print:</strong> Opens the browser print dialog with an A4-optimised layout.</li>
                <li><strong>Export PDF:</strong> Generates and downloads a PDF directly without opening the print dialog.</li>
            </ul>
        `
    },
    
    // --- Dynamic Form Views ---
    "forms-view-live": {
        title: "Member Verification - Live Mode",
        body: `
            <p><strong>Member Action Required:</strong> You are accessing a secure verification form linked to your OSM competency record.</p>
            <ul>
                <li><strong>Tracking:</strong> Your progress and submission are tracked. Ensure the name displayed matches your own.</li>
                <li><strong>Required Fields:</strong> Questions marked with a red asterisk (*) must be answered to submit.</li>
                <li><strong>Attempts:</strong> Note the 'Max Attempts' allowed. If you fail to meet the passing threshold, the attempt is logged, and you may be prompted to try again immediately.</li>
                <li><strong>Your results:</strong> for some forms, after you pass you can reopen this link to see your score and answers, until the time shown on the page. After that the results are no longer available.</li>
            </ul>
        `
    },
    "forms-view-preview": {
        title: "Form Preview Mode",
        body: `
            <p><strong>Admin View:</strong> You are previewing the form layout and scoring logic.</p>
            <ul>
                <li><strong>No Data Saved:</strong> Submitting this form will NOT create a record or update any member skills.</li>
                <li><strong>Validation:</strong> Use this mode to verify that HTML formatting in descriptions and question point weights are correct.</li>
                <li><strong>Scoring Test:</strong> You can fill out the form to verify that the automatic pass/fail alerts behave as expected.</li>
            </ul>
        `
    },
    "forms-view-review": {
        title: "Submission Review - Admin Mode",
        body: `
            <p><strong>Reviewing Member Results:</strong> This mode allows you to evaluate an automated submission result.</p>
            <ul>
                <li><strong>Color Coding:</strong> 
                    <span style="background:#d4edda; padding:0 4px;">Green</span> indicates a correct match; 
                    <span style="background:#f8d7da; padding:0 4px;">Red</span> indicates an error.
                </li>
                <li><strong>Reference Answers:</strong> Admins can see the 'Correct' key below member answers to facilitate manual grading of text fields.</li>
                <li><strong>AI Evaluation:</strong> Paragraph answers show the AI's suggested points and reasoning. A yellow <strong>Review suggested</strong> tag means the AI was not confident in that score — read the answer yourself before accepting.</li>
                <li><strong>Management Bar:</strong> Use the black bar at the top to <strong>Accept</strong> (verify skill), <strong>Reject</strong> (optionally generate a fresh retry link), or <strong>Archive</strong> (remove from active list).</li>
            </ul>
        `
    },

    // --- Dynamic Survey Views ---
    "surveys-view-live": {
        title: "Anonymous Survey - Live Mode",
        body: `
            <p><strong>Member Action Required:</strong> You are accessing a secure survey.</p>
            <ul>
                <li><strong>Anonymity Guarantee:</strong> Your responses are completely anonymous. Your tracking code is used only to mark that you have completed the survey and is immediately discarded before your answers are saved.</li>
                <li><strong>Required Fields:</strong> Questions marked with "(required)" must be answered to submit.</li>
            </ul>
        `
    },
    "surveys-view-preview": {
        title: "Survey Preview Mode",
        body: `
            <p><strong>Admin View:</strong> You are previewing the survey layout.</p>
            <ul>
                <li><strong>No Data Saved:</strong> Submitting this form will NOT record any answers.</li>
                <li><strong>Validation:</strong> Use this mode to verify your question wording, required flags, and layout before publishing to the brigade.</li>
            </ul>
        `
    },

    // --- Profile ---
    "profile": {
        title: "My Profile & Security Settings",
        body: `
            <p>Manage your own account credentials and two-factor authentication.</p>

            <h3>1. Profile Details</h3>
            <ul>
                <li><strong>Name &amp; Email:</strong> Update your display name and login email address.</li>
                <li><strong>Change Password:</strong> Enter your current password, then your new password twice to confirm. Passwords are stored using a secure one-way hash.</li>
            </ul>

            <h3>2. Two-Factor Authentication (MFA)</h3>
            <ul>
                <li><strong>Enable MFA:</strong> Click <em>Set Up MFA</em> to generate a QR code. Scan it with an authenticator app (Google Authenticator, Authy, etc.). Enter the 6-digit code to confirm and activate.</li>
                <li><strong>Disable MFA:</strong> Re-enter your current password to remove the second factor from your account.</li>
                <li>MFA is applied at login — after entering your password you will be asked for the current 6-digit code from your app.</li>
            </ul>

            <h3>3. Session Timeout</h3>
            <p>Your login session automatically expires after <strong>8 hours</strong> of inactivity. When this happens you will be redirected to the login page. This limit protects against unattended browser sessions on shared or public computers and cannot be changed per-user.</p>
        `
    },

    // --- Knowledge Base ---
    "knowledgebase": {
        title: "Knowledge Base",
        body: `
            <p>The <strong>Knowledge Base</strong> lets you upload, organise, and share documents with brigade members — no login required to view them.</p>

            <h3>1. Categories</h3>
            <ul>
                <li><strong>Add:</strong> Click <em>+ Add</em> in the Categories panel to create a root or sub-category. The document count badge next to each folder reflects the current filter.</li>
                <li><strong>Select:</strong> Click any category to filter the document list on the right. Click <em>All Documents</em> to see everything.</li>
                <li><strong>Edit / Delete:</strong> Hover over a category name to reveal the edit and delete icons. On mobile, they are always visible.</li>
                <li>Deleting a category re-parents its sub-categories and leaves its documents as <em>Uncategorized</em>.</li>
            </ul>

            <h3>2. Filtering</h3>
            <ul>
                <li>Use the <strong>Filters</strong> bar to narrow the document list by title, description, or active/disabled status.</li>
                <li>Click <strong>Apply</strong> to activate the filters. The category tree document counts update to reflect the filtered set.</li>
                <li>Click <strong>Reset</strong> to clear all filters and restore the full list.</li>
            </ul>

            <h3>3. Uploading Documents</h3>
            <ul>
                <li>Click <strong>Upload Document</strong> and fill in the title, optional description, category, and expiry date.</li>
                <li>When you select a file, the <strong>Title</strong> field is automatically pre-filled from the filename — hyphens and underscores are replaced with spaces and the extension is stripped. You can edit the title before saving.</li>
                <li>Choose a category — <strong>Documents</strong> (PDF, Word, RTF, TXT, Markdown), <strong>Spreadsheets</strong> (Excel), or <strong>Images</strong> (PNG, JPG, BMP) — before clicking Choose File; this narrows the file picker to that category's types. Maximum 50 MB per upload. File content is validated against the declared type — renaming an unsupported file to e.g. <code>.pdf</code> will be rejected.</li>
                <li><strong>Disk space requirement:</strong> The server checks available disk space before accepting any upload. If the server has less than <strong>100 MB</strong> free, the upload is rejected with an "Insufficient Storage" error. This only applies to the <em>local</em> storage backend — cloud storage (S3/GCS) manages its own capacity. If you see this error, contact your system administrator to free up disk space.</li>
                <li>The <strong>Expiry date</strong> defaults to today + the configured number of days (set via <code>KB_DEFAULT_EXPIRY_DAYS</code> in <code>.env</code>, default 365). Expired documents are flagged in red for admin review and their public link stops working automatically (see Section 5).</li>
                <li>A unique GUID link is generated automatically — share it with members so they can view or download the document without logging in.</li>
                <li>The category field pre-selects the category currently active in the left tree.</li>
            </ul>

            <h3>4. Sharing with Members</h3>
            <ul>
                <li>Click <strong>Copy Link</strong> on any document to copy the public URL to your clipboard.</li>
                <li>Click <strong>View</strong> to preview the document as members will see it. PDFs, plain text (.txt), and images display inline; Word, Excel, RTF, and Markdown offer a download, plus Google Docs Viewer for Word/Excel on public servers.</li>
                <li>The link looks like: <code>/knowledgebase/4A04912E-...</code> — only someone who has the link can access the document.</li>
            </ul>

            <h3>5. Expiry &amp; Review</h3>
            <ul>
                <li>Documents flagged as expired show a red <strong>EXPIRED</strong> badge in the document table and a red <code>!N</code> count in the category tree.</li>
                <li>Open the <strong>Edit</strong> modal to extend the expiry date, replace the file content, or renew the public link.</li>
                <li>Once expired, the public link stops working automatically — viewing, downloading, and any <code>{{kb}}</code> links inserted into forms or surveys all show "Document Not Available". Admins can still see and manage the document from this page at any time.</li>
            </ul>

            <h3>6. Managing Documents</h3>
            <ul>
                <li><strong>Active toggle:</strong> Disable a document to make it temporarily inaccessible without deleting it.</li>
                <li><strong>Edit:</strong> Update the title, description, category, or expiry date.</li>
                <li><strong>Replace File:</strong> Inside the Edit modal, attach a new file to overwrite the stored content. The document's ID, public link, and storage key remain unchanged — only the bytes are replaced.</li>
                <li><strong>Missing file recovery:</strong> If the Edit modal shows an amber <em>File not found in storage</em> warning (e.g. after a database-only restore), the document record is intact but the physical file is absent. Select a replacement file in the Replace File section and save to restore access.</li>
                <li><strong>Renew Link:</strong> Inside the Edit modal, click <em>Renew Link</em> to rotate this document's GUID. Its current public link stops working immediately; a new URL is generated. Use this when a link has been shared with unintended recipients.</li>
                <li><strong>Delete:</strong> Permanently removes the document and its file. The link will stop working immediately.</li>
            </ul>

            <h3>7. Embedding Links in Forms &amp; Surveys</h3>
            <ul>
                <li>When editing a form or survey, use the green <strong>KB Link</strong> button at the start of any TinyMCE toolbar to insert a link to a Knowledge Base document.</li>
                <li>The link is stored as a placeholder using the document's integer ID — not the slug — so it automatically updates if the document's public link is rotated.</li>
            </ul>

            <h3>8. Rotating Links (Security)</h3>
            <ul>
                <li><strong>Per-document:</strong> Use the <em>Renew Link</em> button in the Edit modal to rotate one document's link.</li>
                <li><strong>All documents at once:</strong> Go to <strong>System Tools → Rotate Document Links</strong> and type <code>ROTATE</code> to confirm. Every document is assigned a new GUID immediately. Links embedded in forms and surveys are <em>not</em> affected — they resolve dynamically via document ID.</li>
            </ul>
        `
    },

    // --- Quiz Games ---
    "quiz-games": {
        title: "Quiz Games Management",
        body: `
            <p>Build quiz games for social learning sessions run in the social room. The layout matches <em>Manage Forms</em> — a list of games on the left, and a question editor on the right.</p>

            <h3>1. Creating a Game</h3>
            <ul>
                <li>Click <strong>+ Add Game</strong>, give it a name and optional description.</li>
                <li><strong>Score-based:</strong> Self-paced — behaves just like a Form: any mix of Paragraph, Single Choice, Checkboxes, or Yes/No questions, each worth a configurable number of points. Answer whenever, submit once.</li>
                <li><strong>Timed:</strong> Always played live, host-driven — even solo or as one team — via a launched host screen. Every question is a fixed 4-choice question with its own time limit; the host controls when each question starts and moves to the next, and everyone answers it at the same time. Scored on speed plus correctness (answering instantly earns full points; answering right at the deadline earns half; a wrong answer or a timeout earns nothing).</li>
                <li>The <strong>Type</strong> can only be changed while the game has no questions yet — remove all questions first if you need to switch.</li>
                <li><strong>Active:</strong> Disable a game to hide it from use without deleting its questions.</li>
            </ul>

            <h3>2. Building Questions</h3>
            <ul>
                <li>Use the toolbar at the bottom of the editor to add questions — Score-based games offer all four question types; Timed games only offer 4-choice questions.</li>
                <li>Drag the <strong>☰</strong> handle to reorder questions.</li>
                <li>Mark the correct answer directly on each option (or Yes/No for boolean questions).</li>
                <li><strong>Paragraph questions</strong> are graded by the AI chosen in <em>System Tools &rarr; AI</em>, against the <strong>Reference Answer</strong> — write the key points a full-marks answer contains. Without a reference answer, or while AI evaluation is off, a Paragraph question scores no points.</li>
                <li><strong>Timed games:</strong> set a <strong>Time Limit</strong> per question — this drives the countdown and the speed-based scoring when played. Each of the 4 answer slots always carries the same number and colour — 1 Green, 2 Light Blue, 3 Red, 4 Yellow — matching the buttons players see during play.</li>
                <li>The header shows <strong>Max Score Achievable</strong> (score-based) or <strong>Total Time</strong> (timed) as you build.</li>
                <li>Click <strong>Save</strong> in the toolbar to persist your changes.</li>
            </ul>

            <h3>3. Editor Toolbar</h3>
            <ul>
                <li><strong>Preview</strong> (Score-based only) — opens a read-only window showing exactly how the questions will appear, with correct answers highlighted. Prompts to save first if you have unsaved changes.</li>
                <li><strong>Test</strong> (Score-based only) — opens a scoring simulator so you can answer the current (even unsaved) questions and check the point weighting works as expected. When AI evaluation is on, Paragraph answers are graded by AI too, showing the points and reasoning.</li>
                <li><strong>Start Single</strong> — starts an individual play session (either game type); an access code is always generated for each selected member, and an optional checkbox in the modal controls whether an invitation email is sent for each one. See <em>Live Quiz &rarr; Single Sessions</em> for tracking results.</li>
                <li><strong>Start Teams</strong> — opens the drag-and-drop team builder to organize members into teams. Each team plays together on the captain's device, and the score is attributed to the team. See <em>Live Quiz &rarr; Team Setups</em>.</li>
                <li><strong>Export</strong> — downloads the game's name, description, type, and full question bank as a <code>.json</code> file.</li>
                <li><strong>Import</strong> — loads a previously exported <code>.json</code> file into the editor. Nothing is saved until you click <strong>Save</strong>.</li>
            </ul>

            <p style="color:var(--text-muted); font-size:0.85em;">To run the game, go to <em>Live Quiz</em> and click <strong>Launch</strong> on the session or team setup — a Score game opens a live leaderboard; a Timed game opens the host screen.</p>
        `
    },
    // --- Booking Events ---
    "bookings-manage": {
        title: "Booking Templates",
        body: `
            <p>Set up booking events where members pick an appointment slot — for example the annual nurse health screening. Configure a template here, then <strong>Publish</strong> it as a live event.</p>

            <h3>1. Event details</h3>
            <ul>
                <li><strong>Location</strong> and <strong>Contact info</strong> are shown on the booking page.</li>
                <li><strong>Information for members</strong> — instructions such as what to bring.</li>
            </ul>

            <h3>2. Days &amp; slots</h3>
            <ul>
                <li>Set the <strong>slot length</strong> and how many <strong>places per slot</strong> (usually 1).</li>
                <li>Add each day with one or more <strong>time windows</strong> — use two windows to leave a lunch break. A new window starts where the previous one ends; adjust it as needed.</li>
                <li>Slots are generated automatically; the preview shows every slot and warns about past dates, duplicates and overlapping windows.</li>
                <li>All dates and times are local to the brigade's timezone.</li>
            </ul>

            <h3>3. Information to collect</h3>
            <ul>
                <li>The member's name is always recorded. Add questions such as a phone number, and mark them <strong>Required</strong> if needed.</li>
            </ul>

            <h3>4. Publishing</h3>
            <ul>
                <li><strong>Personal links</strong> — each member gets their own link and is identified automatically.</li>
                <li><strong>General link</strong> — one shared link (e.g. for a group chat); members pick their name when booking.</li>
                <li><strong>Show names</strong> lets members see who booked each slot; <strong>Members can change or cancel</strong> lets them move or cancel their own booking.</li>
                <li><strong>Bookings per member</strong> sets how many slots each member may book (1–20). It can be changed for each event when publishing.</li>
                <li>When publishing you choose the members to invite and whether to notify them by email and/or WhatsApp. Each member is only contacted on channels their notification preference allows.</li>
            </ul>

            <h3>5. Re-using a template</h3>
            <ul>
                <li><strong>Duplicate</strong> copies everything except the dates — add the new days and save.</li>
                <li><strong>Export</strong> (download icon) saves the template — details, days, questions and publishing defaults — as a JSON file, e.g. to copy it to another OpReady server.</li>
                <li><strong>Import</strong> (upload icon) loads such a file into the editor; nothing changes until you click <strong>Save</strong> (which replaces the open template, or creates a new one after <strong>+ Add Template</strong>).</li>
                <li>Deleting a template never affects events already published from it.</li>
            </ul>
        `
    },
    "bookings-view": {
        title: "Booking Your Slot",
        body: `
            <ul>
                <li>If you opened a shared link, first <strong>select your name</strong> from the list.</li>
                <li>Tap a free slot, fill in any details asked for, and press <strong>Book this slot</strong>.</li>
                <li>Your appointment then appears at the top. If the organiser allows it, you can <strong>Change</strong> or <strong>Cancel</strong> it until bookings close.</li>
                <li>Some events let you book more than one slot — the page shows how many more you can book, and each appointment has its own Change and Cancel buttons.</li>
                <li>Slots marked <strong>Full</strong> or <strong>Started</strong> can't be booked.</li>
                <li>All times are local to where the appointments take place.</li>
                <li>Need help or a change after bookings close? Contact the organiser shown at the top of the page.</li>
            </ul>
        `
    },
    "live-bookings": {
        title: "Booking Events",
        body: `
            <p>All published booking events. Create and publish new events from <strong>Manage Bookings</strong> (booking templates).</p>
            <h3>Status</h3>
            <ul>
                <li><strong>Open</strong> — members can book, change and cancel (if allowed).</li>
                <li><strong>Locked</strong> — members can view the event but not change anything.</li>
                <li><strong>Disabled</strong> — the booking link shows "currently unavailable".</li>
                <li><strong>Archived</strong> — the link no longer works, permanently.</li>
            </ul>
            <h3>Actions</h3>
            <ul>
                <li><strong>Open</strong> shows the event dashboard; <strong>Copy link</strong> copies a general event's shared link.</li>
                <li><strong>Delete</strong> is only available once an event is archived.</li>
                <li>Filter by name, status, link type or event dates. Sorting and rows per page are remembered.</li>
            </ul>
        `
    },
    "data-source": {
        title: "Skills Data Source",
        body: `
            <p>Where skill expiry data comes from when the app reads the <strong>Skills Expiring in the Next Six Months</strong> PDF report.</p>
            <h3>Current Report</h3>
            <ul>
                <li>The newest accepted report is the data used everywhere (dashboard, notifications, reports).</li>
                <li><strong>Out of date</strong> appears when the report is older than the configured number of days — upload a newer one.</li>
                <li>The report lists only skills that are lapsed or expire within six months, by month. A skill not in the report is current for more than six months.</li>
                <li><strong>Automatic pickup</strong> shows where new reports are collected from, if anywhere. <strong>Check Source Now</strong> looks for a new one immediately.</li>
                <li>A name cut in two by a page break in the PDF is joined back automatically; the report's warnings say which names were joined.</li>
            </ul>
            <h3>Member Name Matching</h3>
            <ul>
                <li>The report uses full names (e.g. "Luke Skywalker"). Each name must be linked to a member — skills of an unmatched name are not counted for anyone.</li>
                <li>Names match automatically when exactly one member has the same surname and first initial. <strong>Needs review</strong> means several members fit; <strong>Not found</strong> means none does.</li>
                <li>Use <strong>Match</strong> / <strong>Change</strong> to pick the member. New members must be added in Manage Members first. <strong>Unlink</strong> removes your choice so automatic matching applies again.</li>
                <li>Matches are remembered for future reports. If the member only has an initial as first name, the full first name from the report is saved.</li>
            </ul>
            <h3>Upload a Report</h3>
            <ul>
                <li>Choose or drop the PDF and click <strong>Upload Report</strong>. It is checked first — a file that isn't a readable report is refused and nothing changes.</li>
                <li>Uploading the same file again changes nothing. A report older than the current one asks for confirmation.</li>
            </ul>
            <h3>Report History</h3>
            <ul>
                <li><strong>Download</strong> gets the original PDF. <strong>Delete</strong> removes a report; deleting the current one makes the previous report current again.</li>
                <li>Uploads, imports, refusals and deletions are recorded in the Event Log.</li>
            </ul>
        `
    },
    "bookings-dashboard": {
        title: "Booking Event Dashboard",
        body: `
            <p>Everything about one booking event: who has booked, who hasn't, and the controls to manage it.</p>
            <h3>Controls</h3>
            <ul>
                <li><strong>Locked</strong> — stop members booking, changing or cancelling. You can still edit bookings here.</li>
                <li><strong>Booking link enabled</strong> — switch the link off temporarily.</li>
                <li><strong>Send reminders</strong> — email/WhatsApp everyone who hasn't booked (only while open).</li>
                <li><strong>Archive</strong> — closes the event for good; the link never works again. <strong>Delete</strong> is then available.</li>
            </ul>
            <h3>Bookings</h3>
            <ul>
                <li><strong>Book</strong> / <strong>Change</strong> — book or move a member's slot on their behalf (e.g. after a phone call). Required answers are optional here.</li>
                <li>Each row in <strong>Booked</strong> is one booking. When members may book more than one slot, <strong>Book another</strong> adds an extra booking — admins are not limited by the maximum.</li>
                <li><strong>Cancel booking</strong> frees the slot. <strong>Copy link</strong> copies a member's personal link (personal events).</li>
            </ul>
            <h3>Booking sheet</h3>
            <ul>
                <li>The schedule for the day, with every slot, who booked it and their answers — ready to hand to the organiser or nurse.</li>
                <li>Use <strong>Print</strong> or <strong>Export PDF</strong>. Times are local to the brigade's timezone.</li>
            </ul>
        `
    },
    "quiz-preview": {
        title: "Quiz Preview Mode",
        body: `
            <p><strong>Admin View:</strong> This shows how a Score-based game's questions will appear, with correct answers highlighted for your reference.</p>
            <ul>
                <li>Nothing on this page is saved or submitted — it's read-only.</li>
                <li>Close this window to return to the editor.</li>
            </ul>
        `
    },

    // --- Live Quiz ---
    "live-quiz": {
        title: "Live Quiz: Sessions & Team Setups",
        body: `
            <p>Track quiz sessions and team setups started from <em>Quiz Games</em>. This page has two tabs.</p>
            <p style="color:var(--text-muted); font-size:0.85em;">Every player and team gets a short 6-character code (shown in Results / Teams below, and on the host screen's lobby). Instead of sending a link, tell people to go to <strong>/quiz</strong> and type it in.</p>
            <h3>1. Single Sessions tab</h3>
            <ul>
                <li>Each session is one "run" of a game (either type) for a chosen set of members, played individually — a snapshot of the game's questions is frozen at the moment the session starts. A Score/Timed badge shows which type.</li>
                <li><strong>Launch:</strong> opens a standalone, full-screen window for running the game. For a <strong>Score</strong> session, it's a live leaderboard that refreshes every 10 seconds as members submit — each member still waiting to submit shows their big, bold join code in place of a status badge (so they can join straight from the shared screen), which disappears once they submit and is replaced by a <strong>View</strong> button to open their answers, correct/incorrect marked, right from the leaderboard. For a <strong>Timed</strong> session, it's the host screen — see <em>Hosting a Live Timed Quiz</em> below.</li>
                <li><strong>Progress:</strong> for a <strong>Score</strong> session, shows how many invited members have submitted so far. For a <strong>Timed</strong> session, submissions only land at the very end, so this instead shows which question the live host screen is currently on (e.g. "Question 2 of 5"), or "Not started" / "Finished" before/after.</li>
                <li><strong>Archive:</strong> stops the session accepting further submissions without deleting its results.</li>
                <li><strong>Delete:</strong> permanently removes the session and all player results.</li>
            </ul>
            <h3>2. Single Session Results</h3>
            <ul>
                <li>Click <strong>Results</strong> on a session to see each invited member's status (Sent / Submitted), score, submission time, and their join code with a copy-to-clipboard button.</li>
                <li><strong>View:</strong> opens a read-only copy of a submitted member's answers, with correct answers highlighted green and incorrect ones red — only available once they've submitted.</li>
                <li><strong>Resend:</strong> re-sends the invitation email to a member who hasn't submitted yet (only available while they have an email on file) — or just give them their join code instead.</li>
                <li><strong>Refresh:</strong> reloads the player list on the spot to pick up new submissions, without returning to the sessions list.</li>
            </ul>
            <p style="color:var(--text-muted); font-size:0.85em;">To start a new session, go to <em>Quiz Games</em>, open a game (either type), and click <strong>Start Single</strong>.</p>

            <h3>3. Team Setups tab</h3>
            <ul>
                <li>Each team setup is one "run" of a game (either type), organized into named teams via a drag-and-drop builder in <em>Quiz Games</em>. Progress shows the same as Single Sessions — "X of Y submitted" for Score, or the current live question for Timed.</li>
                <li><strong>Score</strong> team setups are playable right away — the whole team answers together on the captain's device, using the team's access code, and the score is attributed to the team.</li>
                <li><strong>Timed</strong> team setups are played live — click <strong>Launch</strong> to open the host screen (see below); each team joins with its access code and answers together on the captain's device, in sync with the host.</li>
                <li><strong>Launch:</strong> same as Single Sessions — a live leaderboard for Score, the host screen for Timed.</li>
                <li>Click <strong>Teams</strong> on a setup to see each team's roster, status, score (once submitted), and access code.</li>
                <li><strong>View</strong> (once a team has submitted) — opens a read-only copy of that team's answers, with correct answers highlighted green and incorrect ones red.</li>
                <li><strong>Copy Code:</strong> copies a team's access code to the clipboard.</li>
                <li><strong>Archive</strong> / <strong>Delete</strong> work the same way as Single Sessions.</li>
            </ul>
            <p style="color:var(--text-muted); font-size:0.85em;">To set up teams, go to <em>Quiz Games</em>, open any game, and click <strong>Start Teams</strong>.</p>

            <h3>4. Hosting a Live Timed Quiz</h3>
            <ul>
                <li>Click <strong>Launch</strong> on a Timed session or team setup to open the host screen — a standalone, full-screen window meant for a shared display (projector, TV) with no side menu.</li>
                <li>The host screen first shows every invited player/team's name alongside their join code (so people can find their own code on the shared screen), and a <strong>START</strong> button. As each person actually joins (opens their code on <strong>/quiz</strong>), their entry turns green and its code disappears — a live, at-a-glance view of who's in. Starting shows question 1 to everyone at once with a live countdown.</li>
                <li>Once the timer runs out — or everyone has answered — every wrong option greys out, leaving the correct one in its original colour. Click the arrow button to reveal the leaderboard (which lists each player's/team's join code next to their name, in case anyone needs to rejoin), then <strong>Next Question</strong> to continue — this button reads <strong>Finish Quiz</strong> instead on the last question's leaderboard. This repeats until the last question, which ends the quiz and finalizes every score.</li>
                <li>If the host screen is closed and reopened (or <strong>Launch</strong> is clicked again), it always resumes from the leaderboard for the last completed question — never mid-countdown — so nothing is lost.</li>
            </ul>
        `
    },
    "quiz-join": {
        title: "Joining a Quiz",
        body: `
            <p>Enter the 6-character code you were given (by the host, on a shared screen, or in a message) to jump straight to your quiz — no link needed. This page is also reachable at the short address <strong>/quiz</strong>.</p>
            <ul>
                <li>Codes use only uppercase letters and digits — the box automatically capitalizes what you type.</li>
                <li>The same code works whether you're joining as an individual or as a team captain — you don't need to specify which.</li>
                <li>Once accepted, you're taken straight to the quiz — a Score-based game shows its questions, a Timed game waits for the host to start.</li>
            </ul>
        `
    },
    "quiz-play": {
        title: "Playing a Quiz",
        body: `
            <p>You've been sent a link (or entered a code on the <em>Join a Quiz</em> page) to play a quiz game, either individually or as a team (a team plays together on one device).</p>
            <ul>
                <li><strong>Score-based:</strong> answer each question at your own pace and click <strong>Submit Answers</strong> when done.</li>
                <li><strong>Timed:</strong> this is a live, host-driven round — wait on this page until the host starts the quiz on the shared screen. Each question then appears here with a countdown; pick an answer before time runs out. Answering faster earns more points; a wrong answer or a timeout earns none. Once revealed, the wrong options grey out so the correct one stands out, and whichever option you picked is marked "Your answer" so you can see how you did even if you chose wrong — a big tick appears on the correct option if you got it right, or a big X on your own pick if you didn't. Between questions you'll see the leaderboard (with everyone's join code, in case you get disconnected and need to rejoin) while you wait for the host to continue — the progress bar above the question switches from a per-question countdown to showing how many of the total questions are done.</li>
                <li>The score is shown immediately once submitted — for a team code, it's the whole team's score.</li>
                <li>Each quiz code can only be used once — reopening the link after submitting shows the result again, not a fresh attempt.</li>
                <li>For Timed games, if the host's screen loses connection mid-game, a "Host disconnected — waiting for them to reconnect..." banner appears here — nothing is lost, the quiz simply pauses until the host reconnects and continues.</li>
            </ul>
        `
    },

    "quiz-play-review": {
        title: "Quiz Submission Review - Admin Mode",
        body: `
            <p><strong>Reviewing Submitted Answers:</strong> This is a read-only view of one member's or team's submitted quiz, opened from the <strong>View</strong> action in Live Quiz results.</p>
            <ul>
                <li><strong>Color Coding:</strong>
                    <span style="background:#d4edda; padding:0 4px;">Green</span> indicates a correct answer;
                    <span style="background:#f8d7da; padding:0 4px;">Red</span> indicates an incorrect one.
                </li>
                <li>A dashed green outline marks the correct option when a different one was chosen.</li>
                <li>Paragraph answers show the <strong>AI score and reasoning</strong> when the AI graded them, with a <strong>Review suggested</strong> tag when it was unsure. Quiz scores can't be adjusted by hand.</li>
                <li>"Not graded by AI" means AI evaluation was off (or failed) when the quiz was submitted, so the answer earned no points.</li>
            </ul>
        `
    },

    // --- Default / Fallback ---
    "default": {
        title: "Help",
        body: "<p>Welcome to {{appname}}. Please navigate to a specific page to see context-aware help here.</p>"
    }
};

// --- LOGIC: Inject Button and Modal ---
(function () {
    const path = window.location.pathname;
    const params = new URLSearchParams(window.location.search);
    let key = "default";

    // Standard routing
    // Public booking page (/booking/<guid>) — checked first: a GUID could contain any letters
    if (path.startsWith("/booking/") || path.includes("bookings-view")) key = "bookings-view";
    else if (path === "/" || path.endsWith("index.html")) key = "index";
    else if (path.includes("members")) key = "members";
    else if (path.includes("skills")) key = "skills";
    else if (path.includes("templates")) key = "templates";
    else if (path.includes("backup-restore")) key = "backup-restore";
    else if (path.includes("api-management")) key = "api-management";
    else if (path.includes("system-tools")) key = "system-tools";
    else if (path.includes("event-log")) key = "event-log";
    else if (path.includes("users")) key = "users";
    else if (path.includes("profile")) key = "profile";
    else if (path.includes("third-parties")) key = "third-parties";
    else if (path.includes("training-planner")) key = "training-planner";
    else if (path.includes("forms-manage")) key = "forms-manage";
    else if (path.includes("reports")) key = "reports";
    else if (path.includes("live-forms")) key = "live-forms";
    else if (path.includes("statistics")) key = "statistics";
    else if (path.includes("surveys-manage")) key = "surveys-manage";
    else if (path.includes("live-surveys")) key = "live-surveys";
    else if (path.includes("surveys-tracking")) key = "surveys-tracking";
    else if (path.includes("surveys-results")) key = "surveys-results";
    else if (path.includes("knowledgebase")) key = "knowledgebase";
    else if (path.includes("quiz-preview")) key = "quiz-preview";
    else if (path.includes("quiz-join")) key = "quiz-join";
    else if (path.includes("quiz-play")) key = "quiz-play";
    else if (path.includes("live-quiz")) key = "live-quiz";
    else if (path.includes("quiz-games")) key = "quiz-games";
    else if (path.includes("bookings-manage")) key = "bookings-manage";
    else if (path.includes("live-bookings")) key = "live-bookings";
    else if (path.includes("bookings-dashboard")) key = "bookings-dashboard";
    else if (path.includes("data-source")) key = "data-source";

    // DYNAMIC FORMS-VIEW LOGIC
    if (path.includes("forms-view")) {
        if (params.has('reviewId')) {
            key = "forms-view-review";
        } else if (params.get('preview') === 'true') {
            key = "forms-view-preview";
        } else if (params.has('code')) {
            key = "forms-view-live";
        }
    }

    // DYNAMIC QUIZ-PLAY LOGIC
    if (path.includes("quiz-play") && (params.has('reviewId') || params.has('reviewTeamId'))) {
        key = "quiz-play-review";
    }

    // DYNAMIC SURVEYS-VIEW LOGIC
    if (path.includes("surveys-view")) {
        if (params.get('preview') === 'true') {
            key = "surveys-view-preview";
        } else if (params.has('code')) {
            key = "surveys-view-live";
        }
    }

    const content = helpContent[key] || helpContent["default"];

    // Force inline styles to guarantee visibility and position
    const helpHtml = `
        <button id="globalHelpBtn" title="Get Help" 
                style="position: fixed; top: 7px; right: 20px; z-index: 9999;
                       width: 45px; height: 45px; border-radius: 50%;
                       background-color: #17a2b8; color: white; border: none; 
                       cursor: pointer; box-shadow: 0 4px 6px rgba(0,0,0,0.3); 
                       display: flex; align-items: center; justify-content: center;">
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"></circle>
                <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
                <line x1="12" y1="17" x2="12.01" y2="17"></line>
            </svg>
        </button>

        <div id="globalHelpModal" class="help-modal-overlay">
            <div class="help-modal-content">
                <button class="help-close-btn" title="Close help">
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                </button>
                <h2 style="margin-top:0; padding-right:32px; border-bottom:1px solid var(--border-color); padding-bottom:10px; color:var(--primary);">${content.title}</h2>
                <div class="help-body">${content.body}</div>
                <div class="help-modal-footer">
                    <button class="btn-secondary help-close-footer-btn" title="Close help">Close</button>
                </div>
            </div>
        </div>
    `;

    const div = document.createElement('div');
    div.innerHTML = helpHtml;
    document.body.appendChild(div);

    const btn = document.getElementById('globalHelpBtn');
    
    // Shift button down ONLY in Review Mode to clear the black administration bar
    if (key === "forms-view-review") {
        btn.style.top = "75px";
    }

    const modal = document.getElementById('globalHelpModal');
    const closeModal = () => modal.classList.remove('show');

    btn.addEventListener('click', () => modal.classList.add('show'));
    document.querySelectorAll('.help-close-btn, .help-close-footer-btn').forEach(el => {
        el.addEventListener('click', closeModal);
    });
    window.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modal.classList.contains('show')) closeModal();
    });

    // Patch {{appname}} placeholder with the configured app title
    fetch('/ui-config').then(r => r.json()).then(cfg => {
        const appName = cfg.loginTitle || 'OpReady';
        const body = document.querySelector('#globalHelpModal .help-body');
        if (body) body.innerHTML = body.innerHTML.replace(/\{\{appname\}\}/g, appName);
    }).catch(() => {});

    // --- MOBILE TOP BANNER ---
    // Pages that get the Android-style top navigation banner
    const bannerKeys = [
        'index', 'members', 'skills', 'templates', 'api-management', 'system-tools', 'backup-restore',
        'event-log', 'users', 'profile', 'third-parties', 'training-planner',
        'forms-manage', 'reports', 'live-forms', 'statistics', 'surveys-manage',
        'live-surveys', 'surveys-tracking', 'surveys-results',
        'forms-view-review', 'forms-view-preview', 'surveys-view-preview',
        'knowledgebase', 'quiz-games', 'quiz-preview', 'live-quiz', 'quiz-play-review',
        'bookings-manage', 'live-bookings', 'bookings-dashboard', 'data-source'
    ];

    // Short display titles for the banner (no app-name suffix)
    const bannerTitles = {
        'index': 'Dashboard',
        'members': 'Members',
        'skills': 'Skills',
        'templates': 'Templates',
        'api-management': 'API Management',
        'system-tools': 'System Tools',
        'backup-restore': 'Backup & Restore',
        'event-log': 'Event Log',
        'users': 'Users',
        'profile': 'My Profile',
        'third-parties': 'Third Party Services',
        'training-planner': 'Training Planner',
        'forms-manage': 'Forms Manager',
        'reports': 'Reports',
        'live-forms': 'Live Forms',
        'statistics': 'Statistics',
        'surveys-manage': 'Surveys Manager',
        'live-surveys': 'Published Surveys',
        'surveys-tracking': 'Survey Tracking',
        'surveys-results': 'Survey Results',
        'forms-view-review': 'Form Review',
        'forms-view-preview': 'Form Preview',
        'surveys-view-preview': 'Survey Preview',
        'knowledgebase': 'Knowledge Base',
        'quiz-games': 'Quiz Games',
        'quiz-preview': 'Quiz Preview',
        'live-quiz': 'Live Quiz',
        'quiz-play-review': 'Quiz Review',
        'bookings-manage': 'Booking Templates',
        'live-bookings': 'Booking Events',
        'bookings-dashboard': 'Booking Event',
        'data-source': 'Skills Data Source'
    };

    if (bannerKeys.indexOf(key) !== -1) {
        document.body.classList.add('has-mobile-banner');
        if (key === 'index') document.body.classList.add('is-home-page');

        const bannerLabel = bannerTitles[key] || content.title;
        const noBack = (key === 'index');
        const backUrls = {
            'surveys-results':  '/live-surveys.html',
            'surveys-tracking': '/live-surveys.html',
            'quiz-play-review': '/live-quiz.html',
            'bookings-dashboard': '/live-bookings.html'
        };
        const backUrl = backUrls[key] || '/';
        const backTitle = backUrl === '/' ? 'Back to Dashboard'
            : key === 'quiz-play-review' ? 'Back to Live Quiz'
            : key === 'bookings-dashboard' ? 'Back to Booking Events'
            : 'Back to Live Surveys';

        const bannerEl = document.createElement('div');
        bannerEl.id = 'mobilePageBanner';
        bannerEl.innerHTML = `
            ${noBack ? '' : `<a href="${backUrl}" id="mobileBannerBack" title="${backTitle}"
               style="display:flex;align-items:center;justify-content:center;width:48px;height:48px;text-decoration:none;border-radius:50%;flex-shrink:0;">
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
                     fill="none" stroke="#ffffff" stroke-width="2.5"
                     stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="15 18 9 12 15 6"></polyline>
                </svg>
            </a>`}
            <span id="mobileBannerTitle">${bannerLabel}</span>
            <button id="mobileBannerHelp" title="Get Help">
                <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24"
                     fill="none" stroke="currentColor" stroke-width="2.5"
                     stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="10"></circle>
                    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
                    <line x1="12" y1="17" x2="12.01" y2="17"></line>
                </svg>
            </button>
        `;
        document.body.insertBefore(bannerEl, document.body.firstChild);

        document.getElementById('mobileBannerHelp').addEventListener('click', () => {
            modal.classList.add('show');
        });
    }
})();