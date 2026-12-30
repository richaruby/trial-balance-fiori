sap.ui.define([
  'sap/ui/core/mvc/Controller', 'sap/ui/model/json/JSONModel', 'sap/m/Link', 'sap/m/List', 'sap/m/StandardListItem', 'sap/m/ResponsivePopover',
  '../model/AppError', '../model/Service', '../model/calc', '../model/xlsx',
], (Controller, JSONModel, Link, List, StandardListItem, ResponsivePopover, AppError, Service, calc, xlsx) => {
  'use strict';

  const TABS = ['GLAccount', 'Customer', 'Material', 'SoldProduct', 'MaterialGroup', 'ProfitCenter', 'CompanyCode'];
  const UNITS = { lakh: [1e5, 'lakh'], crore: [1e7, 'crore'], thousand: [1e3, 'thousand'], million: [1e6, 'million'], full: [1, ''] };
  const NUMBER = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const STATES = { warn: ['Warning', 'sap-icon://alert'], note: ['Information', 'sap-icon://information'], ok: ['Success', 'sap-icon://accept'] };
  const monthName = ym => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const orderFor = id => (id === 'GLAccount' ? 'code' : 'closing');
  const name = r => r.text || r.key || 'Not assigned';

  return Controller.extend('zfi.trialbalance.controller.Main', {
    onInit() {
      this.model = new JSONModel({ ready: false, mode: 'none', state: { path: [] }, totals: {}, error: {}, find: '' });
      this.model.setSizeLimit(60000);
      this.getView().setModel(this.model, 'view');
      // Each step of the drill-down gets a number. Only the number is in the address, never customer or account codes.
      this.states = [];
      this.run = 0;
      const router = this.getOwnerComponent().getRouter();
      router.getRoute('start').attachPatternMatched(() => this.show(0));
      router.getRoute('view').attachPatternMatched(e => this.show(Number(e.getParameter('arguments').n)));
    },

    onExit() { this.popover?.destroy(); },

    text(key, ...args) { return this.getOwnerComponent().getModel('i18n').getResourceBundle().getText(key, args); },
    set(key, value) { this.model.setProperty(`/${key}`, value); },
    dim(id) { return this.config.dims.find(d => d.id === id); },

    // ---- Start
    open() {
      return this.opening ??= (async () => {
        const component = this.getOwnerComponent();
        const res = await fetch(sap.ui.require.toUrl('zfi/trialbalance/config.json'));
        if (!res.ok) throw new AppError('CONFIG', 'webapp/config.json could not be read');
        let settings;
        try { settings = await res.json(); } catch { throw new AppError('CONFIG', 'webapp/config.json is not valid', '', 'Check the commas and quotation marks in the file.'); }
        this.service = new Service(component.getManifestObject().resolveUri(component.getManifestEntry('/sap.app/dataSources/mainService/uri')), settings);
        try { this.config = await this.service.open(); } finally {
          this.set('system', this.service.system || location.host);
          this.set('sample', !!this.service.sample);
        }
        const c = this.config, now = new Date();
        const months = Array.from({ length: 48 }, (_, i) => {
          const d = new Date(now.getFullYear(), now.getMonth() - i, 1), key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
          return { key, text: monthName(key) };
        });
        const item = x => ({ key: x.key, text: [x.key, x.text].filter(Boolean).join(' ') }), n = c.companies.length;
        this.set('months', months);
        this.set('companies', [...(n > 1 ? [{ key: '*', text: n === 2 ? 'Both' : `All (${n})` }] : []), ...c.companies.map(item)]);
        this.set('ledgers', c.ledgers.map(item));
        this.states[0] = {
          from: months[0].key, to: months[0].key, company: n > 3 || n === 1 ? c.companies[0].key : '*', ledger: c.defaultLedger,
          show: 'all', unit: 'lakh', tab: 'GLAccount', by: 'GLAccount', path: [], order: 'code',
        };
        this.set('ready', true);
      })().catch(e => { this.opening = null; throw e; });
    },

    // ---- Moving around
    async show(n) {
      this.at = n;
      this.popover?.close();
      this.byId('page').setBusy(true);
      try { await this.open(); } catch (e) { return this.fail(e); }
      if (this.at !== n) return;
      if (!this.states[n]) return this.getOwnerComponent().getRouter().navTo('start', {}, true); // after a reload
      this.set('find', '');
      this.load();
    },
    go(change) {
      this.states.length = this.at + 1;
      this.states.push({ ...this.states[this.at], ...change });
      this.getOwnerComponent().getRouter().navTo('view', { n: this.states.length - 1 });
    },
    goTo(by, path, tab) { this.go({ by, path, order: orderFor(by), ...(tab ? { tab } : {}) }); },

    onTab(e) {
      const key = e.getParameter('key');
      if (key === 'checks') this.go({ tab: 'checks' }); else this.goTo(key, [], key);
    },
    onOpenChecks() { this.go({ tab: 'checks' }); },
    onLeaveChecks() { const s = this.states[this.at]; this.go({ tab: this.tabOf(s) }); },
    tabOf(s) { const id = s.path[0]?.dim || s.by; return TABS.includes(id) ? id : 'GLAccount'; },
    onBreakdown(e) { this.goTo(e.getSource().getSelectedKey(), this.states[this.at].path); },
    onBack() { this.backTo(this.states[this.at].path.length - 1); },
    backTo(i) { const p = this.states[this.at].path; this.goTo(p[i].dim, p.slice(0, i)); },

    // Filters change the current step instead of adding one
    onFilter(e) {
      const key = this.getView().getLocalId(e.getSource().getId()), value = e.getSource().getSelectedKey(), s = { ...this.states[this.at], [key]: value };
      if (key === 'from' && s.from > s.to) s.to = s.from;
      if (key === 'to' && s.to < s.from) s.from = s.to;
      this.states[this.at] = s;
      this.load();
    },
    onFind(e) { this.set('find', e.getParameter('newValue')); this.draw(); },
    onRefresh() { this.service?.clear(); this.show(this.at); },

    // ---- Loading
    async load() {
      const s = this.states[this.at], mine = ++this.run, c = this.config;
      this.set('state', { ...s });
      this.set('canExport', false);
      this.byId('page').setBusy(true);
      const codes = s.company === '*' ? c.companies.map(x => x.key) : [s.company];
      this.set('companyText', codes.length > 4 ? `${codes.length} company codes` : codes.join(', ').replace(/, ([^,]*)$/, ' and $1'));
      this.set('periodText', `${monthName(s.from)} to ${monthName(s.to)}`);
      const q = { from: s.from, to: s.to, ledger: s.ledger, companies: codes }, last = s.path.at(-1);
      try {
        const [data, parent] = await Promise.all([
          this.service.read({ ...q, by: s.by, path: s.path }),
          last ? this.service.read({ ...q, by: last.dim, path: s.path }).catch(() => null) : null,
        ]);
        if (mine !== this.run) return;
        this.data = data;
        this.checks = calc.runChecks({ rows: data.rows, parent: parent?.rows, path: s.path, dim: this.dim(s.by), from: s.from, to: s.to, config: c, creditSign: data.creditSign });
        this.draw();
        this.byId('page').setBusy(false);
      } catch (e) {
        if (mine === this.run) this.fail(e);
      }
    },
    fail(e) {
      if (!(e instanceof AppError)) { console.error(e); e = new AppError('PAGE', 'Something went wrong in the page'); } // eslint-disable-line no-console
      this.set('error', { title: e.title, text: [e.detail, e.hint].filter(Boolean).join('\n\n') });
      this.set('mode', 'error');
      this.set('warnText', '');
      this.set('canExport', false);
      this.byId('page').setBusy(false);
    },

    // ---- Drawing
    unitText(unit) {
      const cur = [...new Set(this.data.rows.map(r => r.cur))];
      const sign = cur.length > 1 ? '' : cur[0] === 'INR' || (!cur.length && this.config.sample) ? '₹' : cur[0] || '';
      return [sign, UNITS[unit][1]].filter(Boolean).join(' ') || 'Full amounts';
    },
    amount(n, unit) {
      const t = NUMBER.format(n / UNITS[unit][0]);
      return t === '-0.00' ? '0.00' : t;
    },
    visible() {
      const s = this.states[this.at];
      return calc.view(this.data.rows, { show: s.show, order: s.order, find: this.model.getProperty('/find') });
    },
    draw() {
      const s = this.states[this.at], d = this.dim(s.by), all = this.data.rows, rows = this.visible(), sums = calc.totals(rows);
      const many = new Set(all.map(r => r.cur)).size > 1, warn = this.checks.filter(c => c.state === 'warn');
      const money = r => Object.fromEntries(calc.FIELDS.map(f => [f, this.amount(r[f], s.unit)]));
      const label = this.text(rows.length < all.length ? 'totalShown' : 'total');
      // Replace, do not merge: merging would leave rows of the previous list in the table.
      this.model.setData({
        ...this.model.getData(),
        state: { ...s },
        mode: s.tab === 'checks' ? 'checks' : 'table',
        units: Object.keys(UNITS).map(key => ({ key, text: key === 'full' ? 'Full amounts' : this.unitText(key) })),
        unitText: this.unitText(s.unit), title: d.many, one: d.one, count: rows.length === all.length ? `${all.length}` : `${rows.length} of ${all.length}`,
        rows: rows.map(r => ({ source: r, name: name(r), code: [r.text ? r.key : '', many ? r.cur : ''].filter(Boolean).join(' · '), ...money(r) })),
        noData: this.text(all.length ? 'noMatch' : 'noPostings'), canExport: rows.length > 0 && s.tab !== 'checks',
        totals: {
          label: sums.map(t => (many ? `${label} ${t.cur || 'no currency'}` : label)).join('\n'),
          ...Object.fromEntries(calc.FIELDS.map(f => [f, sums.map(t => this.amount(t[f], s.unit)).join('\n')])),
        },
        choices: this.choices(s.path.map(p => p.dim)),
        tabs: [...TABS.filter(id => this.dim(id)).map(id => ({ key: id, text: this.dim(id).many })), { key: 'checks', text: this.text('checks', warn.length) }],
        warnText: warn.length ? this.text('warnStrip', warn.map(c => c.title).join('; ')) : '',
        checksTitle: this.text('checks', warn.length), backTo: this.text('backTo', d.many),
        checksFor: this.text('checksFor', [...s.path.map(name), d.many].join(' › '), monthName(s.from), monthName(s.to)),
        checks: ['warn', 'note', 'ok'].flatMap(k => this.checks.filter(c => c.state === k)).map(c => ({ ...c, valueState: STATES[c.state][0], icon: STATES[c.state][1] })),
      });
      const crumbs = this.byId('crumbs');
      crumbs.destroyLinks();
      s.path.forEach((p, i) => crumbs.addLink(new Link({ text: `${this.dim(p.dim).many}: ${p.text ? `${p.text} (${p.key})` : name(p)}`, press: () => this.backTo(i) })));
    },

    // ---- Drill-down
    choices(used) { return this.config.dims.filter(d => d.id !== 'Ledger' && !used.includes(d.id)).map(({ id, one, many }) => ({ id, one, many })); },
    onRow(e) {
      const item = e.getSource(), row = item.getBindingContext('view').getObject().source, s = this.states[this.at];
      const items = this.choices([...s.path.map(p => p.dim), s.by]);
      if (!this.popover) {
        this.popover = new ResponsivePopover({ placement: 'Auto', contentWidth: '20rem', content: [new List()] });
        this.getView().addDependent(this.popover);
      }
      const list = this.popover.getContent()[0];
      list.destroyItems();
      list.setNoDataText(this.text('nothingLeft'));
      for (const d of items) list.addItem(new StandardListItem({ title: d.many, type: 'Active', press: () => {
        this.popover.close();
        this.goTo(d.id, [...s.path, { dim: s.by, key: row.key, text: row.text }]);
      } }));
      this.popover.setTitle(this.text('breakDown', name(row)));
      this.popover.openBy(item.getCells()[0]);
    },

    // ---- Excel: exactly the rows of the current view
    excelFile() {
      const s = this.states[this.at], c = this.config, d = this.dim(s.by), rows = this.visible(), u = UNITS[s.unit][0], find = this.model.getProperty('/find');
      const num = r => calc.FIELDS.map(f => r[f] / u), get = k => this.model.getProperty(`/${k}`);
      const bytes = xlsx.workbook({
        sheet: `${c.sample ? 'SAMPLE ' : ''}${d.many}`, title: `${c.sample ? 'SAMPLE DATA: ' : ''}Trial balance by ${d.one}`,
        info: [
          ['System', c.sample ? 'SAMPLE DATA, not from SAP' : get('system')], ['Period', get('periodText')], ['Company', get('companyText')], ['Ledger', s.ledger],
          ['Rows', this.byId('show').getSelectedItem().getText() + (find ? `, find "${find}"` : '')], ['Amounts', this.unitText(s.unit)], ['Read at', this.data.readAt.toLocaleString('en-GB')],
          ...s.path.map(p => [this.dim(p.dim).one, [p.key || 'Not assigned', p.text].filter(Boolean).join(' ')]),
          ...this.checks.filter(x => x.state === 'warn').map(x => ['Check', x.title]),
        ],
        head: ['Code', d.one, 'Currency', ...calc.FIELDS.map(f => this.text(f))],
        rows: rows.map(r => [r.key, r.text || (r.key ? '' : 'Not assigned'), r.cur, ...num(r)]),
        sums: calc.totals(rows).map(t => ['Total', '', t.cur, ...num(t)]),
      });
      return { bytes, name: `${c.sample ? 'SAMPLE-' : ''}trial-balance-${d.many.replace(/\W+/g, '-').toLowerCase()}-${s.from}-to-${s.to}.xlsx` };
    },
    onExcel() {
      const file = this.excelFile();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([file.bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    },
  });
});
