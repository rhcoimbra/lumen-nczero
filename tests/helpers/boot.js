'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../../src/app');

async function boot(dbFile, { login = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditmed-'));
  const dbPath = path.join(dir, 'audit_med.db');
  if (dbFile) for (const f of fs.readdirSync(path.dirname(dbFile))) if (f.startsWith('audit_med.db')) fs.copyFileSync(path.join(path.dirname(dbFile), f), path.join(dir, f));
  const uploadsDir = path.join(dir, 'uploads');
  if (dbFile && process.env.AUDIT_USER_UPLOADS) fs.cpSync(process.env.AUDIT_USER_UPLOADS, uploadsDir, { recursive: true });
  const inst = await createApp({ dbPath, uploadsDir, seedPath: path.join(__dirname, '..', '..', 'seed', 'seed_data.json') });
  const server = await new Promise((r) => { const s = inst.app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  /** Cliente HTTP com cookie de sessão próprio. */
  const client = () => {
    let cookie = '';
    return async (method, url, body) => {
      const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Audit-Med': '1', 'X-App-Version': require('../../package.json').version, cookie }, body: body ? JSON.stringify(body) : undefined });
      const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      return { status: res.status, body: await res.json() };
    };
  };
  const call = client();
  if (login) {
    const r = await call('POST', '/api/setup/admin', { full_name: 'Ana Admin', username: 'ana.admin', password: 'Senha1234' });
    if (r.status !== 200) throw new Error('setup: ' + JSON.stringify(r.body));
  }
  return { ...inst, dir, base, call, client, stop: () => { server.close(); inst.close(); } };
}
module.exports = { boot };
