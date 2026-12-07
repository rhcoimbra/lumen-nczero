'use strict';
// 2.4: conta hospitalar do novo relatório S.P.Data ("Gerador de relatórios"): cabeçalho com PRONT./REG./CONTA,
// blocos por grupo, "CDC: <código> - <setor>" e uma linha por item com data/hora completas e valor total.
const { normalizeAttendance, toIsoDate } = require('../util');

const NUM = (s) => { const v = String(s || '').trim(); if (!v) return 0; return Number(v.replace(/\./g, '').replace(',', '.')) || 0; };
const DT = /^(\d{2}\/\d{2}\/\d{4})(?:\s+(\d{2}:\d{2}))?$/;

/** É o modelo novo? rows = [{y, page, cells:[{x,s}]}] */
function isSPDataReport(rows) {
  const t = rows.map((r) => r.cells.map((c) => c.s).join(' ')).join('\n');
  return /CONTA HOSPITALAR/.test(t) && /PRONT\.:/.test(t) && /REG\.:/.test(t) && /CDC:\s*\d+/.test(t);
}

function parseSPDataRows(rows, pages) {
  const after = (label) => { for (const r of rows) { const i = r.cells.findIndex((c) => c.s.trim() === label); if (i >= 0 && r.cells[i + 1]) return r.cells[i + 1].s.trim(); } return ''; };
  // Paciente: a linha logo abaixo do rótulo "PACIENTE:" (mesma coluna).
  let patient = '';
  const pIdx = rows.findIndex((r) => r.cells.some((c) => c.s.trim() === 'PACIENTE:'));
  if (pIdx >= 0) {
    const lab = rows[pIdx];
    for (let k = pIdx; k < Math.min(rows.length, pIdx + 4) && !patient; k++) {
      const r = rows[k]; if (r.page !== lab.page || lab.y - r.y > 25) break;
      const c = r.cells.find((c) => c.x < 300 && c.s.trim() && !/:$/.test(c.s.trim()));
      if (c) patient = c.s.trim();
    }
  }
  const reg = after('REG.:'), conta = after('CONTA:'), pront = after('PRONT.:');
  const insurerRaw = after('CONVÊNIO:') || after('CONVENIO:');
  const insurer = insurerRaw.replace(/^\d+\s*-\s*/, '').trim();
  const entrada = after('ENTRADA:'), alta = after('ALTA:');
  const ent = entrada.match(DT), alt = alta.match(DT);
  const attendanceRaw = reg || conta;
  const attendance = normalizeAttendance(attendanceRaw);
  let group = 'Não classificado', sector = '', sectorCode = '';
  const items = [];
  let total = 0, headerDone = false, lastNum = null, wantTotal = false;
  for (const r of rows) {
    const cells = r.cells.map((c) => ({ x: c.x, s: c.s.trim() })).filter((c) => c.s);
    const line = cells.map((c) => c.s).join(' ');
    if (/^CÓDIGO\s+DESCRIÇÃO/i.test(line) || /^CODIGO\s+DESCRICAO/i.test(line)) { headerDone = true; continue; }
    // Total da conta: o valor pode vir na mesma linha ou numa linha só dele, logo acima ou abaixo do rótulo.
    if (/TOTAL DA CONTA/i.test(line)) { const tm = line.match(/([\d.]+,\d{2})\s*$/); if (tm) total = NUM(tm[1]); else if (lastNum != null) total = lastNum; else wantTotal = true; continue; }
    if (/^(?:R\$\s*)?[\d.]+,\d{2}$/.test(line)) { lastNum = NUM(line.replace('R$', '')); if (wantTotal) { total = lastNum; wantTotal = false; } continue; }
    lastNum = null;
    if (/^TOTAL POR\b/i.test(line)) continue; // subtotais por setor: ignorados (relatório com erro)
    const cdc = line.match(/^CDC:\s*(\d+)\s*-\s*(.+)$/i);
    if (cdc) { sectorCode = cdc[1]; sector = cdc[2].trim(); continue; }
    // Título de grupo: uma célula só, centralizada, em maiúsculas.
    if (cells.length === 1 && cells[0].x > 150 && cells[0].x < 380 && /^[A-ZÀ-Ú0-9 ,.\/&()-]{4,}$/.test(cells[0].s) && !/CONTA HOSPITALAR/.test(cells[0].s) && !/:/.test(cells[0].s)) { group = cells[0].s.replace(/\s+/g, ' '); continue; }
    if (!headerDone) continue;
    const first = cells[0];
    if (!first || first.x > 80 || !/^\d[\d.]*$/.test(first.s)) continue;
    const di = cells.findIndex((c) => DT.test(c.s));
    if (di < 2 || cells.length < di + 4) continue;
    const dm = cells[di].s.match(DT);
    const desc = cells.slice(1, di).map((c) => c.s).join(' ').replace(/\s+/g, ' ').trim();
    const rest = cells.slice(di + 1);
    const vTotal = NUM(rest[rest.length - 1].s), vUnit = NUM(rest[rest.length - 2].s), qty = NUM(rest[rest.length - 3].s) || 1;
    const unitLabel = rest.length >= 4 ? rest[rest.length - 4].s : '';
    items.push({ group, report_group: group, sub_group: '', usage_sector: sector, usage_sector_code: sectorCode, code: first.s, description: desc, quantity: qty, billed_unit_value: vUnit, line_total: vTotal || qty * vUnit, unit_label: unitLabel, reference_unit_value: 0, item_date: toIsoDate(dm[1]), item_time: dm[2] || '', key_v3: true });
  }
  if (!patient || !attendance) throw Error('PDF aberto, mas não identifiquei paciente e número do Registro (REG.) neste modelo de conta.');
  if (!items.length) throw Error('PDF aberto, mas não localizei itens nas tabelas deste modelo de conta.');
  const sum = Math.round(items.reduce((a, x) => a + x.line_total, 0) * 100) / 100;
  const checks = [{ key: 'total', group: 'Total da conta', sector: '', items: items.length, sum, expected: total || null, ok: total ? Math.abs(sum - total) < 0.02 : null }];
  return {
    metadata: { attendance, attendance_raw: attendanceRaw, guide_number: '', record_number: pront, patient, insurer, account_type: 'Internação', admission_date: ent ? toIsoDate(ent[1]) : '', discharge_date: alt ? toIsoDate(alt[1]) : '', total_billed: total || sum },
    items, text_pages: pages, model: 'Conta hospitalar S.P.Data (novo modelo)', format: 'spdata', checks,
    notes: ['Os subtotais por setor deste relatório são ignorados; a conferência é feita pelo total da conta.'],
  };
}

/* ---------- Materiais × Medicamentos quando o relatório traz os dois juntos ---------- */
const MIXED = /^MATERIA(?:L|IS)\s+E\s+MEDICAMENTOS?$/;
const isMixedGroup = (g) => MIXED.test(String(g || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim());
const MAT_WORDS = /SERINGA|AGULHA|LUVA|SONDA|EQUIPO|CATETER|CANULA|COMPRESSA|GAZE|FITA|ESPARADRAPO|ELETRODO|LANCETA|TIRA DE TESTE|TIRA REAGENTE|COLETOR|FRALDA|BANDAGEM|ATADURA|CAVILON|CURATIVO|CURATIVA|DRENO|SCALP|MASCARA|TOUCA|AVENTAL|CAMPO |CLAMP|FIO |FIOS |BOLSA COLETORA|ALGODAO|ABAIXADOR|EXTENSOR|TORNEIRA|FILTRO|LAMINA|BISTURI|AGULHADO|COBERTURA|PROTETOR|PULSEIRA|TUBO |ESCOVA|CONECTOR|OCLUSOR|INTRODUTOR|SENSOR|ADESIVO|PAPEL|PLACA|BOTA|MALHA|MANTA|LENCOL|ABSORVENTE|ESPONJA|SACO |FRASCO COLETOR|COPO|DISPOSITIVO|KIT /;
const MED_WORDS = /\d+(?:[.,]\d+)?\s?(?:MG|MCG|UI|G|ML|MEQ)\b|\d+\s?%|MANIPULADO|XAROPE|COMPRIMIDO|CAPSULA|AMPOLA|INJECAO|INJETAVEL|SOLUCAO|SORO|POMADA|CREME VAGINAL|COLIRIO|SUSPENSAO|GOTAS|ELIXIR|SUPOSITORIO|DILUENTE/;
const MED_UNITS = new Set(['AMP', 'CMP', 'COMP', 'CP', 'CPR', 'CAP', 'FA', 'FAMP', 'DRG', 'SACHE', 'GTS', 'BOLSA', 'ENV', 'SUP']);
/** Regra: 1) memória por código; 2) coluna de tipo, se vier; 3) nome de material; 4) dose/concentração ou unidade de medicamento; 5) material. */
function guessMatMed(it) {
  const d = String(it.description || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase() + ' ';
  const t = String(it.type_hint || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  if (/^MED|MEDICAMENT|SOLUC/.test(t)) return 'Medicamentos';
  if (/^MAT|MATERIA/.test(t)) return 'Materiais';
  if (MAT_WORDS.test(d)) return 'Materiais';
  if (MED_WORDS.test(d) || MED_UNITS.has(String(it.unit_label || '').toUpperCase())) return 'Medicamentos';
  return 'Materiais';
}
const SUB = { Medicamentos: 'MEDICAMENTOS', Materiais: 'MATERIAL HOSPITALAR' };
/** Separa os itens dos grupos mistos em "<grupo> / MEDICAMENTOS" e "<grupo> / MATERIAL HOSPITALAR". memory(code) → tipo guardado ou null. */
function splitMatMed(items, memory) {
  let n = 0;
  for (const it of items) {
    if (!isMixedGroup(it.group)) continue;
    const t = memory(it.code) || guessMatMed(it);
    const head = 'MATERIAIS E MEDICAMENTOS';
    it.report_group = head; it.sub_group = SUB[t]; it.group = `${head} / ${SUB[t]}`; it.auto_type = t; n++;
  }
  return n;
}

module.exports = { isSPDataReport, parseSPDataRows, splitMatMed, guessMatMed, isMixedGroup, SUB };
