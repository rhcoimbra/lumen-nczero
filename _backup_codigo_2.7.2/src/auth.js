'use strict';
const APP_VERSION = require('../package.json').version;
// Usuários, senhas, sessões e permissões do AUDIT MED.
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');
const { nowDb, toDbString, fromDbString } = require('./util');

// ---------- Catálogo de permissões (ajustáveis por usuário) ----------
const PERMISSIONS = [
  { key: 'accounts.manage', label: 'Importar e cadastrar contas, incluir itens', group: 'Auditoria' },
  { key: 'audit.items', label: 'Auditar itens e registrar não conformidade', group: 'Auditoria' },
  { key: 'ncs.workflow', label: 'Encaminhar, validar e devolver ocorrências', group: 'Auditoria' },
  { key: 'ncs.glosa', label: 'Aplicar glosa', group: 'Auditoria' },
  { key: 'ncs.delete', label: 'Excluir NC sem precisar de autorização', group: 'Auditoria' },
  { key: 'ncs.respond', label: 'Responder NCs encaminhadas aos seus setores', group: 'Setor' },
  { key: 'view.all', label: 'Ver todas as contas (sem esta, só as dos seus setores)', group: 'Consulta' },
  { key: 'analytics.view', label: 'Ver indicadores e valores financeiros', group: 'Consulta' },
  { key: 'reports.nc', label: 'Relatório mensal de NCs (do próprio setor ou categoria; gestão vê tudo)', group: 'Consulta' },
  { key: 'mgmt.panel', label: 'Painel gerencial de NCs (apresentação semanal, só gestão)', group: 'Consulta' },
  { key: 'ncs.delete.approve', label: 'Autorizar exclusão de NC', group: 'Administração' },
  { key: 'accounts.delete', label: 'Excluir conta (lixeira), restaurar e esvaziar', group: 'Administração' },
  { key: 'users.manage', label: 'Gerenciar usuários e permissões', group: 'Administração' },
  { key: 'settings.manage', label: 'Configurações e cadastros', group: 'Administração' },
];
const PERM_KEYS = PERMISSIONS.map((p) => p.key);
// Perfis são modelos: definem as permissões iniciais, que podem ser ajustadas por usuário.
const PROFILES = {
  Administrador: [...PERM_KEYS],
  Auditor: ['accounts.manage', 'audit.items', 'ncs.workflow', 'ncs.glosa', 'view.all', 'analytics.view', 'reports.nc'],
  Setor: ['ncs.respond', 'reports.nc'],
  'Gestão financeira': ['view.all', 'analytics.view', 'reports.nc', 'mgmt.panel', 'ncs.delete.approve'],
  // 2.3: acompanham e cobram as NCs dos setores marcados no cadastro; não corrigem.
  'Gestor assistencial': ['analytics.view', 'reports.nc'],
  'Gestor administrativo': ['analytics.view', 'reports.nc'],
};
// Nomes antigos aceitos (2.3: "Gestor" virou "Gestão financeira").
const PROFILE_ALIAS = { Gestor: 'Gestão financeira' };
const profileName = (p) => PROFILE_ALIAS[p] || p;
const isAreaManager = (p) => p === 'Gestor assistencial' || p === 'Gestor administrativo';

// ---------- Senhas ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function verifyPassword(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const got = crypto.scryptSync(String(pw), Buffer.from(saltHex, 'hex'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(expected, got);
}
function passwordProblem(pw, username = '') {
  const s = String(pw || '');
  if (s.length < 8) return 'A senha deve ter pelo menos 8 caracteres.';
  if (!/[A-Za-z]/.test(s) || !/\d/.test(s)) return 'A senha deve ter letras e números.';
  if (username && s.toLowerCase().includes(String(username).toLowerCase())) return 'A senha não pode conter o nome de usuário.';
  return null;
}

// nome.sobrenome: minúsculas, sem acentos, ao menos um ponto.
function normalizeUsername(v) {
  return String(v || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '.');
}
const validUsername = (u) => /^[a-z0-9]+(\.[a-z0-9]+)+$/.test(u) && u.length <= 60;

// ---------- Contexto da requisição (usuário atual para o histórico) ----------
const als = new AsyncLocalStorage();
const currentUser = () => als.getStore()?.user || null;
const actorName = () => currentUser()?.full_name || 'Usuário local';

const LOCK_ATTEMPTS = 5, LOCK_MINUTES = 15;
const COOKIE = 'am_session';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function makeAuth(h, settings) {
  const idleMinutes = () => Math.max(5, Number(settings().session_idle_minutes) || 60);

  const publicUser = (u) => u && ({
    id: u.id, username: u.username, full_name: u.full_name, profile: u.profile,
    permissions: JSON.parse(u.permissions || '[]'), sectors: JSON.parse(u.sectors || '[]'), categories: JSON.parse(u.categories || '[]'), profession: u.profession || '', view_categories: JSON.parse(u.view_categories || '[]'),
    active: !!u.active, must_change_password: !!u.must_change_password, last_login_at: u.last_login_at,
    custom: isCustom(u),
  });
  function isCustom(u) {
    const tpl = PROFILES[profileName(u.profile)] || [];
    const p = JSON.parse(u.permissions || '[]');
    return tpl.length !== p.length || tpl.some((k) => !p.includes(k));
  }

  function createSession(userId) {
    const token = crypto.randomBytes(32).toString('hex');
    h.run('INSERT INTO sessions(token_hash,user_id,created_at,last_seen_at) VALUES(?,?,?,?)', sha(token), userId, nowDb(), nowDb());
    return token;
  }
  // 2.0: com APP_URL em https (servidor atrás do Nginx), o cookie só trafega em HTTPS.
  const SECURE = /^true$/i.test(process.env.COOKIE_SECURE || '') || (!/^false$/i.test(process.env.COOKIE_SECURE || '') && /^https:/i.test(process.env.APP_URL || ''));
  const setCookie = (res, token) => res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/${SECURE ? '; Secure' : ''}`);
  const clearCookie = (res) => res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${SECURE ? '; Secure' : ''}`);

  /** Lê a sessão do cookie, aplica o tempo de inatividade e carrega o usuário. */
  function sessionUser(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (!token) return { user: null, reason: 'sem_sessao' };
    const s = h.get('SELECT * FROM sessions WHERE token_hash=?', sha(token));
    if (!s) return { user: null, reason: 'sem_sessao' };
    const idleMs = Date.now() - fromDbString(s.last_seen_at).getTime();
    if (idleMs > idleMinutes() * 60000) { h.run('DELETE FROM sessions WHERE id=?', s.id); return { user: null, reason: 'expirada' }; }
    const u = h.get('SELECT * FROM users WHERE id=?', s.user_id);
    if (!u || !u.active) { h.run('DELETE FROM sessions WHERE id=?', s.id); return { user: null, reason: 'inativo' }; }
    h.run('UPDATE sessions SET last_seen_at=? WHERE id=?', nowDb(), s.id);
    return { user: publicUser(u), session: s };
  }

  const can = (user, perm) => !!user && user.permissions.includes(perm);
  const adminCount = (exceptId = 0) =>
    h.all('SELECT id,permissions FROM users WHERE active=1 AND id<>?', exceptId).filter((u) => JSON.parse(u.permissions || '[]').includes('users.manage')).length;

  // Rotas abertas (sem login).
  const OPEN = ['/api/auth/login', '/api/auth/logout', '/api/auth/me', '/api/setup/status', '/api/setup/admin', '/api/version'];

  /** Middleware: exige sessão em /api e /uploads, injeta req.user e o contexto do histórico. */
  function middleware(req, res, next) {
    const needs = req.path.startsWith('/api/') || req.path.startsWith('/uploads/');
    // Proteção contra requisições forjadas por outros sites: alterações exigem o cabeçalho do próprio sistema.
    if (needs && !['GET', 'HEAD'].includes(req.method) && req.get('X-Audit-Med') !== '1')
      return res.status(403).json({ error: 'Requisição recusada (origem não reconhecida).' });
    // Tela aberta antes de uma atualização: recusa alterações até recarregar (evita enviar formulário antigo).
    if (needs && !['GET', 'HEAD'].includes(req.method) && !OPEN.includes(req.path) && req.get('X-App-Version') !== APP_VERSION)
      return res.status(409).json({ error: `O Lumen foi atualizado para a versão ${APP_VERSION}. Recarregue a página (Ctrl+F5) e refaça a operação.`, reason: 'versao', version: APP_VERSION });
    if (!needs || OPEN.includes(req.path)) return als.run({ user: null }, next);
    const { user, reason } = sessionUser(req);
    if (!user) return res.status(401).json({ error: reason === 'expirada' ? 'Sessão encerrada por inatividade. Entre novamente.' : 'Entre com seu usuário e senha.', reason });
    if (user.must_change_password && !['/api/auth/change-password', '/api/auth/logout', '/api/meta'].includes(req.path))
      return res.status(403).json({ error: 'Troque a senha provisória para continuar.', reason: 'trocar_senha' });
    req.user = user;
    als.run({ user }, next);
  }

  /** Guarda de rota: exige uma (ou alguma) das permissões. */
  const requirePerm = (...perms) => (req, res, next) =>
    perms.some((p) => can(req.user, p)) ? next() : res.status(403).json({ error: 'Seu usuário não tem permissão para esta ação.' });

  return { middleware, sessionUser, requirePerm, can, publicUser, createSession, setCookie, clearCookie, adminCount, idleMinutes };
}

module.exports = {
  PERMISSIONS, PERM_KEYS, PROFILES, PROFILE_ALIAS, profileName, isAreaManager, hashPassword, verifyPassword, passwordProblem, normalizeUsername, validUsername,
  makeAuth, currentUser, actorName, als, LOCK_ATTEMPTS, LOCK_MINUTES, toDbString,
};
