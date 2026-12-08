// public/reports/ams-common.js — shared helpers for the AMS Availability reports.
// Charts are static inline SVG (no script): the PDF export sanitises the HTML and
// renders it server-side, so canvas/JS charts would not survive. Colours are
// hard-coded because reports always render on a white "paper" panel and in PDF.
// Palette validated with the dataviz skill (categorical, light surface):
//   Available #257de0 · Standby #00b894 · On incident #f47230 · Unavailable #6a4ce2 · No data #e3e3e3 (neutral)
(function () {
    'use strict';

    const COLORS = {
        available: '#257de0',
        standby: '#00b894',
        incident: '#f47230',
        unavailable: '#6a4ce2',
        noData: '#e3e3e3',
        text: '#191919',
        muted: '#666666',
        grid: '#e6e6e6',
    };
    // Sequential blue ramp (light → dark) for shaded table cells and the heatmap.
    const RAMP = ['#cce3fd', '#b6d5f8', '#9dc8f7', '#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac'];

    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const locale = (ui) => (ui && ui.locale) || 'en-NZ';
    const tz = (ui) => (ui && ui.timezone) || 'Pacific/Auckland';

    function fmtDay(day, ui, opts) {
        if (!day) return '';
        const [y, m, d] = day.split('-').map(Number);
        return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale(ui), { timeZone: 'UTC', ...(opts || { day: 'numeric', month: 'short', year: 'numeric' }) });
    }
    function fmtDateTime(iso, ui, opts) {
        if (!iso) return '';
        return new Date(iso).toLocaleString(locale(ui), { timeZone: tz(ui), ...(opts || { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) });
    }
    function periodLabel(p, groupBy, ui) {
        if (groupBy === 'month') return fmtDay(p.from, ui, { month: 'short', year: '2-digit' });
        return fmtDay(p.from, ui, { day: 'numeric', month: 'short' });
    }
    function periodTitle(p, ui) {
        return `${fmtDay(p.from, ui)} – ${fmtDay(p.to, ui)}`;
    }
    const hours = (h) => (h === null || h === undefined ? '—' : (Math.round(h * 10) / 10).toLocaleString('en-NZ'));
    const pct = (v) => (v === null || v === undefined ? '—' : `${Math.round(v)}%`);
    function duration(secs) {
        if (secs === null || secs === undefined) return '—';
        const s = Math.round(secs);
        const m = Math.floor(s / 60);
        return m ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`;
    }

    function personName(p) {
        if (p.memberId && window.formatMemberName) {
            return window.formatMemberName(p.memberRank, p.memberLastName, p.memberFirstName, p.memberName);
        }
        if (p.memberName) return p.memberName;
        return `${p.firstName || ''} ${p.lastName || ''}`.trim() || p.employeeNumber;
    }

    /** Shaded cell style for a percentage (sequential blue). */
    function pctCellStyle(v) {
        if (v === null || v === undefined) return 'background:#f5f5f5; color:#666; text-align:center;';
        const i = Math.min(RAMP.length - 1, Math.max(0, Math.round((v / 100) * (RAMP.length - 1))));
        return `background:${RAMP[i]}; color:${i >= 7 ? '#fff' : '#000'}; text-align:center; font-weight:600;`;
    }

    /** Report header: title, period, generated, and the duty-time statement. */
    function header(title, meta, ui, extraLine) {
        const holidays = meta.holidays && meta.holidays.length
            ? meta.holidays.map((h) => `${fmtDay(h.date, ui, { day: 'numeric', month: 'short' })} ${esc(h.name)}`).join(', ')
            : 'none in this period';
        const notCovered = Math.max(0, meta.dutyHours - meta.coveredHours);
        return `
        <div class="rpt-header">
            <h1 style="margin:0 0 4px;">${esc(title)}</h1>
            <p style="margin:2px 0;">Period: <strong>${fmtDay(meta.from, ui)} – ${fmtDay(meta.to, ui)}</strong>
               &bull; Generated: ${esc(meta.generated)}${extraLine ? ` &bull; ${extraLine}` : ''}</p>
        </div>
        <div style="border:1px solid #b6d5f8; background:#f2f8ff; padding:8px 10px; margin:0 0 14px; font-size:11px; line-height:1.45; page-break-inside:avoid;">
            <strong>Duty time only.</strong> ${esc(meta.dutyRule)}<br>
            Public holidays: ${holidays} (national holidays${meta.holidayRegion && !/^None/.test(meta.holidayRegion) ? ` + ${esc(meta.holidayRegion)}` : ''}).<br>
            Duty time in the period: <strong>${hours(meta.dutyHours)} h</strong>, of which <strong>${hours(meta.coveredHours)} h</strong> is covered by imported AMS data${notCovered > 0.05 ? ` (${hours(notCovered)} h not covered — no data was imported for it)` : ''}.
            Status changes shorter than ${meta.minStatusSecs} seconds are ignored.
        </div>`;
    }

    function legend(items) {
        return `<div style="display:flex; flex-wrap:wrap; gap:14px; font-size:11px; color:${COLORS.text}; margin:6px 0 4px;">${items
            .map(([label, color]) => `<span style="display:inline-flex; align-items:center; gap:5px;"><span style="display:inline-block; width:12px; height:12px; border-radius:2px; background:${color};"></span>${esc(label)}</span>`)
            .join('')}</div>`;
    }

    function chartBlock(title, svg, legendHtml, note) {
        return `<div style="page-break-inside:avoid; margin-top:22px;">
            <h3 style="margin:0 0 4px; font-size:14px; color:${COLORS.text};">${esc(title)}</h3>
            ${legendHtml || ''}
            ${svg}
            ${note ? `<p style="font-size:10px; color:${COLORS.muted}; margin:4px 0 0;">${note}</p>` : ''}
        </div>`;
    }

    /**
     * Horizontal 100% stacked bars.
     * rows: [{ label, segments: [{ key, value }], valueLabel }] ; series: [{ key, label, color }]
     */
    function stackedBars(rows, series) {
        const W = 640, labelW = 150, valueW = 44, rowH = 16, gap = 6, top = 18;
        const plotW = W - labelW - valueW;
        const H = top + rows.length * (rowH + gap) + 4;
        const colorOf = Object.fromEntries(series.map((s) => [s.key, s.color]));
        const nameOf = Object.fromEntries(series.map((s) => [s.key, s.label]));
        let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px; font-family:sans-serif;" role="img">`;
        for (const t of [0, 25, 50, 75, 100]) {
            const x = labelW + (plotW * t) / 100;
            svg += `<line x1="${x}" y1="${top - 4}" x2="${x}" y2="${H - 2}" stroke="${COLORS.grid}" stroke-width="1"/>`;
            svg += `<text x="${x}" y="${top - 7}" font-size="9" fill="${COLORS.muted}" text-anchor="middle">${t}%</text>`;
        }
        rows.forEach((r, i) => {
            const y = top + i * (rowH + gap);
            const total = r.segments.reduce((t, s) => t + s.value, 0) || 1;
            svg += `<text x="${labelW - 6}" y="${y + rowH - 4}" font-size="10" fill="${COLORS.text}" text-anchor="end">${esc(r.label.length > 26 ? r.label.slice(0, 25) + '…' : r.label)}</text>`;
            let x = labelW;
            for (const s of r.segments) {
                if (s.value <= 0) continue;
                const w = (plotW * s.value) / total;
                svg += `<rect x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${rowH}" fill="${colorOf[s.key]}" stroke="#fff" stroke-width="2"><title>${esc(r.label)} — ${esc(nameOf[s.key])}: ${Math.round((s.value / total) * 100)}%</title></rect>`;
                x += w;
            }
            svg += `<text x="${W - valueW + 6}" y="${y + rowH - 4}" font-size="10" font-weight="700" fill="${COLORS.text}">${esc(r.valueLabel || '')}</text>`;
        });
        return svg + '</svg>';
    }

    /** Vertical columns (one series) with an optional dashed reference line. values may contain null. */
    function columns(values, labels, { max, unit = '', refLine = null, refLabel = '', color = COLORS.available, valueFmt } = {}) {
        const W = 640, left = 34, bottom = 30, top = 14, H = 210;
        const plotW = W - left - 6, plotH = H - top - bottom;
        // "Nice" axis: 4 ticks on a 1 / 2 / 2.5 / 5 × 10^n step
        const raw = (max || Math.max(1, ...values.filter((v) => v !== null), refLine || 0) * 1.05) / 4;
        const pow = Math.pow(10, Math.floor(Math.log10(raw)));
        const niceStep = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((st) => st >= raw);
        const vmax = niceStep * 4;
        const step = plotW / Math.max(values.length, 1);
        const barW = Math.max(3, Math.min(36, step - 4));
        const fmt = valueFmt || ((v) => `${Math.round(v * 10) / 10}${unit}`);
        let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px; font-family:sans-serif;" role="img">`;
        for (let k = 0; k <= 4; k++) {
            const v = (vmax * k) / 4;
            const y = top + plotH - (plotH * k) / 4;
            svg += `<line x1="${left}" y1="${y}" x2="${W - 6}" y2="${y}" stroke="${COLORS.grid}" stroke-width="1"/>`;
            svg += `<text x="${left - 4}" y="${y + 3}" font-size="9" fill="${COLORS.muted}" text-anchor="end">${Math.round(v * 10) / 10}${unit}</text>`;
        }
        const labelEvery = Math.ceil(values.length / 16);
        values.forEach((v, i) => {
            const cx = left + step * i + step / 2;
            if (v !== null && v !== undefined) {
                const h = (plotH * v) / vmax;
                svg += `<rect x="${(cx - barW / 2).toFixed(1)}" y="${(top + plotH - h).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(h, 0).toFixed(1)}" rx="2" fill="${color}"><title>${esc(labels[i])}: ${esc(fmt(v))}</title></rect>`;
                if (values.length <= 14) svg += `<text x="${cx}" y="${(top + plotH - h - 3).toFixed(1)}" font-size="9" fill="${COLORS.text}" text-anchor="middle">${esc(fmt(v))}</text>`;
            } else {
                svg += `<text x="${cx}" y="${top + plotH - 3}" font-size="9" fill="${COLORS.muted}" text-anchor="middle">n/d</text>`;
            }
            if (i % labelEvery === 0) svg += `<text x="${cx}" y="${H - bottom + 13}" font-size="9" fill="${COLORS.muted}" text-anchor="middle">${esc(labels[i])}</text>`;
        });
        svg += `<line x1="${left}" y1="${top + plotH}" x2="${W - 6}" y2="${top + plotH}" stroke="#999" stroke-width="1"/>`;
        if (refLine !== null) {
            const y = top + plotH - (plotH * refLine) / vmax;
            svg += `<line x1="${left}" y1="${y}" x2="${W - 6}" y2="${y}" stroke="${COLORS.incident}" stroke-width="2" stroke-dasharray="5 4"><title>${esc(refLabel)}</title></line>`;
        }
        return svg + '</svg>';
    }

    /** Horizontal single-series bars with the value at the end. rows: [{ label, value }] */
    function bars(rows, { color = COLORS.available, valueFmt = (v) => String(v) } = {}) {
        const W = 640, labelW = 150, valueW = 50, rowH = 14, gap = 6, top = 4;
        const plotW = W - labelW - valueW;
        const vmax = Math.max(1, ...rows.map((r) => r.value));
        const H = top + rows.length * (rowH + gap) + 4;
        let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px; font-family:sans-serif;" role="img">`;
        rows.forEach((r, i) => {
            const y = top + i * (rowH + gap);
            const w = (plotW * r.value) / vmax;
            svg += `<text x="${labelW - 6}" y="${y + rowH - 3}" font-size="10" fill="${COLORS.text}" text-anchor="end">${esc(r.label.length > 26 ? r.label.slice(0, 25) + '…' : r.label)}</text>`;
            if (r.value > 0) svg += `<rect x="${labelW}" y="${y}" width="${w.toFixed(1)}" height="${rowH}" rx="3" fill="${color}"><title>${esc(r.label)}: ${esc(valueFmt(r.value))}</title></rect>`;
            svg += `<text x="${(labelW + w + 5).toFixed(1)}" y="${y + rowH - 3}" font-size="10" font-weight="700" fill="${COLORS.text}">${esc(valueFmt(r.value))}</text>`;
        });
        return svg + '</svg>';
    }

    /** Split an array into balanced chunks of at most maxSize (for wide period tables). */
    function chunk(arr, maxSize) {
        const count = Math.max(1, Math.ceil(arr.length / maxSize));
        const size = Math.ceil(arr.length / count);
        const out = [];
        for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
        return out;
    }

    /** Legend entry for a dashed reference line. */
    function refLegend(label) {
        return `<div style="display:flex; gap:14px; font-size:11px; color:${COLORS.text}; margin:6px 0 4px;"><span style="display:inline-flex; align-items:center; gap:5px;">
            <svg width="22" height="6" xmlns="http://www.w3.org/2000/svg"><line x1="0" y1="3" x2="22" y2="3" stroke="${COLORS.incident}" stroke-width="2" stroke-dasharray="5 4"/></svg>${esc(label)}</span>
            <span style="display:inline-flex; align-items:center; gap:5px;"><span style="display:inline-block; width:12px; height:12px; border-radius:2px; background:${COLORS.available};"></span>Average crew available</span></div>`;
    }

    function emptyState(meta) {
        return meta.coveredHours > 0 ? '' : `<p style="text-align:center; color:#666; padding:20px;">No imported AMS data covers this period. Import AMS reports in System Tools → AMS Availability, or choose another date range.</p>`;
    }

    // ── Shared report parameters ────────────────────────────────────────────
    const today = () => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const startOfYear = () => `${today().slice(0, 4)}-01-01`;
    function rangeParams(prefix) {
        return [
            { key: 'from', label: 'From', type: 'date', default: startOfYear, prefKey: `rpt_${prefix}_from`, title: 'First day of the report period' },
            { key: 'to', label: 'To', type: 'date', default: today, prefKey: `rpt_${prefix}_to`, title: 'Last day of the report period (inclusive)' },
        ];
    }

    /**
     * PDF file name from the parameters a report was run with, e.g.
     * AMS-Availability_2026-01-01_to_2026-11-30_monthly_by-availability.pdf
     * parts: extra name parts in order (already formatted), empty ones skipped.
     */
    const GROUP_LABELS = { month: 'monthly', week: 'weekly' };
    const SORT_LABELS = { name: 'by-name', available: 'by-availability', turnouts: 'by-turnouts' };
    function pdfFileName(base, params, parts) {
        const range = params.from || params.to ? `${params.from || 'start'}_to_${params.to || 'end'}` : '';
        return [base, range, ...(parts || [])].filter(Boolean).join('_') + '.pdf';
    }
    const groupPart = (params) => GROUP_LABELS[params.groupBy] || '';
    const sortPart = (params) => SORT_LABELS[params.sort] || '';

    /** Description note: first and last date of the imported AMS data (from the import periods). */
    async function dataRangeNote(ui) {
        const res = await fetch('/api/ams/summary');
        if (!res.ok) return '';
        const s = await res.json();
        if (!s.coverage || !s.coverage.length) {
            return '<strong>AMS data stored:</strong> none yet — import AMS reports in System Tools → AMS Availability.';
        }
        const day = (iso) => esc(new Date(iso).toLocaleDateString(locale(ui), { timeZone: tz(ui), day: 'numeric', month: 'short', year: 'numeric' }));
        const first = s.coverage[0].start;
        const last = s.coverage[s.coverage.length - 1].end;
        const gaps = s.coverage.length - 1;
        return `<strong>AMS data stored:</strong> ${day(first)} – ${day(last)}${gaps
            ? ` <span style="color:var(--text-muted);">(${gaps} gap${gaps === 1 ? '' : 's'} with no data: ${s.coverage.slice(0, -1)
                .map((c, i) => `${day(c.end)} – ${day(s.coverage[i + 1].start)}`).join(', ')})</span>`
            : ''}`;
    }

    window.AmsReport = {
        COLORS, esc, fmtDay, fmtDateTime, periodLabel, periodTitle, hours, pct, duration, personName, pctCellStyle,
        header, legend, refLegend, chartBlock, stackedBars, columns, bars, chunk, emptyState, rangeParams,
        pdfFileName, groupPart, sortPart, dataRangeNote,
        DUTY_NOTE: 'Only duty time is counted: weekdays from 17:30 to 06:30 the next morning, all weekend and all public holidays. AMS statuses recorded outside duty time (weekdays 06:30–17:30, except public holidays) are not considered.',
    };
})();
