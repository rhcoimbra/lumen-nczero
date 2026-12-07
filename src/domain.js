'use strict';
// Regras de negócio centrais. Desde a 1.3 a conta nunca fecha: o trabalho é auditar itens e tratar não conformidades.
const { nowDb } = require('./util');
const { actorName } = require('./auth');

const ITEM_STATUS = ['Não auditado', 'Auditado sem NC', 'Auditado com NC'];
const NC_CLOSED = ['Resolvida', 'Encerrada como glosa'];
const NC_OPEN = ['Aberta', 'Encaminhada', 'Em tratamento', 'Aguardando reauditoria', 'Devolvida'];
const NC_WITH_SECTOR = ['Encaminhada', 'Em tratamento', 'Aguardando reauditoria', 'Devolvida'];

// Situação da conta: apenas informativa (resume itens e ocorrências), não bloqueia nada.
const ACCOUNT = {
  WAITING: 'Aguardando auditoria',
  IN_AUDIT: 'Em auditoria',
  CORRECTION: 'Em correção',
  AUDITED: 'Auditada',
};
// Filtros de contas por situação.
const QUEUES = {
  audit: [ACCOUNT.WAITING, ACCOUNT.IN_AUDIT],
  correction: [ACCOUNT.CORRECTION],
  completed: [ACCOUNT.AUDITED],
};

// Transições permitidas da ocorrência (validadas no servidor).
const NC_TRANSITIONS = {
  forward: ['Aberta'],
  respond: ['Encaminhada', 'Em tratamento', 'Devolvida'],
  reaudit: ['Aguardando reauditoria'],
  // Glosa = perda definitiva porque o setor não corrigiu: exige que a ocorrência tenha sido encaminhada.
  glosa: ['Encaminhada', 'Em tratamento', 'Devolvida', 'Aguardando reauditoria'],
};

const ph = (arr) => arr.map(() => '?').join(',');

function makeDomain(h) {
  const log = (type, id, action, details = '', actor = actorName()) =>
    h.run('INSERT INTO audit_events(entity_type,entity_id,action,details,actor,created_at) VALUES(?,?,?,?,?,?)', type, id, action, String(details ?? ''), actor, nowDb());

  /** Recalcula a situação informativa da conta a partir dos itens e ocorrências. */
  function recomputeAccount(accountId) {
    const a = h.get('SELECT id,audit_status FROM accounts WHERE id=?', accountId);
    if (!a) return null;
    const it = h.get(`SELECT COUNT(*) total,
        SUM(CASE WHEN item_status='Não auditado' THEN 1 ELSE 0 END) pending,
        SUM(CASE WHEN item_status<>'Não auditado' THEN 1 ELSE 0 END) audited
      FROM account_items WHERE account_id=?`, accountId);
    const nc = h.get(`SELECT COUNT(*) total,
        SUM(CASE WHEN status IN (${ph(NC_WITH_SECTOR)}) THEN 1 ELSE 0 END) with_sector,
        SUM(CASE WHEN status='Aberta' THEN 1 ELSE 0 END) open_draft
      FROM nonconformities WHERE account_id=?`, ...NC_WITH_SECTOR, accountId);
    let status;
    if (nc.with_sector > 0) status = ACCOUNT.CORRECTION;
    else if (it.total > 0 && !it.pending && !nc.open_draft) status = ACCOUNT.AUDITED;
    else if (it.audited > 0 || nc.total > 0) status = ACCOUNT.IN_AUDIT;
    else status = ACCOUNT.WAITING;
    if (status !== a.audit_status) {
      h.run('UPDATE accounts SET audit_status=?,updated_at=?,audited_at=CASE WHEN ?=? THEN ? ELSE audited_at END WHERE id=?',
        status, nowDb(), status, ACCOUNT.AUDITED, nowDb(), accountId);
      log('account', accountId, 'Situação da conta atualizada', `${a.audit_status} → ${status}`, 'Sistema');
    }
    return status;
  }

  function recomputeAll() {
    for (const { id } of h.all('SELECT id FROM accounts')) recomputeAccount(id);
  }

  function recalcTotal(accountId) {
    h.run('UPDATE accounts SET total_billed=(SELECT COALESCE(ROUND(SUM(billed_total_value),2),0) FROM account_items WHERE account_id=?),updated_at=? WHERE id=?', accountId, nowDb(), accountId);
  }

  return { log, recomputeAccount, recomputeAll, recalcTotal };
}

module.exports = { makeDomain, ITEM_STATUS, NC_CLOSED, NC_OPEN, NC_WITH_SECTOR, NC_TRANSITIONS, ACCOUNT, QUEUES, ph };
