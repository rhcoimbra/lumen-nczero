'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseNumber, normalizeAttendance, businessDue, businessMinutesBetween, toDbString } = require('../src/util');

test('conversão de valores (erro da V1.0: 42.39 virava 4239)', () => {
  assert.equal(parseNumber(12.5), 12.5);
  assert.equal(parseNumber('42.39'), 42.39);
  assert.equal(parseNumber('10,50'), 10.5);
  assert.equal(parseNumber('1.234,56'), 1234.56);
  assert.equal(parseNumber('1,234.56'), 1234.56);
  assert.equal(parseNumber('R$ 1.234,56'), 1234.56);
  assert.equal(parseNumber('1.234.567'), 1234567);
  assert.equal(parseNumber('690.00'), 690);
  assert.equal(parseNumber(''), 0);
  assert.equal(parseNumber(null, 1), 1);
  assert.equal(parseNumber('abc', 7), 7);
});

test('atendimento sem zeros à esquerda', () => {
  assert.equal(normalizeAttendance('000028929'), '28929');
  assert.equal(normalizeAttendance(' 29966 '), '29966');
  assert.equal(normalizeAttendance('0'), '0');
  assert.equal(normalizeAttendance('AB-001'), 'AB-001');
});

const cfg = { workdays: '1,2,3,4,5', work_start: '08:00', work_end: '18:00', holidays: '2026-11-13' };
const due = (iso, min) => toDbString(businessDue(new Date(iso), min, cfg));

test('prazo em horas úteis no horário de Brasília (gravado em UTC)', () => {
  // Quinta 10:00 + 2h = quinta 12:00 de Brasília = 15:00 UTC
  assert.equal(due('2026-11-12T10:00:00-03:00', 120), '2026-11-12 15:00:00');
  // Quinta 17:00 + 2h: 1h na quinta; sexta é feriado; segunda 09:00 de Brasília
  assert.equal(due('2026-11-12T17:00:00-03:00', 120), '2026-11-16 12:00:00');
});

test('prazo perto da meia-noite nunca cai em feriado ou fim de semana (erro da V1.0)', () => {
  // Sexta (feriado) 23:00 + 2h → segunda 10:00 de Brasília (V1.0 dava sábado)
  assert.equal(due('2026-11-13T23:00:00-03:00', 120), '2026-11-16 13:00:00');
  assert.equal(due('2026-11-12T22:30:00-03:00', 120), '2026-11-16 13:00:00');
  // 24h úteis a partir de quinta 02:16: quinta 10h + (sexta feriado) segunda 10h + terça 4h → terça 12:00 de Brasília
  assert.equal(due('2026-11-12T02:16:00-03:00', 24 * 60), '2026-11-17 15:00:00');
});

test('minutos úteis entre dois instantes', () => {
  assert.equal(businessMinutesBetween(new Date('2026-11-12T17:00:00-03:00'), new Date('2026-11-16T09:00:00-03:00'), cfg), 120);
  assert.equal(businessMinutesBetween(new Date('2026-11-14T10:00:00-03:00'), new Date('2026-11-14T12:00:00-03:00'), cfg), 0);
});

test('calendário inválido é recusado', () => {
  assert.throws(() => businessDue(new Date(), 60, { workdays: '1', work_start: '18:00', work_end: '08:00' }));
  assert.throws(() => businessDue(new Date(), 60, { workdays: '', work_start: '08:00', work_end: '18:00' }));
});
