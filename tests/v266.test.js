// 2.6.6: manter de uma vez todos os itens fora do último PDF.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { boot } = require('./helpers/boot');

test('2.6.6: manter todos os itens fora do último PDF numa chamada só', async () => {
  const s = await boot();
  try {
    const A = s.call;
    const acc = (await A('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '800', patient: 'PACIENTE K', insurer: 'CONV A' })).body.id;
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await A('POST', '/api/account-items', { account_id: acc, description: 'ITEM ' + i, quantity: 1, billed_unit_value: 5, item_date: '2026-12-22' })).body.id);
    s.h.run(`UPDATE account_items SET missing_in_last_pdf=1 WHERE id IN (${ids.join(',')})`);
    const r = await A('POST', `/api/accounts/${acc}/missing/keep-all`, {});
    assert.equal(r.status, 200); assert.equal(r.body.kept, 3);
    assert.equal(s.h.get('SELECT COUNT(*) n FROM account_items WHERE account_id=? AND missing_in_last_pdf=1', acc).n, 0);
    assert.equal(s.h.get('SELECT COUNT(*) n FROM account_items WHERE account_id=?', acc).n, 3); // nada foi removido
    assert.equal((await A('POST', `/api/accounts/${acc}/missing/keep-all`, {})).body.kept, 0);
    assert.equal((await A('POST', '/api/accounts/99999/missing/keep-all', {})).status, 404);
  } finally { s.stop(); }
});

test('2.6.6: botão existe na tela', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.ok(app.includes('Manter todos os itens fora do último PDF'));
});
