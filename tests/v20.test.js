'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('./helpers/boot');

test('2.0: /health sem login, cabeçalhos de segurança e trust proxy', async () => {
  const s = await boot();
  try {
    const r = await fetch(s.base + '/health');
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.status, 'ok'); assert.equal(j.version, require('../package.json').version);
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(r.headers.get('x-powered-by'), null);
    const html = await fetch(s.base + '/');
    assert.match(html.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal((await fetch(s.base + '/uploads/qualquer.pdf')).status, 401, 'anexos continuam exigindo login');
  } finally { s.stop(); }
});

test('2.0: cookie de sessão sem "Secure" no uso local (http) e com "Secure" quando APP_URL é https', async () => {
  const s = await boot(null, { login: false });
  try {
    const r = await fetch(s.base + '/api/setup/admin', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Audit-Med': '1', 'X-App-Version': require('../package.json').version }, body: JSON.stringify({ full_name: 'Ana Admin', username: 'ana.admin', password: 'Senha1234' }) });
    assert.doesNotMatch(r.headers.get('set-cookie'), /Secure/);
  } finally { s.stop(); }
});

test('2.0: cookie de sessão "Secure" quando APP_URL é https', async () => {
  const old = process.env.APP_URL;
  process.env.APP_URL = 'https://auditmed.dominio.local';
  const s = await boot(null, { login: false });
  try {
    const r = await fetch(s.base + '/api/setup/admin', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Audit-Med': '1', 'X-App-Version': require('../package.json').version }, body: JSON.stringify({ full_name: 'Ana Admin', username: 'ana.admin', password: 'Senha1234' }) });
    assert.equal(r.status, 200);
    const sc = r.headers.get('set-cookie');
    assert.match(sc, /HttpOnly/); assert.match(sc, /Secure/);
  } finally { s.stop(); if (old === undefined) delete process.env.APP_URL; else process.env.APP_URL = old; }
});
