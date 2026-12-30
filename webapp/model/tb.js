sap.ui.define(['./AppError', './mapping'], (AppError, mapping) => {
  'use strict';
  const { textField } = mapping;

  const MAX_ROWS = 50000;
  const quote = v => `'${String(v).replace(/'/g, "''")}'`;
  const enc = encodeURIComponent;

  function literal(type, value) {
    if (type === 'Edm.DateTime') return `datetime'${value}T00:00:00'`;
    if (type === 'Edm.String') return quote(String(value).replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$1$2$3'));
    return String(value);
  }

  function monthRange(from, to) {
    const ok = /^\d{4}-(0[1-9]|1[0-2])$/;
    if (!ok.test(from || '') || !ok.test(to || '')) throw new AppError('INPUT', 'Choose a From month and a To month', '', '', 400);
    if (from > to) throw new AppError('INPUT', 'The From month is after the To month', '', 'Choose a From month that is the same as or earlier than the To month.', 400);
    const [y, m] = to.split('-').map(Number);
    return { from: `${from}-01`, to: `${to}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}` };
  }

  function buildQuery(map, q) {
    const { from, to } = monthRange(q.from, q.to);
    const by = map.dims[q.by];
    if (!by) throw new AppError('INPUT', 'This breakdown is not available', q.by || '', '', 400);
    if (!q.companies?.length) throw new AppError('INPUT', 'Choose a company code', '', '', 400);
    if (!q.ledger) throw new AppError('INPUT', 'Choose a ledger', '', '', 400);

    const params = [[map.from, from], [map.to, to], ...map.extra.map(p => [p, p.value])]
      .map(([p, v]) => `${p.name}=${enc(literal(p.type, v))}`).join(',');
    const eq = (f, v) => `${f} eq ${quote(v)}`;
    const cc = q.companies.map(c => eq(map.dims.CompanyCode.field, c));
    const filter = [cc.length > 1 ? `(${cc.join(' or ')})` : cc[0], eq(map.dims.Ledger.field, q.ledger)];
    for (const [f, v] of Object.entries(map.fixed)) filter.push(eq(f, v));
    for (const { dim, key } of q.path || []) {
      if (!map.dims[dim]) throw new AppError('INPUT', 'This drill-down step is not available', dim, '', 400);
      filter.push(eq(map.dims[dim].field, key));
    }
    const select = [by.field, by.text, map.currency, ...Object.values(map.measures)].filter(Boolean);
    return `${map.setName}(${params})/${map.nav}?$select=${enc(select.join(','))}&$filter=${enc(filter.join(' and '))}&$format=json`;
  }

  async function readAll(get, path) {
    const rows = [];
    let next = path;
    const seen = new Set();
    while (next) {
      if (seen.has(next)) throw new AppError('PAGING', 'SAP repeated the same page of results');
      seen.add(next);
      let d;
      try { d = JSON.parse(await get(next)).d; } catch (e) {
        if (e instanceof AppError) throw e;
        throw new AppError('FORMAT', 'SAP sent an answer that could not be read');
      }
      const page = Array.isArray(d) ? d : d?.results;
      if (!Array.isArray(page)) throw new AppError('FORMAT', 'SAP sent an answer without results');
      for (const r of page) rows.push(r);
      next = d.__next || null;
      // Never show part of the data as if it were everything.
      if (rows.length > MAX_ROWS) throw new AppError('TOO_MANY', `More than ${MAX_ROWS.toLocaleString('en')} rows`, '',
        'Choose a shorter period, one company code, or drill down from a smaller list.');
    }
    return rows;
  }

  const milli = v => {
    if (v === undefined || v === null || v === '') return 0;
    const n = Number(v);
    if (!Number.isFinite(n)) throw new AppError('FORMAT', 'SAP sent an amount that is not a number', String(v).slice(0, 40));
    return Math.round(n * 1000);
  };

  function normalise(map, by, raw) {
    const m = map.measures, d = map.dims[by], rows = new Map();
    const first = raw[0];
    if (first) for (const f of [d.field, ...Object.values(m)]) if (!(f in first)) {
      throw new AppError('FORMAT', `SAP did not return the field ${f}`, '', 'Check webapp/config.json against $metadata.');
    }
    // Some SAP queries return credits as negative numbers. Use whichever sign makes the balances add up.
    let sign = map.creditSign;
    if (!['positive', 'negative'].includes(sign)) {
      let pos = 0, neg = 0;
      for (const r of raw) {
        const [o, dr, cr, cl] = [m.opening, m.debit, m.credit, m.closing].map(k => milli(r[k]));
        pos += Math.abs(o + dr - cr - cl);
        neg += Math.abs(o + dr + cr - cl);
      }
      sign = neg < pos ? 'negative' : 'positive';
    }
    for (const r of raw) {
      const key = String(r[d.field] ?? ''), cur = String((map.currency && r[map.currency]) || '');
      const id = JSON.stringify([key, cur]);
      let x = rows.get(id);
      if (!x) rows.set(id, x = { key, text: '', cur, opening: 0, debit: 0, credit: 0, closing: 0 });
      x.text ||= String((d.text && r[d.text]) || '');
      x.opening += milli(r[m.opening]);
      x.debit += milli(r[m.debit]);
      x.credit += milli(r[m.credit]) * (sign === 'negative' ? -1 : 1);
      x.closing += milli(r[m.closing]);
    }
    // A currency row without any amounts carries no information (SAP can add one for unassigned units).
    const list = [...rows.values()].filter(r => r.cur || r.opening || r.debit || r.credit || r.closing || !map.currency);
    return { rows: list.map(r => ({ ...r, opening: r.opening / 1000, debit: r.debit / 1000, credit: r.credit / 1000, closing: r.closing / 1000 })), creditSign: sign };
  }

  // Company codes and ledgers come from the service's own value-help sets.
  async function readValues(get, md, setName) {
    const type = md.types[md.sets[setName]];
    if (!type) throw new AppError('VALUES', `SAP offers no list for ${setName}`);
    const prop = type.props.find(p => p.Name === setName) || type.props.find(p => p.Name === `${setName}_ID`)
      || type.props.find(p => type.keys.includes(p.Name) && p.Type === 'Edm.String');
    if (!prop) throw new AppError('VALUES', `The key of the ${setName} list is not clear`, type.props.map(p => p.Name).join(', '));
    const text = textField(type, prop) || type.props.find(p => p.Name === `${setName}_TEXT`)?.Name;
    const rows = await readAll(get, `${setName}?$select=${enc([prop.Name, text].filter(Boolean).join(','))}&$format=json`);
    const seen = new Map();
    for (const r of rows) if (r[prop.Name]) seen.set(r[prop.Name], (text && r[text]) || '');
    return [...seen].map(([key, t]) => ({ key, text: t })).sort((a, b) => a.key.localeCompare(b.key));
  }

  return { buildQuery, monthRange, normalise, readAll, readValues };
});
