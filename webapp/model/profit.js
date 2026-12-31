sap.ui.define(['./AppError', './tb'], (AppError, tb) => {
  'use strict';

  // Customer profitability: names, request, totals, months and checks. No page code here, so it can be tested on its own.
  // These are the names in our own CDS view ZC_CustomerProfit. They are compared with $metadata before the first request.
  const SET = 'CustomerProfit', NAV = 'Results', FROM = 'P_FromPostingDate', TO = 'P_ToPostingDate';
  const COMPANY = 'CompanyCode', LEDGER = 'Ledger', CURRENCY = 'CompanyCodeCurrency', UNIT = 'BaseUnit', YEAR = 'LedgerFiscalYear', PERIOD = 'FiscalPeriod';
  const DIMS = [
    { id: 'Customer', one: 'Customer', many: 'Customers', field: 'Customer', text: 'CustomerName' },
    { id: 'Product', one: 'Product', many: 'Products', field: 'Product', text: 'ProductName' },
    { id: 'ProductGroup', one: 'Product group', many: 'Product groups', field: 'SoldProductGroup', text: 'SoldProductGroupName' },
    { id: 'ProfitCenter', one: 'Profit center', many: 'Profit centers', field: 'ProfitCenter', text: 'ProfitCenterName' },
    { id: 'GLAccount', one: 'G/L account', many: 'G/L accounts', field: 'GLAccount', text: 'GLAccountName' },
    { id: 'CompanyCode', one: 'Company code', many: 'Company codes', field: COMPANY, text: 'CompanyCodeName' },
  ];
  const MEASURES = { gross: 'GrossRevenue', discount: 'Discount', net: 'NetRevenue', cogs: 'CostOfGoodsSold', margin: 'GrossMargin' };
  const QUANTITIES = { sold: 'SoldQuantity', issued: 'IssuedQuantity' };
  const FIELDS = Object.keys(MEASURES);

  const milli = v => {
    if (v === undefined || v === null || v === '') return 0;
    const n = Number(v);
    if (!Number.isFinite(n)) throw new AppError('FORMAT', 'SAP sent an amount that is not a number', String(v).slice(0, 40));
    return Math.round(n * 1000);
  };
  const near0 = n => Math.abs(Math.round(n * 1000)) <= 10; // 0.01
  const sum = (rows, f) => rows.reduce((s, r) => s + milli(r[f]), 0) / 1000;

  function checkMetadata(md) {
    const help = 'Activate ZC_CustomerProfit, expose it as CustomerProfit in service definition ZUI_TRIALBALANCE, then publish the binding again in this system.';
    const params = md.types[md.sets[SET]], result = md.types[params?.navs.find(n => n.Name === NAV)?.target];
    if (!result) throw new AppError('PROFIT_SETUP', 'SAP does not offer customer profitability yet', `Entity set ${SET} was not found in the service.`, help);
    const has = new Set([...params.props, ...result.props].map(p => p.Name));
    const missing = [FROM, TO, LEDGER, CURRENCY, UNIT, YEAR, PERIOD, ...DIMS.flatMap(d => [d.field, d.text]), ...Object.values(MEASURES), ...Object.values(QUANTITIES)].filter(n => !has.has(n));
    if (missing.length) throw new AppError('PROFIT_SETUP', 'The customer profitability service is incomplete', `Missing fields: ${missing.join(', ')}.`, help);
  }

  // by: a dimension, or 'Month' for the summary
  function buildQuery(q) {
    const { from, to } = tb.monthRange(q.from, q.to);
    const dim = id => {
      const d = DIMS.find(x => x.id === id);
      if (!d) throw new AppError('INPUT', 'This breakdown is not available', id || '', '', 400);
      return d;
    };
    if (!q.companies?.length) throw new AppError('INPUT', 'Choose a company code', '', '', 400);
    const eq = (f, v) => `${f} eq '${String(v).replace(/'/g, "''")}'`;
    const cc = q.companies.map(c => eq(COMPANY, c));
    const filter = [cc.length > 1 ? `(${cc.join(' or ')})` : cc[0], eq(LEDGER, q.ledger), ...(q.path || []).map(p => eq(dim(p.dim).field, p.key))];
    const by = q.by === 'Month' ? [YEAR, PERIOD] : [dim(q.by).field, dim(q.by).text];
    const select = [...by, CURRENCY, UNIT, ...Object.values(MEASURES), ...Object.values(QUANTITIES)];
    const params = `${FROM}=${encodeURIComponent(`datetime'${from}T00:00:00'`)},${TO}=${encodeURIComponent(`datetime'${to}T00:00:00'`)}`;
    return `${SET}(${params})/${NAV}?$select=${encodeURIComponent(select.join(','))}&$filter=${encodeURIComponent(filter.join(' and '))}&$format=json`;
  }

  // Fiscal year 2026, period 6 is September 2026 when the year starts in April. Periods 13 to 16 belong to the last month.
  function monthOf(year, period, start) {
    const y = Number(year), p = Math.min(Number(period), 12);
    if (!(y > 0 && p > 0)) throw new AppError('FORMAT', 'SAP sent a posting without a fiscal period');
    const i = y * 12 + start - 1 + p - 1;
    return `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`;
  }

  // SAP returns one line per unit of measure. Amounts are added up; quantities stay separate for each unit.
  function normalise(by, raw, fyStart) {
    const d = DIMS.find(x => x.id === by), rows = new Map();
    if (raw[0]) for (const f of [...(d ? [d.field] : [YEAR, PERIOD]), ...Object.values(MEASURES), ...Object.values(QUANTITIES)]) {
      if (!(f in raw[0])) throw new AppError('FORMAT', `SAP did not return the field ${f}`);
    }
    for (const r of raw) {
      const key = d ? String(r[d.field] ?? '') : monthOf(r[YEAR], r[PERIOD], fyStart), cur = String(r[CURRENCY] || ''), id = JSON.stringify([key, cur]);
      let x = rows.get(id);
      if (!x) rows.set(id, x = { key, text: '', cur, qty: {}, ...Object.fromEntries(FIELDS.map(f => [f, 0])) });
      if (d) x.text ||= String(r[d.text] || '');
      for (const f of FIELDS) x[f] += milli(r[MEASURES[f]]);
      const sold = milli(r[QUANTITIES.sold]), issued = milli(r[QUANTITIES.issued]);
      if (sold || issued) {
        const u = x.qty[r[UNIT] || ''] ??= { sold: 0, issued: 0 };
        u.sold += sold; u.issued += issued;
      }
    }
    return [...rows.values()].filter(r => r.cur || FIELDS.some(f => r[f])).map(r => ({
      ...r, ...Object.fromEntries(FIELDS.map(f => [f, r[f] / 1000])),
      qty: Object.fromEntries(Object.entries(r.qty).map(([u, q]) => [u, { sold: q.sold / 1000, issued: q.issued / 1000 }])),
    }));
  }

  // null when there is no meaningful percentage
  const percent = r => (r.net > 0.005 ? r.margin / r.net * 100 : null);

  function totals(rows) {
    const by = new Map();
    for (const r of rows) by.set(r.cur, [...(by.get(r.cur) || []), r]);
    return [...by].map(([cur, list]) => {
      const qty = {};
      for (const r of list) for (const [u, q] of Object.entries(r.qty)) {
        const t = qty[u] ??= { sold: 0, issued: 0 };
        t.sold = (milli(t.sold) + milli(q.sold)) / 1000; t.issued = (milli(t.issued) + milli(q.issued)) / 1000;
      }
      return { cur, qty, ...Object.fromEntries(FIELDS.map(f => [f, sum(list, f)])) };
    });
  }

  function view(rows, { find = '', order = 'net' }) {
    const words = find.trim().toLowerCase();
    const list = rows.filter(r => !words || `${r.text} ${r.key || 'not assigned'}`.toLowerCase().includes(words));
    const code = (a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }) || a.cur.localeCompare(b.cur);
    const sorts = {
      code,
      name: (a, b) => (a.text || a.key).localeCompare(b.text || b.key, 'en') || code(a, b),
      lowMargin: (a, b) => a.margin - b.margin || code(a, b),
      lowPercent: (a, b) => (percent(a) ?? Infinity) - (percent(b) ?? Infinity) || code(a, b),
    };
    return list.sort(sorts[order] || ((a, b) => b[order] - a[order] || code(a, b)));
  }

  // Every month of the period, also the ones without postings
  function months(from, to) {
    const n = ym => { const [y, m] = ym.split('-').map(Number); return y * 12 + m - 1; }, out = [];
    for (let i = n(from); i <= n(to); i++) out.push(`${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`);
    return out;
  }

  const money = (n, cur) => `${new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} ${cur}`.trim();
  const some = (list, f) => `${list.slice(0, 3).map(r => `${r.text || r.key || 'Not assigned'}${f ? ` (${f(r)})` : ''}`).join(', ')}${list.length > 3 ? ` and ${list.length - 3} more` : ''}`;

  // top: rows of the whole selection by month, customer and product. rows, parent, path: the current drill-down.
  function runChecks({ top, rows, parent, path, notes = [], open = [] }) {
    const out = [], add = (state, title, text) => out.push({ state, title, text });
    const same = (a, b) => {
      const x = totals(a), y = totals(b), diff = [];
      for (const cur of new Set([...x, ...y].map(t => t.cur))) for (const f of FIELDS) {
        const d = (x.find(t => t.cur === cur)?.[f] || 0) - (y.find(t => t.cur === cur)?.[f] || 0);
        if (!near0(d)) diff.push(`${MEASURES[f]} ${money(d, cur)}`);
      }
      return diff;
    };
    const all = [...top.months, ...top.customers, ...top.products, ...rows];
    if (!all.length) add('note', 'No amounts to check', 'SAP returned no sales or cost postings for this selection.');
    else {
      const bad = all.filter(r => !near0(r.gross - r.discount - r.net) || !near0(r.net - r.cogs - r.margin));
      if (bad.length) add('warn', 'Amounts do not add up', `Gross revenue − discounts − cost is not equal to gross margin for ${some(bad)}.`);
      else add('ok', 'Amounts add up', 'Gross revenue − discounts = net revenue, and net revenue − cost = gross margin, in every row.');

      const off = [...same(top.customers, top.months), ...same(top.products, top.months)];
      if (off.length) add('warn', 'Totals differ between tabs', `Difference to the summary: ${off.join(', ')}.`);
      else add('ok', 'Totals match between tabs', 'Customers, products and months give the same totals.');

      if (path.length || rows.length) {
        const diff = path.length && !parent ? null : same(rows, path.length ? parent : top.months);
        if (!diff) add('warn', 'Breakdown could not be compared', 'The total of the row you opened could not be read.');
        else if (diff.length) add('warn', 'Breakdown does not match', `Difference to ${path.length ? 'the row you opened' : 'the summary'}: ${diff.join(', ')}.`);
        else add('ok', 'Breakdown matches', `The rows add up to ${path.length ? 'the row you opened' : 'the summary'}.`);
      }

      for (const [many, list] of [['customers', top.customers], ['products', top.products]]) {
        const noSales = list.filter(r => near0(r.gross) && !near0(r.cogs)), noCost = list.filter(r => near0(r.cogs) && !near0(r.gross));
        if (noSales.length) add('warn', `Cost but no sales: ${noSales.length} ${many}`, `${some(noSales, r => `cost ${money(r.cogs, r.cur)}`)}. The goods were issued, but no sale is posted in this period.`);
        if (noCost.length) add('warn', `Sales but no cost: ${noCost.length} ${many}`, `${some(noCost, r => `sales ${money(r.gross, r.cur)}`)}. Their margin is too high until the cost is posted.`);
      }
      const units = r => Object.entries(r.qty);
      const free = top.products.filter(r => near0(r.cogs) && units(r).some(([, q]) => q.issued));
      if (free.length) add('warn', `Quantity issued at zero cost: ${free.length} products`, `${some(free, r => units(r).filter(([, q]) => q.issued).map(([u, q]) => `${q.issued} ${u}`).join(' + '))}. Check their standard price.`);
      const mixed = top.products.filter(r => units(r).some(([, q]) => q.issued) && units(r).some(([, q]) => q.sold && !q.issued));
      if (mixed.length) add('warn', `Sold and issued in different units: ${mixed.length} products`, `${some(mixed, r => `sold in ${units(r).filter(([, q]) => q.sold).map(([u]) => u || 'no unit').join(', ')}; issued in ${units(r).filter(([, q]) => q.issued).map(([u]) => u || 'no unit').join(', ')}`)}. These quantities cannot be compared directly.`);
      if (totals(all).length > 1) add('note', 'More than one currency', 'Totals are shown separately for each currency.');
    }
    for (const o of open) add('warn', o.title, o.text);
    for (const n of notes) add('note', 'Good to know', n);
    return out;
  }

  return { DIMS, FIELDS, buildQuery, checkMetadata, monthOf, months, normalise, percent, runChecks, totals, view };
});
