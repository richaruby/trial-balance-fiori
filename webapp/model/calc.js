sap.ui.define([], () => {
  'use strict';

  // Totals, filters and checks. No page code here, so it can be tested on its own.
  const FIELDS = ['opening', 'debit', 'credit', 'closing'];
  const milli = n => Math.round(n * 1000);
  const TOLERANCE = 10; // 0.01 in thousandths

  function totals(rows) {
    const by = new Map();
    for (const r of rows) {
      if (!by.has(r.cur)) by.set(r.cur, { cur: r.cur, opening: 0, debit: 0, credit: 0, closing: 0 });
      const t = by.get(r.cur);
      for (const f of FIELDS) t[f] += milli(r[f]);
    }
    return [...by.values()].map(t => ({ cur: t.cur, ...Object.fromEntries(FIELDS.map(f => [f, t[f] / 1000])) }));
  }

  function view(rows, { show = 'all', find = '', order = 'closing' }) {
    const words = find.trim().toLowerCase();
    const list = rows.filter(r => (show === 'moved' ? r.debit || r.credit : show === 'open' ? r.closing : true)
      && (!words || `${r.text} ${r.key || 'not assigned'}`.toLowerCase().includes(words)));
    const code = (a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }) || a.cur.localeCompare(b.cur);
    const sorts = {
      code,
      name: (a, b) => (a.text || a.key).localeCompare(b.text || b.key, 'en') || code(a, b),
    };
    return list.sort(sorts[order] || ((a, b) => Math.abs(b[order]) - Math.abs(a[order]) || code(a, b)));
  }

  function crossesFiscalYear(from, to, start) {
    const fy = ym => { const [y, m] = ym.split('-').map(Number); return m >= start ? y : y - 1; };
    return fy(from) !== fy(to);
  }

  const money = (n, cur) => `${new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} ${cur}`.trim();
  const near0 = n => Math.abs(milli(n)) <= TOLERANCE;

  // state: warn (counted), ok, note
  function runChecks({ rows, parent, path, dim, from, to, config, creditSign }) {
    const out = [], add = (state, title, text) => out.push({ state, title, text });
    const sums = totals(rows);

    if (!rows.length) add('note', 'No amounts to check', 'SAP returned no rows for this selection.');
    else {
      const bad = rows.filter(r => !near0(r.opening + r.debit - r.credit - r.closing));
      if (bad.length) add('warn', 'Balances do not add up', `Opening + debit − credit is not equal to closing in ${bad.length} of ${rows.length} rows. First: ${bad[0].text || bad[0].key || 'Not assigned'}, difference ${money(bad[0].opening + bad[0].debit - bad[0].credit - bad[0].closing, bad[0].cur)}.`);
      else add('ok', 'Balances add up', `Opening + debit − credit equals closing in all ${rows.length} rows.`);

      if (!path.length) {
        const off = sums.filter(t => !near0(t.debit - t.credit) || !near0(t.opening) || !near0(t.closing));
        if (off.length) for (const t of off) add('warn', 'Trial balance is not zero', `Debit less credit is ${money(t.debit - t.credit, t.cur)}, total opening ${money(t.opening, t.cur)}, total closing ${money(t.closing, t.cur)}. All three should be zero.`);
        else add('ok', 'Trial balance is zero', 'Total debit equals total credit, and total opening and closing are zero.');
      } else if (!parent) add('warn', 'Breakdown could not be compared', 'The total of the row you opened could not be read.');
      else {
        const p = totals(parent), diff = [];
        for (const cur of new Set([...p, ...sums].map(t => t.cur))) for (const f of FIELDS) {
          const d = (sums.find(t => t.cur === cur)?.[f] || 0) - (p.find(t => t.cur === cur)?.[f] || 0);
          if (!near0(d)) diff.push(`${f} ${money(d, cur)}`);
        }
        if (diff.length) add('warn', 'Breakdown does not match its row', `Difference to the row you opened: ${diff.join(', ')}.`);
        else add('ok', 'Breakdown matches its row', 'The rows add up to the row you opened.');
      }
      for (const r of rows) if (!r.key && FIELDS.some(f => r[f])) add('note', `Postings without a ${dim.one.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())}`,
        `Closing ${money(r.closing, r.cur)} is shown as "Not assigned". This is normal for postings that do not carry this field.`);
      if (sums.length > 1) add('note', 'More than one currency', `Totals are shown separately for ${sums.map(t => t.cur || 'no currency').join(', ')}.`);
    }
    if (crossesFiscalYear(from, to, config.fyStart)) add('warn', 'Period crosses a fiscal year', 'SAP recommends one fiscal year for profit and loss and retained earnings accounts. Otherwise their opening balances and totals can differ. The first month of the fiscal year is set in webapp/config.json.');
    if (!config.confirmed) add('warn', 'SAP field names not confirmed', `Found automatically in $metadata: ${config.auto.map(a => `${a.use} = ${a.name}`).join('; ')}. Compare them with SAP, then set "confirmed" to true in webapp/config.json.`);
    if (!config.hasCurrency) add('warn', 'No currency field', 'SAP did not say which currency the amounts are in. Different currencies would be added together.');
    if (creditSign === 'negative') add('note', 'Credits shown as positive', 'SAP returned credits as negative amounts. The app turned the sign so that opening + debit − credit = closing.');
    if (config.missing.length) add('note', 'Breakdowns SAP does not offer', config.missing.join(', '));
    for (const n of config.notes) add('note', 'Lists', n);
    return out;
  }

  return { FIELDS, crossesFiscalYear, runChecks, totals, view };
});
