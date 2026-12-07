'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { boot } = require('./helpers/boot');
const { productType } = require('../src/util');

test('1.8: de-para do grupo da conta para o tipo de produto', () => {
  assert.equal(productType('MATERIAIS E MEDICAMENTOS / Material Hospitalar'), 'Materiais');
  assert.equal(productType('MATERIAIS E MEDICAMENTOS / Medicamentos'), 'Medicamentos');
  assert.equal(productType('MATERIAIS E MEDICAMENTOS / Soluções'), 'Medicamentos');
  assert.equal(productType('OPME'), 'OPME');
  assert.equal(productType('SERVICOS PROFISSIONAIS'), 'Honorários');
  assert.equal(productType('DIARIAS E TAXAS HOSPITALARES'), 'Diárias e Taxas');
  assert.equal(productType('RECURSOS COMPLEMENTARES / Patologia Clínica LACMAR'), 'Exames');
  assert.equal(productType('Qualquer coisa'), 'Outros');
});

test('1.8: descrição breve opcional do setor e indicadores com filtros cruzados e Excel', async () => {
  const s = await boot();
  try {
    const A = s.call;
    await A('PUT', '/api/settings', { workdays: '1,2,3,4,5,6,7', work_start: '00:00', work_end: '23:59', sla_hours: 24, validation_hours: 4, holidays: '' });
    const acc = (await A('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '800', patient: 'JOSE TESTE', insurer: 'UNIMED' })).body.id;
    const item = async (description, unit, group) => (await A('POST', '/api/account-items', { account_id: acc, description, quantity: 1, billed_unit_value: unit, usage_sector: 'UTI 1', group })).body.id;
    const nc = (extra) => ({ account_id: acc, reason: 'AUSÊNCIA DE CHECAGEM', description: 'sem checagem', sector: 'UTI 1', professional: 'Enf. Joana', professional_category: 'Enfermagem', ...extra });
    const i1 = await item('DIPIRONA', 20, 'Medicamentos'), i2 = await item('SERINGA', 30, 'Materiais'), i3 = await item('SORO', 40, 'MATERIAIS E MEDICAMENTOS / Soluções');
    const a = (await A('POST', '/api/ncs', nc({ account_item_id: i1 }))).body.id;
    const b = (await A('POST', '/api/ncs', nc({ account_item_id: i2, sector: 'CENTRO CIRURGICO', professional_category: 'Médico', severity: 'Alta' }))).body.id;
    const c = (await A('POST', '/api/ncs', nc({ account_item_id: i3, reason: 'RASURA' }))).body.id;
    assert.ok(a && b && c);
    const det = (await A('GET', '/api/accounts/800')).body;
    assert.equal(det.items.find((x) => x.id === i3).product_type, 'Medicamentos');

    // descrição breve
    await A('POST', '/api/ncs/forward-many', { ids: [a, c] });
    assert.equal((await A('POST', '/api/ncs/respond', { nc_id: a, response: 'x'.repeat(301) })).status, 400, 'até 300 caracteres');
    assert.equal((await A('POST', '/api/ncs/respond', { nc_id: a, response: 'Checagem refeita na folha do dia 10.' })).status, 200);
    assert.equal((await A('POST', '/api/ncs/respond', { nc_id: c })).status, 200, 'em branco continua valendo');
    const na = (await A('GET', '/api/ncs/' + a)).body;
    assert.match(JSON.stringify(na), /Checagem refeita na folha do dia 10\./);

    // indicadores
    let an = (await A('GET', '/api/analytics')).body;
    assert.equal(an.kpis.qty, 3); assert.equal(an.kpis.value, 90);
    assert.deepEqual(an.dims.ptype.rows.map((r) => [r.label, r.qty, r.value]), [['Materiais', 1, 30], ['Medicamentos', 2, 60]]);
    an = (await A('GET', '/api/analytics?sector=' + encodeURIComponent('CENTRO CIRURGICO'))).body;
    assert.equal(an.kpis.qty, 1); assert.equal(an.dims.sector.rows.length, 2, 'o gráfico clicado continua mostrando as outras barras');
    assert.deepEqual(an.dims.ptype.rows.map((r) => r.label), ['Materiais']);
    assert.equal(an.dims.category.rows[0].label, 'Médico'); assert.equal(an.rows.length, 1);
    an = (await A('GET', '/api/analytics?ptype=Medicamentos&reason=RASURA')).body;
    assert.equal(an.kpis.qty, 1); assert.equal(an.rows[0].id, c);
    assert.equal((await A('GET', '/api/analytics?status=validacao')).body.kpis.qty, 2);
    assert.equal((await A('GET', '/api/analytics?from=2000-01-01&to=2000-01-31')).body.kpis.qty, 0);
    assert.equal((await A('GET', '/api/analytics?insurer=OUTRO')).body.kpis.qty, 0);
    const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
    assert.equal((await A('GET', `/api/analytics?from=${today}&to=${today}`)).body.kpis.qty, 3);
    const xl = (await A('GET', '/api/analytics/export?ptype=Medicamentos')).body;
    assert.equal(xl.rows, 2); assert.ok(xl.base64.length > 500); assert.match(xl.filename, /\.xlsx$/);
  } finally { s.stop(); }
});

const PDF = process.env.AUDIT_PDF;
test('1.8: importação da conta por tipos marcados, aviso de importação parcial e reimportação', { skip: !(PDF && fs.existsSync(PDF)) && 'defina AUDIT_PDF' }, async () => {
  const s = await boot();
  try {
    const A = s.call, b64 = fs.readFileSync(PDF).toString('base64');
    let prev = (await A('POST', '/api/import/pdf/preview', { file_base64: b64 })).body;
    assert.ok(prev.types.length >= 3); assert.ok(prev.types.every((t) => t.selected === false), 'todos desmarcados');
    assert.equal(prev.types.reduce((n, t) => n + t.items, 0), prev.items_count);
    const med = prev.types.find((t) => t.type === 'Medicamentos'), mat = prev.types.find((t) => t.type === 'Materiais');
    assert.equal((await A('POST', '/api/import/pdf/confirm', { file_base64: b64, modality: 'Pacote', types: [] })).status, 400);
    const r1 = (await A('POST', '/api/import/pdf/confirm', { file_base64: b64, modality: 'Pacote', types: ['Medicamentos'] })).body;
    assert.equal(r1.items_imported, med.items); assert.equal(r1.partial, true);
    let det = (await A('GET', '/api/accounts/' + r1.attendance)).body;
    assert.ok(det.items.every((i) => i.product_type === 'Medicamentos'));
    assert.deepEqual(JSON.parse(det.account.import_types), ['Medicamentos']);
    assert.equal(JSON.parse(det.account.import_types_all).length, prev.types.length);
    assert.ok(Math.abs(det.account.total_billed - med.value) < 0.01, 'total só do que foi importado');
    // reimportação: escolha anterior marcada; o que ficou de fora não entra sozinho
    prev = (await A('POST', '/api/import/pdf/preview', { file_base64: b64 })).body;
    assert.deepEqual(prev.types.filter((t) => t.selected).map((t) => t.type), ['Medicamentos']);
    let r2 = (await A('POST', '/api/import/pdf/confirm', { file_base64: b64, types: ['Medicamentos'] })).body;
    assert.equal(r2.new_items, 0); assert.equal(r2.missing, 0);
    r2 = (await A('POST', '/api/import/pdf/confirm', { file_base64: b64, types: ['Materiais'] })).body;
    assert.equal(r2.new_items, mat.items);
    det = (await A('GET', '/api/accounts/' + r1.attendance)).body;
    assert.deepEqual(JSON.parse(det.account.import_types), ['Materiais', 'Medicamentos']);
    assert.equal(det.items.length, med.items + mat.items);
  } finally { s.stop(); }
});
