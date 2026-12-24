'use strict';
// Escopo de visualização e ocultação de valores conforme as permissões do usuário.

/** Ocorrências de contas fora da lixeira. */
const LIVE_NC = "account_id IN (SELECT id FROM accounts WHERE deleted_at='')";

const canAll = (u) => !!u && u.permissions.includes('view.all');
const canMoney = (u) => !!u && u.permissions.includes('analytics.view');

/** Filtro SQL de contas visíveis (alias da tabela accounts). Retorna { sql, params }. */
function accountScope(u, alias = 'a') {
  if (canAll(u)) return { sql: '1=1', params: [] };
  const s = u?.sectors || [];
  if (!s.length) return { sql: '1=0', params: [] };
  // Setor só enxerga ocorrências já encaminhadas (não vê rascunhos "Aberta" da auditoria).
  const vc = u?.view_categories || [];
  return { sql: `EXISTS(SELECT 1 FROM nonconformities sx WHERE sx.account_id=${alias}.id AND sx.status<>'Aberta' AND sx.sector IN (${s.map(() => '?').join(',')})${vc.length ? ` AND sx.professional_category IN (${vc.map(() => '?').join(',')})` : ''})`, params: [...s, ...vc] };
}
/** Filtro SQL de ocorrências visíveis (alias da tabela nonconformities). */
function ncScope(u, alias = 'n') {
  if (canAll(u)) return { sql: '1=1', params: [] };
  const s = u?.sectors || [];
  if (!s.length) return { sql: '1=0', params: [] };
  // 2.7.0: o cadastro pode limitar também as categorias de profissional que o usuário vê (vazio = todas).
  const vc = u?.view_categories || [];
  return { sql: `${alias}.status<>'Aberta' AND ${alias}.sector IN (${s.map(() => '?').join(',')})${vc.length ? ` AND ${alias}.professional_category IN (${vc.map(() => '?').join(',')})` : ''}`, params: [...s, ...vc] };
}
/** NC visível para o usuário (mesma regra do ncScope, para uma NC já carregada). */
function canSeeNc(u, n) {
  if (canAll(u)) return true;
  if (n.status === 'Aberta' || !(u?.sectors || []).includes(n.sector)) return false;
  const vc = u?.view_categories || [];
  return !vc.length || vc.includes(n.professional_category);
}

const MONEY = ['total_billed', 'billed_unit_value', 'reference_unit_value', 'billed_total_value', 'billed_value', 'reference_value', 'potential_value', 'reference_value_item'];
/** Remove valores financeiros para quem não tem a permissão "Ver indicadores e valores". */
function mask(u, data) {
  if (canMoney(u)) return data;
  const strip = (o) => {
    if (Array.isArray(o)) return o.map(strip);
    if (o && typeof o === 'object') {
      const c = {};
      for (const [k, v] of Object.entries(o)) c[k] = MONEY.includes(k) ? null : (v && typeof v === 'object' ? strip(v) : v);
      return c;
    }
    return o;
  };
  return strip(data);
}

module.exports = { LIVE_NC, canAll, canMoney, accountScope, ncScope, canSeeNc, mask };
