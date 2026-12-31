sap.ui.define(['./AppError', './metadata', './mapping', './tb', './profit'], (AppError, metadata, mapping, tb, profit) => {
  'use strict';

  const NAME = 'ZUI_TRIALBALANCE_O2/';

  function sapMessage(text) {
    try {
      const m = JSON.parse(text)?.error?.message;
      return String(m?.value ?? m ?? '').slice(0, 500);
    } catch {
      return (/<message[^>]*>([^<]*)</.exec(text)?.[1] || '').slice(0, 500);
    }
  }

  function explain(status, text) {
    try {
      const e = JSON.parse(text).error; // written by the local server, already clear
      if (e?.title) return new AppError(e.code, e.title, e.detail, e.hint, status);
    } catch { /* SAP's own error, explained below */ }
    const msg = sapMessage(text);
    const said = msg ? `SAP said: ${msg}` : `SAP answered with HTTP ${status}.`;
    if (status === 401) return new AppError('SAP_401', 'SAP did not accept the user or password', said, 'In the launchpad, sign in again. If you run it locally, check SAP_USER and SAP_PASSWORD in .env, then restart the app. Repeated attempts with a wrong password can lock the user.', status);
    if (status === 403) return new AppError('SAP_403', 'You may not read this data', said, 'In the launchpad, your business role needs the Trial Balance app and rights for the company code and ledger. Locally, check that the communication arrangement for this service uses your user.', status);
    if (status === 404) return new AppError('SAP_404', 'SAP could not find the trial balance service', said, 'Check that the service binding ZUI_TRIALBALANCE_O2 is published in this system. Locally, SAP_BASE_URL needs the "-api" host.', status);
    if (/DBSQL|abnormally terminated|time.?out/i.test(msg) || status === 504) return new AppError('SAP_TOO_LARGE', 'The request was too large for SAP', said, 'Choose a shorter period or one company code. SAP recommends reading one fiscal period at a time.', status);
    if (status === 400) return new AppError('SAP_400', 'SAP rejected the request', said, 'A parameter, filter or field name may be wrong. Compare webapp/config.json with $metadata (npm run metadata).', status);
    return new AppError('SAP_ERROR', 'SAP could not complete the request', said, 'Try again. If it keeps failing, check the service in SAP.', status);
  }

  return class Service {
    constructor(url, config) {
      this.url = url;
      this.config = config;
      this.cache = new Map();
      this.get = this.get.bind(this);
    }

    // path is relative to the service. SAP's next-page links are full addresses, so only their last part is used.
    async get(path) {
      if (/^(https?:)?\//.test(path)) {
        const at = path.indexOf(`/${NAME}`);
        if (at < 0) throw new AppError('BLOCKED', 'A link outside the trial balance service was blocked');
        path = path.slice(at + 1 + NAME.length);
      }
      let res, text;
      try {
        res = await fetch(this.url + path, { headers: { Accept: path.startsWith('$metadata') ? 'application/xml' : 'application/json' } });
        text = await res.text();
      } catch {
        throw new AppError('OFFLINE', 'The app could not reach its server', '', 'If you run it locally, start it again with npm start, then choose Refresh.');
      }
      this.sample = res.headers.get('X-TB-Sample') === 'true';
      this.system = res.headers.get('X-TB-System') || this.system;
      if (!res.ok) throw explain(res.status, text);
      if (/text\/html/i.test(res.headers.get('content-type') || '')) throw new AppError('SAP_LOGIN', 'SAP sent a web page instead of data', '', 'Sign in again and reload the app.');
      return text;
    }

    // Reads $metadata, company codes and ledgers. Returns what the page and the checks need.
    async open() {
      const md = this.md = metadata.parseMetadata(await this.get('$metadata'));
      const map = this.map = mapping.resolveMapping(md, this.config.mapping);
      const wanted = this.sample ? [] : this.config.companyCodes || [], notes = [];
      let companies = wanted.map(key => ({ key, text: '' }));
      try {
        const all = await tb.readValues(this.get, md, 'CompanyCode');
        companies = wanted.length ? companies.map(c => all.find(a => a.key === c.key) || c) : all;
      } catch (e) {
        if (!wanted.length) throw new AppError('COMPANIES', 'The list of company codes could not be read', [e.title, e.detail].filter(Boolean).join('. '), 'Enter your company codes under companyCodes in webapp/config.json.');
        notes.push('The company code names could not be read, so only the codes from webapp/config.json are shown.');
      }
      if (!companies.length) throw new AppError('COMPANIES', 'SAP returned no company codes', '', 'Enter your company codes under companyCodes in webapp/config.json, or check the authorization of the user.');
      let ledgers = [];
      try { ledgers = await tb.readValues(this.get, md, 'Ledger'); } catch { /* replaced below */ }
      const standard = this.config.defaultLedger || '0L';
      if (!ledgers.length) {
        ledgers = [{ key: standard, text: '' }];
        notes.push(`The list of ledgers could not be read. Ledger ${standard} from webapp/config.json is used.`);
      }
      return {
        companies, ledgers, notes, dims: Object.values(map.dims), missing: map.missing, auto: map.auto, hasCurrency: !!map.currency,
        defaultLedger: ledgers.some(l => l.key === standard) ? standard : ledgers[0].key,
        fyStart: this.config.fiscalYearStartMonth || 4, profit: this.config.profit || {}, confirmed: map.confirmed || this.sample, sample: this.sample, system: this.system,
      };
    }

    // q: { from, to, by, companies, ledger, path: [{ dim, key }] }
    async read(q) {
      // One request per company code: SAP can time out on some filters when several are read together.
      const split = q.companies.length <= 4 ? q.companies.map(c => [c]) : [q.companies];
      const parts = await Promise.all(split.map(async companies => {
        const path = tb.buildQuery(this.map, { ...q, companies });
        if (!this.cache.has(path)) this.cache.set(path, { rows: await tb.readAll(this.get, path), readAt: new Date() });
        return this.cache.get(path);
      }));
      const readAt = new Date(Math.min(...parts.map(p => p.readAt))); // the oldest part
      return { ...tb.normalise(this.map, q.by, parts.flatMap(p => p.rows)), readAt };
    }

    // The same for customer profitability. by: a dimension or 'Month'. Returns { rows, readAt }.
    async readProfit(q) {
      if (!this.profitReady) { profit.checkMetadata(this.md); this.profitReady = true; }
      const parts = await Promise.all((q.companies.length <= 4 ? q.companies.map(c => [c]) : [q.companies]).map(async companies => {
        const path = profit.buildQuery({ ...q, companies });
        if (!this.cache.has(path)) this.cache.set(path, { rows: await tb.readAll(this.get, path), readAt: new Date() });
        return this.cache.get(path);
      }));
      return { rows: profit.normalise(q.by, parts.flatMap(p => p.rows), this.config.fiscalYearStartMonth || 4), readAt: new Date(Math.min(...parts.map(p => p.readAt))) };
    }

    clear() { this.cache.clear(); }
  };
});
