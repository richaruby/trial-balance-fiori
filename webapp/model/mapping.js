sap.ui.define(['./AppError'], (AppError) => {
  'use strict';

  const DIMENSIONS = {
    GLAccount:     { one: 'G/L account', many: 'G/L accounts', names: ['GLAccount'] },
    Customer:      { one: 'Customer', many: 'Customers', names: ['Customer'] },
    Material:      { one: 'Material', many: 'Materials', names: ['Product', 'Material'] },
    SoldProduct:   { one: 'Product sold', many: 'Products sold', names: ['SoldProduct'] },
    ProductGroup:  { one: 'Product group', many: 'Product groups', names: ['ProductGroup'] },
    MaterialGroup: { one: 'Product sold group', many: 'Product sold groups', names: ['SoldProductGroup', 'MaterialGroup'] },
    ProfitCenter:  { one: 'Profit center', many: 'Profit centers', names: ['ProfitCenter'] },
    Segment:       { one: 'Segment', many: 'Segments', names: ['Segment'] },
    Plant:         { one: 'Plant', many: 'Plants', names: ['Plant'] },
    CompanyCode:   { one: 'Company code', many: 'Company codes', names: ['CompanyCode'] },
    Ledger:        { one: 'Ledger', many: 'Ledgers', names: ['Ledger'] },
  };

  const MEASURES = {
    opening: /^(Starting|Opening|Start)Bal(ance)?.*(CoCode|CompanyCode)/i,
    debit:   /^Debit.*(CoCode|CompanyCode)/i,
    credit:  /^Credit.*(CoCode|CompanyCode)/i,
    closing: /^(Ending|Closing|End)Bal(ance)?.*(CoCode|CompanyCode)/i,
  };

  function fail(title, detail) {
    return new AppError('MAPPING', title, detail, 'Enter the right name in webapp/config.json and reload. "npm run metadata" lists the names SAP offers.', 500);
  }

  function textField(type, prop, given) {
    const names = type.props.map(p => p.Name);
    if (given) {
      if (!names.includes(given)) throw fail(`Text field ${given} does not exist in SAP`, '');
      return given;
    }
    return [prop['sap:text'], `${prop.Name}Name`, `${prop.Name}_T`, `${prop.Name}_TEXT`, `${prop.Name}_Text`]
      .find(n => n && n !== prop.Name && names.includes(n)) || null;
  }

  // Turns $metadata plus mapping.json into the exact names used in requests.
  // "auto" lists every name that was found by pattern and not written down by a person.
  function resolveMapping(md, cfg) {
    const auto = [];
    const setName = cfg.entitySet;
    const paramType = md.types[md.sets[setName]];
    if (!paramType) throw fail(`Entity set ${setName} was not found`, `SAP offers: ${Object.keys(md.sets).slice(0, 40).join(', ')}`);

    const navs = paramType.navs.filter(n => md.types[n.target]);
    let nav = cfg.navigation ? navs.find(n => n.Name === cfg.navigation) : null;
    if (!nav) {
      if (cfg.navigation || navs.length !== 1) throw fail('The link from the parameters to the results is not clear',
        `Navigation properties found: ${navs.map(n => n.Name).join(', ') || 'none'}`);
      nav = navs[0];
      auto.push({ use: 'Results link', name: nav.Name });
    }
    const result = md.types[nav.target];
    const find = n => result.props.find(p => p.Name === n);

    // Parameters
    const params = paramType.props.filter(p => paramType.keys.includes(p.Name));
    const pick = (role, re) => {
      const given = cfg.parameters?.[role];
      const hits = given ? params.filter(p => p.Name === given) : params.filter(p => re.test(p.Name) && /date/i.test(p.Name));
      if (hits.length !== 1) throw fail(`The "${role}" date parameter is not clear`, `Parameters in SAP: ${params.map(p => p.Name).join(', ') || 'none'}`);
      if (!given) auto.push({ use: `${role === 'from' ? 'From' : 'To'} date parameter`, name: hits[0].Name });
      return { name: hits[0].Name, type: hits[0].Type };
    };
    const from = pick('from', /(^|_)(From|Start)/i), to = pick('to', /(^|_)(To|End)/i);
    const extra = [];
    for (const p of params) {
      if (p.Name === from.name || p.Name === to.name) continue;
      const value = cfg.parameters?.extra?.[p.Name];
      if (value === undefined) throw fail(`SAP needs one more parameter: ${p.Name}`,
        `${p['sap:label'] || 'No description'} (${p.Type}). Add it under parameters.extra.`);
      extra.push({ name: p.Name, type: p.Type, value });
    }

    // Amounts
    const isMeasure = p => p['sap:aggregation-role'] === 'measure' || (!p['sap:aggregation-role'] && p.Type === 'Edm.Decimal');
    const all = result.props.filter(isMeasure);
    const measures = {};
    for (const [role, re] of Object.entries(MEASURES)) {
      const given = cfg.measures?.[role];
      const hits = given ? all.filter(p => p.Name === given) : all.filter(p => re.test(p.Name));
      if (hits.length !== 1) throw fail(`The ${role} amount field is not clear`,
        `${given ? `${given} is not an amount field.` : hits.length ? `More than one match: ${hits.map(h => h.Name).join(', ')}.` : 'No match.'} Amount fields in SAP: ${all.map(p => p.Name).join(', ') || 'none'}`);
      measures[role] = hits[0].Name;
      if (!given) auto.push({ use: `${role[0].toUpperCase()}${role.slice(1)} amount`, name: hits[0].Name });
    }
    if (new Set(Object.values(measures)).size !== 4) throw fail('Two amounts use the same SAP field', JSON.stringify(measures));
    const units = [...new Set(Object.values(measures).map(m => find(m)['sap:unit']).filter(Boolean))];
    // SAP gives each company code amount its own unit field; CompanyCodeCurrency is the common one.
    const common = find('CompanyCodeCurrency')?.['sap:semantics'] === 'currency-code' ? 'CompanyCodeCurrency' : null;
    if (units.length > 1 && !common) throw fail('The four amounts use different currency fields', units.join(', '));
    const currency = units.length > 1 ? common : units[0] && find(units[0]) ? units[0] : null;

    // Dimensions
    const dims = {}, missing = [];
    for (const [id, d] of Object.entries(DIMENSIONS)) {
      const given = cfg.dimensions?.[id] || {};
      if (given.field && !find(given.field)) throw fail(`Field ${given.field} for ${d.one} does not exist in SAP`, '');
      const field = given.field || d.names.find(n => find(n));
      if (!field) { missing.push(d.many); continue; }
      if (!given.field) auto.push({ use: d.one, name: field });
      dims[id] = { id, one: d.one, many: d.many, field, text: textField(result, find(field), given.text) };
    }
    for (const id of ['CompanyCode', 'Ledger', 'GLAccount']) if (!dims[id]) throw fail(`SAP offers no ${DIMENSIONS[id].one} field`, `Fields: ${result.props.map(p => p.Name).slice(0, 60).join(', ')}`);

    // Filters SAP marks as mandatory
    const fixed = cfg.fixedFilters || {};
    for (const k of Object.keys(fixed)) if (!find(k)) throw fail(`Fixed filter ${k} does not exist in SAP`, '');
    const need = result.props.filter(p => p['sap:required-in-filter'] === 'true').map(p => p.Name)
      .filter(n => ![dims.CompanyCode.field, dims.Ledger.field].includes(n) && !(n in fixed));
    if (need.length) throw fail(`SAP needs a filter on ${need.join(', ')}`, 'Add it under fixedFilters, for example "FieldName": "value".');

    return { setName, nav: nav.Name, from, to, extra, measures, currency, dims, missing, fixed,
      creditSign: cfg.creditSign || 'auto', confirmed: cfg.confirmed === true, auto };
  }

  return { DIMENSIONS, resolveMapping, textField };
});
