import fs from 'node:fs';
import { AppError } from './errors.js';

// The service address is kept in one place: the app's manifest.
export const SERVICE = JSON.parse(fs.readFileSync(new URL('../webapp/manifest.json', import.meta.url), 'utf8'))['sap.app'].dataSources.mainService.uri;

// Read-only client for local use. It can only send GET, and only below SERVICE on the configured host.
// SAP's own errors are passed on with their status; the page explains them.
export function createHttpClient(s) {
  const root = new URL(SERVICE, s.origin);
  const auth = 'Basic ' + Buffer.from(`${s.user}:${s.password}`, 'utf8').toString('base64');
  return async function get(path, accept = 'application/json') {
    const url = new URL(root.href + path);
    if (url.origin !== root.origin || !url.pathname.startsWith(SERVICE)) throw new AppError('BLOCKED', 'A link outside the trial balance service was blocked', '', '', 400);
    let res, body;
    try {
      res = await fetch(url, {
        method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(s.timeoutMs),
        headers: { Authorization: auth, Accept: accept, 'Accept-Language': 'en' },
      });
      body = await res.text();
    } catch (e) {
      if (e.name === 'TimeoutError' || e.name === 'AbortError') throw new AppError('TIMEOUT',
        `SAP did not answer within ${s.timeoutMs / 1000} seconds`, '',
        'Choose a shorter period or one company code, or raise SAP_TIMEOUT_SECONDS in .env.', 504);
      throw new AppError('NETWORK', 'Could not reach SAP', `${s.host}: ${e.cause?.code || e.message}`,
        'Check SAP_BASE_URL, your internet connection and any company proxy or VPN.');
    }
    const type = res.headers.get('content-type') || '';
    if ((res.status >= 300 && res.status < 400) || (res.ok && /text\/html/i.test(type))) throw new AppError('SAP_LOGIN', 'SAP sent a sign-in page instead of data', '',
      'Use the "-api" host in SAP_BASE_URL and a communication user, not a business user.');
    return { status: res.status, type, body };
  };
}
