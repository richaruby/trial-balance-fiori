// Local development only: gives the Fiori app its OData service, from SAP (.env) or from the sample.
// It is not part of the deployed app.
import path from 'node:path';
import { AppError } from './errors.js';
import { loadSettings } from './env.js';
import { SERVICE, createHttpClient } from './sap.js';
import { createSampleClient } from './sample.js';

export function createHandler(settings) {
  const sample = settings.sample ? createSampleClient() : null;
  const live = sample || settings.problem ? null : createHttpClient(settings);
  return async (req, res, next) => {
    const url = req.originalUrl || req.url;
    if (!url.startsWith(SERVICE)) return next();
    const send = (status, type, body) => {
      res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-TB-Sample': String(!!settings.sample), 'X-TB-System': `${settings.label}: ${settings.host}` });
      res.end(body);
    };
    const fail = e => send(e.status, 'application/json; charset=utf-8', JSON.stringify({ error: e }));
    try {
      const host = (req.headers.host || '').replace(/:\d+$/, '');
      if (!['localhost', '127.0.0.1'].includes(host) && !/^[a-z0-9.-]+\.applicationstudio\.cloud\.sap$/i.test(host)) {
        return fail(new AppError('HOST', 'This service only answers on this computer or in the BAS preview', '', '', 403));
      }
      if (req.method !== 'GET') return fail(new AppError('READ_ONLY', 'This service is read-only', '', '', 405));
      if (settings.problem) return fail(new AppError('CONFIG', 'The connection to SAP is not set up', settings.problem, 'Fill in .env and restart the app.', 500));
      const rest = url.slice(SERVICE.length), meta = rest.startsWith('$metadata');
      if (sample) return send(200, meta ? 'application/xml' : 'application/json', await sample(rest));
      const r = await live(rest, meta ? 'application/xml' : 'application/json');
      send(r.status, r.type || 'text/plain', r.body);
    } catch (e) {
      if (!(e instanceof AppError)) console.error(e);
      fail(e instanceof AppError ? e : new AppError('INTERNAL', 'Something went wrong in the local server', 'See the terminal where the app is running.', '', 500));
    }
  };
}

// Entry point for the UI5 tooling (ui5.yaml)
export default function ({ log, options }) {
  const root = path.resolve(import.meta.dirname, '..');
  const settings = loadSettings(process.env.TB_ENV_FILE || path.join(root, '.env'), { sample: options.configuration?.sample === true });
  log.info(settings.sample ? 'SAMPLE DATA. Not connected to SAP. Create .env to connect.' : settings.problem || `Connected system: ${settings.host}`);
  return createHandler(settings);
}
