'use strict';
const { nowDb, productType } = require('./util');

/** 1.9: padronização dos setores de uso e dos grupos da conta, aprendida a cada importação. */
const keyOf = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();

function makeCatalog(h) {
  const findSector = (raw) => {
    const k = keyOf(raw);
    return k ? h.get('SELECT * FROM usage_sectors WHERE raw_key=?', k) : null;
  };
  /** Nome padrão do setor de uso (sem gravar nada). */
  const sectorPeek = (raw) => { const r = findSector(raw); return r ? r.standard_name : String(raw || '').trim(); };
  /** Nome padrão do setor de uso; nome nunca visto entra no cadastro como "a revisar". */
  function sectorStd(raw) {
    const name = String(raw || '').trim();
    if (!name) return '';
    const r = findSector(name);
    if (r) return r.standard_name;
    const t = nowDb();
    h.run('INSERT OR IGNORE INTO usage_sectors(raw_name,raw_key,standard_name,reviewed,created_at,updated_at) VALUES(?,?,?,0,?,?)', name, keyOf(name), name, t, t);
    return name;
  }
  /** Define o nome padrão de um setor de uso e atualiza os itens já importados com aquele nome. */
  function setSector(id, standard) {
    const r = h.get('SELECT * FROM usage_sectors WHERE id=?', id);
    if (!r) return null;
    const std = String(standard || '').replace(/\s+/g, ' ').trim() || r.raw_name;
    h.run('UPDATE usage_sectors SET standard_name=?,reviewed=1,updated_at=? WHERE id=?', std, nowDb(), id);
    let changed = 0;
    for (const x of h.all("SELECT DISTINCT usage_sector_raw v FROM account_items WHERE COALESCE(usage_sector_raw,'')<>''")) {
      if (keyOf(x.v) !== r.raw_key) continue;
      // 2.7.4: o registro "setor auditado no dia" acompanha a mudança de nome do setor.
      h.run(`INSERT OR IGNORE INTO account_day_sectors(account_id,day,sector,audited_at,audited_by)
        SELECT DISTINCT sd.account_id,sd.day,?,sd.audited_at,sd.audited_by FROM account_day_sectors sd JOIN account_items i ON i.account_id=sd.account_id AND COALESCE(i.item_date,'')=sd.day AND i.usage_sector=sd.sector WHERE i.usage_sector_raw=?`, std, x.v);
      changed += h.run('UPDATE account_items SET usage_sector=? WHERE usage_sector_raw=?', std, x.v).changes;
    }
    return { ...r, standard_name: std, reviewed: 1, items_changed: changed };
  }
  /** Tipo de produto do grupo: o definido na revisão ou o do de-para. */
  const groupType = (name) => { const g = h.get('SELECT product_type FROM groups_catalog WHERE name=?', name); return (g && g.product_type) || productType(name); };
  const groupRow = (name) => h.get('SELECT id,name,product_type,reviewed FROM groups_catalog WHERE name=?', name) || null;
  function setGroup(id, type) {
    const g = h.get('SELECT * FROM groups_catalog WHERE id=?', id);
    if (!g) return null;
    h.run('UPDATE groups_catalog SET product_type=?,reviewed=1 WHERE id=?', type, id);
    return { ...g, product_type: type, reviewed: 1 };
  }
  const pending = () => ({
    sectors: h.get('SELECT COUNT(*) n FROM usage_sectors WHERE reviewed=0').n,
    groups: h.get('SELECT COUNT(*) n FROM groups_catalog g WHERE reviewed=0 AND (EXISTS(SELECT 1 FROM account_items i WHERE i.group_id=g.id) OR EXISTS(SELECT 1 FROM nonconformities n WHERE n.group_id=g.id))').n,
  });
  return { keyOf, sectorPeek, sectorStd, setSector, groupType, groupRow, setGroup, pending, findSector };
}
module.exports = { makeCatalog, keyOf };
