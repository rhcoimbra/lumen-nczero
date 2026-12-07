'use strict';
// Pendências assistenciais: falhas de registro no prontuário, sem valor financeiro e sem bloqueio da conta.
const { nowDb, toDbString, fromDbString, businessDue, businessMinutesBetween } = require('../util');
const { ph } = require('../domain');

const CLOSED = ['Checada pela assistência', 'Não regularizada'];
const TRANSITIONS = {
  forward: ['Aberta'],
  respond: ['Encaminhada', 'Devolvida'],
  validate: ['Aguardando validação'],
  unresolved: ['Encaminhada', 'Devolvida', 'Aguardando validação'],
};
const SEVERITIES = ['', 'Baixa', 'Média', 'Alta'];

module.exports = function assistRoutes(app, { h, d, err, auth, settings, saveUpload, deletions }) {
  const { requirePerm } = auth;
  const can = (u, p) => u.permissions.includes(p);
  const seesAll = (u) => can(u, 'assist.audit') || can(u, 'view.all');
  const scope = (u) => (seesAll(u) ? { sql: '1=1', params: [] } : { sql: u.sectors.length ? `p.status<>'Aberta' AND p.sector IN (${ph(u.sectors)})` : '1=0', params: [...u.sectors] });
  // Prazos próprios das pendências assistenciais (mesmo calendário de expediente).
  const cfg = () => { const s = settings(); return { ...s, sla_hours: s.assist_sla_hours || 24, validation_hours: s.assist_validation_hours || 4 }; };
  const deadlineState = (p, nowS) => {
    if (CLOSED.includes(p.status)) return 'encerrado';
    if (p.clock_phase === 'auditoria') return p.validation_due_at && p.validation_due_at < nowS ? 'validacao_vencida' : 'com_auditoria';
    if (p.clock_phase === 'setor' && p.due_at) return p.due_at < nowS ? 'vencido' : 'no_prazo';
    return 'sem_prazo';
  };
  const SELECT = `SELECT p.*,t.name type_name,a.attendance,a.patient,a.insurer,ai.description item_description,
      (SELECT x.response FROM assist_treatments x WHERE x.pendency_id=p.id ORDER BY x.id DESC LIMIT 1) latest_response
    FROM assist_pendencies p JOIN accounts a ON a.id=p.account_id JOIN assist_types t ON t.id=p.type_id LEFT JOIN account_items ai ON ai.id=p.account_item_id`;

  // ---------- Tipos ----------
  app.get('/api/assist/types', (req, res) => res.json(h.all('SELECT t.*,(SELECT COUNT(*) FROM assist_pendencies p WHERE p.type_id=t.id) uses FROM assist_types t ORDER BY t.active DESC, t.name')));
  app.post('/api/assist/types', requirePerm('settings.manage'), (req, res) => {
    const b = req.body || {}, name = String(b.name || '').trim();
    if (!name) return err(res, 400, 'Informe o nome do tipo de pendência.');
    if (h.get('SELECT id FROM assist_types WHERE name=?', name)) return err(res, 409, 'Já existe um tipo com esse nome.');
    const r = h.run('INSERT INTO assist_types(name,description,default_sector,created_at) VALUES(?,?,?,?)', name, String(b.description || ''), String(b.default_sector || ''), nowDb());
    d.log('assist_type', Number(r.lastInsertRowid), 'Tipo de pendência assistencial criado', name);
    res.json({ ok: true, id: Number(r.lastInsertRowid) });
  });
  app.put('/api/assist/types/:id', requirePerm('settings.manage'), (req, res) => {
    const t = h.get('SELECT * FROM assist_types WHERE id=?', Number(req.params.id));
    if (!t) return err(res, 404, 'Tipo não encontrado.');
    const b = req.body || {}, name = b.name !== undefined ? String(b.name).trim() : t.name;
    if (!name) return err(res, 400, 'Informe o nome do tipo de pendência.');
    if (h.get('SELECT id FROM assist_types WHERE name=? AND id<>?', name, t.id)) return err(res, 409, 'Já existe um tipo com esse nome.');
    h.run('UPDATE assist_types SET name=?,description=?,default_sector=?,active=? WHERE id=?', name, b.description ?? t.description, b.default_sector ?? t.default_sector, b.active === undefined ? t.active : (b.active ? 1 : 0), t.id);
    d.log('assist_type', t.id, 'Tipo de pendência assistencial alterado', `${t.name}${name !== t.name ? ' → ' + name : ''}${b.active === false ? ' (desativado)' : b.active === true && !t.active ? ' (reativado)' : ''}`);
    res.json({ ok: true });
  });

  // ---------- Consulta ----------
  app.get('/api/assist', (req, res) => {
    const sc = scope(req.user), nowS = nowDb();
    res.json(h.all(`${SELECT} WHERE a.deleted_at='' AND ${sc.sql} ORDER BY p.id DESC LIMIT 2000`, ...sc.params).map((p) => ({ ...p, deadline_state: deadlineState(p, nowS) })));
  });
  app.get('/api/assist/:id', (req, res) => {
    const sc = scope(req.user);
    const p = h.get(`${SELECT} WHERE p.id=? AND a.deleted_at='' AND ${sc.sql}`, Number(req.params.id), ...sc.params);
    if (!p) return err(res, 404, 'Pendência não encontrada.');
    p.deadline_state = deadlineState(p, nowDb());
    p.treatments = h.all('SELECT * FROM assist_treatments WHERE pendency_id=? ORDER BY id', p.id);
    p.events = h.all("SELECT * FROM audit_events WHERE entity_type='assist' AND entity_id=? ORDER BY id", p.id);
    p.pending_deletion = deletions.pendingFor('assist', p.id);
    res.json(p);
  });

  const load = (res, id, action) => {
    const p = h.get("SELECT p.* FROM assist_pendencies p JOIN accounts a ON a.id=p.account_id WHERE p.id=? AND a.deleted_at=''", Number(id));
    if (!p) { err(res, 404, 'Pendência não encontrada.'); return null; }
    if (action && !TRANSITIONS[action].includes(p.status)) {
      err(res, 400, {
        forward: 'Só é possível encaminhar pendências com situação "Aberta".',
        respond: 'O setor só pode responder pendências encaminhadas ou devolvidas.',
        validate: 'A validação só é possível quando a pendência está "Aguardando validação".',
        unresolved: 'Só é possível encerrar como "Não regularizada" pendências já encaminhadas e não encerradas.',
      }[action] + ` Situação atual: "${p.status}".`);
      return null;
    }
    return p;
  };

  // ---------- Registro e fluxo ----------
  app.post('/api/assist', requirePerm('assist.audit'), (req, res) => {
    try {
      const b = req.body || {}, t = nowDb();
      const accountId = Number(b.account_id);
      if (!h.get("SELECT id FROM accounts WHERE id=? AND deleted_at=''", accountId)) return err(res, 404, 'Conta não encontrada.');
      const type = h.get('SELECT * FROM assist_types WHERE id=? AND active=1', Number(b.type_id));
      if (!type) return err(res, 400, 'Escolha o tipo de pendência.');
      const sector = String(b.sector || '').trim(), professional = String(b.professional || '').trim(), description = String(b.description || '').trim();
      if (!sector) return err(res, 400, 'Informe o setor responsável.');
      if (!professional) return err(res, 400, 'Informe o profissional envolvido (ou "Não identificado").');
      if (!description) return err(res, 400, 'Descreva a pendência.');
      if (!SEVERITIES.includes(b.severity || '')) return err(res, 400, 'Gravidade inválida.');
      const it = b.account_item_id ? h.get('SELECT id,account_id FROM account_items WHERE id=?', Number(b.account_item_id)) : null;
      if (b.account_item_id && (!it || it.account_id !== accountId)) return err(res, 400, 'O item informado não pertence a esta conta.');
      if (professional !== 'Não identificado') h.run("INSERT OR IGNORE INTO lookup_values(kind,value) VALUES('professional',?)", professional);
      const file = b.evidence_base64 ? saveUpload(b.evidence_base64, b.evidence_name, 'assistencial') : '';
      const r = h.run('INSERT INTO assist_pendencies(account_id,account_item_id,type_id,sector,professional,severity,description,record_location,evidence_file,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        accountId, it?.id || null, type.id, sector, professional, b.severity || '', description, String(b.record_location || ''), file, 'Aberta', req.user.full_name, t, t);
      const id = Number(r.lastInsertRowid);
      d.log('assist', id, 'Pendência assistencial registrada', `${type.name} · ${sector} · ${professional}${b.severity ? ' · gravidade ' + b.severity : ''}`);
      d.log('account', accountId, `Pendência assistencial #${id} registrada`, type.name);
      res.json({ ok: true, id });
    } catch (e) { err(res, 400, e.message); }
  });

  function forward(p, c) {
    const t = nowDb();
    const remaining = Number(p.treatment_remaining_minutes) > 0 ? Number(p.treatment_remaining_minutes) : Number(c.sla_hours) * 60;
    const due = toDbString(businessDue(new Date(), remaining, c));
    h.run("UPDATE assist_pendencies SET status='Encaminhada',sent_at=?,due_at=?,treatment_remaining_minutes=?,clock_phase='setor',updated_at=? WHERE id=?", t, due, remaining, t, p.id);
    d.log('assist', p.id, 'Encaminhada ao setor', `Setor: ${p.sector}; prazo (UTC): ${due}; saldo: ${remaining} min úteis`);
    return due;
  }
  const calendarOk = (res) => { if (settings().schedule_configured !== '1') { err(res, 400, 'Configure o calendário dos prazos (Configurações) antes de encaminhar.'); return false; } return true; };

  app.post('/api/assist/forward', requirePerm('assist.audit'), (req, res) => {
    try {
      if (!calendarOk(res)) return;
      const p = load(res, req.body?.id, 'forward'); if (!p) return;
      res.json({ ok: true, due_at: forward(p, cfg()) });
    } catch (e) { err(res, 400, e.message); }
  });
  app.post('/api/assist/forward-all', requirePerm('assist.audit'), (req, res) => {
    try {
      if (!calendarOk(res)) return;
      const list = h.all("SELECT p.* FROM assist_pendencies p JOIN accounts a ON a.id=p.account_id WHERE p.account_id=? AND a.deleted_at='' AND p.status='Aberta'", Number(req.body?.account_id));
      const c = cfg();
      h.tx(() => { for (const p of list) forward(p, c); });
      res.json({ ok: true, forwarded: list.length });
    } catch (e) { err(res, 400, e.message); }
  });

  app.post('/api/assist/respond', requirePerm('assist.respond'), (req, res) => {
    try {
      const b = req.body || {};
      if (!String(b.response || '').trim()) return err(res, 400, 'Descreva o que foi regularizado.');
      const p = load(res, b.id, 'respond'); if (!p) return;
      if (!seesAll(req.user) && !req.user.sectors.includes(p.sector)) return err(res, 403, `Esta pendência é do setor ${p.sector}.`);
      const c = cfg(), t = nowDb(), now = new Date();
      const consumed = businessMinutesBetween(fromDbString(p.sent_at) || now, now, c);
      const base = Number(p.treatment_remaining_minutes) > 0 ? Number(p.treatment_remaining_minutes) : Number(c.sla_hours) * 60;
      const remaining = Math.max(0, base - consumed);
      const validationDue = toDbString(businessDue(now, Number(c.validation_hours) * 60, c));
      const f = b.attachment_base64 ? saveUpload(b.attachment_base64, b.attachment_name, 'assistencial') : '';
      const onTime = !p.due_at || t <= p.due_at;
      h.run('INSERT INTO assist_treatments(pendency_id,response,attachment,created_by,created_at) VALUES(?,?,?,?,?)', p.id, b.response, f, `${req.user.full_name} (${p.sector})`, t);
      h.run("UPDATE assist_pendencies SET status='Aguardando validação',treatment_remaining_minutes=?,validation_due_at=?,clock_phase='auditoria',responded_at=?,updated_at=? WHERE id=?", remaining, validationDue, t, t, p.id);
      d.log('assist', p.id, 'Setor informou regularização', `${onTime ? 'Dentro do prazo' : 'Após o prazo'}. ${b.response}`);
      res.json({ ok: true, on_time: onTime });
    } catch (e) { err(res, 400, e.message); }
  });

  app.post('/api/assist/validate', requirePerm('assist.audit'), (req, res) => {
    try {
      const b = req.body || {};
      const p = load(res, b.id, 'validate'); if (!p) return;
      const t = nowDb();
      if (b.approved) {
        h.run("UPDATE assist_pendencies SET status='Checada pela assistência',resolved_at=?,validation_due_at='',clock_phase='encerrado',updated_at=? WHERE id=?", t, t, p.id);
        d.log('assist', p.id, 'Checado pela assistência', b.note || 'Sem observação');
      } else {
        if (!String(b.note || '').trim()) return err(res, 400, 'Informe o motivo da devolução.');
        const due = toDbString(businessDue(new Date(), Number(p.treatment_remaining_minutes || 0), cfg()));
        h.run("UPDATE assist_pendencies SET status='Devolvida',sent_at=?,due_at=?,validation_due_at='',clock_phase='setor',updated_at=? WHERE id=?", t, due, t, p.id);
        d.log('assist', p.id, 'Devolvida ao setor; prazo retomado', b.note);
      }
      res.json({ ok: true });
    } catch (e) { err(res, 400, e.message); }
  });

  app.post('/api/assist/unresolved', requirePerm('assist.audit'), (req, res) => {
    const b = req.body || {};
    if (!String(b.note || '').trim()) return err(res, 400, 'Justificativa obrigatória para encerrar como "Não regularizada".');
    const p = load(res, b.id, 'unresolved'); if (!p) return;
    const t = nowDb();
    h.run("UPDATE assist_pendencies SET status='Não regularizada',resolved_at=?,validation_due_at='',clock_phase='encerrado',updated_at=? WHERE id=?", t, t, p.id);
    d.log('assist', p.id, 'Encerrada como não regularizada', b.note);
    res.json({ ok: true });
  });

  // ---------- Indicadores ----------
  app.get('/api/assist-analytics', requirePerm('analytics.view'), (req, res) => {
    const LIVE = "p.account_id IN (SELECT id FROM accounts WHERE deleted_at='')", n = nowDb();
    const by = (expr, join = '') => h.all(`SELECT ${expr} label,COUNT(*) qty,SUM(CASE WHEN p.status NOT IN ('Checada pela assistência','Não regularizada') THEN 1 ELSE 0 END) open FROM assist_pendencies p ${join} WHERE ${LIVE} GROUP BY 1 ORDER BY qty DESC LIMIT 12`);
    const cnt = (w, ...a) => h.get(`SELECT COUNT(*) n FROM assist_pendencies p WHERE ${LIVE} AND ${w}`, ...a).n;
    res.json({
      kpis: {
        total: cnt('1=1'), open: cnt(`p.status NOT IN ('Checada pela assistência','Não regularizada')`),
        overdue: cnt("p.clock_phase='setor' AND p.due_at<>'' AND p.due_at<?", n),
        checked: cnt("p.status='Checada pela assistência'"), unresolved: cnt("p.status='Não regularizada'"),
        on_time: cnt("p.responded_at<>'' AND (p.due_at='' OR p.responded_at<=p.due_at)"), responded: cnt("p.responded_at<>''"),
      },
      byType: by('t.name', 'JOIN assist_types t ON t.id=p.type_id'),
      bySector: by('p.sector'),
      byProfessional: by('p.professional'),
      bySeverity: by("CASE WHEN p.severity='' THEN 'Não informada' ELSE p.severity END"),
      byStatus: by('p.status'),
    });
  });
};
