// public/reports/report-ams-turnouts.js — AMS Incident Turnouts
(function () {
    window.ReportRegistry = window.ReportRegistry || {};
    const A = () => window.AmsReport;
    const DAY_TYPES = { weekday: 'Weekday night', weekend: 'Weekend', holiday: 'Public holiday' };

    window.ReportRegistry['ams-turnouts'] = {
        title: 'AMS — Incident Turnouts',
        description: 'Callouts worked out from the AMS incident statuses (responding / arrived), with each member\'s turnouts, share of callouts '
            + 'and average time from responding to arriving, the list of callouts and a chart. '
            + 'Only duty time is counted: weekdays from 17:30 to 06:30 the next morning, all weekend and all public holidays. '
            + 'AMS statuses recorded outside duty time (weekdays 06:30–17:30, except public holidays) are not considered — callouts that start outside duty time are left out.',
        params: [
            ...window.AmsReport.rangeParams('amsto'),
            { key: 'sort', label: 'Order by', type: 'select', default: 'name', prefKey: 'rpt_amsto_sort',
                options: [{ value: 'name', label: 'Member name' }, { value: 'turnouts', label: 'Most turnouts first' }], title: 'Order of the members' },
        ],
        paginate: false,
        describeData: (ui) => A().dataRangeNote(ui),
        pdfFileName: (p) => A().pdfFileName('AMS-Turnouts', p, [A().sortPart(p)]),

        render: function (data, ui) {
            const R = A();
            const meta = data.meta;
            const rows = data.items || [];
            const callouts = meta.callouts || [];
            let html = R.header('AMS Incident Turnouts', meta, ui,
                `<strong>${callouts.length}</strong> callout${callouts.length === 1 ? '' : 's'} during duty time`);
            if (!meta.coveredHours) return html + R.emptyState(meta);

            html += `<h3 style="font-size:14px; margin:0 0 6px;">Turnouts by member</h3>
            <table class="rpt-table" style="font-size:10px;"><thead><tr>
                <th>Member</th><th style="text-align:right;">Turnouts</th><th style="text-align:center;">Share of callouts</th>
                <th style="text-align:right;">Avg time to arrive</th></tr></thead><tbody>`;
            rows.forEach((r) => {
                html += `<tr><td style="white-space:nowrap;">${R.esc(R.personName(r))}</td>
                    <td style="text-align:right;">${r.turnouts}</td>
                    <td style="${R.pctCellStyle(r.pctOfCallouts)}">${R.pct(r.pctOfCallouts)}</td>
                    <td style="text-align:right;">${R.duration(r.avgArriveSecs)}</td></tr>`;
            });
            html += `</tbody></table>
            <p style="font-size:10px; color:#666; margin:-12px 0 16px;">A callout is a group of incident statuses less than ${meta.calloutGapMinutes} minutes apart.
            Time to arrive = from the member's "Responding" status to their "Arrived" status (only when both were set).</p>`;

            if (callouts.length) {
                html += `<h3 style="font-size:14px; margin:0 0 6px;">Callouts</h3>
                <table class="rpt-table" style="font-size:9px;"><thead><tr>
                    <th>#</th><th>Started</th><th>Day</th><th style="text-align:right;">Responders</th>
                    <th style="text-align:right;">First arrival</th><th>Members</th></tr></thead><tbody>`;
                callouts.forEach((c, i) => {
                    html += `<tr><td>${i + 1}</td><td style="white-space:nowrap;">${R.esc(R.fmtDateTime(c.start, ui))}</td>
                        <td style="white-space:nowrap;">${R.esc(c.holiday || DAY_TYPES[c.dayType] || c.dayType)}</td>
                        <td style="text-align:right;">${c.responders.length}</td>
                        <td style="text-align:right;">${R.duration(c.firstArrivalSecs)}</td>
                        <td>${c.responders.map((p) => R.esc(R.personName(p))).join(', ')}</td></tr>`;
                });
                html += '</tbody></table>';
            } else {
                html += '<p style="font-size:11px;">No callouts during duty time in this period.</p>';
            }

            html += R.chartBlock('Turnouts per member',
                R.bars(rows.map((r) => ({ label: R.personName(r), value: r.turnouts })), { valueFmt: (v) => String(v) }),
                '', `Out of ${callouts.length} callout${callouts.length === 1 ? '' : 's'} during duty time.`);
            return html;
        },
    };
})();
