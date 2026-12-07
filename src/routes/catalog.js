'use strict';
const { PRODUCT_TYPES } = require('../util');

/** 1.9: tela "Setores de uso e grupos" (Administração). */
module.exports = function catalogRoutes(app, { h, d, err, auth, catalog }) {
  const M = auth.requirePerm('settings.manage');
  app.get('/api/catalog', M, (req, res) => {
    const sectors = h.all('SELECT * FROM usage_sectors ORDER BY reviewed, standard_name, raw_name').map((r) => {
      let items = 0;
      for (const x of h.all("SELECT usage_sector_raw v,COUNT(*) n FROM account_items a JOIN accounts c ON c.id=a.account_id WHERE c.deleted_at='' AND COALESCE(usage_sector_raw,'')<>'' GROUP BY 1"))
        if (catalog.keyOf(x.v) === r.raw_key) items += x.n;
      return { ...r, items };
    });
    const groups = h.all(`SELECT g.id,g.name,g.product_type,g.reviewed,
        (SELECT COUNT(*) FROM account_items i JOIN accounts c ON c.id=i.account_id WHERE i.group_id=g.id AND c.deleted_at='') items,
        (SELECT COUNT(*) FROM nonconformities n WHERE n.group_id=g.id) ncs
      FROM groups_catalog g ORDER BY g.reviewed, g.name`).filter((g) => g.items || g.ncs || !g.reviewed);
    const used = groups.filter((g) => g.items || g.ncs);
    res.json({ sectors, groups: used, types: PRODUCT_TYPES, standards: [...new Set(sectors.map((s) => s.standard_name))].sort((a, b) => a.localeCompare(b, 'pt-BR')), pending: catalog.pending() });
  });
  app.put('/api/catalog/sectors/:id', M, (req, res) => {
    const before = h.get('SELECT * FROM usage_sectors WHERE id=?', Number(req.params.id));
    if (!before) return err(res, 404, 'Setor de uso não encontrado.');
    const std = String(req.body?.standard_name || '').replace(/\s+/g, ' ').trim();
    if (!std) return err(res, 400, 'Informe o nome padrão do setor de uso.');
    if (std.length > 80) return err(res, 400, 'Nome padrão muito longo (até 80 caracteres).');
    const r = h.tx(() => catalog.setSector(before.id, std));
    d.log('catalog', before.id, 'Setor de uso padronizado', `"${before.raw_name}" → "${r.standard_name}"; ${r.items_changed} item(ns) atualizado(s)`);
    res.json({ ok: true, sector: r });
  });
  app.put('/api/catalog/groups/:id', M, (req, res) => {
    const type = String(req.body?.product_type || '');
    if (!PRODUCT_TYPES.includes(type)) return err(res, 400, 'Tipo de produto inválido.');
    const g = h.get('SELECT * FROM groups_catalog WHERE id=?', Number(req.params.id));
    if (!g) return err(res, 404, 'Grupo não encontrado.');
    catalog.setGroup(g.id, type);
    d.log('catalog', g.id, 'Grupo da conta revisado', `"${g.name}": ${g.product_type || 'sem tipo'} → ${type}`);
    res.json({ ok: true });
  });
  /** Confirma como estão os itens marcados "a revisar" (setores, grupos ou ambos). */
  app.post('/api/catalog/confirm', M, (req, res) => {
    const kind = req.body?.kind;
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Boolean) : null;
    let n = 0;
    h.tx(() => {
      if (kind === 'sectors' || kind === 'all') n += ids ? ids.reduce((s, id) => s + h.run('UPDATE usage_sectors SET reviewed=1 WHERE id=? AND reviewed=0', id).changes, 0) : h.run('UPDATE usage_sectors SET reviewed=1 WHERE reviewed=0').changes;
      if (kind === 'groups' || kind === 'all') n += ids ? ids.reduce((s, id) => s + h.run('UPDATE groups_catalog SET reviewed=1 WHERE id=? AND reviewed=0', id).changes, 0) : h.run('UPDATE groups_catalog SET reviewed=1 WHERE reviewed=0').changes;
    });
    if (n) d.log('catalog', 0, 'Padronização confirmada', `${n} registro(s) confirmados como estão`);
    res.json({ ok: true, confirmed: n });
  });
};
