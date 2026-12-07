'use strict';
// Leitor da planilha de contas (.xlsx/.xls). Uma linha por item, repetindo o atendimento.
const XLSX = require('xlsx');

const aliases = {
  attendance: ['atendimento', 'numeroatendimento', 'numerodoatendimento', 'nratendimento', 'registro', 'reg', 'conta', 'numeroconta'],
  patient: ['paciente', 'nomepaciente', 'beneficiario'],
  insurer: ['convenio', 'operadora', 'plano'],
  account_type: ['tipoconta', 'tipodeconta', 'tipo', 'internacao', 'modalidade'],
  admission_date: ['dataentrada', 'datadeentrada', 'dataadmissao', 'entrada'],
  discharge_date: ['datasaida', 'datadealta', 'alta'],
  group: ['grupo', 'grupoauditoria', 'categoriaitem'],
  code: ['codigo', 'coditem', 'codigoitem', 'codigodoitem', 'cod'],
  description: ['item', 'descricao', 'descricaodoitem', 'nomeitem', 'procedimento', 'medicamento', 'material'],
  quantity: ['quantidade', 'qtd'],
  billed_unit_value: ['valorunitariofaturado', 'valorunitario', 'valorfaturado', 'valor'],
  reference_unit_value: ['valorreferencia', 'valorunitarioreferencia', 'valorunitariodereferencia'],
};
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

function parseExcel(b64) {
  const wb = XLSX.read(Buffer.from(b64, 'base64'), { type: 'buffer', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
  if (!rows.length) throw Error('Planilha vazia.');
  const headers = rows[0].map((x) => String(x ?? '').trim());
  const data = rows.slice(1)
    .filter((r) => r.some((v) => v !== null && v !== ''))
    .map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] instanceof Date ? r[i].toISOString().slice(0, 10) : r[i]]).filter(([h]) => h)));
  const mapping = {};
  for (const [f, als] of Object.entries(aliases)) {
    const exact = headers.find((x) => als.includes(norm(x)));
    const partial = headers.find((x) => als.some((a) => a.length > 5 && norm(x).includes(a)));
    if (exact || partial) mapping[f] = exact || partial;
  }
  return { headers, data, mapping };
}

module.exports = { parseExcel };
