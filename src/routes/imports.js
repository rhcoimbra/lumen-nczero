'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { parseNumber, round2, normalizeAttendance, nowDb, pdfItemKeys, toIsoDate, PRODUCT_TYPES, productType, typeGroups } = require('../util');
const MODALITIES = ['Conta aberta', 'Pacote'];
const { parsePDF } = require('../import/pdf');
const { parseExcel } = require('../import/excel');
const { parseCSV, looksLikeCSV } = require('../import/csv');
const { splitMatMed, guessMatMed } = require('../import/spdata');
const { ACCOUNT } = require('../domain');

module.exports = function importRoutes(app, { h, d, err, uploadsDir, auth, catalog }) {
  const { requirePerm } = auth;
  const M = requirePerm('accounts.manage');
  const groupId = (name) => {
    h.run('INSERT OR IGNORE INTO groups_catalog(name,product_type,reviewed) VALUES(?,?,0)', name, productType(name));
    return h.get('SELECT id FROM groups_catalog WHERE name=?', name).id;
  };
  const parseList = (v) => { try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch (_) { return []; } };
  const order = (list) => PRODUCT_TYPES.filter((t) => list.includes(t));
  /** Tipos que a conta já tem importados (contas anteriores à 1.8: os tipos dos itens que já estão nela). */
  function importedTypes(acc) {
    const saved = parseList(acc.import_types);
    if (saved.length) return saved;
    typeGroups(h);
    return h.all("SELECT DISTINCT COALESCE(NULLIF(g.product_type,''),'Outros') t FROM account_items ai LEFT JOIN groups_catalog g ON g.id=ai.group_id WHERE ai.account_id=? AND ai.source='pdf'", acc.id).map((r) => r.t);
  }
  /** Resumo por tipo de produto para a conferência antes de importar. */
  function typeSummary(items, previous) {
    const by = {};
    for (const it of items) {
      const t = it.type || catalog.groupType(it.group), o = by[t] || (by[t] = { type: t, items: 0, value: 0, groups: [] });
      o.items++; o.value = round2(o.value + (it.line_total || it.quantity * it.billed_unit_value || 0));
      if (!o.groups.includes(it.group)) o.groups.push(it.group);
    }
    return order(Object.keys(by)).map((t) => ({ ...by[t], selected: previous.includes(t) }));
  }
  /** Setores de uso e grupos deste PDF que ainda não foram revisados (novos ou "a revisar"). */
  function catalogNew(items) {
    const sectors = new Map(), groups = new Map();
    for (const it of items) {
      const raw = String(it.usage_sector || '').trim();
      if (raw && !sectors.has(catalog.keyOf(raw))) {
        const r = catalog.findSector(raw);
        if (!r || !r.reviewed) sectors.set(catalog.keyOf(raw), { raw, standard: r ? r.standard_name : raw, known: !!r, items: 0 });
      }
      if (raw && sectors.has(catalog.keyOf(raw))) sectors.get(catalog.keyOf(raw)).items++;
      const g = catalog.groupRow(it.group);
      if (!g || !g.reviewed) { const o = groups.get(it.group) || { name: it.group, type: catalog.groupType(it.group), known: !!g, items: 0 }; o.items++; groups.set(it.group, o); }
    }
    return { sectors: [...sectors.values()], groups: [...groups.values()], standards: h.all('SELECT DISTINCT standard_name v FROM usage_sectors ORDER BY 1').map((r) => r.v) };
  }
  /** Padronização feita na própria tela da importação. */
  function applyCatalog(body) {
    const c = body?.catalog || {};
    for (const [raw, std] of Object.entries(c.sectors || {})) {
      catalog.sectorStd(raw);
      const r = catalog.findSector(raw); if (r) catalog.setSector(r.id, std);
    }
    for (const [name, type] of Object.entries(c.groups || {})) {
      if (!PRODUCT_TYPES.includes(type)) continue;
      groupId(name);
      const g = catalog.groupRow(name); if (g) catalog.setGroup(g.id, type);
    }
  }
  /** Tipos escolhidos na tela; sem o campo (integrações antigas), importa todos. */
  function chosenTypes(res, body, all) {
    if (body?.types === undefined) return all;
    const list = Array.isArray(body.types) ? order(body.types.map(String)) : [];
    if (!list.length) { err(res, 400, 'Marque pelo menos um tipo de item para importar.'); return null; }
    return list;
  }

  /** Compara o PDF com a conta existente: itens novos, já existentes e que não vieram mais. */
  function pdfDiff(accountId, items) {
    // 2.1: chave nova (com data) e chave antiga, para reconhecer os itens importados antes da 2.1 sem duplicar.
    const keys = pdfItemKeys(items, true), legacy = pdfItemKeys(items, false);
    const existing = h.all("SELECT ai.id,ai.import_key,ai.code,ai.description,ai.quantity,ai.billed_unit_value,ai.billed_total_value,ai.usage_sector,ai.item_status,g.name group_name FROM account_items ai LEFT JOIN groups_catalog g ON g.id=ai.group_id WHERE ai.account_id=? AND ai.source='pdf' AND ai.import_key IS NOT NULL", accountId);
    const byKey = new Map(existing.map((r) => [r.import_key, r]));
    const matched = new Set(), relink = [], fresh = [];
    items.forEach((it, i) => {
      if (byKey.has(keys[i])) { matched.add(keys[i]); return; }
      const old = byKey.get(legacy[i]);
      if (old && !matched.has(legacy[i])) { matched.add(legacy[i]); relink.push({ id: old.id, key: keys[i], date: it.item_date || '', time: it.item_time || '' }); return; }
      fresh.push({ ...it, import_key: keys[i] });
    });
    const missing = existing.filter((r) => !matched.has(r.import_key));
    // Dias com lançamentos novos; "retroativo" = dia que já tinha sido auditado.
    const audited = new Map(h.all('SELECT day,audited_at,audited_by FROM account_days WHERE account_id=?', accountId).map((r) => [r.day, r]));
    // 2.7.4: ou o setor do item já tinha sido auditado naquele dia.
    const secStd = (v) => { const raw = String(v || '').trim(); return (raw && catalog.findSector(raw)?.standard_name) || raw || 'Setor não informado'; };
    const secAud = new Set(h.all('SELECT day,sector FROM account_day_sectors WHERE account_id=?', accountId).map((r) => `${r.day}|${r.sector}`));
    const days = {};
    for (const it of fresh) { const k = it.item_date || ''; const o = days[k] || (days[k] = { day: k, items: 0, value: 0, retro: audited.has(k), audited_at: audited.get(k)?.audited_at || '' }); o.items++; o.value = round2(o.value + (it.line_total || 0)); if (secAud.has(`${k}|${secStd(it.usage_sector)}`)) o.retro = true; }
    return { keys, fresh, missing, relink, kept: items.length - fresh.length, days_new: Object.values(days).sort((a, b) => (b.day || '').localeCompare(a.day || '')) };
  }
  /** 2.4: PDF (modelo antigo ou novo) ou CSV da consulta; separa materiais e medicamentos quando vêm juntos. */
  async function parseFile(b64) {
    const buf = Buffer.from(b64 || '', 'base64');
    const p = looksLikeCSV(buf) ? parseCSV(b64) : await parsePDF(b64);
    const memory = (code) => (code ? h.get('SELECT product_type FROM code_types WHERE code=?', String(code))?.product_type || null : null);
    p.matmed_split = splitMatMed(p.items, memory);
    // Conferência: grupo "Medicamentos" cheio de materiais (ou o contrário) sugere títulos trocados no relatório.
    for (const want of ['Materiais', 'Medicamentos']) {
      const its = p.items.filter((it) => productType(it.group) === want && !/\s\/\s/.test(it.group));
      if (its.length < 5) continue;
      const off = its.filter((it) => guessMatMed(it) !== want).length;
      if (off / its.length >= 0.6) (p.hints ||= []).push(`Observação: ${off} de ${its.length} itens do grupo "${its[0].group}" parecem ser ${want === 'Materiais' ? 'medicamentos' : 'materiais'}. A importação segue a classificação do relatório; se os títulos estiverem trocados, o setor de TI pode corrigir o relatório.`);
    }
    p.format = p.format || 'pdf';
    return p;
  }
  const trashConflict = (res, ex) => res.status(409).json({ error: `O atendimento ${ex.attendance} está na lixeira.`, in_trash: true, trash_account_id: ex.id, existing_attendance: ex.attendance });

  app.post('/api/import/pdf/preview', M, async (req, res) => {
    try {
      const p = await parseFile(req.body?.file_base64 || '');
      const ex = h.get('SELECT id,attendance,patient,total_billed,deleted_at,last_import_at,discharge_date,modality,import_types FROM accounts WHERE attendance=?', p.metadata.attendance);
      p.items.forEach((it) => { it.type = catalog.groupType(it.group); it.usage_sector_std = catalog.sectorPeek(it.usage_sector); });
      const out = { ...p, preview: p.items, items_count: p.items.length, mode: 'create', types: typeSummary(p.items, ex && !ex.deleted_at ? importedTypes(ex) : []), prev_types: ex && !ex.deleted_at ? importedTypes(ex) : [], catalog_new: catalogNew(p.items), checks: p.checks || [], model: p.model || '', notes: p.notes || [], format: p.format, matmed_split: p.matmed_split || 0 };
      if (ex?.deleted_at) return res.json({ ...out, mode: 'trash', in_trash: true, trash_account_id: ex.id });
      if (ex) {
        const df = pdfDiff(ex.id, p.items);
        Object.assign(out, {
          mode: 'update',
          existing: { id: ex.id, attendance: ex.attendance, patient: ex.patient, total_billed: ex.total_billed, last_import_at: ex.last_import_at, discharge_date: ex.discharge_date, modality: ex.modality,
            items: h.get('SELECT COUNT(*) n FROM account_items WHERE account_id=?', ex.id).n },
          new_items: df.fresh, missing_items: df.missing, kept_count: df.kept, days_new: df.days_new, dates_backfill: df.relink.length,
          patient_mismatch: ex.patient.trim().toUpperCase() !== String(p.metadata.patient).trim().toUpperCase(),
        });
      }
      res.json(out);
    } catch (e) { err(res, 400, e.message); }
  });

  app.post('/api/import/pdf/confirm', M, async (req, res) => {
    try {
      const b64 = req.body?.file_base64 || '';
      const p = await parseFile(b64), m = p.metadata, t = nowDb();
      const isCsv = p.format === 'csv';
      const ex = h.get('SELECT * FROM accounts WHERE attendance=?', m.attendance);
      if (ex?.deleted_at) return trashConflict(res, ex);
      h.tx(() => applyCatalog(req.body));
      const allTypes = order([...new Set(p.items.map((it) => catalog.groupType(it.group)))]);
      const chosen = chosenTypes(res, req.body, allTypes); if (!chosen) return;
      const wanted = (it) => chosen.includes(catalog.groupType(it.group));
      const modality = req.body?.modality;
      if (!ex && !MODALITIES.includes(modality)) return err(res, 400, 'Informe a modalidade da conta: Conta aberta ou Pacote.');
      if (ex && modality && !MODALITIES.includes(modality)) return err(res, 400, 'Modalidade inválida.');
      const saved = 'conta_' + crypto.randomBytes(12).toString('hex') + (isCsv ? '.csv' : '.pdf');
      fs.writeFileSync(path.join(uploadsDir, saved), Buffer.from(b64, 'base64'));
      const insertItem = (accountId, it, key) => h.run("INSERT INTO account_items(account_id,code,description,group_id,quantity,billed_unit_value,reference_unit_value,billed_total_value,usage_sector,usage_sector_raw,item_status,source,import_key,created_at,item_date,item_time) VALUES(?,?,?,?,?,?,0,?,?,?,'Não auditado','pdf',?,?,?,?)",
        accountId, it.code, it.description, groupId(it.group), it.quantity, it.billed_unit_value, round2(it.line_total || it.quantity * it.billed_unit_value), catalog.sectorStd(it.usage_sector), String(it.usage_sector || '').trim(), key, t, it.item_date || '', it.item_time || '');

      if (ex) {
        // Atualização de conta existente: só entram os itens novos; análises feitas são preservadas.
        const result = h.tx(() => {
          const df = pdfDiff(ex.id, p.items);
          const prevTypes = importedTypes(ex);
          // Itens já existentes (importados antes da 2.1) ganham a data e passam para a chave nova.
          for (const r of df.relink) h.run('UPDATE account_items SET import_key=?,item_date=?,item_time=? WHERE id=?', r.key, r.date, r.time, r.id);
          df.fresh = df.fresh.filter(wanted);
          const retroDays = df.days_new.filter((x) => x.retro && df.fresh.some((it) => (it.item_date || '') === x.day));
          df.kept = p.items.length - df.fresh.length;
          for (const it of df.fresh) insertItem(ex.id, it, it.import_key);
          h.run('UPDATE accounts SET import_types=?,import_types_all=? WHERE id=?', JSON.stringify(order([...prevTypes, ...chosen])), JSON.stringify(order([...prevTypes, ...allTypes])), ex.id);
          const incoming = new Set(df.keys);
          for (const r of h.all("SELECT id,import_key FROM account_items WHERE account_id=? AND source='pdf' AND import_key IS NOT NULL", ex.id))
            h.run('UPDATE account_items SET missing_in_last_pdf=? WHERE id=?', incoming.has(r.import_key) ? 0 : 1, r.id);
          h.run(`UPDATE accounts SET source_file=?,last_import_at=?,guide_number=CASE WHEN ?<>'' THEN ? ELSE guide_number END,
            discharge_date=CASE WHEN ?<>'' THEN ? ELSE discharge_date END,admission_date=CASE WHEN admission_date='' THEN ? ELSE admission_date END,
            insurer=CASE WHEN insurer='' THEN ? ELSE insurer END,account_type=CASE WHEN account_type='' THEN ? ELSE account_type END,modality=CASE WHEN ?<>'' THEN ? ELSE modality END,updated_at=?,last_import_by=?,last_import_by_id=? WHERE id=?`,
            saved, t, m.guide_number || '', m.guide_number || '', m.discharge_date || '', m.discharge_date || '', m.admission_date || '', m.insurer || '', m.account_type || '', modality || '', modality || '', t, req.user.full_name, req.user.id, ex.id);
          if (modality && modality !== ex.modality) d.log('account', ex.id, 'Modalidade da conta definida', `${ex.modality || 'Não informada'} → ${modality}`);
          const before = ex.total_billed;
          d.recalcTotal(ex.id);
          const after = h.get('SELECT total_billed v FROM accounts WHERE id=?', ex.id).v;
          d.log('account', ex.id, isCsv ? 'Conta atualizada por CSV' : 'Conta atualizada por novo PDF', `Tipos importados: ${chosen.join(', ')}. ${df.fresh.length} item(ns) novo(s)${retroDays.length ? ` (lançamento retroativo em ${retroDays.map((x) => x.day.split('-').reverse().slice(0, 2).join('/')).join(', ')})` : ''}; ${df.missing.length} fora do novo PDF; total ${Number(before).toFixed(2)} → ${Number(after).toFixed(2)}`);
          d.recomputeAccount(ex.id);
          return { mode: 'update', types: chosen, new_items: df.fresh.length, kept: df.kept, missing: df.missing.length, retro_days: retroDays.map((x) => x.day), dates_backfill: df.relink.length, total_before: before, total_after: after };
        });
        return res.json({ ok: true, id: ex.id, attendance: ex.attendance, ...result });
      }

      const keys = pdfItemKeys(p.items, true);
      const picked = p.items.map((it, i) => ({ it, key: keys[i] })).filter((x) => wanted(x.it));
      if (!picked.length) return err(res, 400, 'Nenhum item do PDF pertence aos tipos marcados.');
      const id = h.tx(() => {
        const r = h.run('INSERT INTO accounts(attendance,attendance_raw,guide_number,patient,insurer,account_type,modality,admission_date,discharge_date,total_billed,audit_status,source,source_file,last_import_at,created_at,updated_at,imported_by,imported_by_id,last_import_by,last_import_by_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          m.attendance, m.attendance_raw || m.attendance, m.guide_number || '', m.patient, m.insurer, m.account_type, modality, m.admission_date, m.discharge_date, round2(m.total_billed), ACCOUNT.WAITING, isCsv ? 'csv' : 'pdf', saved, t, t, t, req.user.full_name, req.user.id, req.user.full_name, req.user.id);
        const accountId = Number(r.lastInsertRowid);
        picked.forEach((x) => insertItem(accountId, x.it, x.key));
        h.run('UPDATE accounts SET import_types=?,import_types_all=? WHERE id=?', JSON.stringify(chosen), JSON.stringify(allTypes), accountId);
        d.recalcTotal(accountId);
        d.log('account', accountId, isCsv ? 'Conta importada por CSV' : 'Conta importada por PDF', `${picked.length} de ${p.items.length} itens; tipos: ${chosen.join(', ')}${chosen.length < allTypes.length ? ` (importação parcial: ${chosen.length} de ${allTypes.length} tipos)` : ''}; ${isCsv ? 'CSV da consulta' : `${p.text_pages} páginas${p.format === 'spdata' ? ' (novo modelo)' : ''}`}${p.matmed_split ? `; ${p.matmed_split} itens separados entre materiais e medicamentos` : ''}; Registro ${m.attendance_raw}${m.guide_number ? '; Guia ' + m.guide_number : ''}; modalidade ${modality}`);
        return accountId;
      });
      res.json({ ok: true, mode: 'create', id, attendance: m.attendance, items_imported: picked.length, types: chosen, partial: chosen.length < allTypes.length });
    } catch (e) { err(res, 400, e.message); }
  });

  app.post('/api/import/preview', M, (req, res) => {
    try {
      const p = parseExcel(req.body?.file_base64 || '');
      res.json({ headers: p.headers, mapping: p.mapping, preview: p.data.slice(0, 8), row_count: p.data.length, has_items: !!(p.mapping.description || p.mapping.code) });
    } catch (e) { err(res, 400, e.message); }
  });

  app.post('/api/import/confirm', M, (req, res) => {
    try {
      const p = parseExcel(req.body?.file_base64 || ''), m = req.body?.mapping || p.mapping;
      if (!m.attendance || !m.patient) return err(res, 400, 'Mapeie atendimento e paciente.');
      const modality = req.body?.modality;
      if (!MODALITIES.includes(modality)) return err(res, 400, 'Informe a modalidade das contas novas desta planilha: Conta aberta ou Pacote.');
      const t = nowDb();
      const result = h.tx(() => {
        let imported = 0, items = 0, skipped = 0, duplicates = 0, inTrash = 0;
        const by = {}, seen = {}, touched = new Set();
        for (const row of p.data) {
          const raw = String(row[m.attendance] ?? '').trim(), attendance = normalizeAttendance(raw), patient = String(row[m.patient] ?? '').trim();
          if (!attendance || !patient) { skipped++; continue; }
          if (!by[attendance]) {
            const a = h.get('SELECT id,audit_status,deleted_at FROM accounts WHERE attendance=?', attendance);
            if (a && a.deleted_at) by[attendance] = { trash: true };
            else if (a) by[attendance] = { id: a.id };
            else {
              const r = h.run('INSERT INTO accounts(attendance,attendance_raw,patient,insurer,account_type,modality,admission_date,discharge_date,audit_status,source,last_import_at,created_at,updated_at,imported_by,imported_by_id,last_import_by,last_import_by_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                attendance, raw, patient, row[m.insurer] || '', row[m.account_type] || '', modality, toIsoDate(row[m.admission_date]) || row[m.admission_date] || '', toIsoDate(row[m.discharge_date]) || row[m.discharge_date] || '', ACCOUNT.WAITING, 'excel', t, t, t, req.user.full_name, req.user.id, req.user.full_name, req.user.id);
              by[attendance] = { id: Number(r.lastInsertRowid) };
              imported++;
            }
          }
          const acc = by[attendance];
          if (acc.trash) { inTrash++; continue; }
          const desc = String(row[m.description] ?? '').trim(), code = String(row[m.code] ?? '').trim();
          if (!desc && !code) continue;
          const qty = parseNumber(row[m.quantity], 1) || 1, unit = parseNumber(row[m.billed_unit_value], 0);
          const group = String(row[m.group] || 'Não classificado');
          // Chave da linha: evita duplicar itens ao reimportar o mesmo arquivo (linhas idênticas no mesmo arquivo são contadas).
          const base = [attendance, code, desc, qty, unit, group].join('|');
          seen[base] = (seen[base] || 0) + 1;
          const key = crypto.createHash('sha1').update(base + '|' + seen[base]).digest('hex');
          const ref = code ? h.get('SELECT id,reference_value FROM reference_items WHERE code=? LIMIT 1', code) : null;
          const r = h.run('INSERT OR IGNORE INTO account_items(account_id,reference_item_id,code,description,group_id,quantity,billed_unit_value,reference_unit_value,billed_total_value,item_status,source,import_key,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
            acc.id, ref?.id || null, code, desc || `Item código ${code}`, groupId(group), qty, unit, parseNumber(row[m.reference_unit_value], ref?.reference_value || 0), round2(qty * unit), 'Não auditado', 'excel', key, t);
          if (r.changes) { items++; touched.add(acc.id); } else duplicates++;
        }
        for (const id of touched) { d.recalcTotal(id); d.recomputeAccount(id); }
        d.log('import', 0, 'Importação Excel', `${imported} contas novas; ${items} itens; ${duplicates} itens já existentes ignorados; ${skipped} linhas sem atendimento/paciente${inTrash ? `; ${inTrash} linhas de contas na lixeira ignoradas` : ''}`);
        return { ok: true, accounts_imported: imported, items_imported: items, duplicates_skipped: duplicates, rows_skipped: skipped, trash_rows_skipped: inTrash };
      });
      res.json(result);
    } catch (e) { err(res, 400, e.message); }
  });
};
