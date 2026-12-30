import fs from 'node:fs';

// Values are taken literally after the first "=", so passwords may contain # $ = and spaces.
export function parseEnv(text) {
  const out = {};
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (/^\s*(#|$)/.test(line)) continue;
    const i = line.indexOf('=');
    if (i < 1) continue;
    let v = line.slice(i + 1).trim();
    if (v.length > 1 && (v[0] === '"' || v[0] === "'") && v.at(-1) === v[0]) v = v.slice(1, -1);
    out[line.slice(0, i).trim()] = v;
  }
  return out;
}

export function loadSettings(file, { sample = false } = {}) {
  const exists = fs.existsSync(file);
  const e = exists ? parseEnv(fs.readFileSync(file, 'utf8')) : {};
  const s = {
    sample: sample || !exists,
    label: e.SYSTEM_LABEL || 'System',
    timeoutMs: (Number(e.SAP_TIMEOUT_SECONDS) || 120) * 1000,
    problem: null,
  };
  if (s.sample) {
    return { ...s, label: 'Sample data', host: 'not connected to SAP' };
  }
  const missing = ['SAP_BASE_URL', 'SAP_USER', 'SAP_PASSWORD'].filter(k => !e[k]);
  if (missing.length) s.problem = `These values are empty in .env: ${missing.join(', ')}.`;
  try {
    const u = new URL(e.SAP_BASE_URL);
    const local = ['localhost', '127.0.0.1'].includes(u.hostname);
    if (u.protocol !== 'https:' && !local) s.problem ??= 'SAP_BASE_URL must start with https://.';
    if (u.username || u.password) s.problem ??= 'Do not put the user or password inside SAP_BASE_URL.';
    s.origin = u.origin;
    s.host = u.host;
  } catch {
    s.problem ??= 'SAP_BASE_URL is not a valid address.';
    s.host = 'not configured';
  }
  s.user = e.SAP_USER;
  s.password = e.SAP_PASSWORD;
  return s;
}
