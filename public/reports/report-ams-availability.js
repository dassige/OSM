// public/reports/report-ams-availability.js — AMS Availability by Member
(function () {
    window.ReportRegistry = window.ReportRegistry || {};
    const A = () => window.AmsReport;

    window.ReportRegistry['ams-availability'] = {
        title: 'AMS — Availability by Member',
        description: 'Share of duty time each member was available in AMS, per week or month, ordered by member or by availability, '
            + 'with hours per status and a chart. "Available" includes time responding to or at an incident; Standby is shown separately. '
            + 'Only duty time is counted: weekdays from 17:30 to 06:30 the next morning, all weekend and all public holidays. '
            + 'AMS statuses recorded outside duty time (weekdays 06:30–17:30, except public holidays) are not considered.',
        params: [
            ...window.AmsReport.rangeParams('amsav'),
            { key: 'groupBy', label: 'Group by', type: 'select', default: 'month', prefKey: 'rpt_amsav_group',
                options: [{ value: 'month', label: 'Month' }, { value: 'week', label: 'Week (Mon–Sun)' }], title: 'Show availability per month or per week' },
            { key: 'sort', label: 'Order by', type: 'select', default: 'name', prefKey: 'rpt_amsav_sort',
                options: [{ value: 'name', label: 'Member name' }, { value: 'available', label: 'Most available first' }], title: 'Order of the members' },
        ],
        paginate: false,
        describeData: (ui) => A().dataRangeNote(ui),
        pdfFileName: (p) => A().pdfFileName('AMS-Availability', p, [A().groupPart(p), A().sortPart(p)]),

        render: function (data, ui) {
            const R = A();
            const meta = data.meta;
            const rows = data.items || [];
            let html = R.header('AMS Availability by Member', meta, ui,
                `Grouped by ${meta.groupBy === 'week' ? 'week' : 'month'} &bull; Ordered by ${meta.sort === 'available' ? 'availability' : 'member'}`);
            if (!meta.coveredHours) return html + R.emptyState(meta);
            if (!rows.length) return html + '<p style="text-align:center; color:#666;">No AMS data for anyone in this period.</p>';

            // 1. Availability % matrix (split into blocks of periods so it fits the page)
            html += '<h3 style="font-size:14px; margin:0 0 6px;">Availability (% of duty time with data)</h3>';
            const idx = meta.periods.map((_, i) => i);
            const blocks = R.chunk(idx, meta.groupBy === 'week' ? 10 : 12);
            blocks.forEach((block, bIdx) => {
                const isLast = bIdx === blocks.length - 1;
                html += '<table class="rpt-table" style="font-size:10px;"><thead><tr><th>Member</th>';
                block.forEach((i) => { html += `<th style="text-align:center;" title="${R.esc(R.periodTitle(meta.periods[i], ui))}">${R.esc(R.periodLabel(meta.periods[i], meta.groupBy, ui))}</th>`; });
                if (isLast) html += '<th style="text-align:center;">Total</th>';
                html += '</tr></thead><tbody>';
                rows.forEach((r) => {
                    html += `<tr><td style="white-space:nowrap;">${R.esc(R.personName(r))}</td>`;
                    block.forEach((i) => { const c = r.periods[i]; html += `<td style="${R.pctCellStyle(c.pct)}">${R.pct(c.pct)}</td>`; });
                    if (isLast) html += `<td style="${R.pctCellStyle(r.total.pct)}">${R.pct(r.total.pct)}</td>`;
                    html += '</tr>';
                });
                html += '<tr><td><strong>Brigade</strong></td>';
                block.forEach((i) => { html += `<td style="${R.pctCellStyle(meta.brigade.periods[i])}">${R.pct(meta.brigade.periods[i])}</td>`; });
                if (isLast) html += `<td style="${R.pctCellStyle(meta.brigade.total)}">${R.pct(meta.brigade.total)}</td>`;
                html += '</tr></tbody></table>';
            });
            html += '<p style="font-size:10px; color:#666; margin:-12px 0 16px;">— = no AMS data for that member in that period. Brigade = all members\' available hours ÷ all hours with data. "On incident" time is part of the available time.</p>';

            // 2. Hours per status over the whole period
            html += `<h3 style="font-size:14px; margin:0 0 6px;">Duty hours by status — whole period</h3>
            <table class="rpt-table" style="font-size:10px;"><thead><tr>
                <th>Member</th><th style="text-align:right;">With data</th><th style="text-align:right;">Available</th>
                <th style="text-align:right;" title="Part of the available time spent responding to or at incidents">On incident</th><th style="text-align:right;">Standby</th>
                <th style="text-align:right;">Unavailable</th><th style="text-align:right;">No data</th><th style="text-align:center;">Availability</th>
            </tr></thead><tbody>`;
            rows.forEach((r) => {
                const t = r.total;
                html += `<tr><td style="white-space:nowrap;">${R.esc(R.personName(r))}</td>
                    <td style="text-align:right; white-space:nowrap;">${R.hours(t.knownHours)} h</td><td style="text-align:right; white-space:nowrap;">${R.hours(t.availableHours)} h</td>
                    <td style="text-align:right; white-space:nowrap;">${R.hours(t.incidentHours)} h</td><td style="text-align:right; white-space:nowrap;">${R.hours(t.standbyHours)} h</td>
                    <td style="text-align:right; white-space:nowrap;">${R.hours(t.unavailableHours)} h</td><td style="text-align:right; white-space:nowrap;">${R.hours(t.noDataHours)} h</td>
                    <td style="${R.pctCellStyle(t.pct)}">${R.pct(t.pct)}</td></tr>`;
            });
            html += '</tbody></table>';

            // 3. Chart
            const C = R.COLORS;
            const series = [
                { key: 'available', label: 'Available', color: C.available },
                { key: 'incident', label: 'On incident', color: C.incident },
                { key: 'standby', label: 'Standby', color: C.standby },
                { key: 'unavailable', label: 'Unavailable', color: C.unavailable },
                { key: 'noData', label: 'No data', color: C.noData },
            ];
            const chartRows = rows.map((r) => ({
                label: R.personName(r),
                valueLabel: R.pct(r.total.pct),
                segments: [
                    { key: 'available', value: r.total.availableHours - r.total.incidentHours },
                    { key: 'incident', value: r.total.incidentHours },
                    { key: 'standby', value: r.total.standbyHours },
                    { key: 'unavailable', value: r.total.unavailableHours },
                    { key: 'noData', value: r.total.noDataHours },
                ],
            }));
            html += R.chartBlock('How each member\'s duty time was spent', R.stackedBars(chartRows, series),
                R.legend(series.map((s) => [s.label, s.color])),
                'Bars show the share of duty time covered by imported data; the figure on the right is the availability (Available + On incident) of the time with data.');
            return html;
        },
    };
})();
