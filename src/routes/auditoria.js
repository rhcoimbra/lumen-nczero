'use strict';
const XLSX = require('xlsx');
const { nowDb } = require('../util');
const { ncScope } = require('../access');
const { buildTimelines, median } = require('../timeline');

/** Tipo do auditor pela categoria profissional do cadastro de usuários (2.6.5). */
const normName = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const userType = (u) => {
  let c = []; try { c = JSON.parse(u.categories || '[]'); } catch { c = []; }
  const p = u.profession || (c.includes('Enfermagem') ? 'Enfermagem' : c.includes('Médico') ? 'Médico' : '');
  return p === 'Enfermagem' ? 'Enfermeiros' : p === 'Médico' ? 'Médicos' : 'Outros';
};
/** 2.7.0: o auditor é o usuário (pelo id gravado na NC); sem id, vale o nome sem diferenciar caixa, acentos e espaços. Mostra sempre o nome do cadastro. */
function auditorResolver(h) {
  const byId = new Map(), byNorm = new Map();
  for (const u of h.all('SELECT id,full_name,categories,profession FROM users')) { const o = { key: 'u' + u.id, name: u.full_name, type: userType(u) }; byId.set(u.id, o); byNorm.set(normName(u.full_name), o); }
  const resolve = (n) => byId.get(n.created_by_id) || byNorm.get(normName(n.created_by)) || { key: 'n:' + (normName(n.created_by) || '-'), name: n.created_by || 'Não informado', type: 'Outros' };
  resolve.byName = (name) => byNorm.get(normName(name));
  return resolve;
}
const ATYPES = ['Enfermeiros', 'Médicos', 'Outros'];
const TYPE_KEY = { enfermeiros: 'Enfermeiros', medicos: 'Médicos', outros: 'Outros' };

/** Eficiência da auditoria (2.6.5): ranking, prazos, qualidade, produtividade e cobertura por auditor. */
module.exports = function auditoriaRoutes(app, { h, d, err, auth, settings: settingsFn }) {
  const { requirePerm } = auth;
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  const utcStart = (day, plus = 0) => new Date(Date.parse(day + 'T03:00:00Z') + plus * 86400000).toISOString().slice(0, 19).replace('T', ' ');
  const pctOf = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : 0);
  const r1 = (x) => Math.round(x * 10) / 10;
  const SOLVED = ['Resolvida'], GLOSA = ['Encerrada como glosa'], VALID = ['Aguardando reauditoria'], OPEN_ENC = ['Aberta'], CORR = ['Encaminhada', 'Em tratamento', 'Devolvida'];

  function compute(q, user) {
    const who = auditorResolver(h);
    const sql = [], params = [];
    const sc = ncScope(user, 'n'); if (sc.sql !== '1=1') { sql.push(sc.sql); params.push(...sc.params); }
    if (isDate(q.from)) { sql.push('n.created_at>=?'); params.push(utcStart(q.from)); }
    if (isDate(q.to)) { sql.push('n.created_at<?'); params.push(utcStart(q.to, 1)); }
    if (q.insurer) { sql.push('a.insurer=?'); params.push(String(q.insurer)); }
    if (q.sector) { sql.push('n.sector=?'); params.push(String(q.sector)); }
    const full = user.permissions.includes('mgmt.panel') || user.permissions.includes('view.all') && user.permissions.includes('ncs.delete.approve');
    const rows = h.all(`SELECT n.id,n.created_by,n.created_by_id,n.sector,n.severity,n.status,n.potential_value,n.created_at,n.account_item_id,a.insurer
      FROM nonconformities n JOIN accounts a ON a.id=n.account_id WHERE a.deleted_at=''${sql.length ? ' AND ' + sql.join(' AND ') : ''}`, ...params);
    const atype = TYPE_KEY[String(q.atype || '').toLowerCase()] || '';
    const list = rows.filter((n) => (!atype || who(n).type === atype) && (full || who(n).key === 'u' + user.id));
    const cfg = settingsFn();
    const tl = buildTimelines(h, list, cfg);
    const limit = Number(cfg.validation_hours || 4) * 60;
    const delReq = new Set(h.all("SELECT target_id FROM deletion_requests WHERE kind='nc'").map((x) => x.target_id));
    // Produtividade: itens auditados no período, por quem fez a marcação (histórico de eventos).
    const evSql = ['1=1'], evP = [];
    if (isDate(q.from)) { evSql.push('created_at>=?'); evP.push(utcStart(q.from)); }
    if (isDate(q.to)) { evSql.push('created_at<?'); evP.push(utcStart(q.to, 1)); }
    const audited = new Map();
    const add = (name, n) => audited.set(name, (audited.get(name) || 0) + n);
    for (const e of h.all(`SELECT entity_type,action,details,actor FROM audit_events WHERE ${evSql.join(' AND ')} AND ((entity_type='account_item' AND action='Situação de auditoria do item') OR (entity_type='account' AND action IN ('Auditoria da conta concluída','Lançamentos do dia auditados','Auditoria do dia finalizada','Setor auditado','Auditoria do setor desfeita')))`, ...evP)) {
      if (e.entity_type === 'account_item') add(e.actor, /→ Auditado sem NC/.test(e.details) ? 1 : 0);
      else { const m = /(\d+) item/.exec(e.details || ''); if (m) add(e.actor, Number(m[1]) * (e.action === 'Auditoria do setor desfeita' ? -1 : 1)); }
    }
    const now = Date.now();
    const by = new Map();
    for (const n of list) {
      const w = who(n), k = w.key;
      if (!by.has(k)) by.set(k, { auditor: w.name, type: w.type, qty: 0, value: 0, sectors: new Set(), insurers: new Set(), days: new Set(), last: '',
        solved_qty: 0, solved_value: 0, glosa_qty: 0, glosa_value: 0, pend_qty: 0, pend_value: 0, valid_qty: 0, valid_value: 0, returned: 0, del_req: 0, high: 0, items: new Set(),
        a_min: [], v_min: [], v_late: 0, v_total: 0, month: {} });
      const x = by.get(k), t = tl.get(n.id) || {}, v = Number(n.potential_value || 0);
      x.qty++; x.value += v; x.sectors.add(n.sector); if (n.insurer) x.insurers.add(n.insurer);
      const day = new Date(Date.parse(n.created_at.replace(' ', 'T') + 'Z') - 3 * 3600000).toISOString().slice(0, 10);
      x.days.add(day); if (n.created_at > x.last) x.last = n.created_at;
      if (SOLVED.includes(n.status)) { x.solved_qty++; x.solved_value += v; }
      else if (GLOSA.includes(n.status)) { x.glosa_qty++; x.glosa_value += v; }
      else if (VALID.includes(n.status)) { x.valid_qty++; x.valid_value += v; }
      else { x.pend_qty++; x.pend_value += v; }
      if (t.returns > 0) x.returned++;
      if (delReq.has(n.id)) x.del_req++;
      if (n.severity === 'Alta') x.high++;
      if (n.account_item_id) x.items.add(n.account_item_id);
      if (t.a_min != null && t.first_sent_at) x.a_min.push(t.a_min);
      for (const c of t.v_cycles || []) { x.v_min.push(c); x.v_total++; if (c > limit) x.v_late++; }
      const mo = day.slice(0, 7); (x.month[mo] ||= { qty: 0, value: 0 }); x.month[mo].qty++; x.month[mo].value += v;
    }
    const total = { qty: 0, value: 0, solved_qty: 0, solved_value: 0, pend_qty: 0, pend_value: 0, valid_qty: 0, valid_value: 0, glosa_qty: 0, glosa_value: 0 };
    const sectorsAll = new Set();
    const out = [...by.values()].map((x) => {
      const items = [...audited].filter(([nm]) => (who.byName(nm)?.name || nm) === x.auditor).reduce((t, [, v]) => t + v, 0) + x.items.size;
      const o = {
        auditor: x.auditor, type: x.type, qty: x.qty, value: Math.round(x.value * 100) / 100, sectors: x.sectors.size, sector_list: [...x.sectors].sort(), insurers: x.insurers.size,
        solved_qty: x.solved_qty, solved_value: x.solved_value, glosa_qty: x.glosa_qty, glosa_value: x.glosa_value, pend_qty: x.pend_qty, pend_value: x.pend_value, valid_qty: x.valid_qty, valid_value: x.valid_value,
        resolution_pct: pctOf(x.solved_value, x.value),
        // Prazos
        fwd_median_h: r1(median(x.a_min) / 60), val_median_h: r1(median(x.v_min) / 60), val_within_pct: x.v_total ? pctOf(x.v_total - x.v_late, x.v_total) : null, val_late: x.v_late, val_total: x.v_total,
        // Qualidade
        solved_pct: pctOf(x.solved_qty, x.qty), returned: x.returned, returned_pct: pctOf(x.returned, x.qty), del_req: x.del_req, avg_value: x.qty ? Math.round((x.value / x.qty) * 100) / 100 : 0, high: x.high, high_pct: pctOf(x.high, x.qty),
        // Produtividade
        items_audited: items, nc_per_100: items ? r1((100 * x.qty) / items) : null,
        // Cobertura
        days_active: x.days.size, days_since_last: x.last ? Math.floor((now - Date.parse(x.last.replace(' ', 'T') + 'Z')) / 86400000) : null,
        monthly: Object.entries(x.month).sort(([a], [b]) => (a < b ? -1 : 1)).map(([m, v]) => ({ month: m, qty: v.qty, value: Math.round(v.value * 100) / 100 })),
      };
      for (const k of Object.keys(total)) total[k] += o[k] || 0;
      x.sectors.forEach((s) => sectorsAll.add(s));
      return o;
    }).sort((a, b) => b.value - a.value || b.qty - a.qty);
    out.forEach((o, i) => { o.rank = i + 1; o.share_pct = pctOf(o.value, total.value); });
    const avg = (f) => { const v = out.map(f).filter((z) => z != null); return v.length ? r1(v.reduce((s, z) => s + z, 0) / v.length) : null; };
    const team = { fwd_median_h: avg((o) => o.fwd_median_h), val_median_h: avg((o) => o.val_median_h), val_within_pct: avg((o) => o.val_within_pct), solved_pct: avg((o) => o.solved_pct), returned_pct: avg((o) => o.returned_pct), avg_value: avg((o) => o.avg_value), items_audited: avg((o) => o.items_audited), nc_per_100: avg((o) => o.nc_per_100), sectors: avg((o) => o.sectors), days_active: avg((o) => o.days_active), qty: avg((o) => o.qty), value: avg((o) => o.value) };
    // Pódio: cada critério premia o primeiro da lista que ainda não ganhou outro.
    const used = new Set();
    const pick = (label, sorted, fmt) => { const w = sorted.find((o) => !used.has(o.auditor)); if (!w) return { label, auditor: '', main: '', sub: '' }; used.add(w.auditor); return { label, auditor: w.auditor, ...fmt(w) }; };
    const podium = out.length ? [
      pick('Maior quantidade de NCs', [...out].sort((a, b) => b.qty - a.qty || b.value - a.value), (o) => ({ main: String(o.qty), sub: 'NCs registradas' })),
      pick('Segundo maior valor', [...out].sort((a, b) => b.value - a.value).slice(1).concat([...out].sort((a, b) => b.value - a.value).slice(0, 1)), (o) => ({ main: o.value, sub: 'em NCs', money: true })),
      pick('Maior valor médio por NC', [...out].sort((a, b) => b.avg_value - a.avg_value), (o) => ({ main: o.avg_value, sub: 'por NC', money: true })),
    ] : [];
    const kpis = { qty: total.qty, value: Math.round(total.value * 100) / 100, solved_qty: total.solved_qty, solved_value: total.solved_value, pend_qty: total.pend_qty, pend_value: total.pend_value, valid_qty: total.valid_qty, valid_value: total.valid_value, glosa_qty: total.glosa_qty, glosa_value: total.glosa_value, sectors: sectorsAll.size };
    return { rows: out, kpis, team, podium, full, atype, validation_hours: limit / 60 };
  }

  const filtersOf = (user) => {
    const sc = ncScope(user, 'n');
    return {
      insurers: h.all(`SELECT DISTINCT a.insurer v FROM nonconformities n JOIN accounts a ON a.id=n.account_id WHERE a.deleted_at='' AND a.insurer<>'' AND ${sc.sql} ORDER BY 1`, ...sc.params).map((r) => r.v),
      sectors: h.all(`SELECT DISTINCT n.sector v FROM nonconformities n JOIN accounts a ON a.id=n.account_id WHERE a.deleted_at='' AND n.sector<>'' AND ${sc.sql} ORDER BY 1`, ...sc.params).map((r) => r.v),
    };
  };

  /** Nomes gravados em NCs antigas que não batem com nenhum usuário: o administrador liga cada um ao usuário certo. */
  app.get('/api/auditoria/nomes-soltos', requirePerm('users.manage'), (req, res) => {
    const users = h.all('SELECT id,full_name,active FROM users ORDER BY full_name');
    const rows = h.all("SELECT created_by v,COUNT(*) n,MAX(created_at) last FROM nonconformities WHERE created_by_id IS NULL AND created_by<>'' GROUP BY created_by ORDER BY n DESC");
    const named = new Set(users.map((u) => normName(u.full_name)));
    const loose = rows.filter((r) => !named.has(normName(r.v))).map((r) => {
      const nv = normName(r.v);
      const sug = users.filter((u) => { const nu = normName(u.full_name); return nv.startsWith(nu) || nu.startsWith(nv) || nu.split(' ').slice(0, 2).join(' ') === nv.split(' ').slice(0, 2).join(' '); }).map((u) => u.id);
      return { name: r.v, ncs: r.n, last: r.last, suggested: sug };
    });
    res.json({ loose, users: users.map((u) => ({ id: u.id, name: u.full_name, active: !!u.active })) });
  });
  app.post('/api/auditoria/nomes-soltos', requirePerm('users.manage'), (req, res) => {
    const name = String(req.body?.name || ''), u = h.get('SELECT id,full_name FROM users WHERE id=?', Number(req.body?.user_id));
    if (!name || !u) return err(res, 400, 'Informe o nome e o usuário.');
    const r = h.run('UPDATE nonconformities SET created_by_id=? WHERE created_by_id IS NULL AND created_by=?', u.id, name);
    // Nomes iguais com outra caixa/acentuação também passam para o mesmo usuário.
    let n = Number(r.changes || 0);
    for (const x of h.all('SELECT DISTINCT created_by v FROM nonconformities WHERE created_by_id IS NULL')) if (normName(x.v) === normName(name)) n += Number(h.run('UPDATE nonconformities SET created_by_id=? WHERE created_by_id IS NULL AND created_by=?', u.id, x.v).changes || 0);
    d.log('user', u.id, 'Nome de auditor ligado ao usuário', `"${name}" → ${u.full_name} (${n} NC)`);
    res.json({ ok: true, updated: n });
  });

  app.get('/api/auditoria/eficiencia', requirePerm('analytics.view'), (req, res) => {
    try { res.json({ ...compute(req.query, req.user), ...filtersOf(req.user), types: ATYPES }); } catch (e) { err(res, 500, e.message); }
  });

  /** Excel: uma aba por guia (Ranking, Prazos, Qualidade, Produtividade, Cobertura) e a aba de filtros. */
  app.get('/api/auditoria/eficiencia/export', requirePerm('analytics.view'), (req, res) => {
    try {
      const d = compute(req.query, req.user), R = d.rows, k = d.kpis;
      const dash = (v, suf = '') => (v == null ? '—' : v + suf);
      const rank = R.map((o) => ({ 'Posição': o.rank, Auditor: o.auditor, 'Tipo': o.type, 'Setores auditados': o.sectors, 'Qtd. NC': o.qty, 'Valor de NC (R$)': o.value, 'Participação (%)': o.share_pct, 'Resolução (%)': o.resolution_pct, 'Resolvidas (R$)': o.solved_value, 'Pendentes (R$)': o.pend_value, 'Em auditoria (R$)': o.valid_value }));
      rank.push({ 'Posição': '', Auditor: 'Total', 'Tipo': '', 'Setores auditados': k.sectors, 'Qtd. NC': k.qty, 'Valor de NC (R$)': k.value, 'Participação (%)': 100, 'Resolução (%)': pctOf(k.solved_value, k.value), 'Resolvidas (R$)': k.solved_value, 'Pendentes (R$)': k.pend_value, 'Em auditoria (R$)': k.valid_value });
      const prazos = R.map((o) => ({ Auditor: o.auditor, 'Tempo até encaminhar (h úteis, mediana)': o.fwd_median_h, 'Tempo para validar (h úteis, mediana)': o.val_median_h, [`Validadas em até ${d.validation_hours} h úteis (%)`]: dash(o.val_within_pct), 'Validações fora do prazo': o.val_late, 'Validações feitas': o.val_total }));
      const qual = R.map((o) => ({ Auditor: o.auditor, 'Solucionadas (%)': o.solved_pct, 'Glosadas (qtd.)': o.glosa_qty, 'Glosadas (R$)': o.glosa_value, 'Devolvidas pelo setor (qtd.)': o.returned, 'Devolvidas (%)': o.returned_pct, 'Exclusões solicitadas': o.del_req, 'Valor médio por NC (R$)': o.avg_value, 'Gravidade alta (qtd.)': o.high, 'Gravidade alta (%)': o.high_pct }));
      const prod = R.map((o) => ({ Auditor: o.auditor, 'Itens auditados': o.items_audited, 'NCs registradas': o.qty, 'NCs por 100 itens': dash(o.nc_per_100) }));
      const cob = R.map((o) => ({ Auditor: o.auditor, 'Setores auditados': o.sectors, 'Setores': o.sector_list.join(', '), 'Convênios': o.insurers, 'Dias com NC registrada': o.days_active, 'Dias sem registrar NC (desde a última)': dash(o.days_since_last) }));
      const mensal = []; for (const o of R) for (const m of o.monthly) mensal.push({ Auditor: o.auditor, 'Mês': m.month, 'Qtd. NC': m.qty, 'Valor (R$)': m.value });
      const filt = [['Filtro', 'Valor'], ['Período', `${req.query.from || 'início'} a ${req.query.to || 'hoje'}`], ['Setor', req.query.sector || 'Todos'], ['Convênio', req.query.insurer || 'Todos'], ['Profissionais', d.atype || 'Todos'],
        ['Total de NCs', k.qty], ['Valor total (R$)', k.value], ['Gerado em', nowDb()],
        ['Observação', 'NCs atribuídas a quem as registrou. "Itens auditados" conta as marcações feitas no período (item sem NC) mais os itens com NC.']];
      const wb = XLSX.utils.book_new();
      const add = (name, data) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.length ? data : [{ Aviso: 'Sem dados nos filtros' }]), name);
      add('Ranking', rank); add('Prazos', prazos); add('Qualidade', qual); add('Produtividade', prod); add('Cobertura', cob); add('Evolução mensal', mensal);
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(filt), 'Filtros');
      res.json({ filename: `eficiencia_auditoria_${nowDb().slice(0, 10)}.xlsx`, base64: XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }), rows: R.length });
    } catch (e) { err(res, 500, e.message); }
  });
};
module.exports.auditorResolver = auditorResolver;
module.exports.TYPE_KEY = TYPE_KEY;
module.exports.normName = normName;
