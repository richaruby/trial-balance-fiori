import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHandler } from '../server/middleware.js';
import { loadSettings, parseEnv } from '../server/env.js';
import { SERVICE } from '../server/sap.js';
import { PASS, USER, startMock } from './mock-sap.js';
import { load } from './ui5-loader.js';

const Service = load('Service'), { totals, view, runChecks, crossesFiscalYear } = load('calc'), { workbook } = load('xlsx');
const CFG = JSON.parse(fs.readFileSync(new URL('../webapp/config.json', import.meta.url)));
CFG.mapping.confirmed = false; // the stand-in system has other names than SAP
const Q = { from: '2026-09', to: '2026-12', ledger: '0L', companies: ['2000', '3000'], path: [] };

async function setup(t, mock = {}, over = {}, cfg = CFG) {
  const sap = await startMock(mock);
  const handler = createHandler({ sample: false, label: 'Test', host: 'mock', origin: sap.origin, user: USER, password: PASS, timeoutMs: 3000, problem: null, ...over });
  const app = http.createServer((q, r) => handler(q, r, () => { r.writeHead(404); r.end(); }));
  await new Promise(r => app.listen(0, '127.0.0.1', r));
  t.after(() => { app.closeAllConnections(); app.close(); sap.server.closeAllConnections(); sap.server.close(); });
  const base = `http://127.0.0.1:${app.address().port}`;
  const service = new Service(base + SERVICE, cfg);
  return { sap, base, port: app.address().port, service, read: async (by, p = [], more = {}) => { if (!service.map) await service.open(); return service.read({ ...Q, by, path: p, ...more }); } };
}
const config = { fyStart: 4, confirmed: true, auto: [], hasCurrency: true, missing: [], notes: [] };
const check = o => runChecks({ path: [], dim: { one: 'Customer' }, from: '2026-09', to: '2026-12', config, creditSign: 'positive', ...o });
const warns = c => c.filter(x => x.state === 'warn').map(x => x.title);
const fails = (p, code) => assert.rejects(p, e => { assert.equal(e.code, code, `${e.title} ${e.detail}`); assert.ok(!JSON.stringify(e).includes(PASS)); return true; });

test('finds renamed fields, follows pages, turns negative credits, balances to zero', async t => {
  const a = await setup(t), c = await a.service.open();
  assert.equal(c.sample, false);
  assert.equal(c.confirmed, false);
  assert.deepEqual(c.companies.map(x => x.key), ['2000', '3000']);
  assert.ok(c.auto.some(x => x.name === 'StartingBalanceInCompanyCodeCrcy'));
  assert.ok(!c.dims.some(d => ['Supplier', 'CostCenter'].includes(d.id)));
  const d = await a.read('GLAccount');
  assert.equal(d.rows.length, 15);
  assert.equal(d.creditSign, 'negative');
  assert.deepEqual(warns(check({ rows: d.rows })), []);
  assert.ok(a.sap.log.every(l => l.method === 'GET'));
  assert.match(a.sap.log.find(l => l.url.includes('/Results')).url, /C_TRIALBALANCE\(P_FromPostingDate=datetime'2026-09-01T00:00:00',P_ToPostingDate=datetime'2026-12-31T00:00:00'\)\/Results.*CompanyCode eq '2000' and Ledger eq '0L'/);
  assert.ok(a.sap.log.some(l => l.url.includes("CompanyCode eq '3000' and Ledger eq '0L'")));
});

test('every breakdown gives the same totals, and drill-down matches its row, also when not assigned', async t => {
  const a = await setup(t, { pageSize: 1000 }), want = totals((await a.read('GLAccount')).rows);
  for (const d of ['Customer', 'Material', 'ProfitCenter', 'CompanyCode']) assert.deepEqual(totals((await a.read(d)).rows), want);
  for (const chain of [['Material', 'Customer', 'GLAccount'], ['Customer', 'Material', 'ProfitCenter', 'GLAccount'], ['GLAccount', 'Customer', 'Material'], ['ProductGroup', 'Material', 'Plant']]) for (const blank of [false, true]) {
    const p = [];
    let rows = (await a.read(chain[0])).rows;
    for (const next of chain.slice(1)) {
      const row = rows.find(r => !r.key === blank && r.debit) || rows[0];
      p.push({ dim: chain[p.length], key: row.key });
      rows = (await a.read(next, p)).rows;
      assert.deepEqual(warns(check({ rows, parent: [row], path: p })), [], JSON.stringify(p));
    }
  }
});

test('checks report amounts that do not reconcile', () => {
  const r = { key: '1', text: '', cur: 'INR', opening: 0, debit: 100, credit: 0, closing: 100 };
  assert.deepEqual(warns(check({ rows: [r] })), ['Trial balance is not zero']);
  assert.ok(warns(check({ rows: [{ ...r, closing: 90 }] })).includes('Balances do not add up'));
  assert.deepEqual(warns(check({ rows: [r], path: [{}], parent: [{ ...r, debit: 120, closing: 120 }] })), ['Breakdown does not match its row']);
  assert.deepEqual(warns(check({ rows: [r], path: [{}], parent: null })), ['Breakdown could not be compared']);
  assert.ok(warns(check({ rows: [], from: '2026-03', to: '2026-04' })).includes('Period crosses a fiscal year'));
  assert.equal(crossesFiscalYear('2026-04', '2027-03', 4), false);
});

test('currencies, search, row filter and order', () => {
  const rows = [{ key: '10', text: 'Beta', cur: 'INR', opening: 0.1, debit: 0, credit: 0, closing: 0 }, { key: '9', text: 'alpha', cur: 'INR', opening: 0.2, debit: 5, credit: 0, closing: -5 }, { key: '8', text: 'c', cur: 'USD', opening: 5, debit: 0, credit: 0, closing: 5 }];
  assert.deepEqual(totals(rows).map(t => [t.cur, t.opening]), [['INR', 0.3], ['USD', 5]]);
  assert.deepEqual(view(rows, { order: 'code' }).map(r => r.key), ['8', '9', '10']);
  assert.deepEqual(view(rows, { find: 'BET' }).map(r => r.key), ['10']);
  assert.deepEqual(view(rows, { show: 'moved' }).map(r => r.key), ['9']);
});

test('clear errors from SAP', async t => {
  const page = b => ({ fault: u => u.includes('/Results') ? b : null });
  const said = m => JSON.stringify({ error: { message: { value: m } } });
  await Promise.all([
    [page({ status: 403, body: said('No authorization') }), {}, 'SAP_403'], [page({ status: 404 }), {}, 'SAP_404'], [page({ status: 400, body: said('Parameter P_X missing') }), {}, 'SAP_400'],
    [page({ status: 500, body: said('DBSQL_SQL_INTERNAL_DB_ERROR') }), {}, 'SAP_TOO_LARGE'], [page({ status: 302 }), {}, 'SAP_LOGIN'], [page({ status: 200, body: '<html>', type: 'text/html' }), {}, 'SAP_LOGIN'],
    [page('hang'), { timeoutMs: 400 }, 'TIMEOUT'], [{}, { password: 'zq9-bad' }, 'SAP_401'], [{}, { origin: 'http://127.0.0.1:1' }, 'NETWORK'], [{}, { problem: 'SAP_USER is empty' }, 'CONFIG'],
    [page({ status: 200, body: JSON.stringify({ d: { results: [], __next: 'https://evil.example/x' } }) }), {}, 'BLOCKED'],
  ].map(async ([mock, over, code]) => fails((await setup(t, mock, over)).read('GLAccount'), code)));
});

test('unclear or incomplete $metadata stops the app instead of guessing', async t => {
  const open = async (metadata, mapping = {}) => (await setup(t, { metadata }, {}, { ...CFG, mapping: { ...CFG.mapping, ...mapping } })).service.open();
  const twice = x => x.replace('</EntityType>\n<EntityType Name="CompanyCodeType">', '<Property Name="DebitAmountInOtherCoCodeCrcy" Type="Edm.Decimal" sap:aggregation-role="measure"/>$&');
  await assert.rejects(open(twice), e => /More than one match/.test(e.detail));
  await open(twice, { measures: { ...CFG.mapping.measures, debit: 'DebitAmountInCoCodeCrcy' } });
  await assert.rejects(open(x => x.replace('<PropertyRef Name="P_ToPostingDate"/>', '$&<PropertyRef Name="P_Extra"/>').replace('<NavigationProperty', '<Property Name="P_Extra" Type="Edm.String"/>$&')), e => /P_Extra/.test(e.title));
  await assert.rejects(open(x => x.replace('Name="Segment"', 'Name="Segment" sap:required-in-filter="true"')), e => /filter on Segment/.test(e.title));
});

test('the local service is read-only, local only and cannot be steered', async t => {
  const a = await setup(t);
  assert.equal((await fetch(`${a.base}${SERVICE}$metadata`, { method: 'POST' })).status, 405);
  const as = (Host, p = `${SERVICE}$metadata`) => new Promise(ok => http.get({ port: a.port, host: '127.0.0.1', path: p, headers: { Host } }, r => { r.resume(); ok(r.statusCode); }));
  assert.equal(await as('evil.example'), 403);
  assert.equal(await as('applicationstudio.cloud.sap.evil.example'), 403);
  assert.equal(await as('port8080-workspaces-ws-abc.eu10.applicationstudio.cloud.sap'), 200);
  assert.equal(await as('localhost', `${SERVICE}../API_OTHER/`), 400);
  assert.equal(await as('localhost', `${SERVICE}%2e%2e/API_OTHER/`), 400);
  assert.ok(!a.sap.log.some(l => l.url.includes('API_OTHER')));
  assert.deepEqual((await a.read('GLAccount', [{ dim: 'Customer', key: "x' or Ledger eq '0L" }])).rows, []);
  await fails(a.read('GLAccount', [], { from: '2026-12', to: '2026-09' }), 'INPUT');
});

test('.env is read literally, and sample mode needs a missing file or the sample command', () => {
  assert.equal(parseEnv('\uFEFFSAP_PASSWORD=a#b=c$d \r\n#x=1').SAP_PASSWORD, 'a#b=c$d');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tb-')), '.env');
  assert.equal(loadSettings(f).sample, true);
  fs.writeFileSync(f, 'SAP_BASE_URL=https://x.example\nSAP_USER=\nSAP_PASSWORD=');
  assert.equal(loadSettings(f).sample, false);
  assert.match(loadSettings(f).problem, /SAP_USER, SAP_PASSWORD/);
  fs.rmSync(path.dirname(f), { recursive: true });
});

test('Excel file is written', () => {
  const b = workbook({ sheet: 'A/B', title: 'T', info: [['Period', 'x']], head: ['Code', 'Name', 'Currency', 'O', 'D', 'C', 'E'], rows: [['1', '=1', 'INR', 1, 2, 0, 3]], sums: [['Total', '', 'INR', 1, 2, 0, 3]] });
  assert.equal(String.fromCharCode(...b.slice(0, 2)), 'PK');
});
