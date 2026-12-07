'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const { boot } = require('./helpers/boot');
const U = require('../src/util');

const cfg = { workdays: '1,2,3,4,5', work_start: '08:00', work_end: '18:00', holidays: '', sla_mode: 'relogio' };
const utc = (s) => new Date(s);

test('2.5: prazo do setor = 24 h de relógio sem sábados, domingos e feriados', () => {
  // Sexta 18h (Brasília) → segunda 18h.
  assert.equal(U.calendarDue(utc('2026-12-11T21:00:00Z'), 1440, cfg).toISOString(), '2026-12-14T21:00:00.000Z');
  // Quinta 20h (fora do expediente, mas dia útil) segue o relógio: sexta 20h.
  assert.equal(U.calendarDue(utc('2026-12-10T23:00:00Z'), 1440, cfg).toISOString(), '2026-12-11T23:00:00.000Z');
  // Sábado 10h: conta a partir de segunda 8h e vence terça 8h.
  assert.equal(U.calendarDue(utc('2026-12-12T13:00:00Z'), 1440, cfg).toISOString(), '2026-12-15T11:00:00.000Z');
  // Feriado na segunda: sexta 18h → terça 18h.
  assert.equal(U.calendarDue(utc('2026-12-11T21:00:00Z'), 1440, { ...cfg, holidays: '2026-12-14' }).toISOString(), '2026-12-15T21:00:00.000Z');
  // Minutos consumidos: sexta 18h → segunda 18h = 24 h.
  assert.equal(U.calendarMinutesBetween(utc('2026-12-11T21:00:00Z'), utc('2026-12-14T21:00:00Z'), cfg), 1440);
  // O modo antigo (expediente) continua disponível: 24 h úteis (10 h por dia) de segunda 8h vão até quarta 12h.
  assert.equal(U.slaMode({ sla_mode: 'expediente' }), 'expediente');
  assert.equal(U.slaDue(utc('2026-12-07T11:00:00Z'), 1440, { ...cfg, sla_mode: 'expediente' }).toISOString(), '2026-12-09T15:00:00.000Z');
  // Demais etapas: 4 h dentro do expediente. Liberada às 17h → 11h do dia útil seguinte.
  assert.equal(U.businessDue(utc('2026-12-07T20:00:00Z'), 240, cfg).toISOString(), '2026-12-08T14:00:00.000Z');
});

test('2.5: feriados do ano (nacionais, Maranhão, São Luís e facultativos)', () => {
  const l = U.holidaysOfYear(2026), by = (n) => l.find((x) => x[1].includes(n));
  assert.equal(by('Sexta-feira Santa')[0], '2026-04-03');
  assert.equal(by('Adesão do Maranhão')[0], '2026-07-28');
  assert.equal(by('São Luís')[0], '2026-09-08');
  assert.equal(by('Carnaval (segunda')[0], '2026-02-16'); assert.equal(by('Carnaval (segunda')[3], 0);
  assert.equal(by('Corpus Christi')[0], '2026-06-04'); assert.equal(by('Corpus Christi')[3], 0);
});

test('2.5: cadastro de feriados alimenta o calendário; facultativo só vale quando ativado', async () => {
  const s = await boot();
  try {
    const A = s.call;
    const list = (await A('GET', '/api/holidays')).body.holidays;
    assert.ok(list.find((x) => x.day === '2026-12-25' && x.active === 1));
    assert.ok(list.find((x) => x.day === '2026-02-16' && x.active === 0));
    let st = (await A('GET', '/api/settings')).body;
    assert.ok(st.holidays.includes('2026-12-25')); assert.ok(!st.holidays.includes('2026-02-16'));
    await A('PUT', '/api/holidays/2026-02-16', { active: true });
    st = (await A('GET', '/api/settings')).body; assert.ok(st.holidays.includes('2026-02-16'));
    assert.equal((await A('POST', '/api/holidays', { day: '2026-12-24', name: 'Ponto do hospital', scope: 'Outro' })).status, 200);
    assert.equal((await A('POST', '/api/holidays', { day: '2026-12-24', name: 'Repetido' })).status, 409);
    await A('DELETE', '/api/holidays/2026-12-24');
    assert.ok(!(await A('GET', '/api/settings')).body.holidays.includes('2026-12-24'));
    assert.equal((await A('POST', '/api/holidays/load-year', { year: 2029 })).body.added, 15);
  } finally { s.stop(); }
});

test('2.5: Excel dos Indicadores traz as 5 datas; Indicadores de Eficiência e relatórios', async () => {
  const s = await boot();
  try {
    const A = s.call;
    await A('PUT', '/api/settings', { workdays: '1,2,3,4,5,6,7', work_start: '00:00', work_end: '23:59', sla_hours: 24, validation_hours: 4 });
    const acc = (await A('POST', '/api/accounts', { modality: 'Conta aberta', attendance: '900', patient: 'PACIENTE X', insurer: 'CONV A' })).body.id;
    const mk = async (desc, price, sector, cat, reason) => {
      const it = (await A('POST', '/api/account-items', { account_id: acc, description: desc, quantity: 1, billed_unit_value: price })).body.id;
      return (await A('POST', '/api/ncs', { professional_category: cat, professional: 'Fulano', account_id: acc, account_item_id: it, reason, description: 'd', sector })).body.id;
    };
    const n1 = await mk('EQUIPO A', '100', 'UTI 1', 'Enfermagem', 'SEM JUSTIFICATIVA');
    const n2 = await mk('LUVA B', '50', 'FARMACIA', 'Farmácia', 'RASURA');
    const n3 = await mk('SORO C', '30', 'UTI 1', 'Médico', 'SEM JUSTIFICATIVA');
    await mk('GAZE D', '10', 'UTI 1', 'Enfermagem', 'RASURA'); // fica "A encaminhar"
    for (const id of [n1, n2, n3]) assert.equal((await A('POST', '/api/ncs/forward', { nc_id: id })).status, 200);
    assert.equal((await A('POST', '/api/ncs/respond', { nc_id: n1, response: 'Corrigido pelo setor' })).status, 200);
    assert.equal((await A('POST', '/api/ncs/reaudit', { nc_id: n1, approved: false, note: 'Falta carimbo' })).status, 200);
    assert.equal((await A('POST', '/api/ncs/respond', { nc_id: n1, response: 'Carimbo incluído' })).status, 200);
    assert.equal((await A('POST', '/api/ncs/reaudit', { nc_id: n1, approved: true })).status, 200);
    await A('POST', '/api/ncs/respond', { nc_id: n2, response: 'ok' });
    await A('POST', '/api/ncs/reaudit', { nc_id: n2, approved: true });

    // Excel dos Indicadores: 5 datas novas.
    const x = (await A('GET', '/api/analytics/export?from=2020-01-01&to=2099-12-31')).body;
    const wb = XLSX.read(x.base64, { type: 'base64' });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets.NCs);
    const r1 = rows.find((r) => r.NC === n1), r4 = rows.find((r) => r['Situação'] === 'A encaminhar');
    for (const c of ['Data da Auditoria', 'Data do Encaminhamento', 'Data da correção', 'Data da validação ou devolução', 'Data da conclusão']) assert.ok(r1[c], 'coluna ' + c);
    assert.equal(r1['Devoluções ao setor'], 1);
    assert.equal(r1['Prazo do setor'], 'Dentro do prazo');
    assert.equal(r4['Data do Encaminhamento'] || '', ''); assert.equal(r4['Data da conclusão'] || '', '');
    assert.equal(r4['Prazo do setor'], 'Não encaminhada');

    // Indicadores de Eficiência.
    const e = (await A('GET', '/api/efficiency?from=2020-01-01&to=2099-12-31')).body;
    assert.equal(e.sector_hours, 24); assert.equal(e.stage_hours, 4);
    assert.equal(e.kpis.qty, 4); assert.equal(e.kpis.sent, 3); assert.equal(e.kpis.returned, 1);
    assert.equal(e.kpis.open_setor, 1); assert.equal(e.setor.n, 2); assert.equal(e.setor.within_pct, 100);
    assert.equal(e.stages.length, 4);
    assert.ok(e.by_sector.find((r) => r.label === 'UTI 1'));
    const ex = (await A('GET', '/api/efficiency/export')).body;
    assert.ok(XLSX.read(ex.base64, { type: 'base64' }).SheetNames.includes('NCs e tempos'));

    // Relatório mensal.
    const m = (await A('GET', '/api/reports/nc-monthly?from=2020-01-01&to=2099-12-31')).body;
    assert.equal(m.totals.qty, 4); assert.equal(m.totals.value, 190);
    assert.equal(m.totals.resolved, 150); assert.equal(m.totals.pending, 40);
    assert.equal(m.reasons[0].label, 'SEM JUSTIFICATIVA'); assert.equal(m.reasons[0].value, 130); assert.equal(m.reasons[0].cum_pct, 68.4);
    assert.ok(m.categories.includes('Enfermagem') && m.categories.includes('Médico'));
    assert.equal(m.reason_cat.rows[0].cells['Enfermagem'], 100);
    assert.equal(m.reason_sector.rows.find((r) => r.label === 'UTI 1').total, 140);
    assert.equal(m.items[0].label, 'EQUIPO A'); assert.equal(m.benchmark, null);
    assert.ok(XLSX.read((await A('GET', '/api/reports/nc-monthly/export')).body.base64, { type: 'base64' }).SheetNames.length >= 9);

    // Apresentação semanal: só quem tem o painel gerencial.
    const wk = (await A('GET', '/api/weekly?from=2020-01-01&to=2099-12-31')).body;
    assert.equal(wk.summary.ncs, 4); assert.equal(wk.summary.glosa_value, 0);
    assert.equal(wk.summary.altas, wk.summary.altas_auto);
    await A('PUT', '/api/weekly/altas', { from: '2020-01-01', to: '2099-12-31', altas: 29 });
    assert.equal((await A('GET', '/api/weekly?from=2020-01-01&to=2099-12-31')).body.summary.altas, 29);
    await A('PUT', '/api/weekly/altas', { from: '2020-01-01', to: '2099-12-31', altas: null });
    assert.equal((await A('GET', '/api/weekly?from=2020-01-01&to=2099-12-31')).body.summary.altas, wk.summary.altas_auto);

    // Visibilidade: setor vê só o dele (R$ e quantidade) + comparação anônima; coordenação de categoria vê a categoria toda; nenhum vê a apresentação.
    await A('POST', '/api/users', { full_name: 'Rita Gerente', username: 'rita.gerente', profile: 'Gestor assistencial', password: 'Provisoria1', sectors: ['FARMACIA'] });
    await A('POST', '/api/users', { full_name: 'Cris Enfermagem', username: 'cris.enfermagem', profile: 'Gestor assistencial', password: 'Provisoria1', sectors: ['UTI 1'], categories: ['Enfermagem'] });
    const login = async (u) => { const c = s.client(); await c('POST', '/api/auth/login', { username: u, password: 'Provisoria1' }); await c('POST', '/api/auth/change-password', { current_password: 'Provisoria1', new_password: 'NovaSenha9' }); return c; };
    const rita = await login('rita.gerente');
    const mr = (await rita('GET', '/api/reports/nc-monthly?from=2020-01-01&to=2099-12-31')).body;
    assert.equal(mr.scoped, true); assert.equal(mr.totals.qty, 1); assert.equal(mr.totals.value, 50);
    assert.ok(mr.benchmark && mr.benchmark.hospital_qty === 3 && mr.benchmark.own_qty === 1 && mr.benchmark.sectors_with_ncs === 2);
    assert.equal(JSON.stringify(mr).includes('UTI 1'), false, 'nome de outro setor não aparece');
    assert.equal((await rita('GET', '/api/weekly')).status, 403);
    const cris = await login('cris.enfermagem');
    const mc = (await cris('GET', '/api/reports/nc-monthly?from=2020-01-01&to=2099-12-31')).body;
    assert.equal(mc.totals.qty, 2, 'UTI 1 (setor) + Enfermagem (categoria): só NCs já encaminhadas, sem a "A encaminhar"');
    assert.equal((await cris('GET', '/api/weekly')).status, 403);
  } finally { s.stop(); }
});

test('2.5: migração 19 cria feriados e muda o modo do prazo', () => {
  const { migrations } = require('../src/migrations');
  const m = migrations.find((x) => x.id === 19);
  assert.ok(m && /2\.5\.0/.test(m.name));
});
