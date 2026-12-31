sap.ui.define([
  './Report', 'sap/m/Column', 'sap/m/ColumnListItem', 'sap/m/ObjectNumber', 'sap/m/Text', '../model/profit', '../model/xlsx',
], (Report, Column, ColumnListItem, ObjectNumber, Text, profit, xlsx) => {
  'use strict';

  const { UNITS, rowName } = Report;
  const QUANTITY = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 });
  const shortMonth = ym => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
  const LINES = [['gross'], ['discount'], ['net', true], ['cogs'], ['margin', true], ['percent']]; // true: bold
  const zero = Object.fromEntries(profit.FIELDS.map(f => [f, 0]));

  return Report.extend('zfi.trialbalance.controller.Profit', {
    ROUTE: 'profit',
    TABS: ['Summary', 'Customer', 'Product', 'ProductGroup', 'ProfitCenter', 'GLAccount'],
    FIRST: { tab: 'Summary', by: 'Month', order: 'net' },
    MONTHS_BACK: 3,

    dims() { return profit.DIMS; },
    orderFor() { return 'net'; },
    goTo(by, path, tab) { Report.prototype.goTo.call(this, by === 'Summary' ? 'Month' : by, path, tab); },

    async read(s, q) {
      const get = (by, path = []) => this.service.readProfit({ ...q, by, path }), last = s.path.at(-1);
      const [months, customers, products, data, parent] = await Promise.all([
        get('Month'), get('Customer'), get('Product'), get(s.by, s.path), last ? get(last.dim, s.path).catch(() => null) : null,
      ]);
      const c = this.config.profit;
      const checks = profit.runChecks({
        top: { months: months.rows, customers: customers.rows, products: products.rows }, rows: data.rows, parent: parent?.rows, path: s.path,
        notes: this.config.sample ? [] : c.notes, open: this.config.sample ? [] : c.openQuestions,
      });
      return { data, checks };
    },

    // ---- Drawing: brackets mean negative
    money(n, unit) {
      const t = this.amount(Math.abs(n), unit);
      return n < 0 && t !== '0.00' ? `(${t})` : t;
    },
    percentText(p) {
      if (p === null) return '–';
      const t = Math.abs(p).toFixed(1);
      return p < 0 && t !== '0.0' ? `(${t}%)` : `${t}%`;
    },
    stateOf(text) { return text.startsWith('(') ? 'Error' : 'None'; }, // red only when the page shows a negative number
    // A G/L account holds either sales or cost, so a margin percentage says nothing there
    percentOf(r, by) { return by === 'GLAccount' ? null : profit.percent(r); },
    quantity(r, f) { return Object.entries(r.qty).filter(([, q]) => q[f]).map(([u, q]) => `${QUANTITY.format(q[f])} ${u}`.trim()).join('\n') || '–'; },
    showsQuantity(s) { return s.by === 'Product' || s.path.some(p => p.dim === 'Product'); },
    visible() { return profit.view(this.data.rows, { order: this.states[this.at].order, find: this.model.getProperty('/find') }); },

    draw() {
      const s = this.states[this.at], month = s.by === 'Month';
      if (month) this.drawSummary(s);
      const d = month ? { one: '', many: this.text('summary') } : this.dim(s.by), all = this.data.rows, rows = month ? [] : this.visible(), sums = profit.totals(rows);
      const many = new Set(all.map(r => r.cur)).size > 1, label = this.text(rows.length < all.length ? 'totalShown' : 'total');
      const cells = r => ({
        ...Object.fromEntries(profit.FIELDS.map(f => [f, this.money(r[f], s.unit)])),
        percent: this.percentText(this.percentOf(r, s.by)), sold: this.quantity(r, 'sold'), issued: this.quantity(r, 'issued'),
      });
      const total = sums.map(cells);
      this.model.setData({
        ...this.common(s, d.many),
        mode: s.tab === 'checks' ? 'checks' : month ? 'summary' : 'table',
        one: d.one, count: rows.length === all.length ? `${all.length}` : `${rows.length} of ${all.length}`, showQuantity: this.showsQuantity(s),
        rows: rows.map(r => ({
          source: r, name: rowName(r), code: [r.text && r.text !== r.key ? r.key : '', many ? r.cur : ''].filter(Boolean).join(' · '), ...cells(r),
          marginState: this.stateOf(this.money(r.margin, s.unit)), percentState: this.stateOf(this.percentText(this.percentOf(r, s.by))),
        })),
        noData: this.text(all.length ? 'profitNoMatch' : 'profitNone'), canExport: all.length > 0 && (month || rows.length > 0) && s.tab !== 'checks',
        totals: {
          label: sums.map(t => (many ? `${label} ${t.cur || 'no currency'}` : label)).join('\n'),
          ...Object.fromEntries([...profit.FIELDS, 'percent', 'sold', 'issued'].map(f => [f, total.map(t => t[f]).join('\n')])),
        },
      });
      this.drawPath(s.path);
    },

    // One line per amount, one column per month
    summaryLines(s) {
      const months = [...new Set([...profit.months(s.from, s.to), ...this.data.rows.map(r => r.key)])].sort();
      const lines = profit.totals(this.data.rows).flatMap(total => {
        const values = [...months.map(m => this.data.rows.find(r => r.key === m && r.cur === total.cur) || zero), total];
        return LINES.map(([f, bold]) => ({ f, bold, cur: total.cur, values: values.map(v => (f === 'percent' ? profit.percent(v) : v[f])) }));
      });
      return { months, lines };
    },
    drawSummary(s) {
      const table = this.byId('summary'), { months, lines } = this.summaryLines(s), many = new Set(lines.map(l => l.cur)).size > 1;
      table.destroyItems();
      table.destroyColumns();
      table.addColumn(new Column({ header: new Text({ text: this.unitText(s.unit) }) }));
      for (const t of [...months.map(shortMonth), this.text('total')]) table.addColumn(new Column({ hAlign: 'End', header: new Text({ text: t, wrapping: false }) }));
      for (const { f, bold, cur, values } of lines) {
        const label = new Text({ text: [this.text(f), many ? cur || 'no currency' : ''].filter(Boolean).join(' '), wrapping: false });
        if (bold) label.addStyleClass('tbStrong');
        const texts = values.map(v => (f === 'percent' ? this.percentText(v) : this.money(v, s.unit)));
        const item = new ColumnListItem({ cells: [label, ...texts.map(t => new ObjectNumber({ number: t, emphasized: !!bold, state: ['margin', 'percent'].includes(f) ? this.stateOf(t) : 'None' }))] });
        if (bold) item.addStyleClass('tbStrongRow');
        table.addItem(item);
      }
    },

    // ---- Excel: exactly what the page shows
    excelFile() {
      const s = this.states[this.at], sample = this.config.sample, u = UNITS[s.unit][0], find = this.model.getProperty('/find');
      const file = part => `${sample ? 'SAMPLE-' : ''}customer-profitability-${part}-${s.from}-to-${s.to}.xlsx`, mark = sample ? 'SAMPLE DATA: ' : '';
      if (s.by === 'Month') {
        const { months, lines } = this.summaryLines(s);
        return { name: file('summary'), bytes: xlsx.workbook({
          sheet: `${sample ? 'SAMPLE ' : ''}Summary`, title: `${mark}Customer profitability by month`, info: this.excelInfo(s),
          head: ['', '', 'Currency', ...months.map(shortMonth), this.text('total')],
          rows: lines.map(l => ['', this.text(l.f), l.cur, ...l.values.map(v => (l.f === 'percent' ? { pct: v === null ? null : v / 100 } : v / u))]), sums: [],
        }) };
      }
      const d = this.dim(s.by), rows = this.visible(), units = this.showsQuantity(s) ? [...new Set(rows.flatMap(r => Object.keys(r.qty)))].sort() : [];
      const pct = r => { const p = this.percentOf(r, s.by); return p === null ? null : p / 100; };
      const line = (r, f) => [...profit.FIELDS.map(k => r[k] / u), { pct: pct(r), f }, ...units.flatMap(x => [r.qty[x]?.sold || 0, r.qty[x]?.issued || 0])];
      return { name: file(d.many.replace(/\W+/g, '-').toLowerCase()), bytes: xlsx.workbook({
        sheet: `${sample ? 'SAMPLE ' : ''}${d.many}`, title: `${mark}Customer profitability by ${d.one}`, info: this.excelInfo(s, find ? [['Rows', `Find "${find}"`]] : []),
        head: ['Code', d.one, 'Currency', ...[...profit.FIELDS, 'percent'].map(f => this.text(f)), ...units.flatMap(x => ['sold', 'issued'].map(f => `${this.text(f)} (${x || 'no unit'})`))],
        rows: rows.map(r => [r.key, r.text || (r.key ? '' : 'Not assigned'), r.cur, ...line(r)]),
        sums: profit.totals(rows).map(t => ['Total', '', t.cur, ...line(t, s.by === 'GLAccount' ? undefined : 'IF(F#>0,H#/F#,"")')]),
      }) };
    },
  });
});
