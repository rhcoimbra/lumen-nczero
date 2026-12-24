'use strict';
const XLSX = require('xlsx');
const { nowDb, typeGroups, PRODUCT_TYPES } = require('../util');
const { NC_CLOSED } = require('../domain');
const { ncScope } = require('../access');
const { buildTimelines, brDateTime } = require('../timeline');
const { auditorResolver, TYPE_KEY } = require('./auditoria');

/** Indicadores dinâmicos (1.8): cinco visões em quantidade e R$, com filtros cruzados. */
module.exports = function analyticsRoutes(app, { h, err, auth, settings: settingsFn }) {
  const { requirePerm } = auth;
  const PT = "COALESCE(NULLIF((SELECT g2.product_type FROM groups_catalog g2 WHERE g2.id=COALESCE(ai.group_id,n.group_id)),''),'Sem item')";
  const DIMS = {
    sector: { label: 'Setor responsável', expr: "CASE WHEN n.sector='' THEN 'Não informado' ELSE n.sector END" },
    reason: { label: 'Motivo', expr: "CASE WHEN n.reason='' THEN 'Não informado' ELSE n.reason END" },
    category: { label: 'Profissional que gerou a NC', expr: "CASE WHEN COALESCE(n.professional_category,'')='' THEN 'Não informada' ELSE n.professional_category END" },
    severity: { label: 'Gravidade', expr: "CASE WHEN COALESCE(n.severity,'')='' THEN 'Não informada' ELSE n.severity END" },
    ptype: { label: 'Tipo de produto', expr: PT },
    auditor: { label: 'Auditor (quem registrou)', expr: "COALESCE((SELECT u.full_name FROM users u WHERE u.id=n.created_by_id), NULLIF(n.created_by,''), 'Não informado')" },
  };
  const STATUS = {
    encaminhar: { label: 'A encaminhar', list: ['Aberta'] },
    correcao: { label: 'Em correção', list: ['Encaminhada', 'Em tratamento', 'Devolvida'] },
    validacao: { label: 'Aguardando validação', list: ['Aguardando reauditoria'] },
    solucionada: { label: 'Solucionada', list: ['Resolvida'] },
    glosada: { label: 'Glosada', list: ['Encerrada como glosa'] },
  };
  const statusLabel = (s) => (Object.values(STATUS).find((x) => x.list.includes(s)) || { label: s }).label;
  const FROM = "FROM nonconformities n JOIN accounts a ON a.id=n.account_id LEFT JOIN account_items ai ON ai.id=n.account_item_id WHERE a.deleted_at=''";
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  // As datas do banco estão em UTC; o dia do filtro é o dia de Brasília (UTC-3).
  const utcStart = (day, plusDays = 0) => new Date(Date.parse(day + 'T03:00:00Z') + plusDays * 86400000).toISOString().slice(0, 19).replace('T', ' ');

  /** Monta o WHERE com todos os filtros, menos o da dimensão `skip` (para o gráfico continuar mostrando as outras barras). */
  function where(q, skip) {
    const sql = [], params = [];
    // 2.3: gestor de área vê só os setores dele (e só NCs já encaminhadas).
    if (q.__user) { const sc = ncScope(q.__user, 'n'); if (sc.sql !== '1=1') { sql.push(sc.sql); params.push(...sc.params); } }
    if (isDate(q.from)) { sql.push('n.created_at>=?'); params.push(utcStart(q.from)); }
    if (isDate(q.to)) { sql.push('n.created_at<?'); params.push(utcStart(q.to, 1)); }
    if (q.insurer) { sql.push('a.insurer=?'); params.push(String(q.insurer)); }
    const at = TYPE_KEY[String(q.atype || '').toLowerCase()];
    if (at) {
      // 2.7.0: o tipo vem do cadastro do usuário (profissão); a NC é ligada ao usuário, não ao texto do nome.
      const who = auditorResolver(h);
      const rowsT = h.all('SELECT DISTINCT created_by_id,created_by FROM nonconformities').filter((r) => who(r).type === at);
      const ids = rowsT.filter((r) => r.created_by_id).map((r) => r.created_by_id);
      const nms = rowsT.filter((r) => !r.created_by_id).map((r) => r.created_by);
      sql.push(`(${[ids.length ? `n.created_by_id IN (${ids.map(() => '?').join(',')})` : '', nms.length ? `(n.created_by_id IS NULL AND n.created_by IN (${nms.map(() => '?').join(',')}))` : ''].filter(Boolean).join(' OR ') || '0=1'})`); params.push(...ids, ...nms);
    }
    if (STATUS[q.status]) { sql.push(`n.status IN (${STATUS[q.status].list.map(() => '?').join(',')})`); params.push(...STATUS[q.status].list); }
    for (const [k, dm] of Object.entries(DIMS)) {
      if (k === skip || !q[k]) continue;
      sql.push(`${dm.expr}=?`); params.push(String(q[k]));
    }
    return { sql: sql.length ? ' AND ' + sql.join(' AND ') : '', params };
  }

  function compute(q) {
    typeGroups(h);
    const w = where(q), now = nowDb();
    const closed = NC_CLOSED.map(() => '?').join(',');
    const k = h.get(`SELECT COUNT(*) qty,COALESCE(SUM(n.potential_value),0) value,
      COALESCE(SUM(CASE WHEN n.status NOT IN (${closed}) THEN 1 ELSE 0 END),0) open_qty,
      COALESCE(SUM(CASE WHEN n.status NOT IN (${closed}) THEN n.potential_value ELSE 0 END),0) open_value,
      COALESCE(SUM(CASE WHEN n.status='Resolvida' THEN 1 ELSE 0 END),0) solved_qty,
      COALESCE(SUM(CASE WHEN n.status='Resolvida' THEN n.potential_value ELSE 0 END),0) solved_value,
      COALESCE(SUM(CASE WHEN n.status='Encerrada como glosa' THEN 1 ELSE 0 END),0) glosa_qty,
      COALESCE(SUM(CASE WHEN n.status='Encerrada como glosa' THEN n.potential_value ELSE 0 END),0) glosa_value,
      COALESCE(SUM(CASE WHEN n.clock_phase='setor' AND n.due_at<>'' AND n.due_at<? THEN 1 ELSE 0 END),0) overdue
      ${FROM}${w.sql}`, ...NC_CLOSED, ...NC_CLOSED, now, ...w.params);
    const dims = {};
    for (const [key, dm] of Object.entries(DIMS)) {
      const wd = where(q, key);
      dims[key] = { label: dm.label, selected: q[key] ? String(q[key]) : '', rows: h.all(`SELECT ${dm.expr} label,COUNT(*) qty,COALESCE(SUM(n.potential_value),0) value ${FROM}${wd.sql} GROUP BY 1 ORDER BY qty DESC,value DESC`, ...wd.params) };
    }
    const order = (label) => { const i = PRODUCT_TYPES.indexOf(label); return i < 0 ? 99 : i; };
    dims.ptype.rows.sort((x, y) => order(x.label) - order(y.label));
    return { w, kpis: k, dims };
  }
  const listSql = (w) => `SELECT n.id,a.attendance,a.insurer,n.sector,n.reason,n.professional_category,n.professional_category_other,n.professional,n.severity,n.created_by,COALESCE((SELECT u.full_name FROM users u WHERE u.id=n.created_by_id),n.created_by) auditor_name,n.quantity,${PT} product_type,
    COALESCE(ai.description,'') item_description,n.status,n.potential_value,n.created_at,n.sent_at,n.responded_at,n.resolved_at ${FROM}${w.sql} ORDER BY n.id DESC`;

  app.get('/api/analytics', requirePerm('analytics.view'), (req, res) => {
    try {
      const { w, kpis, dims } = compute({ ...req.query, __user: req.user });
      const rows = h.all(listSql(w) + ' LIMIT 200', ...w.params).map((r) => ({ ...r, status_label: statusLabel(r.status) }));
      // 2.2: mesmo filtro no período anterior de mesmo tamanho (para "vs. período anterior").
      let prev = null;
      if (isDate(req.query.from) && isDate(req.query.to) && req.query.from <= req.query.to) {
        const f = Date.parse(req.query.from + 'T12:00:00Z'), t = Date.parse(req.query.to + 'T12:00:00Z'), len = Math.round((t - f) / 86400000) + 1;
        const day = (ms) => new Date(ms).toISOString().slice(0, 10);
        prev = { from: day(f - len * 86400000), to: day(f - 86400000) };
        prev.kpis = compute({ ...req.query, ...prev, __user: req.user }).kpis;
      }
      res.json({
        kpis, dims, rows, rows_total: kpis.qty, prev,
        insurers: (() => { const sc = ncScope(req.user, 'n'); return h.all(`SELECT DISTINCT a.insurer v FROM nonconformities n JOIN accounts a ON a.id=n.account_id WHERE a.deleted_at='' AND a.insurer<>'' AND ${sc.sql} ORDER BY 1`, ...sc.params).map((r) => r.v); })(),
        scoped: !req.user.permissions.includes('view.all'), sectors: req.user.permissions.includes('view.all') ? [] : req.user.sectors,
        statuses: Object.entries(STATUS).map(([key, s]) => ({ key, label: s.label })),
        // Nomes usados até a 1.7 (mantidos para compatibilidade).
        byArea: h.all(`SELECT COALESCE(NULLIF((SELECT lv.area FROM lookup_values lv WHERE lv.kind='sector' AND lv.value=n.sector),''),'Não classificado') label,COUNT(*) qty,COALESCE(SUM(n.potential_value),0) value ${FROM}${w.sql} GROUP BY 1 ORDER BY qty DESC`, ...w.params),
        bySector: dims.sector.rows, byReason: dims.reason.rows, bySeverity: dims.severity.rows, byCategory: dims.category.rows, byType: dims.ptype.rows,
      });
    } catch (e) { err(res, 500, e.message); }
  });

  /** Excel do que está filtrado: uma aba com as NCs e uma aba de resumo por visão. */
  app.get('/api/analytics/export', requirePerm('analytics.view'), (req, res) => {
    try {
      const { w, kpis, dims } = compute({ ...req.query, __user: req.user });
      const br = (s) => { const d = new Date(Date.parse(String(s).replace(' ', 'T') + 'Z') - 3 * 3600000); return isNaN(d) ? '' : d.toISOString().slice(0, 16).replace('T', ' '); };
      const rawRows = h.all(listSql(w), ...w.params);
      const cfg = settingsFn();
      const tl = buildTimelines(h, rawRows, cfg);
      const slaMin = Number(cfg.sla_hours || 24) * 60;
      const ncs = rawRows.map((r) => ({
        NC: r.id, 'Registrada por': r.auditor_name || r.created_by || '', Atendimento: r.attendance, 'Convênio': r.insurer, 'Setor responsável': r.sector, Motivo: r.reason,
        'Profissional que gerou': r.professional_category === 'Outro' && r.professional_category_other ? `Outro: ${r.professional_category_other}` : (r.professional_category || ''),
        'Nome do profissional': r.professional || '', Gravidade: r.severity || '', 'Tipo de produto': r.product_type, Item: r.item_description,
        'Situação': statusLabel(r.status), 'Valor (R$)': Number(r.potential_value || 0),
        'Data da Auditoria': br(r.created_at),
        'Data do Encaminhamento': brDateTime(tl.get(r.id).first_sent_at),
        'Data da correção': brDateTime(tl.get(r.id).last_response_at),
        'Data da validação ou devolução': brDateTime(tl.get(r.id).last_validation_at),
        'Data da conclusão': brDateTime(tl.get(r.id).closed_at),
        'Devoluções ao setor': tl.get(r.id).returns,
        'Tempo do setor (h)': tl.get(r.id).responded || tl.get(r.id).closed_at ? Math.round((tl.get(r.id).setor_min / 60) * 10) / 10 : (tl.get(r.id).in_setor ? Math.round((((tl.get(r.id).setor_open_min || 0) + tl.get(r.id).setor_min) / 60) * 10) / 10 : ''),
        'Prazo do setor': !tl.get(r.id).first_sent_at ? 'Não encaminhada' : (tl.get(r.id).setor_min + (tl.get(r.id).setor_open_min || 0)) > slaMin ? 'Fora do prazo' : (tl.get(r.id).in_setor ? 'Em andamento' : 'Dentro do prazo'),
      }));
      const summary = [];
      for (const dm of Object.values(dims)) for (const r of dm.rows) summary.push({ 'Visão': dm.label, Item: r.label, Quantidade: r.qty, 'Valor (R$)': Number(r.value || 0) });
      const filters = [['Filtro', 'Valor'], ['Período', `${req.query.from || 'início'} a ${req.query.to || 'hoje'}`], ['Convênio', req.query.insurer || 'Todos'], ['Situação', STATUS[req.query.status]?.label || 'Todas'], ['Auditores (profissão)', TYPE_KEY[String(req.query.atype || '').toLowerCase()] || 'Todos'],
        ...Object.entries(DIMS).map(([k, dm]) => [dm.label, req.query[k] || 'Todos']), ['NCs', kpis.qty], ['Valor (R$)', Number(kpis.value || 0)]];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ncs.length ? ncs : [{ NC: 'Nenhuma NC nos filtros' }]), 'NCs');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), 'Resumo');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(filters), 'Filtros');
      res.json({ filename: `indicadores_${nowDb().slice(0, 10)}.xlsx`, base64: XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }), rows: ncs.length });
    } catch (e) { err(res, 500, e.message); }
  });
};
