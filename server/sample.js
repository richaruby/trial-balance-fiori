// SAMPLE DATA ONLY. Invented companies, customers and amounts, and an invented $metadata.
// It answers the same OData requests as SAP would, so the app code is the same in both modes.
// The field names follow the real $metadata; the rest of the structure is shortened.

const DIMS = ['CompanyCode', 'Ledger', 'GLAccount', 'Customer', 'Supplier', 'Product', 'SoldProduct', 'ProductGroup', 'SoldProductGroup', 'ProfitCenter', 'CostCenter', 'Segment', 'Plant'];
const NAMES = {
  CompanyCode: { 2000: 'SAMPLE FASHION WEAR', 3000: 'SAMPLE SPORTSWEAR' },
  Ledger: { '0L': 'Leading ledger' },
  GLAccount: {
    10010000: 'BANK CURRENT ACCOUNT', 12100000: 'TRADE RECEIVABLES DOMESTIC', 13100000: 'INVENTORY RAW MATERIAL', 13400000: 'INVENTORY FINISHED GOODS',
    21100000: 'TRADE PAYABLES DOMESTIC', 22000000: 'GST OUTPUT PAYABLE', 12600000: 'GST INPUT RECEIVABLE', 31000000: 'SHARE CAPITAL', 33000000: 'RETAINED EARNINGS',
    41000000: 'REVENUE DOMESTIC FINISHED GOODS', 44000000: 'SALES DISCOUNTS', 51000000: 'COST OF GOODS SOLD', 61000000: 'SALARIES AND WAGES', 62000000: 'RENT', 63000000: 'FREIGHT OUTWARD',
  },
  Customer: {
    50000101: 'SAMPLE RETAIL NORTH', 50000102: 'SAMPLE RETAIL SOUTH', 50000103: 'EXAMPLE DEPARTMENT STORES', 50000104: 'EXAMPLE FASHION OUTLETS', 50000105: 'DEMO ONLINE TRADING',
    50000106: 'DEMO WHOLESALE WEST', 50000107: 'PLACEHOLDER GARMENTS', 50000108: 'PLACEHOLDER BOUTIQUES', 50000109: 'TEST MALL STORES', 50000110: 'TEST EXPORT HOUSE',
  },
  Supplier: { 80000201: 'SAMPLE COTTON MILLS', 80000202: 'EXAMPLE YARN SUPPLY', 80000203: 'DEMO TRIMS AND BUTTONS', 80000204: 'TEST LOGISTICS' },
  Product: {
    'FG-1001': 'COTTON SHIRT WHITE', 'FG-1002': 'COTTON SHIRT BLUE', 'FG-1003': 'LINEN KURTA', 'FG-2001': 'DENIM JEANS SLIM', 'FG-2002': 'CHINO TROUSERS',
    'FG-3001': 'POLO T-SHIRT', 'FG-3002': 'ROUND NECK T-SHIRT', 'FG-4001': 'TRACK PANTS', 'FG-4002': 'TRAINING JACKET', 'RM-0001': 'COTTON FABRIC', 'RM-0002': 'DENIM FABRIC',
  },
  ProductGroup: { PG10: 'SHIRTS AND KURTAS', PG20: 'BOTTOMWEAR', PG30: 'T-SHIRTS', PG40: 'SPORTSWEAR', PG90: 'FABRIC' },
  SoldProductGroup: { MG01: 'FINISHED GOODS', MG02: 'RAW MATERIAL' },
  ProfitCenter: { PC100: 'FORMAL WEAR', PC200: 'CASUAL WEAR', PC300: 'SPORTS WEAR', PC900: 'SHARED SERVICES' },
  CostCenter: { CC110: 'ADMINISTRATION', CC120: 'SALES OFFICE', CC130: 'WAREHOUSE' },
  Segment: { SEG1: 'APPAREL' }, Plant: { PL01: 'SAMPLE PLANT WEST', PL02: 'SAMPLE PLANT NORTH' },
};
NAMES.SoldProduct = NAMES.Product;
const M = { opening: 'StartingBalanceAmtInCoCodeCrcy', debit: 'DebitAmountInCoCodeCrcy', credit: 'CreditAmountInCoCodeCrcy', closing: 'EndingBalanceAmtInCoCodeCrcy' };
// Customer profitability: which accounts of the invented chart are sales, discount and cost
const P_ACCOUNTS = { 41000000: 'sales', 44000000: 'discount', 51000000: 'cogs' };
const P_DIMS = ['CompanyCode', 'Ledger', 'LedgerFiscalYear', 'FiscalPeriod', 'GLAccount', 'Customer', 'Product', 'SoldProductGroup', 'ProfitCenter'];
const P_AMOUNTS = ['GrossRevenue', 'Discount', 'NetRevenue', 'CostOfGoodsSold', 'GrossMargin'], P_QUANTITIES = ['SoldQuantity', 'IssuedQuantity'];
const FY_START = 4;

export const SAMPLE_METADATA = `<?xml version="1.0"?><!-- Invented for sample mode. NOT SAP's metadata. -->
<edmx:Edmx Version="1.0" xmlns:edmx="http://schemas.microsoft.com/ado/2007/06/edmx" xmlns:sap="http://www.sap.com/Protocols/SAPData"><edmx:DataServices><Schema Namespace="SAMPLE">
<EntityType Name="TrialBalanceParameters"><Key><PropertyRef Name="P_FromPostingDate"/><PropertyRef Name="P_ToPostingDate"/></Key>
<Property Name="P_FromPostingDate" Type="Edm.DateTime"/><Property Name="P_ToPostingDate" Type="Edm.DateTime"/>
<NavigationProperty Name="Results" Relationship="SAMPLE.ToResults" FromRole="P" ToRole="R"/></EntityType>
<EntityType Name="TrialBalanceResult"><Key><PropertyRef Name="ID"/></Key><Property Name="ID" Type="Edm.String"/>
${DIMS.map(d => `<Property Name="${d}" Type="Edm.String" sap:aggregation-role="dimension" sap:text="${d}Name"/><Property Name="${d}Name" Type="Edm.String"/>`).join('\n')}
<Property Name="CompanyCodeCurrency" Type="Edm.String" sap:semantics="currency-code"/>
${Object.values(M).map(m => `<Property Name="${m}" Type="Edm.Decimal" sap:aggregation-role="measure" sap:unit="${m}_E"/><Property Name="${m}_E" Type="Edm.String" sap:semantics="currency-code"/>`).join('\n')}
</EntityType>
${['CompanyCode', 'Ledger'].map(d => `<EntityType Name="${d}Type"><Key><PropertyRef Name="${d}"/></Key><Property Name="${d}" Type="Edm.String" sap:text="${d}Name"/><Property Name="${d}Name" Type="Edm.String"/></EntityType>`).join('\n')}
<EntityType Name="CustomerProfitParameters"><Key><PropertyRef Name="P_FromPostingDate"/><PropertyRef Name="P_ToPostingDate"/></Key>
<Property Name="P_FromPostingDate" Type="Edm.DateTime"/><Property Name="P_ToPostingDate" Type="Edm.DateTime"/>
<NavigationProperty Name="Results" Relationship="SAMPLE.ToProfit" FromRole="P" ToRole="R"/></EntityType>
<EntityType Name="CustomerProfitResult"><Key><PropertyRef Name="ID"/></Key><Property Name="ID" Type="Edm.String"/>
${P_DIMS.map(d => `<Property Name="${d}" Type="Edm.String"/><Property Name="${d}Name" Type="Edm.String"/>`).join('\n')}
<Property Name="CompanyCodeCurrency" Type="Edm.String"/><Property Name="BaseUnit" Type="Edm.String"/>
${[...P_AMOUNTS, ...P_QUANTITIES].map(m => `<Property Name="${m}" Type="Edm.Decimal"/>`).join('\n')}
</EntityType>
<Association Name="ToProfit"><End Type="SAMPLE.CustomerProfitParameters" Role="P"/><End Type="SAMPLE.CustomerProfitResult" Role="R"/></Association>
<Association Name="ToResults"><End Type="SAMPLE.TrialBalanceParameters" Role="P"/><End Type="SAMPLE.TrialBalanceResult" Role="R"/></Association>
<EntityContainer Name="C"><EntitySet Name="TrialBalance" EntityType="SAMPLE.TrialBalanceParameters"/><EntitySet Name="TrialBalanceResults" EntityType="SAMPLE.TrialBalanceResult"/>
<EntitySet Name="CustomerProfit" EntityType="SAMPLE.CustomerProfitParameters"/><EntitySet Name="CustomerProfitResults" EntityType="SAMPLE.CustomerProfitResult"/>
<EntitySet Name="CompanyCode" EntityType="SAMPLE.CompanyCodeType"/><EntitySet Name="Ledger" EntityType="SAMPLE.LedgerType"/></EntityContainer>
</Schema></edmx:DataServices></edmx:Edmx>`;

// Balanced journal entries, in paise, up to and including the current month.
function journal(today) {
  let seed = 20261;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const int = (a, b) => Math.floor(a + rnd() * (b - a + 1));
  const lines = [];
  const post = (date, cc, dims, ...items) => {
    for (const [GLAccount, amt, more] of items) lines.push({ CompanyCode: cc, Ledger: '0L', Segment: 'SEG1', ...dims, ...more, GLAccount: String(GLAccount), date, amt });
  };
  const goods = Object.keys(NAMES.Product).filter(m => m.startsWith('FG'));
  const about = m => {
    const n = m[3];
    return { Product: m, ProductGroup: { 1: 'PG10', 2: 'PG20', 3: 'PG30', 4: 'PG40' }[n], SoldProductGroup: 'MG01', ProfitCenter: { 1: 'PC100', 2: 'PC200', 3: 'PC200', 4: 'PC300' }[n] };
  };
  const now = today.getFullYear() * 12 + today.getMonth();
  for (const cc of ['2000', '3000']) {
    const plant = cc === '2000' ? 'PL01' : 'PL02', scale = cc === '2000' ? 1 : 0.4;
    for (let i = now - 20; i <= now; i++) {
      const ym = `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`;
      if (i === now - 20) post(`${ym}-01`, cc, { ProfitCenter: 'PC900' }, [10010000, 9e9 * scale], [31000000, -9e9 * scale]);
      const buy = Math.round(int(14e8, 19e8) * scale);
      const Supplier = `8000020${int(1, 3)}`, gst = Math.round(buy * 0.05);
      const rm = { ProfitCenter: 'PC900', Plant: plant, Supplier };
      const raw = { Product: rnd() < 0.5 ? 'RM-0001' : 'RM-0002', ProductGroup: 'PG90', SoldProductGroup: 'MG02' };
      post(`${ym}-04`, cc, rm, [13100000, buy, raw], [12600000, gst], [21100000, -buy - gst]);
      for (let k = 0; k < 14; k++) {
        const m = goods[int(0, goods.length - 1)], a = about(m), Customer = String(50000100 + int(1, 10));
        const net = Math.round(int(4e7, 22e7) * scale), disc = rnd() < 0.3 ? Math.round(net * 0.04) : 0, tax = Math.round((net - disc) * 0.12);
        const cost = Math.round(net * (0.6 + rnd() * 0.2)), day = `${ym}-${String(int(5, 27)).padStart(2, '0')}`;
        const sold = { ...a, SoldProduct: m, Customer, Plant: plant };
        const pieces = Math.ceil(net / 1e6) * 10, pack = m === 'FG-4002'; // one product is sold in bags of ten but costed in pieces
        const open = { Customer, ProfitCenter: a.ProfitCenter };
        post(day, cc, {}, [12100000, net - disc + tax, open], [41000000, -net, { ...sold, unit: pack ? 'BAG' : 'PC', qty: pack ? pieces / 10 : pieces }], ...(disc ? [[44000000, disc, sold]] : []), [22000000, -tax, open]);
        post(day, cc, {}, [51000000, cost, { ...sold, unit: 'PC', qty: pieces }], [13400000, -cost, { ...a, Plant: plant }]);
        post(day, cc, {}, [13400000, Math.round(cost * 1.03), { ...a, Plant: plant }], [13100000, -Math.round(cost * 1.03), { ...raw, ProfitCenter: 'PC900', Plant: plant }]);
        if (rnd() < 0.8) { const paid = Math.round((net - disc + tax) * 0.9); post(`${ym}-28`, cc, open, [10010000, paid, { Customer: '' }], [12100000, -paid]); }
      }
      const pay = Math.round(buy * 0.95);
      post(`${ym}-26`, cc, { ProfitCenter: 'PC900', Supplier }, [21100000, pay], [10010000, -pay, { Supplier: '' }]);
      for (const [CostCenter, acc, amt] of [['CC110', 61000000, 3.1e7], ['CC120', 61000000, 2.2e7], ['CC130', 61000000, 1.6e7], ['CC110', 62000000, 0.9e7], ['CC130', 63000000, 0.7e7]]) {
        const v = Math.round(amt * scale * (0.95 + rnd() * 0.1));
        post(`${ym}-25`, cc, { ProfitCenter: 'PC900' }, [acc, v, { CostCenter }], [10010000, -v]);
      }
    }
  }
  return lines;
}

// Reads the small part of $filter that this app sends: eq, and, or, brackets.
function parseFilter(text) {
  const t = text.match(/\(|\)|'(?:[^']|'')*'|[\w/]+/g) || [];
  let i = 0;
  const or = () => { let l = and(); while (t[i] === 'or') { i++; const a = l, b = and(); l = r => a(r) || b(r); } return l; };
  const and = () => { let l = unit(); while (t[i] === 'and') { i++; const a = l, b = unit(); l = r => a(r) && b(r); } return l; };
  const unit = () => {
    if (t[i] === '(') { i++; const e = or(); i++; return e; }
    const f = t[i++], op = t[i++], v = t[i++];
    if (!(DIMS.includes(f) || P_DIMS.includes(f)) || op !== 'eq' || v?.[0] !== "'") throw new Error('Unsupported filter in sample mode');
    const val = v.slice(1, -1).replace(/''/g, "'");
    return r => (r[f] || '') === val;
  };
  const e = or();
  if (i !== t.length) throw new Error('Unsupported filter in sample mode');
  return e;
}

// Like SAP: one line per unit of measure, fiscal period without leading zeros
function profitRows(lines, { from, to, select, keep }) {
  const by = select.filter(x => P_DIMS.includes(x)), out = new Map();
  for (const l of lines) {
    const kind = P_ACCOUNTS[l.GLAccount];
    if (!kind || l.date < from || l.date > to) continue;
    const [y, m] = l.date.split('-').map(Number);
    const x = { ...l, LedgerFiscalYear: String(m >= FY_START ? y : y - 1), FiscalPeriod: String((m - FY_START + 12) % 12 + 1) };
    if (!keep(x)) continue;
    const k = [...by.map(d => x[d] || ''), x.unit || ''].join('|');
    let r = out.get(k);
    if (!r) out.set(k, r = { x, sales: 0, discount: 0, cogs: 0, sold: 0, issued: 0 });
    r[kind] += kind === 'sales' ? -x.amt : x.amt;
    if (kind === 'sales') r.sold += x.qty;
    if (kind === 'cogs') r.issued += x.qty;
  }
  return [...out.values()].map(({ x, sales, discount, cogs, sold, issued }) => {
    const row = { CompanyCodeCurrency: 'INR', BaseUnit: x.unit || '', SoldQuantity: String(sold), IssuedQuantity: String(issued) };
    [sales, discount, sales - discount, cogs, sales - discount - cogs].forEach((v, i) => { row[P_AMOUNTS[i]] = (v / 100).toFixed(2); });
    for (const d of P_DIMS) { row[d] = x[d] || ''; row[`${d}Name`] = NAMES[d]?.[x[d]] || ''; }
    return Object.fromEntries(select.map(n => [n, row[n]]));
  });
}

export function createSampleClient(today = new Date()) {
  const lines = journal(today);
  return async function get(path) {
    if (path.startsWith('$metadata')) return SAMPLE_METADATA;
    const url = new URL(path, 'http://sample/');
    const set = url.pathname.slice(1);
    if (set === 'CompanyCode' || set === 'Ledger') {
      return JSON.stringify({ d: { results: Object.entries(NAMES[set]).map(([k, v]) => ({ [set]: k, [`${set}Name`]: v })) } });
    }
    const p = /^(?:TrialBalance|CustomerProfit)\(P_FromPostingDate=datetime'(\d{4}-\d\d-\d\d)T00:00:00',P_ToPostingDate=datetime'(\d{4}-\d\d-\d\d)T00:00:00'\)\/Results$/.exec(decodeURIComponent(set));
    if (!p) throw new Error(`Sample mode cannot answer ${set}`);
    const [, from, to] = p, select = url.searchParams.get('$select').split(',');
    const keep = parseFilter(url.searchParams.get('$filter'));
    if (set.startsWith('CustomerProfit')) return JSON.stringify({ d: { results: profitRows(lines, { from, to, select, keep }) } });
    const [y, m] = from.split('-').map(Number);
    const fy = `${m >= FY_START ? y : y - 1}-${String(FY_START).padStart(2, '0')}-01`;
    const by = select.filter(s => DIMS.includes(s)), out = new Map();
    for (let l of lines) {
      if (l.date > to) continue;
      // Year-end: earlier profit and loss is carried into retained earnings.
      if (l.date < fy && l.GLAccount >= '40000000') l = { CompanyCode: l.CompanyCode, Ledger: l.Ledger, Segment: l.Segment, ProfitCenter: l.ProfitCenter, GLAccount: '33000000', date: l.date, amt: l.amt };
      if (!keep(l)) continue;
      const k = by.map(d => l[d] || '').join('|');
      let r = out.get(k);
      if (!r) out.set(k, r = { l, o: 0, d: 0, c: 0 });
      if (l.date < from) r.o += l.amt; else if (l.amt > 0) r.d += l.amt; else r.c -= l.amt;
    }
    const results = [...out.values()].map(({ l, o, d, c }) => {
      const row = { [M.opening]: o, [M.debit]: d, [M.credit]: c, [M.closing]: o + d - c };
      for (const k in row) row[k] = (row[k] / 100).toFixed(2);
      row.CompanyCodeCurrency = 'INR';
      for (const d2 of DIMS) { row[d2] = l[d2] || ''; row[`${d2}Name`] = NAMES[d2][l[d2]] || ''; }
      return Object.fromEntries(select.map(s => [s, row[s]]));
    });
    return JSON.stringify({ d: { results } });
  };
}
