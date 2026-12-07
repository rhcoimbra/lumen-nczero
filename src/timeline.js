'use strict';
// 2.5: linha do tempo de cada NC (auditoria → encaminhamento → correção → validação → conclusão), lida do histórico.
const { fromDbString, businessMinutesBetween, slaMinutes } = require('./util');

const A_SENT = 'Encaminhada ao setor';
const A_RESP = 'Setor informou regularização';
const A_OK = 'Validada pela auditoria (solucionada)';
const A_BACK = 'Auditoria devolveu ao setor; prazo retomado';
const A_GLOSA = 'Auditor classificou como glosa (perda definitiva)';

/**
 * Para cada NC devolve as datas e os tempos por etapa.
 * Prazos: o do SETOR usa o modo configurado (24 h de relógio sem dias sem expediente); as demais etapas contam só dentro do expediente.
 * rows: linhas de nonconformities (id, created_at, sent_at, responded_at, resolved_at, status, ...).
 */
function buildTimelines(h, rows, cfg) {
  const out = new Map();
  if (!rows.length) return out;
  const ids = rows.map((r) => r.id);
  const events = new Map();
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    for (const e of h.all(`SELECT entity_id,action,created_at FROM audit_events WHERE entity_type='nc' AND entity_id IN (${part.map(() => '?').join(',')}) ORDER BY id`, ...part)) {
      if (!events.has(e.entity_id)) events.set(e.entity_id, []);
      events.get(e.entity_id).push(e);
    }
  }
  for (const n of rows) {
    const t = { audit_at: n.created_at, first_sent_at: '', last_response_at: '', last_validation_at: '', last_back_at: '', validated_at: '', closed_at: '', returns: 0, setor_min: 0, v_cycles: [], a_min: null, c_min: null };
    let setorStart = null, audStart = null;
    for (const e of events.get(n.id) || []) {
      const at = fromDbString(e.created_at);
      if (e.action === A_SENT) {
        if (!t.first_sent_at) t.first_sent_at = e.created_at;
        setorStart = at;
      } else if (e.action === A_BACK) {
        t.returns++; t.last_back_at = e.created_at;
        if (audStart) { t.v_cycles.push(businessMinutesBetween(audStart, at, cfg)); audStart = null; }
        setorStart = at;
      } else if (e.action === A_RESP) {
        t.last_response_at = e.created_at;
        if (setorStart) { t.setor_min += slaMinutes(setorStart, at, cfg); setorStart = null; }
        audStart = at;
      } else if (e.action === A_OK) {
        t.validated_at = e.created_at;
        if (audStart) { t.v_cycles.push(businessMinutesBetween(audStart, at, cfg)); audStart = null; }
      } else if (e.action === A_GLOSA) {
        t.closed_at = e.created_at;
        if (setorStart) { t.setor_min += slaMinutes(setorStart, at, cfg); setorStart = null; }
      }
    }
    // Registros antigos sem histórico: usa as colunas da própria NC.
    if (!t.first_sent_at && n.sent_at) t.first_sent_at = n.sent_at;
    if (!t.last_response_at && n.responded_at) t.last_response_at = n.responded_at;
    if (n.status === 'Resolvida') { t.closed_at = n.resolved_at || t.validated_at || t.closed_at; if (!t.validated_at) t.validated_at = t.closed_at; }
    else if (n.status === 'Encerrada como glosa' && !t.closed_at) t.closed_at = n.resolved_at || '';
    t.last_validation_at = [t.validated_at, t.last_back_at].filter(Boolean).sort().pop() || '';
    // Setor ainda com a NC: soma o trecho em andamento.
    if (setorStart && !t.closed_at) t.setor_open_min = slaMinutes(setorStart, new Date(), cfg);
    t.in_setor = !!setorStart && !t.closed_at;
    if (t.first_sent_at) t.a_min = businessMinutesBetween(fromDbString(t.audit_at), fromDbString(t.first_sent_at), cfg);
    if (t.validated_at && t.closed_at) t.c_min = businessMinutesBetween(fromDbString(t.validated_at), fromDbString(t.closed_at), cfg);
    t.responded = !!t.last_response_at;
    out.set(n.id, t);
  }
  return out;
}

/** AAAA-MM-DD HH:MM no horário de Brasília (UTC-3) a partir da data do banco (UTC). */
function brDateTime(s) {
  if (!s) return '';
  const d = new Date(Date.parse(String(s).replace(' ', 'T') + 'Z') - 3 * 3600000);
  return isNaN(d) ? '' : d.toISOString().slice(0, 16).replace('T', ' ');
}
const median = (arr) => { if (!arr.length) return 0; const a = [...arr].sort((x, y) => x - y), m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const percentile = (arr, p) => { if (!arr.length) return 0; const a = [...arr].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))]; };

module.exports = { buildTimelines, brDateTime, median, percentile };
