sap.ui.define([
  'sap/ui/core/mvc/Controller', 'sap/ui/model/json/JSONModel', 'sap/m/Link', 'sap/m/List', 'sap/m/StandardListItem', 'sap/m/ResponsivePopover',
  'sap/m/MessageToast', '../model/AppError', '../model/Service',
], (Controller, JSONModel, Link, List, StandardListItem, ResponsivePopover, MessageToast, AppError, Service) => {
  'use strict';

  // Shared by the reports: start, filters, steps, drill-down and messages.
  // A report adds: ROUTE, OTHER, TABS, FIRST, MONTHS_BACK, dims(), orderFor(), read(), draw(), excelFile().
  const UNITS = { lakh: [1e5, 'lakh'], crore: [1e7, 'crore'], thousand: [1e3, 'thousand'], million: [1e6, 'million'], full: [1, ''] };
  const NUMBER = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const monthName = ym => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const name = r => r.text || r.key || 'Not assigned';
  const STATES = { warn: ['Warning', 'sap-icon://alert'], note: ['Information', 'sap-icon://information'], ok: ['Success', 'sap-icon://accept'] };

  const Report = Controller.extend('zfi.trialbalance.controller.Report', {
    onInit() {
      this.model = new JSONModel({ ready: false, mode: 'none', state: { path: [], companies: [] }, report: this.ROUTE, totals: {}, error: {}, find: '' });
      this.model.setSizeLimit(60000);
      this.getView().setModel(this.model, 'view');
      // Each step of the drill-down gets a number. Only the number is in the address, never customer or account codes.
      this.states = [];
      this.run = 0;
      const router = this.getOwnerComponent().getRouter();
      router.getRoute(this.ROUTE).attachPatternMatched(() => this.show(0));
      router.getRoute(`${this.ROUTE}View`).attachPatternMatched(e => this.show(Number(e.getParameter('arguments').n)));
    },

    onExit() { this.popover?.destroy(); },

    text(key, ...args) { return this.getOwnerComponent().getModel('i18n').getResourceBundle().getText(key, args); },
    set(key, value) { this.model.setProperty(`/${key}`, value); },
    dim(id) { return this.dims().find(d => d.id === id); },

    // ---- Start
    // Both reports use one connection, so $metadata and the lists are read once.
    connect() {
      const component = this.getOwnerComponent();
      return component.connection ??= (async () => {
        const res = await fetch(sap.ui.require.toUrl('zfi/trialbalance/config.json'));
        if (!res.ok) throw new AppError('CONFIG', 'webapp/config.json could not be read');
        let settings;
        try { settings = await res.json(); } catch { throw new AppError('CONFIG', 'webapp/config.json is not valid', '', 'Check the commas and quotation marks in the file.'); }
        const service = component.service = new Service(component.getManifestObject().resolveUri(component.getManifestEntry('/sap.app/dataSources/mainService/uri')), settings);
        return { service, config: await service.open() };
      })().catch(e => { component.connection = null; throw e; });
    },
    open() {
      return this.opening ??= (async () => {
        try { Object.assign(this, await this.connect()); } finally {
          const service = this.getOwnerComponent().service;
          this.set('system', service?.system || location.host);
          this.set('sample', !!service?.sample);
        }
        const c = this.config, now = new Date();
        const months = Array.from({ length: 48 }, (_, i) => {
          const d = new Date(now.getFullYear(), now.getMonth() - i, 1), key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
          return { key, text: monthName(key) };
        });
        const item = x => ({ key: x.key, text: [x.key, x.text].filter(Boolean).join(' ') }), codes = c.companies.map(x => x.key);
        this.set('months', months);
        this.set('companies', c.companies.map(item));
        this.set('ledgers', c.ledgers.map(item));
        this.states[0] = {
          from: months[this.MONTHS_BACK].key, to: months[0].key, companies: codes.length > 3 ? codes.slice(0, 1) : codes, ledger: c.defaultLedger,
          unit: 'lakh', path: [], ...this.FIRST,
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
      if (!this.states[n]) return this.getOwnerComponent().getRouter().navTo(this.ROUTE, {}, true); // after a reload
      const component = this.getOwnerComponent();
      if (n === 0 && component.carry) this.states = [{ ...this.states[0], ...this.FIRST, path: [], ...component.carry }]; // coming from the other report
      component.carry = null;
      this.set('find', '');
      this.load();
    },
    go(change) {
      this.states.length = this.at + 1;
      this.states.push({ ...this.states[this.at], ...change });
      this.getOwnerComponent().getRouter().navTo(`${this.ROUTE}View`, { n: this.states.length - 1 });
    },
    goTo(by, path, tab) { this.go({ by, path, order: this.orderFor(by), ...(tab ? { tab } : {}) }); },

    onTab(e) {
      const key = e.getParameter('key');
      if (key === 'checks') this.go({ tab: 'checks' }); else this.goTo(key, [], key);
    },
    onOpenChecks() { this.go({ tab: 'checks' }); },
    onLeaveChecks() { const s = this.states[this.at]; this.go({ tab: this.tabOf(s) }); },
    tabOf(s) { const id = s.path[0]?.dim || s.by; return this.TABS.includes(id) ? id : this.FIRST.tab; },
    onBreakdown(e) { this.goTo(e.getSource().getSelectedKey(), this.states[this.at].path); },
    onBack() { this.backTo(this.states[this.at].path.length - 1); },
    backTo(i) { const p = this.states[this.at].path; this.goTo(p[i].dim, p.slice(0, i)); },

    onReport(e) {
      const key = e.getParameter('item').getKey(), s = this.states[this.at];
      this.set('report', this.ROUTE); // this page keeps its own button pressed
      if (key === this.ROUTE) return;
      if (s) this.getOwnerComponent().carry = { from: s.from, to: s.to, companies: s.companies, ledger: s.ledger, unit: s.unit };
      this.getOwnerComponent().getRouter().navTo(key);
    },

    // Filters change the current step instead of adding one
    onFilter(e) {
      const key = this.getView().getLocalId(e.getSource().getId()), value = e.getSource().getSelectedKey(), s = { ...this.states[this.at], [key]: value };
      if (key === 'from' && s.from > s.to) s.to = s.from;
      if (key === 'to' && s.to < s.from) s.from = s.to;
      this.states[this.at] = s;
      this.load();
    },
    // Read again only when the list of company codes is closed, not after each tick
    onCompanies(e) {
      const companies = this.config.companies.map(c => c.key).filter(k => e.getSource().getSelectedKeys().includes(k)), s = this.states[this.at];
      if (!companies.length) {
        MessageToast.show(this.text('chooseCompany'));
        return this.set('state/companies', [...s.companies]);
      }
      if (companies.join() === s.companies.join()) return;
      this.states[this.at] = { ...s, companies };
      this.load();
    },
    onFind(e) { this.set('find', e.getParameter('newValue')); this.draw(); },
    onRefresh() { this.service?.clear(); this.show(this.at); },

    // ---- Loading
    async load() {
      const s = this.states[this.at], mine = ++this.run, codes = s.companies;
      this.set('state', { ...s, companies: [...codes] });
      this.set('canExport', false);
      this.byId('page').setBusy(true);
      this.set('companyText', codes.length > 4 ? `${codes.length} company codes` : codes.join(', ').replace(/, ([^,]*)$/, ' and $1'));
      this.set('periodText', `${monthName(s.from)} to ${monthName(s.to)}`);
      try {
        const got = await this.read(s, { from: s.from, to: s.to, ledger: s.ledger, companies: codes });
        if (mine !== this.run) return;
        Object.assign(this, got); // data and checks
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
    // The part of the page that is the same in every report
    common(s, title) {
      const warn = this.checks.filter(c => c.state === 'warn');
      return {
        ...this.model.getData(), title,
        state: { ...s, companies: [...s.companies] },
        units: Object.keys(UNITS).map(key => ({ key, text: key === 'full' ? 'Full amounts' : this.unitText(key) })), unitText: this.unitText(s.unit),
        choices: this.choices(s.path.map(p => p.dim)),
        tabs: [...this.TABS.map(id => ({ key: id, text: this.dim(id)?.many || (id === 'Summary' && this.text('summary')) })).filter(t => t.text), { key: 'checks', text: this.text('checks', warn.length) }],
        warnText: warn.length ? this.text('warnStrip', warn.map(c => c.title).join('; ')) : '',
        checksTitle: this.text('checks', warn.length), backTo: this.text('backTo', title),
        checksFor: this.text('checksFor', [...s.path.map(name), title].join(' › '), monthName(s.from), monthName(s.to)),
        checks: ['warn', 'note', 'ok'].flatMap(k => this.checks.filter(c => c.state === k)).map(c => ({ ...c, valueState: STATES[c.state][0], icon: STATES[c.state][1] })),
      };
    },
    drawPath(path) {
      const crumbs = this.byId('crumbs');
      crumbs.destroyLinks();
      path.forEach((p, i) => crumbs.addLink(new Link({ text: `${this.dim(p.dim).many}: ${p.text && p.text !== p.key ? `${p.text} (${p.key})` : name(p)}`, press: () => this.backTo(i) })));
    },

    // ---- Drill-down
    choices(used) { return this.dims().filter(d => d.id !== 'Ledger' && !used.includes(d.id)).map(({ id, one, many }) => ({ id, one, many })); },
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

    // ---- Excel
    excelInfo(s, more = []) {
      const get = k => this.model.getProperty(`/${k}`);
      return [
        ['System', this.config.sample ? 'SAMPLE DATA, not from SAP' : get('system')], ['Period', get('periodText')], ['Company', s.companies.join(', ')], ['Ledger', s.ledger],
        ...more, ['Amounts', this.unitText(s.unit)], ['Read at', this.data.readAt.toLocaleString('en-GB')],
        ...s.path.map(p => [this.dim(p.dim).one, [p.key || 'Not assigned', p.text].filter(Boolean).join(' ')]),
        ...this.checks.filter(x => x.state === 'warn').map(x => ['Check', x.title]),
      ];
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
  Object.assign(Report, { UNITS, monthName, rowName: name });
  return Report;
});
