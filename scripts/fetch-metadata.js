// Saves $metadata from SAP and shows which field names the app will use.
import fs from 'node:fs';
import path from 'node:path';
import { loadSettings } from '../server/env.js';
import { createHttpClient } from '../server/sap.js';
import { load } from '../test/ui5-loader.js';

const root = path.resolve(import.meta.dirname, '..');
const s = loadSettings(process.env.TB_ENV_FILE || path.join(root, '.env'));
try {
  if (s.sample || s.problem) throw new Error(s.problem || 'There is no .env file yet. Copy .env.example to .env and fill it in.');
  const r = await createHttpClient(s)('$metadata', 'application/xml');
  if (r.status !== 200) throw new Error(`SAP answered with HTTP ${r.status}.${r.status === 401 ? ' Check SAP_USER and SAP_PASSWORD in .env. Repeated wrong attempts can lock the user.' : r.status === 403 ? ' Check the communication arrangement for the Trial Balance API.' : ''}`);
  const md = load('metadata').parseMetadata(r.body);
  const file = process.env.TB_METADATA_FILE || path.join(root, 'metadata', 'ZUI_TRIALBALANCE_O2.xml');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, r.body);
  console.log(`Saved ${file}\n\nNames the app will use:`);
  const m = load('mapping').resolveMapping(md, JSON.parse(fs.readFileSync(path.join(root, 'webapp', 'config.json'), 'utf8')).mapping);
  console.table({ 'Results link': m.nav, 'From date': m.from.name, 'To date': m.to.name, ...m.measures, Currency: m.currency || '(none)' });
  console.table(Object.values(m.dims).map(d => ({ Breakdown: d.many, Field: d.field, Text: d.text || '(none)' })));
  if (m.missing.length) console.log('Not offered by SAP:', m.missing.join(', '));
  console.log('\nIf these are right, set "confirmed": true in webapp/config.json.');
} catch (e) {
  console.error([e.title || e.message, e.detail, e.hint].filter(Boolean).join('\n'));
  process.exitCode = 1;
}
