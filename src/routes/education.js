'use strict';
const { nowDb, toDbString } = require('../util');
const { LIVE_NC, ncScope, canAll, canMoney } = require('../access');
const E = require('../education');

const SENDABLE = "('Encaminhada','Em tratamento','Devolvida')";
const brtDayStart = (offsetDays = 0) => { // início do dia em Brasília (UTC-3), como texto UTC do banco
  const d = new Date(Date.now() - 3 * 3600e3);
  d.setUTCHours(0, 0, 0, 0);
  return toDbString(new Date(d.getTime() + 3 * 3600e3 + offsetDays * 86400e3));
};
const daysAgo = (n) => toDbString(new Date(Date.now() - n * 86400e3));

module.exports = function educationRoutes(app, { h, err, settings, auth }) {
  const { requirePerm } = auth;
  const rule = () => { const s = settings(); return { value: Number(s.justification_value ?? 150), min: Number(s.justification_min_chars ?? 50) }; };
  const profileKey = (u) => (/^Gestor (assistencial|administrativo)$/.test(u.profile) ? 'Gestor de área' : u.profile === 'Gestor' ? 'Gestão financeira' : E.GUIDE_PROFILE[u.profile] ? u.profile : u.permissions.includes('users.manage') ? 'Administrador' : u.permissions.includes('audit.items') ? 'Auditor' : u.permissions.includes('view.all') ? 'Gestão financeira' : u.permissions.includes('ncs.respond') ? 'Setor' : 'Gestor de área');
  const myProgress = (uid) => Object.fromEntries(h.all('SELECT reading_id,best_score,passed,attempts,completed_at FROM education_progress WHERE user_id=?', uid).map((p) => [p.reading_id, p]));

  app.get('/api/education', (req, res) => {
    const prog = myProgress(req.user.id);
    const key = profileKey(req.user);
    res.json({
      readings: E.READINGS.map((r) => ({ id: r.id, title: r.title, minutes: r.minutes, progress: prog[r.id] || null })),
      guide: { profile: key, title: E.GUIDE_PROFILE[key].title, steps: E.GUIDE_PROFILE[key].steps, common: E.GUIDE_COMMON },
      rule: rule(), pass_min: E.PASS_MIN,
    });
  });

  /** Números da casa para o quadro "No nosso hospital" (últimos 30 dias, no escopo do usuário). */
  function houseStats(u) {
    const sc = ncScope(u);
    const base = `${LIVE_NC} AND ${sc.sql.replace(/n\./g, '')}`;
    const p = sc.params, since = daysAgo(30);
    const one = (sql, ...a) => h.get(sql, ...a);
    const out = {
      ncs30: one(`SELECT COUNT(*) n FROM nonconformities WHERE ${base} AND created_at>=?`, ...p, since).n,
      solved30: one(`SELECT COUNT(*) n FROM nonconformities WHERE ${base} AND status='Resolvida' AND resolved_at>=?`, ...p, since).n,
      enfermagem30: one(`SELECT COUNT(*) n FROM nonconformities WHERE ${base} AND professional_category='Enfermagem' AND created_at>=?`, ...p, since).n,
      registro30: one(`SELECT COUNT(*) n FROM nonconformities WHERE ${base} AND created_at>=? AND (UPPER(reason) LIKE '%CHECAG%' OR UPPER(reason) LIKE '%REGISTR%' OR UPPER(reason) LIKE '%ANOTA%' OR UPPER(reason) LIKE '%PRESCRI%' OR UPPER(reason) LIKE '%EVOLU%')`, ...p, since).n,
      glosa30: one(`SELECT COUNT(*) n FROM nonconformities WHERE ${base} AND status='Encerrada como glosa' AND updated_at>=?`, ...p, since).n,
      top_reason: one(`SELECT reason label,COUNT(*) n FROM nonconformities WHERE ${base} AND created_at>=? GROUP BY reason ORDER BY n DESC LIMIT 1`, ...p, since) || null,
      top_sector: one(`SELECT sector label,COUNT(*) n FROM nonconformities WHERE ${base} AND created_at>=? GROUP BY sector ORDER BY n DESC LIMIT 1`, ...p, since) || null,
    };
    if (canMoney(u)) {
      out.value_open = one(`SELECT COALESCE(SUM(potential_value),0) v FROM nonconformities WHERE ${base} AND status NOT IN ('Resolvida','Encerrada como glosa')`, ...p).v;
      out.value_solved30 = one(`SELECT COALESCE(SUM(potential_value),0) v FROM nonconformities WHERE ${base} AND status='Resolvida' AND resolved_at>=?`, ...p, since).v;
      out.value_glosa30 = one(`SELECT COALESCE(SUM(potential_value),0) v FROM nonconformities WHERE ${base} AND status='Encerrada como glosa' AND updated_at>=?`, ...p, since).v;
    }
    const s = settings();
    out.conv = { glosa_inicial: s.conv_glosa_inicial || '', glosa_final: s.conv_glosa_final || '', prazo: s.conv_prazo_recebimento || '', periodo: s.conv_periodo || '' };
    return out;
  }

  app.get('/api/education/:id', (req, res) => {
    const r = E.READINGS.find((x) => x.id === req.params.id);
    if (!r) return err(res, 404, 'Leitura não encontrada.');
    res.json({ reading: E.publicReading(r), progress: myProgress(req.user.id)[r.id] || null, stats: houseStats(req.user), pass_min: E.PASS_MIN, index: E.READINGS.indexOf(r), total: E.READINGS.length });
  });

  app.post('/api/education/:id/quiz', (req, res) => {
    const r = E.READINGS.find((x) => x.id === req.params.id);
    if (!r) return err(res, 404, 'Leitura não encontrada.');
    const ans = Array.isArray(req.body?.answers) ? req.body.answers.map((x) => (x === null || x === '' ? null : Number(x))) : [];
    if (ans.length !== r.quiz.length || ans.some((x) => x === null || Number.isNaN(x))) return err(res, 400, 'Responda todas as perguntas.');
    const results = r.quiz.map((q, i) => ({ correct: ans[i] === q.answer, answer: q.answer, explain: q.explain }));
    const score = results.filter((x) => x.correct).length, passed = score >= E.PASS_MIN;
    const t = nowDb();
    const cur = h.get('SELECT * FROM education_progress WHERE user_id=? AND reading_id=?', req.user.id, r.id);
    if (cur) h.run('UPDATE education_progress SET best_score=MAX(best_score,?),passed=MAX(passed,?),attempts=attempts+1,completed_at=CASE WHEN passed=0 AND ?=1 THEN ? ELSE completed_at END,updated_at=? WHERE id=?', score, passed ? 1 : 0, passed ? 1 : 0, t, t, cur.id);
    else h.run('INSERT INTO education_progress(user_id,reading_id,best_score,passed,attempts,completed_at,updated_at) VALUES(?,?,?,?,1,?,?)', req.user.id, r.id, score, passed ? 1 : 0, passed ? t : '', t);
    res.json({ score, total: r.quiz.length, passed, results, progress: myProgress(req.user.id)[r.id] });
  });

  /** Adesão às leituras por setor e por pessoa (Gestor e Administrador). */
  app.get('/api/education-adherence', requirePerm('analytics.view', 'users.manage'), (req, res) => {
    const users = h.all('SELECT id,full_name,profile,sectors FROM users WHERE active=1 ORDER BY full_name').map((u) => ({ ...u, sectors: JSON.parse(u.sectors || '[]') }));
    const done = Object.fromEntries(h.all('SELECT user_id,COUNT(*) n,MAX(completed_at) last FROM education_progress WHERE passed=1 GROUP BY user_id').map((x) => [x.user_id, x]));
    const total = E.READINGS.length;
    const people = users.map((u) => ({ name: u.full_name, profile: u.profile, sectors: u.sectors, done: done[u.id]?.n || 0, last: done[u.id]?.last || '', total }));
    const groups = {};
    for (const p of people) for (const g of (p.sectors.length ? p.sectors : ['Auditoria e gestão'])) {
      groups[g] = groups[g] || { label: g, people: 0, done: 0 };
      groups[g].people += 1; groups[g].done += p.done;
    }
    res.json({ total, sectors: Object.values(groups).map((g) => ({ ...g, pct: g.people ? Math.round((100 * g.done) / (g.people * total)) : 0 })).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR')), people });
  });

  /** Tela de início: o dia de cada perfil. */
  app.get('/api/home', (req, res) => {
    const u = req.user, now = nowDb(), today0 = brtDayStart(0), tomorrow0 = brtDayStart(1);
    const sc = ncScope(u, 'n');
    const out = { tip: E.TIPS[Math.floor(Date.now() / 86400e3) % E.TIPS.length], money: canMoney(u) };
    // NCs vencendo hoje e vencidas (escopo do usuário)
    out.due_today = h.all(`SELECT n.id,n.sector,n.due_at FROM nonconformities n WHERE ${LIVE_NC.replace('account_id', 'n.account_id')} AND ${sc.sql} AND n.status IN ${SENDABLE} AND n.due_at>=? AND n.due_at<? ORDER BY n.due_at`, ...sc.params, now, tomorrow0);
    out.overdue = h.get(`SELECT COUNT(*) n FROM nonconformities n WHERE ${LIVE_NC.replace('account_id', 'n.account_id')} AND ${sc.sql} AND n.status IN ${SENDABLE} AND n.due_at<>'' AND n.due_at<?`, ...sc.params, now).n;
    if (canAll(u)) {
      out.validation_late = h.all("SELECT n.id,n.sector,a.attendance,COALESCE(i.description,n.reason) item FROM nonconformities n JOIN accounts a ON a.id=n.account_id LEFT JOIN account_items i ON i.id=n.account_item_id WHERE a.deleted_at='' AND n.status='Aguardando reauditoria' AND n.validation_due_at<>'' AND n.validation_due_at<? ORDER BY n.validation_due_at LIMIT 3", now);
      out.new_items_accounts = h.get("SELECT COUNT(DISTINCT i.account_id) n FROM account_items i JOIN accounts a ON a.id=i.account_id WHERE a.deleted_at='' AND i.item_status='Não auditado' AND i.created_at>=?", daysAgo(1)).n;
      // 2.2: fila de hoje (sol do Início) e sugestão de por onde começar.
      const pendSql = "EXISTS(SELECT 1 FROM account_items i WHERE i.account_id=a.id AND (i.item_status='Não auditado' OR i.missing_in_last_pdf=1))";
      const pendingNow = h.get(`SELECT COUNT(*) n FROM accounts a WHERE a.deleted_at='' AND ${pendSql}`).n;
      const doneToday = h.get(`SELECT COUNT(DISTINCT e.entity_id) n FROM audit_events e JOIN accounts a ON a.id=e.entity_id WHERE e.entity_type='account' AND (e.action='Lançamentos do dia auditados' OR e.action='Setor auditado' OR e.action='Auditoria da conta concluída') AND e.created_at>=? AND a.deleted_at='' AND NOT ${pendSql}`, today0).n;
      out.today = { done: doneToday, pending: pendingNow, pct: doneToday + pendingNow ? Math.round((100 * doneToday) / (doneToday + pendingNow)) : 100 };
      const sugg = h.get("SELECT a.attendance,a.patient,COUNT(*) n,MAX(i.created_at) at FROM account_items i JOIN accounts a ON a.id=i.account_id WHERE a.deleted_at='' AND i.item_status='Não auditado' AND i.created_at>=? GROUP BY a.id ORDER BY at DESC LIMIT 1", daysAgo(1))
        || h.get("SELECT a.attendance,a.patient,COUNT(*) n,MIN(i.created_at) at FROM account_items i JOIN accounts a ON a.id=i.account_id WHERE a.deleted_at='' AND i.item_status='Não auditado' GROUP BY a.id ORDER BY at ASC LIMIT 1");
      out.suggest = sugg ? { ...sugg, recent: sugg.at >= daysAgo(1), unsent: h.get("SELECT COUNT(*) n FROM nonconformities n JOIN accounts a ON a.id=n.account_id WHERE a.attendance=? AND a.deleted_at='' AND n.status='Aberta'", sugg.attendance).n } : null;
      out.top_new = h.get("SELECT a.attendance,COUNT(*) n,MAX(i.created_at) at FROM account_items i JOIN accounts a ON a.id=i.account_id WHERE a.deleted_at='' AND i.item_status='Não auditado' AND i.created_at>=? GROUP BY a.id ORDER BY n DESC LIMIT 1", daysAgo(1)) || null;
      // Semana: NCs validadas (por mim, se audito; pela equipe, se só acompanho)
      const mine = u.permissions.includes('ncs.workflow');
      const rows = h.all(`SELECT e.created_at,n.potential_value v FROM audit_events e JOIN nonconformities n ON n.id=e.entity_id WHERE e.entity_type='nc' AND e.action LIKE 'Validada pela auditoria%' AND e.created_at>=? ${mine ? 'AND e.actor=?' : ''}`, brtDayStart(-6), ...(mine ? [u.full_name] : []));
      const days = [-6, -5, -4, -3, -2, -1, 0].map((k) => ({ start: brtDayStart(k), end: brtDayStart(k + 1) }));
      out.week = { mine, days: days.map((d) => rows.filter((r) => r.created_at >= d.start && r.created_at < d.end).length), total: rows.length, value: canMoney(u) ? rows.reduce((s, r) => s + (r.v || 0), 0) : null };
    } else {
      const secs = u.sectors || [];
      const inS = secs.map(() => '?').join(',') || "''";
      out.sectors = secs;
      out.to_fix = h.all(`SELECT n.id,n.status,n.reason,n.record_location,n.due_at,n.professional,n.professional_category,a.attendance,COALESCE(i.description,n.reason) item FROM nonconformities n JOIN accounts a ON a.id=n.account_id LEFT JOIN account_items i ON i.id=n.account_item_id WHERE a.deleted_at='' AND n.sector IN (${inS}) AND n.status IN ${SENDABLE} ORDER BY CASE WHEN n.due_at='' THEN 1 ELSE 0 END,n.due_at LIMIT 5`, ...secs);
      out.to_fix_total = h.get(`SELECT COUNT(*) n FROM nonconformities n WHERE ${LIVE_NC.replace('account_id', 'n.account_id')} AND n.sector IN (${inS}) AND n.status IN ${SENDABLE}`, ...secs).n;
      const month0 = (() => { const d = new Date(Date.now() - 3 * 3600e3); d.setUTCDate(1); d.setUTCHours(0, 0, 0, 0); return toDbString(new Date(d.getTime() + 3 * 3600e3)); })();
      out.solved_month = h.get(`SELECT COUNT(*) n FROM nonconformities n WHERE ${LIVE_NC.replace('account_id', 'n.account_id')} AND n.sector IN (${inS}) AND n.status='Resolvida' AND n.resolved_at>=?`, ...secs, month0).n;
      const tr = h.get(`SELECT COUNT(*) n, SUM(CASE WHEN n.due_at<>'' AND t.created_at<=n.due_at THEN 1 ELSE 0 END) ok FROM treatments t JOIN nonconformities n ON n.id=t.nc_id WHERE n.sector IN (${inS}) AND t.created_at>=?`, ...secs, month0);
      out.on_time_pct = tr.n ? Math.round((100 * (tr.ok || 0)) / tr.n) : null;
    }
    // Educação continuada
    const prog = myProgress(u.id);
    const next = E.READINGS.find((r) => !prog[r.id]?.passed);
    out.education = { done: E.READINGS.filter((r) => prog[r.id]?.passed).length, total: E.READINGS.length, next: next ? { id: next.id, title: next.title, minutes: next.minutes } : null };
    res.json(out);
  });
};
