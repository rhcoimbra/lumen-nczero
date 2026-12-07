'use strict';
// 2.5: Indicadores de Eficiência (tempo), relatório mensal de NCs, apresentação semanal e cadastro de feriados.
const XLSX = require('xlsx');
const { nowDb, holidaysOfYear } = require('../util');
const { canAll } = require('../access');
const { buildTimelines, brDateTime, median, percentile } = require('../timeline');

const CLOSED = ['Resolvida', 'Encerrada como glosa'];
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
// Datas do banco estão em UTC; o dia do filtro é o dia de Brasília (UTC-3).
const utcStart = (day, plusDays = 0) => new Date(Date.parse(day + 'T03:00:00Z') + plusDays * 86400000).toISOString().slice(0, 19).replace('T', ' ');
const brToday = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const bucketOf = (st) => (st === 'Resolvida' ? 'resolved' : st === 'Encerrada como glosa' ? 'glosa' : 'pending');
const r2 = (v) => Math.round(Number(v || 0) * 100) / 100;
const pct1 = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : 0);
const CAT_ORDER = ['Médico', 'Enfermagem', 'Fisioterapia', 'Nutrição', 'Fonoaudiologia', 'Psicologia', 'Farmácia'];

module.exports = function gestaoRoutes(app, { h, d, err, settings, saveUpload, auth }) {
  const { requirePerm } = auth;

  /** Escopo de leitura: gestão vê tudo; setor vê os seus setores; coordenação de categoria vê a categoria inteira. */
  function scopeOf(u, alias = 'n') {
    if (canAll(u)) return { sql: '1=1', params: [], scoped: false };
    const s = u?.sectors || [], c = u?.categories || [];
    const parts = [], params = [];
    if (s.length) { parts.push(`${alias}.sector IN (${s.map(() => '?').join(',')})`); params.push(...s); }
    if (c.length) { parts.push(`${alias}.professional_category IN (${c.map(() => '?').join(',')})`); params.push(...c); }
    if (!parts.length) return { sql: '1=0', params: [], scoped: true };
    return { sql: `${alias}.status<>'Aberta' AND (${parts.join(' OR ')})`, params, scoped: true };
  }
  const FROM = "FROM nonconformities n JOIN accounts a ON a.id=n.account_id LEFT JOIN account_items ai ON ai.id=n.account_item_id WHERE a.deleted_at=''";
  const COLS = "n.id,n.account_id,n.sector,n.reason,n.professional_category cat,n.status,n.potential_value value,n.created_at,n.sent_at,n.responded_at,n.resolved_at,n.due_at,n.clock_phase,n.created_by,a.insurer,COALESCE(NULLIF(ai.description,''),'Sem item') item";
  function fetchNcs(user, { from, to, extra = '', params = [] } = {}) {
    const sc = scopeOf(user);
    const sql = [sc.sql], p = [...sc.params];
    if (isDate(from)) { sql.push('n.created_at>=?'); p.push(utcStart(from)); }
    if (isDate(to)) { sql.push('n.created_at<?'); p.push(utcStart(to, 1)); }
    if (extra) { sql.push(extra); p.push(...params); }
    return { rows: h.all(`SELECT ${COLS} ${FROM} AND ${sql.join(' AND ')} ORDER BY n.id`, ...p), scoped: sc.scoped };
  }
  const catLabel = (c) => (c && c !== 'Outro' ? c : 'Outras / sem categoria');
  const sectorLabel = (s) => s || 'Não informado';

  // ---------------- Feriados ----------------
  app.get('/api/holidays', (req, res) => res.json({ holidays: h.all('SELECT * FROM holidays ORDER BY day') }));
  const holidayLog = (action, details, user) => d.log('settings', 0, action, details);
  app.post('/api/holidays', requirePerm('settings.manage'), (req, res) => {
    const b = req.body || {};
    if (!isDate(b.day)) return err(res, 400, 'Informe a data do feriado.');
    const name = String(b.name || '').trim().slice(0, 80);
    if (!name) return err(res, 400, 'Informe o nome do feriado.');
    if (h.get('SELECT day FROM holidays WHERE day=?', b.day)) return err(res, 409, 'Já existe um feriado nesta data.');
    h.run('INSERT INTO holidays(day,name,scope,active) VALUES(?,?,?,1)', b.day, name, String(b.scope || 'Outro').slice(0, 30));
    holidayLog('Feriado cadastrado', `${b.day} · ${name}`);
    res.json({ ok: true });
  });
  app.put('/api/holidays/:day', requirePerm('settings.manage'), (req, res) => {
    const row = h.get('SELECT * FROM holidays WHERE day=?', req.params.day);
    if (!row) return err(res, 404, 'Feriado não encontrado.');
    const active = req.body?.active === undefined ? row.active : (req.body.active ? 1 : 0);
    const name = req.body?.name === undefined ? row.name : String(req.body.name).trim().slice(0, 80) || row.name;
    h.run('UPDATE holidays SET active=?,name=? WHERE day=?', active, name, row.day);
    holidayLog(active ? 'Feriado ativado' : 'Feriado desativado', `${row.day} · ${name}`);
    res.json({ ok: true });
  });
  app.delete('/api/holidays/:day', requirePerm('settings.manage'), (req, res) => {
    const row = h.get('SELECT * FROM holidays WHERE day=?', req.params.day);
    if (!row) return err(res, 404, 'Feriado não encontrado.');
    h.run('DELETE FROM holidays WHERE day=?', row.day);
    holidayLog('Feriado removido', `${row.day} · ${row.name}`);
    res.json({ ok: true });
  });
  /** Carrega os feriados de um ano (nacionais, Maranhão e São Luís; Carnaval e Corpus Christi entram desativados). */
  app.post('/api/holidays/load-year', requirePerm('settings.manage'), (req, res) => {
    const year = Number(req.body?.year);
    if (!(year >= 2020 && year <= 2100)) return err(res, 400, 'Informe um ano entre 2020 e 2100.');
    let n = 0;
    for (const [day, name, scope, active] of holidaysOfYear(year)) n += Number(h.run('INSERT OR IGNORE INTO holidays(day,name,scope,active) VALUES(?,?,?,?)', day, name, scope, active).changes || 0);
    holidayLog('Feriados do ano carregados', `${year}: ${n} novo(s)`);
    res.json({ ok: true, added: n });
  });

  // ---------------- Logomarca dos relatórios ----------------
  app.post('/api/settings/logo', requirePerm('settings.manage'), (req, res) => {
    try {
      const b = req.body || {};
      if (!/\.(png|jpe?g)$/i.test(String(b.name || ''))) return err(res, 400, 'Envie a logomarca em PNG ou JPG.');
      const file = saveUpload(b.file_base64, b.name, 'logo');
      h.run("INSERT INTO app_settings(key,value) VALUES('logo_file',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", file);
      holidayLog('Logomarca dos relatórios atualizada', file);
      res.json({ ok: true, logo_file: file });
    } catch (e) { err(res, 400, e.message); }
  });
  app.delete('/api/settings/logo', requirePerm('settings.manage'), (req, res) => {
    h.run("DELETE FROM app_settings WHERE key='logo_file'");
    res.json({ ok: true });
  });

  // ---------------- Indicadores de Eficiência ----------------
  const effQuery = (req) => {
    const q = req.query || {};
    const extra = [], params = [];
    if (q.sector) { extra.push('n.sector=?'); params.push(String(q.sector)); }
    if (q.insurer) { extra.push('a.insurer=?'); params.push(String(q.insurer)); }
    if (q.auditor) { extra.push('n.created_by=?'); params.push(String(q.auditor)); }
    return { from: q.from, to: q.to, extra: extra.join(' AND '), params };
  };
  function efficiency(req) {
    const cfg = settings();
    const slaMin = Number(cfg.sla_hours || 24) * 60, valMin = Number(cfg.validation_hours || 4) * 60;
    const { rows, scoped } = fetchNcs(req.user, effQuery(req));
    const tl = buildTimelines(h, rows, cfg);
    const nowS = nowDb();
    const stat = (arr, target) => ({ n: arr.length, avg: arr.length ? Math.round(arr.reduce((s, v) => s + v, 0) / arr.length) : 0, median: Math.round(median(arr)), p90: Math.round(percentile(arr, 90)), within: arr.filter((v) => v <= target).length, within_pct: pct1(arr.filter((v) => v <= target).length, arr.length), target });
    const sectorTimes = [], aTimes = [], vTimes = [], cTimes = [], totalTimes = [];
    const bySector = new Map(), byMonth = new Map();
    let returned = 0, sent = 0, openSetor = 0, overdueOpen = 0;
    const overdueList = [];
    for (const n of rows) {
      const t = tl.get(n.id);
      const sec = sectorLabel(n.sector);
      const row = bySector.get(sec) || { label: sec, qty: 0, sent: 0, answered: 0, within: 0, minutes: [], open: 0, overdue: 0, returns: 0 };
      bySector.set(sec, row);
      row.qty++;
      if (t.first_sent_at) { sent++; row.sent++; }
      if (t.returns) { returned++; row.returns++; }
      if (t.a_min != null) aTimes.push(t.a_min);
      for (const c of t.v_cycles) vTimes.push(c);
      if (t.c_min != null) cTimes.push(t.c_min);
      const answeredNow = t.responded || CLOSED.includes(n.status);
      if (t.first_sent_at && answeredNow && !t.in_setor) {
        const total = t.setor_min;
        sectorTimes.push(total); row.answered++; row.minutes.push(total);
        const ok = total <= slaMin; if (ok) row.within++;
        const mk = n.created_at.slice(0, 7), mrow = byMonth.get(mk) || { month: mk, answered: 0, within: 0 };
        mrow.answered++; if (ok) mrow.within++; byMonth.set(mk, mrow);
      }
      if (t.in_setor) {
        openSetor++; row.open++;
        if (n.due_at && n.due_at < nowS) {
          overdueOpen++; row.overdue++;
          overdueList.push({ id: n.id, sector: sec, reason: n.reason, due_at: n.due_at, late_minutes: Math.max(0, Math.round((Date.parse(nowS.replace(' ', 'T') + 'Z') - Date.parse(n.due_at.replace(' ', 'T') + 'Z')) / 60000)), value: r2(n.value) });
        }
      }
      if (t.closed_at && t.audit_at) totalTimes.push(Math.round((Date.parse(t.closed_at.replace(' ', 'T') + 'Z') - Date.parse(t.audit_at.replace(' ', 'T') + 'Z')) / 60000));
    }
    overdueList.sort((a, b) => b.late_minutes - a.late_minutes);
    const money = canAllMoney(req.user);
    return {
      scoped, sector_hours: Number(cfg.sla_hours || 24), stage_hours: Number(cfg.validation_hours || 4), sla_mode: cfg.sla_mode || 'relogio',
      work: { days: cfg.workdays, start: cfg.work_start, end: cfg.work_end },
      kpis: { qty: rows.length, sent, returned, returned_pct: pct1(returned, sent), open_setor: openSetor, overdue_open: overdueOpen, closed: rows.filter((n) => CLOSED.includes(n.status)).length },
      setor: stat(sectorTimes, slaMin),
      stages: [
        { key: 'A', label: 'Auditoria → Encaminhamento', ...stat(aTimes, valMin) },
        { key: 'S', label: 'Encaminhamento → Correção (setor)', ...stat(sectorTimes, slaMin) },
        { key: 'V', label: 'Correção → Validação ou devolução', ...stat(vTimes, valMin) },
        { key: 'C', label: 'Validação → Conclusão', ...stat(cTimes, valMin) },
      ],
      total: { n: totalTimes.length, avg: totalTimes.length ? Math.round(totalTimes.reduce((s, v) => s + v, 0) / totalTimes.length) : 0, median: Math.round(median(totalTimes)) },
      by_sector: [...bySector.values()].map((r) => ({ label: r.label, qty: r.qty, sent: r.sent, answered: r.answered, within: r.within, within_pct: pct1(r.within, r.answered), avg_min: r.minutes.length ? Math.round(r.minutes.reduce((s, v) => s + v, 0) / r.minutes.length) : 0, open: r.open, overdue: r.overdue, returns: r.returns })).sort((a, b) => b.overdue - a.overdue || b.qty - a.qty),
      by_month: [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)).map((m) => ({ ...m, within_pct: pct1(m.within, m.answered) })),
      overdue: overdueList.slice(0, 15).map((o) => (money ? o : { ...o, value: null })),
      sectors: [...new Set(rows.map((n) => sectorLabel(n.sector)))].sort(),
      insurers: [...new Set(rows.map((n) => n.insurer).filter(Boolean))].sort(),
      auditors: [...new Set(rows.map((n) => n.created_by).filter(Boolean))].sort(),
      _rows: rows, _tl: tl,
    };
  }
  const canAllMoney = (u) => !!u && u.permissions.includes('analytics.view');
  app.get('/api/efficiency', requirePerm('analytics.view'), (req, res) => {
    try { const { _rows, _tl, ...out } = efficiency(req); res.json(out); } catch (e) { err(res, 500, e.message); }
  });
  app.get('/api/efficiency/export', requirePerm('analytics.view'), (req, res) => {
    try {
      const r = efficiency(req), cfg = settings(), slaMin = Number(cfg.sla_hours || 24) * 60;
      const hours = (m) => (m == null ? '' : Math.round((m / 60) * 10) / 10);
      const ncs = r._rows.map((n) => {
        const t = r._tl.get(n.id), setorTotal = t.setor_min + (t.setor_open_min || 0);
        return {
          NC: n.id, 'Setor responsável': sectorLabel(n.sector), Motivo: n.reason, 'Convênio': n.insurer || '', Auditor: n.created_by || '', 'Situação': n.status,
          'Data da Auditoria': brDateTime(t.audit_at), 'Data do Encaminhamento': brDateTime(t.first_sent_at), 'Data da correção': brDateTime(t.last_response_at),
          'Data da validação ou devolução': brDateTime(t.last_validation_at), 'Data da conclusão': brDateTime(t.closed_at), 'Devoluções ao setor': t.returns,
          'Auditoria → Encaminhamento (h úteis)': hours(t.a_min), 'Tempo do setor (h)': t.first_sent_at ? hours(setorTotal) : '',
          'Prazo do setor': !t.first_sent_at ? 'Não encaminhada' : setorTotal > slaMin ? 'Fora do prazo' : t.in_setor ? 'Em andamento' : 'Dentro do prazo',
          'Validação → Conclusão (h úteis)': hours(t.c_min),
        };
      });
      const sumRows = [['Indicador', 'Valor'], ['NCs no filtro', r.kpis.qty], ['Encaminhadas', r.kpis.sent], ['Setor respondeu no prazo (%)', r.setor.within_pct], ['Tempo médio do setor (h)', hours(r.setor.avg)], ['Em aberto com o setor', r.kpis.open_setor], ['Em aberto vencidas', r.kpis.overdue_open], ['Devolvidas ao setor (%)', r.kpis.returned_pct]];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ncs.length ? ncs : [{ NC: 'Nenhuma NC nos filtros' }]), 'NCs e tempos');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(r.by_sector.map((s) => ({ Setor: s.label, NCs: s.qty, Respondidas: s.answered, 'No prazo (%)': s.within_pct, 'Tempo médio (h)': hours(s.avg_min), 'Em aberto': s.open, 'Vencidas': s.overdue, Devolvidas: s.returns }))), 'Por setor');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sumRows), 'Resumo');
      res.json({ filename: `indicadores_de_eficiencia_${nowDb().slice(0, 10)}.xlsx`, base64: XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }), rows: ncs.length });
    } catch (e) { err(res, 500, e.message); }
  });

  // ---------------- Relatório mensal de NCs ----------------
  function aggregate(rows) {
    const t = { qty: rows.length, value: 0, resolved: 0, glosa: 0, pending: 0 };
    for (const n of rows) { t.value += n.value; t[bucketOf(n.status)] += n.value; }
    return t;
  }
  /** Ranking por rótulo: quantidade, valor e divisão em resolvida/glosa/pendente. */
  function rank(rows, keyFn, { by = 'value', limit = 10 } = {}) {
    const m = new Map();
    for (const n of rows) {
      const k = keyFn(n), r = m.get(k) || { label: k, qty: 0, value: 0, resolved: 0, glosa: 0, pending: 0 };
      r.qty++; r.value += n.value; r[bucketOf(n.status)] += n.value; m.set(k, r);
    }
    const all = [...m.values()].sort((a, b) => (by === 'qty' ? b.qty - a.qty || b.value - a.value : b.value - a.value || b.qty - a.qty));
    return all.slice(0, limit);
  }
  /** Tabela cruzada (linhas × colunas) para o valor ou a quantidade. */
  function cross(rows, rowKey, colKey, rowLabels, colLabels, metric) {
    const cell = new Map();
    for (const n of rows) {
      const rk = rowKey(n), ck = colKey(n);
      if (!rowLabels.includes(rk)) continue;
      const k = rk + '\u0001' + ck;
      cell.set(k, (cell.get(k) || 0) + (metric === 'qty' ? 1 : n.value));
    }
    const colTotals = Object.fromEntries(colLabels.map((c) => [c, 0]));
    const out = rowLabels.map((rl) => {
      const cells = {}; let total = 0;
      for (const c of colLabels) { const v = cell.get(rl + '\u0001' + c) || 0; cells[c] = metric === 'qty' ? v : r2(v); total += v; colTotals[c] += v; }
      return { label: rl, cells, total: metric === 'qty' ? total : r2(total) };
    });
    return { cols: colLabels, rows: out, col_totals: Object.fromEntries(Object.entries(colTotals).map(([k, v]) => [k, metric === 'qty' ? v : r2(v)])) };
  }
  const finishRank = (list, total) => { let cum = 0; return list.map((r) => { cum += r.value; return { ...r, value: r2(r.value), resolved: r2(r.resolved), glosa: r2(r.glosa), pending: r2(r.pending), pct: pct1(r.value, total), avg: r.qty ? r2(r.value / r.qty) : 0, cum_pct: pct1(cum, total) }; }); };
  const finishRankQty = (list, totalQty) => { let cum = 0; return list.map((r) => { cum += r.qty; return { ...r, value: r2(r.value), resolved: r2(r.resolved), glosa: r2(r.glosa), pending: r2(r.pending), pct: pct1(r.qty, totalQty), cum_pct: pct1(cum, totalQty) }; }); };

  function monthly(req) {
    const q = req.query || {};
    const from = isDate(q.from) ? q.from : brToday().slice(0, 8) + '01', to = isDate(q.to) ? q.to : brToday();
    const metric = q.metric === 'qty' ? 'qty' : 'value';
    const { rows, scoped } = fetchNcs(req.user, { from, to });
    const total = aggregate(rows);
    const catOf = (n) => catLabel(n.cat), secOf = (n) => sectorLabel(n.sector);
    const cats = (() => { const m = new Map(); for (const n of rows) m.set(catOf(n), (m.get(catOf(n)) || 0) + n.value); const present = [...m.keys()]; return [...CAT_ORDER.filter((c) => present.includes(c)), ...present.filter((c) => !CAT_ORDER.includes(c)).sort()]; })();
    const fin = (list) => (metric === 'qty' ? finishRankQty(list, rows.length) : finishRank(list, total.value));
    const reasons = fin(rank(rows, (n) => n.reason || 'Não informado', { by: metric, limit: 10 }));
    const reasonLabels = reasons.map((r) => r.label);
    const reasonSet = rows.filter((n) => reasonLabels.includes(n.reason || 'Não informado'));
    const sectorsRank = rank(reasonSet, secOf, { by: metric, limit: 40 }).map((r) => r.label);
    const items = fin(rank(rows, (n) => n.item, { by: metric, limit: 10 }));
    const itemLabels = items.map((r) => r.label);
    const itemSet = rows.filter((n) => itemLabels.includes(n.item));
    const itemSectors = rank(itemSet, secOf, { by: metric, limit: 40 }).map((r) => r.label);
    const repeat = finishRankQty(rank(rows, (n) => n.item, { by: 'qty', limit: 15 }), rows.length);
    const repeatLabels = repeat.map((r) => r.label);
    const out = {
      from, to, metric, scoped, totals: { ...total, value: r2(total.value), resolved: r2(total.resolved), glosa: r2(total.glosa), pending: r2(total.pending) },
      categories: cats,
      reasons, reason_cat: cross(rows, (n) => n.reason || 'Não informado', catOf, reasonLabels, cats, metric),
      reason_sector: cross(reasonSet, secOf, (n) => n.reason || 'Não informado', sectorsRank, reasonLabels, metric),
      items, item_cat: cross(rows, (n) => n.item, catOf, itemLabels, cats, metric),
      item_sector: cross(itemSet, secOf, (n) => n.item, itemSectors, itemLabels, metric),
      repeat, repeat_cat: cross(rows, (n) => n.item, catOf, repeatLabels, cats, 'qty'),
      benchmark: null,
    };
    // Setor e coordenação de categoria: comparação anônima com a média do hospital (sem nome nem valor de outros setores).
    if (scoped) {
      const all = fetchNcs({ permissions: ['view.all'], sectors: [], categories: [] }, { from, to }).rows.filter((n) => n.status !== 'Aberta'); // rascunhos ainda não encaminhados ficam fora da comparação
      const bySec = new Map();
      for (const n of all) { const k = secOf(n), r = bySec.get(k) || { qty: 0, value: 0 }; r.qty++; r.value += n.value; bySec.set(k, r); }
      const secList = [...bySec.entries()], hospValue = all.reduce((s, n) => s + n.value, 0);
      const own = { qty: rows.length, value: total.value };
      const own_sectors = req.user.sectors || [];
      const ownVals = own_sectors.map((s) => bySec.get(s)?.value || 0);
      const rankPos = own_sectors.length ? 1 + secList.filter(([, v]) => v.value > Math.max(0, ...ownVals)).length : null;
      const avgValue = secList.length ? hospValue / secList.length : 0, avgQty = secList.length ? all.length / secList.length : 0;
      out.benchmark = {
        sectors_with_ncs: secList.length, hospital_avg_value: r2(avgValue), hospital_avg_qty: Math.round(avgQty * 10) / 10, hospital_total_value: r2(hospValue), hospital_qty: all.length,
        own_value: r2(own.value), own_qty: own.qty, own_share_pct: pct1(own.value, hospValue), vs_avg_pct: avgValue ? Math.round((100 * ((own_sectors.length ? own.value / own_sectors.length : own.value) - avgValue)) / avgValue) : 0,
        rank: rankPos, of: secList.length, own_sectors, own_categories: req.user.categories || [],
      };
    }
    return out;
  }
  app.get('/api/reports/nc-monthly', requirePerm('reports.nc'), (req, res) => { try { res.json(monthly(req)); } catch (e) { err(res, 500, e.message); } });
  app.get('/api/reports/nc-monthly/export', requirePerm('reports.nc'), (req, res) => {
    try {
      const m = monthly(req);
      const wb = XLSX.utils.book_new();
      const add = (name, aoa) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name.slice(0, 31));
      add('Resumo', [['Período', `${m.from} a ${m.to}`], ['NCs', m.totals.qty], ['Valor total (R$)', m.totals.value], ['Resolvida (R$)', m.totals.resolved], ['Glosa (R$)', m.totals.glosa], ['Pendente (R$)', m.totals.pending]]);
      const rk = (list, q) => [['Posição', q ? 'Item' : 'Item', 'Qtd de NCs', 'Valor total (R$)', '% do total', 'Resolvida (R$)', 'Glosa (R$)', 'Pendente (R$)', 'Valor médio (R$)', '% acumulado'], ...list.map((r, i) => [i + 1, r.label, r.qty, r.value, r.pct, r.resolved, r.glosa, r.pending, r.avg ?? (r.qty ? r2(r.value / r.qty) : 0), r.cum_pct])];
      add('1 NCs de maior impacto', rk(m.reasons));
      const mx = (c) => [['', ...c.cols, 'Total'], ...c.rows.map((r) => [r.label, ...c.cols.map((k) => r.cells[k]), r.total]), ['Total', ...c.cols.map((k) => c.col_totals[k]), c.rows.reduce((s, r) => s + r.total, 0)]];
      add('2 NC x categoria', mx(m.reason_cat)); add('3 NC x setor', mx(m.reason_sector));
      add('4 Itens de maior impacto', rk(m.items)); add('5 Itens x categoria', mx(m.item_cat)); add('6 Itens x setor', mx(m.item_sector));
      add('7 Itens que mais se repetem', rk(m.repeat)); add('8 Repetição x categoria', mx(m.repeat_cat));
      res.json({ filename: `relatorio_mensal_ncs_${m.from}_a_${m.to}.xlsx`, base64: XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) });
    } catch (e) { err(res, 500, e.message); }
  });

  // ---------------- Apresentação semanal (somente gestão) ----------------
  const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const monthKey = (day) => day.slice(0, 7);
  const prevMonth = (mk) => { const [y, m] = mk.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
  const monthRange = (mk) => { const [y, m] = mk.split('-').map(Number); const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); return { from: `${mk}-01`, to: `${mk}-${String(last).padStart(2, '0')}` }; };
  function weekly(req) {
    const q = req.query || {};
    const today = brToday();
    const dow = new Date(Date.parse(today + 'T12:00:00Z')).getUTCDay() || 7;
    const from = isDate(q.from) ? q.from : addDays(today, -(dow - 1)), to = isDate(q.to) ? q.to : today;
    const all = { permissions: ['view.all'], sectors: [], categories: [] };
    const cur = monthKey(to), prev = prevMonth(cur), prev2 = prevMonth(prev);
    const week = fetchNcs(all, { from, to }).rows;
    const wk = aggregate(week);
    const curRows = fetchNcs(all, { from: `${cur}-01`, to }).rows;
    const prevRows = fetchNcs(all, monthRange(prev)).rows, prev2Rows = fetchNcs(all, monthRange(prev2)).rows;
    const bySec = (rows) => { const m = new Map(); for (const n of rows) m.set(sectorLabel(n.sector), (m.get(sectorLabel(n.sector)) || 0) + n.value); return m; };
    const list = (m) => [...m.entries()].map(([label, value]) => ({ label, value: r2(value) })).sort((a, b) => b.value - a.value);
    const sPrev = bySec(prevRows), sPrev2 = bySec(prev2Rows);
    const perf = [...new Set([...sPrev.keys(), ...sPrev2.keys()])].map((label) => { const a = sPrev2.get(label) || 0, b = sPrev.get(label) || 0; return { label, before: r2(a), after: r2(b), delta: r2(b - a) }; });
    // Série mensal por ano (todos os anos com NCs, mais o ano anterior ao atual).
    const yearsRow = h.all("SELECT substr(n.created_at,1,7) ym, COALESCE(SUM(n.potential_value),0) v, COUNT(*) c FROM nonconformities n JOIN accounts a ON a.id=n.account_id WHERE a.deleted_at='' GROUP BY 1");
    const curYear = Number(to.slice(0, 4)), years = [...new Set([curYear - 1, curYear, ...yearsRow.map((r) => Number(r.ym.slice(0, 4)))])].filter((y) => y >= curYear - 3).sort();
    const series = years.map((y) => {
      const vals = Array.from({ length: 12 }, (_, i) => { const r = yearsRow.find((x) => x.ym === `${y}-${String(i + 1).padStart(2, '0')}`); return r ? r2(r.v) : null; });
      return { year: y, months: vals, total: r2(vals.reduce((s, v) => s + (v || 0), 0)), has_data: vals.some((v) => v != null) };
    });
    // Pendências de resolução: NCs ainda abertas do mês corrente (e o que sobra de meses anteriores).
    const open = (rows) => rows.filter((n) => !CLOSED.includes(n.status));
    const openCur = open(curRows);
    const openBefore = h.get(`SELECT COALESCE(SUM(n.potential_value),0) v, COUNT(*) c FROM nonconformities n JOIN accounts a ON a.id=n.account_id WHERE a.deleted_at='' AND n.status NOT IN ('Resolvida','Encerrada como glosa') AND n.created_at<?`, utcStart(`${cur}-01`));
    const catList = (rows) => { const m = new Map(); for (const n of rows) m.set(catLabel(n.cat), (m.get(catLabel(n.cat)) || 0) + n.value); return [...m.entries()].map(([label, value]) => ({ label, value: r2(value) })).sort((a, b) => b.value - a.value); };
    const reasonList = (rows) => { const m = new Map(); for (const n of rows) m.set(n.reason || 'Não informado', (m.get(n.reason || 'Não informado') || 0) + n.value); return [...m.entries()].map(([label, value]) => ({ label, value: r2(value) })).sort((a, b) => b.value - a.value); };
    const altasAuto = h.get("SELECT COUNT(*) c FROM accounts WHERE deleted_at='' AND discharge_date<>'' AND substr(discharge_date,1,10)>=? AND substr(discharge_date,1,10)<=?", from, to).c;
    const manual = h.get('SELECT altas FROM weekly_inputs WHERE period_from=? AND period_to=?', from, to);
    return {
      from, to, author: req.user.full_name, sector_name: 'Faturamento',
      summary: { altas_auto: altasAuto, altas_manual: manual ? manual.altas : null, altas: manual ? manual.altas : altasAuto, ncs: wk.qty, glosa_value: r2(wk.glosa), glosa_qty: week.filter((n) => n.status === 'Encerrada como glosa').length, value: r2(wk.value) },
      months: { current: cur, closed: prev, before_closed: prev2 },
      series,
      closed_by_sector: list(bySec(prevRows)), closed_total: r2(aggregate(prevRows).value),
      negative: perf.filter((p) => p.delta > 0).sort((a, b) => b.delta - a.delta), positive: perf.filter((p) => p.delta < 0).sort((a, b) => a.delta - b.delta),
      current_by_sector: list(bySec(curRows)), current_total: r2(aggregate(curRows).value),
      current_by_category: catList(curRows), current_by_reason: reasonList(curRows),
      pending_by_sector: list(bySec(openCur)), pending_by_category: catList(openCur), pending_total: r2(aggregate(openCur).value), pending_before: { value: r2(openBefore.v), qty: openBefore.c },
    };
  }
  app.get('/api/weekly', requirePerm('mgmt.panel'), (req, res) => { try { res.json(weekly(req)); } catch (e) { err(res, 500, e.message); } });
  app.put('/api/weekly/altas', requirePerm('mgmt.panel'), (req, res) => {
    const b = req.body || {};
    if (!isDate(b.from) || !isDate(b.to)) return err(res, 400, 'Período inválido.');
    if (b.altas === null || b.altas === '' || b.altas === undefined) { h.run('DELETE FROM weekly_inputs WHERE period_from=? AND period_to=?', b.from, b.to); return res.json({ ok: true }); }
    const n = Number(b.altas);
    if (!Number.isInteger(n) || n < 0 || n > 100000) return err(res, 400, 'Informe a quantidade de altas (número inteiro).');
    h.run('INSERT INTO weekly_inputs(period_from,period_to,altas,updated_by,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(period_from,period_to) DO UPDATE SET altas=excluded.altas,updated_by=excluded.updated_by,updated_at=excluded.updated_at', b.from, b.to, n, req.user.full_name, nowDb());
    d.log('settings', 0, 'Altas da apresentação semanal ajustadas', `${b.from} a ${b.to}: ${n}`);
    res.json({ ok: true });
  });
};
