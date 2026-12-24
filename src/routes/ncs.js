'use strict';
const { parseNumber, round2, nowDb, toDbString, fromDbString, businessDue, slaDue, slaMinutes, toIsoDate } = require('../util');
const { NC_TRANSITIONS, NC_CLOSED } = require('../domain');
const { ncScope, mask, canAll, canSeeNc } = require('../access');

module.exports = function ncRoutes(app, { h, d, err, settings, saveUpload, auth, deletions }) {
  const { requirePerm } = auth;
  const deadlineState = (n, nowS) => {
    if (NC_CLOSED.includes(n.status)) return 'encerrado';
    if (n.clock_phase === 'auditoria') return n.validation_due_at && n.validation_due_at < nowS ? 'validacao_vencida' : 'com_auditoria';
    if (n.clock_phase === 'setor' && n.due_at) return n.due_at < nowS ? 'vencido' : 'no_prazo';
    return 'sem_prazo';
  };
  const NC_SELECT = `SELECT n.*,(SELECT u.full_name FROM users u WHERE u.id=n.created_by_id) created_by_name,a.attendance,a.patient,a.audit_status account_status,
    (SELECT lv.area FROM lookup_values lv WHERE lv.kind='sector' AND lv.value=n.sector) area,ai.description item_description,ai.item_date item_date,ai.item_time item_time,ai.quantity item_quantity,ai.billed_total_value item_total_value,ai.billed_unit_value item_unit_value,g.name group_name,ri.name reference_item_name,
    COALESCE(NULLIF((SELECT g2.product_type FROM groups_catalog g2 WHERE g2.id=COALESCE(ai.group_id,n.group_id)),''),'Sem item') product_type,
    (SELECT t.response FROM treatments t WHERE t.nc_id=n.id ORDER BY t.id DESC LIMIT 1) latest_response,
    (SELECT t.attachment FROM treatments t WHERE t.nc_id=n.id ORDER BY t.id DESC LIMIT 1) latest_attachment
    FROM nonconformities n JOIN accounts a ON a.id=n.account_id LEFT JOIN account_items ai ON ai.id=n.account_item_id
    LEFT JOIN groups_catalog g ON g.id=n.group_id LEFT JOIN reference_items ri ON ri.id=n.reference_item_id`;

  /** Regra da justificativa do setor (Administração › Configurações). */
  const rule = () => { const s = settings(); return { value: Number(s.justification_value ?? 150), min: Math.max(0, Math.floor(Number(s.justification_min_chars ?? 50))) }; };
  const needs = (n, r = rule()) => (Number(n.potential_value) > r.value ? 1 : 0);
  const CATEGORIES = ['Enfermagem', 'Médico', 'Farmácia', 'Fisioterapia', 'Psicologia', 'Nutrição', 'Outro'];

  app.get('/api/ncs', (req, res) => {
    const nowS = nowDb();
    const sc = ncScope(req.user);
    const rows = h.all(`${NC_SELECT} WHERE a.deleted_at='' AND ${sc.sql} ORDER BY n.id DESC LIMIT 1000`, ...sc.params);
    const r = rule();
    const pend = new Set(h.all("SELECT target_id FROM deletion_requests WHERE kind='nc' AND status='Pendente'").map((x) => x.target_id));
    res.json(mask(req.user, rows.map((n) => ({ ...n, created_by: n.created_by_name || n.created_by, needs_justification: needs(n, r), deadline_state: deadlineState(n, nowS), pending_deletion: pend.has(n.id) }))));
  });

  app.get('/api/ncs/:id', (req, res) => {
    const sc = ncScope(req.user);
    const n = h.get(`${NC_SELECT} WHERE n.id=? AND a.deleted_at='' AND ${sc.sql}`, Number(req.params.id), ...sc.params);
    if (!n) return err(res, 404, 'Ocorrência não encontrada.');
    if (n.created_by_name) n.created_by = n.created_by_name;
    n.deadline_state = deadlineState(n, nowDb());
    n.needs_justification = needs(n);
    n.treatments = h.all('SELECT * FROM treatments WHERE nc_id=? ORDER BY id', n.id);
    n.events = h.all("SELECT * FROM audit_events WHERE entity_type='nc' AND entity_id=? ORDER BY id", n.id);
    n.pending_deletion = deletions.pendingFor('nc', n.id);
    res.json(mask(req.user, n));
  });

  const loadNc = (res, id, action) => {
    const n = h.get("SELECT n.* FROM nonconformities n JOIN accounts a ON a.id=n.account_id WHERE n.id=? AND a.deleted_at=''", Number(id));
    if (!n) { err(res, 404, 'Ocorrência não encontrada.'); return null; }
    if (action && !NC_TRANSITIONS[action].includes(n.status)) {
      const msg = {
        forward: 'Só é possível encaminhar ocorrências com situação "Aberta".',
        respond: 'O setor só pode responder ocorrências encaminhadas, em tratamento ou devolvidas.',
        reaudit: 'A validação só é possível quando a ocorrência está "Aguardando reauditoria".',
        glosa: 'A glosa é a perda definitiva quando o setor não corrige: só pode ser aplicada a ocorrências já encaminhadas e ainda não encerradas.',
      }[action];
      err(res, 400, `${msg} Situação atual: "${n.status}".`);
      return null;
    }
    return n;
  };

  class Bad extends Error { constructor(code, msg) { super(msg); this.code = code; } }
  /** Valida os dados da NC; lança Bad com a mensagem para o auditor. */
  function checkNc(b, accountId) {
    if (!h.get("SELECT id FROM accounts WHERE id=? AND deleted_at=''", accountId)) throw new Bad(404, 'Conta não encontrada.');
    if (!String(b.reason || '').trim() || !String(b.description || '').trim() || !String(b.sector || '').trim())
      throw new Bad(400, 'Motivo, descrição e setor responsável são obrigatórios.');
    if (!String(b.professional || '').trim()) throw new Bad(400, 'Informe o profissional que gerou a NC (ou "Não identificado").');
    if (!CATEGORIES.includes(String(b.professional_category || ''))) throw new Bad(400, `Informe a categoria do profissional: ${CATEGORIES.join(', ')}.`);
    if (b.professional_category === 'Outro' && !String(b.professional_category_other || '').trim()) throw new Bad(400, 'Categoria "Outro": informe qual é (ex.: Fonoaudiologia).');
    if (!['', 'Baixa', 'Média', 'Alta'].includes(String(b.severity || ''))) throw new Bad(400, 'Gravidade inválida.');
  }
  /** Grava a NC (situação "Aberta" = A encaminhar) e devolve o id. */
  function createNc(b, accountId, user) {
    checkNc(b, accountId);
    const t = nowDb();
    const professional = String(b.professional).trim();
    if (professional !== 'Não identificado') h.run("INSERT OR IGNORE INTO lookup_values(kind,value) VALUES('professional',?)", professional);
    const it = b.account_item_id ? h.get('SELECT * FROM account_items WHERE id=?', Number(b.account_item_id)) : null;
    if (b.account_item_id && (!it || it.account_id !== accountId)) throw new Bad(400, 'O item informado não pertence a esta conta.');
    let gid = it?.group_id || null;
    if (!gid && b.group) { h.run('INSERT OR IGNORE INTO groups_catalog(name) VALUES(?)', b.group); require('../util').typeGroups(h); gid = h.get('SELECT id FROM groups_catalog WHERE name=?', b.group).id; }
    const q = parseNumber(b.quantity, it ? it.quantity : 1);
    if (!(q > 0)) throw new Bad(400, 'A quantidade deve ser maior que zero.');
    // 2.6.5: valor unitário do item; quando só o total foi importado (unitário zerado), usa total ÷ quantidade.
    const unitOf = it ? (Number(it.billed_unit_value) > 0 ? Number(it.billed_unit_value) : (Number(it.quantity) > 0 ? Number(it.billed_total_value || 0) / Number(it.quantity) : 0)) : 0;
    const bv = round2(parseNumber(b.billed_value, unitOf * q));
    const rv = round2(parseNumber(b.reference_value, it ? it.reference_unit_value * q : 0));
    const pv = round2(parseNumber(b.potential_value, bv || rv));
    if (bv < 0 || rv < 0 || pv < 0) throw new Bad(400, 'Os valores não podem ser negativos.');
    const file = b.evidence_base64 ? saveUpload(b.evidence_base64, b.evidence_name, 'evidencia') : '';
    const r = h.run(`INSERT INTO nonconformities(account_id,account_item_id,group_id,reference_item_id,occurrence_type,phase,status,reason,description,sector,professional,quantity,billed_value,reference_value,potential_value,evidence_text,evidence_file,created_by,severity,record_location,professional_category,professional_category_other,created_by_id,created_at,updated_at)
      VALUES(?,?,?,?,?,'NC','Aberta',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      accountId, it?.id || null, gid, b.reference_item_id || it?.reference_item_id || null, b.occurrence_type === 'cobranca_ausente' ? 'cobranca_ausente' : 'cobranca_existente',
      b.reason, b.description, b.sector, professional, q, bv, rv, pv, b.evidence_text || '', file, user.full_name, String(b.severity || ''), String(b.record_location || '').slice(0, 200), b.professional_category, b.professional_category === 'Outro' ? String(b.professional_category_other).trim().slice(0, 80) : '', user.id || null, t, t);
    const id = Number(r.lastInsertRowid);
    if (it && it.item_status !== 'Auditado com NC') h.run("UPDATE account_items SET item_status='Auditado com NC' WHERE id=?", it.id);
    d.log('nc', id, 'Não conformidade registrada', `${b.reason} · ${b.sector} · ${b.professional_category}${b.professional_category === 'Outro' ? ' (' + String(b.professional_category_other).trim() + ')' : ''}: ${professional} · ${pv.toFixed(2)}`);
    return id;
  }
  const fail = (res, e) => err(res, e.code || 400, e.message);

  app.post('/api/ncs', requirePerm('audit.items'), (req, res) => {
    try {
      const b = req.body || {}, accountId = Number(b.account_id);
      const id = h.tx(() => createNc(b, accountId, req.user));
      d.recomputeAccount(accountId);
      res.json({ ok: true, id });
    } catch (e) { fail(res, e); }
  });

  /** Item não cobrado: inclui o item na conta e gera a NC de cobrança ausente, juntos. */
  app.post('/api/ncs/missing-item', requirePerm('audit.items'), (req, res) => {
    try {
      if (!req.user.permissions.includes('accounts.manage')) return err(res, 403, 'Seu usuário não tem permissão para incluir itens na conta.');
      const b = req.body || {}, accountId = Number(b.account_id), item = b.item || {}, nc = b.nc || {};
      const description = String(item.description || '').trim();
      if (!description) return err(res, 400, 'Descrição do item obrigatória.');
      const qty = parseNumber(item.quantity, 1), unit = parseNumber(item.billed_unit_value, 0);
      if (!(qty > 0)) return err(res, 400, 'A quantidade deve ser maior que zero.');
      if (unit < 0) return err(res, 400, 'O valor unitário não pode ser negativo.');
      checkNc(nc, accountId);
      const t = nowDb();
      const out = h.tx(() => {
        const groupName = String(item.group || 'Não classificado');
        h.run('INSERT OR IGNORE INTO groups_catalog(name) VALUES(?)', groupName); require('../util').typeGroups(h);
        const g = h.get('SELECT id FROM groups_catalog WHERE name=?', groupName);
        const itemDate = toIsoDate(item.item_date) || new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
        const r = h.run("INSERT INTO account_items(account_id,code,description,group_id,quantity,billed_unit_value,reference_unit_value,billed_total_value,usage_sector,item_status,source,added_by,created_at,item_date) VALUES(?,?,?,?,?,?,0,?,?,'Não auditado','manual',?,?,?)",
          accountId, String(item.code || ''), description, g.id, qty, unit, round2(qty * unit), String(item.usage_sector || ''), req.user.full_name, t, itemDate);
        const itemId = Number(r.lastInsertRowid);
        d.log('account_item', itemId, 'Item não cobrado incluído', `${description} · qtd ${qty} · unit ${unit.toFixed(2)}`);
        const ncId = createNc({ ...nc, account_item_id: itemId, occurrence_type: 'cobranca_ausente', quantity: qty }, accountId, req.user);
        d.recalcTotal(accountId);
        return { item_id: itemId, nc_id: ncId };
      });
      d.recomputeAccount(accountId);
      if (b.forward) { const n = h.get('SELECT * FROM nonconformities WHERE id=?', out.nc_id); const cfg = settings(); if (cfg.schedule_configured === '1') { forwardNc(n, cfg); d.recomputeAccount(accountId); out.forwarded = true; } }
      res.json({ ok: true, ...out });
    } catch (e) { fail(res, e); }
  });

  function forwardNc(n, cfg) {
      const t = nowDb();
      const remaining = Number(n.treatment_remaining_minutes) > 0 ? Number(n.treatment_remaining_minutes) : Number(cfg.sla_hours || 24) * 60;
      const due = toDbString(slaDue(new Date(), remaining, cfg));
      h.run("UPDATE nonconformities SET status='Encaminhada',sent_at=?,due_at=?,treatment_remaining_minutes=?,clock_phase='setor',updated_at=? WHERE id=?", t, due, remaining, t, n.id);
      h.run('INSERT INTO notifications(sector,nc_id,message,created_at) VALUES(?,?,?,?)', n.sector, n.id, `Nova pendência #${n.id} encaminhada para ${n.sector}`, t);
      d.log('nc', n.id, 'Encaminhada ao setor', `Setor: ${n.sector}; prazo (UTC): ${due}; saldo: ${remaining} min úteis`);
      return { due, remaining };
  }
  const calendarOk = (res, cfg) => { if (cfg.schedule_configured !== '1') { err(res, 400, 'Configure o calendário do SLA (Configurações) antes de encaminhar.'); return false; } return true; };

  app.post('/api/ncs/forward', requirePerm('ncs.workflow'), (req, res) => {
    try {
      const cfg = settings();
      if (!calendarOk(res, cfg)) return;
      const n = loadNc(res, req.body?.nc_id, 'forward'); if (!n) return;
      const r = forwardNc(n, cfg);
      d.recomputeAccount(n.account_id);
      res.json({ ok: true, due_at: r.due, remaining_minutes: r.remaining });
    } catch (e) { err(res, 400, e.message); }
  });

  /** Encaminha de uma vez todas as NCs "Aberta" da conta. */
  app.post('/api/ncs/forward-all', requirePerm('ncs.workflow'), (req, res) => {
    try {
      const cfg = settings();
      if (!calendarOk(res, cfg)) return;
      const accountId = Number(req.body?.account_id);
      const list = h.all("SELECT n.* FROM nonconformities n JOIN accounts a ON a.id=n.account_id WHERE n.account_id=? AND a.deleted_at='' AND n.status='Aberta'", accountId);
      h.tx(() => { for (const n of list) forwardNc(n, cfg); d.recomputeAccount(accountId); });
      res.json({ ok: true, forwarded: list.length });
    } catch (e) { err(res, 400, e.message); }
  });

  /** Encaminha várias NCs de uma vez (etapa "A encaminhar"). */
  app.post('/api/ncs/forward-many', requirePerm('ncs.workflow'), (req, res) => {
    try {
      const cfg = settings();
      if (!calendarOk(res, cfg)) return;
      const ids = [...new Set((req.body?.ids || []).map(Number).filter(Boolean))].slice(0, 500);
      if (!ids.length) return err(res, 400, 'Selecione ao menos uma NC.');
      const list = h.all(`SELECT n.* FROM nonconformities n JOIN accounts a ON a.id=n.account_id WHERE a.deleted_at='' AND n.status='Aberta' AND n.id IN (${ids.map(() => '?').join(',')})`, ...ids);
      h.tx(() => { for (const n of list) forwardNc(n, cfg); for (const a of new Set(list.map((n) => n.account_id))) d.recomputeAccount(a); });
      res.json({ ok: true, forwarded: list.length, skipped: ids.length - list.length });
    } catch (e) { err(res, 400, e.message); }
  });

  /** Setor responde e envia a NC para validação da auditoria (usado no envio individual e em lote). */
  function sendToValidation(n, user, response, attachment) {
    const cfg = settings(), t = nowDb(), now = new Date();
    const start = fromDbString(n.sent_at) || now;
    const consumed = slaMinutes(start, now, cfg);
    const base = Number(n.treatment_remaining_minutes) > 0 ? Number(n.treatment_remaining_minutes) : Number(cfg.sla_hours || 24) * 60;
    const remaining = Math.max(0, base - consumed);
    const validationDue = toDbString(businessDue(now, Number(cfg.validation_hours || 4) * 60, cfg));
    const onTime = !n.due_at || t <= n.due_at;
    h.run('INSERT INTO treatments(nc_id,response,attachment,created_by,created_at) VALUES(?,?,?,?,?)', n.id, response, attachment || '', `${user.full_name} (${n.sector})`, t);
    h.run("UPDATE nonconformities SET status='Aguardando reauditoria',treatment_remaining_minutes=?,validation_due_at=?,clock_phase='auditoria',responded_at=?,updated_at=? WHERE id=?", remaining, validationDue, t, t, n.id);
    d.log('nc', n.id, 'Setor informou regularização', `${onTime ? 'Dentro do prazo' : 'Após o prazo'}; saldo do setor: ${remaining} min; validação até (UTC) ${validationDue}. ${response}`);
    d.recomputeAccount(n.account_id);
    return { validationDue, remaining, onTime };
  }

  /** 2.7.0: envia várias NCs selecionadas para validação de uma vez (só as que não exigem justificativa individual). */
  app.post('/api/ncs/respond-many', requirePerm('ncs.respond'), (req, res) => {
    try {
      const ids = [...new Set((req.body?.ids || []).map(Number).filter(Boolean))].slice(0, 300);
      if (!ids.length) return err(res, 400, 'Selecione ao menos uma NC.');
      const response = String(req.body?.response || '').replace(/\s+/g, ' ').trim().slice(0, 300) || 'Corrigido pelo setor';
      const r = rule();
      const sent = [], skipped = [];
      h.tx(() => {
        for (const id of ids) {
          const n = h.get("SELECT n.* FROM nonconformities n JOIN accounts a ON a.id=n.account_id WHERE n.id=? AND a.deleted_at=''", id);
          if (!n) { skipped.push({ id, why: 'não encontrada' }); continue; }
          if (!NC_TRANSITIONS.respond.includes(n.status)) { skipped.push({ id, why: `situação "${n.status}"` }); continue; }
          if (!canAll(req.user) && !canSeeNc(req.user, n)) { skipped.push({ id, why: 'fora dos seus setores/categorias' }); continue; }
          if (needs(n, r)) { skipped.push({ id, why: 'exige justificativa individual' }); continue; }
          sendToValidation(n, req.user, response, '');
          sent.push(id);
        }
      });
      res.json({ ok: true, sent: sent.length, skipped });
    } catch (e) { err(res, 400, e.message); }
  });

  /** 2.7.0: editar NC (em vez de excluir). Antes de enviar ao setor: livre; depois, só a auditoria; histórico guarda antes/depois. */
  app.put('/api/ncs/:id', requirePerm('audit.items'), (req, res) => {
    try {
      const n = h.get("SELECT n.* FROM nonconformities n JOIN accounts a ON a.id=n.account_id WHERE n.id=? AND a.deleted_at=''", Number(req.params.id));
      if (!n) return err(res, 404, 'Ocorrência não encontrada.');
      if (['Resolvida', 'Encerrada como glosa'].includes(n.status)) return err(res, 400, 'NC encerrada não pode ser editada.');
      const b = req.body || {};
      const sentToSector = n.status !== 'Aberta';
      if (sentToSector && !canAll(req.user)) return err(res, 403, 'Depois de enviada ao setor, só a auditoria pode editar esta NC.');
      const q = b.quantity === undefined || b.quantity === '' ? Number(n.quantity) : parseNumber(b.quantity, NaN);
      if (!(q > 0)) return err(res, 400, 'A quantidade deve ser maior que zero.');
      const reason = String(b.reason ?? n.reason).trim(), description = String(b.description ?? n.description).trim();
      if (!reason || !description) return err(res, 400, 'Motivo e descrição são obrigatórios.');
      const sev = String(b.severity ?? n.severity ?? '');
      if (!['', 'Baixa', 'Média', 'Alta'].includes(sev)) return err(res, 400, 'Gravidade inválida.');
      // Valor: se a quantidade mudou e o valor não foi informado, mantém o valor unitário.
      const qChanged = q !== Number(n.quantity);
      let bv = b.billed_value === undefined || b.billed_value === '' ? (qChanged && Number(n.quantity) > 0 ? round2(Number(n.billed_value) / Number(n.quantity) * q) : Number(n.billed_value)) : round2(parseNumber(b.billed_value, NaN));
      if (!(bv >= 0)) return err(res, 400, 'Valor inválido.');
      let pv = b.potential_value === undefined || b.potential_value === '' ? (qChanged && Number(n.quantity) > 0 ? round2(Number(n.potential_value) / Number(n.quantity) * q) : Number(n.potential_value)) : round2(parseNumber(b.potential_value, NaN));
      if (!(pv >= 0)) return err(res, 400, 'Valor potencial inválido.');
      const diffs = [];
      const chk = (label, a, c, fmt = (x) => x) => { if (String(a) !== String(c)) diffs.push(`${label}: ${fmt(a)} → ${fmt(c)}`); };
      chk('quantidade', Number(n.quantity), q); chk('valor', Number(n.billed_value).toFixed(2), bv.toFixed(2)); chk('valor potencial', Number(n.potential_value).toFixed(2), pv.toFixed(2));
      chk('motivo', n.reason, reason); chk('descrição', n.description, description); chk('gravidade', n.severity || '—', sev || '—');
      if (!diffs.length) return res.json({ ok: true, changed: 0 });
      h.tx(() => {
        h.run('UPDATE nonconformities SET quantity=?,billed_value=?,potential_value=?,reason=?,description=?,severity=?,updated_at=? WHERE id=?', q, bv, pv, reason, description, sev, nowDb(), n.id);
        d.log('nc', n.id, 'NC editada', diffs.join(' · '));
        d.recomputeAccount(n.account_id);
      });
      res.json({ ok: true, changed: diffs.length });
    } catch (e) { err(res, 400, e.message); }
  });

  app.post('/api/ncs/respond', requirePerm('ncs.respond'), (req, res) => {
    try {
      const b = req.body || {};
      const n = loadNc(res, b.nc_id, 'respond'); if (!n) return;
      if (!canAll(req.user) && !canSeeNc(req.user, n)) return err(res, 403, `Esta NC é do setor ${n.sector}; seu usuário responde apenas por: ${req.user.sectors.join(', ') || 'nenhum setor'}.`);
      // Acima do valor configurado o setor justifica (mínimo de caracteres configurado); o anexo é opcional.
      const r = rule();
      b.response = String(b.response || '').replace(/\s+/g, ' ').trim();
      if (needs(n, r) && b.response.length < r.min)
        return err(res, 400, `Esta NC exige justificativa com pelo menos ${r.min} caracteres (escritos: ${b.response.length}).`);
      if (!needs(n, r) && b.response.length > 300) return err(res, 400, `A descrição breve aceita até 300 caracteres (escritos: ${b.response.length}).`);
      if (!b.response) b.response = 'Corrigido pelo setor';
      const f = b.attachment_base64 ? saveUpload(b.attachment_base64, b.attachment_name, 'tratativa') : '';
      const { validationDue, remaining, onTime } = sendToValidation(n, req.user, b.response, f);
      res.json({ ok: true, validation_due_at: validationDue, remaining_treatment_minutes: remaining, on_time: onTime });
    } catch (e) { err(res, 400, e.message); }
  });

  app.post('/api/ncs/reaudit', requirePerm('ncs.workflow'), (req, res) => {
    try {
      const b = req.body || {};
      const n = loadNc(res, b.nc_id, 'reaudit'); if (!n) return;
      const t = nowDb();
      if (b.approved) {
        h.run("UPDATE nonconformities SET status='Resolvida',resolved_at=?,validation_due_at='',clock_phase='encerrado',updated_at=? WHERE id=?", t, t, n.id);
        d.log('nc', n.id, 'Validada pela auditoria (solucionada)', b.note || 'Sem observação');
      } else {
        if (!String(b.note || '').trim()) return err(res, 400, 'Informe o motivo da devolução.');
        const due = toDbString(slaDue(new Date(), Number(n.treatment_remaining_minutes || 0), settings()));
        h.run("UPDATE nonconformities SET status='Devolvida',sent_at=?,due_at=?,validation_due_at='',clock_phase='setor',updated_at=? WHERE id=?", t, due, t, n.id);
        d.log('nc', n.id, 'Auditoria devolveu ao setor; prazo retomado', `Saldo preservado: ${n.treatment_remaining_minutes} min. ${b.note}`);
      }
      d.recomputeAccount(n.account_id);
      res.json({ ok: true });
    } catch (e) { err(res, 400, e.message); }
  });

  app.post('/api/ncs/glosa', requirePerm('ncs.glosa'), (req, res) => {
    const b = req.body || {};
    if (!String(b.note || '').trim()) return err(res, 400, 'Justificativa do auditor obrigatória para classificar como glosa.');
    const n = loadNc(res, b.nc_id, 'glosa'); if (!n) return;
    const t = nowDb();
    h.run("UPDATE nonconformities SET phase='GLOSA',status='Encerrada como glosa',clock_phase='encerrado',resolved_at=?,validation_due_at='',updated_at=? WHERE id=?", t, t, n.id);
    d.log('nc', n.id, 'Auditor classificou como glosa (perda definitiva)', b.note);
    d.recomputeAccount(n.account_id);
    res.json({ ok: true });
  });
};
