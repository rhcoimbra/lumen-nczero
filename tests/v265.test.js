// 2.6.5: NC com quantidade/valor proporcional, indicador por auditor e Eficiência da auditoria.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const XLSX = require('xlsx');
const { boot } = require('./helpers/boot');

test('2.6.5: NC proporcional (unitário vem de total ÷ qtd), detalhe com data/qtd do item, indicador por auditor e eficiência', async () => {
  const s = await boot();
  try {
    const A = s.call;
    await A('PUT', '/api/settings', { workdays: '1,2,3,4,5,6,7', work_start: '00:00', work_end: '23:59', sla_hours: 24, validation_hours: 4 });
    const acc = (await A('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '700', patient: 'PACIENTE Z', insurer: 'CONV A' })).body.id;
    const mkItem = async (desc, qty, unit, date) => (await A('POST', '/api/account-items', { account_id: acc, description: desc, quantity: qty, billed_unit_value: unit, item_date: date })).body.id;
    const i1 = await mkItem('SERINGA', 4, 1, '2026-12-23');
    s.h.run("UPDATE account_items SET billed_unit_value=0, billed_total_value=2.83, item_time='08:34' WHERE id=?", i1); // só o total importado
    const body = (item, extra = {}) => ({ professional_category: 'Enfermagem', professional: 'Fulano', account_id: acc, account_item_id: item, reason: 'RASURA', description: 'd', sector: 'UTI 1', ...extra });
    let r = await A('POST', '/api/ncs', body(i1, { quantity: 2 }));
    assert.equal(r.status, 200);
    const nc1 = r.body.id;
    let d = (await A('GET', '/api/ncs/' + nc1)).body;
    assert.equal(d.quantity, 2);
    assert.equal(d.billed_value, 1.42); // 2 × (2,83 ÷ 4)
    assert.equal(d.item_date, '2026-12-23'); assert.equal(d.item_time, '08:34'); assert.equal(d.item_quantity, 4);
    // NC sem quantidade informada usa a do item inteiro
    const i2 = await mkItem('EQUIPO', 3, 10, '2026-12-22');
    const nc2 = (await A('POST', '/api/ncs', body(i2, { reason: 'SEM JUSTIFICATIVA', sector: 'FARMACIA' }))).body.id;
    assert.equal((await A('GET', '/api/ncs/' + nc2)).body.potential_value, 30);
    // quantidade inválida
    r = await A('POST', '/api/ncs', body(i2, { quantity: 0 }));
    assert.equal(r.status, 400);

    // indicador por auditor + flag de profissão
    let ind = (await A('GET', '/api/analytics?')).body;
    assert.equal(ind.dims.auditor.rows.length, 1);
    assert.equal(ind.dims.auditor.rows[0].label, 'Ana Admin'); assert.equal(ind.dims.auditor.rows[0].qty, 2);
    assert.equal((await A('GET', '/api/analytics?atype=enfermeiros')).body.kpis.qty, 0); // sem categoria no cadastro = Outros
    assert.equal((await A('GET', '/api/analytics?atype=outros')).body.kpis.qty, 2);
    s.h.run("UPDATE users SET categories='[\"Enfermagem\"]' WHERE full_name='Ana Admin'");
    assert.equal((await A('GET', '/api/analytics?atype=enfermeiros')).body.kpis.qty, 2);
    assert.equal((await A('GET', '/api/analytics?atype=outros')).body.kpis.qty, 0);
    assert.equal((await A('GET', '/api/analytics?auditor=' + encodeURIComponent('Ana Admin'))).body.kpis.qty, 2);
    // nome da NC em outra caixa/acentuação ainda casa com o cadastro
    s.h.run("UPDATE nonconformities SET created_by='ANA  ADMIN' WHERE id=?", nc2);
    assert.equal((await A('GET', '/api/analytics?atype=enfermeiros')).body.kpis.qty, 2);
    assert.equal((await A('GET', '/api/auditoria/eficiencia')).body.rows.length, 1);
    s.h.run("UPDATE nonconformities SET created_by='Ana Admin' WHERE id=?", nc2);
    const x = await A('GET', '/api/analytics/export?atype=enfermeiros');
    const wb = XLSX.read(x.body.base64, { type: 'base64' });
    assert.equal(XLSX.utils.sheet_to_json(wb.Sheets.NCs)[0]['Registrada por'], 'Ana Admin');
    assert.ok(wb.SheetNames.includes('Filtros'));

    // Eficiência da auditoria
    await A('POST', '/api/ncs/forward', { nc_id: nc1 });
    const ef = (await A('GET', '/api/auditoria/eficiencia')).body;
    assert.equal(ef.rows.length, 1);
    const o = ef.rows[0];
    assert.equal(o.auditor, 'Ana Admin'); assert.equal(o.qty, 2); assert.equal(o.rank, 1); assert.equal(o.share_pct, 100); assert.equal(o.type, 'Enfermeiros');
    assert.equal(o.sectors, 2); assert.equal(ef.kpis.sectors, 2); assert.equal(ef.kpis.pend_qty, 2);
    assert.equal(ef.podium.length, 3); assert.ok(Array.isArray(o.monthly));
    assert.equal((await A('GET', '/api/auditoria/eficiencia?atype=medicos')).body.rows.length, 0);
    const ex = await A('GET', '/api/auditoria/eficiencia/export?atype=enfermeiros');
    const w2 = XLSX.read(ex.body.base64, { type: 'base64' });
    assert.deepEqual(w2.SheetNames.slice(0, 5), ['Ranking', 'Prazos', 'Qualidade', 'Produtividade', 'Cobertura']);
    const rk = XLSX.utils.sheet_to_json(w2.Sheets.Ranking);
    assert.equal(rk.at(-1).Auditor, 'Total'); assert.equal(rk.at(-1)['Qtd. NC'], 2);
  } finally { s.stop(); }
});

test('2.6.5: telas novas existem (card de 8 campos, coluna de dias, indicador por auditor, guia e tela cheia)', () => {
  const pub = path.join(__dirname, '..', 'public');
  const app = fs.readFileSync(path.join(pub, 'app.js'), 'utf8');
  const aud = fs.readFileSync(path.join(pub, 'auditoria.js'), 'utf8');
  const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
  for (const t of ['Quantidade NC', 'Data NC', 'Lançamento do item', 'Valor unit.', 'Valor total', 'Registro da NC', 'Quantidade da NC *', 'Auditor: mostrar NCs registradas por', "'audit-ef'"]) assert.ok(app.includes(t), t);
  for (const t of ['Ranking', 'Prazos', 'Qualidade', 'Produtividade', 'Cobertura', 'Exportar Excel', 'Tela cheia / PDF', 'Ranking de Auditores']) assert.ok(aud.includes(t), t);
  assert.match(html, /\/auditoria\.js/);
});
