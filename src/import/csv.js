'use strict';
// 2.4: conta exportada pela consulta (CSV, uma linha por item). Aceita acentos em UTF-8 ou no padrão do Windows,
// separador ";" ou ",", números com vírgula ou ponto decimal e hora "0807" ou "08:07".
const { normalizeAttendance, toIsoDate } = require('../util');

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const COLS = {
  attendance: ['idatendimento', 'atendimento', 'registro', 'nratendimento', 'numeroatendimento'],
  patient: ['nomepaciente', 'paciente'],
  insurer: ['nomeconvenio', 'convenio'],
  admission: ['datahoraadmissao', 'dataadmissao', 'admissao', 'dataentrada', 'entrada'],
  discharge: ['datahoraalta', 'dataalta', 'alta', 'datasaida'],
  group: ['grupo', 'grupoitem'],
  code: ['codigo', 'coditem', 'codigoitem'],
  description: ['descricaoitem', 'descricao', 'item'],
  date: ['datalancamento', 'data'],
  time: ['horalancamento', 'hora'],
  sector: ['cdc', 'setor', 'setordeuso', 'centrodecusto'],
  quantity: ['quantidade', 'qtde', 'qtd'],
  unit_value: ['valorunitario', 'vlrunitario', 'valorunit'],
  total_value: ['valortotal', 'vlrtotal', 'total'],
  guide: ['numeroguia', 'guia', 'nrguia'],
  account_type: ['tipoconta', 'tipodeconta', 'tipoatendimento'],
  type_hint: ['tipoproduto', 'tipodeproduto', 'classe', 'subgrupo', 'tipoitem'],
  unit_label: ['unidade', 'unid'],
};

function decode(buf) {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) buf = buf.subarray(3);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (_) { return new TextDecoder('windows-1252').decode(buf); }
}
function splitLine(line, sep) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (ch === sep && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}
/** "02.00", "1020.95", "1.020,95", "2,5" → número. */
function num(s) {
  let v = String(s || '').trim().replace(/[^\d,.-]/g, '');
  if (!v) return 0;
  if (v.includes(',') && v.includes('.')) v = v.lastIndexOf(',') > v.lastIndexOf('.') ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '');
  else if (v.includes(',')) v = v.replace(',', '.');
  return Number(v) || 0;
}
const timeOf = (s) => { const m = String(s || '').trim().match(/^(\d{1,2}):?(\d{2})(?::\d{2})?$/); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };
const dateOf = (s) => toIsoDate(String(s || '').trim().split(/[\sT]/)[0]);

function looksLikeCSV(buf) {
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return false;
  const head = decode(buf.subarray(0, 2000)).split(/\r?\n/)[0] || '';
  return /[;,]/.test(head) && /atendimento|paciente|codigo|descri/i.test(head.normalize('NFD').replace(/[̀-ͯ]/g, ''));
}

function parseCSV(b64) {
  const text = decode(Buffer.from(b64, 'base64'));
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw Error('O arquivo CSV está vazio ou só tem o cabeçalho.');
  const sep = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ';' : ',';
  const head = splitLine(lines[0], sep).map(norm);
  const idx = {};
  for (const [k, als] of Object.entries(COLS)) idx[k] = head.findIndex((h) => als.includes(h));
  const missing = ['attendance', 'patient', 'code', 'description', 'quantity', 'unit_value'].filter((k) => idx[k] < 0);
  if (missing.length) throw Error(`O CSV não tem as colunas obrigatórias: ${missing.map((k) => COLS[k][0].toUpperCase()).join(', ')}.`);
  const get = (cells, k) => (idx[k] >= 0 ? cells[idx[k]] ?? '' : '');
  const rows = lines.slice(1).map((l) => splitLine(l, sep)).filter((c) => c.some((x) => x));
  const atts = [...new Set(rows.map((c) => normalizeAttendance(get(c, 'attendance'))).filter(Boolean))];
  if (!atts.length) throw Error('Não encontrei o número do atendimento no CSV.');
  if (atts.length > 1) throw Error(`Este CSV tem ${atts.length} atendimentos (${atts.slice(0, 5).join(', ')}${atts.length > 5 ? '…' : ''}). Importe um atendimento por arquivo.`);
  const c0 = rows[0];
  const items = rows.map((c) => {
    const qty = num(get(c, 'quantity')) || 1, unit = num(get(c, 'unit_value'));
    const tot = idx.total_value >= 0 && String(get(c, 'total_value')).trim() !== '' ? num(get(c, 'total_value')) : Math.round(qty * unit * 100) / 100;
    const sec = String(get(c, 'sector')).replace(/^\d+\s*-\s*/, '').trim();
    const group = String(get(c, 'group')).replace(/\s+/g, ' ').trim().toUpperCase() || 'Não classificado';
    return { group, report_group: group, sub_group: '', usage_sector: sec, code: String(get(c, 'code')).trim(), description: String(get(c, 'description')).replace(/\s+/g, ' ').trim(), quantity: qty, billed_unit_value: unit, line_total: tot, reference_unit_value: 0, item_date: dateOf(get(c, 'date')), item_time: timeOf(get(c, 'time')), type_hint: get(c, 'type_hint'), unit_label: get(c, 'unit_label'), key_v3: true };
  }).filter((it) => it.code || it.description);
  const sum = Math.round(items.reduce((a, x) => a + x.line_total, 0) * 100) / 100;
  const discharge = dateOf(get(c0, 'discharge'));
  const notes = [];
  if (idx.total_value < 0) notes.push('O CSV não tem VALOR_TOTAL: o total de cada item foi calculado (quantidade × valor unitário) e pode diferir alguns centavos do PDF.');
  if (!discharge) notes.push('Sem data de alta: a conta fica como paciente internado.');
  return {
    metadata: { attendance: atts[0], attendance_raw: String(get(c0, 'attendance')).trim(), guide_number: String(get(c0, 'guide')).trim(), patient: String(get(c0, 'patient')).trim(), insurer: String(get(c0, 'insurer')).trim(), account_type: String(get(c0, 'account_type')).trim() || 'Internação', admission_date: dateOf(get(c0, 'admission')), discharge_date: discharge, total_billed: sum },
    items, text_pages: 0, model: 'CSV da consulta', format: 'csv',
    checks: [{ key: 'total', group: 'Total do arquivo', sector: '', items: items.length, sum, expected: null, ok: null }], notes,
  };
}

module.exports = { parseCSV, looksLikeCSV, num, timeOf };
