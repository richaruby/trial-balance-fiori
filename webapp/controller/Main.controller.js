sap.ui.define(['./Report', '../model/calc', '../model/xlsx'], (Report, calc, xlsx) => {
  'use strict';

  const { UNITS, rowName } = Report;

  return Report.extend('zfi.trialbalance.controller.Main', {
    ROUTE: 'trial',
    TABS: ['GLAccount', 'Customer', 'Material', 'SoldProduct', 'MaterialGroup', 'ProfitCenter', 'CompanyCode'],
    FIRST: { show: 'all', tab: 'GLAccount', by: 'GLAccount', order: 'code' },
    MONTHS_BACK: 0,

    dims() { return this.config.dims; },
    orderFor(id) { return id === 'GLAccount' ? 'code' : 'closing'; },

    async read(s, q) {
      const last = s.path.at(-1);
      const [data, parent] = await Promise.all([
        this.service.read({ ...q, by: s.by, path: s.path }),
        last ? this.service.read({ ...q, by: last.dim, path: s.path }).catch(() => null) : null,
      ]);
      const checks = calc.runChecks({ rows: data.rows, parent: parent?.rows, path: s.path, dim: this.dim(s.by), from: s.from, to: s.to, config: this.config, creditSign: data.creditSign });
      return { data, checks };
    },

    visible() {
      const s = this.states[this.at];
      return calc.view(this.data.rows, { show: s.show, order: s.order, find: this.model.getProperty('/find') });
    },
    draw() {
      const s = this.states[this.at], d = this.dim(s.by), all = this.data.rows, rows = this.visible(), sums = calc.totals(rows);
      const many = new Set(all.map(r => r.cur)).size > 1;
      const money = r => Object.fromEntries(calc.FIELDS.map(f => [f, this.amount(r[f], s.unit)]));
      const label = this.text(rows.length < all.length ? 'totalShown' : 'total');
      // Replace, do not merge: merging would leave rows of the previous list in the table.
      this.model.setData({
        ...this.common(s, d.many),
        mode: s.tab === 'checks' ? 'checks' : 'table',
        one: d.one, count: rows.length === all.length ? `${all.length}` : `${rows.length} of ${all.length}`,
        rows: rows.map(r => ({ source: r, name: rowName(r), code: [r.text ? r.key : '', many ? r.cur : ''].filter(Boolean).join(' · '), ...money(r) })),
        noData: this.text(all.length ? 'noMatch' : 'noPostings'), canExport: rows.length > 0 && s.tab !== 'checks',
        totals: {
          label: sums.map(t => (many ? `${label} ${t.cur || 'no currency'}` : label)).join('\n'),
          ...Object.fromEntries(calc.FIELDS.map(f => [f, sums.map(t => this.amount(t[f], s.unit)).join('\n')])),
        },
      });
      this.drawPath(s.path);
    },

    // Exactly the rows of the current view
    excelFile() {
      const s = this.states[this.at], c = this.config, d = this.dim(s.by), rows = this.visible(), u = UNITS[s.unit][0], find = this.model.getProperty('/find');
      const num = r => calc.FIELDS.map(f => r[f] / u);
      const bytes = xlsx.workbook({
        sheet: `${c.sample ? 'SAMPLE ' : ''}${d.many}`, title: `${c.sample ? 'SAMPLE DATA: ' : ''}Trial balance by ${d.one}`,
        info: this.excelInfo(s, [['Rows', this.byId('show').getSelectedItem().getText() + (find ? `, find "${find}"` : '')]]),
        head: ['Code', d.one, 'Currency', ...calc.FIELDS.map(f => this.text(f))],
        rows: rows.map(r => [r.key, r.text || (r.key ? '' : 'Not assigned'), r.cur, ...num(r)]),
        sums: calc.totals(rows).map(t => ['Total', '', t.cur, ...num(t)]),
      });
      return { bytes, name: `${c.sample ? 'SAMPLE-' : ''}trial-balance-${d.many.replace(/\W+/g, '-').toLowerCase()}-${s.from}-to-${s.to}.xlsx` };
    },
  });
});
