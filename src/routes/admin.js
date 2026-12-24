'use strict';
// Acesso (primeiro administrador, login, senha), usuários e lixeira de contas.
const fs = require('fs');
const path = require('path');
const { nowDb, toDbString, fromDbString } = require('../util');
const { NC_CLOSED, ph } = require('../domain');
const A = require('../auth');

module.exports = function adminRoutes(app, { h, d, err, auth, settings, uploadsDir }) {
  const { requirePerm } = auth;
  const userRow = (id) => h.get('SELECT * FROM users WHERE id=?', id);

  // ---------- Primeiro acesso ----------
  app.get('/api/setup/status', (req, res) => res.json({ needs_setup: h.get('SELECT COUNT(*) n FROM users').n === 0 }));

  app.post('/api/setup/admin', (req, res) => {
    if (h.get('SELECT COUNT(*) n FROM users').n > 0) return err(res, 400, 'O primeiro administrador já foi criado.');
    const b = req.body || {};
    const username = A.normalizeUsername(b.username), fullName = String(b.full_name || '').trim();
    if (!fullName) return err(res, 400, 'Informe o nome completo.');
    if (!A.validUsername(username)) return err(res, 400, 'Use o formato nome.sobrenome (letras minúsculas, sem acentos).');
    const prob = A.passwordProblem(b.password, username);
    if (prob) return err(res, 400, prob);
    const t = nowDb();
    const r = h.run('INSERT INTO users(username,full_name,password_hash,profile,permissions,sectors,active,must_change_password,created_at,updated_at) VALUES(?,?,?,?,?,?,1,0,?,?)',
      username, fullName, A.hashPassword(b.password), 'Administrador', JSON.stringify(A.PROFILES.Administrador), '[]', t, t);
    const id = Number(r.lastInsertRowid);
    d.log('user', id, 'Primeiro administrador criado', `${fullName} (${username})`, fullName);
    const token = auth.createSession(id);
    h.run('UPDATE users SET last_login_at=? WHERE id=?', t, id);
    auth.setCookie(res, token);
    res.json({ ok: true, user: auth.publicUser(userRow(id)) });
  });

  // ---------- Login e sessão ----------
  app.post('/api/auth/login', (req, res) => {
    const b = req.body || {};
    const username = A.normalizeUsername(b.username);
    const u = h.get('SELECT * FROM users WHERE username=?', username);
    const generic = 'Usuário ou senha incorretos.';
    if (!u) return err(res, 401, generic);
    if (!u.active) return err(res, 401, 'Usuário desativado. Procure o administrador.');
    if (u.locked_until && u.locked_until > nowDb()) return err(res, 423, `Usuário bloqueado temporariamente por tentativas incorretas. Tente novamente após ${toLocalHM(u.locked_until)}.`);
    if (!A.verifyPassword(b.password, u.password_hash)) {
      const fails = (u.locked_until && u.locked_until <= nowDb() ? 0 : u.failed_attempts) + 1;
      if (fails >= A.LOCK_ATTEMPTS) {
        const until = toDbString(new Date(Date.now() + A.LOCK_MINUTES * 60000));
        h.run('UPDATE users SET failed_attempts=0,locked_until=? WHERE id=?', until, u.id);
        d.log('user', u.id, 'Usuário bloqueado por tentativas incorretas', `${A.LOCK_ATTEMPTS} tentativas`, 'Sistema');
        return err(res, 423, `Muitas tentativas incorretas. Usuário bloqueado por ${A.LOCK_MINUTES} minutos.`);
      }
      h.run("UPDATE users SET failed_attempts=?,locked_until='' WHERE id=?", fails, u.id);
      return err(res, 401, `${generic} Restam ${A.LOCK_ATTEMPTS - fails} tentativa(s).`);
    }
    h.run("UPDATE users SET failed_attempts=0,locked_until='',last_login_at=? WHERE id=?", nowDb(), u.id);
    d.log('user', u.id, 'Entrada no sistema', '', u.full_name);
    auth.setCookie(res, auth.createSession(u.id));
    res.json({ ok: true, user: auth.publicUser(userRow(u.id)) });
  });

  app.post('/api/auth/logout', (req, res) => {
    const cookie = String(req.headers.cookie || '').match(/am_session=([a-f0-9]+)/);
    if (cookie) h.run('DELETE FROM sessions WHERE token_hash=?', require('crypto').createHash('sha256').update(cookie[1]).digest('hex'));
    auth.clearCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const { user, reason } = auth.sessionUser(req);
    res.json({ needs_setup: h.get('SELECT COUNT(*) n FROM users').n === 0, user, reason: user ? null : reason, idle_minutes: auth.idleMinutes(), permissions_catalog: A.PERMISSIONS });
  });

  app.post('/api/auth/change-password', (req, res) => {
    const b = req.body || {};
    const u = userRow(req.user.id);
    if (!A.verifyPassword(b.current_password, u.password_hash)) return err(res, 400, 'A senha atual não confere.');
    const prob = A.passwordProblem(b.new_password, u.username);
    if (prob) return err(res, 400, prob);
    if (b.current_password === b.new_password) return err(res, 400, 'A nova senha deve ser diferente da atual.');
    h.run('UPDATE users SET password_hash=?,must_change_password=0,updated_at=? WHERE id=?', A.hashPassword(b.new_password), nowDb(), u.id);
    d.log('user', u.id, 'Senha alterada pelo próprio usuário');
    res.json({ ok: true, user: auth.publicUser(userRow(u.id)) });
  });

  // ---------- Usuários ----------
  const sanitizePerms = (arr) => [...new Set((Array.isArray(arr) ? arr : []).filter((k) => A.PERM_KEYS.includes(k)))];
  const CATS = ['Enfermagem', 'Médico', 'Farmácia', 'Fisioterapia', 'Psicologia', 'Nutrição', 'Fonoaudiologia', 'Outro'];
  const sanitizeCats = (arr) => [...new Set((Array.isArray(arr) ? arr : []).map((s) => String(s).trim()).filter((s) => CATS.includes(s)))];
  const sanitizeProf = (v) => (CATS.includes(String(v || '').trim()) ? String(v).trim() : '');
  const sanitizeSectors = (arr) => [...new Set((Array.isArray(arr) ? arr : []).map((s) => String(s).trim()).filter(Boolean))];

  app.get('/api/users', requirePerm('users.manage'), (req, res) => {
    res.json({
      users: h.all('SELECT * FROM users ORDER BY active DESC, full_name').map(auth.publicUser),
      profiles: A.PROFILES, permissions: A.PERMISSIONS, categories: CATS,
      sectors: h.all("SELECT value FROM lookup_values WHERE kind='sector' AND active=1 ORDER BY value").map((x) => x.value),
    });
  });

  app.post('/api/users', requirePerm('users.manage'), (req, res) => {
    const b = req.body || {};
    const username = A.normalizeUsername(b.username), fullName = String(b.full_name || '').trim();
    if (!fullName) return err(res, 400, 'Informe o nome completo.');
    if (!A.validUsername(username)) return err(res, 400, 'Use o formato nome.sobrenome (letras minúsculas, sem acentos).');
    if (h.get('SELECT id FROM users WHERE username=?', username)) return err(res, 409, `O usuário ${username} já existe.`);
    b.profile = A.profileName(b.profile);
    if (!A.PROFILES[b.profile]) return err(res, 400, 'Escolha um perfil.');
    const prob = A.passwordProblem(b.password, username);
    if (prob) return err(res, 400, 'Senha provisória: ' + prob);
    const perms = b.permissions ? sanitizePerms(b.permissions) : A.PROFILES[b.profile];
    const sectors = sanitizeSectors(b.sectors);
    if (perms.includes('ncs.respond') && !perms.includes('view.all') && !sectors.length) return err(res, 400, 'Informe ao menos um setor para quem responde pendências.');
    if (A.isAreaManager(b.profile) && !perms.includes('view.all') && !sectors.length) return err(res, 400, 'Informe os setores que este gestor acompanha.');
    const t = nowDb();
    const r = h.run('INSERT INTO users(username,full_name,password_hash,profile,permissions,sectors,categories,active,must_change_password,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,1,?,?)',
      username, fullName, A.hashPassword(b.password), b.profile, JSON.stringify(perms), JSON.stringify(sectors), JSON.stringify(sanitizeCats(b.categories)), t, t);
    h.run('UPDATE users SET profession=?,view_categories=? WHERE id=?', sanitizeProf(b.profession), JSON.stringify(sanitizeCats(b.view_categories)), Number(r.lastInsertRowid));
    const id = Number(r.lastInsertRowid);
    d.log('user', id, 'Usuário criado', `${fullName} (${username}) · perfil ${b.profile} · permissões: ${perms.join(', ') || 'nenhuma'}${sectors.length ? ' · setores: ' + sectors.join(', ') : ''}`);
    res.json({ ok: true, user: auth.publicUser(userRow(id)) });
  });

  app.put('/api/users/:id', requirePerm('users.manage'), (req, res) => {
    const u = userRow(Number(req.params.id));
    if (!u) return err(res, 404, 'Usuário não encontrado.');
    const b = req.body || {};
    const before = auth.publicUser(u);
    const fullName = b.full_name !== undefined ? String(b.full_name).trim() : u.full_name;
    if (!fullName) return err(res, 400, 'Informe o nome completo.');
    const profile = A.profileName(b.profile !== undefined ? b.profile : u.profile);
    if (!A.PROFILES[profile]) return err(res, 400, 'Perfil inválido.');
    const perms = b.permissions !== undefined ? sanitizePerms(b.permissions) : before.permissions;
    const sectors = b.sectors !== undefined ? sanitizeSectors(b.sectors) : before.sectors;
    const active = b.active !== undefined ? !!b.active : before.active;
    const isSelf = u.id === req.user.id;
    if (isSelf && !perms.includes('users.manage')) return err(res, 400, 'Você não pode retirar a sua própria permissão de gerenciar usuários.');
    if (isSelf && !active) return err(res, 400, 'Você não pode desativar o seu próprio usuário.');
    const willBeAdmin = active && perms.includes('users.manage');
    if (!willBeAdmin && auth.adminCount(u.id) === 0) return err(res, 400, 'O sistema precisa de pelo menos um usuário ativo com permissão de gerenciar usuários.');
    if (perms.includes('ncs.respond') && !perms.includes('view.all') && !sectors.length) return err(res, 400, 'Informe ao menos um setor para quem responde pendências.');
    if (A.isAreaManager(profile) && !perms.includes('view.all') && !sectors.length) return err(res, 400, 'Informe os setores que este gestor acompanha.');
    const categories = b.categories !== undefined ? sanitizeCats(b.categories) : before.categories;
    const profession = b.profession !== undefined ? sanitizeProf(b.profession) : before.profession;
    const viewCats = b.view_categories !== undefined ? sanitizeCats(b.view_categories) : before.view_categories;
    h.run('UPDATE users SET full_name=?,profile=?,permissions=?,sectors=?,categories=?,profession=?,view_categories=?,active=?,updated_at=? WHERE id=?', fullName, profile, JSON.stringify(perms), JSON.stringify(sectors), JSON.stringify(categories), profession, JSON.stringify(viewCats), active ? 1 : 0, nowDb(), u.id);
    if (!active) h.run('DELETE FROM sessions WHERE user_id=?', u.id);
    const changes = [];
    if (fullName !== before.full_name) changes.push(`nome: ${before.full_name} → ${fullName}`);
    if (profile !== before.profile) changes.push(`perfil: ${before.profile} → ${profile}`);
    const added = perms.filter((p) => !before.permissions.includes(p)), removed = before.permissions.filter((p) => !perms.includes(p));
    if (added.length) changes.push('permissões concedidas: ' + added.join(', '));
    if (removed.length) changes.push('permissões retiradas: ' + removed.join(', '));
    if (JSON.stringify(sectors) !== JSON.stringify(before.sectors)) changes.push(`setores: ${before.sectors.join(', ') || '—'} → ${sectors.join(', ') || '—'}`);
    if (JSON.stringify(categories) !== JSON.stringify(before.categories || [])) changes.push(`categorias: ${(before.categories || []).join(', ') || '—'} → ${categories.join(', ') || '—'}`);
    if (profession !== (before.profession || '')) changes.push(`profissão: ${before.profession || '—'} → ${profession || '—'}`);
    if (JSON.stringify(viewCats) !== JSON.stringify(before.view_categories || [])) changes.push(`categorias que vê: ${(before.view_categories || []).join(', ') || 'todas'} → ${viewCats.join(', ') || 'todas'}`);
    if (active !== before.active) changes.push(active ? 'usuário reativado' : 'usuário desativado');
    if (changes.length) d.log('user', u.id, 'Usuário alterado', `${u.username}: ${changes.join('; ')}`);
    res.json({ ok: true, user: auth.publicUser(userRow(u.id)) });
  });

  app.post('/api/users/:id/reset-password', requirePerm('users.manage'), (req, res) => {
    const u = userRow(Number(req.params.id));
    if (!u) return err(res, 404, 'Usuário não encontrado.');
    const prob = A.passwordProblem(req.body?.password, u.username);
    if (prob) return err(res, 400, 'Senha provisória: ' + prob);
    h.run("UPDATE users SET password_hash=?,must_change_password=1,failed_attempts=0,locked_until='',updated_at=? WHERE id=?", A.hashPassword(req.body.password), nowDb(), u.id);
    h.run('DELETE FROM sessions WHERE user_id=?', u.id);
    d.log('user', u.id, 'Senha redefinida pelo administrador', `${u.username} deverá trocar no próximo acesso`);
    res.json({ ok: true });
  });

  // ---------- Lixeira ----------
  const trashDays = () => Math.max(1, Number(settings().trash_days) || 30);

  app.delete('/api/accounts/:id', requirePerm('accounts.delete'), (req, res) => {
    const id = Number(req.params.id);
    const a = h.get("SELECT * FROM accounts WHERE id=? AND deleted_at=''", id);
    if (!a) return err(res, 404, 'Conta não encontrada.');
    const b = req.body || {};
    const reason = String(b.reason || '').trim();
    if (reason.length < 10) return err(res, 400, 'Descreva o motivo da exclusão (mínimo de 10 caracteres).');
    if (String(b.confirm_attendance || '').trim().replace(/^0+(?=\d)/, '') !== a.attendance) return err(res, 400, `Digite o número do atendimento (${a.attendance}) para confirmar.`);
    const summary = {
      insurer: a.insurer, account_type: a.account_type, total_billed: a.total_billed, audit_status: a.audit_status, source: a.source,
      items: h.get('SELECT COUNT(*) n FROM account_items WHERE account_id=?', id).n,
      ncs: h.get('SELECT COUNT(*) n FROM nonconformities WHERE account_id=?', id).n,
      ncs_open: h.get(`SELECT COUNT(*) n FROM nonconformities WHERE account_id=? AND status NOT IN (${ph(NC_CLOSED)})`, id, ...NC_CLOSED).n,
      glosas: h.get("SELECT COUNT(*) n FROM nonconformities WHERE account_id=? AND phase='GLOSA'", id).n,
      glosa_value: h.get("SELECT COALESCE(SUM(potential_value),0) v FROM nonconformities WHERE account_id=? AND phase='GLOSA'", id).v,
    };
    const t = nowDb(), who = req.user.full_name;
    h.tx(() => {
      h.run('UPDATE accounts SET deleted_at=?,deleted_by=?,delete_reason=? WHERE id=?', t, who, reason, id);
      h.run('INSERT INTO account_deletions(account_id,attendance,patient,summary,reason,deleted_by,deleted_at) VALUES(?,?,?,?,?,?,?)', id, a.attendance, a.patient, JSON.stringify(summary), reason, who, t);
      d.log('account', id, 'Conta enviada para a lixeira', `Atendimento ${a.attendance}. Motivo: ${reason}`);
    });
    res.json({ ok: true, restore_until: toDbString(new Date(Date.now() + trashDays() * 86400000)) });
  });

  app.get('/api/trash', requirePerm('accounts.delete'), (req, res) => {
    const days = trashDays();
    const rows = h.all(`SELECT a.id,a.attendance,a.patient,a.insurer,a.total_billed,a.audit_status,a.deleted_at,a.deleted_by,a.delete_reason,
      (SELECT COUNT(*) FROM account_items i WHERE i.account_id=a.id) items_total,(SELECT COUNT(*) FROM nonconformities n WHERE n.account_id=a.id) nc_total
      FROM accounts a WHERE a.deleted_at<>'' ORDER BY a.deleted_at DESC`);
    res.json({
      days,
      accounts: rows.map((r) => ({ ...r, purge_at: toDbString(new Date(fromDbString(r.deleted_at).getTime() + days * 86400000)) })),
      log: h.all('SELECT * FROM account_deletions ORDER BY id DESC LIMIT 200'),
    });
  });

  app.post('/api/trash/:id/restore', requirePerm('accounts.delete'), (req, res) => {
    const id = Number(req.params.id);
    const a = h.get("SELECT * FROM accounts WHERE id=? AND deleted_at<>''", id);
    if (!a) return err(res, 404, 'Conta não está na lixeira.');
    h.tx(() => {
      h.run("UPDATE accounts SET deleted_at='',deleted_by='',delete_reason='',updated_at=? WHERE id=?", nowDb(), id);
      h.run("UPDATE account_deletions SET restored_by=?,restored_at=? WHERE account_id=? AND restored_at='' AND purged_at=''", req.user.full_name, nowDb(), id);
      d.log('account', id, 'Conta restaurada da lixeira', `Atendimento ${a.attendance}`);
    });
    res.json({ ok: true, attendance: a.attendance });
  });

  /** Exclusão definitiva: apaga dados e anexos. O registro em account_deletions permanece. */
  function purge(id, who) {
    const a = h.get("SELECT * FROM accounts WHERE id=? AND deleted_at<>''", id);
    if (!a) return false;
    const files = [a.source_file, ...h.all('SELECT evidence_file f FROM nonconformities WHERE account_id=?', id).map((x) => x.f),
      ...h.all('SELECT t.attachment f FROM treatments t JOIN nonconformities n ON n.id=t.nc_id WHERE n.account_id=?', id).map((x) => x.f)].filter(Boolean);
    h.tx(() => {
      h.run('DELETE FROM treatments WHERE nc_id IN (SELECT id FROM nonconformities WHERE account_id=?)', id);
      h.run('DELETE FROM notifications WHERE nc_id IN (SELECT id FROM nonconformities WHERE account_id=?)', id);
      h.run('DELETE FROM nonconformities WHERE account_id=?', id);
      h.run('DELETE FROM account_items WHERE account_id=?', id);
      h.run('DELETE FROM account_days WHERE account_id=?', id);
      h.run('DELETE FROM account_day_sectors WHERE account_id=?', id);
      h.run('DELETE FROM accounts WHERE id=?', id);
      h.run("UPDATE account_deletions SET purged_by=?,purged_at=? WHERE account_id=? AND purged_at='' AND restored_at=''", who, nowDb(), id);
      d.log('account', id, 'Conta excluída definitivamente', `Atendimento ${a.attendance} · ${a.patient}`, who);
    });
    for (const f of files) { try { fs.unlinkSync(path.join(uploadsDir, path.basename(f))); } catch (_) {} }
    return true;
  }

  app.post('/api/trash/:id/purge', requirePerm('accounts.delete'), (req, res) => {
    if (!purge(Number(req.params.id), req.user.full_name)) return err(res, 404, 'Conta não está na lixeira.');
    res.json({ ok: true });
  });
  app.post('/api/trash/empty', requirePerm('accounts.delete'), (req, res) => {
    let n = 0;
    for (const { id } of h.all("SELECT id FROM accounts WHERE deleted_at<>''")) if (purge(id, req.user.full_name)) n++;
    res.json({ ok: true, purged: n });
  });

  /** Remove definitivamente as contas com mais de N dias na lixeira (rodado no início e de hora em hora). */
  function autoPurge() {
    const limit = toDbString(new Date(Date.now() - trashDays() * 86400000));
    let n = 0;
    for (const { id } of h.all("SELECT id FROM accounts WHERE deleted_at<>'' AND deleted_at<?", limit)) if (purge(id, `Sistema (${trashDays()} dias na lixeira)`)) n++;
    return n;
  }
  return { autoPurge };
};

function toLocalHM(dbStr) {
  const d = fromDbString(dbStr);
  return d ? new Date(d.getTime() - 3 * 3600000).toISOString().slice(11, 16) : '';
}
