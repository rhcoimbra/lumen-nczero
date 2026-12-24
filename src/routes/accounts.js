'use strict';
const { normalizeAttendance, parseNumber, round2, nowDb, toDbString, toIsoDate } = require('../util');
const { QUEUES, ITEM_STATUS, NC_CLOSED, ACCOUNT, ph } = require('../domain');
const { accountScope, ncScope, canSeeNc, mask } = require('../access');

module.exports = function accountsRoutes(app, { h, d, err, auth }) {
  const { requirePerm } = auth;
  const LIVE = "a.deleted_at=''";
  const NO_SECTOR = 'Setor não informado';
  const ACCOUNT_COLS = `a.*,
    COALESCE((SELECT u.full_name FROM users u WHERE u.id=a.last_import_by_id), NULLIF(a.last_import_by,'')) last_import_by_name,
    (SELECT COUNT(*) FROM account_items i WHERE i.account_id=a.id) items_total,
    (SELECT COUNT(*) FROM account_items i WHERE i.account_id=a.id AND i.item_status<>'Não auditado') items_audited,
    (SELECT COUNT(*) FROM account_items i WHERE i.account_id=a.id AND i.item_status='Não auditado') items_pending,
    (SELECT MAX(i.created_at) FROM account_items i WHERE i.account_id=a.id AND i.item_status='Não auditado') pending_since,
    (SELECT COUNT(*) FROM account_items i WHERE i.account_id=a.id AND i.missing_in_last_pdf=1) items_missing,
    (SELECT COUNT(*) FROM account_items i WHERE i.account_id=a.id AND i.source='pdf' AND i.item_status='Não auditado' AND (
      EXISTS(SELECT 1 FROM account_days ad WHERE ad.account_id=i.account_id AND ad.day=i.item_date AND i.created_at>ad.audited_at)
      OR EXISTS(SELECT 1 FROM account_day_sectors sd WHERE sd.account_id=i.account_id AND sd.day=i.item_date AND sd.sector=COALESCE(NULLIF(TRIM(i.usage_sector),''),'${NO_SECTOR}') AND i.created_at>sd.audited_at))) retro_items,
    (SELECT COUNT(*) FROM nonconformities n WHERE n.account_id=a.id AND n.status NOT IN (${ph(NC_CLOSED)})) nc_open,
    (SELECT COUNT(*) FROM nonconformities n WHERE n.account_id=a.id AND n.clock_phase='setor' AND n.due_at<>'' AND n.due_at<?) nc_overdue,
    (SELECT COUNT(*) FROM nonconformities n WHERE n.account_id=a.id AND n.status='Aberta') nc_unsent`;
  const colParams = () => [...NC_CLOSED, nowDb()];

  /** Data do lançamento informada no item manual (padrão: hoje em Brasília). null = inválida. */
  const itemDateOf = (v) => { if (!v) return new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); const x = toIsoDate(v); return x || null; };
  const liveAccount = (id) => h.get("SELECT * FROM accounts WHERE id=? AND deleted_at=''", Number(id));
  /** Conflito de atendimento já existente (inclusive na lixeira). */
  function conflict(res, att) {
    const ex = h.get('SELECT id,attendance,deleted_at FROM accounts WHERE attendance=?', att);
    if (!ex) return false;
    if (ex.deleted_at) res.status(409).json({ error: `O atendimento ${ex.attendance} está na lixeira.`, in_trash: true, trash_account_id: ex.id, existing_attendance: ex.attendance });
    else res.status(409).json({ error: `Já existe uma conta com o atendimento ${ex.attendance}.`, existing_attendance: ex.attendance });
    return true;
  }

  app.get('/api/accounts', (req, res) => {
    const q = String(req.query.q || '').trim();
    const qn = normalizeAttendance(q);
    const stage = String(req.query.stage || '');
    const sc = accountScope(req.user);
    const where = [LIVE, sc.sql, '(a.attendance LIKE ? OR a.attendance_raw LIKE ? OR a.guide_number LIKE ? OR a.patient LIKE ?)'];
    const params = [...sc.params, `%${qn}%`, `%${q}%`, `%${q}%`, `%${q}%`];
    if (QUEUES[stage]) { where.push(`a.audit_status IN (${ph(QUEUES[stage])})`); params.push(...QUEUES[stage]); }
    if (stage === 'pending') where.push("(EXISTS(SELECT 1 FROM account_items i WHERE i.account_id=a.id AND i.item_status='Não auditado') OR EXISTS(SELECT 1 FROM account_items i WHERE i.account_id=a.id AND i.missing_in_last_pdf=1))");
    // Filtros da lista de contas (1.4)
    const qq = req.query;
    const dateCol = { admission: 'a.admission_date', discharge: 'a.discharge_date', import: 'substr(a.created_at,1,10)' }[qq.date_field];
    if (dateCol && toIsoDate(qq.from)) { where.push(`${dateCol}<>'' AND ${dateCol}>=?`); params.push(toIsoDate(qq.from)); }
    if (dateCol && toIsoDate(qq.to)) { where.push(`${dateCol}<>'' AND ${dateCol}<=?`); params.push(toIsoDate(qq.to)); }
    if (qq.insurer) { where.push('a.insurer=?'); params.push(String(qq.insurer)); }
    if (qq.modality) { where.push(qq.modality === 'none' ? "a.modality=''" : 'a.modality=?'); if (qq.modality !== 'none') params.push(String(qq.modality)); }
    if (qq.stay === 'internado') where.push("a.discharge_date=''");
    if (qq.stay === 'alta') where.push("a.discharge_date<>''");
    if (qq.usage_sector) { where.push('EXISTS(SELECT 1 FROM account_items i WHERE i.account_id=a.id AND i.usage_sector=?)'); params.push(String(qq.usage_sector)); }
    const AUD = "COALESCE((SELECT u.full_name FROM users u WHERE u.id=n.created_by_id), n.created_by)";
    if (qq.auditor) { where.push(`EXISTS(SELECT 1 FROM nonconformities n WHERE n.account_id=a.id AND ${AUD}=?)`); params.push(String(qq.auditor)); }
    const IMP = "COALESCE((SELECT u.full_name FROM users u WHERE u.id=a.last_import_by_id), NULLIF(a.last_import_by,''))";
    if (qq.import_by === '__none') where.push(`${IMP} IS NULL`);
    else if (qq.import_by) { where.push(`${IMP}=?`); params.push(String(qq.import_by)); }
    // 2.7.0: ordem escolhida pelo cabeçalho da lista (padrão: mais recentemente atualizadas).
    const SORTS = { patient: 'a.patient COLLATE NOCASE', attendance: 'CAST(a.attendance AS INTEGER)', insurer: 'a.insurer COLLATE NOCASE', admission: "NULLIF(a.admission_date,'')", discharge: "NULLIF(a.discharge_date,'')", total: 'a.total_billed', imported: 'a.last_import_at', progress: 'CASE WHEN items_total=0 THEN 0 ELSE 1.0*items_audited/items_total END', updated: 'a.updated_at' };
    const dirSql = req.query.dir === 'asc' ? 'ASC' : 'DESC';
    const orderSql = SORTS[req.query.sort] ? `${SORTS[req.query.sort]} ${dirSql}, a.id DESC` : 'a.updated_at DESC, a.id DESC';
    const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 300));
    res.json(mask(req.user, h.all(`SELECT ${ACCOUNT_COLS} FROM accounts a WHERE ${where.join(' AND ')} ORDER BY ${orderSql} LIMIT ${limit}`, ...colParams(), ...params)));
  });

  app.get('/api/accounts-facets', requirePerm('view.all'), (req, res) => {
    const col = (sql) => h.all(sql).map((r) => r.v).filter(Boolean);
    res.json({
      insurer: col("SELECT DISTINCT insurer v FROM accounts WHERE deleted_at='' ORDER BY 1"),
      usage_sector: col("SELECT DISTINCT i.usage_sector v FROM account_items i JOIN accounts a ON a.id=i.account_id WHERE a.deleted_at='' ORDER BY 1"),
      auditor: col("SELECT DISTINCT COALESCE((SELECT u.full_name FROM users u WHERE u.id=n.created_by_id), n.created_by) v FROM nonconformities n JOIN accounts a ON a.id=n.account_id WHERE a.deleted_at='' ORDER BY 1"),
      import_by: col("SELECT DISTINCT COALESCE((SELECT u.full_name FROM users u WHERE u.id=a.last_import_by_id), NULLIF(a.last_import_by,'')) v FROM accounts a WHERE a.deleted_at='' ORDER BY 1"),
    });
  });

  app.put('/api/accounts/:id', requirePerm('accounts.manage'), (req, res) => {
    const a = liveAccount(req.params.id);
    if (!a) return err(res, 404, 'Conta não encontrada.');
    const b = req.body || {};
    if (b.modality !== undefined && !['Conta aberta', 'Pacote'].includes(b.modality)) return err(res, 400, 'Modalidade inválida: escolha Conta aberta ou Pacote.');
    const modality = b.modality ?? a.modality;
    h.run('UPDATE accounts SET modality=?,updated_at=? WHERE id=?', modality, nowDb(), a.id);
    if (modality !== a.modality) d.log('account', a.id, 'Modalidade da conta definida', `${a.modality || 'Não informada'} → ${modality}`);
    res.json({ ok: true });
  });

  app.get('/api/queues', (req, res) => {
    const sc = accountScope(req.user);
    const out = {};
    out.accounts = h.get(`SELECT COUNT(*) n FROM accounts a WHERE ${LIVE} AND ${sc.sql}`, ...sc.params).n;
    out.items_pending = req.user.permissions.includes('view.all') ? h.get("SELECT COUNT(*) n FROM account_items i JOIN accounts a ON a.id=i.account_id WHERE a.deleted_at='' AND i.item_status='Não auditado'").n : null;
    const ns = ncScope(req.user, 'n');
    const openNc = `n.status NOT IN ('Resolvida','Encerrada como glosa') AND n.account_id IN (SELECT id FROM accounts WHERE deleted_at='')`;
    out.pending = h.get(`SELECT COUNT(*) n FROM nonconformities n WHERE ${openNc} AND ${ns.sql}`, ...ns.params).n;
    out.missing = h.get(`SELECT COUNT(*) n FROM nonconformities n WHERE ${openNc} AND n.occurrence_type='cobranca_ausente' AND ${ns.sql}`, ...ns.params).n;
    out.overdue = h.get(`SELECT COUNT(*) n FROM nonconformities n WHERE ${openNc} AND n.clock_phase='setor' AND n.due_at<>'' AND n.due_at<? AND ${ns.sql}`, nowDb(), ...ns.params).n;
    // Caixa "Encaminhadas aos setores": NCs já encaminhadas.
    const box = (w, ...p) => h.get(`SELECT COUNT(*) n FROM nonconformities n WHERE n.account_id IN (SELECT id FROM accounts WHERE deleted_at='') AND ${ns.sql} AND ${w}`, ...ns.params, ...p).n;
    out.inbox_setor = box("n.status IN ('Encaminhada','Em tratamento','Devolvida')");
    out.inbox_overdue = box("n.clock_phase='setor' AND n.due_at<>'' AND n.due_at<?", nowDb());
    out.inbox_validation = box("n.status='Aguardando reauditoria'");
    // Fluxo da 1.6: quantidades de cada etapa.
    out.flow_audit = req.user.permissions.includes('view.all') ? h.get("SELECT COUNT(*) n FROM accounts a WHERE a.deleted_at='' AND (EXISTS(SELECT 1 FROM account_items i WHERE i.account_id=a.id AND i.item_status='Não auditado') OR EXISTS(SELECT 1 FROM account_items i WHERE i.account_id=a.id AND i.missing_in_last_pdf=1))").n : null;
    out.flow_forward = req.user.permissions.includes('view.all') ? box("n.status='Aberta'") : null;
    out.flow_correction = box("n.status IN ('Encaminhada','Em tratamento','Devolvida')");
    out.flow_correction_overdue = out.inbox_overdue;
    out.flow_validation = out.inbox_validation;
    out.flow_solved = box("n.status='Resolvida'");
    out.flow_glosa = box("n.status='Encerrada como glosa'");
    // 2.3: fluxo por perfil. Total do hospital em auditoria (só a quantidade), NCs a receber (só a quantidade),
    // concluídas no mês e validações atrasadas.
    out.flow_audit_total = h.get("SELECT COUNT(*) n FROM accounts a WHERE a.deleted_at='' AND (EXISTS(SELECT 1 FROM account_items i WHERE i.account_id=a.id AND i.item_status='Não auditado') OR EXISTS(SELECT 1 FROM account_items i WHERE i.account_id=a.id AND i.missing_in_last_pdf=1))").n;
    const mySecs = req.user.sectors || [];
    out.flow_incoming = req.user.permissions.includes('view.all') ? out.flow_forward : mySecs.length ? h.get(`SELECT COUNT(*) n FROM nonconformities n WHERE n.account_id IN (SELECT id FROM accounts WHERE deleted_at='') AND n.status='Aberta' AND n.sector IN (${ph(mySecs)})`, ...mySecs).n : 0;
    const month0 = (() => { const t = new Date(Date.now() - 3 * 3600e3); t.setUTCDate(1); t.setUTCHours(0, 0, 0, 0); return new Date(t.getTime() + 3 * 3600e3).toISOString().slice(0, 19).replace('T', ' '); })();
    out.flow_solved_month = box("n.status='Resolvida' AND n.resolved_at>=?", month0);
    out.flow_glosa_month = box("n.status='Encerrada como glosa' AND n.resolved_at>=?", month0);
    out.flow_validation_late = box("n.status='Aguardando reauditoria' AND n.validation_due_at<>'' AND n.validation_due_at<?", nowDb());
    out.flow_correction_by_sector = h.all(`SELECT n.sector s,COUNT(*) c,SUM(CASE WHEN n.clock_phase='setor' AND n.due_at<>'' AND n.due_at<? THEN 1 ELSE 0 END) late FROM nonconformities n WHERE n.account_id IN (SELECT id FROM accounts WHERE deleted_at='') AND ${ns.sql} AND n.status IN ('Encaminhada','Em tratamento','Devolvida') GROUP BY n.sector ORDER BY c DESC LIMIT 6`, nowDb(), ...ns.params);
    out.catalog_review = req.user.permissions.includes('settings.manage') ? (() => { const c = require('../catalog').makeCatalog(h).pending(); return c.sectors + c.groups; })() : null;
    out.deletions = req.user.permissions.includes('ncs.delete.approve') || req.user.permissions.includes('users.manage') ? h.get("SELECT COUNT(*) n FROM deletion_requests WHERE status='Pendente'").n : null;
    out.trash = req.user.permissions.includes('accounts.delete') ? h.get("SELECT COUNT(*) n FROM accounts WHERE deleted_at<>''").n : null;
    res.json(out);
  });

  app.get('/api/accounts/:attendance', (req, res) => {
    const key = normalizeAttendance(req.params.attendance);
    const sc = accountScope(req.user);
    const a = h.get(`SELECT ${ACCOUNT_COLS} FROM accounts a WHERE ${LIVE} AND (a.attendance=? OR a.attendance_raw=?) AND ${sc.sql}`, ...colParams(), key, String(req.params.attendance).trim(), ...sc.params);
    if (!a) return err(res, 404, `Atendimento ${req.params.attendance} não encontrado.`);
    const items = h.all("SELECT ai.*,g.name group_name,COALESCE(NULLIF(g.product_type,''),'Outros') product_type,"+'ri.name reference_name,(SELECT COUNT(*) FROM nonconformities n WHERE n.account_item_id=ai.id) nc_count FROM account_items ai LEFT JOIN groups_catalog g ON g.id=ai.group_id LEFT JOIN reference_items ri ON ri.id=ai.reference_item_id WHERE ai.account_id=? ORDER BY ai.id', a.id);
    let ncs = h.all('SELECT n.*,ai.description item_description,g.name group_name,ri.name reference_item_name FROM nonconformities n LEFT JOIN account_items ai ON ai.id=n.account_item_id LEFT JOIN groups_catalog g ON g.id=n.group_id LEFT JOIN reference_items ri ON ri.id=n.reference_item_id WHERE n.account_id=? ORDER BY n.id DESC', a.id);
    if (!req.user.permissions.includes('view.all')) ncs = ncs.filter((n) => canSeeNc(req.user, n));
    const events = req.user.permissions.includes('view.all') ? h.all(`SELECT * FROM audit_events WHERE (entity_type='account' AND entity_id=?)
      OR (entity_type='account_item' AND entity_id IN (SELECT id FROM account_items WHERE account_id=?))
      OR (entity_type='nc' AND entity_id IN (SELECT id FROM nonconformities WHERE account_id=?)) ORDER BY id DESC LIMIT 200`, a.id, a.id, a.id) : [];
    const pend = new Set(h.all("SELECT target_id FROM deletion_requests WHERE kind='nc' AND status='Pendente' AND account_id=?", a.id).map((r) => r.target_id));
    ncs = ncs.map((n) => ({ ...n, pending_deletion: pend.has(n.id) }));
    const days = h.all('SELECT day,audited_at,audited_by FROM account_days WHERE account_id=?', a.id);
    const day_sectors = h.all('SELECT day,sector,audited_at,audited_by FROM account_day_sectors WHERE account_id=?', a.id);
    res.json(mask(req.user, { account: a, items, ncs, events, days, day_sectors }));
  });

  app.post('/api/accounts', requirePerm('accounts.manage'), (req, res) => {
    const b = req.body || {}, t = nowDb();
    const raw = String(b.attendance || '').trim(), att = normalizeAttendance(raw), patient = String(b.patient || '').trim();
    if (!att || !patient) return err(res, 400, 'Número do atendimento e paciente são obrigatórios.');
    if (!['Conta aberta', 'Pacote'].includes(b.modality)) return err(res, 400, 'Informe a modalidade da conta: Conta aberta ou Pacote.');
    if (conflict(res, att)) return;
    const r = h.run('INSERT INTO accounts(attendance,attendance_raw,patient,insurer,account_type,modality,admission_date,discharge_date,total_billed,audit_status,source,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,0,?,?,?,?)',
      att, raw, patient, b.insurer || '', b.account_type || '', b.modality, toIsoDate(b.admission_date), toIsoDate(b.discharge_date), ACCOUNT.WAITING, 'manual', t, t);
    const id = Number(r.lastInsertRowid);
    d.log('account', id, 'Conta cadastrada manualmente', att);
    res.json({ ok: true, id, attendance: att });
  });

  // ---------- Itens ----------
  app.post('/api/account-items', requirePerm('accounts.manage'), (req, res) => {
    try {
      const b = req.body || {}, t = nowDb();
      const accountId = Number(b.account_id);
      if (!liveAccount(accountId)) return err(res, 404, 'Conta não encontrada.');
      const description = String(b.description || '').trim();
      if (!description) return err(res, 400, 'Descrição do item obrigatória.');
      const qty = parseNumber(b.quantity, 1);
      if (!(qty > 0)) return err(res, 400, 'A quantidade deve ser maior que zero.');
      const unit = parseNumber(b.billed_unit_value, 0);
      if (unit < 0) return err(res, 400, 'O valor unitário não pode ser negativo.');
      const groupName = String(b.group || 'Não classificado');
      h.run('INSERT OR IGNORE INTO groups_catalog(name) VALUES(?)', groupName); require('../util').typeGroups(h);
      const g = h.get('SELECT id FROM groups_catalog WHERE name=?', groupName);
      const itemDate = itemDateOf(b.item_date);
      if (itemDate === null) return err(res, 400, 'Data do lançamento inválida.');
      const ref = b.reference_item_id ? h.get('SELECT * FROM reference_items WHERE id=?', b.reference_item_id) : null;
      const r = h.run('INSERT INTO account_items(account_id,reference_item_id,code,description,group_id,quantity,billed_unit_value,reference_unit_value,billed_total_value,usage_sector,item_status,source,added_by,created_at,item_date) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        accountId, ref?.id || null, b.code || ref?.code || '', description, g.id, qty, unit, parseNumber(b.reference_unit_value, ref?.reference_value || 0), round2(qty * unit), String(b.usage_sector || ''), 'Não auditado', 'manual', req.user.full_name, t, itemDate);
      const id = Number(r.lastInsertRowid);
      d.recalcTotal(accountId);
      d.log('account_item', id, 'Item incluído manualmente', `${description} · qtd ${qty} · unit ${unit.toFixed(2)}`);
      d.recomputeAccount(accountId);
      res.json({ ok: true, id });
    } catch (e) { err(res, 400, e.message); }
  });

  /** Altera a situação de auditoria de um item (regras: item com NC fica sempre "Auditado com NC"). */
  function setItemStatus(itemId, status) {
    const it = h.get("SELECT ai.id,ai.account_id,ai.item_status,ai.description FROM account_items ai JOIN accounts a ON a.id=ai.account_id WHERE ai.id=? AND a.deleted_at=''", itemId);
    if (!it) return { code: 404, error: 'Item não encontrado.' };
    const ncs = h.get('SELECT COUNT(*) n FROM nonconformities WHERE account_item_id=?', it.id).n;
    if (ncs && status !== 'Auditado com NC') return { code: 400, error: `O item "${it.description}" possui ocorrência registrada; a situação acompanha a NC e permanece "Auditado com NC".` };
    if (!ncs && status === 'Auditado com NC') return { code: 400, error: 'Para marcar "Auditado com NC", registre a não conformidade do item.' };
    if (it.item_status === status) return { ok: true, unchanged: true, account_id: it.account_id };
    h.run('UPDATE account_items SET item_status=? WHERE id=?', status, it.id);
    d.log('account_item', it.id, 'Situação de auditoria do item', `${it.description}: ${it.item_status} → ${status}`);
    return { ok: true, account_id: it.account_id };
  }

  app.post('/api/audit/item-status', requirePerm('audit.items'), (req, res) => {
    const { item_id, status } = req.body || {};
    if (!ITEM_STATUS.includes(status)) return err(res, 400, 'Situação do item inválida.');
    const r = setItemStatus(item_id, status);
    if (r.error) return err(res, r.code, r.error);
    res.json({ ok: true, account_status: d.recomputeAccount(r.account_id) });
  });

  /** Conferência em lote: marca vários itens como "Auditado sem NC"; itens com NC são ignorados. */
  app.post('/api/audit/items-status', requirePerm('audit.items'), (req, res) => {
    const ids = [...new Set((req.body?.item_ids || []).map(Number).filter(Boolean))].slice(0, 2000);
    if (!ids.length) return err(res, 400, 'Selecione ao menos um item.');
    const status = req.body?.status === 'Não auditado' ? 'Não auditado' : 'Auditado sem NC';
    let changed = 0, skipped = 0;
    const accounts = new Set();
    h.tx(() => {
      for (const id of ids) {
        const r = setItemStatus(id, status);
        if (r.error) skipped++; else { if (!r.unchanged) changed++; accounts.add(r.account_id); }
      }
      for (const a of accounts) d.recomputeAccount(a);
    });
    res.json({ ok: true, changed, skipped });
  });

  /** Item que não veio na última exportação do PDF: o auditor decide manter ou remover. */
  // 2.4: material ou medicamento (itens de grupo misto). A escolha fica guardada pelo código e vale para as contas
  // existentes e as próximas importações.
  app.post('/api/account-items/:id/matmed', requirePerm('audit.items'), (req, res) => {
    const type = req.body?.type;
    if (!['Materiais', 'Medicamentos'].includes(type)) return err(res, 400, 'Escolha Materiais ou Medicamentos.');
    const it = h.get("SELECT ai.*,g.name group_name FROM account_items ai JOIN accounts a ON a.id=ai.account_id LEFT JOIN groups_catalog g ON g.id=ai.group_id WHERE ai.id=? AND a.deleted_at=''", Number(req.params.id));
    if (!it) return err(res, 404, 'Item não encontrado.');
    const head = 'MATERIAIS E MEDICAMENTOS';
    if (!String(it.group_name || '').startsWith(head + ' / ')) return err(res, 400, 'Só os itens de "Materiais e medicamentos" podem ser trocados entre material e medicamento.');
    if (!it.code) return err(res, 400, 'Item sem código: não dá para guardar a classificação.');
    const target = `${head} / ${type === 'Medicamentos' ? 'MEDICAMENTOS' : 'MATERIAL HOSPITALAR'}`;
    const n = h.tx(() => {
      h.run('INSERT OR IGNORE INTO groups_catalog(name,product_type,reviewed) VALUES(?,?,1)', target, type);
      const gid = h.get('SELECT id FROM groups_catalog WHERE name=?', target).id;
      h.run('INSERT INTO code_types(code,product_type,updated_by,updated_at) VALUES(?,?,?,?) ON CONFLICT(code) DO UPDATE SET product_type=excluded.product_type,updated_by=excluded.updated_by,updated_at=excluded.updated_at', it.code, type, req.user.full_name, nowDb());
      const r = h.run(`UPDATE account_items SET group_id=? WHERE code=? AND group_id IN (SELECT id FROM groups_catalog WHERE name LIKE ?) AND group_id<>?`, gid, it.code, head + ' / %', gid);
      d.log('account', it.account_id, `Item classificado como ${type === 'Medicamentos' ? 'medicamento' : 'material'}`, `${it.code} · ${it.description} (vale para todas as contas e as próximas importações)`);
      return Number(r.changes || 0);
    });
    res.json({ ok: true, changed: n, type });
  });

  /** 2.6.6: mantém de uma vez todos os itens que ficaram fora do último PDF desta conta. */
  app.post('/api/accounts/:id/missing/keep-all', requirePerm('audit.items'), (req, res) => {
    const acc = h.get("SELECT id,attendance FROM accounts WHERE id=? AND deleted_at=''", Number(req.params.id));
    if (!acc) return err(res, 404, 'Conta não encontrada.');
    const kept = h.tx(() => {
      const r = h.run('UPDATE account_items SET missing_in_last_pdf=0 WHERE account_id=? AND missing_in_last_pdf=1', acc.id);
      const n = Number(r.changes || 0);
      if (n) d.log('account', acc.id, 'Itens mantidos de uma vez (não constam no último PDF)', `${n} item(ns) mantido(s) por ${req.user.full_name}`);
      return n;
    });
    d.recomputeAccount(acc.id);
    res.json({ ok: true, kept });
  });

  app.post('/api/account-items/:id/missing', requirePerm('audit.items'), (req, res) => {
    const it = h.get("SELECT ai.*,a.attendance FROM account_items ai JOIN accounts a ON a.id=ai.account_id WHERE ai.id=? AND a.deleted_at='' AND ai.missing_in_last_pdf=1", Number(req.params.id));
    if (!it) return err(res, 404, 'Item não encontrado entre os que ficaram fora do último PDF.');
    if (req.body?.action === 'remove') {
      if (h.get('SELECT COUNT(*) n FROM nonconformities WHERE account_item_id=?', it.id).n) return err(res, 400, 'Este item tem ocorrência registrada e não pode ser removido. Escolha "Manter".');
      h.run('DELETE FROM account_items WHERE id=?', it.id);
      d.recalcTotal(it.account_id);
      d.log('account', it.account_id, 'Item removido (não consta no último PDF)', `${it.description} · qtd ${it.quantity} · ${Number(it.billed_total_value).toFixed(2)}`);
    } else {
      h.run('UPDATE account_items SET missing_in_last_pdf=0 WHERE id=?', it.id);
      d.log('account_item', it.id, 'Item mantido (não consta no último PDF)', it.description);
    }
    d.recomputeAccount(it.account_id);
    res.json({ ok: true });
  });

  /** Concluir a auditoria da conta: itens pendentes sem NC viram "Auditado"; exige decidir antes os itens fora do último PDF. */
  app.post('/api/accounts/:id/conclude', requirePerm('audit.items'), (req, res) => {
    const a = liveAccount(req.params.id);
    if (!a) return err(res, 404, 'Conta não encontrada.');
    const missing = h.get('SELECT COUNT(*) n FROM account_items WHERE account_id=? AND missing_in_last_pdf=1', a.id).n;
    if (missing) return err(res, 400, `Antes de concluir, decida o que fazer com ${missing === 1 ? 'o item que não veio' : `os ${missing} itens que não vieram`} no último PDF (manter ou remover).`);
    const rows = h.all("SELECT id FROM account_items ai WHERE account_id=? AND item_status='Não auditado' AND NOT EXISTS(SELECT 1 FROM nonconformities n WHERE n.account_item_id=ai.id)", a.id);
    if (!rows.length) return err(res, 400, 'Esta conta não tem itens pendentes.');
    h.tx(() => {
      for (const r of rows) h.run("UPDATE account_items SET item_status='Auditado sem NC' WHERE id=?", r.id);
      markDays(a.id, h.all('SELECT DISTINCT item_date d FROM account_items WHERE account_id=?', a.id).map((x) => x.d), req.user.full_name);
      d.log('account', a.id, 'Auditoria da conta concluída', `${rows.length} item(ns) sem NC marcados como auditados`);
      d.recomputeAccount(a.id);
    });
    res.json({ ok: true, checked: rows.length });
  });

  /** 2.1: registra os dias como auditados (quem e quando). */
  function markDays(accountId, days, who) {
    const t = nowDb();
    for (const day of days) h.run('INSERT INTO account_days(account_id,day,audited_at,audited_by) VALUES(?,?,?,?) ON CONFLICT(account_id,day) DO UPDATE SET audited_at=excluded.audited_at,audited_by=excluded.audited_by', accountId, day || '', t, who || '');
  }
  const dayLabel = (day) => (day ? day.split('-').reverse().join('/') : 'sem data');
  /** 2.1: "Auditar lançamentos do dia": itens do dia sem NC passam a auditados e o dia fica registrado. */
  app.post('/api/accounts/:id/days/:day/audit', requirePerm('audit.items'), (req, res) => {
    const a = liveAccount(req.params.id);
    if (!a) return err(res, 404, 'Conta não encontrada.');
    const day = req.params.day === 'sem-data' ? '' : String(req.params.day);
    if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return err(res, 400, 'Data inválida.');
    const inDay = h.get('SELECT COUNT(*) n FROM account_items WHERE account_id=? AND item_date=?', a.id, day).n;
    if (!inDay) return err(res, 400, `Não há lançamentos em ${dayLabel(day)} nesta conta.`);
    const missing = h.get('SELECT COUNT(*) n FROM account_items WHERE account_id=? AND item_date=? AND missing_in_last_pdf=1', a.id, day).n;
    if (missing) return err(res, 400, `Antes de auditar ${dayLabel(day)}, decida o que fazer com ${missing === 1 ? 'o item que não veio' : `os ${missing} itens que não vieram`} no último PDF (manter ou remover).`);
    const rows = h.all("SELECT id FROM account_items ai WHERE account_id=? AND item_date=? AND item_status='Não auditado' AND NOT EXISTS(SELECT 1 FROM nonconformities n WHERE n.account_item_id=ai.id)", a.id, day);
    h.tx(() => {
      for (const r of rows) h.run("UPDATE account_items SET item_status='Auditado sem NC' WHERE id=?", r.id);
      markDays(a.id, [day], req.user.full_name);
      d.log('account', a.id, 'Lançamentos do dia auditados', `${dayLabel(day)}: ${rows.length} item(ns) sem NC marcados como auditados`);
      d.recomputeAccount(a.id);
    });
    res.json({ ok: true, day, checked: rows.length });
  });

  /**
   * 2.7.4: audita só os setores de uso escolhidos, em um dia (day) ou em todos os dias da conta (sem day).
   * O dia só é registrado como auditado quando nenhum setor dele tem mais item pendente.
   */
  const secName = (v) => String(v || '').trim() || NO_SECTOR;
  const undoable = new Map(); // desfazer: disponível por alguns minutos, só para quem auditou
  const UNDO_MS = 10 * 60000;
  app.post('/api/accounts/:id/sectors/audit', requirePerm('audit.items'), (req, res) => {
    const a = liveAccount(req.params.id);
    if (!a) return err(res, 404, 'Conta não encontrada.');
    const raw = Array.isArray(req.body?.sectors) ? req.body.sectors : [];
    const sectors = [...new Set(raw.map(secName))];
    if (!sectors.length) return err(res, 400, 'Escolha ao menos um setor.');
    const oneDay = req.body?.day !== undefined && req.body?.day !== null;
    const day = oneDay ? (req.body.day === 'sem-data' ? '' : String(req.body.day)) : null;
    if (oneDay && day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return err(res, 400, 'Data inválida.');
    const inScope = h.all('SELECT id,item_date,usage_sector,item_status,missing_in_last_pdf,(SELECT COUNT(*) FROM nonconformities n WHERE n.account_item_id=ai.id) ncs FROM account_items ai WHERE account_id=?', a.id)
      .map((i) => ({ ...i, day: i.item_date || '', sector: secName(i.usage_sector) }))
      .filter((i) => sectors.includes(i.sector) && (!oneDay || i.day === day));
    const where = `${sectors.join(', ')}${oneDay ? ` em ${dayLabel(day)}` : ''}`;
    if (!inScope.length) return err(res, 400, `Não há lançamentos de ${where} nesta conta.`);
    const missing = inScope.filter((i) => i.missing_in_last_pdf).length;
    if (missing) return err(res, 400, `Antes de auditar ${where}, decida o que fazer com ${missing === 1 ? 'o item que não veio' : `os ${missing} itens que não vieram`} no último PDF (manter ou remover).`);
    const rows = inScope.filter((i) => i.item_status === 'Não auditado' && !i.ncs);
    if (!rows.length) return err(res, 400, `Não há itens pendentes de ${where}.`);
    const marks = [...new Map(inScope.map((i) => [`${i.day}|${i.sector}`, { day: i.day, sector: i.sector }])).values()];
    const days = [...new Set(marks.map((m) => m.day))];
    const t = nowDb(), who = req.user.full_name;
    const prev = {
      sectors: marks.map((m) => ({ ...m, old: h.get('SELECT audited_at,audited_by FROM account_day_sectors WHERE account_id=? AND day=? AND sector=?', a.id, m.day, m.sector) || null })),
      days: days.map((k) => ({ day: k, old: h.get('SELECT audited_at,audited_by FROM account_days WHERE account_id=? AND day=?', a.id, k) || null })),
    };
    let closed = [];
    h.tx(() => {
      for (const r of rows) h.run("UPDATE account_items SET item_status='Auditado sem NC' WHERE id=?", r.id);
      for (const m of marks) h.run('INSERT INTO account_day_sectors(account_id,day,sector,audited_at,audited_by) VALUES(?,?,?,?,?) ON CONFLICT(account_id,day,sector) DO UPDATE SET audited_at=excluded.audited_at,audited_by=excluded.audited_by', a.id, m.day, m.sector, t, who);
      closed = days.filter((k) => !h.get("SELECT COUNT(*) n FROM account_items WHERE account_id=? AND COALESCE(item_date,'')=? AND item_status='Não auditado'", a.id, k).n);
      markDays(a.id, closed, who);
      // A quantidade vem primeiro: o indicador de eficiência lê o número de itens deste texto.
      d.log('account', a.id, 'Setor auditado', `${rows.length} item(ns) sem NC marcados como auditados · ${sectors.join(', ')} · ${days.sort().map(dayLabel).join(', ')}`);
      d.recomputeAccount(a.id);
    });
    const now = Date.now();
    for (const [k, v] of undoable) if (v.until < now) undoable.delete(k);
    const token = require('node:crypto').randomUUID();
    undoable.set(token, { until: now + UNDO_MS, account: a.id, user: req.user.id, ids: rows.map((r) => r.id), prev, closed, at: h.get('SELECT audited_at t FROM account_day_sectors WHERE account_id=? AND day=? AND sector=?', a.id, marks[0].day, marks[0].sector).t, sectors, days });
    res.json({ ok: true, checked: rows.length, sectors, days, days_closed: closed, undo: token });
  });
  /** Desfaz a última auditoria por setor: os itens voltam a pendentes, menos os que ganharam NC depois. */
  app.post('/api/accounts/:id/sectors/undo', requirePerm('audit.items'), (req, res) => {
    const a = liveAccount(req.params.id), u = undoable.get(String(req.body?.token || ''));
    if (!a) return err(res, 404, 'Conta não encontrada.');
    if (!u || u.account !== a.id || u.user !== req.user.id || u.until < Date.now()) return err(res, 400, 'Não dá mais para desfazer esta auditoria. Volte os itens para pendente um a um.');
    undoable.delete(String(req.body.token));
    let back = 0;
    h.tx(() => {
      for (const id of u.ids) back += Number(h.run("UPDATE account_items SET item_status='Não auditado' WHERE id=? AND item_status='Auditado sem NC' AND NOT EXISTS(SELECT 1 FROM nonconformities n WHERE n.account_item_id=account_items.id)", id).changes);
      // Só mexe no registro se ninguém auditou de novo depois.
      for (const m of u.prev.sectors) {
        if (m.old) h.run('UPDATE account_day_sectors SET audited_at=?,audited_by=? WHERE account_id=? AND day=? AND sector=? AND audited_at=?', m.old.audited_at, m.old.audited_by, a.id, m.day, m.sector, u.at);
        else h.run('DELETE FROM account_day_sectors WHERE account_id=? AND day=? AND sector=? AND audited_at=?', a.id, m.day, m.sector, u.at);
      }
      for (const m of u.prev.days.filter((x) => u.closed.includes(x.day))) {
        if (m.old) h.run('UPDATE account_days SET audited_at=?,audited_by=? WHERE account_id=? AND day=?', m.old.audited_at, m.old.audited_by, a.id, m.day);
        else h.run('DELETE FROM account_days WHERE account_id=? AND day=?', a.id, m.day);
      }
      d.log('account', a.id, 'Auditoria do setor desfeita', `${back} item(ns) voltaram a pendentes · ${u.sectors.join(', ')} · ${u.days.map(dayLabel).join(', ')}`);
      d.recomputeAccount(a.id);
    });
    res.json({ ok: true, reopened: back });
  });

  // ---------- Lista de trabalho: itens a auditar ----------
  /** Filtro da lista de itens (usado pela lista e por "Finalizar auditoria do dia"). */
  function itemsWhere(q) {
    const where = ["a.deleted_at=''"], params = [];
    const status = String(q.status ?? 'Não auditado');
    if (ITEM_STATUS.includes(status)) { where.push('ai.item_status=?'); params.push(status); }
    if (q.missing === '1') where.push('ai.missing_in_last_pdf=1');
    const text = String(q.q || '').trim();
    if (text) {
      where.push('(a.attendance LIKE ? OR a.patient LIKE ? OR ai.description LIKE ? OR ai.code LIKE ?)');
      params.push(`%${normalizeAttendance(text)}%`, `%${text}%`, `%${text}%`, `%${text}%`);
    }
    for (const [k, col] of [['insurer', 'a.insurer'], ['group', 'g.name'], ['usage_sector', 'ai.usage_sector'], ['account_type', 'a.account_type']]) {
      if (q[k]) { where.push(`${col}=?`); params.push(String(q[k])); }
    }
    if (q.attendance) { where.push('a.attendance=?'); params.push(normalizeAttendance(q.attendance)); }
    const days = Number(q.days);
    if (days > 0) {
      // "Hoje" = desde 00:00 de Brasília; N dias = desde 00:00 de N-1 dias atrás.
      const startLocal = new Date(Date.now() - 3 * 3600000); startLocal.setUTCHours(0, 0, 0, 0);
      const since = new Date(startLocal.getTime() + 3 * 3600000 - (days - 1) * 86400000);
      where.push('ai.created_at>=?'); params.push(toDbString(since));
    }
    return { where, params };
  }

  app.get('/api/items', requirePerm('view.all'), (req, res) => {
    const q = req.query;
    const { where, params } = itemsWhere(q);
    const W = where.join(' AND ');
    const FROM = 'FROM account_items ai JOIN accounts a ON a.id=ai.account_id LEFT JOIN groups_catalog g ON g.id=ai.group_id';
    const limit = Math.min(1000, Math.max(1, Number(q.limit) || 300)), offset = Math.max(0, Number(q.offset) || 0);
    const total = h.get(`SELECT COUNT(*) n ${FROM} WHERE ${W}`, ...params).n;
    const rows = h.all(`SELECT ai.id,ai.account_id,ai.code,ai.description,ai.quantity,ai.billed_unit_value,ai.reference_unit_value,ai.billed_total_value,ai.usage_sector,ai.item_status,ai.source,ai.created_at,ai.missing_in_last_pdf,ai.reference_item_id,
        g.name group_name,a.attendance,a.patient,a.insurer,a.account_type,a.discharge_date,
        (SELECT COUNT(*) FROM nonconformities n WHERE n.account_item_id=ai.id) nc_count,
        (SELECT COUNT(*) FROM nonconformities n WHERE n.account_item_id=ai.id AND n.status='Aberta') nc_unsent
      ${FROM} WHERE ${W} ORDER BY ai.created_at DESC, a.patient, ai.id LIMIT ${limit} OFFSET ${offset}`, ...params);
    // Opções dos filtros (sempre sobre as contas ativas).
    const facet = (col, join = '') => h.all(`SELECT DISTINCT ${col} v FROM account_items ai JOIN accounts a ON a.id=ai.account_id ${join} WHERE a.deleted_at='' AND COALESCE(${col},'')<>'' ORDER BY 1`).map((r) => r.v);
    res.json(mask(req.user, {
      total, rows,
      facets: { insurer: facet('a.insurer'), group: facet('g.name', 'LEFT JOIN groups_catalog g ON g.id=ai.group_id'), usage_sector: facet('ai.usage_sector'), account_type: facet('a.account_type') },
    }));
  });

  /**
   * Finalizar auditoria do dia: os itens pendentes que estão no filtro atual e não têm NC passam a "Checado".
   * Com preview=true, apenas informa quantos itens seriam marcados, por setor de uso e grupo.
   */
  app.post('/api/audit/finalize', requirePerm('audit.items'), (req, res) => {
    const f = { ...(req.body?.filters || {}), status: 'Não auditado' };
    delete f.missing;
    const { where, params } = itemsWhere(f);
    where.push('ai.missing_in_last_pdf=0', 'NOT EXISTS(SELECT 1 FROM nonconformities n WHERE n.account_item_id=ai.id)');
    const FROM = 'FROM account_items ai JOIN accounts a ON a.id=ai.account_id LEFT JOIN groups_catalog g ON g.id=ai.group_id';
    const rows = h.all(`SELECT ai.id,ai.account_id,a.attendance,COALESCE(NULLIF(ai.usage_sector,''),'Setor não informado') sector,COALESCE(g.name,'Não classificado') grp ${FROM} WHERE ${where.join(' AND ')}`, ...params);
    const breakdown = {};
    for (const r of rows) { const k = `${r.sector} › ${r.grp}`; breakdown[k] = (breakdown[k] || 0) + 1; }
    const accounts = [...new Set(rows.map((r) => r.attendance))];
    // Itens do mesmo filtro que ficam como estão: com NC ou fora do último PDF.
    const all = itemsWhere({ ...f, status: 'all' });
    const keepOut = h.get(`SELECT COUNT(*) n ${FROM} WHERE ${all.where.join(' AND ')} AND (ai.item_status='Auditado com NC' OR (ai.item_status='Não auditado' AND ai.missing_in_last_pdf=1))`, ...all.params).n;
    if (req.body?.preview) return res.json({ count: rows.length, accounts, breakdown: Object.entries(breakdown).map(([label, qty]) => ({ label, qty })).sort((x, y) => y.qty - x.qty), skipped: keepOut });
    if (!rows.length) return err(res, 400, 'Nenhum item pendente sem NC neste filtro.');
    h.tx(() => {
      const byAcc = {};
      for (const r of rows) { h.run("UPDATE account_items SET item_status='Auditado sem NC' WHERE id=?", r.id); (byAcc[r.account_id] ||= []).push(r.id); }
      for (const [acc, ids] of Object.entries(byAcc)) {
        d.log('account', Number(acc), 'Auditoria do dia finalizada', `${ids.length} item(ns) sem NC marcados como checados${Object.keys(f).filter((k) => !['status', 'offset', 'limit'].includes(k) && f[k]).length ? ' (filtro: ' + Object.entries(f).filter(([k, v]) => v && !['status', 'offset', 'limit'].includes(k)).map(([k, v]) => `${k}=${v}`).join(', ') + ')' : ''}`);
        d.recomputeAccount(Number(acc));
      }
    });
    res.json({ ok: true, checked: rows.length, accounts });
  });

  return { conflict };
};
