// public/reports/report-ams-crew-cover.js — AMS Crew Cover
(function () {
    window.ReportRegistry = window.ReportRegistry || {};
    const A = () => window.AmsReport;
    const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

    window.ReportRegistry['ams-crew-cover'] = {
        title: 'AMS — Crew Cover',
        description: 'How many members were available at the same time: average crew, how much of the duty time had at least the minimum crew, '
            + 'the weakest stretches, an average-crew heatmap by day and hour, and a chart per week or month. '
            + 'Only duty time is counted: weekdays from 17:30 to 06:30 the next morning, all weekend and all public holidays. '
            + 'AMS statuses recorded outside duty time (weekdays 06:30–17:30, except public holidays) are not considered.',
        params: [
            ...window.AmsReport.rangeParams('amscrew'),
            { key: 'groupBy', label: 'Group by', type: 'select', default: 'month', prefKey: 'rpt_amscrew_group',
                options: [{ value: 'month', label: 'Month' }, { value: 'week', label: 'Week (Mon–Sun)' }], title: 'Show crew cover per month or per week' },
            { key: 'minCrew', label: 'Minimum crew', type: 'number', default: 4, prefKey: 'rpt_amscrew_min', title: 'Number of available members needed to turn out' },
        ],
        paginate: false,
        describeData: (ui) => A().dataRangeNote(ui),
        pdfFileName: (p) => A().pdfFileName('AMS-Crew-Cover', p, [A().groupPart(p), p.minCrew ? `min-crew-${p.minCrew}` : '']),

        render: function (data, ui) {
            const R = A();
            const meta = data.meta;
            const rows = data.items || [];
            let html = R.header('AMS Crew Cover', meta, ui, `Minimum crew: <strong>${meta.minCrew}</strong>`);
            if (!meta.coveredHours) return html + R.emptyState(meta);
            const t = meta.total;

            html += `<table class="rpt-table" style="font-size:11px;"><tbody><tr>
                <td><strong>Average crew available</strong><br>${t.avgCrew === null ? '—' : t.avgCrew.toFixed(1)}</td>
                <td><strong>Duty time with ${meta.minCrew}+ available</strong><br>${R.pct(t.pctAtLeastMin)}</td>
                <td><strong>Duty hours below ${meta.minCrew}</strong><br>${R.hours(t.hoursBelowMin)} h</td>
                <td><strong>Duty hours with data</strong><br>${R.hours(t.coveredHours)} h</td>
            </tr></tbody></table>`;

            html += `<h3 style="font-size:14px; margin:0 0 6px;">Per ${meta.groupBy === 'week' ? 'week' : 'month'}</h3>
            <table class="rpt-table" style="font-size:10px;"><thead><tr>
                <th>Period</th><th style="text-align:right;">Hours with data</th><th style="text-align:right;">Avg crew</th>
                <th style="text-align:right;">Lowest</th><th style="text-align:right;">Highest</th>
                <th style="text-align:center;">${meta.minCrew}+ available</th><th style="text-align:right;">Hours below ${meta.minCrew}</th>
            </tr></thead><tbody>`;
            rows.forEach((r) => {
                html += `<tr><td style="white-space:nowrap;">${R.esc(R.periodTitle(r, ui))}</td>
                    <td style="text-align:right;">${R.hours(r.coveredHours)}</td>
                    <td style="text-align:right;">${r.avgCrew === null ? '—' : r.avgCrew.toFixed(1)}</td>
                    <td style="text-align:right;">${r.minCrew ?? '—'}</td><td style="text-align:right;">${r.maxCrew ?? '—'}</td>
                    <td style="${R.pctCellStyle(r.pctAtLeastMin)}">${R.pct(r.pctAtLeastMin)}</td>
                    <td style="text-align:right;">${R.hours(r.hoursBelowMin)}</td></tr>`;
            });
            html += '</tbody></table>';

            if (t.histPct) {
                html += `<h3 style="font-size:14px; margin:0 0 6px;">Share of duty time by number of members available</h3>
                <table class="rpt-table" style="font-size:10px;"><thead><tr>${['0', '1', '2', '3', '4', '5', '6 or more']
                    .map((h) => `<th style="text-align:center;">${h}</th>`).join('')}</tr></thead><tbody><tr>${t.histPct
                    .map((v) => `<td style="text-align:center;">${v < 0.05 ? '0%' : (v < 1 ? v.toFixed(1) + '%' : Math.round(v) + '%')}</td>`).join('')}</tr></tbody></table>`;
            }

            // Heatmap: average crew by weekday and hour
            const flat = meta.heatmap.flat().filter((v) => v !== null);
            const hmax = Math.max(1, ...flat);
            const ramp = ['#cce3fd', '#b6d5f8', '#9dc8f7', '#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac'];
            html += `<div style="page-break-inside:avoid;"><h3 style="font-size:14px; margin:0 0 6px;">Average crew available by day and hour</h3>
                <table class="rpt-table" style="font-size:8px; table-layout:fixed;"><thead><tr><th style="width:30px;"></th>`;
            for (let h = 0; h < 24; h++) html += `<th style="text-align:center; padding:2px;">${String(h).padStart(2, '0')}</th>`;
            html += '</tr></thead><tbody>';
            meta.heatmap.forEach((row, d) => {
                html += `<tr><td style="padding:2px 4px;"><strong>${DAYS[d]}</strong></td>`;
                row.forEach((v, h) => {
                    if (v === null) {
                        html += `<td style="padding:2px; background:#f2f2f2;" title="${DAYS[d]} ${h}:00 — off duty or no data"></td>`;
                    } else {
                        const i = Math.min(ramp.length - 1, Math.round((v / hmax) * (ramp.length - 1)));
                        const lowCrew = v < meta.minCrew;
                        html += `<td style="padding:2px; text-align:center; background:${ramp[i]}; color:${i >= 7 ? '#fff' : '#000'};${lowCrew ? ' outline:2px solid #f47230; outline-offset:-2px; font-weight:700;' : ''}" title="${DAYS[d]} ${h}:00 — average ${v}">${Math.round(v)}</td>`;
                    }
                });
                html += '</tr>';
            });
            html += `</tbody></table><p style="font-size:10px; color:#666; margin:-12px 0 16px;">Darker = more members available. Grey = off duty (weekdays 06:30–17:30) or no data. Cells outlined in orange average below the minimum crew of ${meta.minCrew}.</p></div>`;

            if (meta.weakest.length) {
                html += `<h3 style="font-size:14px; margin:0 0 6px;">Longest stretches below ${meta.minCrew} available</h3>
                <table class="rpt-table" style="font-size:10px;"><thead><tr><th>From</th><th>To</th><th style="text-align:right;">Duration</th><th style="text-align:right;">Lowest crew</th></tr></thead><tbody>`;
                meta.weakest.forEach((w) => {
                    html += `<tr><td>${R.esc(R.fmtDateTime(w.start, ui))}</td><td>${R.esc(R.fmtDateTime(w.end, ui))}</td>
                        <td style="text-align:right;">${R.hours(w.hours)} h</td><td style="text-align:right;">${w.lowestCrew}</td></tr>`;
                });
                html += '</tbody></table>';
            } else {
                html += `<p style="font-size:11px;">No stretch of 30 minutes or more with fewer than ${meta.minCrew} members available.</p>`;
            }

            const labels = rows.map((r) => R.periodLabel(r, meta.groupBy, ui));
            html += R.chartBlock(`Average crew available per ${meta.groupBy === 'week' ? 'week' : 'month'}`,
                R.columns(rows.map((r) => r.avgCrew), labels, { refLine: meta.minCrew, refLabel: `Minimum crew ${meta.minCrew}` }),
                R.refLegend(`Minimum crew (${meta.minCrew})`), 'Average number of members available during duty time with data. n/d = no data.');
            return html;
        },
    };
})();
