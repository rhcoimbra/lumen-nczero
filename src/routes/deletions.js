'use strict';
// Exclusão de NC: direta (com permissão) ou por solicitação com autorização.
// Nada é apagado sem rastro: o registro completo vai para "deleted_records", com motivo, quem pediu e quem autorizou.
const { nowDb } = require('../util');

const KINDS = {
  nc: { table: 'nonconformities', treat: 'treatments', fk: 'nc_id', closed: ['Resolvida', 'Encerrada como glosa'], label: 'Não conformidade', perm: 'audit.items' },
};

module.exports = function deletionRoutes(app, { h, d, err, auth }) {
  const can = (u, p) => u.permissions.includes(p);
  const load = (kind, id) => {
    const K = KINDS[kind];
    if (!K) return null;
    const r = h.get(`SELECT x.*,a.attendance,a.patient FROM ${K.table} x JOIN accounts a ON a.id=x.account_id WHERE x.id=? AND a.deleted_at=''`, Number(id));
    return r ? { K, r } : null;
  };
  const summaryOf = (kind, r) => `NC #${r.id} · ${r.reason} · ${r.sector} · ${r.status} · R$ ${Number(r.potential_value || 0).toFixed(2)}`;

  /** Arquiva e remove o registro. Ajusta a situação do item e da conta. */
  function archive(kind, id, reason, requestedBy, approvedBy) {
    const x = load(kind, id);
    if (!x) return false;
    const { K, r } = x;
    h.tx(() => {
      const treatments = h.all(`SELECT * FROM ${K.treat} WHERE ${K.fk}=?`, r.id);
      const snapshot = { record: r, treatments, events: h.all('SELECT * FROM audit_events WHERE entity_type=? AND entity_id=?', kind, r.id) };
      h.run('INSERT INTO deleted_records(kind,original_id,account_id,attendance,summary,snapshot,reason,requested_by,approved_by,deleted_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
        kind, r.id, r.account_id, r.attendance, summaryOf(kind, r), JSON.stringify(snapshot), reason, requestedBy, approvedBy, nowDb());
      if (kind === 'nc') h.run('DELETE FROM notifications WHERE nc_id=?', r.id);
      h.run(`DELETE FROM ${K.treat} WHERE ${K.fk}=?`, r.id);
      h.run(`DELETE FROM ${K.table} WHERE id=?`, r.id);
      if (kind === 'nc' && r.account_item_id && !h.get('SELECT COUNT(*) n FROM nonconformities WHERE account_item_id=?', r.account_item_id).n)
        h.run("UPDATE account_items SET item_status='Não auditado' WHERE id=?", r.account_item_id);
      h.run("UPDATE deletion_requests SET status='Aprovada',decided_by=?,decided_at=? WHERE kind=? AND target_id=? AND status='Pendente'", approvedBy, nowDb(), kind, r.id);
      d.log(kind, r.id, `${K.label} excluída`, `${summaryOf(kind, r)}. Motivo: ${reason}. Solicitado por ${requestedBy}; autorizado por ${approvedBy}.`);
      d.log('account', r.account_id, `${K.label} #${r.id} excluída`, `Motivo: ${reason}`);
      d.recomputeAccount(r.account_id);
    });
    return true;
  }

  // Excluir (direto) ou solicitar exclusão.
  app.post('/api/deletions', (req, res) => {
    const b = req.body || {}, u = req.user;
    const x = load(b.kind, b.id);
    if (!x) return err(res, 404, 'Registro não encontrado.');
    const { K, r } = x;
    const reason = String(b.reason || '').trim();
    if (reason.length < 5) return err(res, 400, 'Informe o motivo da exclusão.');
    if (!(can(u, K.perm) || can(u, 'ncs.delete') || can(u, 'users.manage'))) return err(res, 403, 'Seu usuário não pode excluir nem solicitar exclusão deste registro.');
    const closed = K.closed.includes(r.status);
    const direct = can(u, 'ncs.delete') && (!closed || can(u, 'users.manage'));
    if (direct) { archive(b.kind, r.id, reason, u.full_name, u.full_name); return res.json({ ok: true, deleted: true }); }
    if (h.get("SELECT id FROM deletion_requests WHERE kind=? AND target_id=? AND status='Pendente'", b.kind, r.id)) return err(res, 400, 'Já existe uma solicitação de exclusão pendente para este registro.');
    h.run('INSERT INTO deletion_requests(kind,target_id,account_id,summary,reason,requested_by,requested_at) VALUES(?,?,?,?,?,?,?)', b.kind, r.id, r.account_id, summaryOf(b.kind, r), reason, u.full_name, nowDb());
    d.log(b.kind, r.id, 'Exclusão solicitada', `${reason}${closed ? ' (registro encerrado: somente o Administrador autoriza)' : ''}`);
    res.json({ ok: true, requested: true, admin_only: closed });
  });

  app.get('/api/deletions', auth.requirePerm('ncs.delete.approve', 'users.manage'), (req, res) => {
    const rows = h.all("SELECT r.*,a.attendance,a.patient FROM deletion_requests r JOIN accounts a ON a.id=r.account_id ORDER BY CASE r.status WHEN 'Pendente' THEN 0 ELSE 1 END, r.id DESC LIMIT 300");
    res.json({ requests: rows.map((r) => {
      const x = load(r.kind, r.target_id);
      return { ...r, target_status: x?.r.status || null, admin_only: x ? x.K.closed.includes(x.r.status) : false };
    }), archive: h.all('SELECT id,kind,original_id,account_id,attendance,summary,reason,requested_by,approved_by,deleted_at FROM deleted_records ORDER BY id DESC LIMIT 300') });
  });

  app.post('/api/deletions/:id/decide', auth.requirePerm('ncs.delete.approve', 'users.manage'), (req, res) => {
    const rq = h.get("SELECT * FROM deletion_requests WHERE id=? AND status='Pendente'", Number(req.params.id));
    if (!rq) return err(res, 404, 'Solicitação não encontrada ou já decidida.');
    const x = load(rq.kind, rq.target_id);
    if (!x) { h.run("UPDATE deletion_requests SET status='Cancelada',decided_by=?,decided_at=?,decision_note='Registro não existe mais' WHERE id=?", req.user.full_name, nowDb(), rq.id); return err(res, 404, 'O registro não existe mais; solicitação cancelada.'); }
    if (x.K.closed.includes(x.r.status) && !can(req.user, 'users.manage')) return err(res, 403, 'Registro encerrado: somente o Administrador autoriza a exclusão.');
    const note = String(req.body?.note || '').trim();
    if (req.body?.approve) {
      archive(rq.kind, rq.target_id, rq.reason, rq.requested_by, req.user.full_name);
      h.run('UPDATE deletion_requests SET decision_note=? WHERE id=?', note, rq.id);
    } else {
      if (!note) return err(res, 400, 'Informe o motivo da recusa.');
      h.run("UPDATE deletion_requests SET status='Recusada',decided_by=?,decided_at=?,decision_note=? WHERE id=?", req.user.full_name, nowDb(), note, rq.id);
      d.log(rq.kind, rq.target_id, 'Exclusão recusada', note);
    }
    res.json({ ok: true });
  });

  const pendingFor = (kind, id) => h.get("SELECT id,requested_by,requested_at,reason FROM deletion_requests WHERE kind=? AND target_id=? AND status='Pendente'", kind, id) || null;
  return { pendingFor };
};
