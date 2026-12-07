'use strict';
const path = require('path');
const fs = require('fs');
const { nowDb, parseCalendar } = require('../util');
const { NC_CLOSED, QUEUES, ph } = require('../domain');
const { LIVE_NC, ncScope, canAll } = require('../access');

module.exports = function miscRoutes(app, { h, err, settings, uploadsDir, meta, auth }) {
  const { requirePerm } = auth;
  const openSql = `status NOT IN (${ph(NC_CLOSED)}) AND ${LIVE_NC}`;
  const LA = "deleted_at=''";

  const todayStart = () => { const d = new Date(Date.now() - 3 * 3600000); d.setUTCHours(0, 0, 0, 0); return new Date(d.getTime() + 3 * 3600000).toISOString().slice(0, 19).replace('T', ' '); };

  app.get('/api/dashboard', requirePerm('analytics.view'), (req, res) => {
    const n = nowDb(), t0 = todayStart();
    const cnt = (where, ...p) => h.get(`SELECT COUNT(*) n FROM nonconformities WHERE ${LIVE_NC} AND ${where}`, ...p).n;
    const LIVE_ITEM = "account_id IN (SELECT id FROM accounts WHERE deleted_at='')";
    res.json({
      accounts: h.get(`SELECT COUNT(*) n FROM accounts WHERE ${LA}`).n,
      items_total: h.get(`SELECT COUNT(*) n FROM account_items WHERE ${LIVE_ITEM}`).n,
      items_pending: h.get(`SELECT COUNT(*) n FROM account_items WHERE item_status='Não auditado' AND ${LIVE_ITEM}`).n,
      items_today: h.get(`SELECT COUNT(*) n FROM account_items WHERE created_at>=? AND ${LIVE_ITEM}`, t0).n,
      items_audited_today: h.get("SELECT COUNT(DISTINCT entity_id) n FROM audit_events WHERE entity_type='account_item' AND action='Situação de auditoria do item' AND created_at>=?", t0).n,
      items_missing: h.get(`SELECT COUNT(*) n FROM account_items WHERE missing_in_last_pdf=1 AND ${LIVE_ITEM}`).n,
      accounts_pending: h.get(`SELECT COUNT(*) n FROM accounts a WHERE ${LA} AND EXISTS(SELECT 1 FROM account_items i WHERE i.account_id=a.id AND i.item_status='Não auditado')`).n,
      flow: {
        draft: cnt("status='Aberta'"),
        with_sector: cnt("status IN ('Encaminhada','Em tratamento','Devolvida')"),
        validation: cnt("status='Aguardando reauditoria'"),
        resolved: cnt("status='Resolvida'"),
        glosa: cnt("status='Encerrada como glosa'"),
      },
      nc_today: cnt('created_at>=?', t0),
      nc_open: cnt(`status NOT IN (${ph(NC_CLOSED)})`, ...NC_CLOSED),
      nc_total: cnt('1=1'),
      overdue: cnt("clock_phase='setor' AND due_at<>'' AND due_at<?", n),
      validation_overdue: cnt("clock_phase='auditoria' AND validation_due_at<>'' AND validation_due_at<?", n),
      glosa_value: h.get(`SELECT COALESCE(SUM(potential_value),0) v FROM nonconformities WHERE phase='GLOSA' AND ${LIVE_NC}`).v,
      potential: h.get(`SELECT COALESCE(SUM(potential_value),0) v FROM nonconformities WHERE ${openSql}`, ...NC_CLOSED).v,
      recovered: h.get(`SELECT COALESCE(SUM(potential_value),0) v FROM nonconformities WHERE status='Resolvida' AND ${LIVE_NC}`).v,
      billed_total: h.get(`SELECT COALESCE(SUM(total_billed),0) v FROM accounts WHERE ${LA}`).v,
      bySectorOpen: h.all(`SELECT sector label,COUNT(*) qty,SUM(CASE WHEN clock_phase='setor' AND due_at<>'' AND due_at<? THEN 1 ELSE 0 END) overdue FROM nonconformities WHERE ${openSql} GROUP BY sector ORDER BY qty DESC LIMIT 8`, n, ...NC_CLOSED),
      byReason: h.all(`SELECT reason label,COUNT(*) qty FROM nonconformities WHERE ${LIVE_NC} GROUP BY reason ORDER BY qty DESC LIMIT 8`),
      recentEvents: h.all("SELECT * FROM audit_events WHERE entity_type NOT IN ('sistema','user') AND actor NOT IN ('Sistema','Atualização 1.3','Atualização 1.1','Atualização') ORDER BY id DESC LIMIT 8"),
    });
  });

  // ---------- Setores (área Assistência ou Apoio) ----------
  app.get('/api/sectors', (req, res) => {
    res.json(h.all(`SELECT lv.id,lv.value name,lv.area,lv.active,lv.manager_name,lv.manager_phone,
      (SELECT COUNT(*) FROM nonconformities n WHERE n.sector=lv.value) ncs,
      (SELECT COUNT(*) FROM nonconformities n WHERE n.sector=lv.value AND n.status NOT IN ('Resolvida','Encerrada como glosa')) open
      FROM lookup_values lv WHERE lv.kind='sector' ORDER BY lv.active DESC, lv.value`));
  });
  app.post('/api/sectors', requirePerm('settings.manage'), (req, res) => {
    const name = String(req.body?.name || '').trim().toUpperCase(), area = req.body?.area;
    if (!name) return err(res, 400, 'Informe o nome do setor.');
    if (!['Assistência', 'Apoio'].includes(area)) return err(res, 400, 'Escolha a área: Assistência ou Apoio.');
    if (h.get("SELECT id FROM lookup_values WHERE kind='sector' AND value=?", name)) return err(res, 409, 'Esse setor já existe.');
    const mPhone = String(req.body?.manager_phone || '').replace(/\D/g, '');
    if (mPhone && !/^\d{10,13}$/.test(mPhone)) return err(res, 400, 'WhatsApp inválido: informe DDD e número, ex.: (85) 99999-1234.');
    h.run("INSERT INTO lookup_values(kind,value,area,manager_name,manager_phone) VALUES('sector',?,?,?,?)", name, area, String(req.body?.manager_name || '').trim().slice(0, 80), mPhone);
    h.run("INSERT INTO audit_events(entity_type,entity_id,action,details,actor,created_at) VALUES('sector',0,'Setor criado',?,?,?)", `${name} · ${area}`, req.user.full_name, nowDb());
    res.json({ ok: true });
  });
  app.put('/api/sectors/:id', requirePerm('settings.manage'), (req, res) => {
    const sct = h.get("SELECT * FROM lookup_values WHERE kind='sector' AND id=?", Number(req.params.id));
    if (!sct) return err(res, 404, 'Setor não encontrado.');
    const area = req.body?.area ?? sct.area;
    if (!['Assistência', 'Apoio'].includes(area)) return err(res, 400, 'Escolha a área: Assistência ou Apoio.');
    const active = req.body?.active === undefined ? sct.active : (req.body.active ? 1 : 0);
    const mName = req.body?.manager_name === undefined ? (sct.manager_name || '') : String(req.body.manager_name).trim().slice(0, 80);
    const mPhone = req.body?.manager_phone === undefined ? (sct.manager_phone || '') : String(req.body.manager_phone).replace(/\D/g, '');
    if (mPhone && !/^\d{10,13}$/.test(mPhone)) return err(res, 400, 'WhatsApp inválido: informe DDD e número, ex.: (85) 99999-1234.');
    h.run('UPDATE lookup_values SET area=?,active=?,manager_name=?,manager_phone=? WHERE id=?', area, active, mName, mPhone, sct.id);
    h.run("INSERT INTO audit_events(entity_type,entity_id,action,details,actor,created_at) VALUES('sector',?,'Setor alterado',?,?,?)", sct.id, `${sct.value}: área ${sct.area || '—'} → ${area}${active !== sct.active ? (active ? '; reativado' : '; desativado') : ''}`, req.user.full_name, nowDb());
    res.json({ ok: true });
  });

  // ---------- Filtros salvos (por usuário) ----------
  app.get('/api/filters', (req, res) => {
    res.json(h.all('SELECT id,scope,name,query,created_at FROM saved_filters WHERE user_id=? ORDER BY scope,name', req.user.id).map((f) => ({ ...f, query: JSON.parse(f.query || '{}') })));
  });
  app.post('/api/filters', (req, res) => {
    const b = req.body || {};
    const name = String(b.name || '').trim().slice(0, 60);
    if (!name) return err(res, 400, 'Dê um nome ao filtro.');
    if (!['accounts', 'flow'].includes(b.scope)) return err(res, 400, 'Tipo de filtro inválido.');
    const query = Object.fromEntries(Object.entries(b.query || {}).filter(([k, v]) => /^[a-z_]{1,30}$/.test(k) && v !== '' && v !== null && v !== undefined).map(([k, v]) => [k, String(v).slice(0, 120)]));
    if (h.get('SELECT COUNT(*) n FROM saved_filters WHERE user_id=?', req.user.id).n >= 30) return err(res, 400, 'Limite de 30 filtros salvos por usuário.');
    const r = h.run('INSERT INTO saved_filters(user_id,scope,name,query,created_at) VALUES(?,?,?,?,?)', req.user.id, b.scope, name, JSON.stringify(query), nowDb());
    res.json({ ok: true, id: Number(r.lastInsertRowid) });
  });
  app.delete('/api/filters/:id', (req, res) => {
    const r = h.run('DELETE FROM saved_filters WHERE id=? AND user_id=?', Number(req.params.id), req.user.id);
    if (!r.changes) return err(res, 404, 'Filtro não encontrado.');
    res.json({ ok: true });
  });

  app.get('/api/reference-items', (req, res) => {
    const q = '%' + String(req.query.q || '') + '%';
    res.json(h.all('SELECT r.*,g.name group_name FROM reference_items r LEFT JOIN groups_catalog g ON g.id=r.group_id WHERE r.active=1 AND (r.name LIKE ? OR r.code LIKE ?) ORDER BY r.name LIMIT 100', q, q));
  });

  app.get('/api/lists', (req, res) => {
    const o = {};
    for (const k of ['reason', 'sector', 'professional', 'auditor', 'professional_category'])
      o[k] = h.all('SELECT value FROM lookup_values WHERE kind=? AND active=1 ORDER BY value', k).map((x) => x.value);
    o.groups = h.all('SELECT name FROM groups_catalog WHERE active=1 ORDER BY name').map((x) => x.name);
    o.sector_area = Object.fromEntries(h.all("SELECT value,area FROM lookup_values WHERE kind='sector'").map((x) => [x.value, x.area || '']));
    // Responsável e WhatsApp de cada setor: só para quem encaminha (auditoria).
    if (canAll(req.user)) o.sector_contact = Object.fromEntries(h.all("SELECT value,manager_name,manager_phone FROM lookup_values WHERE kind='sector'").map((x) => [x.value, { name: x.manager_name || '', phone: x.manager_phone || '' }]));
    res.json(o);
  });

  app.get('/api/settings', (req, res) => res.json(settings()));
  app.put('/api/settings', requirePerm('settings.manage'), (req, res) => {
    const b = req.body || {};
    const KEYS = ['sla_hours', 'validation_hours', 'workdays', 'work_start', 'work_end', 'holidays', 'session_idle_minutes', 'trash_days', 'justification_value', 'justification_min_chars', 'conv_glosa_inicial', 'conv_glosa_final', 'conv_prazo_recebimento', 'conv_periodo'];
    const before = settings();
    const next = { ...settings(), ...Object.fromEntries(KEYS.filter((k) => k in b).map((k) => [k, String(b[k])])) };
    if (!(Number(next.session_idle_minutes) >= 5 && Number(next.session_idle_minutes) <= 720)) return err(res, 400, 'O tempo de inatividade deve ficar entre 5 e 720 minutos.');
    if (!(Number(next.trash_days) >= 1 && Number(next.trash_days) <= 365)) return err(res, 400, 'O prazo da lixeira deve ficar entre 1 e 365 dias.');
    next.justification_value = String(next.justification_value ?? '150').replace(/\./g, '').replace(',', '.');
    if (!(Number(next.justification_value) >= 0 && Number(next.justification_value) <= 1000000)) return err(res, 400, 'O valor que exige justificativa deve ser um número entre 0 e 1.000.000.');
    if (!(Number.isInteger(Number(next.justification_min_chars)) && Number(next.justification_min_chars) >= 0 && Number(next.justification_min_chars) <= 1000)) return err(res, 400, 'O mínimo de caracteres deve ser um número inteiro entre 0 e 1000.');
    for (const [k, lab, max] of [['conv_glosa_inicial', 'Glosa inicial', 100], ['conv_glosa_final', 'Glosa final', 100], ['conv_prazo_recebimento', 'Prazo médio de recebimento', 3650]]) {
      next[k] = String(next[k] ?? '').trim().replace(',', '.');
      if (next[k] && !(Number(next[k]) >= 0 && Number(next[k]) <= max)) return err(res, 400, `${lab}: informe um número entre 0 e ${max}, ou deixe em branco.`);
    }
    next.conv_periodo = String(next.conv_periodo ?? '').trim().slice(0, 40);
    try { parseCalendar(next); } catch (e) { return err(res, 400, e.message); }
    const holidays = String(next.holidays || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
    const badDate = holidays.find((x) => !/^\d{4}-\d{2}-\d{2}$/.test(x));
    if (badDate) return err(res, 400, `Feriado em formato inválido: "${badDate}". Use AAAA-MM-DD.`);
    if (![next.sla_hours, next.validation_hours].every((v) => Number(v) > 0)) return err(res, 400, 'Os prazos devem ser maiores que zero.');
    next.holidays = holidays.join(', ');
    for (const k of KEYS)
      h.run('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(next[k]));
    h.run("INSERT INTO app_settings(key,value) VALUES('schedule_configured','1') ON CONFLICT(key) DO UPDATE SET value=excluded.value");
    const label = { conv_glosa_inicial: 'Glosa inicial de convênios (%)', conv_glosa_final: 'Glosa final de convênios (%)', conv_prazo_recebimento: 'Prazo médio de recebimento (dias)', conv_periodo: 'Período dos números de convênio', justification_value: 'Valor que exige justificativa', justification_min_chars: 'Mínimo de caracteres da justificativa', sla_hours: 'Prazo do setor (h)', validation_hours: 'Prazo de validação (h)', session_idle_minutes: 'Inatividade (min)', trash_days: 'Prazo da lixeira (dias)' };
    const changed = Object.keys(label).filter((k) => String(before[k] ?? '') !== String(next[k]));
    if (changed.length) h.run("INSERT INTO audit_events(entity_type,entity_id,action,details,actor,created_at) VALUES('settings',0,'Configurações alteradas',?,?,?)", changed.map((k) => `${label[k]}: ${before[k] ?? '—'} → ${next[k]}`).join('; '), req.user.full_name, nowDb());
    res.json({ ok: true, settings: settings() });
  });

  app.get('/api/events', requirePerm('view.all'), (req, res) => res.json(h.all('SELECT * FROM audit_events ORDER BY id DESC LIMIT 200')));
  app.get('/api/notifications', (req, res) => {
    if (canAll(req.user)) return res.json(h.all('SELECT * FROM notifications ORDER BY id DESC LIMIT 100'));
    const s = req.user.sectors;
    res.json(s.length ? h.all(`SELECT * FROM notifications WHERE sector IN (${ph(s)}) ORDER BY id DESC LIMIT 100`, ...s) : []);
  });
  app.get('/api/meta', (req, res) => res.json(meta()));
  app.get('/api/version', (req, res) => res.json({ version: meta().version }));

  app.get('/uploads/:file', (req, res) => {
    const f = path.basename(req.params.file);
    const full = path.join(uploadsDir, f);
    if (!fs.existsSync(full)) return err(res, 404, 'Arquivo não encontrado.');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Somente PDF e imagens abrem no navegador; demais tipos são baixados (evita execução de conteúdo).
    if (!/\.(pdf|png|jpe?g|gif|webp)$/i.test(f)) res.setHeader('Content-Disposition', `attachment; filename="${f}"`);
    res.sendFile(full);
  });
};
