// Stand-in for SAP over real HTTP, used only by the tests. Different field names, negative credits, and pages.
import http from 'node:http';
import { SAMPLE_METADATA, createSampleClient } from '../server/sample.js';
import { SERVICE } from '../server/sap.js';

export const USER = 'TEST_USER', PASS = 'p#a=ss "ü';
const RENAME = [['StartingBalanceAmtInCoCodeCrcy', 'StartingBalanceInCompanyCodeCrcy'], ['EndingBalanceAmtInCoCodeCrcy', 'EndingBalanceInCompanyCodeCrcy']];

export function startMock({ metadata = x => x, rows = x => x, fault = null, pageSize = 5 } = {}, port = 0) {
  const client = createSampleClient(new Date('2026-12-15')), log = [];
  const server = http.createServer(async (req, res) => {
    log.push({ method: req.method, url: decodeURIComponent(req.url) });
    const out = (s, b, t = 'application/json') => { res.writeHead(s, { 'Content-Type': t }); res.end(b); };
    if (req.headers.authorization !== 'Basic ' + Buffer.from(`${USER}:${PASS}`).toString('base64')) return out(401, '<html>Logon failed</html>', 'text/html');
    const f = fault?.(req.url);
    if (f === 'hang') return;
    if (f) return out(f.status, f.body || '', f.type);
    let path = req.url.slice(SERVICE.length);
    if (path.startsWith('$metadata')) return out(200, metadata(RENAME.reduce((x, [a, b]) => x.replaceAll(a, b), SAMPLE_METADATA)), 'application/xml');
    const skip = Number(/&\$skiptoken=(\d+)/.exec(path)?.[1] || 0);
    path = path.replace(/&\$skiptoken=\d+/, '');
    for (const [a, b] of RENAME) path = path.replaceAll(b, a);
    let list = JSON.parse(await client(path)).d.results.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) =>
      [RENAME.find(x => x[0] === k)?.[1] || k, k.startsWith('Credit') ? String(-v) : v])));
    list = rows(list);
    const next = skip + pageSize < list.length ? `http://127.0.0.1:${server.address().port}${req.url.replace(/&\$skiptoken=\d+/, '')}&$skiptoken=${skip + pageSize}` : undefined;
    out(200, JSON.stringify({ d: { results: list.slice(skip, skip + pageSize), __next: next } }));
  });
  return new Promise(ok => server.listen(port, '127.0.0.1', () => ok({ server, log, origin: `http://127.0.0.1:${server.address().port}` })));
}
