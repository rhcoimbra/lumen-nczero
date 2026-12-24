'use strict';
/* Lumen · NC Zero (antigo AUDIT MED) — interface
   Navegação por endereço (#/...), cliques tratados por delegação (data-*) e todo texto dinâmico escapado. */

// ---------------- Utilidades ----------------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------------- 2.6.0: ícones de setor (padrão Natus) ----------------
// O arquivo é escolhido pelo nome do setor. Setor sem ícone parecido recebe o ícone neutro.
const SEC_ICON_RULES = [
  [/uti.*(neo|rn)|neonat/, 'uti-neo'], [/uti.*ped|pediatrica.*uti/, 'uti-ped'], [/\buti\b|terapia intensiva|\bcti\b/, 'uti-adulto'],
  [/\b(ui|uni)\b.*ped|pediatri|\b(ui|uni)\b.*infant/, 'uni-ped'], [/\b(ui|uni)\b|internac|enfermaria|apartamento/, 'uni-adulto'],
  [/emerg|pronto.?socorro|\bps\b/, 'emergencia'], [/centro cirurg|\bcc\b|bloco cirurg|cirurgia/, 'cc'],
  [/farmac/, 'farmacia'], [/nutri|dietet|lactario|\bsndc\b/, 'nutricao-producao'], [/auditoria/, 'auditoria-de-contas'],
  [/\bcme\b|central de material|esteriliz/, 'cme'], [/fisio|fono/, 'fisio-e-fono'], [/psicolog/, 'psicologia'],
  [/engenharia clinica|eng\.? clinica/, 'engenharia-clinica'], [/engenharia|predial|manutenc/, 'engenharia-predial'],
  [/almox|suprimento/, 'almoxarifado'], [/compras/, 'compras'], [/faturam/, 'faturamento'], [/glosa/, 'glosas'], [/tesour/, 'tesouraria'],
  [/contabil/, 'contabilidade'], [/controlad/, 'controladora'], [/financ/, 'financeiro'], [/ccih|controle de infec/, 'ccih'],
  [/qualidade/, 'qualidade'], [/hotelaria|higien|limpeza/, 'hotelaria-e-higienizacao'], [/seguranca/, 'seguranca-patrimonial'], [/sesmt/, 'sesmt'],
  [/leitos|regulacao/, 'gerenciamento-de-leitos'], [/ouvidoria|cartorio/, 'ouvidoria-cartorio'], [/educacao|\bnep\b/, 'educacao-permanente'],
  [/atendimento|recepcao|\bsac\b/, 'atendimento'], [/patrimonio|licenciamento/, 'patrimonio-e-licenciamento'], [/pabx|telefon/, 'pabx'],
  [/\bti\b|tecnologia|informatica/, 'ti'], [/enfermagem/, 'gerencia-de-enfermagem'], [/pessoas|\brh\b|recursos humanos|dp\b/, 'gestao-de-pessoas'],
  [/diretoria medica|coordenacao medica/, 'diretoria-medica'], [/operacional/, 'gerencia-operacional'], [/conselho/, 'conselho-administrativo'],
  [/diretoria/, 'diretoria-executiva'], [/cemed/, 'cemed'],
];
const secKey = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 .\/]/g, ' ').replace(/\s+/g, ' ').trim();
const secIconName = (name) => { const k = secKey(name); if (!k) return ''; const r = SEC_ICON_RULES.find(([re]) => re.test(k)); return r ? r[1] : 'generico'; };
/** Ícone do setor (imagem pequena). `cls`: 'sm' (18 px), '' (22 px) ou 'lg' (30 px). Vazio quando não há nome de setor. */
const secIcon = (name, cls = '') => { const f = secIconName(name); return !f || /^setor nao informado/.test(secKey(name)) ? '' : `<img class="sec-ic ${cls}" src="/icons/setores/${f}.png" alt="" loading="lazy" decoding="async">`; };
/** Ícone + nome do setor, já com o texto protegido. */
const secTxt = (name, cls = '') => secIcon(name, cls) + esc(name);
const money = (v) => (v === null || v === undefined ? '—' : Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const numf = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const TZ = 'America/Sao_Paulo';
const parseUtc = (s) => (s ? new Date(String(s).replace(' ', 'T') + 'Z') : null);
const fmtDT = (s) => { const d = parseUtc(s); return d && !isNaN(d) ? d.toLocaleString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'; };
const fmtDay = (s) => { if (!s) return '—'; const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(s); };
function relTime(s) {
  const d = parseUtc(s); if (!d) return '';
  const diff = d.getTime() - Date.now(), h = Math.abs(diff) / 3600000;
  const txt = h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} dias`;
  return diff >= 0 ? `em ${txt}` : `há ${txt}`;
}
const plain = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// Versão do servidor quando esta tela foi carregada: vai em toda alteração; se o servidor for atualizado, ele recusa e pede para recarregar.
const LOADED_VERSION = fetch('/api/version').then((r) => r.json()).then((m) => m.version).catch(() => '');
function showUpdateBanner(v) {
  if (document.getElementById('updBar')) return;
  const el = document.createElement('div');
  el.id = 'updBar'; el.setAttribute('role', 'alert');
  el.innerHTML = `<span>O Lumen foi atualizado${v ? ` para a versão ${esc(v)}` : ''}. Recarregue a página para continuar; o que for enviado por esta tela será recusado.</span><button class="btn sm primary" type="button">Recarregar</button>`;
  el.querySelector('button').onclick = () => location.reload();
  document.body.appendChild(el);
}
async function checkVersion() {
  try { const [mine, now] = await Promise.all([LOADED_VERSION, fetch('/api/version').then((r) => r.json())]); if (mine && now.version && now.version !== mine) showUpdateBanner(now.version); } catch (_) {}
}
async function api(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { 'Content-Type': 'application/json', 'X-Audit-Med': '1', 'X-App-Version': await LOADED_VERSION, ...(opts.headers || {}) } });
  let j = {};
  try { j = await r.json(); } catch (_) {}
  if (r.status === 401 && !url.startsWith('/api/auth/') && !url.startsWith('/api/setup/')) loginScreen(j.error);
  if (r.status === 403 && j.reason === 'trocar_senha') changePasswordScreen(true);
  if (r.status === 409 && j.reason === 'versao') showUpdateBanner(j.version);
  if (!r.ok) { const e = new Error(j.error || `Erro ${r.status} na operação.`); e.status = r.status; e.data = j; throw e; }
  return j;
}
const post = (url, body) => api(url, { method: 'POST', body: JSON.stringify(body || {}) });

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => { const s = String(reader.result || ''), i = s.indexOf(','); i < 0 ? reject(new Error('Não foi possível ler o arquivo.')) : resolve(s.slice(i + 1)); };
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo. Selecione-o novamente.'));
    reader.readAsDataURL(file);
  });
}

// ---------------- Ícones ----------------
const I = {
  home: '<path d="M4 11l8-6 8 6v8a1 1 0 01-1 1h-4v-6H9v6H5a1 1 0 01-1-1z"/>',
  inbox: '<path d="M4 13l2.5-7h11L20 13v5a1 1 0 01-1 1H5a1 1 0 01-1-1z"/><path d="M4 13h4l1.5 2.5h5L16 13h4"/>',
  wrench: '<path d="M14.5 6.5a4 4 0 00-5.2 5.2L4 17l3 3 5.3-5.3a4 4 0 005.2-5.2l-2.5 2.5-2.5-.5-.5-2.5z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  flag: '<path d="M6 21V4m0 0h10l-2 4 2 4H6"/>',
  bell: '<path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 004 0"/>',
  minus: '<circle cx="12" cy="12" r="8"/><path d="M8.5 12h7"/>',
  clip: '<path d="M8 7h8M8 11h8M8 15h5"/><rect x="4" y="3" width="16" height="18" rx="2"/>',
  send: '<path d="M4 12l16-8-6 16-2.5-6.5z"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4.5l3 2"/>',
  done: '<circle cx="12" cy="12" r="8"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>',
  chart: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  pie: '<path d="M12 3v9h9"/><circle cx="12" cy="12" r="9"/>',
  users: '<circle cx="9" cy="9" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0111 0M16 6.5a3 3 0 010 5.6M17.5 19a5 5 0 00-2.2-4.1"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20a7 7 0 0114 0"/>',
  tag: '<path d="M3.5 12.5V4h8.5l8.5 8.5-8.5 8.5z"/><circle cx="8" cy="8.5" r="1.2"/>',
  coin: '<ellipse cx="12" cy="7" rx="7" ry="3"/><path d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M4.2 7.5l2 1.2M17.8 15.3l2 1.2M4.2 16.5l2-1.2M17.8 8.7l2-1.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  upload: '<path d="M12 16V4m0 0l-4.5 4.5M12 4l4.5 4.5M5 16v3a1 1 0 001 1h12a1 1 0 001-1v-3"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  back: '<path d="M15 6l-6 6 6 6"/>',
  alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.2v.3"/>',
  trash: '<path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  doc: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
  refresh: '<path d="M19 8a7.5 7.5 0 10.9 6"/><path d="M19.5 3.5V8H15"/>',
  shield: '<path d="M12 3l7 3v5.5c0 4.4-3 8-7 9.5-4-1.5-7-5.1-7-9.5V6z"/><path d="M9 12l2 2 4-4"/>',
  bin: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/>',
  flow: '<path d="M4 6h10M4 12h16M4 18h7"/><path d="M16 15l3 3-3 3"/>',
  download: '<path d="M12 4v11"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  book: '<path d="M4.5 19.5V5a2 2 0 012-2h13v16H6.5a2 2 0 00-2 2z"/><path d="M8.5 7h7"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2 2M14 9l1.5 1.5"/>',
};
const ic = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[n] || ''}</svg>`;

// ---------------- Selos de situação ----------------
const TAG = {
  'Aguardando auditoria': 'petrol', 'Em auditoria': 'amber', 'Em correção': 'blue', 'Auditada': 'green', 'Liberada para faturamento': 'green',
  'Aberta': 'amber', 'Encaminhada': 'blue', 'Em tratamento': 'blue', 'Aguardando reauditoria': 'petrol', 'Devolvida': 'amber', 'Resolvida': 'green', 'Encerrada como glosa': 'red',
  'Não auditado': '', 'Auditado sem NC': 'green', 'Auditado com NC': 'red', 'GLOSA': 'red', 'NC': 'plain',
  'Aguardando validação': 'petrol', 'Checada pela assistência': 'green', 'Não regularizada': 'red',
  'Conta aberta': 'petrol', 'Pacote': 'amber', 'Baixa': '', 'Média': 'amber', 'Alta': 'red',
};
// Nomes exibidos (o valor gravado não muda). Fluxo 1.6: A encaminhar → Em correção → Aguardando validação → Solucionada/Glosada.
const LABEL = {
  'Aberta': 'A encaminhar', 'Encaminhada': 'Em correção', 'Em tratamento': 'Em correção', 'Devolvida': 'Em correção (devolvida)', 'Aguardando reauditoria': 'Aguardando validação',
  'Resolvida': 'Solucionada', 'Encerrada como glosa': 'Glosada', 'Em correção': 'Com NC em correção',
  'Não auditado': 'Pendente', 'Auditado sem NC': 'Auditado', 'Auditado com NC': 'Auditado (com NC)',
};
const lbl = (s) => LABEL[s] || s;
const tag = (s) => `<span class="tag ${TAG[s] ?? ''}">${esc(lbl(s))}</span>`;
const DEADLINE = {
  vencido: ['red', 'Prazo do setor vencido'], no_prazo: ['blue', 'Com o setor'], com_auditoria: ['petrol', 'Aguardando validação'],
  validacao_vencida: ['amber', 'Validação atrasada'], sem_prazo: ['', 'Prazo não iniciado'], encerrado: ['green', 'Concluída'],
};
function deadlineCell(n) {
  const [c, label] = DEADLINE[n.deadline_state] || ['', '—'];
  let when = '';
  if (n.deadline_state === 'vencido' || n.deadline_state === 'no_prazo') when = `${fmtDT(n.due_at)} · ${relTime(n.due_at)}`;
  if (n.deadline_state === 'com_auditoria' || n.deadline_state === 'validacao_vencida') when = `validar até ${fmtDT(n.validation_due_at)}`;
  return `<span class="tag ${c}">${label}</span>${when ? `<span class="sub">${esc(when)}</span>` : ''}`;
}

// ---------------- Estado e navegação ----------------
const S = { route: '', account: null, expanded: {}, expandedDays: {}, selDay: {}, typeOpen: {}, accView: 'date', itemFilter: 'all', lists: null, queues: {}, user: null, filters: [], rule: null };
const can = (p) => !!S.user && S.user.permissions.includes(p);
const isSectorUser = () => !can('view.all');
/** 2.3: qual versão do fluxo a pessoa vê. audit = quem audita; fin = Gestão financeira (vê tudo, só acompanha);
 *  setor = quem corrige; area = Gestor assistencial ou administrativo (setores dele, só acompanha). */
const viewKind = () => (can('view.all') ? (can('audit.items') || can('ncs.workflow') ? 'audit' : 'fin') : can('ncs.respond') ? 'setor' : 'area');
// [rota, rótulo, ícone, contador, permissão necessária]
// 2.2: menu em 3 grupos; a Administração vira uma entrada só, com abas no topo.
const ADMIN = [['deletions', 'Exclusões a autorizar', 'trash', 'deletions', 'ncs.delete.approve'], ['users', 'Usuários', 'shield', null, 'users.manage'], ['sectors', 'Setores', 'users', null, 'settings.manage'], ['padronizacao', 'Setores de uso e grupos', 'tag', 'catalog_review', 'settings.manage'], ['trash', 'Lixeira de contas', 'bin', 'trash', 'accounts.delete'], ['settings', 'Configurações', 'gear', null, 'settings.manage']];
const NAV = [
  { title: 'Trabalho', items: [['inicio', 'Início', 'home', null, null], ['fluxo', 'Fluxo da auditoria', 'flow', 'flow_audit', 'view.all'], ['minhas', 'Minhas NCs', 'send', 'flow_correction', null], ['accounts', 'Contas', 'doc', null, 'view.all']] },
  { title: 'Análise', items: [['indicators', 'Indicadores financeiros', 'chart', null, 'analytics.view'], ['eficiencia', 'Indicadores de Eficiência', 'clock', null, 'analytics.view'], ['audit-ef', 'Eficiência da auditoria', 'shield', null, 'analytics.view'], ['relatorio-nc', 'Relatório mensal de NCs', 'doc', null, 'reports.nc'], ['semanal', 'Apresentação semanal', 'flow', null, 'mgmt.panel'], ['educacao', 'Educação continuada', 'book', null, null]] },
  { title: 'Sistema', items: [['admin', 'Administração', 'gear', 'admin', null]] },
];
const ROUTE_PERM = Object.fromEntries([...NAV.flatMap((s) => s.items), ...ADMIN].filter((i) => i[4]).map((i) => [i[0], i[4]]));
const adminItems = () => ADMIN.filter((i) => can(i[4]));
const isAdminRoute = (b) => ADMIN.some((i) => i[0] === b);
const homeRoute = () => 'inicio';
// As 5 etapas do fluxo.
const STEPS = [
  ['auditar', 'Auditar', 'contas com itens pendentes'],
  ['encaminhar', 'A encaminhar', 'NCs registradas'],
  ['correcao', 'Em correção', 'com os setores'],
  ['validar', 'A validar', 'respostas dos setores'],
  ['concluidas', 'Concluídas', 'solucionadas e glosadas'],
];
const TITLES = { inicio: ['Início', 'Lumen · NC Zero'], educacao: ['Educação continuada', 'Aprender'], fluxo: ['Fluxo da auditoria', 'Auditoria'], minhas: ['Minhas NCs', 'Setor'], accounts: ['Contas', 'Auditoria'], indicators: ['Indicadores financeiros', 'Análise'], eficiencia: ['Indicadores de Eficiência', 'Análise'], 'audit-ef': ['Eficiência da auditoria', 'Análise'], 'relatorio-nc': ['Relatório mensal de NCs', 'Análise'], semanal: ['Apresentação semanal', 'Gestão'], deletions: ['Exclusões a autorizar', 'Administração'], padronizacao: ['Setores de uso e grupos', 'Administração'], users: ['Usuários e permissões', 'Administração'], sectors: ['Setores', 'Administração'], trash: ['Lixeira de contas', 'Administração'], settings: ['Configurações', 'Administração'] };
// Endereços das versões anteriores continuam funcionando.
const LEGACY = {
  dashboard: 'inicio', items: 'fluxo/auditar', audit: 'fluxo/auditar', post_audit: 'fluxo/auditar', correction: 'accounts', completed: 'accounts',
  pending: 'fluxo/correcao', missing: 'fluxo/correcao', 'inbox-setor': 'fluxo/correcao', 'inbox-overdue': 'fluxo/correcao', 'inbox-validation': 'fluxo/validar', 'inbox-done': 'fluxo/concluidas',
  'dash-exec': 'indicators', 'dash-accounts': 'indicators', 'dash-sector': 'indicators', 'dash-reason': 'indicators', 'dash-finance': 'indicators', 'dash-assist': 'indicators',
};

function renderNav() {
  const base = S.route.split('/')[0];
  const active = S.route.startsWith('conta/') ? (S.fromQueue?.startsWith('accounts') ? 'accounts' : 'fluxo') : isAdminRoute(base) ? 'admin' : base;
  const q = S.queues || {};
  const show = (i) => (i[0] === 'admin' ? adminItems().length > 0 : (!i[4] || can(i[4])) && !(i[0] === 'minhas' && can('view.all')));
  const secs = NAV.map((sec) => ({ ...sec, items: sec.items.filter(show) })).filter((sec) => sec.items.length);
  const target = (k) => (k === 'fluxo' ? 'fluxo/auditar' : k === 'minhas' ? 'minhas/corrigir' : k === 'admin' ? adminItems()[0]?.[0] || 'inicio' : k);
  $('#nav').innerHTML = secs.map((sec) => `<div class="nav-sec">${sec.title ? `<span>${esc(sec.title)}</span>` : ''}${sec.items.map(([k, label0, icon, qk]) => { let label = label0;
    let n = qk ? q[qk] : null, hot = false;
    if (qk === 'admin') { const parts = adminItems().map((i) => (i[3] && i[3] !== 'trash' ? Number(q[i[3]] || 0) : 0)); n = parts.reduce((a, b) => a + b, 0) || null; hot = !!n; }
    if (qk === 'flow_audit') hot = n > 0 && viewKind() === 'audit';
    if (qk === 'flow_correction') hot = viewKind() === 'setor' ? n > 0 : q.flow_correction_overdue > 0;
    if (k === 'minhas' && viewKind() === 'area') label = 'NCs dos setores';
    return `<button class="nav-item${active === k ? ' active' : ''}" data-go="${esc(target(k))}" ${active === k ? 'aria-current="page"' : ''}>${ic(icon)}<span>${esc(label)}</span>${n != null ? `<span class="count${hot ? ' hot' : ''}">${n}</span>` : ''}</button>`;
  }).join('')}</div>`).join('');
  renderSubnav(base);
  renderBell();
}
/** Abas da Administração (abaixo do título). */
function renderSubnav(base) {
  const el = $('#subnav'); if (!el) return;
  if (!isAdminRoute(base)) { el.hidden = true; el.innerHTML = ''; return; }
  const q = S.queues || {};
  el.hidden = false;
  el.innerHTML = `<nav class="subtabs" aria-label="Administração">${adminItems().map(([k, label, icon, qk]) => { const n = qk ? q[qk] : null; return `<button type="button" class="${k === base ? 'on' : ''}" data-go="${k}" ${k === base ? 'aria-current="page"' : ''}>${ic(icon)}${esc(label)}${n ? `<span class="c${qk === 'trash' ? '' : ' hot'}">${n}</span>` : ''}</button>`; }).join('')}</nav>`;
}
/** 2.2: sino com o que precisa de atenção. */
function bellItems() {
  const q = S.queues || {}, out = [];
  if (can('view.all')) {
    if (q.flow_validation) out.push(['fluxo/validar', 'clock', plural(q.flow_validation, 'resposta para validar', 'respostas para validar')]);
    if (q.flow_correction_overdue) out.push(['fluxo/correcao', 'alert', plural(q.flow_correction_overdue, 'NC com prazo vencido', 'NCs com prazo vencido')]);
    if (q.flow_forward) out.push(['fluxo/encaminhar', 'send', plural(q.flow_forward, 'NC para encaminhar', 'NCs para encaminhar')]);
  } else {
    if (q.flow_correction) out.push(['minhas/corrigir', 'wrench', plural(q.flow_correction, 'NC para corrigir', 'NCs para corrigir')]);
    if (q.flow_correction_overdue) out.push(['minhas/corrigir', 'alert', plural(q.flow_correction_overdue, 'com prazo vencido', 'com prazo vencido')]);
  }
  if (q.deletions && can('ncs.delete.approve')) out.push(['deletions', 'trash', plural(q.deletions, 'exclusão a autorizar', 'exclusões a autorizar')]);
  if (q.catalog_review && can('settings.manage')) out.push(['padronizacao', 'tag', plural(q.catalog_review, 'setor ou grupo a revisar', 'setores ou grupos a revisar')]);
  return out;
}
function renderBell() {
  const b = $('#bellBtn'); if (!b || !S.user) return;
  const items = bellItems();
  b.hidden = false;
  const n = items.filter((x) => x[1] !== 'tag').length;
  $('#bellN').textContent = n ? String(n > 9 ? '9+' : n) : '';
  $('#bellN').hidden = !n;
  const ti = $('#topImport'); if (ti) ti.hidden = !can('accounts.manage');
}
function toggleBellPop() {
  let pop = $('#bellPop');
  if (pop) { pop.remove(); return; }
  const items = bellItems();
  pop = document.createElement('div'); pop.id = 'bellPop'; pop.className = 'bell-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'O que precisa de atenção');
  pop.innerHTML = `<h4>Precisa de atenção</h4>${items.length ? items.map(([go, icon, t]) => `<button type="button" data-go="${go}">${ic(icon)}<span>${esc(t)}</span>${ic('chevron')}</button>`).join('') : '<p class="muted">Nada pendente agora.</p>'}`;
  $('#bellBtn').after(pop);
}
async function refreshQueues() { try { S.queues = await api('/api/queues'); } catch (_) {} renderNav(); }
async function loadFilters() { try { S.filters = await api('/api/filters'); } catch (_) { S.filters = []; } }
async function loadRule() { try { const s = await api('/api/settings'); S.rule = { value: Number(s.justification_value ?? 150), min: Number(s.justification_min_chars ?? 50) }; } catch (_) { S.rule = S.rule || { value: 150, min: 50 }; } return S.rule; }
const ruleMoney = () => money(S.rule?.value ?? 150);

function go(route) { if (location.hash !== '#/' + route) location.hash = '#/' + route; else render(); }
function openAccount(att) { if (!S.route.startsWith('conta/')) S.fromQueue = S.route; go('conta/' + encodeURIComponent(att)); }
window.addEventListener('hashchange', async () => {
  if (S.skipHash) { S.skipHash = false; return; }
  if (!(await leaveOk())) { S.skipHash = true; location.hash = '#/' + S.route; return; }
  render();
});

async function render() {
  if (!S.user) return;
  let route = decodeURIComponent((location.hash || '#/').slice(2)) || homeRoute();
  const legacyBase = route.split('/')[0];
  if (LEGACY[legacyBase]) return go(isSectorUser() && LEGACY[legacyBase].startsWith('fluxo') ? 'minhas/corrigir' : LEGACY[legacyBase]);
  const base = route.split('/')[0];
  if (ROUTE_PERM[base] && !can(ROUTE_PERM[base])) route = homeRoute();
  if (route === 'fluxo') route = 'fluxo/auditar';
  if (route === 'minhas') route = 'minhas/corrigir';
  if (S.route !== route) { S.activeFilter = null; S.pageDirty = false; }
  S.route = route;
  closeModal();
  $('#side').classList.remove('open');
  const b = route.split('/')[0];
  const isAcc = route.startsWith('conta/');
  if (b === 'minhas' && S.user) TITLES.minhas = viewKind() === 'area' ? ['NCs dos meus setores', 'Acompanhamento'] : ['Minhas NCs', 'Setor'];
  const [title, crumb] = isAcc ? ['Conta do paciente', 'Fluxo › Auditar'] : b === 'inicio' && S.user ? [`${greeting()}, ${firstName()}`, todayLong()] : TITLES[b] || ['Lumen · NC Zero', ''];
  $('#pageTitle').textContent = title; $('#crumb').textContent = crumb; document.title = `${b === 'inicio' ? 'Início' : title} · Lumen`;
  $('#bellPop')?.remove();
  renderNav();
  $('#quickNew').hidden = true;
  try {
    await Promise.all([refreshQueues(), loadRule(), checkVersion()]);
    if (isAcc) return await accountPage(route.slice(6));
    if (b === 'inicio') return await homePage();
    if (b === 'educacao') return await educationPage(route.split('/')[1] || '');
    if (b === 'fluxo') { const st = route.split('/')[1]; return st === 'auditar' ? await accountsPage({ flow: true }) : await flowNcPage(st); }
    if (b === 'minhas') return await myNcsPage(route.split('/')[1] || 'corrigir');
    if (b === 'accounts') return await accountsPage({ flow: false });
    if (b === 'indicators') return await indicatorsPage();
    if (b === 'eficiencia') return await efficiencyPage();
    if (b === 'audit-ef') return await auditEfPage();
    if (b === 'relatorio-nc') return await ncReportPage();
    if (b === 'semanal') return await weeklyPage();
    if (b === 'settings') return await settingsPage();
    if (b === 'deletions') return await deletionsPage();
    if (b === 'padronizacao') return await catalogPage();
    if (b === 'sectors') return await sectorsPage();
    if (b === 'users') return await usersPage();
    if (b === 'trash') return await trashPage();
    go(homeRoute());
  } catch (e) {
    $('#content').innerHTML = `<div class="surface"><div class="empty"><b>Não foi possível carregar esta tela</b>${esc(e.message)}<br><button class="btn" data-go="${homeRoute()}">Voltar ao início</button></div></div>`;
  }
}

const FLOW_GUIDE = {
  auditar: 'Abra a conta, registre as NCs e audite os lançamentos do dia. Quando um PDF é reimportado, a conta volta para cá só com os itens novos.',
  encaminhar: 'Confira as NCs registradas e encaminhe aos setores. O prazo do setor começa a contar no envio.',
  correcao: 'O setor corrige ou justifica e envia para validação. Com prazo vencido, a auditoria pode glosar.',
  validar: 'O setor respondeu. Valide a correção, devolva para corrigir de novo ou registre a glosa.',
  concluidas: 'NCs solucionadas (validadas pela auditoria) ou glosadas (o setor não corrigiu).',
};
/** 2.3: o fluxo fala com cada perfil. Etiqueta de quem é a vez, nome da etapa, número e próximo passo. */
const OWNER = { sua: ['Sua vez', 'sua'], aud: ['Com a auditoria', 'aud'], set: ['Com o setor', 'set'], res: ['Resultado', 'res'], own_a: ['Auditoria', 'aud'], own_s: ['Setor', 'set'] };
function flowCard(c, i, active) {
  const [tl, tc] = OWNER[c.tag];
  const inner = `<span class="fc-top"><span class="fc-i">${i + 1}</span><span class="fc-tag ${tc}">${tl}</span></span><span class="fc-name">${esc(c.name)}</span><span class="fc-num"><b>${c.n ?? 0}</b><small>${esc(c.unit)}</small></span><span class="fc-line">${esc(c.line)}</span>${c.alert ? `<span class="fc-alert">${esc(c.alert)}</span>` : ''}`;
  const cls = `fcard${c.key === active ? ' on' : ''}${c.tag === 'sua' ? ' mine' : ''}${c.go ? '' : ' info'}`;
  return c.go ? `<button type="button" class="${cls}" data-go="${c.go}" ${c.key === active ? 'aria-current="page"' : ''}>${inner}</button>` : `<div class="${cls}">${inner}</div>`;
}
function flowCards(kind) {
  const q = S.queues || {};
  const n = (k) => Number(q[k] || 0);
  const vwLine = (late) => (late ? plural(late, 'vencida', 'vencidas') : 'nenhuma vencida');
  if (kind === 'audit' || kind === 'fin') {
    const fin = kind === 'fin';
    const c = [
      { key: 'auditar', go: 'fluxo/auditar', tag: fin ? 'own_a' : 'sua', name: 'Auditar', n: n('flow_audit'), unit: n('flow_audit') === 1 ? 'conta' : 'contas', line: fin ? 'Itens aguardando a auditoria' : 'Confira os itens e registre as NCs' },
      { key: 'encaminhar', go: 'fluxo/encaminhar', tag: fin ? 'own_a' : 'sua', name: 'Encaminhar', n: n('flow_forward'), unit: 'NCs', line: fin ? 'Registradas e não enviadas' : n('flow_forward') ? 'Envie ao setor; o prazo começa no envio' : 'Nenhuma pronta. O prazo do setor começa no envio' },
      { key: 'correcao', go: 'fluxo/correcao', tag: fin ? 'own_s' : 'set', name: 'Em correção no setor', n: n('flow_correction'), unit: 'NCs', line: `Com o setor responsável · ${vwLine(n('flow_correction_overdue'))}` },
      { key: 'validar', go: 'fluxo/validar', tag: fin ? 'own_a' : 'sua', name: 'Validar', n: n('flow_validation'), unit: n('flow_validation') === 1 ? 'resposta' : 'respostas', line: fin ? 'Respostas aguardando a auditoria' : 'Aceite a correção, devolva ou glose' },
      { key: 'concluidas', go: 'fluxo/concluidas', tag: 'res', name: 'Concluídas', n: n('flow_solved') + n('flow_glosa'), unit: 'NCs', line: `${n('flow_solved')} solucionadas · ${n('flow_glosa')} glosadas` },
    ];
    // Gargalo: onde o trabalho está parado (prazo vencido no setor ou validação atrasada).
    if (n('flow_correction_overdue') && n('flow_correction_overdue') >= n('flow_validation_late')) c[2].alert = `Gargalo · ${plural(n('flow_correction_overdue'), 'vencida', 'vencidas')}`;
    else if (n('flow_validation_late')) c[3].alert = `Gargalo · ${plural(n('flow_validation_late'), 'validação atrasada', 'validações atrasadas')}`;
    return c;
  }
  const area = kind === 'area';
  const bySec = (q.flow_correction_by_sector || []).map((x) => `${x.s}: ${x.c}`).join(' · ');
  const c = [
    { key: 'emauditoria', tag: area ? 'own_a' : 'aud', name: 'Em auditoria', n: n('flow_audit_total'), unit: n('flow_audit_total') === 1 ? 'conta' : 'contas', line: 'A auditoria está conferindo as contas do hospital' },
    { key: 'receber', tag: area ? 'own_a' : 'aud', name: 'A receber', n: n('flow_incoming'), unit: 'NCs', line: `Registradas para ${area ? 'os seus setores' : 'o seu setor'}, ainda não enviadas. A auditoria ainda pode revisar` },
    { key: 'corrigir', go: 'minhas/corrigir', tag: area ? 'own_s' : 'sua', name: area ? 'Em correção nas equipes' : 'A corrigir', n: n('flow_correction'), unit: 'NCs', line: area ? (bySec || 'Nenhuma NC com as equipes') : n('flow_correction') ? `Corrija ou justifique e envie · ${vwLine(n('flow_correction_overdue'))}` : 'Nada para corrigir agora' },
    { key: 'enviadas', go: 'minhas/enviadas', tag: area ? 'own_a' : 'aud', name: 'Em validação', n: n('flow_validation'), unit: n('flow_validation') === 1 ? 'resposta' : 'respostas', line: area ? 'Respostas das equipes sendo conferidas' : 'Suas respostas sendo conferidas pela auditoria' },
    { key: 'solucionadas', go: 'minhas/solucionadas', tag: 'res', name: 'Concluídas', n: n('flow_solved_month') + n('flow_glosa_month'), unit: 'NCs', line: `Neste mês · ${n('flow_solved_month')} solucionadas · ${n('flow_glosa_month')} glosadas` },
  ];
  if (n('flow_correction_overdue')) c[2].alert = area ? `Gargalo · ${plural(n('flow_correction_overdue'), 'vencida', 'vencidas')}` : plural(n('flow_correction_overdue'), 'com prazo vencido', 'com prazo vencido');
  return c;
}
/** Barra do fluxo com os 5 cards do perfil. */
function flowBar(active, kind = viewKind()) {
  return `<nav class="flowbar fb2" aria-label="Etapas do fluxo">${flowCards(kind).map((c, i) => `${i ? `<span class="fsep" aria-hidden="true">${ic('chevron')}</span>` : ''}${flowCard(c, i, active)}`).join('')}</nav>`;
}
/** Frase de orientação, calculada com os números do momento. */
function flowGuide(active, kind = viewKind()) {
  const q = S.queues || {}, n = (k) => Number(q[k] || 0);
  let t = '';
  if (kind === 'audit') {
    const mine = [n('flow_audit') ? plural(n('flow_audit'), 'conta para auditar', 'contas para auditar') : '', n('flow_forward') ? plural(n('flow_forward'), 'NC para encaminhar', 'NCs para encaminhar') : '', n('flow_validation') ? plural(n('flow_validation'), 'resposta para validar', 'respostas para validar') : ''].filter(Boolean);
    t = mine.length ? `<b>Sua vez em ${mine.join(', ')}.</b> ${FLOW_GUIDE[active] || ''}` : `<b>Nada esperando por você agora.</b> ${n('flow_correction') ? `${plural(n('flow_correction'), 'NC está', 'NCs estão')} com os setores${n('flow_correction_overdue') ? `, ${n('flow_correction_overdue')} com prazo vencido` : ''}.` : 'Importe ou atualize uma conta para trazer itens novos.'}`;
  } else if (kind === 'fin') {
    t = n('flow_correction_overdue') ? `<b>Onde está parado agora:</b> ${plural(n('flow_correction_overdue'), 'NC com prazo vencido', 'NCs com prazo vencido')} com os setores.` : n('flow_validation_late') ? `<b>Onde está parado agora:</b> ${plural(n('flow_validation_late'), 'validação atrasada', 'validações atrasadas')} na auditoria.` : '<b>O fluxo está em dia.</b> Nenhum prazo vencido nem validação atrasada.';
    t += ` ${FLOW_GUIDE[active] || ''}`;
  } else if (kind === 'setor') {
    t = n('flow_correction') ? `<b>Sua vez em ${plural(n('flow_correction'), 'NC', 'NCs')}.</b> Corrija o registro ou justifique e envie para validação antes do prazo. As outras etapas estão com a auditoria.` : '<b>Nenhuma NC esperando por você.</b> Quando a auditoria encaminhar, ela aparece em "A corrigir".';
  } else {
    t = n('flow_correction') ? `<b>Nos seus setores:</b> ${plural(n('flow_correction'), 'NC está sendo corrigida', 'NCs estão sendo corrigidas')} pelas equipes${n('flow_correction_overdue') ? `, ${n('flow_correction_overdue')} com prazo vencido` : ''}. Acompanhe e cobre o responsável pelo WhatsApp se precisar.` : '<b>Nos seus setores, nada com as equipes agora.</b> As NCs aparecem aqui quando a auditoria encaminhar.';
  }
  return `<div class="guide-strip">${ic('flow')}<p>${t}</p></div>`;
}
/** "Meus filtros" dentro da própria lista. */
function savedFiltersHtml(scope, currentId) {
  const mine = S.filters.filter((f) => f.scope === scope);
  return `${mine.length ? `<select class="select" id="mySaved" aria-label="Meus filtros"><option value="">Meus filtros (${mine.length})</option>${mine.map((f) => `<option value="${f.id}" ${String(f.id) === String(currentId || '') ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select>` : ''}<button class="btn sm" data-act="filter-save" data-scope="${scope}">${ic('plus')}Salvar filtro</button>${currentId ? `<button class="btn sm ghost" data-act="filter-delete" data-id="${currentId}">${ic('trash')}Excluir filtro</button>` : ''}`;
}

// ---------------- Gráficos simples ----------------
function bars(rows, metric = 'qty', fmt = (v) => numf(v)) {
  if (!rows?.length) return '<div class="empty">Ainda não há dados suficientes para esta visão.</div>';
  const max = Math.max(1, ...rows.map((x) => Number(x[metric] || 0)));
  return `<div class="bars">${rows.map((x) => `<div class="bar-row"><span title="${esc(x.label)}">${esc(x.label || 'Não informado')}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(2, (100 * Number(x[metric] || 0)) / max)}%"></div></div><b>${fmt(x[metric] || 0)}${x.overdue ? ` <small style="color:var(--coral);font-weight:600">${x.overdue} venc.</small>` : ''}</b></div>`).join('')}</div>`;
}
function timeline(events, limit = 8) {
  if (!events?.length) return '<div class="empty">Nenhuma movimentação registrada.</div>';
  return `<ul class="timeline">${events.slice(0, limit).map((e) => `<li><span class="dot"></span><div><b>${esc(e.action)}</b>${e.details ? `<small>${esc(String(e.details).slice(0, 140))}</small>` : ''}<small>${fmtDT(e.created_at)} · ${esc(e.actor || '')}</small></div></li>`).join('')}</ul>`;
}

function progCell(a) {
  const p = pct(a.items_audited, a.items_total);
  return `<div class="prog"><div class="prog-track"><i style="width:${p}%"></i></div><small>${a.items_audited}/${a.items_total}</small></div>`;
}

// ---------------- Filtros ----------------
const PERIOD_SEG = [['1', 'Hoje'], ['7', '7 dias'], ['30', '30 dias'], ['', 'Todo o período']];
function segHtml(id, opts, cur) { return `<div class="seg" id="${id}">${opts.map(([k, l]) => `<button type="button" data-f="${esc(k)}" class="${String(cur) === k ? 'on' : ''}">${l}</button>`).join('')}</div>`; }
function selectHtml(id, label, opts, cur, labeler = (x) => x) { return `<select class="select" id="${id}" aria-label="${label}"><option value="">${label}</option>${opts.map((o) => `<option value="${esc(o)}" ${o === cur ? 'selected' : ''}>${esc(labeler(o))}</option>`).join('')}</select>`; }

// ---------------- 1.7: Início acolhedor ----------------
const CARELINE = (cls = 'careline') => `<svg class="${cls}" aria-hidden="true" viewBox="0 0 1200 120" preserveAspectRatio="none"><path d="M0 104 H1200" stroke="#2A5A62" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
const BRAND_MARK = '<svg class="brand-mark" viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="11" fill="#006784" stroke="none"/><path d="M8 25h20M11.5 25a6.5 6.5 0 0 1 13 0" fill="none" stroke="#E8C20D" stroke-width="2.6" stroke-linecap="round"/><path d="M18 9v4M10 13l2.4 2.4M26 13l-2.4 2.4" fill="none" stroke="#F3DA6B" stroke-width="2.2" stroke-linecap="round"/></svg>';
/** 2.2: o sol nascendo (marca do Lumen) — arco que enche conforme a fração p (0 a 1). */
function sunArc(p, cls = 'sun', label = '') {
  const r = 110, cx = 130, cy = 130, a = Math.PI * (1 - Math.max(0, Math.min(1, p)));
  const x = cx + r * Math.cos(a), y = cy - r * Math.sin(a);
  const rays = Array.from({ length: 9 }, (_, t) => { const ang = (Math.PI * t) / 8, on = t / 8 >= 1 - p; return `<path d="M${(cx + 134 * Math.cos(ang)).toFixed(1)} ${(cy - 134 * Math.sin(ang)).toFixed(1)}L${(cx + 148 * Math.cos(ang)).toFixed(1)} ${(cy - 148 * Math.sin(ang)).toFixed(1)}" stroke="${on ? '#E8C20D' : '#2A5A62'}" stroke-width="3" stroke-linecap="round"/>`; }).join('');
  return `<svg class="${cls}" viewBox="-22 -22 304 164" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'}>${rays}<path d="M${cx - r} ${cy}A${r} ${r} 0 0 1 ${cx + r} ${cy}" fill="none" stroke="#1F4F57" stroke-width="16" stroke-linecap="round"/>${p > 0.005 ? `<path d="M${cx - r} ${cy}A${r} ${r} 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}" fill="none" stroke="#E8C20D" stroke-width="16" stroke-linecap="round"/>` : ''}<path d="M-8 ${cy + 9}H268" stroke="#2A5A62" stroke-width="2"/></svg>`;
}
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; };
const firstName = () => (S.user?.full_name || '').split(' ')[0];
const todayLong = () => { const t = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }); return t.charAt(0).toUpperCase() + t.slice(1); };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const SMALL_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'di', 'du']);
const titleCase = (t) => String(t || '').toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, sep, ch) => sep + ch.toUpperCase()).split(' ').map((w, i) => (i && SMALL_WORDS.has(w.toLowerCase()) ? w.toLowerCase() : w)).join(' ');
const initialsOf = (t) => { const p = String(t || '').trim().split(/\s+/).filter((w) => w && !SMALL_WORDS.has(w.toLowerCase())); return ((p[0]?.[0] || '') + (p.length > 1 ? p.at(-1)[0] : '')).toUpperCase(); };
const md = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

async function homePage() {
  const d = await api('/api/home');
  const q = S.queues || {};
  const edCard = `<section class="hcard"><div><h3>Educação continuada</h3><p class="sub">${d.education.done} de ${d.education.total} leituras concluídas</p></div>
    <div class="eprog"><i style="width:${Math.round((100 * d.education.done) / d.education.total)}%"></i></div>
    ${d.education.next ? `<button class="todo" data-go="educacao/${d.education.next.id}"><span class="ti sage">${ic('book')}</span><div><b>${esc(d.education.next.title)}</b><small>Próxima leitura · ${d.education.next.minutes} min · quiz de 3 perguntas</small></div><span class="go">${ic('chevron')}</span></button>` : `<p class="muted">Você concluiu todas as leituras. Obrigado!</p>`}</section>`;
  const tip = `<div class="tipbar">${ic('spark')}<p><b>Dica do dia:</b> ${esc(d.tip)}</p></div>`;
  if (can('view.all')) {
    const auditor = can('audit.items');
    // 1.8.1: frase de abertura conforme o perfil, sem "há nenhuma".
    const dueToday = d.due_today.length ? ` ${d.due_today.length === 1 ? 'Uma NC vence' : `${d.due_today.length} NCs vencem`} até o fim do dia.` : '';
    let lead;
    if (auditor) {
      const s1 = q.flow_audit ? `Hoje você tem ${plural(q.flow_audit, 'conta para auditar', 'contas para auditar')}` : 'Nenhuma conta pendente de auditoria';
      const s2 = q.flow_validation ? `${plural(q.flow_validation, 'resposta dos setores espera', 'respostas dos setores esperam')} validação` : 'nenhuma resposta esperando validação';
      lead = `${s1} e ${s2}.${dueToday || (d.overdue ? ` Há ${plural(d.overdue, 'NC', 'NCs')} com prazo vencido.` : ' Nenhum prazo vence hoje.')}`;
    } else {
      const c = q.flow_correction || 0, ov = q.flow_correction_overdue || 0;
      const s1 = c ? `${plural(c, 'NC em correção', 'NCs em correção')} nos setores, ${ov ? plural(ov, 'vencida', 'vencidas') : 'nenhuma vencida'}` : 'Nenhuma NC em correção nos setores';
      const s2 = q.flow_validation ? `${plural(q.flow_validation, 'resposta espera', 'respostas esperam')} validação da auditoria` : 'Nenhuma resposta esperando validação';
      lead = `${s1}. ${s2}.${dueToday || ' Nenhum prazo vence hoje.'}`;
    }
    const attention = [
      ...(d.due_today.length ? [`<button class="todo" data-go="fluxo/correcao"><span class="ti cor">${ic('alert')}</span><div><b>${plural(d.due_today.length, 'NC vence hoje', 'NCs vencem hoje')}</b><small>${esc([...new Set(d.due_today.map((x) => x.sector))].slice(0, 3).join(', '))} · até ${fmtDT(d.due_today.at(-1).due_at).split(' ').pop()}</small></div><span class="go">${ic('chevron')}</span></button>`] : []),
      ...(d.overdue ? [`<button class="todo" data-go="fluxo/correcao"><span class="ti cor">${ic('clock')}</span><div><b>${plural(d.overdue, 'NC com prazo vencido', 'NCs com prazo vencido')}</b><small>Com os setores · avalie glosa ou avise o responsável</small></div><span class="go">${ic('chevron')}</span></button>`] : []),
      ...(d.validation_late || []).slice(0, 1).map((v) => `<button class="todo" data-go="fluxo/validar"><span class="ti amb">${ic('clock')}</span><div><b>${plural(d.validation_late.length, 'validação atrasada', 'validações atrasadas')}</b><small>${esc(v.item)} · ${esc(v.sector)}</small></div><span class="go">${ic('chevron')}</span></button>`),
      ...(d.top_new ? [`<button class="todo" data-open="${esc(d.top_new.attendance)}"><span class="ti pet">${ic('doc')}</span><div><b>Conta ${esc(d.top_new.attendance)} com ${plural(d.top_new.n, 'item novo', 'itens novos')}</b><small>Desde ${fmtDT(d.top_new.at)}</small></div><span class="go">${ic('chevron')}</span></button>`] : []),
    ];
    const w = d.week, mx = Math.max(1, ...w.days);
    const wd = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
    const labels = [-6, -5, -4, -3, -2, -1, 0].map((k) => (k === 0 ? 'hoje' : wd[new Date(Date.now() + k * 86400e3).getDay()]));
    // 2.2: frase do dia, sugestão de por onde começar e o sol da fila de hoje.
    const t = d.today || { done: 0, pending: q.flow_audit || 0, pct: 0 };
    const head = auditor
      ? (q.flow_audit || q.flow_validation ? `Faltam ${[q.flow_audit ? plural(q.flow_audit, 'conta', 'contas') : '', q.flow_validation ? plural(q.flow_validation, 'resposta', 'respostas') : ''].filter(Boolean).join(' e ')} para fechar o dia.` : 'Tudo em dia por aqui.')
      : (q.flow_correction ? `${plural(q.flow_correction, 'NC está', 'NCs estão')} com os setores agora.` : 'Nenhuma NC esperando os setores agora.');
    const sg = d.suggest;
    const suggest = auditor && sg ? `Sugestão: comece pela conta ${esc(sg.attendance)}. ${sg.recent ? `Chegaram ${plural(sg.n, 'item novo', 'itens novos')} nas últimas 24 horas` : `Tem ${plural(sg.n, 'item pendente', 'itens pendentes')} há mais tempo`}${sg.unsent ? ` e ${plural(sg.unsent, 'NC pronta', 'NCs prontas')} para encaminhar` : ''}.` : esc(lead);
    const step = (n, go, num, title, sub, btn, on) => `<button class="pstep${on ? ' on' : ''}" ${go}><span class="pn">${n}</span><span class="pt"><b>${num}</b><span>${title}</span><small>${sub}</small></span><span class="pgo">${btn}${ic('chevron')}</span></button>`;
    $('#content').innerHTML = `
    <section class="hero hero2">${CARELINE()}
      <div class="h-text"><h2>${head}</h2><p class="lead">${suggest}</p>
        <div class="acts">${auditor ? (sg ? `<button class="btn amber lg" data-open="${esc(sg.attendance)}">Continuar pela conta ${esc(sg.attendance)}${ic('chevron')}</button><button class="btn on-dark lg" data-go="fluxo/auditar">Ver minha fila</button>` : `<button class="btn amber lg" data-go="fluxo/auditar">Abrir a fila de auditoria${ic('chevron')}</button><button class="btn on-dark lg" data-go="fluxo/validar">Ver respostas para validar</button>`) : `<button class="btn amber lg" data-go="fluxo/correcao">Acompanhar o fluxo${ic('chevron')}</button>${can('analytics.view') ? '<button class="btn on-dark lg" data-go="indicators">Ver indicadores</button>' : ''}`}</div></div>
      <div class="h-sun">${sunArc(t.pct / 100, 'sun', `${t.pct}% da fila de hoje auditada`)}<b>${t.pct}%</b><span>da fila de hoje auditada</span><small>${plural(t.done, 'conta auditada', 'contas auditadas')} hoje · ${plural(t.pending, 'pendente', 'pendentes')}</small></div>
    </section>
    <section class="path"><h3>${auditor ? 'Seu caminho de hoje' : 'O fluxo agora'}</h3><div class="path-row">
      ${auditor ? step(1, 'data-go="fluxo/auditar"', plural(q.flow_audit ?? 0, 'conta', 'contas'), 'Auditar itens', d.new_items_accounts ? plural(d.new_items_accounts, 'com itens novos desde ontem', 'com itens novos desde ontem') : 'nenhuma com itens novos desde ontem', 'Abrir fila', true) : step(1, 'data-go="fluxo/correcao"', plural(q.flow_correction ?? 0, 'NC', 'NCs'), 'Em correção nos setores', q.flow_correction_overdue ? `${q.flow_correction_overdue} com prazo vencido` : 'nenhuma vencida', 'Ver', true)}
      ${step(2, 'data-go="fluxo/encaminhar"', plural(q.flow_forward ?? 0, 'NC', 'NCs'), 'Encaminhar aos setores', 'registradas e ainda não enviadas', 'Encaminhar', false)}
      ${step(3, 'data-go="fluxo/validar"', plural(q.flow_validation ?? 0, 'resposta', 'respostas'), 'Validar correções', (d.validation_late || []).length ? plural(d.validation_late.length, 'com validação atrasada', 'com validação atrasada') : 'nenhuma atrasada', 'Validar', false)}
    </div></section>
    <div class="home-grid">
      <section class="hcard"><div><h3>Precisa de atenção</h3><p class="sub">O que pode virar perda se esperar</p></div>${attention.length ? attention.join('') : `<p class="muted">${auditor ? 'Nada urgente agora. Bom momento para adiantar a auditoria.' : 'Nada urgente agora. Nenhum prazo vencido nem validação atrasada.'}</p>`}</section>
      <section class="hcard"><div><h3>${w.mine ? 'Sua semana' : 'A semana da equipe'}</h3><p class="sub">NCs solucionadas ${w.mine ? 'com a sua validação' : 'pela auditoria'}</p></div>
        <div class="wbars">${w.days.map((n, i) => `<div class="wbar${i === w.days.length - 1 ? ' today' : ''}${n ? '' : ' zero'}"><b>${n}</b><i style="height:${n ? Math.round((72 * n) / mx) + 8 : 3}px"></i><span>${labels[i]}</span></div>`).join('')}</div>
        <p style="font-size:15px">${w.total ? `<b>${plural(w.total, 'NC solucionada', 'NCs solucionadas')}</b> nos últimos 7 dias${w.value != null && w.value > 0 ? `. São <b>${money(w.value)}</b> que deixaram de virar glosa.` : '.'}` : 'Ainda nenhuma NC solucionada nestes dias. As validações aparecem aqui.'}</p></section>
      ${edCard}
    </div>${tip}`;
    return;
  }
  // ----- Setor
  const secs = (d.sectors || []).join(', ') || 'seu setor';
  const nearest = d.to_fix.find((n) => n.due_at);
  const areaMgr = viewKind() === 'area';
  const lead = areaMgr
    ? (d.to_fix_total ? `${d.to_fix_total === 1 ? 'Uma NC está' : `${d.to_fix_total} NCs estão`} com as equipes de ${secs}.${nearest ? ` A mais próxima vence ${relTime(nearest.due_at)}.` : ''} Acompanhe e cobre se precisar.` : `Nenhuma NC com as equipes de ${secs}. Tudo em dia.`)
    : d.to_fix_total ? `${d.to_fix_total === 1 ? 'Uma NC' : `${d.to_fix_total} NCs`} de ${secs} ${d.to_fix_total === 1 ? 'espera' : 'esperam'} por você.${nearest ? ` A mais próxima vence ${relTime(nearest.due_at)}.` : ''}` : `Nenhuma NC esperando correção em ${secs}. Tudo em dia.`;
  $('#content').innerHTML = `
  <section class="hero single">${CARELINE()}
    <div><p class="when">${esc(todayLong())} · ${esc(secs)}</p><h2>${greeting()}, ${esc(firstName())}.</h2><p class="lead">${esc(lead)}</p>
      ${d.to_fix_total ? `<div class="acts"><button class="btn amber lg" data-go="minhas/corrigir">${areaMgr ? 'Acompanhar as NCs dos setores' : 'Ver NCs para corrigir'}${ic('chevron')}</button></div>` : ''}</div></section>
  <div class="home-two">
    ${d.to_fix_total ? `<section class="hcard"><div><h3>${areaMgr ? 'Com as equipes' : 'Para corrigir'}</h3><p class="sub">${areaMgr ? 'Clique para ver os detalhes e o prazo de cada NC' : 'Clique para ver os detalhes, corrigir ou justificar e enviar para a auditoria'}</p></div>
      ${d.to_fix.map((n) => `<button class="todo line" data-nc="${n.id}"><span class="ti ${n.status === 'Devolvida' || (n.due_at && n.due_at < new Date().toISOString().slice(0, 19).replace('T', ' ')) ? 'cor' : 'amb'}">${ic(n.status === 'Devolvida' ? 'alert' : 'clock')}</span><div><b>${esc(n.item)}</b><small>NC #${n.id} · Atendimento ${esc(n.attendance)}${n.record_location ? ` · local: ${esc(n.record_location)}` : ''} · ${n.status === 'Devolvida' ? 'devolvida pela auditoria' : n.due_at ? 'vence ' + relTime(n.due_at) : 'sem prazo'}</small></div><span class="go">${ic('chevron')}</span></button>`).join('')}
      ${d.to_fix_total > d.to_fix.length ? `<button class="btn" data-go="minhas/corrigir">Ver todas (${d.to_fix_total})</button>` : ''}</section>`
    : `<section class="hcard allclear"><svg aria-hidden="true" viewBox="0 0 120 80" style="width:120px;height:80px"><path d="M6 60 H34 L44 44 L54 64 L64 30 L74 56 L84 48 H114" fill="none" stroke="#2E8A66" stroke-width="3"/><circle cx="84" cy="48" r="7" fill="#2E8A66" stroke="none"/></svg><h3>Tudo em dia</h3><p class="muted" style="font-size:15px;max-width:42ch">Nenhuma NC esperando correção. Quando a auditoria encaminhar algo, aparece aqui primeiro.</p>${d.education.next ? `<button class="btn" data-go="educacao/${d.education.next.id}">${ic('book')}Aproveitar para uma leitura de ${d.education.next.minutes} minutos</button>` : ''}</section>`}
    <div style="display:flex;flex-direction:column;gap:18px">
      <section class="hcard green"><span class="todo" style="padding:0;background:none;cursor:default"><span class="ti white">${ic('heart')}</span></span><h3>${plural(d.solved_month, 'NC solucionada este mês', 'NCs solucionadas este mês')}</h3><p style="color:#1E4D3A">${d.on_time_pct != null ? `${esc(secs)} respondeu ${d.on_time_pct}% dentro do prazo. ` : ''}Obrigado pelo cuidado com os registros.</p></section>
      ${edCard}
    </div></div>${tip}`;
}

// ---------------- 1.7: Educação continuada ----------------
const ruleText = (t, rule) => String(t).replace(/\{valor\}/g, money(rule.value)).replace(/\{min\}/g, String(rule.min));
function blocksHtml(blocks, rule) {
  const T = (t) => md(ruleText(t, rule));
  return blocks.map((b) => {
    if (b.h) return `<h3>${T(b.h)}</h3>`;
    if (b.p) return `<p>${T(b.p)}</p>`;
    if (b.note) return `<div class="callout">${T(b.note)}</div>`;
    if (b.ul) return `<ul>${b.ul.map((x) => `<li>${T(x)}</li>`).join('')}</ul>`;
    if (b.ol) return `<ol>${b.ol.map((x) => `<li>${T(x)}</li>`).join('')}</ol>`;
    if (b.table) return `<div class="table-wrap"><table><thead><tr>${b.table.head.map((x) => `<th>${T(x)}</th>`).join('')}</tr></thead><tbody>${b.table.rows.map((r) => `<tr>${r.map((x) => `<td>${T(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    return '';
  }).join('');
}

async function educationPage(sub) {
  if (sub === 'guia') return guidePage();
  if (sub === 'adesao') return adherencePage();
  if (sub) return readingPage(sub);
  const ed = await api('/api/education');
  const done = ed.readings.filter((r) => r.progress?.passed).length;
  const nextIdx = ed.readings.findIndex((r) => !r.progress?.passed);
  const showAdh = can('analytics.view') || can('users.manage');
  const adh = showAdh ? await api('/api/education-adherence') : null;
  $('#content').innerHTML = `
  <div class="page-head"><div><h2>Educação continuada</h2><p>Entenda o sistema, as responsabilidades de cada um e por que o registro assistencial importa para o paciente e para o hospital.</p></div>
    <div style="min-width:260px"><p class="muted" style="margin-bottom:6px">Seu progresso · ${done} de ${ed.readings.length} leituras</p><div class="eprog"><i style="width:${Math.round((100 * done) / ed.readings.length)}%"></i></div></div></div>
  <button class="guide-card" data-go="educacao/guia"><span class="gi">${ic('flow')}</span><div><h3 style="font-size:18px">${esc(ed.guide.title)}</h3><p>Conceitos, as 5 etapas, as regras atuais (justificativa acima de ${money(ed.rule.value)}, mínimo de ${ed.rule.min} caracteres) e quem faz o quê.</p></div><span style="margin-left:auto">${ic('chevron')}</span></button>
  <div class="${showAdh ? 'home-two' : ''}">
    <div class="ed-grid">${ed.readings.map((r, i) => { const p = r.progress; const st = p?.passed ? ['green', 'Concluída'] : i === nextIdx ? ['amber', 'Próxima'] : p ? ['blue', 'Em andamento'] : ['plain', 'Nova']; return `<button class="ed-card" data-go="educacao/${r.id}"><div class="row" style="justify-content:space-between"><span class="muted">Leitura ${i + 1} · ${r.minutes} min</span><span class="tag ${st[0]}">${st[1]}</span></div><h3>${esc(r.title)}</h3><span class="muted">${p ? `Quiz: melhor resultado ${p.best_score}/3` : '3 perguntas no fim'}</span></button>`; }).join('')}</div>
    ${showAdh ? `<section class="hcard"><div><h3>Adesão por setor</h3><p class="sub">Leituras concluídas (com quiz aprovado)</p></div>
      <div class="table-wrap"><table><thead><tr><th>Setor</th><th class="n">Pessoas</th><th style="width:40%">Leituras</th></tr></thead><tbody>${adh.sectors.map((g) => `<tr><td>${esc(g.label)}</td><td class="n">${g.people}</td><td><div class="eprog" style="height:8px"><i style="width:${g.pct}%"></i></div><small class="muted">${g.pct}%</small></td></tr>`).join('') || '<tr><td colspan="3" class="muted">Nenhum usuário ativo.</td></tr>'}</tbody></table></div>
      <button class="btn sm" data-go="educacao/adesao">Ver por pessoa</button></section>` : ''}
  </div>`;
}

async function guidePage() {
  const ed = await api('/api/education');
  $('#content').innerHTML = `<p class="muted" style="margin-bottom:12px"><a href="#/educacao">Educação continuada</a> › Guia</p>
  <article class="article"><h1>${esc(ed.guide.title)}</h1>
    <div class="callout"><b>No seu dia a dia</b><ol style="margin-top:8px">${ed.guide.steps.map((s) => `<li>${md(ruleText(s, ed.rule))}</li>`).join('')}</ol></div>
    ${blocksHtml(ed.guide.common, ed.rule)}</article>`;
}

function houseBox(st, kind) {
  const m = (v) => (v != null ? money(v) : null);
  const cells = [];
  if (kind === 'enfermagem') cells.push([st.enfermagem30, 'NCs com categoria Enfermagem']);
  else if (kind === 'registro') cells.push([st.registro30, 'NCs por checagem, prescrição ou registro']);
  else if (kind === 'glosa') cells.push([st.glosa30, 'glosas internas (setor não corrigiu)']);
  else cells.push([st.ncs30, 'NCs registradas']);
  if (kind === 'glosa' && m(st.value_glosa30)) cells.push([m(st.value_glosa30), 'perdidos em glosas internas']);
  else if (m(st.value_solved30)) cells.push([m(st.value_solved30), 'recuperados em NCs solucionadas']);
  else cells.push([st.solved30, 'NCs solucionadas']);
  if (st.conv.glosa_inicial) cells.push([`${String(st.conv.glosa_inicial).replace('.', ',')}%`, `glosa inicial de convênios${st.conv.periodo ? ` (${esc(st.conv.periodo)})` : ''}`]);
  else if (st.top_reason) cells.push([st.top_reason.n, `vezes o motivo mais comum: ${esc(st.top_reason.label)}`]);
  const extra = [st.conv.glosa_final ? `glosa final de convênios ${String(st.conv.glosa_final).replace('.', ',')}%` : '', st.conv.prazo ? `prazo médio de recebimento ${st.conv.prazo} dias` : ''].filter(Boolean).join(' · ');
  return `<section class="house"><h4>No nosso hospital · últimos 30 dias</h4><div class="house-grid">${cells.slice(0, 3).map(([v, l]) => `<div><b>${esc(String(v))}</b><small>${l}</small></div>`).join('')}</div>${extra ? `<p class="muted" style="margin-top:10px">Números de convênio informados pela diretoria financeira: ${extra}${st.conv.periodo ? ` (${esc(st.conv.periodo)})` : ''}.</p>` : ''}</section>`;
}

async function readingPage(id) {
  const [d, ed] = await Promise.all([api('/api/education/' + encodeURIComponent(id)), api('/api/education')]);
  const r = d.reading, p = d.progress;
  const next = ed.readings[d.index + 1];
  $('#content').innerHTML = `<p class="muted" style="margin-bottom:12px"><a href="#/educacao">Educação continuada</a> › Leitura ${d.index + 1} de ${d.total}</p>
  <div class="home-two">
    <article class="article"><span class="tag amber" style="align-self:flex-start">${r.minutes} min de leitura</span>
      <h1>${esc(r.title)}</h1>
      ${blocksHtml(r.body, ed.rule)}
      ${houseBox(d.stats, r.stats)}
      <h3>Pontos-chave</h3><ul>${r.keys.map((k) => `<li>${md(k)}</li>`).join('')}</ul>
      <h3>Referências</h3><ul>${r.refs.map(([t, u]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join('')}</ul>
    </article>
    <aside class="hcard quiz"><div><h3>Quiz</h3><p class="sub">Acerte ${d.pass_min} de 3 para registrar “Li e compreendi”. Pode refazer quantas vezes quiser.</p></div>
      ${p?.passed ? `<div class="info ok" style="margin:0">${ic('check')} Leitura registrada em ${fmtDT(p.completed_at)} · melhor resultado ${p.best_score}/3</div>` : ''}
      <form id="quizForm">${r.quiz.map((x, i) => `<fieldset class="field" style="border:0;padding:0;margin:0 0 14px"><legend style="font-weight:650;margin-bottom:8px">${i + 1}. ${esc(x.q)}</legend>${x.options.map((o, j) => `<label class="qopt" data-q="${i}" data-o="${j}" style="margin-bottom:6px"><input type="radio" name="q${i}" value="${j}" required>${esc(o)}</label>`).join('')}<p class="qexp" id="qe${i}"></p></fieldset>`).join('')}
        <button class="btn primary" style="width:100%;justify-content:center">Ver resultado</button></form>
      <div id="quizOut"></div>
      ${next ? `<button class="btn" data-go="educacao/${next.id}">Próxima leitura ${ic('chevron')}</button>` : `<button class="btn" data-go="educacao">Voltar à Educação continuada</button>`}
    </aside></div>`;
  $('#quizForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const answers = r.quiz.map((_, i) => e.target.elements['q' + i].value);
    try {
      const res = await post(`/api/education/${encodeURIComponent(id)}/quiz`, { answers });
      $$('.qopt').forEach((l) => l.classList.remove('right', 'wrong'));
      res.results.forEach((x, i) => {
        $(`.qopt[data-q="${i}"][data-o="${x.answer}"]`).classList.add('right');
        if (!x.correct) $(`.qopt[data-q="${i}"][data-o="${answers[i]}"]`)?.classList.add('wrong');
        const pEl = $('#qe' + i); pEl.className = 'qexp ' + (x.correct ? 'ok' : 'bad'); pEl.textContent = (x.correct ? 'Isso. ' : 'Não é essa. ') + x.explain;
      });
      $('#quizOut').innerHTML = res.passed ? `<div class="info ok" style="margin:0">${ic('check')} ${res.score} de ${res.total} acertos. Leitura registrada: “Li e compreendi”.</div>` : `<div class="info warn" style="margin:0">${res.score} de ${res.total} acertos. Releia os pontos-chave e tente de novo: são precisos ${d.pass_min}.</div>`;
      refreshQueues();
    } catch (err) { toast(err.message, 'error'); }
  });
}

async function adherencePage() {
  const a = await api('/api/education-adherence');
  $('#content').innerHTML = `<p class="muted" style="margin-bottom:12px"><a href="#/educacao">Educação continuada</a> › Adesão por pessoa</p>
  <div class="page-head"><div><h2>Adesão por pessoa</h2><p>Leituras concluídas com quiz aprovado, de ${a.total} disponíveis. Use para orientar e reconhecer, nunca para punir.</p></div></div>
  <section class="surface"><div class="table-wrap"><table><thead><tr><th>Pessoa</th><th>Perfil</th><th>Setores</th><th style="width:28%">Leituras</th><th>Última conclusão</th></tr></thead><tbody>
  ${a.people.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td>${esc(p.profile)}</td><td>${esc(p.sectors.join(', ') || '—')}</td><td><div class="eprog" style="height:8px"><i style="width:${Math.round((100 * p.done) / p.total)}%"></i></div><small class="muted">${p.done} de ${p.total}</small></td><td>${p.last ? fmtDT(p.last) : '—'}</td></tr>`).join('')}
  </tbody></table></div></section>`;
}

// ---------------- 1.7: Enviar no WhatsApp (botão, sem custo) ----------------
const waPhone = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length <= 11 ? '55' + d : d; };
const ncWaText = (n) => `Lumen · NC Zero – NC #${n.id} encaminhada para ${n.sector}.\nMotivo: ${n.reason}.\n${n.due_at ? `Prazo: ${fmtDT(n.due_at)}.\n` : ''}Acesse o Lumen (NC Zero), menu Minhas NCs, para corrigir.`;
async function waModal(sector, text, title = 'Enviar no WhatsApp') {
  const L = await loadLists();
  const c = (L.sector_contact || {})[sector] || {};
  if (!c.phone) {
    return modal(title, `<div class="info warn">O setor <b>${esc(sector)}</b> ainda não tem WhatsApp do responsável cadastrado.</div><p class="muted">Cadastre em Administração › Setores: nome do responsável e WhatsApp com DDD.</p>`,
      { foot: `<button class="btn" data-act="close">Fechar</button>${can('settings.manage') ? '<button class="btn primary" data-go="sectors">Ir para Setores</button>' : ''}` });
  }
  modal(title, `<p class="muted" style="margin-bottom:10px">Para <b>${esc(c.name || 'responsável')}</b> · ${esc(sector)} · final ${esc(c.phone.slice(-4))}</p>
    <textarea class="wa-msg" id="waText" data-noguard aria-label="Mensagem">${esc(text)}</textarea>
    <p class="muted" style="margin-top:8px">A mensagem não leva nome de paciente nem dado clínico. Confira e envie pelo seu WhatsApp; o computador precisa de internet.</p>`,
    { foot: `<button class="btn" data-act="close">Cancelar</button><button class="btn wa" id="waGo">${ic('send')}Abrir no WhatsApp</button>` });
  $('#waGo').onclick = () => { window.open(`https://wa.me/${waPhone(c.phone)}?text=${encodeURIComponent($('#waText').value)}`, '_blank', 'noopener'); closeModal(); };
}
function waSummaryModal(rows) {
  const by = {};
  for (const n of rows) { const b = (by[n.sector] = by[n.sector] || { n: 0, late: 0, next: null }); b.n += 1; if (n.deadline_state === 'vencido') b.late += 1; if (n.due_at && n.deadline_state !== 'vencido' && (!b.next || n.due_at < b.next.due_at)) b.next = n; }
  const secs = Object.entries(by).sort((a, b) => b[1].n - a[1].n);
  modal('Enviar resumo ao gestor', secs.length ? `<p class="muted" style="margin-bottom:12px">Escolha o setor. A mensagem traz só quantidades e prazos.</p><div class="table-wrap"><table><thead><tr><th>Setor</th><th class="n">Em correção</th><th class="n">Vencidas</th><th></th></tr></thead><tbody>${secs.map(([s, b]) => `<tr><td><b>${esc(s)}</b></td><td class="n">${b.n}</td><td class="n">${b.late || '—'}</td><td class="n"><button class="btn sm wa" data-wa-sum="${esc(s)}">${ic('send')}WhatsApp</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Nenhuma NC em correção agora.</p>', { foot: '<button class="btn" data-act="close">Fechar</button>' });
  $$('[data-wa-sum]').forEach((btn) => btn.addEventListener('click', () => {
    const s = btn.dataset.waSum, b = by[s];
    const now = new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    waModal(s, `Lumen · NC Zero – Resumo de ${s} (${now})\n${plural(b.n, 'NC em correção', 'NCs em correção')}${b.late ? `, ${b.late} com prazo vencido` : ''}.\n${b.next ? `Prazo mais próximo: NC #${b.next.id}, ${fmtDT(b.next.due_at)}.\n` : ''}Acesse o Lumen (NC Zero), menu Minhas NCs, para corrigir.`, 'Enviar resumo no WhatsApp');
  }));
}

// ---------------- Etapa 1 (Auditar) e Contas ----------------
/** 2.7.0: cabeçalho clicável para ordenar; clicar de novo inverte; a seta mostra o sentido. */
const sortTh = (key, label, F, cls = '') => {
  const on = F.sort === key, arrow = on ? (F.dir === 'asc' ? ' ▲' : ' ▼') : '';
  return `<th class="${cls}"><button type="button" class="th-sort${on ? ' on' : ''}" data-sort="${key}" aria-label="Ordenar por ${esc(label)}${on ? (F.dir === 'asc' ? ', crescente' : ', decrescente') : ''}" style="all:unset;cursor:pointer;font:inherit;color:inherit">${esc(label)}${arrow}</button></th>`;
};
async function accountsPage({ flow = false } = {}) {
  const fc = await api('/api/accounts-facets');
  const scope = 'accounts';
  const saved = S.activeFilter?.scope === scope ? S.filters.find((f) => f.id === S.activeFilter.id) : null;
  const F = { q: '', stage: flow ? 'pending' : '', date_field: 'admission', from: '', to: '', usage_sector: '', insurer: '', modality: '', stay: '', auditor: '', import_by: '', sort: '', dir: '', ...(saved?.query || {}) };
  if (flow) F.stage = 'pending';
  $('#content').innerHTML = `
  ${flow ? flowBar('auditar') + flowGuide('auditar') : ''}
  <div class="page-head${flow ? ' slim' : ''}"><div><h2>${flow ? '1. Auditar' : 'Contas'}</h2>${flow ? '' : '<p>Todas as contas, de pacientes internados ou de alta. A conta nunca fecha: dá para atualizar pelo PDF a qualquer momento.</p>'}</div>
    ${can('accounts.manage') && !flow ? `<div class="row"><button class="btn" data-act="import">${ic('upload')}Importar conta (PDF ou Excel)</button><button class="btn primary" data-act="new-account">${ic('plus')}Cadastro manual</button></div>` : ''}</div>
  <section class="surface">
    <div class="toolbar">
      <input class="input" id="qSearch" placeholder="Atendimento, guia ou paciente" aria-label="Filtrar contas" value="${esc(F.q)}">
      ${selectHtml('qIns', 'Todos os convênios', fc.insurer, F.insurer)}
      ${selectHtml('qSec', 'Todos os setores de uso', fc.usage_sector, F.usage_sector)}
      ${selectHtml('qMod', 'Todas as modalidades', ['Conta aberta', 'Pacote', 'none'], F.modality, (x) => (x === 'none' ? 'Modalidade não informada' : x))}
      ${flow ? '' : selectHtml('qImp', 'Importação: todos', [...fc.import_by, '__none'], F.import_by, (x) => (x === '__none' ? 'Não informado' : 'Importação: ' + x))}
      ${flow ? '' : selectHtml('qAud', 'NC gerada por: todos', fc.auditor, F.auditor, (x) => 'NC gerada por: ' + x)}
      <button class="btn sm ghost" type="button" id="qClear">Limpar filtros</button>
      <div class="date-range"><select class="select" id="qDateField" aria-label="Tipo de data"><option value="admission">Data de entrada</option><option value="discharge">Data de alta</option><option value="import">Data de importação</option></select><input type="date" class="input" id="qFrom" aria-label="De"><span class="muted">até</span><input type="date" class="input" id="qTo" aria-label="Até"></div>
    </div>
    <div class="toolbar">${segHtml('qStay', [['', 'Internados e com alta'], ['internado', 'Internados'], ['alta', 'Com alta']], F.stay)}${flow ? '' : segHtml('qSeg', [['', 'Todas'], ['pending', 'Com itens pendentes'], ['correction', 'Com NC no setor'], ['completed', 'Auditadas']], F.stage)}<span class="spacer"></span><span class="muted" id="qCount"></span>${savedFiltersHtml(scope, saved?.id)}</div>
    <div class="table-wrap"><table class="acc-table"><thead id="qHead"><tr>${sortTh('patient', 'Paciente', F)}${sortTh('insurer', 'Convênio', F)}${sortTh('admission', 'Internação', F)}${sortTh('progress', 'Progresso da auditoria', F)}<th>NCs</th>${flow ? '<th>Última entrada</th>' : '<th>Situação</th>'}${flow ? '<th class="n"></th>' : sortTh('total', 'Total faturado', F, 'n')}<th></th></tr></thead><tbody id="qRows"><tr><td colspan="8" class="loading">Carregando…</td></tr></tbody></table></div>
  </section>`;
  window.__accountsFilter = () => { const o = { ...F }; delete o.stage; if (!o.from && !o.to) delete o.date_field; return o; };
  const load = async () => {
    const p = new URLSearchParams(Object.entries(F).filter(([, v]) => v));
    if (!F.from && !F.to) p.delete('date_field');
    const rows = await api('/api/accounts?' + p.toString());
    $('#qCount').textContent = `${rows.length} conta(s)`;
    $('#qRows').innerHTML = rows.length ? rows.map((a) => {
      const p = pct(a.items_audited, a.items_total), fresh = flow && a.pending_since && parseUtc(a.pending_since) > Date.now() - 86400000;
      const flags = [fresh ? '<span class="pill luz">Itens novos</span>' : '', a.retro_items ? `<span class="pill petrol" title="Itens lançados num dia que já tinha sido auditado">${plural(a.retro_items, 'retroativo', 'retroativos')}</span>` : '', a.nc_overdue ? '<span class="pill coral">Prazo vencido</span>' : ''].join('');
      return `<tr class="click" tabindex="0" data-open="${esc(a.attendance)}">
      <td><div class="pt-who"><span class="pt-av" aria-hidden="true">${esc(initialsOf(a.patient))}</span><div><div class="pt-n"><b>${esc(titleCase(a.patient))}</b>${flags}</div><span class="sub">Atend. ${esc(a.attendance)}${a.guide_number ? ` · Guia ${esc(a.guide_number)}` : ''} · ${a.modality ? esc(a.modality) : '<span style="color:var(--amber-ink)">modalidade não informada</span>'}</span></div></div></td>
      <td>${esc(a.insurer || 'Não informado')}</td>
      <td style="white-space:nowrap">${a.discharge_date ? `${fmtDay(a.admission_date).slice(0, 5)} a ${fmtDay(a.discharge_date).slice(0, 5)}` : `desde ${fmtDay(a.admission_date).slice(0, 5)}`}<span class="sub">${a.discharge_date ? `alta ${relTime(a.discharge_date + ' 12:00:00')}` : a.admission_date ? `internado ${relTime(a.admission_date + ' 12:00:00')}` : 'internado'}</span></td>
      <td><div class="pbar"><div class="pbar-t"><span><b>${a.items_audited}</b> de ${a.items_total} itens</span><span>${p}%</span></div><div class="pbar-track"><i class="${p >= 90 ? 'ok' : ''}" style="width:${Math.max(p, 2)}%"></i></div></div>${a.items_missing ? `<span class="sub" style="color:var(--amber-ink)">${a.items_missing} fora do último PDF</span>` : ''}</td>
      <td>${a.nc_open ? `<b>${plural(a.nc_open, 'NC', 'NCs')}</b>` : '<span class="muted">—</span>'}${a.nc_unsent ? `<span class="sub" style="color:var(--coral-ink)">${a.nc_unsent} a encaminhar</span>` : a.nc_open ? '<span class="sub">em aberto</span>' : ''}</td>
      ${flow ? `<td style="white-space:nowrap">${a.pending_since ? relTime(a.pending_since) : '—'}<span class="sub">${a.pending_since ? fmtDT(a.pending_since) : ''}</span></td>` : `<td>${tag(a.audit_status)}${a.last_import_by_name ? `<span class="sub">Atualizada por ${esc(a.last_import_by_name)}${a.last_import_at ? ' · ' + fmtDT(a.last_import_at) : ''}</span>` : ''}</td>`}
      <td class="n money">${flow ? '' : money(a.total_billed)}</td>
      <td class="n">${flow ? `<button class="btn sm primary" data-open="${esc(a.attendance)}">Auditar${ic('chevron')}</button>` : can('accounts.delete') ? `<button class="btn sm danger" data-act="delete-account" data-id="${a.id}" data-att="${esc(a.attendance)}" data-patient="${esc(a.patient)}" title="Enviar conta para a lixeira" aria-label="Excluir conta">${ic('trash')}</button>` : ''}</td></tr>`;
    }).join('')
      : `<tr><td colspan="8"><div class="empty"><b>${flow ? 'Nenhuma conta com itens pendentes' : 'Nenhuma conta encontrada'}</b>${flow ? 'Tudo auditado. Importe ou atualize uma conta para trazer novos itens.' : `Ajuste os filtros${can('accounts.manage') ? ' ou importe uma conta.' : '.'}`}</div></td></tr>`;
  };
  $('#qDateField').value = F.date_field || 'admission';
  if (F.from) $('#qFrom').value = F.from; if (F.to) $('#qTo').value = F.to;
  $('#qSearch').addEventListener('input', debounce((e) => { F.q = e.target.value.trim(); load(); }));
  for (const [id, k] of [['qDateField', 'date_field'], ['qFrom', 'from'], ['qTo', 'to'], ['qSec', 'usage_sector'], ['qIns', 'insurer'], ['qMod', 'modality'], ['qAud', 'auditor'], ['qImp', 'import_by']]) $('#' + id)?.addEventListener('change', (e) => { F[k] = e.target.value; load(); });
  $('#qHead').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sort]'); if (!b) return;
    const k = b.dataset.sort; F.dir = F.sort === k && F.dir === 'asc' ? 'desc' : (F.sort === k ? 'asc' : (k === 'patient' || k === 'insurer' ? 'asc' : 'desc')); F.sort = k;
    $$('#qHead th').forEach((th) => { const bt = th.querySelector('[data-sort]'); if (!bt) return; const lab = bt.textContent.replace(/ [▲▼]$/, ''); bt.textContent = lab + (bt.dataset.sort === F.sort ? (F.dir === 'asc' ? ' ▲' : ' ▼') : ''); });
    load();
  });
  $('#qClear')?.addEventListener('click', () => { Object.assign(F, { q: '', date_field: 'admission', from: '', to: '', usage_sector: '', insurer: '', modality: '', stay: '', auditor: '', import_by: '', sort: '', dir: '', stage: flow ? 'pending' : '' }); S.activeFilter = null; accountsPage({ flow }); });
  for (const [id, k] of [['qStay', 'stay'], ['qSeg', 'stage']]) $('#' + id)?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; $$(`#${id} button`).forEach((x) => x.classList.toggle('on', x === b)); F[k] = b.dataset.f; load(); });
  wireSavedFilters(scope);
  await load();
}
function wireSavedFilters(scope) {
  $('#mySaved')?.addEventListener('change', (e) => { S.activeFilter = e.target.value ? { scope, id: Number(e.target.value) } : null; render(); });
}

// ---------------- Conta do paciente ----------------
async function accountPage(att) {
  const d = await api('/api/accounts/' + encodeURIComponent(att));
  S.account = d;
  const a = d.account, items = d.items;
  // NCs não encaminhadas por item (para o alerta e o botão Encaminhar).
  d.unsentByItem = {};
  for (const n of d.ncs) if (n.status === 'Aberta' && n.account_item_id) (d.unsentByItem[n.account_item_id] ||= []).push(n.id);
  const audited = items.filter((i) => i.item_status !== 'Não auditado').length;
  const p = pct(audited, items.length);
  const cnt = { ok: items.filter((i) => i.item_status === 'Auditado sem NC').length, nc: items.filter((i) => i.item_status === 'Auditado com NC').length, missing: items.filter((i) => i.missing_in_last_pdf).length };
  cnt.pending = items.length - cnt.ok - cnt.nc;
  if (!cnt.missing && S.itemFilter === 'missing') S.itemFilter = 'all';
  const sectors = [...new Set(items.map(secOf))].sort((x, y) => (x === SEM_SETOR) - (y === SEM_SETOR) || x.localeCompare(y, 'pt-BR'));
  S.accSector = (Array.isArray(S.accSector) ? S.accSector : S.accSector ? [S.accSector] : []).filter((x) => sectors.includes(x));
  if (!S.itemOrder) { try { S.itemOrder = localStorage.getItem('lumen.itemorder') === 'alfa' ? 'alfa' : 'padrao'; } catch { S.itemOrder = 'padrao'; } }
  const exp = (S.expanded[a.id] ||= new Set(sectors.filter((sc) => items.some((i) => secOf(i) === sc && (i.item_status === 'Não auditado' || i.missing_in_last_pdf)))));
  d.dayIndex = Object.fromEntries((d.days || []).map((x) => [x.day, x]));
  d.secIndex = Object.fromEntries((d.day_sectors || []).map((x) => [`${x.day}|${x.sector}`, x]));
  if (!S.expandedDays[a.id]) { const ds = dayKeys(items); S.expandedDays[a.id] = new Set(ds.filter((k, i) => i === 0 || items.some((it) => (it.item_date || '') === k && (it.item_status === 'Não auditado' || it.missing_in_last_pdf)))); }
  const sourceLabel = { pdf: 'PDF da conta', csv: 'CSV da consulta', excel: 'Planilha Excel', manual: 'Cadastro manual' }[a.source] || a.source;
  const summary = [cnt.pending ? `<b>${cnt.pending}</b> item(ns) pendente(s)` : 'todos os itens auditados', a.nc_open ? `<b>${a.nc_open}</b> NC(s) em aberto` : 'nenhuma NC em aberto', a.nc_unsent ? `<b style="color:var(--coral)">${a.nc_unsent} a encaminhar</b>` : '', a.nc_overdue ? `<b style="color:var(--coral)">${a.nc_overdue} com prazo vencido</b>` : '', cnt.missing ? `<b style="color:var(--amber-ink)">${cnt.missing} fora do último PDF</b>` : ''].filter(Boolean).join(' · ');
  // 2.2: dia escolhido na coluna da esquerda ('*' = todos os dias).
  const keys = dayKeys(items);
  if (S.selDay[a.id] === undefined || (S.selDay[a.id] !== '*' && !keys.includes(S.selDay[a.id]))) S.selDay[a.id] = keys.find((k) => items.some((i) => (i.item_date || '') === k && (i.item_status === 'Não auditado' || i.missing_in_last_pdf))) ?? keys[0] ?? '*';
  // Trilha do processo da conta.
  const allDone = !cnt.pending && !cnt.missing;
  const trail = [
    ['Auditar itens', allDone ? 'todos auditados' : `${plural(cnt.pending, 'item pendente', 'itens pendentes')}`, allDone],
    ['Registrar NCs', d.ncs.length ? plural(d.ncs.length, 'registrada', 'registradas') : 'nenhuma ainda', d.ncs.length > 0 || allDone],
    ['Encaminhar', a.nc_unsent ? `${a.nc_unsent} a enviar` : d.ncs.length ? 'todas enviadas' : 'sem NC para enviar', d.ncs.length > 0 ? !a.nc_unsent : allDone],
    ['Auditar conta completa', allDone ? 'concluída' : 'quando não houver pendências', allDone],
  ];
  const nowIdx = trail.findIndex((x) => !x[2]);
  const trailHtml = trail.map(([t, sub, done], i) => `${i ? '<span class="tr-line" aria-hidden="true"></span>' : ''}<div class="tr-step ${done ? 'done' : i === nowIdx ? 'now' : ''}"><span class="tr-dot">${done ? ic('check') : i + 1}</span><span><b>${t}</b><small>${esc(sub)}</small></span></div>`).join('');
  const chip = (t) => `<span class="chip">${t}</span>`;
  const rail = S.accView === 'date' && items.length;
  $('#content').innerHTML = `
  <div class="row" style="margin-bottom:12px"><button class="btn ghost sm" data-go="${esc(S.fromQueue && !S.fromQueue.startsWith('conta/') ? S.fromQueue : 'fluxo/auditar')}">${ic('back')}Voltar</button></div>
  <section class="surface acc-card">
    <div class="acc-head">
      <div class="acc-who"><p class="acc-ids">Atendimento <b>${esc(a.attendance)}</b>${a.guide_number ? ` · Guia ${esc(a.guide_number)}` : ''}${a.attendance_raw && a.attendance_raw !== a.attendance ? ` · no documento: ${esc(a.attendance_raw)}` : ''}</p>
        <h2 title="${esc(a.patient)}">${esc(titleCase(a.patient))}</h2>
        <div class="chips-row">${a.modality ? tag(a.modality) : '<span class="tag amber plain">Modalidade não informada</span>'}${can('accounts.manage') ? `<button class="btn sm ghost" data-act="modality" data-id="${a.id}" data-cur="${esc(a.modality || '')}">${a.modality ? 'Alterar' : 'Definir'}</button>` : ''}
          ${chip(esc(a.insurer || 'Convênio não informado'))}${a.account_type ? chip(esc(a.account_type)) : ''}${chip(`Internação ${fmtDay(a.admission_date)} a ${a.discharge_date ? fmtDay(a.discharge_date) : 'internado'}`)}${chip(`${esc(sourceLabel)}${a.last_import_at ? ` de ${fmtDT(a.last_import_at)}` : ''}${a.source_file ? ` · <a href="/uploads/${encodeURIComponent(a.source_file)}" target="_blank" rel="noopener">${/\.csv$/i.test(a.source_file) ? 'baixar arquivo' : 'abrir PDF'}</a>` : ''}`)}</div>
        <p class="acc-sum blockers">${tag(a.audit_status)}<span>${summary}</span></p></div>
      <div class="acc-nums"><div><small>Total faturado</small><b class="money">${money(a.total_billed)}</b></div><div><small>Itens</small><b>${items.length}</b></div>
        <div class="ring" style="--p:${p}" role="img" aria-label="${p}% dos itens auditados"><div><span><b>${p}%</b><br><small>auditado</small></span></div></div></div>
    </div>
    <div class="acc-actions">
      ${can('accounts.manage') ? `<button class="btn" data-act="import">${ic('upload')}Atualizar com novo PDF</button>` : ''}
      ${can('audit.items') && can('accounts.manage') ? `<button class="btn" data-act="missing">${ic('plus')}Lançar item não cobrado</button>` : ''}
      <span class="spacer"></span>
      ${can('accounts.delete') ? `<button class="btn danger icon-only" data-act="delete-account" data-id="${a.id}" data-att="${esc(a.attendance)}" data-patient="${esc(a.patient)}" title="Enviar conta para a lixeira" aria-label="Excluir conta">${ic('trash')}</button>` : ''}
    </div>
    <div class="acc-trail" aria-label="Processo desta conta">${trailHtml}</div>
  </section>
  ${partialNotice(a)}
  <div class="acc-layout${rail ? ' with-rail' : ''}">
    ${rail ? `<aside class="surface day-rail" aria-label="Dias da conta">${segHtml('accView', [['date', 'Por data'], ['sector', 'Por setor']], S.accView)}<div id="railDays">${railHtml(d)}</div></aside>` : ''}
    <section class="surface acc-items">
      <div class="s-head"><div><h3>${rail ? 'Itens do dia' : 'Itens da conta'}</h3><p>${S.accView === 'sector' ? 'Organizados por setor de uso e tipo de item.' : 'Escolha o dia na coluna da esquerda.'} Gere as NCs e audite o dia, o setor filtrado ou a conta completa: os itens sem NC passam a auditados.</p></div>
        <div class="row">${rail ? '' : segHtml('accView', [['date', 'Por data'], ['sector', 'Por setor de uso']], S.accView)}${can('audit.items') && (cnt.pending || cnt.missing) ? `<button class="btn success" data-act="conclude" data-id="${a.id}">${ic('check')}Auditar conta completa</button>` : ''}</div></div>
      ${retroNotice(d)}
      <div class="s-body" style="padding-bottom:14px">
        ${cnt.missing && can('audit.items') ? `<div class="info warn">${cnt.missing} ${cnt.missing === 1 ? 'item não veio' : 'itens não vieram'} no último PDF. Decida manter ou remover antes de concluir a auditoria.<button type="button" class="btn sm" data-act="keep-all-missing">Manter todos os itens fora do último PDF</button></div>` : ''}<div class="legend"><span><i style="background:var(--sage)"></i>Auditados ${cnt.ok}</span><span><i style="background:var(--coral)"></i>Com NC ${cnt.nc}</span><span><i style="background:var(--line)"></i>Pendentes ${cnt.pending}</span>${cnt.missing ? `<span><i style="background:var(--amber)"></i>Fora do último PDF ${cnt.missing}</span>` : ''}</div>
        <div class="stack">${[[cnt.ok, 'var(--sage)'], [cnt.nc, 'var(--coral)']].map(([v, c]) => `<i style="width:${pct(v, items.length)}%;background:${c}"></i>`).join('')}</div>
        <div class="row" style="margin-top:14px"><details class="msel" id="accSecBox"><summary class="select">${S.accSector.length ? (S.accSector.length === 1 ? esc(S.accSector[0]) : S.accSector.length + ' setores') : 'Todos os setores de uso'}</summary><div class="msel-list">${sectors.map((x) => `<label><input type="checkbox" value="${esc(x)}" ${S.accSector.includes(x) ? 'checked' : ''}> ${esc(x)}</label>`).join('')}</div></details><select class="select" id="itemOrder" aria-label="Ordem dos itens"><option value="padrao" ${S.itemOrder === 'padrao' ? 'selected' : ''}>Ordem padrão da conta</option><option value="alfa" ${S.itemOrder === 'alfa' ? 'selected' : ''}>Ordem alfabética</option></select>${S.accSector.length || S.itemFilter !== 'all' ? '<button class="btn sm ghost" type="button" id="accClear">Limpar filtros</button>' : ''}<div class="seg" id="itemSeg">${[['all', 'Todos'], ['pending', 'Pendentes'], ['nc', 'Com NC'], ...(cnt.missing ? [['missing', 'Fora do último PDF']] : [])].map(([k, l]) => `<button data-f="${k}" class="${S.itemFilter === k ? 'on' : ''}">${l}</button>`).join('')}</div><span class="spacer"></span><button class="btn sm ghost" data-act="expand-all">Abrir todos</button><button class="btn sm ghost" data-act="collapse-all">Recolher</button></div>
      </div>
      <div id="groups">${renderItemsView(d)}</div>
    </section>
    <aside class="side-panel">
      <section class="surface"><div class="s-head" style="padding-bottom:12px"><div><h3>NCs desta conta</h3><p>${plural(d.ncs.length, 'registrada', 'registradas')}</p></div>${a.nc_unsent && can('ncs.workflow') ? `<button class="btn primary sm" data-act="forward-all" data-id="${a.id}">${ic('send')}Encaminhar ${a.nc_unsent}</button>` : ''}</div>
        <div class="nc-list">${d.ncs.length ? d.ncs.map((n) => `<button class="nc-card" data-nc="${n.id}"><div class="r1"><b>#${n.id} ${esc(n.reason)}</b>${tag(n.status)}</div><p>${esc(n.item_description || n.reference_item_name || (n.occurrence_type === 'registro' ? 'Registro no prontuário' : 'Cobrança ausente'))}</p><div class="r3"><span>${secTxt(n.sector, 'sm')} · gerada por ${byWho(n)}${n.severity ? ' · ' + esc(n.severity) : ''}</span><span class="money">${money(n.potential_value)}</span></div>${n.pending_deletion ? '<div class="r3"><span class="flag red">Exclusão solicitada</span></div>' : ''}</button>${canDeleteNc() && !n.pending_deletion ? `<div class="nc-del"><button class="btn sm ghost danger-text" data-act="delete-record" data-kind="nc" data-id="${n.id}">${ic('trash')}${can('ncs.delete') ? 'Excluir' : 'Solicitar exclusão'}</button></div>` : ''}`).join('') : '<div class="empty" style="padding:24px">Nenhuma NC registrada.</div>'}</div></section>
      ${can('view.all') ? `<section class="surface"><div class="s-head"><div><h3>Histórico da conta</h3><p>Quem fez o quê e quando</p></div></div><div class="s-body">${timeline(d.events, 10)}</div></section>` : ''}
    </aside>
  </div>`;
  const redraw = () => { $('#groups').innerHTML = renderItemsView(S.account); };
  $('#accView').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.accView = b.dataset.f; accountPage(att).catch((x) => toast(x.message, 'error')); });
  $('#itemSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.itemFilter = b.dataset.f; $$('#itemSeg button').forEach((x) => x.classList.toggle('on', x === b)); redraw(); });
  $('#accSecBox').addEventListener('change', (e) => {
    S.accSector = $$('#accSecBox input:checked').map((x) => x.value); S.accSector.forEach((x) => S.expanded[a.id].add(x));
    // 2.7.4: continua no dia escolhido se ele tiver itens do setor filtrado.
    if (!items.some((i) => (i.item_date || '') === S.selDay[a.id] && secPass(i))) S.selDay[a.id] = '*';
    accountPage(att).catch((x) => toast(x.message, 'error'));
  });
  $('#itemOrder').addEventListener('change', (e) => { S.itemOrder = e.target.value; try { localStorage.setItem('lumen.itemorder', S.itemOrder); } catch { /* sem armazenamento */ } redraw(); });
  $('#accClear')?.addEventListener('click', () => { S.accSector = []; S.itemFilter = 'all'; S.selDay[a.id] = '*'; accountPage(att).catch((x) => toast(x.message, 'error')); });
}
const SEM_SETOR = 'Setor não informado';
const jsonList = (v) => { try { const x = JSON.parse(v || '[]'); return Array.isArray(x) ? x : []; } catch (_) { return []; } };
/** 1.8: aviso quando só parte dos tipos do PDF foi importada. */
function partialNotice(a) {
  const got = jsonList(a.import_types), all = jsonList(a.import_types_all), out = all.filter((t) => !got.includes(t));
  if (!got.length || !out.length) return '';
  return `<div class="info warn partial"><div><b>Importação parcial: ${got.length} de ${all.length} tipos.</b> Importados: ${got.map(esc).join(', ')}. Ficaram de fora: ${out.map(esc).join(', ')}. O total faturado e os itens desta conta consideram só o que foi importado.</div>${can('accounts.manage') ? '<button class="btn sm" data-act="import">Importar outros tipos</button>' : ''}</div>`;
}
const secOf = (i) => (i.usage_sector || '').trim() || SEM_SETOR;
/** 2.1: dias da conta, do mais recente ao mais antigo; itens sem data por último. */
const dayKeys = (items) => [...new Set(items.map((i) => i.item_date || ''))].sort((x, y) => (x === '') - (y === '') || y.localeCompare(x));
const WDAY = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const dayName = (k) => { if (!k) return 'Sem data de lançamento'; const [y, m, dd] = k.split('-'); return `${WDAY[new Date(Date.UTC(+y, +m - 1, +dd)).getUTCDay()]}, ${dd}/${m}/${y}`; };
const WDAY_LONG = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const dayLong = (k) => { const [y, m, dd] = k.split('-'); return `${WDAY_LONG[new Date(Date.UTC(+y, +m - 1, +dd)).getUTCDay()]}, ${+dd} de ${MONTHS[+m - 1]} de ${y}`; };
const dayShort = (k) => (k ? k.split('-').reverse().slice(0, 2).join('/') : 'sem data');
/** Item lançado (pelo PDF) depois que o dia dele foi auditado. */
const isRetro = (i, d) => { if (i.source !== 'pdf' || i.item_status !== 'Não auditado') return false; const k = i.item_date || ''; return [d.dayIndex?.[k], d.secIndex?.[`${k}|${secOf(i)}`]].some((x) => x && i.created_at > x.audited_at); };
/** 2.7.4: setores que ainda têm item pendente no dia (ignora o filtro da tela). */
function pendSectors(d, k) {
  const m = new Map();
  for (const i of d.items) if ((i.item_date || '') === k && i.item_status === 'Não auditado') m.set(secOf(i), (m.get(secOf(i)) || 0) + 1);
  return [...m].sort((x, y) => (x[0] === SEM_SETOR) - (y[0] === SEM_SETOR) || x[0].localeCompare(y[0], 'pt-BR'));
}
const listAnd = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} e ${a[a.length - 1]}`);
const secsLabel = (a) => (a.length === 1 ? (a[0] === SEM_SETOR ? 'itens sem setor' : a[0]) : `${a.length} setores`);
/** Linha "Falta neste dia": cada setor pendente é um atalho para o filtro. */
function pendChips(d, k) {
  const ps = pendSectors(d, k);
  if (!ps.length || (ps.length === 1 && S.accSector.length === 1 && S.accSector[0] === ps[0][0])) return '';
  return `<div class="pend-secs"><span>Setores pendentes ${k ? 'neste dia' : 'sem data'}:</span>${ps.map(([s, n]) => `<button type="button" class="ps${S.accSector.includes(s) ? ' on' : ''}" data-act="sec-pick" data-sec="${esc(s)}" data-day="${esc(k)}" title="Filtrar por ${esc(s)}">${esc(s)} <b>${n}</b></button>`).join('')}</div>`;
}
/** Botão de auditar o dia. Com setor filtrado, audita só os setores que estão na tela. */
function dayAuditBtn(k, all, sm) {
  if (!can('audit.items')) return '';
  const pend = all.filter((i) => i.item_status === 'Não auditado' && !i.nc_count), miss = all.filter((i) => i.missing_in_last_pdf).length;
  if (!pend.length && !miss) return '';
  const cls = `btn${sm ? ' sm' : ''} success`, off = miss ? `disabled title="Decida antes os ${miss} item(ns) fora do último PDF"` : '';
  const when = k ? `de ${dayShort(k)}` : 'sem data';
  if (!S.accSector.length) return `<button class="${cls}" data-act="audit-day" data-day="${esc(k)}" data-n="${pend.length}" ${off}>${ic('check')}Auditar lançamentos ${when}</button>`;
  const secs = [...new Set((pend.length ? pend : all).map(secOf))];
  return `<button class="${cls} wrap" data-act="audit-sector" data-scope="day" data-day="${esc(k)}" data-secs="${esc(JSON.stringify(secs))}" ${off}>${ic('check')}<span>Auditar ${esc(secsLabel(secs))} ${when}</span></button>`;
}
function dayState(k, all, d) {
  const x = d.dayIndex?.[k], pend = all.filter((i) => i.item_status === 'Não auditado').length, retro = all.filter((i) => isRetro(i, d)).length;
  if (retro) return { cls: 'amber', label: `${plural(retro, 'item lançado', 'itens lançados')} depois da auditoria`, retro };
  if (!pend && S.accSector.length) {
    const secs = [...new Set(all.map(secOf))], left = pendSectors(d, k);
    if (left.length) return { cls: 'green', label: `${secs.length === 1 ? secs[0] : `${secs.length} setores`}: auditado`, retro: 0, partial: left.length };
  }
  if (!pend) return { cls: 'green', label: x ? `Auditado em ${fmtDT(x.audited_at).slice(0, 10)}${x.audited_by ? ` por ${x.audited_by.split(' ')[0]}` : ''}` : 'Auditado', retro: 0 };
  return { cls: 'amber plain', label: 'Pendente', retro: 0 };
}
function retroNotice(d) {
  const r = d.items.filter((i) => isRetro(i, d));
  if (!r.length) return '';
  const days = [...new Set(r.map((i) => i.item_date || ''))].sort().reverse();
  return `<div class="info warn retro">${ic('alert')}<div><b>${plural(r.length, 'item lançado', 'itens lançados')} depois da auditoria do dia</b> (${days.map(dayShort).join(', ')}). Pode ser lançamento tardio do setor: confira e audite de novo o dia.</div></div>`;
}
/** 2.1.1: bloco de um tipo de item (Materiais, Medicamentos...) com cabeçalho, resumo e abrir/fechar. */
const TYPE_LOOK = { 'Materiais': ['#1F7FA0', 'clip'], 'Medicamentos': ['#B7791F', 'spark'], 'Honorários': ['#6B4FA0', 'user'], 'OPME': ['#8A4F7D', 'shield'], 'Diárias e Taxas': ['#5A6B6F', 'coin'], 'Pacotes': ['#3F6FA8', 'tag'], 'Exames': ['#2E8A66', 'search'], 'Nutrição Clínica': ['#C2603A', 'heart'], 'Outros': ['#7B8B8E', 'tag'] };
function typeBlock(groupKey, type, items, view) {
  const aid = S.account.account.id, key = `${view}|${groupKey}|${type}`;
  const pend = items.filter((i) => i.item_status === 'Não auditado' || i.missing_in_last_pdf).length;
  const withNc = items.filter((i) => i.nc_count).length;
  const value = items.reduce((t, i) => t + Number(i.billed_total_value || i.quantity * i.billed_unit_value || 0), 0);
  const map = (S.typeOpen[aid] ||= {});
  const open = map[key] ?? (pend > 0 || S.itemFilter !== 'all');
  const [color, icon] = TYPE_LOOK[type] || TYPE_LOOK.Outros;
  const status = pend ? `<span class="tb-st pend">${plural(pend, 'pendente', 'pendentes')}</span>` : `<span class="tb-st ok">${ic('check')}tudo auditado</span>`;
  return `<div class="tblock${open ? ' open' : ''}" style="--tc:${color}">
    <button type="button" class="tb-h" data-tblock="${esc(key)}" aria-expanded="${open}">
      <span class="tb-ic">${ic(icon)}</span><span class="tb-name">${esc(type)}</span>
      <span class="tb-meta">${plural(items.length, 'item', 'itens')} · <b class="money">${money(value)}</b>${withNc ? ` · ${plural(withNc, 'com NC', 'com NC')}` : ''}</span>${status}
      ${ic('chevron').replace('<svg', '<svg class="tb-chev"')}</button>
    ${open ? `<div class="tb-items">${items.map((i) => itemRow(i, view)).join('')}</div>` : ''}</div>`;
}
function renderItemsView(d) {
  const id = d.account.id;
  return S.accView === 'sector' ? renderGroups(d, S.expanded[id]) : renderDays(d, S.expandedDays[id]);
}
/** 2.2: coluna de dias da conta. */
function railHtml(d) {
  const aid = d.account.id, sel = S.selDay[aid];
  const vis = d.items.filter(secPass);
  const allPend = vis.filter((i) => i.item_status === 'Não auditado').length;
  const btn = (k, title, sub, st, cls) => `<button type="button" class="rd${sel === k ? ' on' : ''}" data-dsel="${esc(k)}" ${sel === k ? 'aria-current="true"' : ''}><span class="rd-dot ${cls}"></span><span class="rd-t"><b>${esc(title)}</b><small>${sub}</small><span class="rd-st ${cls}">${esc(st)}</span></span></button>`;
  return btn('*', 'Todos os dias', `${plural(vis.length, 'item', 'itens')}`, allPend ? plural(allPend, 'pendente', 'pendentes') : S.accSector.length && d.items.some((i) => i.item_status === 'Não auditado') ? 'Filtro auditado' : 'Tudo auditado', allPend ? 'pend' : 'ok') + dayKeys(vis).map((k) => {
    const all = vis.filter((i) => (i.item_date || '') === k);
    const done = all.filter((i) => i.item_status !== 'Não auditado').length;
    const st = dayState(k, all, d);
    const subtotal = all.reduce((s, i) => s + Number(i.billed_total_value || i.quantity * i.billed_unit_value || 0), 0);
    const cls = st.retro ? 'retro' : st.cls === 'green' && !st.partial ? 'ok' : 'pend';
    const lab = st.retro ? plural(st.retro, 'item novo', 'itens novos') : st.partial ? `Falta ${plural(st.partial, 'outro setor', 'outros setores')}` : st.cls === 'green' ? 'Auditado' : `${done} de ${all.length}`;
    return btn(k, k ? dayName(k).replace(/\/(\d{4})$/, '') : 'Sem data de lançamento', `${plural(all.length, 'item', 'itens')} · ${money(subtotal)}`, lab, cls);
  }).join('');
}
/** 2.1: Data › Tipo de item › Item. */
function renderDays(d, exp) {
  if (!d.items.length) return renderGroups(d, new Set());
  const sel = S.selDay[d.account.id];
  const solo = sel !== undefined && sel !== '*';
  const html = dayKeys(d.items.filter(secPass)).filter((k) => !solo || k === sel).map((k) => {
    const all = d.items.filter((i) => (i.item_date || '') === k && secPass(i));
    const its = all.filter(itemMatches);
    if (!its.length) return '';
    const done = all.filter((i) => i.item_status !== 'Não auditado').length;
    const subtotal = all.reduce((s, i) => s + Number(i.billed_total_value || i.quantity * i.billed_unit_value || 0), 0);
    const st = dayState(k, all, d);
    const open = exp.has(k) || S.itemFilter !== 'all' || S.accSector.length > 0;
    const typeOf = (i) => i.product_type || 'Outros';
    const groups = PTYPES.filter((t) => its.some((i) => typeOf(i) === t));
    const byTime = (x, y) => (x.item_time || '').localeCompare(y.item_time || '') || x.id - y.id;
    const auditBtn = dayAuditBtn(k, all, !solo), chips = pendChips(d, k);
    if (solo) return `<div class="day-solo${st.retro ? ' has-retro' : ''}"><div class="day-solo-h"><div><h3>${esc(k ? dayLong(k) : 'Sem data de lançamento')}</h3><p>${plural(all.length, 'item', 'itens')} · ${money(subtotal)} · <span class="tag ${st.cls}">${esc(st.label)}</span>${all.length - done ? ` · ainda ${all.length - done === 1 ? 'falta 1 item' : `faltam ${all.length - done} itens`} ${S.accSector.length ? 'no filtro' : 'neste dia'}` : ''}</p></div>${auditBtn}</div>${chips}
      <div class="items">${groups.map((g) => typeBlock(k, g, sortItems(its.filter((i) => typeOf(i) === g), byTime), 'date')).join('')}</div></div>`;
    return `<div class="group day${open ? ' open' : ''}${st.retro ? ' has-retro' : ''}"><div class="day-h">
      <button class="group-h" data-day="${esc(k)}" aria-expanded="${open}">${ic('chevron').replace('<svg', '<svg class="chev"')}<div><b>${esc(dayName(k))}</b><br><small>${plural(all.length, 'item', 'itens')} · ${money(subtotal)}</small></div><span class="tag ${st.cls}">${esc(st.label)}</span><span class="mini"><small>${done}/${all.length}</small><span class="mini-track"><i style="width:${pct(done, all.length)}%"></i></span></span></button>
      ${auditBtn}</div>${chips}
      ${open ? `<div class="items">${groups.map((g) => typeBlock(k, g, sortItems(its.filter((i) => typeOf(i) === g), byTime), 'date')).join('')}</div>` : ''}</div>`;
  }).join('');
  return html || '<div class="empty">Nenhum item neste filtro.</div>';
}
const groupNames = (items) => [...new Set(items.map(secOf))];
/** 2.7.0: filtro de setor de uso (vários), vale para a lista, a coluna de dias e os totais exibidos. */
const secPass = (i) => !S.accSector?.length || S.accSector.includes(secOf(i));
const sortItems = (arr, std) => (S.itemOrder === 'alfa' ? [...arr].sort((x, y) => String(x.description || '').localeCompare(String(y.description || ''), 'pt-BR', { sensitivity: 'base' }) || x.id - y.id) : std ? [...arr].sort(std) : arr);
function itemMatches(i) {
  if (!secPass(i)) return false;
  const f = S.itemFilter;
  if (f === 'pending') return i.item_status === 'Não auditado';
  if (f === 'nc') return i.item_status === 'Auditado com NC';
  if (f === 'missing') return !!i.missing_in_last_pdf;
  return true;
}
/** Itens em árvore: Setor de uso › Grupo › Item. */
function renderGroups(d, exp) {
  if (!d.items.length) return `<div class="empty"><b>Esta conta ainda não tem itens</b>Atualize pelo PDF para trazer os itens.</div>`;
  const sectors = [...new Set(d.items.map(secOf))].sort((x, y) => (x === SEM_SETOR) - (y === SEM_SETOR) || x.localeCompare(y, 'pt-BR'));
  const html = sectors.map((sc) => {
    const all = d.items.filter((i) => secOf(i) === sc);
    const its = all.filter(itemMatches);
    if (!its.length) return '';
    const done = all.filter((i) => i.item_status !== 'Não auditado').length;
    const unsent = all.filter((i) => d.unsentByItem[i.id]).length;
    const subtotal = all.reduce((s, i) => s + Number(i.billed_total_value || i.quantity * i.billed_unit_value || 0), 0);
    const open = exp.has(sc) || S.itemFilter !== 'all' || S.accSector.length > 0;
    const typeOf = (i) => i.product_type || 'Outros';
    const groups = PTYPES.filter((t) => its.some((i) => typeOf(i) === t));
    const pend = all.filter((i) => i.item_status === 'Não auditado' && !i.nc_count).length, miss = all.filter((i) => i.missing_in_last_pdf).length;
    const audit = can('audit.items') && (pend || miss) ? `<button class="btn sm success wrap" data-act="audit-sector" data-scope="all" data-secs="${esc(JSON.stringify([sc]))}" ${miss ? `disabled title="Decida antes os ${miss} item(ns) fora do último PDF"` : ''}>${ic('check')}<span>Auditar ${sc === SEM_SETOR ? 'itens sem setor' : `setor ${esc(sc)}`}</span></button>` : '';
    return `<div class="group sector${open ? ' open' : ''}"><div class="sec-h"><button class="group-h" data-group="${esc(sc)}" aria-expanded="${open}">${ic('chevron').replace('<svg', '<svg class="chev"')}<div><b>${secTxt(sc)}</b><br><small>${all.length} itens · ${money(subtotal)}${unsent ? ` · <span style="color:var(--coral)">${unsent} com NC a encaminhar</span>` : ''}</small></div><span class="mini"><small>${done}/${all.length}</small><span class="mini-track"><i style="width:${pct(done, all.length)}%"></i></span></span></button>${audit}</div>
      ${open ? `<div class="items">${groups.map((g) => typeBlock(sc, g, sortItems(its.filter((i) => typeOf(i) === g)), 'sector')).join('')}</div>` : ''}</div>`;
  }).join('');
  return html || '<div class="empty">Nenhum item neste filtro.</div>';
}
/** 2.4: troca material ↔ medicamento nos itens de "Materiais e medicamentos" (a escolha fica guardada pelo código). */
function matMedBtn(i) {
  const g = String(i.group_name || '');
  if (!g.startsWith('MATERIAIS E MEDICAMENTOS / ') || !i.code) return '';
  const isMed = /\/ MEDICAMENTOS$/.test(g);
  return `<button class="btn sm ghost" data-act="matmed" data-id="${i.id}" data-type="${isMed ? 'Materiais' : 'Medicamentos'}" title="Corrige o tipo deste código em todas as contas">${isMed ? 'É material' : 'É medicamento'}</button>`;
}
function itemRow(i, view) {
  const st = i.item_status;
  const cls = i.missing_in_last_pdf ? 'post' : st === 'Auditado sem NC' ? 'ok' : st === 'Auditado com NC' ? 'nc' : '';
  const total = Number(i.billed_total_value || i.quantity * i.billed_unit_value || 0);
  const ref = Number(i.reference_unit_value || 0) * Number(i.quantity || 0);
  const canA = can('audit.items');
  const unsent = S.account?.unsentByItem?.[i.id] || [];
  let alert = '<span class="muted">—</span>';
  if (i.missing_in_last_pdf) alert = `<span class="flag">${ic('alert')}Fora do último PDF</span>`;
  else if (S.account && isRetro(i, S.account)) alert = `<span class="flag">${ic('alert')}Lançado após a auditoria</span>`;
  else if (unsent.length) alert = `<span class="flag red">${ic('alert')}NC a encaminhar</span>`;
  else if (st === 'Auditado sem NC') alert = `<span class="tag green">Auditado</span>`;
  else if (st === 'Não auditado') alert = `<span class="tag amber">Pendente</span>`;
  let actions = '';
  if (canA && i.missing_in_last_pdf) actions = `<button class="btn sm" data-act="missing-keep" data-id="${i.id}" title="O item continua na conta">Manter</button><button class="btn sm danger" data-act="missing-remove" data-id="${i.id}" title="Remove o item da conta">Remover</button>`;
  else if (st === 'Auditado com NC') actions = `<button class="btn sm danger" data-act="item-ncs" data-id="${i.id}">Ver NC${i.nc_count > 1 ? 's' : ''} (${i.nc_count})</button>${canA ? `<button class="btn sm" data-act="nc-new" data-id="${i.id}">Gerar outra NC</button>` : ''}`;
  else if (canA) actions = `${matMedBtn(i)}${st === 'Auditado sem NC' ? `<button class="btn sm ghost" data-act="mark" data-id="${i.id}" data-status="Não auditado" title="Volta o item para pendente">Reabrir</button>` : ''}<button class="btn sm" data-act="nc-new" data-id="${i.id}">Gerar NC</button>`;
  return `<div class="item item4 ${cls}"><span class="rail"></span>
    <div><div class="item-name">${view === 'date' && i.item_time ? `<span class="item-time">${esc(i.item_time)}</span>` : ''}${esc(i.description)}</div><div class="item-meta">${view === 'date' ? (i.usage_sector ? `<span>${esc(i.usage_sector)}</span>` : '') : i.item_date ? `<span>lançado ${dayShort(i.item_date)}${i.item_time ? ' ' + esc(i.item_time) : ''}</span>` : ''}<span>Cód. ${esc(i.code || '—')}</span><span>Qtd. ${numf(i.quantity)}</span><span>Unit. ${money(i.billed_unit_value)}</span><span>entrada ${fmtDT(i.created_at).slice(0, 10)}</span></div></div>
    <div class="item-alert">${alert}</div>
    <div class="item-val">${money(total)}${ref ? `<small>ref. ${money(ref)}</small>` : ''}</div>
    <div class="item-actions">${actions}</div></div>`;
}

// ---------------- Etapas 2 a 5 (NCs) ----------------
const PTYPES = ['Materiais', 'OPME', 'Medicamentos', 'Honorários', 'Diárias e Taxas', 'Pacotes', 'Exames', 'Nutrição Clínica', 'Outros'];
const SENDABLE = ['Encaminhada', 'Em tratamento', 'Devolvida'];
const STAGE_FILTER = {
  encaminhar: (n) => n.status === 'Aberta',
  correcao: (n) => SENDABLE.includes(n.status),
  validar: (n) => n.status === 'Aguardando reauditoria',
  concluidas: (n) => n.status === 'Resolvida' || n.status === 'Encerrada como glosa',
};
const STAGE_TEXT = {
  encaminhar: ['2. A encaminhar', 'NCs registradas que ainda não foram para os setores. Confira e encaminhe; o prazo do setor começa a contar no envio.'],
  correcao: ['3. Em correção', 'NCs com os setores. O setor corrige ou justifica e envia para validação. Com prazo vencido, a auditoria pode glosar.'],
  validar: ['4. A validar', 'O setor respondeu. Valide a correção, devolva para o setor corrigir de novo ou registre a glosa.'],
  concluidas: ['5. Concluídas', 'NCs solucionadas (validadas pela auditoria) ou glosadas (o setor não corrigiu).'],
};
const itemText = (n) => n.item_description || n.reference_item_name || (n.occurrence_type === 'registro' ? 'Registro no prontuário' : 'Cobrança ausente');
const catText = (n) => (n.professional_category === 'Outro' && n.professional_category_other ? `Outro: ${n.professional_category_other}` : n.professional_category || '');
const byWho = (n) => `${esc(n.professional || 'Não informado')}${catText(n) ? ` · ${esc(catText(n))}` : ''}`;
const canSend = (n) => SENDABLE.includes(n.status) && can('ncs.respond') && (can('view.all') || (S.user.sectors || []).includes(n.sector));

/** Filtros comuns das listas de NCs. */
function ncFilterBar(base, F, { scope, saved, extraSeg = '' }) {
  const uniq = (k) => [...new Set(base.map((n) => n[k]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  return `<div class="toolbar">
      <input class="input" id="fQ" placeholder="Paciente, atendimento, item ou descrição" aria-label="Buscar NC" value="${esc(F.q)}">
      ${selectHtml('fSector', 'Todos os setores', uniq('sector'), F.sector)}
      ${selectHtml('fReason', 'Todos os motivos', uniq('reason'), F.reason)}
      ${selectHtml('fProf', 'Todos os profissionais', uniq('professional'), F.professional)}
      ${can('view.all') ? selectHtml('fAud', 'Todos os auditores', uniq('created_by'), F.auditor) : ''}
      ${selectHtml('fSev', 'Todas as gravidades', SEVERITY, F.severity)}
      <select class="select" id="fType" aria-label="Tipo"><option value="">Todos os tipos</option><option value="cobranca_existente" ${F.type === 'cobranca_existente' ? 'selected' : ''}>Item da conta</option><option value="cobranca_ausente" ${F.type === 'cobranca_ausente' ? 'selected' : ''}>Cobrança ausente</option></select>
    </div>
    <div class="toolbar">${can('view.all') ? segHtml('fArea', [['', 'Assistência e Apoio'], ['Assistência', 'Assistência'], ['Apoio', 'Apoio']], F.area) : ''}${extraSeg}${segHtml('fDays', PERIOD_SEG, F.days)}<span class="spacer"></span><span class="muted" id="fCount"></span><button class="btn sm ghost" type="button" id="fClear">Limpar filtros</button>${scope ? savedFiltersHtml(scope, saved?.id) : ''}</div>`;
}
function ncFilterMatch(n, F) {
  const q = (F.q || '').toLocaleLowerCase('pt-BR'), s0 = sinceDays(F.days);
  if (q && ![n.attendance, n.patient, itemText(n), n.description, n.reason, n.sector, n.professional].join(' ').toLocaleLowerCase('pt-BR').includes(q)) return false;
  for (const [k, col] of [['sector', 'sector'], ['reason', 'reason'], ['professional', 'professional'], ['auditor', 'created_by'], ['severity', 'severity'], ['type', 'occurrence_type'], ['area', 'area']]) if (F[k] && n[col] !== F[k]) return false;
  if (s0 && n.created_at < s0) return false;
  return true;
}
function wireNcFilters(F, apply) {
  $('#fClear')?.addEventListener('click', () => {
    for (const k of Object.keys(F)) F[k] = '';
    $$('.toolbar select.select, .toolbar input.input').forEach((x) => { if (['fSector', 'fReason', 'fProf', 'fAud', 'fSev', 'fType', 'fQ'].includes(x.id)) x.value = ''; });
    $$('#fArea, #fDays, #fSub').forEach((g) => $$('button', g).forEach((x) => x.classList.toggle('on', (x.dataset.f ?? '') === '')));
    apply();
  });
  for (const [id, k] of [['fSector', 'sector'], ['fReason', 'reason'], ['fProf', 'professional'], ['fAud', 'auditor'], ['fType', 'type'], ['fSev', 'severity']]) $('#' + id)?.addEventListener('change', (e) => { F[k] = e.target.value; apply(); });
  $('#fQ').addEventListener('input', (e) => { F.q = e.target.value.trim(); apply(); });
  for (const [id, k] of [['fArea', 'area'], ['fDays', 'days'], ['fSub', 'sub']]) $('#' + id)?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; $$(`#${id} button`).forEach((x) => x.classList.toggle('on', x === b)); F[k] = b.dataset.f; apply(); });
}

async function flowNcPage(stage) {
  if (!STAGE_FILTER[stage]) return go('fluxo/auditar');
  const all = await api('/api/ncs');
  S.ncIndex = Object.fromEntries(all.map((n) => [n.id, n]));
  const base = all.filter(STAGE_FILTER[stage]);
  const scope = 'flow';
  const saved = S.activeFilter?.scope === scope ? S.filters.find((f) => f.id === S.activeFilter.id) : null;
  const F = { q: '', sector: '', reason: '', professional: '', auditor: '', severity: '', type: '', area: '', days: '', sub: '', ...(saved?.query || {}) };
  const subSeg = { correcao: [['', 'Todas'], ['vencido', 'Prazo vencido'], ['devolvida', 'Devolvidas']], concluidas: [['', 'Todas'], ['solucionada', 'Solucionadas'], ['glosada', 'Glosadas']] }[stage];
  const wf = can('ncs.workflow');
  $('#content').innerHTML = `
  ${flowBar(stage)}${flowGuide(stage)}
  <div class="page-head slim"><div><h2>${STAGE_TEXT[stage][0]}</h2></div>
    ${stage === 'encaminhar' && wf ? `<button class="btn primary" id="fwdSel" disabled>${ic('send')}Encaminhar selecionadas</button>` : ''}${stage === 'correcao' && can('ncs.respond') ? `<button class="btn primary" id="valSel" disabled>${ic('send')}Enviar selecionadas para validação</button>` : ''}${stage === 'correcao' && wf ? `<button class="btn wa" id="waSum">${ic('send')}Enviar resumo ao gestor</button>` : ''}</div>
  <section class="surface">${ncFilterBar(base, F, { scope, saved, extraSeg: subSeg ? segHtml('fSub', subSeg, F.sub) : '' })}<div id="ncWrap"></div></section>`;
  window.__flowFilter = () => ({ ...F });
  const sel = new Set();
  const apply = () => {
    const rows = base.filter((n) => ncFilterMatch(n, F) && (
      !F.sub || (F.sub === 'vencido' && n.deadline_state === 'vencido') || (F.sub === 'devolvida' && n.status === 'Devolvida')
      || (F.sub === 'solucionada' && n.status === 'Resolvida') || (F.sub === 'glosada' && n.status === 'Encerrada como glosa')));
    $('#fCount').textContent = `${rows.length} de ${base.length}`;
    $('#ncWrap').innerHTML = flowTable(stage, rows, sel) + (($('#fwdSel') || $('#valSel')) && rows.length ? `<div class="sel-bar"><span class="muted" id="selCount2"></span><button class="btn primary" id="selBottom" disabled></button></div>` : '');
    const upd = () => { const b = $('#fwdSel'); if (b) { b.disabled = !sel.size; b.innerHTML = `${ic('send')}Encaminhar selecionadas${sel.size ? ` (${sel.size})` : ''}`; } const v = $('#valSel'); if (v) { v.disabled = !sel.size; v.innerHTML = `${ic('send')}Enviar selecionadas para validação${sel.size ? ` (${sel.size})` : ''}`; }
      const bb = $('#selBottom'), top = $('#fwdSel') || $('#valSel');
      if (bb && top) { bb.innerHTML = top.innerHTML; bb.disabled = !sel.size; bb.onclick = () => top.click(); }
      const sb = $('.sel-bar'); if (sb) sb.hidden = !sel.size;
      const c2 = $('#selCount2'); if (c2) c2.textContent = sel.size ? plural(sel.size, 'NC selecionada', 'NCs selecionadas') : ''; };
    $$('[data-sel]').forEach((cb) => cb.addEventListener('change', () => { cb.checked ? sel.add(Number(cb.dataset.sel)) : sel.delete(Number(cb.dataset.sel)); upd(); }));
    $('#selAll')?.addEventListener('change', (e) => { $$('[data-sel]').forEach((cb) => { cb.checked = e.target.checked; e.target.checked ? sel.add(Number(cb.dataset.sel)) : sel.delete(Number(cb.dataset.sel)); }); upd(); });
    upd();
  };
  $('#waSum')?.addEventListener('click', () => waSummaryModal(base));
  $('#fwdSel')?.addEventListener('click', async () => {
    try { const r = await post('/api/ncs/forward-many', { ids: [...sel] }); toast(`${r.forwarded} NC(s) encaminhada(s) aos setores. O prazo começou a contar.`); render(); }
    catch (err) { toast(err.message, 'error'); }
  });
  $('#valSel')?.addEventListener('click', async (e) => {
    const ids = [...sel]; if (!ids.length) return;
    if (!(await confirmDialog('Enviar para validação', `Enviar ${plural(ids.length, 'NC', 'NCs')} para validação da auditoria? Vai com a descrição "Corrigido pelo setor".`, 'Enviar'))) return;
    e.currentTarget.disabled = true;
    try {
      const r = await post('/api/ncs/respond-many', { ids });
      toast(`${plural(r.sent, 'NC enviada', 'NCs enviadas')} para validação.${r.skipped.length ? ` ${plural(r.skipped.length, 'não foi enviada', 'não foram enviadas')}: ${[...new Set(r.skipped.map((x) => x.why))].join('; ')}.` : ''}`, r.skipped.length ? 'error' : undefined);
      render();
    } catch (err) { toast(err.message, 'error'); render(); }
  });
  wireNcFilters(F, apply);
  wireSavedFilters(scope);
  apply();
}

/** 1.8: excluir NC na própria linha. Administrador exclui direto; auditor solicita e o gestor autoriza. */
const canDeleteNc = () => can('audit.items') || can('ncs.delete') || can('users.manage');
const deleteNcLabel = () => (can('ncs.delete') ? 'Excluir NC' : 'Solicitar exclusão da NC');
const deleteNcButton = (n) => (!canDeleteNc() ? '' : n.pending_deletion ? '<span class="flag red" title="Aguardando autorização do gestor ou administrador">Exclusão solicitada</span>'
  : `<button class="btn sm danger icon-only" data-act="delete-record" data-kind="nc" data-id="${n.id}" title="${deleteNcLabel()}" aria-label="${deleteNcLabel()} #${n.id}">${ic('trash')}</button>`);
function flowTable(stage, rows, sel) {
  const wf = can('ncs.workflow'), gl = can('ncs.glosa');
  const bulk = (stage === 'encaminhar' && wf) || (stage === 'correcao' && can('ncs.respond'));
  const cols = bulk ? 8 : 7;
  const head = `${bulk ? '<th style="width:36px"><input type="checkbox" id="selAll" aria-label="Selecionar todas"></th>' : ''}<th>NC</th><th>Paciente</th><th>Item, motivo e quem gerou</th><th>Setor</th><th>${stage === 'concluidas' ? 'Desfecho' : stage === 'encaminhar' ? 'Registrada' : 'Prazo'}</th><th class="n">Valor</th><th class="n"></th>`;
  const act = (n) => {
    if (stage === 'correcao') return `${wf ? `<button class="btn sm wa" data-act="wa-nc" data-id="${n.id}" title="Avisar o responsável do setor">${ic('send')}WhatsApp</button>` : ''}${canSend(n) ? sendButton(n) : ''}${gl && n.deadline_state === 'vencido' ? `<button class="btn sm danger" data-act="row-glosa" data-id="${n.id}">Glosar</button>` : ''}`;
    if (stage === 'validar' && wf) return `<button class="btn sm success" data-act="row-validate" data-id="${n.id}">${ic('check')}Validar</button><button class="btn sm" data-act="row-return" data-id="${n.id}">${ic('back')}Devolver</button>${gl ? `<button class="btn sm danger" data-act="row-glosa" data-id="${n.id}">Glosar</button>` : ''}`;
    return '';
  };
  const actAll = (n) => act(n) + deleteNcButton(n);
  const resp = (n) => (stage === 'validar' && n.latest_response ? `<span class="sub" style="color:var(--ink)">“${esc(String(n.latest_response).slice(0, 140))}”${n.latest_attachment ? ` · <a href="/uploads/${encodeURIComponent(n.latest_attachment)}" target="_blank" rel="noopener">anexo</a>` : ''}</span>` : '');
  return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${rows.length ? rows.map((n) => `<tr class="click" tabindex="0" data-nc="${n.id}">
    ${bulk ? `<td>${stage === 'correcao' && !(canSend(n) && !n.needs_justification) ? '' : `<input type="checkbox" data-sel="${n.id}" ${sel.has(n.id) ? 'checked' : ''} aria-label="Selecionar NC ${n.id}">`}</td>` : ''}
    <td><b>#${n.id}</b>${n.severity ? `<span class="sub">gravidade ${esc(n.severity).toLowerCase()}</span>` : ''}</td>
    <td><span class="att-cell">${esc(n.attendance)}</span><span class="sub">${esc(n.patient)}</span></td>
    <td>${esc(itemText(n))}<span class="sub">${esc(n.reason)} · gerada por ${byWho(n)}</span>${resp(n)}</td>
    <td style="white-space:nowrap">${secTxt(n.sector)}<span class="sub">${esc(n.area || '')}</span></td>
    <td>${stage === 'concluidas' ? `${tag(n.status)}<span class="sub">${fmtDT(n.resolved_at || n.updated_at)}</span>` : stage === 'encaminhar' ? `${fmtDT(n.created_at)}<span class="sub">por ${esc(n.created_by || '')}</span>` : `${n.status === 'Devolvida' ? '<span class="tag amber" style="margin-bottom:4px">Devolvida</span> ' : ''}${deadlineCell(n)}`}</td>
    <td class="n money">${money(n.potential_value)}</td>
    <td class="n acts"><div class="row-acts">${actAll(n)}</div></td></tr>`).join('')
    : `<tr><td colspan="${cols}"><div class="empty"><b>Nenhuma NC nesta etapa</b>${stage === 'encaminhar' ? 'As NCs registradas na auditoria das contas aparecem aqui até serem encaminhadas.' : 'Ajuste os filtros para ver outras NCs.'}</div></td></tr>`}</tbody></table></div>`;
}

/** Ações da auditoria na própria linha: validar (com confirmação), devolver e glosar. */
function rowAction(kind, btn) {
  const id = Number(btn.dataset.id), tr = btn.closest('tr');
  if (kind === 'validate') {
    if (btn.dataset.confirm !== '1') {
      btn.dataset.confirm = '1'; btn.innerHTML = `${ic('check')}Confirmar validação`;
      clearTimeout(btn._t); btn._t = setTimeout(() => { if (btn.isConnected) { btn.dataset.confirm = ''; btn.innerHTML = `${ic('check')}Validar`; } }, 5000);
      return;
    }
    btn.disabled = true;
    return post('/api/ncs/reaudit', { nc_id: id, approved: true }).then(() => { toast(`NC #${id} validada: solucionada.`); render(); }).catch((e) => { btn.disabled = false; toast(e.message, 'error'); });
  }
  const openId = `ra-${id}`;
  const was = document.getElementById(openId);
  const same = was?.dataset.kind === kind;
  was?.remove();
  if (same) return;
  const txt = kind === 'return' ? ['Motivo da devolução *', 'O que ainda falta corrigir. O prazo do setor volta a correr com o saldo que restava.', 'Devolver ao setor', 'btn primary'] : ['Justificativa da glosa *', 'Glosa é a perda definitiva porque o setor não corrigiu. Fica registrada no histórico.', 'Confirmar glosa', 'btn danger solid'];
  tr.insertAdjacentHTML('afterend', `<tr class="act-row" id="${openId}" data-kind="${kind}"><td colspan="8"><div class="act-box"><div class="field"><label for="raT${id}">${txt[0]}</label><textarea id="raT${id}"></textarea><small>${txt[1]}</small></div><div class="row end"><button class="btn" data-act="row-cancel" data-id="${id}">Cancelar</button><button class="${txt[3]}" data-act="row-confirm" data-kind="${kind}" data-id="${id}">${txt[2]}</button></div></div></td></tr>`);
  $('#raT' + id).focus();
}
async function rowConfirm(kind, id, btn) {
  const note = $('#raT' + id).value.trim();
  if (!note) return toast(kind === 'return' ? 'Informe o motivo da devolução.' : 'Informe a justificativa da glosa.', 'error');
  btn.disabled = true;
  try {
    if (kind === 'return') { await post('/api/ncs/reaudit', { nc_id: id, approved: false, note }); toast(`NC #${id} devolvida ao setor.`); }
    else { await post('/api/ncs/glosa', { nc_id: id, note }); toast(`NC #${id} glosada.`); }
    render();
  } catch (e) { btn.disabled = false; toast(e.message, 'error'); }
}

// ---------------- Envio do setor para validação ----------------
const sendButton = (n) => `<button class="btn sm primary" data-act="send-validation" data-id="${n.id}" data-need="${n.needs_justification ? 1 : 0}" style="white-space:nowrap">${ic('send')}Enviar para validação</button>`;
function sendReset(btn) { btn.dataset.confirm = ''; btn.classList.remove('success'); btn.classList.add('primary'); btn.innerHTML = `${ic('send')}Enviar para validação`; }
/** Campo de justificativa com contador do mínimo de caracteres configurado. */
function justificationField(id, required) {
  const min = S.rule?.min ?? 50;
  return `<div class="field"><label for="${id}">Justificativa${required ? ` * (mínimo de ${min} caracteres)` : ' (opcional)'}</label><textarea id="${id}" data-min="${required ? min : 0}" placeholder="O que o setor corrigiu ou por que não há o que corrigir, e onde a auditoria pode conferir"></textarea><span class="counter" id="${id}C">${required ? `faltam ${min} caracteres` : ''}</span></div>`;
}
const BRIEF_MAX = 300;
const cleanLen = (v) => String(v || '').replace(/\s+/g, ' ').trim().length;
function wireCounter(id) {
  const t = $('#' + id), c = $('#' + id + 'C'), min = Number(t.dataset.min || 0), max = Number(t.dataset.max || 0);
  if (max) return t.addEventListener('input', () => { c.textContent = `${t.value.length} de ${max}`; });
  if (!min) return;
  t.addEventListener('input', () => { const n = cleanLen(t.value); c.textContent = n >= min ? `${n} caracteres` : `faltam ${min - n} caracteres`; c.className = 'counter ' + (n >= min ? 'ok' : 'short'); });
}
async function sendValidation(btn) {
  const id = Number(btn.dataset.id), tr = btn.closest('tr');
  const need = btn.dataset.need === '1';
  const open = document.getElementById('sv-' + id);
  if (open) return open.remove();
  tr.insertAdjacentHTML('afterend', `<tr class="send-row" id="sv-${id}"><td colspan="8"><div class="send-box">
    ${need ? `<div class="info">Esta NC está acima de ${ruleMoney()}: a justificativa é obrigatória. O anexo é opcional.</div>
    <div class="grid2">${justificationField('svT' + id, true)}<div class="field"><label for="svF${id}">Anexo (opcional: PDF, PNG ou JPG)</label><input id="svF${id}" type="file" accept=".pdf,.png,.jpg,.jpeg"></div></div>`
    : `<div class="field"><label for="svT${id}">Descrição breve (opcional)</label><textarea id="svT${id}" data-min="0" data-max="${BRIEF_MAX}" maxlength="${BRIEF_MAX}" rows="2" placeholder="O que foi corrigido e onde a auditoria pode conferir. Se deixar em branco, vai como “Corrigido pelo setor”."></textarea><span class="counter" id="svT${id}C">0 de ${BRIEF_MAX}</span></div>`}
    <div class="row end"><button class="btn" data-act="send-cancel" data-id="${id}">Cancelar</button><button class="btn primary" data-act="send-confirm" data-id="${id}">${ic('send')}Enviar para validação</button></div></div></td></tr>`);
  wireCounter('svT' + id);
  $('#svT' + id).focus();
}
async function sendConfirm(id, btn) {
  const t = $('#svT' + id), f = $('#svF' + id)?.files[0], min = Number(t.dataset.min || 0);
  if (cleanLen(t.value) < min) return toast(`A justificativa precisa de pelo menos ${min} caracteres.`, 'error');
  btn.disabled = true;
  try {
    const payload = { nc_id: id, response: t.value };
    if (f) { payload.attachment_base64 = await fileToBase64(f); payload.attachment_name = f.name; }
    await post('/api/ncs/respond', payload); toast(`NC #${id} enviada para validação da auditoria.`); await render();
  } catch (err) { btn.disabled = false; toast(err.message, 'error'); }
}

// ---------------- Setor: Minhas NCs ----------------
async function myNcsPage(tab) {
  const all = await api('/api/ncs');
  const T = { corrigir: ['Para corrigir', (n) => SENDABLE.includes(n.status)], enviadas: ['Enviadas', (n) => n.status === 'Aguardando reauditoria'], solucionadas: ['Concluídas', (n) => n.status === 'Resolvida' || n.status === 'Encerrada como glosa'] };
  if (!T[tab]) tab = 'corrigir';
  const base = all.filter(T[tab][1]);
  const F = { q: '', sector: '', reason: '', professional: '', severity: '', type: '', days: '' };
  const secs = (S.user.sectors || []).join(', ') || 'nenhum setor';
  const area = viewKind() === 'area';
  const head = { corrigir: area ? 'Em correção nas equipes' : 'A corrigir', enviadas: 'Em validação', solucionadas: 'Concluídas' }[tab];
  const lsKey = 'lumen.ncdate.' + (S.user.username || S.user.id || '');
  let by0 = 'launch'; try { by0 = localStorage.getItem(lsKey) === 'reg' ? 'reg' : 'launch'; } catch { /* sem armazenamento */ }
  const SELN = new Set();
  const R = (S.ncRail ||= { view: 'date', sel: '*', by: by0 });
  R.multi = area || (S.user.sectors || []).length > 1; if (!R.multi) R.view = 'date'; R.by = R.by || by0; R.sel = '*';
  $('#content').innerHTML = `
  ${flowBar(tab)}${flowGuide(tab)}
  <div class="page-head slim"><div><h2>${head}</h2><p>${area ? `Setores que você acompanha: ${esc(secs)}. Você acompanha e cobra; quem corrige é a equipe do setor.` : `NCs que a auditoria encaminhou para ${esc(secs)}.${S.rule ? ` Acima de ${ruleMoney()} a justificativa é obrigatória.` : ''}`}</p></div>
    ${area && tab === 'corrigir' ? `<button class="btn wa" id="waSum">${ic('send')}Cobrar no WhatsApp</button>` : ''}</div>
  <div class="nc-layout"><aside class="surface day-rail nc-rail" aria-label="Dias das NCs">${R.multi ? segHtml('ncView', [['date', 'Por data'], ['sector', 'Por setor']], R.view) : ''}${R.view === 'date' ? `<div class="seg-cap">Agrupar os dias por</div>${segHtml('ncDateBy', [['launch', 'Lançamento do item'], ['reg', 'Registro da NC']], R.by)}<p class="rail-legend" id="railLegend"></p>` : ''}<div id="ncRail"></div></aside>
  <section class="surface">${ncFilterBar(base, F, { scope: null })}<div id="ncWrap"></div></section></div>`;
  const drawRail = () => {
    $('#railLegend') && ($('#railLegend').textContent = R.by === 'launch' ? 'Os dias são a data de lançamento do item na conta.' : 'Os dias são a data em que a auditoria registrou a NC.');
    const keyOf = (n) => (R.view === 'sector' ? n.sector || '' : ncDayKey(n, R.by));
    const keys = [...new Set(all.map(keyOf))].sort((x, y) => R.view === 'sector' ? x.localeCompare(y) : (x === '') - (y === '') || y.localeCompare(x));
    const fixed = (n) => !SENDABLE.includes(n.status);
    const btn = (k, title, sub, st, cls) => `<button type="button" class="rd${R.sel === k ? ' on' : ''}" data-nsel="${esc(k)}" ${R.sel === k ? 'aria-current="true"' : ''}><span class="rd-dot ${cls}"></span><span class="rd-t"><b>${esc(title)}</b><small>${sub}</small><span class="rd-st ${cls}">${esc(st)}</span></span></button>`;
    const stat = (list) => { const f = list.filter(fixed).length; return f === list.length ? ['Tudo corrigido', 'ok'] : [`${f} de ${list.length} ${f === 1 ? 'corrigida' : 'corrigidas'}`, 'pend']; };
    const sumV = (list) => list.some((n) => n.potential_value == null) ? null : list.reduce((t, n) => t + Number(n.potential_value || 0), 0);
    $('#ncRail').innerHTML = btn('*', 'Todos os ' + (R.view === 'sector' ? 'setores' : 'dias'), `${plural(all.length, 'NC', 'NCs')} · ${money(sumV(all))}`, ...stat(all)) + keys.map((k) => {
      const list = all.filter((n) => keyOf(n) === k);
      return btn(k, R.view === 'sector' ? k || 'Sem setor' : k ? dayName(k).replace(/\/(\d{4})$/, '') : 'Sem data de lançamento', `${plural(list.length, 'NC', 'NCs')} · ${money(sumV(list))}`, ...stat(list));
    }).join('');
  };
  const apply = () => {
    drawRail();
    const keyOf = (n) => (R.view === 'sector' ? n.sector || '' : ncDayKey(n, R.by));
    const rows = base.filter((n) => ncFilterMatch(n, F) && (R.sel === '*' || keyOf(n) === R.sel));
    $('#fCount').textContent = `${rows.length} de ${base.length}`;
    const bulk = tab === 'corrigir' && rows.some(canSend);
    const okRows = rows.filter((n) => canSend(n) && !n.needs_justification);
    for (const id of [...SELN]) if (!rows.some((n) => n.id === id)) SELN.delete(id);
    $('#ncWrap').innerHTML = `<div class="table-wrap"><table><thead><tr>${bulk ? `<th style="width:34px"><input type="checkbox" id="selAll" aria-label="Selecionar todas as NCs que não exigem justificativa" ${okRows.length && okRows.every((n) => SELN.has(n.id)) ? 'checked' : ''}></th>` : ''}<th>NC</th><th>Paciente</th><th>O que corrigir</th><th>${tab === 'solucionadas' ? 'Desfecho' : 'Prazo'}</th><th class="n"></th></tr></thead><tbody>${rows.length ? rows.map((n) => `<tr class="click" tabindex="0" data-nc="${n.id}">
      ${bulk ? `<td>${canSend(n) ? `<input type="checkbox" data-sel="${n.id}" ${n.needs_justification ? `disabled title="Acima de ${esc(ruleMoney())}: precisa de justificativa, envie esta NC individualmente"` : ''} ${SELN.has(n.id) ? 'checked' : ''} aria-label="Selecionar NC ${n.id}">` : ''}</td>` : ''}
      <td><b>#${n.id}</b>${n.severity ? `<span class="sub">gravidade ${esc(n.severity).toLowerCase()}</span>` : ''}${n.status === 'Devolvida' ? '<span class="tag amber" style="margin-top:4px">Devolvida</span>' : ''}</td>
      <td><span class="att-cell">${esc(n.attendance)}</span><span class="sub">${esc(n.patient)}</span></td>
      <td>${esc(itemText(n))}<span class="sub">${esc(n.reason)}${n.record_location ? ` · local: ${esc(n.record_location)}` : ''} · gerada por ${byWho(n)}</span><span class="sub">${secTxt(n.sector, 'sm')}</span><span class="sub nc-meta">Qtd. NC ${numf(n.quantity)} · lançado ${ncLaunch(n)} · NC ${fmtDT(n.created_at)}${ncUnitValue(n) == null ? '' : ` · unit. ${money(ncUnitValue(n))}`}</span></td>
      <td>${tab === 'solucionadas' ? tag(n.status) : deadlineCell(n)}</td>
      <td class="n">${canSend(n) ? sendButton(n) : ''}</td></tr>`).join('') : `<tr><td colspan="6"><div class="empty"><b>${tab === 'corrigir' ? 'Nenhuma NC para corrigir' : 'Nada por aqui'}</b>${tab === 'corrigir' ? 'Quando a auditoria encaminhar uma NC para o seu setor, ela aparece aqui.' : ''}</div></td></tr>`}</tbody></table></div>${bulk ? `<div class="sel-bar"><span class="muted" id="selCount"></span><input class="input" id="selNote" maxlength="300" placeholder="Descrição breve (opcional, vale para todas)" style="max-width:320px"><button class="btn primary" id="selSend" disabled>${ic('send')}Enviar selecionadas</button></div>` : ''}`;
    const upd = () => { const n = SELN.size; const c = $('#selCount'), b = $('#selSend'); if (c) c.textContent = n ? `${plural(n, 'NC selecionada', 'NCs selecionadas')}` : 'Marque as NCs que já foram corrigidas'; if (b) b.disabled = !n; };
    upd();
    $('#selAll')?.addEventListener('change', (e) => { okRows.forEach((n) => (e.target.checked ? SELN.add(n.id) : SELN.delete(n.id))); $$('#ncWrap [data-sel]').forEach((x) => { if (!x.disabled) x.checked = e.target.checked; }); upd(); });
    $$('#ncWrap [data-sel]').forEach((x) => x.addEventListener('change', () => { x.checked ? SELN.add(Number(x.dataset.sel)) : SELN.delete(Number(x.dataset.sel)); const a = $('#selAll'); if (a) a.checked = okRows.length > 0 && okRows.every((n) => SELN.has(n.id)); upd(); }));
    $('#selSend')?.addEventListener('click', async (e) => {
      const ids = [...SELN]; if (!ids.length) return;
      if (!(await confirmDialog('Enviar para validação', `Enviar ${plural(ids.length, 'NC', 'NCs')} para validação da auditoria?`, 'Enviar'))) return;
      e.target.disabled = true;
      try {
        const r = await post('/api/ncs/respond-many', { ids, response: $('#selNote').value });
        SELN.clear(); toast(`${plural(r.sent, 'NC enviada', 'NCs enviadas')} para validação.${r.skipped.length ? ` ${plural(r.skipped.length, 'não foi enviada', 'não foram enviadas')} (${[...new Set(r.skipped.map((x) => x.why))].join('; ')}).` : ''}`, r.skipped.length ? 'error' : undefined);
        await render();
      } catch (err) { e.target.disabled = false; toast(err.message, 'error'); }
    });
  };
  $('#waSum')?.addEventListener('click', () => waSummaryModal(base));
  $('#ncView')?.addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (!b) return; R.view = b.dataset.f; R.sel = '*'; myNcsPage(tab); });
  $('#ncDateBy')?.addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (!b) return; R.by = b.dataset.f; R.sel = '*'; try { localStorage.setItem(lsKey, R.by); } catch { /* sem armazenamento */ } myNcsPage(tab); });
  $('#ncRail').addEventListener('click', (e) => { const b = e.target.closest('[data-nsel]'); if (!b) return; R.sel = b.dataset.nsel; apply(); });
  wireNcFilters(F, apply);
  apply();
}
/** 2.6.5: dia da NC na coluna de dias — lançamento do item (padrão) ou registro da NC pela auditoria (Brasília). */
const ncDayKey = (n, by) => (by === 'reg' ? (parseUtc(n.created_at) ? new Date(parseUtc(n.created_at).getTime() - 3 * 3600000).toISOString().slice(0, 10) : '') : n.item_date || '');

const sinceDays = (days) => { if (!days) return ''; const d0 = new Date(Date.now() - 3 * 3600000); d0.setUTCHours(0, 0, 0, 0); return new Date(d0.getTime() + 3 * 3600000 - (Number(days) - 1) * 86400000).toISOString().slice(0, 19).replace('T', ' '); };
function saveFilterModal(scope) {
  const query = { accounts: window.__accountsFilter, flow: window.__flowFilter }[scope]?.();
  if (!query) return;
  const desc = Object.entries(query).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${({ q: 'busca', status: 'situação', days: 'período (dias)', insurer: 'convênio', group: 'grupo', usage_sector: 'setor de uso', account_type: 'tipo de conta', sector: 'setor', reason: 'motivo', professional: 'profissional', type: 'tipo', deadline: 'prazo', auditor: 'auditor', severity: 'gravidade', area: 'área', sub: 'situação', modality: 'modalidade', stay: 'internação', from: 'de', to: 'até', date_field: 'data' })[k] || k}: ${v === 'missing' ? 'fora do último PDF' : v}`).join(' · ') || 'sem filtros (todos os registros)';
  modal('Salvar filtro', `<p class="muted" style="margin-bottom:14px">${esc(desc)}</p><form id="sfForm"><div class="field"><label for="sf1">Nome do filtro</label><input id="sf1" required maxlength="60" placeholder="${scope === 'accounts' ? 'Ex.: UNIMED internados' : 'Ex.: Farmácia'}"></div></form>`,
    { sub: 'O filtro aparece em "Meus filtros", no topo desta lista, e mostra sempre os dados atualizados.', foot: '<button class="btn" data-act="close">Cancelar</button><button class="btn primary" form="sfForm">Salvar filtro</button>' });
  $('#sfForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { const r = await post('/api/filters', { scope, name: $('#sf1').value, query }); closeModal(); await loadFilters(); S.activeFilter = { scope, id: r.id }; toast('Filtro salvo em "Meus filtros".'); render(); }
    catch (err) { toast(err.message, 'error'); }
  });
}

// ---------------- Indicadores (página única) ----------------
// ---------------- Indicadores dinâmicos (1.8) ----------------
const brToday = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const IND_DIMS = ['sector', 'reason', 'category', 'severity', 'ptype', 'auditor'];
const indPreset = (k) => {
  const t = brToday();
  if (k === 'mes') return { from: t.slice(0, 8) + '01', to: t };
  if (k === '30') return { from: new Date(Date.parse(t + 'T12:00:00Z') - 29 * 86400000).toISOString().slice(0, 10), to: t };
  return { from: '', to: '' };
};
const indPresetOf = (F) => ['mes', '30', 'tudo'].find((k) => { const p = indPreset(k); return p.from === F.from && p.to === F.to; }) || '';
const indQuery = (F) => { const q = new URLSearchParams(); for (const k of ['from', 'to', 'insurer', 'status', 'atype', ...IND_DIMS]) if (F[k]) q.set(k, F[k]); return q.toString(); };
async function indicatorsPage() {
  const F = (S.ind ||= { metric: 'value', ...indPreset('mes'), insurer: '', status: '', atype: '', sector: '', reason: '', category: '', severity: '', ptype: '', auditor: '' });
  const d = await api('/api/analytics?' + indQuery(F));
  const k = d.kpis, m = F.metric;
  const main = (r) => (m === 'value' ? money(r.value) : plural(r.qty, 'NC', 'NCs'));
  const side = (r) => (m === 'value' ? plural(r.qty, 'NC', 'NCs') : money(r.value));
  const chart = (key, wide) => {
    const dm = d.dims[key], rows = [...dm.rows].sort((a, b) => (key === 'ptype' ? 0 : Number(b[m]) - Number(a[m])));
    const max = Math.max(1, ...rows.map((r) => Number(r[m] || 0)));
    const total = rows.reduce((s, r) => s + Number(r[m] || 0), 0);
    return `<section class="surface ind-card${wide ? ' wide' : ''}"><div class="s-head"><div><h3>${esc(dm.label)}</h3><p>${dm.selected ? `Filtrando por <b>${esc(dm.selected)}</b>` : 'Clique em uma barra para filtrar'}</p></div>${dm.selected ? `<button class="btn sm ghost" data-ind-clear="${key}">Limpar</button>` : ''}</div>
      <div class="s-body">${key === 'ptype' && rows.length && total ? `<div class="pt-stack" aria-hidden="true">${rows.map((r) => `<i title="${esc(r.label)}" style="width:${(100 * Number(r[m] || 0)) / total}%;background:${(TYPE_LOOK[r.label] || ['#A5B3B5'])[0]}"></i>`).join('')}</div>` : ''}${rows.length ? `<div class="ibars${dm.selected ? ' has-sel' : ''}${key === 'ptype' ? ' typed' : ''}">${rows.map((r) => `<button type="button" class="ibar${dm.selected === r.label ? ' on' : ''}" data-ind-dim="${key}" data-ind-val="${esc(r.label)}" aria-pressed="${dm.selected === r.label}" title="${dm.selected === r.label ? 'Clique para tirar o filtro' : `Filtrar por ${esc(r.label)}`}">
        <span class="ib-l">${dm.selected === r.label ? ic('check') : key === 'ptype' ? `<em class="sw" style="background:${(TYPE_LOOK[r.label] || ['#A5B3B5'])[0]}"></em>` : ''}${esc(r.label)}</span>
        <span class="ib-t"><i style="width:${Math.max(1.5, (100 * Number(r[m] || 0)) / max)}%"></i></span>
        <span class="ib-v"><b>${main(r)}</b><small>${side(r)} · ${pct(Number(r[m] || 0), total)}%</small></span></button>`).join('')}</div>` : '<div class="empty">Nenhuma NC nos filtros escolhidos.</div>'}</div></section>`;
  };
  const chips = [];
  if (F.insurer) chips.push(['insurer', 'Convênio', F.insurer]);
  if (F.atype) chips.push(['atype', 'Auditores', { enfermeiros: 'Enfermeiros', medicos: 'Médicos', outros: 'Outros' }[F.atype] || F.atype]);
  if (F.status) chips.push(['status', 'Situação', d.statuses.find((x) => x.key === F.status)?.label || F.status]);
  for (const key of IND_DIMS) if (F[key]) chips.push([key, d.dims[key].label, F[key]]);
  const preset = indPresetOf(F);
  const periodText = F.from || F.to ? `${F.from ? fmtDay(F.from) : 'início'} a ${F.to ? fmtDay(F.to) : 'hoje'}` : 'todo o período';
  // 2.2: frase-resumo calculada dos dados e comparação com o período anterior.
  const pk = d.prev?.kpis;
  const cmp = (cur, old, goodWhenDown = true) => {
    if (!pk) return '';
    if (!old) return cur ? '<span class="cmp">sem NCs no período anterior</span>' : '';
    const dv = Math.round((100 * (cur - old)) / old);
    if (!dv) return '<span class="cmp">igual ao período anterior</span>';
    const good = goodWhenDown ? dv < 0 : dv > 0;
    return `<span class="cmp ${good ? 'good' : 'bad'}">${dv > 0 ? '+' : '−'}${Math.abs(dv)}% vs. período anterior</span>`;
  };
  const kv = (q, v) => (m === 'value' ? Number(v || 0) : Number(q || 0));
  const topBy = (rows, key) => [...rows].filter((r) => !/^Não informad/.test(r.label)).sort((a, b) => Number(b[key]) - Number(a[key]))[0];
  const tSec = topBy(d.dims.sector.rows, 'value'), tReason = topBy(d.dims.reason.rows, 'qty');
  const totV = d.dims.sector.rows.reduce((t, r) => t + Number(r.value || 0), 0);
  const story = k.qty ? `<section class="story">${ic('chart')}<p>${tSec && !F.sector ? `<b>${esc(tSec.label)} concentra ${pct(Number(tSec.value), totV)}% do valor em NCs</b> no período.` : `<b>${plural(k.qty, 'NC registrada', 'NCs registradas')}</b>, somando ${money(k.value)}.`} ${tReason ? `<span>${esc(tReason.label)} é o motivo mais frequente (${plural(Number(tReason.qty), 'NC', 'NCs')}).</span>` : ''}${pk ? ` <span>No período anterior foram ${plural(pk.qty, 'NC', 'NCs')}.</span>` : ''}</p>${tSec && !F.sector ? `<button type="button" class="btn on-dark sm" data-ind-dim="sector" data-ind-val="${esc(tSec.label)}">Ver só ${esc(tSec.label)}${ic('chevron')}</button>` : ''}</section>` : '';
  $('#content').innerHTML = `
  <div class="page-head"><div><h2>Indicadores</h2><p>NCs registradas em ${periodText}${d.scoped ? ` nos seus setores (${esc((d.sectors || []).join(', ') || 'nenhum')}), já encaminhadas` : ''}. Clique nas barras para cruzar as visões.</p></div>
    <div class="row"><div class="seg" id="indMetric" role="group" aria-label="Medida dos gráficos">${[['value', 'R$'], ['qty', 'Qtde']].map(([v, l]) => `<button type="button" data-v="${v}" class="${m === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    <button class="btn" id="indXls">${ic('download')}Exportar Excel</button></div></div>
  <section class="surface ind-filters">
    <div class="seg" id="indPreset">${[['mes', 'Mês atual'], ['30', 'Últimos 30 dias'], ['tudo', 'Tudo']].map(([v, l]) => `<button type="button" data-v="${v}" class="${preset === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    <label class="ind-date">De <input type="date" class="input" id="indFrom" value="${esc(F.from)}"></label>
    <label class="ind-date">até <input type="date" class="input" id="indTo" value="${esc(F.to)}"></label>
    <select class="select" id="indInsurer" aria-label="Convênio"><option value="">Todos os convênios</option>${d.insurers.map((x) => `<option ${x === F.insurer ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
    <select class="select" id="indStatus" aria-label="Situação da NC"><option value="">Todas as situações</option>${d.statuses.map((x) => `<option value="${x.key}" ${x.key === F.status ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select>
    <div class="ind-atype"><span>Auditor: mostrar NCs registradas por</span><div class="seg" id="indAtype" role="group" aria-label="Profissão do auditor">${[['', 'Todos'], ['enfermeiros', 'Enfermeiros'], ['medicos', 'Médicos'], ['outros', 'Outros']].map(([v, l]) => `<button type="button" data-v="${v}" class="${(F.atype || '') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
  </section>
  ${chips.length ? `<div class="ind-chips"><span>Filtros ativos:</span>${chips.map(([key, l, v]) => `<button type="button" class="chipx" data-ind-clear="${key}" title="Remover este filtro">${esc(l)}: <b>${esc(v)}</b>${ic('x')}</button>`).join('')}<button type="button" class="btn sm ghost" id="indClear">Limpar filtros</button></div>` : ''}
  ${story}
  <section class="surface"><div class="kpis">
    <div class="kpi"><div class="kpi-l">NCs nos filtros</div><div class="kpi-v">${m === 'value' ? `<span class="money">${money(k.value)}</span>` : k.qty}</div><div class="kpi-s">${m === 'value' ? plural(k.qty, 'NC', 'NCs') : money(k.value)}</div>${pk ? cmp(kv(k.qty, k.value), kv(pk.qty, pk.value)) : ''}</div>
    <div class="kpi${k.open_qty ? ' warn' : ''}"><div class="kpi-l">Em aberto</div><div class="kpi-v">${m === 'value' ? `<span class="money">${money(k.open_value)}</span>` : k.open_qty}</div><div class="kpi-s">${m === 'value' ? plural(k.open_qty, 'NC', 'NCs') : money(k.open_value)}${k.overdue ? ` · <b style="color:var(--coral)">${k.overdue} com prazo vencido</b>` : ''}</div>${pk ? cmp(kv(k.open_qty, k.open_value), kv(pk.open_qty, pk.open_value)) : ''}</div>
    <div class="kpi good"><div class="kpi-l">Solucionadas</div><div class="kpi-v">${m === 'value' ? `<span class="money">${money(k.solved_value)}</span>` : k.solved_qty}</div><div class="kpi-s">${m === 'value' ? plural(k.solved_qty, 'NC', 'NCs') : money(k.solved_value)}</div>${pk ? cmp(kv(k.solved_qty, k.solved_value), kv(pk.solved_qty, pk.solved_value), false) : ''}</div>
    <div class="kpi${k.glosa_qty ? ' bad' : ''}"><div class="kpi-l">Glosadas</div><div class="kpi-v">${m === 'value' ? `<span class="money">${money(k.glosa_value)}</span>` : k.glosa_qty}</div><div class="kpi-s">${m === 'value' ? plural(k.glosa_qty, 'NC', 'NCs') : money(k.glosa_value)}</div>${pk ? cmp(kv(k.glosa_qty, k.glosa_value), kv(pk.glosa_qty, pk.glosa_value)) : ''}</div>
  </div></section>
  <div class="ind-grid">${chart('sector', true)}${chart('auditor', true)}${chart('reason')}${chart('ptype')}${chart('category')}${chart('severity')}</div>
  <section class="surface"><div class="s-head"><div><h3>NCs nos filtros</h3><p>${d.rows.length < d.rows_total ? `Mostrando as ${d.rows.length} mais recentes de ${d.rows_total}. O Excel traz todas.` : plural(d.rows_total, 'NC', 'NCs')}</p></div></div>
    <div class="table-wrap"><table><thead><tr><th>NC</th><th>Atendimento</th><th>Setor responsável</th><th>Motivo e item</th><th>Quem gerou</th><th>Gravidade</th><th>Tipo</th><th>Situação</th><th class="n">Valor</th></tr></thead><tbody>${d.rows.length ? d.rows.map((n) => `<tr class="click" tabindex="0" data-nc="${n.id}"><td><b>#${n.id}</b><span class="sub">${fmtDT(n.created_at)}</span></td><td><span class="att-cell">${esc(n.attendance)}</span><span class="sub">${esc(n.insurer || '')}</span></td><td>${secTxt(n.sector)}</td><td>${esc(n.reason)}<span class="sub">${esc(n.item_description || '')}</span></td><td>${esc(catText(n) || 'Não informada')}<span class="sub">${esc(n.professional || '')}</span></td><td>${esc(n.severity || '—')}</td><td>${esc(n.product_type)}</td><td>${tag(n.status)}</td><td class="n money">${money(n.potential_value)}</td></tr>`).join('') : '<tr><td colspan="9"><div class="empty"><b>Nenhuma NC nos filtros escolhidos</b>Mude o período ou limpe os filtros.</div></td></tr>'}</tbody></table></div></section>
  <div class="note">O período considera a data em que a NC foi registrada. Valor da NC não é valor recebido.</div>`;
  const again = () => indicatorsPage().catch((e) => toast(e.message, 'error'));
  $('#indMetric').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { F.metric = b.dataset.v; again(); } });
  $('#indPreset').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { Object.assign(F, indPreset(b.dataset.v)); again(); } });
  $('#indFrom').addEventListener('change', (e) => { F.from = e.target.value; again(); });
  $('#indTo').addEventListener('change', (e) => { F.to = e.target.value; again(); });
  $('#indInsurer').addEventListener('change', (e) => { F.insurer = e.target.value; again(); });
  $('#indStatus').addEventListener('change', (e) => { F.status = e.target.value; again(); });
  $('#indAtype').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { F.atype = b.dataset.v; again(); } });
  $$('#content [data-ind-dim]').forEach((b) => b.addEventListener('click', () => { const key = b.dataset.indDim, v = b.dataset.indVal; F[key] = F[key] === v ? '' : v; again(); }));
  $$('#content [data-ind-clear]').forEach((b) => b.addEventListener('click', () => { F[b.dataset.indClear] = ''; again(); }));
  $('#indClear')?.addEventListener('click', () => { for (const key of ['insurer', 'status', 'atype', ...IND_DIMS]) F[key] = ''; again(); });
  $('#indXls').addEventListener('click', async () => {
    const b = $('#indXls'); b.disabled = true;
    try {
      const r = await api('/api/analytics/export?' + indQuery(F));
      const bin = atob(r.base64), arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([arr], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a'); a.href = url; a.download = r.filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast(`Excel gerado com ${plural(r.rows, 'NC', 'NCs')}.`);
    } catch (e) { toast(e.message, 'error'); } finally { b.disabled = false; }
  });
}

// ---------------- Configurações ----------------
async function settingsPage() {
  const [s, meta] = await Promise.all([api('/api/settings'), api('/api/meta')]);
  const days = String(s.workdays || '').split(',').map(Number);
  $('#content').innerHTML = `
  <div class="page-head"><div><h2>Configurações</h2><p>Calendário e prazos (horário de Brasília). O prazo do setor conta horas corridas sem sábado, domingo e feriado; as demais etapas, horas úteis do expediente.</p></div></div>
  <div class="cols">
  <section class="surface"><div class="s-head"><div><h3>Prazos e segurança</h3><p>O prazo do setor começa no encaminhamento e pausa quando o setor responde.</p></div>${s.schedule_configured === '1' ? '<span class="tag green">Configurado</span>' : '<span class="tag amber">Pendente</span>'}</div>
    <form class="s-body" id="setForm">
      <div class="grid2">
        <div class="field"><label for="sla">Prazo do setor (horas)</label><input id="sla" type="number" min="1" max="240" name="sla_hours" value="${esc(s.sla_hours)}"></div>
        <div class="field"><label for="val">Prazo de validação da auditoria (horas úteis)</label><input id="val" type="number" min="1" max="120" name="validation_hours" value="${esc(s.validation_hours)}"></div>
        <div class="field full"><label>Dias de funcionamento</label><div class="row">${[['Seg', 1], ['Ter', 2], ['Qua', 3], ['Qui', 4], ['Sex', 5], ['Sáb', 6], ['Dom', 7]].map(([n, v]) => `<label class="check" style="padding:7px 12px;border:1px solid var(--line);border-radius:9px"><input type="checkbox" name="workdays" value="${v}" ${days.includes(v) ? 'checked' : ''}>${n}</label>`).join('')}</div></div>
        <div class="field"><label for="ws">Início do expediente</label><input id="ws" type="time" name="work_start" value="${esc(s.work_start)}" required></div>
        <div class="field"><label for="we">Fim do expediente</label><input id="we" type="time" name="work_end" value="${esc(s.work_end)}" required></div>
        <div class="field"><label for="idle">Encerrar sessão após (minutos sem uso)</label><input id="idle" type="number" min="5" max="720" name="session_idle_minutes" value="${esc(s.session_idle_minutes || 60)}"></div>
        <div class="field"><label for="tdays">Dias na lixeira antes da exclusão definitiva</label><input id="tdays" type="number" min="1" max="365" name="trash_days" value="${esc(s.trash_days || 30)}"></div>
        <div class="field full"><div class="sec-sep"></div><div class="sec-title">Regra da justificativa do setor</div><small class="muted">NCs com valor acima do limite exigem justificativa do setor ao enviar para validação. O anexo é sempre opcional e a auditoria valida sem observação obrigatória. Vale na hora para as NCs ainda não concluídas.</small></div>
        <div class="field"><label for="jval">Valor que exige justificativa (R$)</label><input id="jval" type="number" min="0" step="0.01" name="justification_value" value="${esc(Number(s.justification_value ?? 150).toFixed(2))}"></div>
        <div class="field"><label for="jmin">Mínimo de caracteres da justificativa</label><input id="jmin" type="number" min="0" max="1000" step="1" name="justification_min_chars" value="${esc(s.justification_min_chars ?? 50)}"></div>
        <div class="field full"><div class="sec-sep"></div><div class="sec-title">Números de convênio (Educação continuada)</div><small class="muted">Aparecem no quadro "No nosso hospital" das leituras. Deixe em branco o que não quiser mostrar.</small></div>
        <div class="field"><label for="cg1">Glosa inicial de convênios (%)</label><input id="cg1" name="conv_glosa_inicial" inputmode="decimal" value="${esc(String(s.conv_glosa_inicial || '').replace('.', ','))}" placeholder="Ex.: 12,5"></div>
        <div class="field"><label for="cg2">Glosa final de convênios (%)</label><input id="cg2" name="conv_glosa_final" inputmode="decimal" value="${esc(String(s.conv_glosa_final || '').replace('.', ','))}" placeholder="Ex.: 1,8"></div>
        <div class="field"><label for="cg3">Prazo médio de recebimento (dias)</label><input id="cg3" name="conv_prazo_recebimento" inputmode="numeric" value="${esc(s.conv_prazo_recebimento || '')}" placeholder="Ex.: 62"></div>
        <div class="field"><label for="cg4">Período de referência</label><input id="cg4" name="conv_periodo" maxlength="40" value="${esc(s.conv_periodo || '')}" placeholder="Ex.: 3º trimestre de 2026"></div>
      </div>
      <div class="row" style="margin-top:18px"><button class="btn primary">Salvar configurações</button></div>
    </form></section>
  <div>
    ${await holidaysPanel()}
    <section class="surface"><div class="s-head"><div><h3>Cadastro de referência</h3><p>Itens com valor de referência usados na comparação.</p></div></div><div class="s-body"><button class="btn" data-act="ref-search">${ic('search')}Pesquisar itens de referência</button></div></section>
    <section class="surface"><div class="s-head"><div><h3>Sistema</h3><p>Versão e atualizações aplicadas ao banco.</p></div></div><div class="s-body">
      <dl class="dl"><dt>Versão</dt><dd>${esc(meta.version)}</dd><dt>Último backup</dt><dd>${esc(meta.last_backup || '—')}<br><small class="muted">Pasta data/backups (últimos 30 automáticos)</small></dd></dl>
      <ul class="timeline" style="margin-top:14px">${meta.migrations.map((m) => `<li><span class="dot"></span><div><b>${m.id}. ${esc(m.name)}</b><small>${fmtDT(m.applied_at)}</small></div></li>`).join('')}</ul>
    </div></section>
  </div></div>`;
  holidaysBind(() => settingsPage());
  for (const ev of ['input', 'change']) $('#setForm').addEventListener(ev, () => { S.pageDirty = true; });
  $('#setForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      await api('/api/settings', { method: 'PUT', body: JSON.stringify({ sla_hours: f.get('sla_hours'), validation_hours: f.get('validation_hours'), workdays: f.getAll('workdays').join(','), work_start: f.get('work_start'), work_end: f.get('work_end'), session_idle_minutes: f.get('session_idle_minutes'), trash_days: f.get('trash_days'), justification_value: f.get('justification_value'), justification_min_chars: f.get('justification_min_chars'), conv_glosa_inicial: f.get('conv_glosa_inicial'), conv_glosa_final: f.get('conv_glosa_final'), conv_prazo_recebimento: f.get('conv_prazo_recebimento'), conv_periodo: f.get('conv_periodo') }) });
      S.pageDirty = false; await loadRule(); toast('Configurações salvas.'); settingsPage();
    } catch (err) { toast(err.message, 'error'); }
  });
}

// ---------------- Diálogos ----------------
function modal(title, body, { wide = false, sub = '', foot = '' } = {}) {
  $('#modalRoot').innerHTML = `<div class="backdrop" data-close-bg><div class="dialog${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="dTitle"><div class="d-head"><div><h3 id="dTitle">${title}</h3>${sub ? `<p>${sub}</p>` : ''}</div><button class="icon-btn" data-act="close" aria-label="Fechar">${ic('x')}</button></div><div class="d-body">${body}</div>${foot ? `<div class="d-foot">${foot}</div>` : ''}</div></div>`;
  S.dirty = false;
  const dlg = $('#modalRoot .dialog');
  const mark = (e) => { if (!e.target.closest('[data-noguard]') && e.target.matches('input,textarea,select')) S.dirty = true; };
  dlg.addEventListener('input', mark); dlg.addEventListener('change', mark);
  setTimeout(() => $('#modalRoot input:not([type=hidden]):not([disabled]),#modalRoot select,#modalRoot textarea')?.focus(), 30);
}
function closeModal() { S.dirty = false; $('#modalRoot').innerHTML = ''; }
// ---------------- Proteção contra sair sem salvar ----------------
const hasForm = () => !!$('#modalRoot .dialog input:not([type=hidden]):not([disabled]), #modalRoot .dialog textarea, #modalRoot .dialog select');
const inlineDirty = () => $$('tr.send-row textarea, tr.act-row textarea').some((t) => t.value.trim()) || $$('tr.send-row input[type=file]').some((f) => f.files.length);
const hasUnsaved = () => (S.dirty && !!$('#modalRoot .dialog')) || inlineDirty() || !!S.pageDirty;
function guardDialog() {
  return new Promise((resolve) => {
    const root = document.createElement('div');
    root.innerHTML = `<div class="backdrop guard"><div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="gTitle"><div class="d-head"><div><h3 id="gTitle">Sair sem salvar?</h3><p>Você preencheu dados que ainda não foram salvos.</p></div></div><div class="d-foot"><button class="btn" data-g="stay">Continuar editando</button><button class="btn danger" data-g="leave">Sair sem salvar</button><button class="btn primary" data-g="save">Salvar</button></div></div></div>`;
    document.body.appendChild(root);
    root.querySelector('[data-g="stay"]').focus();
    const done = (v) => { root.remove(); document.removeEventListener('keydown', key, true); resolve(v); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); done('stay'); } };
    document.addEventListener('keydown', key, true);
    root.addEventListener('click', (e) => { const b = e.target.closest('[data-g]'); if (b) done(b.dataset.g); });
  });
}
/** Aciona o "Salvar" da tela aberta (com as validações normais; na NC, salva sem encaminhar). */
function saveOpen() {
  const inl = $('tr.send-row [data-act="send-confirm"], tr.act-row [data-act="row-confirm"]');
  if (inl && inlineDirty()) return inl.click();
  if (S.pageDirty && $('#setForm')) return $('#setForm').requestSubmit();
  const b = $('#modalRoot button[form][value="save"]') || $('#modalRoot .d-foot button.primary[form]') || $('#modalRoot .d-foot .btn.primary') || $('#modalRoot .dialog .btn.primary');
  if (b) b.click();
}
/** true = pode sair. Pergunta só quando há dados digitados. */
async function leaveOk() {
  if (!hasUnsaved()) return true;
  const c = await guardDialog();
  if (c === 'leave') { S.dirty = false; S.pageDirty = false; $$('tr.send-row, tr.act-row').forEach((r) => r.remove()); return true; }
  if (c === 'save') saveOpen();
  return false;
}
async function requestClose() { if (await leaveOk()) closeModal(); }
window.addEventListener('beforeunload', (e) => { if (hasUnsaved()) { e.preventDefault(); e.returnValue = ''; } });
function confirmDialog(title, text, okLabel = 'Confirmar', danger = false) {
  return new Promise((resolve) => {
    modal(title, `<p style="white-space:pre-line">${esc(text)}</p>`, { foot: `<button class="btn" id="cNo">Cancelar</button><button class="btn ${danger ? 'danger solid' : 'primary'}" id="cOk">${esc(okLabel)}</button>` });
    $('#cNo').onclick = () => { closeModal(); resolve(false); };
    $('#cOk').onclick = () => { closeModal(); resolve(true); };
  });
}
function toast(msg, type = 'ok', action) {
  const el = document.createElement('div');
  el.className = 'toast' + (type === 'error' ? ' error' : '');
  el.innerHTML = `${ic(type === 'error' ? 'alert' : 'check')}<span>${esc(msg)}</span>`;
  if (action) { const b = document.createElement('button'); b.className = 't-act'; b.textContent = action.label; b.onclick = () => { action.run(); el.remove(); }; el.appendChild(b); }
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), action ? action.ms || 8000 : 4500);
}
/** Atualiza a tela atual sem perder filtros: na lista de itens recarrega só a lista. */
async function refreshView() {
  if (S.route.split('/')[0] === 'items' && S.reloadList) { await S.reloadList(); refreshQueues(); return; }
  await render();
}
async function loadLists() { if (!S.lists) S.lists = await api('/api/lists'); return S.lists; }
const opts = (arr, sel = '') => arr.map((x) => `<option ${x === sel ? 'selected' : ''}>${esc(x)}</option>`).join('');

function newAccountModal() {
  modal('Cadastro manual de conta', `<form id="naForm"><div class="grid2">
    <div class="field"><label for="na1">Número do atendimento (Registro) *</label><input id="na1" name="attendance" required inputmode="numeric"></div>
    <div class="field"><label for="na2">Paciente *</label><input id="na2" name="patient" required></div>
    <div class="field"><label for="na3">Convênio</label><input id="na3" name="insurer"></div>
    ${modalityChoice()}
    <div class="field"><label for="na4">Tipo de conta</label><select id="na4" name="account_type"><option value="">Selecione</option>${opts(['Cirurgias e procedimentos', 'Internação em UTI', 'Internação em apartamento', 'Internação em enfermaria', 'Internação', 'Pronto atendimento'])}</select></div>
    <div class="field"><label for="na5">Data de entrada</label><input id="na5" type="date" name="admission_date"></div>
    <div class="field"><label for="na6">Data de alta</label><input id="na6" type="date" name="discharge_date"></div>
  </div><div id="naMsg"></div></form>`, { sub: 'Se o atendimento já existir, o sistema oferece abrir a conta existente.', foot: '<button class="btn" data-act="close">Cancelar</button><button class="btn primary" form="naForm">Salvar conta</button>' });
  $('#naForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    try {
      const r = await post('/api/accounts', d);
      toast('Conta cadastrada.'); openAccount(r.attendance);
    } catch (err) {
      if (err.status === 409 && err.data?.in_trash) {
        $('#naMsg').innerHTML = trashNotice(err.data.trash_account_id, err.data.existing_attendance);
      } else if (err.status === 409 && err.data?.existing_attendance) {
        $('#naMsg').innerHTML = `<div class="info warn" style="margin:16px 0 0;display:flex;align-items:center;justify-content:space-between;gap:12px"><span>${esc(err.message)} Para atualizar a conta, abra a conta existente.</span><button type="button" class="btn sm primary" data-open="${esc(err.data.existing_attendance)}">Abrir conta ${esc(err.data.existing_attendance)}</button></div>`;
      } else toast(err.message, 'error');
    }
  });
}

function trashNotice(id, att) {
  return `<div class="info warn" style="margin:16px 0 0;display:flex;align-items:center;justify-content:space-between;gap:12px"><span>O atendimento ${esc(att)} está na lixeira, com todas as análises. ${can('accounts.delete') ? 'Restaure a conta para continuar a auditoria.' : 'Peça a um administrador para restaurá-la.'}</span>${can('accounts.delete') ? `<button type="button" class="btn sm primary" data-act="trash-restore" data-id="${id}" data-att="${esc(att)}">Restaurar conta</button>` : ''}</div>`;
}

/** 2.7.0: várias contas de uma vez. Cada PDF/CSV é analisado e, se não houver nada a decidir, importado; o resto vai para o resumo. */
async function importQueue(files) {
  const bad = files.filter((f) => !/\.(pdf|csv|txt)$/i.test(f.name));
  $('#impOut').innerHTML = `<div class="info">${plural(files.length, 'arquivo', 'arquivos')} na fila.${bad.length ? ` ${plural(bad.length, 'planilha Excel fica de fora', 'planilhas Excel ficam de fora')} (importe uma a uma).` : ''} Contas novas precisam da modalidade; contas já existentes são atualizadas.</div>
    <form id="qForm">${modalityChoice('qModality')}</form><div class="row" style="margin-top:12px"><button class="btn primary" id="qGo">Importar a fila</button></div><div id="qLog" style="margin-top:14px"></div>`;
  $('#impGo').disabled = true;
  $('#qGo').onclick = async () => {
    const modality = $('input[name=qModality]:checked')?.value;
    if (!modality) return toast('Escolha a modalidade para as contas novas: Conta aberta ou Pacote.', 'error');
    $('#qGo').disabled = true;
    const res = { novas: [], atualizadas: [], atencao: [], erro: [] };
    const line = (txt) => { $('#qLog').innerHTML = `<div class="info">${esc(txt)}</div>`; };
    let i = 0;
    for (const f of files) {
      i++; line(`Processando ${i} de ${files.length}: ${f.name}`);
      if (!/\.(pdf|csv|txt)$/i.test(f.name)) { res.atencao.push([f.name, 'planilha Excel: importe individualmente']); continue; }
      try {
        const b64 = await fileToBase64(f);
        const p = await post('/api/import/pdf/preview', { file_base64: b64 });
        const cn = p.catalog_new || { sectors: [], groups: [] };
        if (p.mode === 'trash') { res.atencao.push([f.name, `conta ${p.metadata.attendance} está na lixeira`]); continue; }
        if (p.mode === 'update' && p.patient_mismatch) { res.atencao.push([f.name, `atendimento ${p.metadata.attendance}: o nome do paciente é diferente da conta existente`]); continue; }
        if (p.mode === 'create' && p.format !== 'csv') { const ext = p.preview.reduce((t, x) => t + pdfLineTotal(x), 0); if (Math.abs(ext - (Number(p.metadata.total_billed) || 0)) >= 0.02) { res.atencao.push([f.name, `atendimento ${p.metadata.attendance}: a soma dos itens não confere com o total do PDF`]); continue; } }
        if ((cn.sectors || []).length || (cn.groups || []).length) { res.atencao.push([f.name, `atendimento ${p.metadata.attendance}: traz setores/grupos novos para classificar`]); continue; }
        const r = await post('/api/import/pdf/confirm', { file_base64: b64, modality, types: p.types.map((t) => t.type) });
        (p.mode === 'update' ? res.atualizadas : res.novas).push([f.name, `${r.attendance} · ${plural(r.items_imported, 'item', 'itens')}`]);
      } catch (e) { res.erro.push([f.name, e.message]); }
    }
    const blk = (t, list, cls) => list.length ? `<div class="info ${cls}"><b>${t}: ${list.length}</b><ul style="margin:6px 0 0 18px">${list.map(([a, b]) => `<li>${esc(a)} — ${esc(b)}</li>`).join('')}</ul></div>` : '';
    $('#qLog').innerHTML = `${blk('Contas novas', res.novas, 'ok')}${blk('Contas atualizadas', res.atualizadas, 'ok')}${blk('Precisam de atenção (não foram importadas)', res.atencao, 'warn')}${blk('Com erro', res.erro, 'bad')}<div class="row end" style="margin-top:12px"><button class="btn primary" data-act="close">Fechar</button></div>`;
    render();
  };
}
function importModal() {
  modal('Importar ou atualizar conta', `<div class="info">PDF da conta (SPData): depois da análise, você marca <b>quais tipos de item</b> importar (Materiais, OPME, Medicamentos, Honorários, Diárias e Taxas, Pacotes, Exames). Se o Registro já existe, a conta é <b>atualizada</b> e só os itens novos entram, sem perder o que já foi auditado. Planilha Excel: você confere o mapeamento das colunas; reimportar não duplica itens.</div>
    <div class="field"><label for="impFile">Arquivo da conta (PDF, CSV, XLS ou XLSX)</label><input id="impFile" type="file" multiple accept=".pdf,.csv,.txt,.xls,.xlsx,application/pdf,text/csv"><small>Para várias contas de uma vez, selecione vários PDFs ou CSVs: eles entram em fila e, no fim, você vê o resumo.</small></div>
    <div class="row" style="margin-top:14px"><button class="btn primary" id="impGo">${ic('search')}Analisar arquivo</button></div><div id="impOut" style="margin-top:18px"></div>`, { wide: true, sub: 'Nada é gravado antes da sua confirmação.' });
  $('#impGo').onclick = async () => {
    const files = [...$('#impFile').files];
    const file = files[0];
    if (!file) return toast('Selecione um arquivo PDF ou Excel.', 'error');
    if (files.length > 1) return importQueue(files);
    $('#impGo').disabled = true;
    try {
      const b64 = await fileToBase64(file);
      if (/\.(pdf|csv|txt)$/i.test(file.name)) renderPdfPreview(await post('/api/import/pdf/preview', { file_base64: b64 }), b64);
      else renderExcelPreview(await post('/api/import/preview', { file_base64: b64 }), b64);
    } catch (e) { toast(e.message, 'error'); } finally { $('#impGo') && ($('#impGo').disabled = false); }
  };
}
/** 1.8: conferência por tipo de produto. Nada vem marcado; só o que for marcado entra na conta. */
const pdfLineTotal = (x) => Number(x.line_total) || Number(x.quantity || 0) * Number(x.billed_unit_value || 0);
function typePickerHtml(p, picked) {
  return `<div class="tp-head"><div><b>O que importar desta conta</b><small>Marque os tipos de item que entram na auditoria. O que ficar desmarcado não é importado.</small></div>
      <div class="row"><button type="button" class="btn sm" data-tp="all">Marcar todos</button><button type="button" class="btn sm" data-tp="none">Limpar</button></div></div>
    <div class="tp-list">${p.types.map((t) => `<div class="tp ${picked.has(t.type) ? 'on' : ''}">
      <label class="tp-main"><input type="checkbox" data-type="${esc(t.type)}" ${picked.has(t.type) ? 'checked' : ''}>
        <span class="tp-name"><b>${esc(t.type)}</b><small>${t.groups.map(esc).join(' · ')}</small></span>
        <span class="tp-n">${plural(t.items, 'item', 'itens')}</span><span class="tp-v money">${money(t.value)}</span></label>
      <details class="tp-items"><summary>Ver itens</summary><div class="table-wrap"><table><thead><tr><th>Setor de uso</th><th>Código</th><th>Descrição</th><th class="n">Qtd.</th><th class="n">Total</th></tr></thead><tbody>${p.preview.filter((x) => x.type === t.type).map((x) => `<tr><td>${esc(x.usage_sector || '—')}</td><td>${esc(x.code)}</td><td>${esc(x.description)}</td><td class="n">${numf(x.quantity)}</td><td class="n money">${money(pdfLineTotal(x))}</td></tr>`).join('')}</tbody></table></div></details></div>`).join('')}</div>`;
}
function wireTypePicker(p, picked, onChange) {
  const sync = () => { $$('#impOut .tp').forEach((el) => el.classList.toggle('on', el.querySelector('input[data-type]').checked)); onChange(); };
  $$('#impOut input[data-type]').forEach((c) => c.addEventListener('change', () => { if (c.checked) picked.add(c.dataset.type); else picked.delete(c.dataset.type); sync(); }));
  $$('#impOut [data-tp]').forEach((b) => b.addEventListener('click', () => {
    const all = b.dataset.tp === 'all';
    picked.clear(); if (all) p.types.forEach((t) => picked.add(t.type));
    $$('#impOut input[data-type]').forEach((c) => { c.checked = all; });
    sync();
  }));
}
/** 2.1: dias com lançamentos novos na reimportação (retroativo = dia já auditado). */
function daysNewHtml(fresh, p) {
  if (!fresh.length) return p.dates_backfill ? `<div class="info">Os ${p.dates_backfill} itens que já estavam na conta vão receber a data do lançamento.</div>` : '';
  const audited = new Map((p.days_new || []).map((x) => [x.day, x]));
  const by = {};
  for (const it of fresh) { const k = it.item_date || ''; (by[k] ||= { k, n: 0, v: 0 }); by[k].n++; by[k].v += pdfLineTotal(it); }
  const rows = Object.values(by).sort((x, y) => (x.k === '') - (y.k === '') || y.k.localeCompare(x.k));
  const retro = rows.filter((r) => audited.get(r.k)?.retro);
  return `<div class="days-new"><b>${plural(rows.length, 'dia com lançamentos novos', 'dias com lançamentos novos')}:</b> ${rows.map((r) => `<span class="dn${audited.get(r.k)?.retro ? ' retro' : ''}">${dayShort(r.k)} · ${plural(r.n, 'item', 'itens')}${audited.get(r.k)?.retro ? ' · retroativo' : ''}</span>`).join('')}
    ${retro.length ? `<p class="muted" style="margin-top:6px">${retro.map((r) => dayShort(r.k)).join(', ')} já ${retro.length === 1 ? 'tinha sido auditado' : 'tinham sido auditados'}: os itens novos ficam destacados como "lançados depois da auditoria".</p>` : ''}${p.dates_backfill ? `<p class="muted" style="margin-top:6px">Os ${p.dates_backfill} itens que já estavam na conta vão receber a data do lançamento.</p>` : ''}</div>`;
}
/** 1.9: conferência por bloco, modelo reconhecido e padronização feita na própria importação. */
const blockLabel = (c) => { const g = String(c.group || '').split(' / ').pop().split(/\s+CNPJ/i)[0].replace(/\s+NATUS LUMINE.*$/i, '').trim(); return `${g.charAt(0) + g.slice(1).toLowerCase()}${c.sector ? ` · ${c.sector}` : ''}`; };
/** 2.4: avisos do leitor (CSV sem total, subtotais ignorados) e separação automática de materiais e medicamentos. */
function notesHtml(p) {
  const n = [...(p.notes || [])];
  if (p.matmed_split) n.push(`${plural(p.matmed_split, 'item de "Materiais e medicamentos" foi separado', 'itens de "Materiais e medicamentos" foram separados')} automaticamente entre materiais e medicamentos. Se algum ficar no tipo errado, corrija na conta (botão "É medicamento" / "É material"): o sistema guarda a escolha pelo código.`);
  const hint = (p.hints || []).map((x) => `<div class="muted" style="font-size:12.5px;margin-top:4px">${esc(x)}</div>`).join('');
  return (n.length ? `<div class="info">${n.map((x) => `<div>${esc(x)}</div>`).join('')}</div>` : '') + hint;
}
function checksHtml(p) {
  const cs = (p.checks || []).filter((c) => c.ok !== null && c.key !== 'total');
  if (!cs.length) return '';
  const bad = cs.filter((c) => !c.ok);
  return bad.length ? `<div class="info warn"><b>${plural(bad.length, 'bloco não confere', 'blocos não conferem')} com o subtotal impresso no PDF:</b><ul class="chk-list">${bad.map((c) => `<li>${esc(blockLabel(c))}: itens somam ${money(c.sum)}, o PDF mostra ${money(c.expected)}</li>`).join('')}</ul></div>`
    : `<details class="chk"><summary>${ic('check')}Conferência por bloco: os ${cs.length} blocos do PDF batem com os subtotais impressos</summary><div class="table-wrap"><table><thead><tr><th>Bloco do PDF</th><th class="n">Itens</th><th class="n">Soma lida</th><th class="n">Subtotal no PDF</th></tr></thead><tbody>${cs.map((c) => `<tr><td>${esc(blockLabel(c))}</td><td class="n">${c.items}</td><td class="n money">${money(c.sum)}</td><td class="n money">${money(c.expected)}</td></tr>`).join('')}</tbody></table></div></details>`;
}
function catalogBoxHtml(p) {
  const c = p.catalog_new; if (!c || (!c.sectors.length && !c.groups.length) || !can('settings.manage')) return '';
  const E = (p._edits ||= { sectors: {}, groups: {} });
  return `<div class="cat-box"><div class="cat-h"><div><b>${ic('tag')}Novos neste PDF: ${[c.sectors.length ? plural(c.sectors.length, 'setor de uso', 'setores de uso') : '', c.groups.length ? plural(c.groups.length, 'grupo', 'grupos') : ''].filter(Boolean).join(' e ')}</b><small>Padronize agora ou deixe para depois em Administração › Setores de uso e grupos. Nada impede a importação.</small></div></div>
    ${c.sectors.length ? `<datalist id="stdList">${c.standards.map((x) => `<option value="${esc(x)}">`).join('')}</datalist><div class="cat-rows">${c.sectors.map((x) => `<label class="cat-row"><span><b>${esc(x.raw)}</b><small>setor de uso no PDF · ${plural(x.items, 'item', 'itens')}</small></span><span class="arrow">→</span><input class="input" list="stdList" data-cat-sector="${esc(x.raw)}" value="${esc(E.sectors[x.raw] ?? x.standard)}" aria-label="Nome padrão para ${esc(x.raw)}"></label>`).join('')}</div>` : ''}
    ${c.groups.length ? `<div class="cat-rows">${c.groups.map((x) => `<label class="cat-row"><span><b>${esc(x.name)}</b><small>grupo no PDF · ${plural(x.items, 'item', 'itens')}</small></span><span class="arrow">→</span><select class="select" data-cat-group="${esc(x.name)}">${PTYPES.map((t) => `<option ${(E.groups[x.name] ?? x.type) === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}</div>` : ''}
    <label class="cat-all"><input type="checkbox" id="catAll" ${p._confirmAll ? 'checked' : ''}> Confirmar estes nomes e tipos agora (o que você não alterar fica como está)</label></div>`;
}
function catalogPayload(p) {
  const c = p.catalog_new, E = p._edits || { sectors: {}, groups: {} }, out = { sectors: {}, groups: {} };
  if (!c) return out;
  for (const x of c.sectors) if (p._confirmAll || (E.sectors[x.raw] != null && E.sectors[x.raw].trim() && E.sectors[x.raw].trim() !== x.standard)) out.sectors[x.raw] = (E.sectors[x.raw] ?? x.standard).trim() || x.standard;
  for (const x of c.groups) if (p._confirmAll || (E.groups[x.name] != null && E.groups[x.name] !== x.type)) out.groups[x.name] = E.groups[x.name] ?? x.type;
  return out;
}
/** Recalcula os tipos depois de mudar o tipo de um grupo na tela. */
function retypeImport(p) {
  const E = p._edits || { groups: {} };
  for (const list of [p.preview, p.new_items || []]) for (const it of list) if (E.groups[it.group]) it.type = E.groups[it.group];
  const by = {};
  for (const it of p.preview) { const o = by[it.type] || (by[it.type] = { type: it.type, items: 0, value: 0, groups: [] }); o.items++; o.value += pdfLineTotal(it); if (!o.groups.includes(it.group)) o.groups.push(it.group); }
  p.types = PTYPES.filter((t) => by[t]).map((t) => ({ ...by[t], selected: (p.prev_types || []).includes(t) }));
  if (p._picked) for (const t of [...p._picked]) if (!by[t]) p._picked.delete(t);
}
function wireCatalogBox(p, b64) {
  $$('#impOut [data-cat-sector]').forEach((i) => i.addEventListener('input', () => { p._edits.sectors[i.dataset.catSector] = i.value; }));
  $$('#impOut [data-cat-group]').forEach((sl) => sl.addEventListener('change', () => {
    p._edits.groups[sl.dataset.catGroup] = sl.value; p._modality = $('input[name=pdfModality]:checked')?.value || $('input[name=updModality]:checked')?.value || p._modality;
    retypeImport(p); (p.mode === 'update' ? renderPdfUpdate : renderPdfPreview)(p, b64);
  }));
  $('#catAll')?.addEventListener('change', (e) => { p._confirmAll = e.target.checked; });
  if (p._modality) { const r = $(`input[name=pdfModality][value="${p._modality}"], input[name=updModality][value="${p._modality}"]`); if (r) r.checked = true; }
}
const pickedList = (p, picked) => p.types.filter((t) => picked.has(t.type)).map((t) => t.type);
function renderPdfPreview(p, b64) {
  if (p.mode === 'trash') { $('#impOut').innerHTML = trashNotice(p.trash_account_id, p.metadata.attendance); return; }
  if (p.mode === 'update') return renderPdfUpdate(p, b64);
  const extracted = p.preview.reduce((s, x) => s + pdfLineTotal(x), 0), declared = Number(p.metadata.total_billed) || 0;
  const ok = Math.abs(extracted - declared) < 0.02;
  const picked = (p._picked ||= new Set());
  $('#impOut').innerHTML = `
    <div class="info ok">Conta nova: ${p.format === 'csv' ? `${p.items_count} itens identificados no CSV.` : `${p.text_pages} página(s) e ${p.items_count} itens identificados no PDF.`}${p.model ? ` Modelo reconhecido: ${esc(p.model)}.` : ''}</div>${notesHtml(p)}
    <div class="facts"><div><small>Atendimento (Registro)</small><b>${esc(p.metadata.attendance)}</b></div><div><small>Guia</small><b>${esc(p.metadata.guide_number || '—')}</b></div><div><small>Paciente</small><b title="${esc(p.metadata.patient)}">${esc(p.metadata.patient)}</b></div><div><small>Convênio</small><b>${esc(p.metadata.insurer || '—')}</b></div></div>
    <div class="info ${ok ? 'ok' : 'warn'}">${p.format === 'csv' ? `Total dos itens do CSV: ${money(declared)} (o CSV não traz o total da conta para conferir).` : ok ? `Soma dos itens confere com o total do PDF: ${money(declared)}.` : `Divergência de ${money(Math.abs(extracted - declared))} entre a soma dos itens (${money(extracted)}) e o total do PDF (${money(declared)}). Revise antes de importar.`}</div>
    ${checksHtml(p)}${catalogBoxHtml(p)}
    ${typePickerHtml(p, picked)}
    <div class="tp-foot"><form id="pdfMod">${modalityChoice('pdfModality')}</form>
      <div class="tp-sum"><span id="tpSum"></span><button class="btn primary" id="pdfOk" disabled>Importar selecionados</button></div></div>`;
  const refresh = () => {
    const sel = p.types.filter((t) => picked.has(t.type)), n = sel.reduce((s, t) => s + t.items, 0), v = sel.reduce((s, t) => s + t.value, 0);
    $('#tpSum').innerHTML = sel.length ? `<b>${plural(n, 'item', 'itens')}</b> · ${money(v)} · ${sel.length} de ${p.types.length} tipos${sel.length < p.types.length ? ' (importação parcial)' : ''}` : 'Nenhum tipo marcado';
    $('#pdfOk').disabled = !ok || !sel.length;
  };
  wireTypePicker(p, picked, refresh); refresh(); wireCatalogBox(p, b64);
  $('#pdfOk').onclick = async () => {
    const modality = $('input[name=pdfModality]:checked')?.value;
    if (!modality) return toast('Escolha a modalidade da conta: Conta aberta ou Pacote.', 'error');
    try { const r = await post('/api/import/pdf/confirm', { file_base64: b64, modality, types: pickedList(p, picked), catalog: catalogPayload(p) }); toast(`Conta ${r.attendance} importada (${modality}) com ${r.items_imported} itens${r.partial ? ' · importação parcial' : ''}.`); closeModal(); openAccount(r.attendance); }
    catch (e) { toast(e.message, 'error'); }
  };
}
function renderPdfUpdate(p, b64) {
  const lineTotal = pdfLineTotal;
  const extracted = p.preview.reduce((s, x) => s + lineTotal(x), 0), declared = Number(p.metadata.total_billed) || 0;
  const ok = Math.abs(extracted - declared) < 0.02;
  const ex = p.existing, nMiss = p.missing_items.length;
  const picked = (p._picked ||= new Set(p.types.filter((t) => t.selected).map((t) => t.type)));
  const tbl = (rows, cols) => `<div class="table-wrap"><table><thead><tr><th>Tipo</th><th>Setor de uso</th><th>Código</th><th>Descrição</th><th class="n">Qtd.</th><th class="n">Total</th>${cols || ''}</tr></thead><tbody>${rows.map((x) => `<tr><td>${esc(x.type || x.group || x.group_name || '')}</td><td>${esc(x.usage_sector || '—')}</td><td>${esc(x.code)}</td><td>${esc(x.description)}</td><td class="n">${numf(x.quantity)}</td><td class="n money">${money(x.billed_total_value ?? lineTotal(x))}</td>${x.item_status ? `<td>${tag(x.item_status)}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
  $('#impOut').innerHTML = `
    ${notesHtml(p)}<div class="info">${p.model ? `Modelo reconhecido: ${esc(p.model)}. ` : ''}O atendimento <b>${esc(ex.attendance)}</b> já existe. Esta importação <b>atualiza a conta</b>: só os itens novos dos tipos marcados entram, e o que já foi auditado continua como está.</div>
    ${p.patient_mismatch ? `<div class="info bad">Atenção: o paciente do PDF (${esc(p.metadata.patient)}) é diferente do paciente da conta (${esc(ex.patient)}). Confira se é o PDF certo.</div>` : ''}
    <div class="facts"><div><small>Paciente</small><b title="${esc(ex.patient)}">${esc(ex.patient)}</b></div><div><small>Última atualização</small><b>${ex.last_import_at ? fmtDT(ex.last_import_at) : '—'}</b></div><div><small>Itens na conta</small><b>${ex.items}</b></div><div><small>Alta no PDF</small><b>${fmtDay(p.metadata.discharge_date) || '—'}</b></div></div>
    <div class="info ${ok ? 'ok' : 'warn'}">${p.format === 'csv' ? `Total dos itens do CSV: ${money(declared)}.` : ok ? 'A soma dos itens do PDF confere com o total do PDF.' : `Divergência de ${money(Math.abs(extracted - declared))} entre a soma dos itens (${money(extracted)}) e o total do PDF (${money(declared)}). Revise antes de atualizar.`}</div>
    ${checksHtml(p)}${catalogBoxHtml(p)}
    ${typePickerHtml(p, picked)}
    <div id="updOut"></div>
    ${nMiss ? `<details class="pdf-group" open><summary><span>Itens da conta que não vieram neste PDF · ${nMiss}</span><span class="muted">nada será apagado</span></summary>${tbl(p.missing_items, '<th>Situação</th>')}</details>` : ''}
    ${!ex.modality ? `<div class="info warn" style="margin-top:16px">Esta conta ainda não tem modalidade definida.</div>${modalityChoice('updModality')}` : ''}
    <div class="row end" style="margin-top:18px"><button class="btn primary" id="pdfUpd"></button></div>`;
  const refresh = () => {
    const fresh = p.new_items.filter((x) => picked.has(x.type)), nNew = fresh.length, newValue = fresh.reduce((s, x) => s + lineTotal(x), 0);
    const left = p.new_items.length - nNew;
    $('#updOut').innerHTML = `<div class="kpis surface" style="margin:16px 0">
      <div class="kpi${nNew ? ' good' : ''}"><div class="kpi-l">Itens novos a importar</div><div class="kpi-v">${nNew}</div><div class="kpi-s">${money(newValue)} · entram como pendentes</div></div>
      <div class="kpi"><div class="kpi-l">Ficam de fora</div><div class="kpi-v">${left}</div><div class="kpi-s">itens novos de tipos desmarcados</div></div>
      <div class="kpi${nMiss ? ' warn' : ''}"><div class="kpi-l">Fora deste PDF</div><div class="kpi-v">${nMiss}</div><div class="kpi-s">ficam sinalizados para você decidir</div></div>
      <div class="kpi"><div class="kpi-l">Total do PDF</div><div class="kpi-v money" style="font-size:20px">${money(declared)}</div><div class="kpi-s">na conta hoje: ${money(ex.total_billed)}</div></div></div>
      ${daysNewHtml(fresh, p)}
      ${nNew ? `<details class="pdf-group" open><summary><span>Itens novos · ${nNew}</span><span class="money">${money(newValue)}</span></summary>${tbl(fresh)}</details>` : ''}`;
    const b = $('#pdfUpd');
    b.disabled = !(ok && picked.size && (nNew || nMiss || !ex.modality));
    b.textContent = !picked.size ? 'Marque pelo menos um tipo' : nNew || nMiss ? `Atualizar conta ${ex.attendance}` : 'Nenhuma novidade nos tipos marcados';
  };
  wireTypePicker(p, picked, refresh); refresh(); wireCatalogBox(p, b64);
  $('#pdfUpd').onclick = async () => {
    try {
      const r = await post('/api/import/pdf/confirm', { file_base64: b64, modality: $('input[name=updModality]:checked')?.value, types: pickedList(p, picked), catalog: catalogPayload(p) });
      toast(`Conta ${r.attendance} atualizada: ${r.new_items} item(ns) novo(s)${r.retro_days?.length ? ` (retroativo em ${r.retro_days.map(dayShort).join(', ')})` : ''}${r.missing ? `, ${r.missing} fora do PDF para decidir` : ''}.`);
      closeModal(); S.itemFilter = r.missing ? 'missing' : r.new_items ? 'pending' : 'all';
      if (S.route === 'conta/' + r.attendance) render(); else openAccount(r.attendance);
    } catch (e) { toast(e.message, 'error'); }
  };
}
function renderExcelPreview(p, b64) {
  const fields = [['attendance', 'Número do atendimento *'], ['patient', 'Paciente *'], ['insurer', 'Convênio'], ['account_type', 'Tipo de conta'], ['admission_date', 'Data de entrada'], ['discharge_date', 'Data de alta'], ['group', 'Grupo'], ['code', 'Código do item'], ['description', 'Descrição do item'], ['quantity', 'Quantidade'], ['billed_unit_value', 'Valor unitário faturado'], ['reference_unit_value', 'Valor unitário de referência']];
  const cols = p.headers.slice(0, 8);
  $('#impOut').innerHTML = `<div class="info ok">${p.row_count} linha(s) de dados. Confira qual coluna corresponde a cada campo.</div>
    <div class="mapping">${fields.map(([k, l]) => `<div class="field"><label>${l}</label><select data-map="${k}"><option value="">Não usar</option>${p.headers.map((h) => `<option value="${esc(h)}" ${p.mapping[k] === h ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></div>`).join('')}</div>
    <h4 style="margin:20px 0 8px">Primeiras linhas</h4><div class="table-wrap" style="border:1px solid var(--line);border-radius:10px"><table><thead><tr>${cols.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${p.preview.slice(0, 5).map((r) => `<tr>${cols.map((h) => `<td>${esc(r[h] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <div style="margin-top:16px">${modalityChoice('xlsModality')}<small class="muted">Vale para as contas novas desta planilha. Contas que já existem mantêm a modalidade delas.</small></div>
    <div class="row end" style="margin-top:18px"><button class="btn primary" id="xlsOk">Importar planilha</button></div>`;
  $('#xlsOk').onclick = async () => {
    const mapping = Object.fromEntries($$('[data-map]').map((s) => [s.dataset.map, s.value]));
    const modality = $('input[name=xlsModality]:checked')?.value;
    if (!modality) return toast('Escolha a modalidade das contas novas: Conta aberta ou Pacote.', 'error');
    if (!mapping.attendance || !mapping.patient) return toast('Indique as colunas de atendimento e paciente.', 'error');
    try {
      const r = await post('/api/import/confirm', { file_base64: b64, mapping, modality });
      closeModal();
      toast(`Importação concluída: ${r.accounts_imported} conta(s) nova(s), ${r.items_imported} item(ns)${r.duplicates_skipped ? `, ${r.duplicates_skipped} já existentes ignorados` : ''}.`);
      go('fluxo/auditar');
    } catch (e) { toast(e.message, 'error'); }
  };
}

// 2.6.5: dados do item da conta e da NC (visão assistencial: card com 8 campos).
const ncLaunch = (n) => (n.item_date ? `${n.item_date.split('-').reverse().join('/')}${n.item_time ? ' ' + n.item_time : ''}` : '—');
const ncUnitValue = (n) => (n.potential_value != null && Number(n.quantity) > 0 ? Number(n.potential_value || 0) / Number(n.quantity) : null);
const sectorSide = () => ['setor', 'area'].includes(viewKind());
function ncFacts(n) {
  const att = can('view.all') ? `<a href="#/conta/${encodeURIComponent(n.attendance)}">${esc(n.attendance)}</a>` : esc(n.attendance);
  if (!sectorSide()) return `<div class="facts"><div><small>Atendimento</small><b>${att}</b></div><div><small>Situação</small>${tag(n.status)}</div><div><small>Prazo</small>${deadlineCell(n)}</div><div><small>Valor</small><b class="money">${money(n.potential_value)}</b></div></div>`;
  const uv = ncUnitValue(n);
  return `<div class="facts facts8"><div><small>Atendimento</small><b>${att}</b></div><div><small>Situação</small>${tag(n.status)}</div>
    <div><small>Quantidade NC</small><b>${numf(n.quantity)}</b>${n.item_quantity ? `<span class="sub">de ${numf(n.item_quantity)} do item</span>` : ''}</div>
    <div><small>Data NC</small><b>${fmtDT(n.created_at)}</b></div>
    <div><small>Lançamento do item</small><b>${ncLaunch(n)}</b></div><div><small>Prazo</small>${deadlineCell(n)}</div>
    <div><small>Valor unit.</small><b class="money">${uv == null ? '—' : money(uv)}</b></div><div><small>Valor total</small><b class="money">${money(n.potential_value)}</b></div></div>
`;
}

async function ncModal(itemOrId) {
  const it = typeof itemOrId === 'object' ? itemOrId : S.account.items.find((i) => i.id === itemOrId);
  const itemId = it.id, accountId = it.account_id || S.account.account.id;
  const L = await loadLists();
  const q = Number(it?.quantity || 1);
  const unit = Number(it?.billed_unit_value) > 0 ? Number(it.billed_unit_value) : (q > 0 ? Number(it?.billed_total_value || 0) / q : 0);
  modal('Gerar não conformidade', `<div class="facts"><div style="grid-column:1/-1"><small>Item</small><b>${esc(it?.description)}</b></div><div><small>Quantidade</small><b>${numf(q)}</b></div><div><small>Valor faturado</small><b class="money">${money(it?.billed_total_value)}</b></div><div><small>Referência</small><b class="money">${money((it?.reference_unit_value || 0) * q)}</b></div><div><small>Setor de uso</small><b>${esc(it?.usage_sector || '—')}</b></div></div>
  <form id="ncForm"><div class="grid2">${ncFieldsHtml(L, { sectorGuess: it.usage_sector })}
    <div class="field full nc-qty-box"><div class="grid2">
      <div class="field"><label for="n4">Quantidade da NC *</label><input id="n4" name="quantity" type="number" min="0.01" max="${q}" step="0.01" value="${q}" required><small class="muted">O item tem ${numf(q)}. Informe só a quantidade com problema.</small></div>
      <div class="field"><label for="n5">Valor da NC (R$)</label><input id="n5" name="billed_value" type="number" min="0" step="0.01" value="${(unit * q).toFixed(2)}"><small class="muted" id="n5h">Valor unitário ${money(unit)} × ${numf(q)} = ${money(unit * q)}</small></div>
      <input id="n6" name="reference_value" type="hidden" value="${((it?.reference_unit_value || 0) * q).toFixed(2)}"></div></div>
  </div></form>`, { wide: true, sub: 'Salve para encaminhar depois (etapa 2) ou já encaminhe ao setor: o prazo começa no encaminhamento.', foot: ncFoot('ncForm', 'Salvar') });
  wireProfessional('n3');
  $('#n4').addEventListener('input', () => {
    const nq = Math.min(q, Math.max(0, Number($('#n4').value || 0)));
    $('#n5').value = (Math.round(unit * nq * 100) / 100).toFixed(2); $('#n6').value = ((it?.reference_unit_value || 0) * nq).toFixed(2);
    $('#n5h').textContent = `Valor unitário ${money(unit)} × ${numf(nq)} = ${money(unit * nq)}`;
  });
  $('#ncForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const goFwd = e.submitter?.value === 'forward';
    const d = await readNcForm(e.target);
    Object.assign(d, { account_id: accountId, account_item_id: itemId, occurrence_type: 'cobranca_existente', potential_value: Math.max(Number(d.billed_value || 0), Number(d.reference_value || 0)) });
    try {
      const r = await post('/api/ncs', d);
      let msg = `NC #${r.id} salva em "A encaminhar".`;
      if (goFwd) { try { await post('/api/ncs/forward', { nc_id: r.id }); msg = `NC #${r.id} encaminhada a ${d.sector}. O prazo começou a contar.`; } catch (err) { msg = `NC #${r.id} salva, mas não foi encaminhada: ${err.message}`; } }
      closeModal(); await render(); toast(msg);
    } catch (err) { toast(err.message, 'error'); }
  });
}

/** Item não cobrado: o item entra na conta e a NC de cobrança ausente é criada junto. */
async function missingModal() {
  const L = await loadLists();
  const a = S.account.account;
  modal('Lançar item não cobrado', `<form id="mForm">
    <div class="sec-title">Item que deveria estar na conta</div>
    <div class="grid2">
      <div class="field"><label for="m2">Pesquisar no cadastro de referência</label><input id="m2" placeholder="Código ou descrição" autocomplete="off"></div>
      <div class="field"><label for="m3">Item de referência</label><select id="m3"><option value="">Digite ao lado para pesquisar</option></select></div>
      <div class="field full"><label for="m4">Descrição do item *</label><input id="m4" name="item_description" required></div>
      <div class="field"><label for="m1">Grupo</label><select id="m1" name="item_group">${opts(L.groups || [], 'Materiais')}</select></div>
      <div class="field"><label for="m10">Data do lançamento *</label><input id="m10" name="item_date" type="date" required value="${new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10)}"></div>
      <div class="field"><label for="m9">Setor de uso *</label><input id="m9" name="item_usage_sector" list="mSecList" required placeholder="Onde foi usado ou realizado"><datalist id="mSecList">${(L.sector || []).map((x) => `<option value="${esc(x)}">`).join('')}</datalist></div>
      <div class="field"><label for="m5">Quantidade *</label><input id="m5" name="item_quantity" type="number" min="0.01" step="0.01" value="1" required></div>
      <div class="field"><label for="m6">Valor unitário (R$)</label><input id="m6" name="item_unit" type="number" min="0" step="0.01" value="0"><small id="m7">Valor da NC: ${money(0)}</small></div>
    </div>
    <div class="sec-sep"></div><div class="sec-title">Não conformidade (cobrança ausente)</div>
    <div class="grid2">${ncFieldsHtml(L, { reason: 'AUSÊNCIA DE LANÇAMENTOS', description: 'Item utilizado/realizado e não lançado na conta.' })}</div>
  </form>`, { wide: true, sub: `Atendimento ${esc(a.attendance)} · o item entra na conta e a NC é criada junto.`, foot: ncFoot('mForm', 'Lançar item e gerar NC') });
  wireProfessional('n3');
  let refs = [];
  const calc = () => { $('#m7').textContent = 'Valor da NC: ' + money(Number($('#m6').value || 0) * Number($('#m5').value || 0)); };
  $('#m2').addEventListener('input', debounce(async () => { refs = await api('/api/reference-items?q=' + encodeURIComponent($('#m2').value)); $('#m3').innerHTML = `<option value="">${refs.length} item(ns) encontrado(s)</option>` + refs.map((x) => `<option value="${x.id}">${esc(x.code)} · ${esc(x.name)} (${money(x.reference_value)})</option>`).join(''); }));
  $('#m3').addEventListener('change', () => { const x = refs.find((r) => String(r.id) === $('#m3').value); if (x) { $('#m4').value = x.name; $('#m6').value = x.reference_value; calc(); } });
  $('#m5').addEventListener('input', calc); $('#m6').addEventListener('input', calc);
  $('#m9').addEventListener('change', () => { const sel = $('#n2'); const m = [...sel.options].find((o) => plain(o.value) === plain($('#m9').value)); if (m && !sel.value) sel.value = m.value; });
  $('#mForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = await readNcForm(e.target);
    const item = { description: d.item_description, group: d.item_group, usage_sector: d.item_usage_sector, quantity: d.item_quantity, billed_unit_value: d.item_unit, item_date: d.item_date };
    for (const k of Object.keys(d)) if (k.startsWith('item_')) delete d[k];
    try {
      const r = await post('/api/ncs/missing-item', { account_id: a.id, item, nc: d, forward: e.submitter?.value === 'forward' });
      closeModal(); await render();
      toast(r.forwarded ? `Item incluído e NC #${r.nc_id} encaminhada ao setor.` : `Item incluído e NC #${r.nc_id} salva em "A encaminhar".`);
    } catch (err) { toast(err.message, 'error'); }
  });
}

async function ncDetail(id) {
  const n = await api('/api/ncs/' + id);
  const actions = [];
  const mySector = can('view.all') || (S.user.sectors || []).includes(n.sector);
  S.ncIndex = { ...(S.ncIndex || {}), [n.id]: n };
  if (n.status === 'Aberta' && can('ncs.workflow')) actions.push(`<button class="btn primary" data-step="forward">${ic('send')}Encaminhar ao setor</button>`);
  if (['Encaminhada', 'Em tratamento', 'Devolvida'].includes(n.status) && can('ncs.workflow')) actions.push(`<button class="btn wa" data-act="wa-nc" data-id="${n.id}">${ic('send')}WhatsApp</button>`);
  if (['Encaminhada', 'Em tratamento', 'Devolvida'].includes(n.status) && can('ncs.respond') && mySector) actions.push(`<button class="btn ${can('ncs.workflow') ? '' : 'primary'}" data-step="respond">${ic('send')}Enviar para validação</button>`);
  if (n.status === 'Aguardando reauditoria' && can('ncs.workflow')) actions.push(`<button class="btn success" data-step="approve">${ic('check')}Validar (solucionada)</button>`, `<button class="btn" data-step="return">Devolver ao setor</button>`);
  if (['Encaminhada', 'Em tratamento', 'Devolvida', 'Aguardando reauditoria'].includes(n.status) && can('ncs.glosa')) actions.push(`<button class="btn danger" data-step="glosa">Classificar como glosa</button>`);
  if (can('audit.items') && !['Resolvida', 'Encerrada como glosa'].includes(n.status) && (n.status === 'Aberta' || can('view.all'))) actions.push(`<button class="btn" data-step="edit">Editar NC</button>`);
  if ((can('audit.items') || can('ncs.delete') || can('users.manage')) && !n.pending_deletion) actions.push(`<button class="btn ghost" data-act="delete-record" data-kind="nc" data-id="${n.id}">${ic('trash')}${can('ncs.delete') ? 'Excluir' : 'Solicitar exclusão'}</button>`);
  const thread = [
    { who: `Auditoria · ${n.created_by || ''}`, when: n.created_at, text: n.description + (n.evidence_text ? `\nEvidência: ${n.evidence_text}` : ''), file: n.evidence_file, cls: '' },
    ...n.treatments.map((t) => ({ who: t.created_by || 'Setor', when: t.created_at, text: t.response, file: t.attachment, cls: 'sector' })),
  ];
  modal(`Não conformidade #${n.id}`, `
    ${n.pending_deletion ? `<div class="info warn">Exclusão solicitada por ${esc(n.pending_deletion.requested_by)} em ${fmtDT(n.pending_deletion.requested_at)}: ${esc(n.pending_deletion.reason)}. Aguardando autorização.</div>` : ''}
    ${ncFacts(n)}
    <dl class="dl"><dt>Paciente</dt><dd>${esc(n.patient)}</dd><dt>Item</dt><dd>${esc(n.item_description || n.reference_item_name || (n.occurrence_type === 'registro' ? 'Registro no prontuário' : 'Cobrança ausente'))}</dd><dt>Tipo</dt><dd>${{ cobranca_ausente: 'Cobrança ausente', registro: 'Registro no prontuário' }[n.occurrence_type] || 'Item da conta'}</dd><dt>Motivo</dt><dd>${esc(n.reason)}</dd><dt>Setor responsável</dt><dd>${secTxt(n.sector)}${n.area ? ` <span class="tag plain">${esc(n.area)}</span>` : ''}</dd>${n.severity ? `<dt>Gravidade</dt><dd>${tag(n.severity)}</dd>` : ''}${n.record_location ? `<dt>Local no prontuário</dt><dd>${esc(n.record_location)}</dd>` : ''}<dt>Gerada por</dt><dd>${byWho(n)}</dd><dt>Registrada por</dt><dd>${esc(n.created_by || '')} · ${fmtDT(n.created_at)}</dd></dl>
    <h4 style="margin:20px 0 8px">Tratativas</h4>
    <div class="thread">${thread.map((m) => `<div class="msg ${m.cls}"><small>${esc(m.who)} · ${fmtDT(m.when)}</small><div style="white-space:pre-line">${esc(m.text)}</div>${m.file ? `<a href="/uploads/${encodeURIComponent(m.file)}" target="_blank" rel="noopener">${ic('doc')} Abrir anexo</a>` : ''}</div>`).join('')}</div>
    <details style="margin-top:16px"><summary class="muted" style="cursor:pointer">Histórico completo (${n.events.length})</summary><div style="margin-top:12px">${timeline(n.events.slice().reverse(), 50)}</div></details>
    <div id="stepArea" style="margin-top:18px"></div>`, { wide: true, sub: `${esc(n.reason)} · ${esc(n.sector)}`, foot: actions.length ? actions.join('') : `<span class="muted">${['Resolvida', 'Encerrada como glosa'].includes(n.status) ? 'NC concluída.' : 'Nenhuma ação disponível para o seu usuário nesta etapa.'}</span>` });
  const area = $('#stepArea');
  const done = async (msg) => { closeModal(); await render(); toast(msg); };
  const fail = (e) => toast(e.message, 'error');
  $$('[data-step]').forEach((b) => b.addEventListener('click', () => {
    const step = b.dataset.step;
    if (step === 'forward') return post('/api/ncs/forward', { nc_id: id }).then((r) => done(`Encaminhada a ${n.sector}. Prazo até ${fmtDT(r.due_at)}.`)).catch(fail);
    if (step === 'respond') {
      area.innerHTML = `<div class="surface" style="padding:18px">${n.needs_justification ? `<div class="info">Esta NC está acima de ${ruleMoney()}: a justificativa é obrigatória.</div>` : ''}${justificationField('rTxt', !!n.needs_justification)}<div class="field" style="margin-top:12px"><label for="rFile">Anexo (opcional: PDF, PNG ou JPG)</label><input id="rFile" type="file" accept=".pdf,.png,.jpg,.jpeg"></div><div class="row end" style="margin-top:14px"><button class="btn primary" id="rOk">${ic('send')}Enviar para validação</button></div></div>`;
      wireCounter('rTxt'); $('#rTxt').focus();
      $('#rOk').onclick = async () => {
        const min = Number($('#rTxt').dataset.min || 0);
        if (cleanLen($('#rTxt').value) < min) return toast(`A justificativa precisa de pelo menos ${min} caracteres.`, 'error');
        const payload = { nc_id: id, response: $('#rTxt').value };
        const f = $('#rFile').files[0]; if (f) { payload.attachment_base64 = await fileToBase64(f); payload.attachment_name = f.name; }
        post('/api/ncs/respond', payload).then((r) => done(r.on_time ? 'Enviada para validação da auditoria (dentro do prazo).' : 'Enviada para validação da auditoria (após o prazo).')).catch(fail);
      };
    }
    if (step === 'edit') {
      area.innerHTML = `<div class="surface" style="padding:18px"><div class="info">${n.status === 'Aberta' ? 'Esta NC ainda não foi enviada ao setor: pode ser editada livremente.' : 'Esta NC já foi enviada ao setor: só a auditoria edita, e o histórico guarda o antes e o depois.'}</div>
        <div class="grid2" style="margin-top:12px"><div class="field"><label for="eQ">Quantidade</label><input id="eQ" type="number" step="0.01" min="0.01" value="${esc(String(n.quantity))}"></div>
        <div class="field"><label for="eV">Valor da NC (R$)</label><input id="eV" type="number" step="0.01" min="0" value="${esc(String(n.potential_value ?? n.billed_value ?? 0))}"><small>Se mudar só a quantidade, o valor acompanha proporcionalmente.</small></div>
        <div class="field"><label for="eR">Motivo *</label><input id="eR" value="${esc(n.reason)}"></div>
        <div class="field"><label for="eS">Gravidade</label><select id="eS"><option value="">Não informada</option>${SEVERITY.map((x) => `<option ${n.severity === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        <div class="field full"><label for="eD">Descrição *</label><textarea id="eD">${esc(n.description)}</textarea></div></div>
        <div class="row end" style="margin-top:14px"><button class="btn primary" id="eOk">Salvar alterações</button></div></div>`;
      let vTouched = false; $('#eV').addEventListener('input', () => { vTouched = true; });
      $('#eQ').addEventListener('input', () => { if (vTouched) return; const q0 = Number(n.quantity) || 0, q = Number($('#eQ').value); if (q0 > 0 && q > 0) $('#eV').value = (Number(n.potential_value || 0) / q0 * q).toFixed(2); });
      $('#eOk').onclick = () => {
        const body = { quantity: $('#eQ').value, reason: $('#eR').value, description: $('#eD').value, severity: $('#eS').value };
        if (vTouched || Number($('#eV').value) !== Number(n.potential_value || 0)) { body.potential_value = $('#eV').value; }
        api('/api/ncs/' + id, { method: 'PUT', body: JSON.stringify(body) }).then((r) => done(r.changed ? 'NC atualizada. O histórico guardou o antes e o depois.' : 'Nada foi alterado.')).catch(fail);
      };
    }
    if (step === 'approve') {
      area.innerHTML = `<div class="surface" style="padding:18px"><div class="field"><label for="aNote">Observação (opcional)</label><textarea id="aNote" placeholder="O que foi conferido"></textarea></div><div class="row end" style="margin-top:14px"><button class="btn success" id="aOk">${ic('check')}Confirmar validação</button></div></div>`;
      $('#aNote').focus();
      $('#aOk').onclick = () => post('/api/ncs/reaudit', { nc_id: id, approved: true, note: $('#aNote').value }).then(() => done('NC validada: solucionada.')).catch(fail);
    }
    if (step === 'return') {
      area.innerHTML = `<div class="surface" style="padding:18px"><div class="field"><label for="dTxt">Motivo da devolução *</label><textarea id="dTxt" placeholder="O que ainda falta corrigir"></textarea><small>O prazo do setor volta a correr com o saldo que restava.</small></div><div class="row end" style="margin-top:14px"><button class="btn primary" id="dOk">Devolver ao setor</button></div></div>`;
      $('#dTxt').focus();
      $('#dOk').onclick = () => post('/api/ncs/reaudit', { nc_id: id, approved: false, note: $('#dTxt').value }).then(() => done('Ocorrência devolvida ao setor.')).catch(fail);
    }
    if (step === 'glosa') {
      area.innerHTML = `<div class="surface" style="padding:18px;border-color:#EBC4BE"><div class="info bad">Glosa é a perda definitiva porque o setor não corrigiu. A decisão fica registrada no histórico e não pode ser desfeita pela tela.</div><div class="field"><label for="gTxt">Justificativa do auditor *</label><textarea id="gTxt"></textarea></div><div class="row end" style="margin-top:14px"><button class="btn danger solid" id="gOk">Confirmar glosa</button></div></div>`;
      $('#gTxt').focus();
      $('#gOk').onclick = () => post('/api/ncs/glosa', { nc_id: id, note: $('#gTxt').value }).then(() => done('Ocorrência classificada como glosa.')).catch(fail);
    }
    area.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }));
}

function refSearchModal() {
  modal('Cadastro de referência', '<div class="field"><label for="rq">Código ou descrição</label><input id="rq" placeholder="Digite para pesquisar" autocomplete="off"></div><div id="rr" style="margin-top:14px"></div>', { wide: true });
  $('#rq').addEventListener('input', debounce(async () => {
    const rows = await api('/api/reference-items?q=' + encodeURIComponent($('#rq').value));
    $('#rr').innerHTML = `<div class="table-wrap"><table><thead><tr><th>Código</th><th>Descrição</th><th>Grupo</th><th class="n">Valor ref.</th></tr></thead><tbody>${rows.map((x) => `<tr><td>${esc(x.code)}</td><td>${esc(x.name)}</td><td>${esc(x.group_name || '')}</td><td class="n money">${money(x.reference_value)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Nenhum item encontrado.</td></tr>'}</tbody></table></div>`;
  }));
}


// ---------------- Acesso: primeiro administrador, entrada e senha ----------------
function authFrame(inner) {
  const h = new Date().getHours();
  $('#authRoot').innerHTML = `<div class="auth" role="main">
    <section class="auth-brand">
      <div class="brand">${BRAND_MARK}<div class="brand-text"><b>Lumen</b><span>NC Zero · Hospital Natus Lumine</span></div></div>
      <p class="greet">${h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'}</p>
      <h2 style="margin-top:8px">Cada registro bem feito é um cuidado que chega até o fim.</h2>
      ${sunArc(0.62, 'auth-sun')}
      <div class="fine">Uso interno · auditoria de contas e qualidade do registro</div>
    </section>
    <section class="auth-form"><div class="auth-card">${inner}</div></section></div>`;
  setTimeout(() => $('#authRoot input')?.focus(), 30);
}
const closeAuth = () => { $('#authRoot').innerHTML = ''; };
const authMsg = (msg, type = 'bad') => { const m = $('#authMsg'); if (m) m.innerHTML = msg ? `<div class="info ${type}" style="margin:0">${esc(msg)}</div>` : ''; };
const PW_HINT = 'Mínimo de 8 caracteres, com letras e números.';

function setupScreen() {
  authFrame(`<h3>Primeiro acesso</h3><p>Crie o usuário administrador. Ele cadastra os demais usuários e define as permissões de cada um.</p>
  <form id="setupForm" autocomplete="off">
    <div class="field"><label for="su1">Nome completo</label><input id="su1" name="full_name" required></div>
    <div class="field"><label for="su2">Usuário</label><input id="su2" name="username" placeholder="nome.sobrenome" required autocapitalize="none"></div>
    <div class="field"><label for="su3">Senha</label><input id="su3" name="password" type="password" required autocomplete="new-password"><small class="pw-hint">${PW_HINT}</small></div>
    <div class="field"><label for="su4">Confirme a senha</label><input id="su4" name="password2" type="password" required autocomplete="new-password"></div>
    <div id="authMsg" class="auth-msg"></div>
    <button class="btn primary">Criar administrador e entrar</button></form>`);
  $('#su1').addEventListener('input', (e) => { const p = e.target.value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\s+/).filter(Boolean); if (p.length > 1 && !$('#su2').dataset.touched) $('#su2').value = `${p[0]}.${p[p.length - 1]}`; });
  $('#su2').addEventListener('input', (e) => { e.target.dataset.touched = '1'; });
  $('#setupForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    if (d.password !== d.password2) return authMsg('As senhas não conferem.');
    try { const r = await post('/api/setup/admin', d); startApp(r.user); toast('Administrador criado. Cadastre os demais usuários em Administração > Usuários.'); }
    catch (err) { authMsg(err.message); }
  });
}

function loginScreen(message) {
  S.user = null;
  closeModal();
  $('#toasts').innerHTML = '';
  authFrame(`<h3>Entrar</h3><p>Use seu usuário no formato nome.sobrenome.</p>
  <form id="loginForm">
    <div class="field"><label for="lg1">Usuário</label><input id="lg1" name="username" placeholder="nome.sobrenome" required autocapitalize="none" autocomplete="username"></div>
    <div class="field"><label for="lg2">Senha</label><input id="lg2" name="password" type="password" required autocomplete="current-password"></div>
    <div id="authMsg" class="auth-msg"></div>
    <button class="btn primary">Entrar</button>
    <small class="pw-hint">Esqueceu a senha? Peça ao administrador para redefini-la.</small></form>`);
  if (message) authMsg(message, 'warn');
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await post('/api/auth/login', Object.fromEntries(new FormData(e.target)));
      if (r.user.must_change_password) { S.user = r.user; return changePasswordScreen(true); }
      startApp(r.user);
    } catch (err) { authMsg(err.message); $('#lg2').value = ''; $('#lg2').focus(); }
  });
}

function changePasswordScreen(forced) {
  const body = `<h3>${forced ? 'Crie sua senha' : 'Trocar senha'}</h3><p>${forced ? 'Sua senha atual é provisória. Defina uma senha pessoal para continuar.' : 'Informe a senha atual e a nova senha.'}</p>
  <form id="pwForm">
    <div class="field"><label for="pw1">${forced ? 'Senha provisória' : 'Senha atual'}</label><input id="pw1" name="current_password" type="password" required autocomplete="current-password"></div>
    <div class="field"><label for="pw2">Nova senha</label><input id="pw2" name="new_password" type="password" required autocomplete="new-password"><small class="pw-hint">${PW_HINT}</small></div>
    <div class="field"><label for="pw3">Confirme a nova senha</label><input id="pw3" name="new_password2" type="password" required autocomplete="new-password"></div>
    <div id="authMsg" class="auth-msg"></div>
    <button class="btn primary">Salvar nova senha</button>${forced ? '<button type="button" class="btn ghost" data-act="logout">Sair</button>' : '<button type="button" class="btn ghost" id="pwCancel">Cancelar</button>'}</form>`;
  authFrame(body);
  $('#pwCancel')?.addEventListener('click', closeAuth);
  $('#pwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    if (d.new_password !== d.new_password2) return authMsg('As senhas novas não conferem.');
    try { const r = await post('/api/auth/change-password', d); toast('Senha alterada.'); startApp(r.user); }
    catch (err) { authMsg(err.message); }
  });
}

async function logout() { try { await post('/api/auth/logout'); } catch (_) {} loginScreen('Você saiu do sistema.'); }

function startApp(user) {
  S.user = user; S.lists = null;
  closeAuth();
  const initials = user.full_name.split(/\s+/).filter(Boolean).map((p) => p[0]).filter((_, i, a) => i === 0 || i === a.length - 1).join('').toUpperCase();
  $('#uAvatar').textContent = initials; $('#uName').textContent = user.full_name;
  $('#uProfile').textContent = user.profile + (user.custom ? ' (personalizado)' : '');
  $('#quickNew').hidden = true;
  loadFilters();
  if (!location.hash || location.hash === '#/') location.hash = '#/' + homeRoute(); else render();
}

async function boot() {
  api('/api/version').then((m) => { $('#ver').textContent = `Versão ${m.version}`; }).catch(() => {});
  try {
    const me = await api('/api/auth/me');
    if (me.needs_setup) return setupScreen();
    if (!me.user) return loginScreen(me.reason === 'expirada' ? 'Sessão encerrada por inatividade. Entre novamente.' : '');
    if (me.user.must_change_password) { S.user = me.user; return changePasswordScreen(true); }
    startApp(me.user);
  } catch (e) { loginScreen('Não foi possível conectar ao servidor. Verifique se o Lumen está aberto.'); }
}

// ---------------- Exclusão (lixeira) ----------------
function deleteAccountModal(id, att, patient) {
  modal('Enviar conta para a lixeira', `<div class="info warn">A conta sai das filas e dos indicadores. Itens, ocorrências e tratativas ficam guardados e podem ser restaurados pelo administrador durante o prazo da lixeira. Depois disso a exclusão é definitiva.</div>
    <div class="facts" style="grid-template-columns:1fr 2fr"><div><small>Atendimento</small><b>${esc(att)}</b></div><div><small>Paciente</small><b>${esc(patient)}</b></div></div>
    <form id="delForm"><div class="field"><label for="dl1">Motivo da exclusão *</label><textarea id="dl1" name="reason" required minlength="10" placeholder="Ex.: conta importada em duplicidade"></textarea></div>
    <div class="field" style="margin-top:14px"><label for="dl2">Para confirmar, digite o número do atendimento</label><input id="dl2" name="confirm_attendance" required autocomplete="off" inputmode="numeric"></div></form>`,
  { foot: '<button class="btn" data-act="close">Cancelar</button><button class="btn danger solid" form="delForm">Enviar para a lixeira</button>' });
  $('#delForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/accounts/' + id, { method: 'DELETE', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
      closeModal();
      if (S.route.startsWith('conta/')) go(S.fromQueue && !S.fromQueue.startsWith('conta/') ? S.fromQueue : 'accounts'); else await render();
      toast(`Conta ${att} enviada para a lixeira.`, 'ok', { label: 'Desfazer', run: async () => { await post(`/api/trash/${id}/restore`); await render(); toast('Conta restaurada.'); } });
    } catch (err) { toast(err.message, 'error'); }
  });
}

async function trashPage() {
  const d = await api('/api/trash');
  $('#content').innerHTML = `
  <div class="page-head"><div><h2>Lixeira de contas</h2><p>Contas excluídas ficam aqui por ${d.days} dias, com todas as análises, e podem ser restauradas. Depois disso são excluídas definitivamente. O registro de cada exclusão é permanente.</p></div>
    ${d.accounts.length ? `<button class="btn danger" data-act="trash-empty">${ic('bin')}Esvaziar lixeira</button>` : ''}</div>
  <section class="surface"><div class="table-wrap"><table><thead><tr><th>Atendimento</th><th>Paciente</th><th>Excluída por</th><th>Motivo</th><th>Exclusão definitiva</th><th></th></tr></thead><tbody>
    ${d.accounts.length ? d.accounts.map((a) => `<tr><td><span class="att-cell">${esc(a.attendance)}</span><span class="sub">${a.items_total} itens · ${a.nc_total} NCs</span></td><td>${esc(a.patient)}<span class="sub">${esc(a.insurer || '')}</span></td><td>${esc(a.deleted_by)}<span class="sub">${fmtDT(a.deleted_at)}</span></td><td style="max-width:280px">${esc(a.delete_reason)}</td><td>${fmtDT(a.purge_at).slice(0, 10)}<span class="sub">${relTime(a.purge_at)}</span></td>
      <td class="n"><div class="row" style="justify-content:flex-end;flex-wrap:nowrap"><button class="btn sm" data-act="trash-restore" data-id="${a.id}" data-att="${esc(a.attendance)}">Restaurar</button><button class="btn sm danger" data-act="trash-purge" data-id="${a.id}" data-att="${esc(a.attendance)}">Excluir definitivamente</button></div></td></tr>`).join('')
      : '<tr><td colspan="6"><div class="empty"><b>A lixeira está vazia</b>Contas excluídas aparecem aqui e podem ser restauradas durante o prazo.</div></td></tr>'}
  </tbody></table></div></section>
  <section class="surface"><div class="s-head"><div><h3>Registro de exclusões</h3><p>Histórico permanente: quem excluiu, quando, por quê e o que aconteceu depois</p></div></div>
    <div class="s-body" style="padding-top:8px">${d.log.length ? `<div class="table-wrap"><table><thead><tr><th>Atendimento</th><th>Resumo</th><th>Exclusão</th><th>Desfecho</th></tr></thead><tbody>${d.log.map((l) => { const sm = JSON.parse(l.summary || '{}'); return `<tr><td><span class="att-cell">${esc(l.attendance)}</span><span class="sub">${esc(l.patient)}</span></td><td>${sm.items ?? 0} itens · ${sm.ncs ?? 0} NCs · ${sm.glosas ?? 0} glosa(s)<span class="sub">${esc(sm.audit_status || '')} · ${money(sm.total_billed)}</span></td><td>${esc(l.deleted_by)}<span class="sub">${fmtDT(l.deleted_at)} · ${esc(l.reason)}</span></td><td>${l.restored_at ? `<span class="tag green">Restaurada</span><span class="sub">${esc(l.restored_by)} · ${fmtDT(l.restored_at)}</span>` : l.purged_at ? `<span class="tag red">Excluída definitivamente</span><span class="sub">${esc(l.purged_by)} · ${fmtDT(l.purged_at)}</span>` : '<span class="tag amber">Na lixeira</span>'}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">Nenhuma exclusão registrada.</div>'}</div></section>`;
}

// ---------------- Usuários e permissões ----------------
let USERS = null;
async function usersPage() {
  USERS = await api('/api/users');
  const label = Object.fromEntries(USERS.permissions.map((p) => [p.key, p.label]));
  $('#content').innerHTML = `
  <div class="page-head"><div><h2>Usuários e permissões</h2><p>O perfil traz as permissões iniciais e você ajusta o que cada pessoa pode fazer. Usuários não são excluídos, apenas desativados, para preservar o histórico.</p></div>
    <div class="row"><button class="btn" data-act="loose-names" title="Nomes gravados em NCs antigas que ainda não estão ligados a um usuário">Nomes de auditor sem cadastro</button><button class="btn primary" data-act="user-new">${ic('plus')}Novo usuário</button></div></div>
  <section class="surface"><div class="table-wrap"><table><thead><tr><th>Nome</th><th>Usuário</th><th>Perfil</th><th>Setores</th><th>Último acesso</th><th>Situação</th><th></th></tr></thead><tbody>
    ${USERS.users.map((u) => `<tr class="${u.active ? '' : 'inactive'}"><td><b>${esc(u.full_name)}</b>${u.id === S.user.id ? '<span class="sub">você</span>' : ''}</td><td>${esc(u.username)}</td>
      <td>${esc(u.profile)}${u.custom ? ` <span class="tag custom plain" title="${esc(u.permissions.map((k) => label[k]).join('\n'))}">personalizado</span>` : ''}</td>
      <td>${u.sectors.length ? esc(u.sectors.join(', ')) : '<span class="muted">—</span>'}</td>
      <td>${u.last_login_at ? fmtDT(u.last_login_at) : '<span class="muted">nunca entrou</span>'}${u.must_change_password ? '<span class="sub">senha provisória</span>' : ''}</td>
      <td>${u.active ? '<span class="tag green">Ativo</span>' : '<span class="tag">Inativo</span>'}</td>
      <td class="n"><div class="row" style="justify-content:flex-end;flex-wrap:nowrap"><button class="btn sm" data-act="user-edit" data-id="${u.id}">Editar</button><button class="btn sm ghost" data-act="user-reset" data-id="${u.id}" title="Definir senha provisória">${ic('key')}Senha</button></div></td></tr>`).join('')}
  </tbody></table></div></section>
  <section class="surface"><div class="s-head"><div><h3>Permissões de cada perfil-modelo</h3><p>Ponto de partida ao criar um usuário</p></div></div><div class="s-body" style="padding-top:8px"><div class="table-wrap"><table><thead><tr><th>Permissão</th>${Object.keys(USERS.profiles).map((p) => `<th style="text-align:center">${esc(p)}</th>`).join('')}</tr></thead><tbody>
    ${USERS.permissions.map((p) => `<tr><td>${esc(p.label)}</td>${Object.values(USERS.profiles).map((perms) => `<td style="text-align:center">${perms.includes(p.key) ? '<span style="color:var(--sage)">✓</span>' : '<span class="muted">–</span>'}</td>`).join('')}</tr>`).join('')}
  </tbody></table></div></div></section>`;
}

/** 2.7.0: liga nomes soltos de auditor (texto gravado nas NCs antigas) ao usuário correto. */
async function looseNamesModal() {
  const d = await api('/api/auditoria/nomes-soltos');
  const opts = (sug) => `<option value="">Escolher usuário…</option>${d.users.map((u) => `<option value="${u.id}" ${sug.includes(u.id) ? 'selected' : ''}>${esc(u.name)}${u.active ? '' : ' (inativo)'}</option>`).join('')}`;
  modal('Nomes de auditor sem cadastro', d.loose.length ? `<p class="muted" style="margin-bottom:12px">Estes nomes foram gravados como texto nas NCs. Ligue cada um ao usuário certo: o ranking passa a seguir o usuário e mostrar o nome do cadastro, sem criar auditor duplicado.</p>
    <div class="table-wrap"><table><thead><tr><th>Nome gravado</th><th>NCs</th><th>Ligar ao usuário</th><th></th></tr></thead><tbody>${d.loose.map((l, i) => `<tr><td><b>${esc(l.name)}</b></td><td>${l.ncs}</td><td><select class="select" id="ln${i}">${opts(l.suggested || [])}</select></td><td class="n"><button class="btn sm primary" data-ln="${i}">Ligar</button></td></tr>`).join('')}</tbody></table></div>`
    : '<div class="empty"><b>Tudo ligado</b>Todas as NCs já estão ligadas a um usuário cadastrado.</div>', { wide: true, foot: '<button class="btn" data-act="close">Fechar</button>' });
  $$('[data-ln]').forEach((b) => b.addEventListener('click', async () => {
    const i = Number(b.dataset.ln), uid = $('#ln' + i).value;
    if (!uid) return toast('Escolha o usuário.', 'error');
    try { const r = await post('/api/auditoria/nomes-soltos', { name: d.loose[i].name, user_id: Number(uid) }); toast(`${plural(r.updated, 'NC ligada', 'NCs ligadas')}.`); closeModal(); looseNamesModal(); } catch (err) { toast(err.message, 'error'); }
  }));
}
function userModal(id) {
  const u = id ? USERS.users.find((x) => x.id === id) : null;
  const perms = new Set(u ? u.permissions : USERS.profiles.Auditor);
  const groups = [...new Set(USERS.permissions.map((p) => p.group))];
  const isSelf = u && u.id === S.user.id;
  modal(u ? `Editar usuário` : 'Novo usuário', `<form id="uForm" autocomplete="off"><div class="grid2">
    <div class="field"><label for="u1">Nome completo *</label><input id="u1" name="full_name" required value="${esc(u?.full_name || '')}"></div>
    <div class="field"><label for="u2">Usuário *</label><input id="u2" name="username" required placeholder="nome.sobrenome" autocapitalize="none" value="${esc(u?.username || '')}" ${u ? 'disabled' : ''}>${u ? '<small>O usuário não pode ser alterado.</small>' : ''}</div>
    <div class="field"><label for="u3">Perfil-modelo *</label><select id="u3" name="profile">${Object.keys(USERS.profiles).map((p) => `<option ${p === (u?.profile || 'Auditor') ? 'selected' : ''}>${p}</option>`).join('')}</select><small>Ao trocar o perfil, as permissões voltam ao padrão dele.</small></div>
    ${u ? `<div class="field"><label>Situação</label><label class="check" style="height:40px"><input type="checkbox" name="active" ${u.active ? 'checked' : ''} ${isSelf ? 'disabled' : ''}>Usuário ativo</label>${isSelf ? '<small>Você não pode desativar o seu próprio usuário.</small>' : ''}</div>` : `<div class="field"><label for="u4">Senha provisória *</label><input id="u4" name="password" type="text" required autocomplete="off"><small>${PW_HINT} A pessoa troca no primeiro acesso.</small></div>`}
    <div class="field full"><label>Setores pelos quais responde ou que acompanha</label><div class="chips">${USERS.sectors.map((sct) => `<label><input type="checkbox" name="sectors" value="${esc(sct)}" ${u?.sectors.includes(sct) ? 'checked' : ''}>${esc(sct)}</label>`).join('') || '<span class="muted">Nenhum setor cadastrado.</span>'}</div><small>Obrigatório para o perfil Setor e para os gestores assistencial e administrativo.</small></div>
    <div class="field"><label for="u5">Profissão (tipo de auditor nos indicadores)</label><select id="u5" name="profession"><option value="">Não informada</option>${(USERS.categories || []).map((c) => `<option ${u?.profession === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select><small>Define se o auditor aparece como Enfermeiro, Médico ou Outros no ranking de eficiência.</small></div>
    <div class="field full"><label>Categorias de profissional que este usuário vê nas NCs</label><div class="chips">${(USERS.categories || []).map((c) => `<label><input type="checkbox" name="view_categories" value="${esc(c)}" ${u?.view_categories?.includes(c) ? 'checked' : ''}>${esc(c)}</label>`).join('')}</div><small>Vale só para usuários que não são da auditoria. Junto com os setores marcados acima: a pessoa vê as NCs dos setores dela E das categorias marcadas (ex.: supervisão de Fisioterapia da UTI = setor UTI + categoria Fisioterapia). Nada marcado = todas as categorias.</small></div>
    <div class="field full"><label>Categorias profissionais que coordena</label><div class="chips">${(USERS.categories || []).map((c) => `<label><input type="checkbox" name="categories" value="${esc(c)}" ${u?.categories?.includes(c) ? 'checked' : ''}>${esc(c)}</label>`).join('')}</div><small>Para coordenações (ex.: Enfermagem): veem no Relatório mensal as NCs da categoria inteira, em todos os setores.</small></div>
    <div class="field full"><div class="row"><label style="font-size:13px;font-weight:600;color:var(--ink-2)">Permissões</label><span class="spacer"></span><span id="customTag"></span><button type="button" class="btn sm ghost" id="permReset">Restaurar padrão do perfil</button></div>
      <div class="perm-groups" id="permBox">${groups.map((g) => `<div class="perm-group"><h5>${esc(g)}</h5>${USERS.permissions.filter((p) => p.group === g).map((p) => `<label><input type="checkbox" name="perm" value="${p.key}" ${perms.has(p.key) ? 'checked' : ''} ${isSelf && p.key === 'users.manage' ? 'disabled' : ''}>${esc(p.label)}</label>`).join('')}</div>`).join('')}</div></div>
  </div></form>`, { wide: true, sub: u ? esc(u.username) : 'O usuário entra com a senha provisória e cria a própria senha no primeiro acesso.', foot: `<button class="btn" data-act="close">Cancelar</button><button class="btn primary" form="uForm">${u ? 'Salvar alterações' : 'Criar usuário'}</button>` });
  const setPerms = (list) => $$('#permBox input').forEach((i) => { if (!i.disabled) i.checked = list.includes(i.value); });
  const checked = () => $$('#permBox input').filter((i) => i.checked).map((i) => i.value);
  const markCustom = () => { const tpl = USERS.profiles[$('#u3').value]; const c = checked(); $('#customTag').innerHTML = tpl.length !== c.length || tpl.some((k) => !c.includes(k)) ? '<span class="tag custom plain">personalizado</span>' : ''; };
  $('#u3').addEventListener('change', () => { setPerms(USERS.profiles[$('#u3').value]); markCustom(); });
  $('#permReset').addEventListener('click', () => { setPerms(USERS.profiles[$('#u3').value]); markCustom(); });
  $('#permBox').addEventListener('change', markCustom);
  markCustom();
  if (!u) $('#u1').addEventListener('input', (e) => { const p = e.target.value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\s+/).filter(Boolean); if (p.length > 1 && !$('#u2').dataset.touched) $('#u2').value = `${p[0]}.${p[p.length - 1]}`; });
  $('#u2').addEventListener('input', (e) => { e.target.dataset.touched = '1'; });
  $('#uForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const body = { full_name: f.get('full_name'), profile: f.get('profile'), sectors: f.getAll('sectors'), categories: f.getAll('categories'), profession: f.get('profession') || '', view_categories: f.getAll('view_categories'), permissions: checked() };
    try {
      if (u) { body.active = isSelf ? true : f.get('active') === 'on'; await api(`/api/users/${u.id}`, { method: 'PUT', body: JSON.stringify(body) }); toast('Usuário atualizado.'); if (isSelf) { const me = await api('/api/auth/me'); S.user = me.user; startApp(me.user); } }
      else { body.username = f.get('username'); body.password = f.get('password'); const r = await post('/api/users', body); toast(`Usuário ${r.user.username} criado. Informe a senha provisória a ele.`); }
      closeModal(); usersPage();
    } catch (err) { toast(err.message, 'error'); }
  });
}

function resetPasswordModal(id) {
  const u = USERS.users.find((x) => x.id === id);
  modal('Definir senha provisória', `<p>Usuário <b>${esc(u.username)}</b>. Ele precisará criar uma nova senha no próximo acesso, e as sessões abertas dele serão encerradas.</p>
    <form id="rpForm" style="margin-top:14px"><div class="field"><label for="rp1">Senha provisória</label><input id="rp1" name="password" required autocomplete="off"><small>${PW_HINT}</small></div></form>`,
  { foot: '<button class="btn" data-act="close">Cancelar</button><button class="btn primary" form="rpForm">Definir senha</button>' });
  $('#rpForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await post(`/api/users/${id}/reset-password`, { password: $('#rp1').value }); closeModal(); toast('Senha provisória definida.'); usersPage(); }
    catch (err) { toast(err.message, 'error'); }
  });
}

const SEVERITY = ['Baixa', 'Média', 'Alta'];
/** Quem gerou a NC: categoria + nome (os dois obrigatórios). */
const CATEGORIES = ['Enfermagem', 'Médico', 'Farmácia', 'Fisioterapia', 'Psicologia', 'Nutrição', 'Outro'];
function professionalField(id, L) {
  return `<div class="field full"><label>Profissional que gerou a NC *</label><div class="chips" role="radiogroup" aria-label="Categoria do profissional">${CATEGORIES.map((c) => `<label><input type="radio" name="professional_category" value="${c}" required>${c}</label>`).join('')}</div>
    <div class="field" id="${id}OtherBox" hidden style="margin-top:10px;max-width:360px"><label for="${id}Other">Qual? *</label><input id="${id}Other" name="professional_category_other" maxlength="80" placeholder="Ex.: Fonoaudiologia"></div></div>
  <div class="field"><label for="${id}">Nome do profissional *</label><input id="${id}" name="professional" list="${id}List" required placeholder="Ex.: Enf. Joana Prado" autocomplete="off"><datalist id="${id}List">${(L.professional || []).map((x) => `<option value="${esc(x)}">`).join('')}</datalist><label class="check" style="font-weight:500;font-size:13px;margin-top:4px"><input type="checkbox" data-unidentified="${id}">Não identificado no registro</label></div>`;
}
function wireProfessional(id) {
  const other = $('#' + id + 'OtherBox'), oInp = $('#' + id + 'Other');
  $$('input[name="professional_category"]').forEach((r) => r.addEventListener('change', () => { const on = r.value === 'Outro' && r.checked; other.hidden = !on; oInp.required = on; if (on) oInp.focus(); else if (r.checked) oInp.value = ''; }));
  const box = $(`[data-unidentified="${id}"]`), inp = $('#' + id);
  box?.addEventListener('change', () => { inp.value = box.checked ? 'Não identificado' : ''; inp.readOnly = box.checked; if (!box.checked) inp.focus(); });
}
/** Campos da NC usados no registro comum e no item não cobrado. */
function ncFieldsHtml(L, { sectorGuess = '', reason = '', description = '' } = {}) {
  return `<div class="field"><label for="n1">Motivo *</label><select id="n1" name="reason" required><option value="">Selecione</option>${opts([...new Set([...(L.reason || []), ...(reason ? [reason] : [])])], reason)}<option>OUTRO MOTIVO</option></select></div>
    <div class="field"><label for="n2">Setor responsável *</label><select id="n2" name="sector" required><option value="">Selecione</option>${opts(L.sector || [], (L.sector || []).find((x) => plain(x) === plain(sectorGuess)) || '')}</select><small>Quem vai corrigir.</small></div>
    ${professionalField('n3', L)}
    <div class="field"><label>Registrado por</label><input value="${esc(S.user.full_name)}" disabled title="Preenchido automaticamente com o usuário logado"></div>
    <div class="field"><label for="n10">Gravidade</label><select id="n10" name="severity"><option value="">Não informada</option>${SEVERITY.map((x) => `<option>${x}</option>`).join('')}</select></div>
    <div class="field"><label for="n11">Local no prontuário</label><input id="n11" name="record_location" maxlength="200" placeholder="Ex.: folha de checagem de 10/11, 22h"></div>
    <div class="field full"><label for="n7">O que foi identificado *</label><textarea id="n7" name="description" required placeholder="Descreva a inconsistência encontrada na conferência do prontuário">${esc(description)}</textarea></div>
    <div class="field full"><label for="n9">Anexar evidência (opcional)</label><input id="n9" type="file" name="evidence_file" accept=".pdf,.png,.jpg,.jpeg"></div>`;
}
const ncFoot = (formId, label) => `<button class="btn" data-act="close">Cancelar</button><button class="btn" form="${formId}" name="go" value="save">${label}</button>${can('ncs.workflow') ? `<button class="btn primary" form="${formId}" name="go" value="forward">${ic('send')}${label} e encaminhar ao setor</button>` : ''}`;
async function readNcForm(form) {
  const d = Object.fromEntries(new FormData(form));
  const f = form.elements.evidence_file?.files[0];
  delete d.evidence_file;
  if (f) { d.evidence_base64 = await fileToBase64(f); d.evidence_name = f.name; }
  return d;
}

// ---------------- Setores (Assistência / Apoio) ----------------
async function sectorsPage() {
  const rows = await api('/api/sectors');
  S.sectorRows = rows;
  const count = (a) => rows.filter((r) => r.area === a && r.active).length;
  $('#content').innerHTML = `
  <div class="page-head"><div><h2>Setores</h2><p>Setores para onde as não conformidades são encaminhadas, classificados como <b>Assistência</b> (cuidado do paciente) ou <b>Apoio</b> (farmácia, OPME, faturamento...). A classificação aparece nas listas e nos indicadores.</p></div><button class="btn primary" data-act="sector-edit" data-id="0">${ic('plus')}Novo setor</button></div>
  <section class="surface"><div class="kpis" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div class="kpi"><div class="kpi-l">Assistência</div><div class="kpi-v">${count('Assistência')}</div></div><div class="kpi"><div class="kpi-l">Apoio</div><div class="kpi-v">${count('Apoio')}</div></div><div class="kpi"><div class="kpi-l">Inativos</div><div class="kpi-v">${rows.filter((r) => !r.active).length}</div></div></div></section>
  <section class="surface"><div class="table-wrap"><table><thead><tr><th>Setor</th><th>Área</th><th>Responsável e WhatsApp</th><th class="n">NCs</th><th class="n">Em aberto</th><th>Situação</th><th></th></tr></thead><tbody>
    ${rows.map((r) => `<tr class="${r.active ? '' : 'inactive'}"><td><b>${secTxt(r.name)}</b></td><td>${r.area ? `<span class="tag ${r.area === 'Apoio' ? 'amber' : 'petrol'}">${esc(r.area)}</span>` : '<span class="muted">—</span>'}</td><td>${r.manager_name ? esc(r.manager_name) : '<span class="muted">—</span>'}${r.manager_phone ? `<span class="sub">final ${esc(r.manager_phone.slice(-4))}</span>` : (r.active ? '<span class="sub" style="color:var(--amber-ink)">sem WhatsApp</span>' : '')}</td><td class="n">${r.ncs}</td><td class="n">${r.open}</td><td>${r.active ? '<span class="tag green">Ativo</span>' : '<span class="tag">Inativo</span>'}</td><td class="n"><button class="btn sm" data-act="sector-edit" data-id="${r.id}">Editar</button></td></tr>`).join('')}
  </tbody></table></div></section>`;
}
function sectorModal(id) {
  const r = id ? S.sectorRows.find((x) => x.id === id) : null;
  modal(r ? 'Editar setor' : 'Novo setor', `<form id="scForm"><div class="grid2">
    <div class="field full"><label for="sc1">Nome do setor</label><input id="sc1" name="name" required value="${esc(r?.name || '')}" ${r ? 'disabled' : ''}>${r ? '<small>O nome não pode ser alterado porque já está nas NCs registradas.</small>' : ''}</div>
    <div class="field full"><label>Área *</label><div class="choice">${['Assistência', 'Apoio'].map((a) => `<label class="choice-opt"><input type="radio" name="area" value="${a}" ${r?.area === a ? 'checked' : ''} required><b>${a}</b><small>${a === 'Apoio' ? 'Farmácia, OPME, faturamento, almoxarifado...' : 'Setores de cuidado do paciente'}</small></label>`).join('')}</div></div>
    <div class="field"><label for="sc3">Responsável pelo setor</label><input id="sc3" name="manager_name" maxlength="80" value="${esc(r?.manager_name || '')}" placeholder="Ex.: Enf. Marta Reis"></div>
    <div class="field"><label for="sc4">WhatsApp do responsável</label><input id="sc4" name="manager_phone" inputmode="tel" value="${esc(r?.manager_phone || '')}" placeholder="(85) 99999-1234"><small>Usado no botão "Enviar no WhatsApp". Só a auditoria vê.</small></div>
    ${r ? `<div class="field"><label class="check"><input type="checkbox" name="active" ${r.active ? 'checked' : ''}>Setor ativo</label></div>` : ''}
  </div></form>`, { foot: `<button class="btn" data-act="close">Cancelar</button><button class="btn primary" form="scForm">${r ? 'Salvar' : 'Criar setor'}</button>` });
  $('#scForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const mgr = { manager_name: f.get('manager_name'), manager_phone: f.get('manager_phone') };
      if (r) await api(`/api/sectors/${r.id}`, { method: 'PUT', body: JSON.stringify({ area: f.get('area'), active: f.get('active') === 'on', ...mgr }) });
      else await post('/api/sectors', { name: f.get('name'), area: f.get('area'), ...mgr });
      S.lists = null; closeModal(); toast('Setor salvo.'); sectorsPage();
    } catch (err) { toast(err.message, 'error'); }
  });
}

// ---------------- Exclusões de NC ----------------
function deleteRecordModal(kind, id) {
  const direct = can('ncs.delete');
  const what = 'não conformidade';
  modal(direct ? `Excluir ${what}` : `Solicitar exclusão da ${what}`, `<div class="info ${direct ? 'warn' : ''}">${direct ? `A ${what} #${id} sai das listas e dos indicadores. O registro completo fica guardado em "Exclusões a autorizar > Registros excluídos", com o motivo e o seu nome. Registros já encerrados só o Administrador exclui.` : `Seu usuário não exclui direto: a solicitação vai para um gestor ou administrador autorizar. Até lá, a ${what} continua normalmente.`}</div>
    <form id="drForm"><div class="field"><label for="dr1">Motivo *</label><textarea id="dr1" required minlength="5" placeholder="Ex.: lançada no item errado"></textarea></div></form>`,
  { foot: `<button class="btn" data-act="close">Cancelar</button><button class="btn ${direct ? 'danger solid' : 'primary'}" form="drForm">${direct ? 'Excluir' : 'Enviar solicitação'}</button>` });
  $('#drForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await post('/api/deletions', { kind, id, reason: $('#dr1').value });
      closeModal(); await render();
      toast(r.deleted ? 'Registro excluído.' : r.admin_only ? 'Solicitação enviada. Por ser um registro encerrado, só o Administrador autoriza.' : 'Solicitação de exclusão enviada para autorização.');
    } catch (err) { toast(err.message, 'error'); }
  });
}
// ---------------- Setores de uso e grupos (1.9) ----------------
async function catalogPage(tab) {
  const d = await api('/api/catalog');
  tab = (S.catTab ||= d.pending.sectors || !d.pending.groups ? 'sectors' : 'groups');
  const F = (S.catFilter ||= 'pending');
  const rows = tab === 'sectors' ? d.sectors : d.groups;
  const list = rows.filter((r) => F === 'all' || !r.reviewed);
  const pend = tab === 'sectors' ? d.pending.sectors : d.pending.groups;
  const st = (r) => (r.reviewed ? '<span class="tag green plain">Padronizado</span>' : '<span class="tag amber plain">A revisar</span>');
  $('#content').innerHTML = `
  <div class="page-head"><div><h2>Setores de uso e grupos</h2><p>Os nomes que vêm no PDF da conta. Padronize uma vez e as próximas importações já aplicam. O nome original do PDF continua guardado. O setor responsável pela NC continua sendo escolhido em cada NC.</p></div></div>
  <div class="tabs" role="tablist">${[['sectors', 'Setores de uso', d.pending.sectors], ['groups', 'Grupos da conta', d.pending.groups]].map(([k, l, n]) => `<button role="tab" class="${k === tab ? 'on' : ''}" data-cat-tab="${k}" aria-selected="${k === tab}">${l}${n ? `<span class="c hot">${n}</span>` : ''}</button>`).join('')}</div>
  <section class="surface">
    <div class="s-head"><div><h3>${tab === 'sectors' ? 'Setores de uso' : 'Grupos da conta'}</h3><p>${tab === 'sectors' ? 'Setor escrito ao lado do grupo no PDF (ex.: "Material Hospitalar - U.T.I"). Para juntar grafias diferentes, dê o mesmo nome padrão.' : 'Grupo do PDF e o tipo de produto usado na importação, na conta e nos indicadores.'}</p></div>
      <div class="row">${segHtml('catSeg', [['pending', `A revisar (${pend})`], ['all', 'Todos']], F)}${pend ? `<button class="btn" id="catConfirm">${ic('check')}Confirmar ${pend} como estão</button>` : ''}</div></div>
    ${tab === 'sectors' ? `<datalist id="stdAll">${d.standards.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}
    <div class="table-wrap"><table class="cat-table"><colgroup><col><col style="width:90px"><col style="width:260px"><col style="width:130px"><col style="width:130px"></colgroup><thead><tr><th>${tab === 'sectors' ? 'Nome no PDF' : 'Grupo no PDF'}</th><th class="n">Itens</th><th>${tab === 'sectors' ? 'Nome padrão' : 'Tipo de produto'}</th><th>Situação</th><th class="n"></th></tr></thead><tbody>
    ${list.length ? list.map((r) => `<tr><td><b>${esc(tab === 'sectors' ? r.raw_name : r.name)}</b></td><td class="n">${numf(r.items)}</td>
      <td>${tab === 'sectors' ? `<input class="input cat-in" list="stdAll" data-id="${r.id}" data-orig="${esc(r.standard_name)}" value="${esc(r.standard_name)}" aria-label="Nome padrão para ${esc(r.raw_name)}">` : `<select class="select cat-in" data-id="${r.id}" data-orig="${esc(r.product_type || 'Outros')}">${PTYPES.map((t) => `<option ${(r.product_type || 'Outros') === t ? 'selected' : ''}>${t}</option>`).join('')}</select>`}</td>
      <td>${st(r)}</td><td class="n"><button class="btn sm ${r.reviewed ? '' : 'primary'}" data-cat-save="${r.id}">${r.reviewed ? 'Salvar' : 'Confirmar'}</button></td></tr>`).join('')
      : `<tr><td colspan="5"><div class="empty"><b>${F === 'pending' ? 'Nada a revisar' : 'Nenhum registro ainda'}</b>${F === 'pending' ? 'Quando uma importação trouxer um nome novo, ele aparece aqui.' : 'Os nomes aparecem conforme as contas são importadas.'}</div></td></tr>`}
    </tbody></table></div></section>`;
  const again = () => { S.pageDirty = false; refreshQueues(); catalogPage().catch((e) => toast(e.message, 'error')); };
  $$('[data-cat-tab]').forEach((b) => b.addEventListener('click', async () => { if (!(await leaveOk())) return; S.catTab = b.dataset.catTab; again(); }));
  $('#catSeg').addEventListener('click', async (e) => { const b = e.target.closest('button'); if (!b || !(await leaveOk())) return; S.catFilter = b.dataset.f; again(); });
  $$('.cat-in').forEach((i) => i.addEventListener(i.tagName === 'SELECT' ? 'change' : 'input', () => { S.pageDirty = $$('.cat-in').some((x) => x.value.trim() !== x.dataset.orig); }));
  $$('[data-cat-save]').forEach((b) => b.addEventListener('click', async () => {
    const i = $(`.cat-in[data-id="${b.dataset.catSave}"]`); b.disabled = true;
    try {
      if (tab === 'sectors') { const r = await api(`/api/catalog/sectors/${i.dataset.id}`, { method: 'PUT', body: JSON.stringify({ standard_name: i.value }) }); toast(`Setor de uso padronizado como "${r.sector.standard_name}"${r.sector.items_changed ? ` · ${plural(r.sector.items_changed, 'item atualizado', 'itens atualizados')}` : ''}.`); }
      else { await api(`/api/catalog/groups/${i.dataset.id}`, { method: 'PUT', body: JSON.stringify({ product_type: i.value }) }); toast(`Grupo revisado: ${i.value}.`); }
      again();
    } catch (e) { b.disabled = false; toast(e.message, 'error'); }
  }));
  $('#catConfirm')?.addEventListener('click', async () => {
    if (S.pageDirty) return toast('Salve ou desfaça as alterações antes de confirmar os demais.', 'error');
    const r = await post('/api/catalog/confirm', { kind: tab }); toast(`${plural(r.confirmed, 'registro confirmado', 'registros confirmados')} como estão.`); again();
  });
}
async function deletionsPage() {
  const d = await api('/api/deletions');
  const pend = d.requests.filter((r) => r.status === 'Pendente'), done = d.requests.filter((r) => r.status !== 'Pendente');
  const kindL = () => 'Não conformidade';
  $('#content').innerHTML = `
  <div class="page-head"><div><h2>Exclusões a autorizar</h2><p>Pedidos de exclusão de não conformidades feitos por quem não exclui direto. NCs encerradas (checadas ou glosadas) só o Administrador autoriza.</p></div></div>
  <section class="surface"><div class="s-head"><div><h3>Aguardando autorização</h3><p>${pend.length} pedido(s)</p></div></div><div class="s-body" style="padding-top:8px">
    ${pend.length ? `<div class="table-wrap"><table><thead><tr><th>Registro</th><th>Paciente</th><th>Motivo</th><th>Solicitado por</th><th></th></tr></thead><tbody>${pend.map((r) => `<tr><td><b>${kindL(r.kind)}</b><span class="sub">${esc(r.summary)}</span>${r.admin_only ? '<span class="flag red" style="margin-top:4px">Encerrado: só o Administrador</span>' : ''}</td><td><span class="att-cell">${esc(r.attendance)}</span><span class="sub">${esc(r.patient)}</span></td><td style="max-width:260px">${esc(r.reason)}</td><td>${esc(r.requested_by)}<span class="sub">${fmtDT(r.requested_at)}</span></td>
      <td class="n"><div class="row" style="justify-content:flex-end;flex-wrap:nowrap"><button class="btn sm ghost" data-act="open-nc" data-id="${r.target_id}">Ver</button><button class="btn sm danger solid" data-act="del-approve" data-id="${r.id}" ${r.admin_only && !can('users.manage') ? 'disabled title="Somente o Administrador"' : ''}>Autorizar exclusão</button><button class="btn sm" data-act="del-refuse" data-id="${r.id}">Recusar</button></div></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><b>Nenhum pedido pendente</b></div>'}
  </div></section>
  <section class="surface"><div class="s-head"><div><h3>Registros excluídos</h3><p>Guardados com o conteúdo completo, o motivo, quem pediu e quem autorizou</p></div></div><div class="s-body" style="padding-top:8px">
    ${d.archive.length ? `<div class="table-wrap"><table><thead><tr><th>Registro</th><th>Atendimento</th><th>Motivo</th><th>Solicitado por</th><th>Autorizado por</th><th>Data</th></tr></thead><tbody>${d.archive.map((r) => `<tr><td><b>${kindL(r.kind)} #${r.original_id}</b><span class="sub">${esc(r.summary)}</span></td><td>${esc(r.attendance)}</td><td style="max-width:240px">${esc(r.reason)}</td><td>${esc(r.requested_by)}</td><td>${esc(r.approved_by)}</td><td>${fmtDT(r.deleted_at)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nenhum registro excluído.</div>'}
  </div></section>
  ${done.length ? `<section class="surface"><div class="s-head"><div><h3>Pedidos já decididos</h3></div></div><div class="s-body" style="padding-top:8px"><div class="table-wrap"><table><thead><tr><th>Registro</th><th>Solicitado por</th><th>Decisão</th></tr></thead><tbody>${done.map((r) => `<tr><td>${kindL(r.kind)}<span class="sub">${esc(r.summary)}</span></td><td>${esc(r.requested_by)}<span class="sub">${esc(r.reason)}</span></td><td>${tag(r.status === 'Aprovada' ? 'Checada pela assistência' : 'Não regularizada').replace(/Checada pela assistência|Não regularizada/, r.status)}<span class="sub">${esc(r.decided_by)} · ${fmtDT(r.decided_at)}${r.decision_note ? ' · ' + esc(r.decision_note) : ''}</span></td></tr>`).join('')}</tbody></table></div></div></section>` : ''}`;
}

function modalityModal(id, cur) {
  modal('Modalidade da conta', `<form id="mdForm"><div class="choice">${['Conta aberta', 'Pacote'].map((m) => `<label class="choice-opt"><input type="radio" name="modality" value="${m}" ${m === cur ? 'checked' : ''} required><b>${m}</b><small>${m === 'Pacote' ? 'Itens inclusos no pacote não são cobrados à parte' : 'Cada item é cobrado separadamente'}</small></label>`).join('')}</div></form>`,
    { foot: '<button class="btn" data-act="close">Cancelar</button><button class="btn primary" form="mdForm">Salvar</button>' });
  $('#mdForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api(`/api/accounts/${id}`, { method: 'PUT', body: JSON.stringify({ modality: new FormData(e.target).get('modality') }) }); closeModal(); toast('Modalidade salva.'); render(); }
    catch (err) { toast(err.message, 'error'); }
  });
}
const modalityChoice = (name = 'modality', cur = '') => `<div class="field full"><label>Modalidade da conta *</label><div class="choice">${['Conta aberta', 'Pacote'].map((m) => `<label class="choice-opt"><input type="radio" name="${name}" value="${m}" ${m === cur ? 'checked' : ''} required><b>${m}</b><small>${m === 'Pacote' ? 'Itens inclusos no pacote' : 'Itens cobrados separadamente'}</small></label>`).join('')}</div></div>`;

// ---------------- Ações (delegação de cliques) ----------------
document.addEventListener('click', async (e) => {
  if (e.target.matches('[data-close-bg]')) return hasForm() ? null : closeModal();
  const goEl = e.target.closest('[data-go]');
  if (goEl) { e.preventDefault(); return go(goEl.dataset.go); }
  const act = e.target.closest('[data-act]');
  if (act) {
    e.stopPropagation();
    const a = act.dataset.act, id = Number(act.dataset.id);
    try {
      if (a === 'close') return requestClose();
      if (a === 'import') return importModal();
      if (a === 'new-account') return newAccountModal();
      if (a === 'reload') return render();
      if (a === 'ref-search') return refSearchModal();
      if (a === 'missing') return missingModal();
      if (a === 'keep-all-missing') {
        const n = S.account.items.filter((x) => x.missing_in_last_pdf).length;
        if (!(await confirmDialog('Manter todos os itens fora do último PDF', `${plural(n, 'item continua', 'itens continuam')} na conta e na auditoria. Depois disso a auditoria da conta pode ser concluída.`, 'Manter todos'))) return;
        const r = await post(`/api/accounts/${S.account.account.id}/missing/keep-all`, {}); await render(); return toast(`${plural(r.kept, 'item mantido', 'itens mantidos')}.`);
      }
      if (a === 'nc-new') return ncModal(id);
      if (a === 'modality') return modalityModal(id, act.dataset.cur);
      if (a === 'forward-all') { const r = await post('/api/ncs/forward-all', { account_id: id }); await render(); return toast(`${r.forwarded} NC(s) encaminhada(s) aos setores.`); }
      if (a === 'forward-item') { const ids = act.dataset.ids.split(',').map(Number); for (const x of ids) await post('/api/ncs/forward', { nc_id: x }); await refreshView(); return toast(`${ids.length} NC(s) encaminhada(s).`); }
      if (a === 'send-validation') return sendValidation(act);
      if (a === 'send-confirm') return sendConfirm(id, act);
      if (a === 'send-cancel') { if (await leaveOk()) document.getElementById('sv-' + id)?.remove(); return; }
      if (a === 'wa-nc') { const n = S.ncIndex?.[id]; return n && waModal(n.sector, ncWaText(n)); }
      if (a === 'row-validate') return rowAction('validate', act);
      if (a === 'row-return') return rowAction('return', act);
      if (a === 'row-glosa') return rowAction('glosa', act);
      if (a === 'row-cancel') { if (await leaveOk()) document.getElementById('ra-' + id)?.remove(); return; }
      if (a === 'row-confirm') return rowConfirm(act.dataset.kind, id, act);
      if (a === 'audit-day') {
        const k = act.dataset.day, n = Number(act.dataset.n);
        if (!(await confirmDialog(`Auditar lançamentos ${k ? `de ${dayShort(k)}` : 'sem data'}`, `${plural(n, 'item pendente sem NC passa', 'itens pendentes sem NC passam')} a "Auditado". Os itens com NC seguem o fluxo da NC. Os outros dias não mudam.`, 'Auditar o dia'))) return;
        const r = await post(`/api/accounts/${S.account.account.id}/days/${k || 'sem-data'}/audit`, {}); await render(); return toast(`Lançamentos ${k ? `de ${dayShort(k)}` : 'sem data'} auditados: ${plural(r.checked, 'item', 'itens')}.`);
      }
      if (a === 'sec-pick') {
        const sec = act.dataset.sec, aid = S.account.account.id;
        S.accSector = S.accSector.length === 1 && S.accSector[0] === sec ? [] : [sec]; S.selDay[aid] = act.dataset.day; S.expanded[aid]?.add(sec);
        return await accountPage(S.account.account.attendance);
      }
      if (a === 'audit-sector') {
        const acc = S.account, aid = acc.account.id, secs = JSON.parse(act.dataset.secs), oneDay = act.dataset.scope === 'day', k = act.dataset.day || '';
        const mine = acc.items.filter((i) => secs.includes(secOf(i)) && (!oneDay || (i.item_date || '') === k) && i.item_status === 'Não auditado' && !i.nc_count);
        if (!mine.length) return toast('Não há itens pendentes neste setor.', 'error');
        const count = (arr, f) => arr.reduce((m, i) => m.set(f(i), (m.get(f(i)) || 0) + 1), new Map());
        const lines = oneDay ? [...count(mine, secOf)].map(([s, n]) => `• ${s}: ${plural(n, 'item', 'itens')}`) : dayKeys(mine).map((x) => `• ${x ? dayShort(x) : 'Sem data'}: ${plural(mine.filter((i) => (i.item_date || '') === x).length, 'item', 'itens')}`);
        const rest = oneDay ? pendSectors(acc, k).map(([s]) => s).filter((s) => !secs.includes(s)) : [];
        const what = `${secsLabel(secs)}${oneDay ? ` ${k ? `de ${dayShort(k)}` : 'sem data'}` : ''}`;
        if (!(await confirmDialog(`Auditar ${what}`, `${plural(mine.length, 'item pendente sem NC passa', 'itens pendentes sem NC passam')} a "Auditado"${oneDay ? '' : ', em todos os dias da conta'}:\n${lines.join('\n')}\n\nOs itens com NC seguem o fluxo da NC. ${rest.length ? `Não ${rest.length === 1 ? 'muda' : 'mudam'}: ${listAnd(rest)}.` : 'Os outros setores não mudam.'}`, oneDay ? 'Auditar só este filtro' : 'Auditar o setor'))) return;
        const r = await post(`/api/accounts/${aid}/sectors/audit`, { sectors: secs, ...(oneDay ? { day: k || 'sem-data' } : {}) }); await render();
        return toast(`${what}: ${plural(r.checked, 'item auditado', 'itens auditados')}.${oneDay && r.days_closed.length ? ' O dia ficou completo.' : ''}`, 'ok', { label: 'Desfazer', ms: 20000, run: async () => {
          try { const u = await post(`/api/accounts/${aid}/sectors/undo`, { token: r.undo }); await render(); toast(`Auditoria desfeita: ${plural(u.reopened, 'item voltou', 'itens voltaram')} para pendente.`); } catch (x) { toast(x.message, 'error'); }
        } });
      }
      if (a === 'conclude') {
        const acc = S.account; const pend = acc.items.filter((i) => i.item_status === 'Não auditado' && !i.nc_count).length;
        const filt = S.accSector?.length ? `ATENÇÃO: há filtro de setor ligado (${listAnd(S.accSector)}), mas esta ação audita TODOS os setores da conta. Para auditar só o filtro, use o botão do setor.\n\n` : '';
        if (!(await confirmDialog('Auditar conta completa', `${filt}${pend} item(ns) pendente(s) sem NC, de todos os dias, passam a "Auditado". A conta sai da etapa 1 e volta só se chegarem itens novos.`, 'Auditar conta completa'))) return;
        const r = await post(`/api/accounts/${id}/conclude`, {}); await render(); return toast(`Auditoria concluída: ${r.checked} item(ns) auditado(s).`, 'ok', { label: 'Ir para A encaminhar', run: () => go('fluxo/encaminhar') });
      }
      if (a === 'delete-record') return deleteRecordModal(act.dataset.kind, id);
      if (a === 'open-nc') return ncDetail(id);
      if (a === 'sector-edit') return sectorModal(id);
      if (a === 'del-approve') { if (!(await confirmDialog('Autorizar exclusão', 'O registro sai das listas e dos indicadores e fica guardado em "Registros excluídos", com o seu nome como autorizador.', 'Autorizar exclusão', true))) return; await post(`/api/deletions/${id}/decide`, { approve: true }); await render(); return toast('Exclusão autorizada.'); }
      if (a === 'del-refuse') {
        modal('Recusar exclusão', '<form id="rfForm"><div class="field"><label for="rf1">Motivo da recusa *</label><textarea id="rf1" required></textarea></div></form>', { foot: '<button class="btn" data-act="close">Cancelar</button><button class="btn primary" form="rfForm">Recusar</button>' });
        $('#rfForm').addEventListener('submit', async (ev) => { ev.preventDefault(); try { await post(`/api/deletions/${id}/decide`, { approve: false, note: $('#rf1').value }); closeModal(); await render(); toast('Solicitação recusada.'); } catch (err) { toast(err.message, 'error'); } });
        return;
      }
      if (a === 'matmed') { const ty = act.dataset.type; const r = await post(`/api/account-items/${id}/matmed`, { type: ty }); await refreshView(); return toast(`Classificado como ${ty === 'Medicamentos' ? 'medicamento' : 'material'}${r.changed > 1 ? ` (${r.changed} itens com o mesmo código)` : ''}. As próximas importações já vêm assim.`); }
      if (a === 'missing-keep' || a === 'missing-remove') {
        if (a === 'missing-remove' && !(await confirmDialog('Remover item da conta', 'O item não consta no último PDF e será removido da conta. A remoção fica registrada no histórico.', 'Remover item', true))) return;
        await post(`/api/account-items/${id}/missing`, { action: a === 'missing-remove' ? 'remove' : 'keep' }); await refreshView(); return toast(a === 'missing-remove' ? 'Item removido da conta.' : 'Item mantido na conta.');
      }
      if (a === 'bulk-group') { const ids = act.dataset.ids.split(',').map(Number); const r = await post('/api/audit/items-status', { item_ids: ids }); await render(); return toast(`${r.changed} item(ns) conferido(s).`); }
      if (a === 'filter-save') return saveFilterModal(act.dataset.scope);
      if (a === 'filter-delete') {
        if (!(await confirmDialog('Excluir filtro', 'O filtro salvo sai de "Meus filtros". Os dados não são alterados.', 'Excluir filtro', true))) return;
        await api('/api/filters/' + id, { method: 'DELETE' }); await loadFilters(); S.activeFilter = null; toast('Filtro excluído.'); return render();
      }
      if (a === 'item-ncs') { const n = S.account.ncs.find((x) => x.account_item_id === id); return n && ncDetail(n.id); }
      if (a === 'mark') { await post('/api/audit/item-status', { item_id: id, status: act.dataset.status }); await refreshView(); return toast(act.dataset.status === 'Auditado sem NC' ? 'Item conferido.' : 'Item voltou para pendente.'); }
      if (a === 'expand-all' || a === 'collapse-all') { const acc = S.account, aid = acc.account.id, all = a === 'expand-all'; const sd = S.selDay[aid];
        if (S.accView === 'date' && sd !== undefined && sd !== '*') { const map = (S.typeOpen[aid] ||= {}); for (const t of PTYPES) map[`date|${sd}|${t}`] = all; $('#groups').innerHTML = renderItemsView(acc); return; }
        if (S.accView === 'sector') S.expanded[aid] = new Set(all ? groupNames(acc.items) : []); else S.expandedDays[aid] = new Set(all ? dayKeys(acc.items) : []); $('#groups').innerHTML = renderItemsView(acc); return; }
      if (a === 'delete-account') return deleteAccountModal(id, act.dataset.att, act.dataset.patient);
      if (a === 'logout') return logout();
      if (a === 'change-password') return changePasswordScreen(false);
      if (a === 'loose-names') return looseNamesModal();
      if (a === 'user-new') return userModal(null);
      if (a === 'user-edit') return userModal(id);
      if (a === 'user-reset') return resetPasswordModal(id);
      if (a === 'trash-restore') { await post(`/api/trash/${id}/restore`); closeModal(); await render(); return toast(`Conta ${act.dataset.att} restaurada com todas as análises.`, 'ok', { label: 'Abrir conta', run: () => openAccount(act.dataset.att) }); }
      if (a === 'trash-purge') {
        if (!(await confirmDialog('Excluir definitivamente', `Atendimento ${act.dataset.att}\n\nItens, ocorrências, tratativas e anexos desta conta serão apagados e não poderão ser recuperados. O registro de quem excluiu e por quê permanece.`, 'Excluir definitivamente', true))) return;
        await post(`/api/trash/${id}/purge`); await render(); return toast('Conta excluída definitivamente.');
      }
      if (a === 'trash-empty') {
        if (!(await confirmDialog('Esvaziar lixeira', 'Todas as contas da lixeira serão excluídas definitivamente, com seus anexos. Esta ação não pode ser desfeita.', 'Esvaziar lixeira', true))) return;
        const r = await post('/api/trash/empty'); await render(); return toast(`${r.purged} conta(s) excluída(s) definitivamente.`);
      }
    } catch (err) { return toast(err.message, 'error'); }
    return;
  }
  const tb = e.target.closest('[data-tblock]');
  if (tb && S.account) { const map = (S.typeOpen[S.account.account.id] ||= {}); const key = tb.dataset.tblock; map[key] = tb.getAttribute('aria-expanded') !== 'true'; $('#groups').innerHTML = renderItemsView(S.account); return; }
  const dsel = e.target.closest('[data-dsel]');
  if (dsel && S.account) { S.selDay[S.account.account.id] = dsel.dataset.dsel; $('#railDays').innerHTML = railHtml(S.account); $('#groups').innerHTML = renderItemsView(S.account); return; }
  const dayB = e.target.closest('[data-day]:not([data-act])');
  if (dayB && S.account) { const set = S.expandedDays[S.account.account.id]; const k = dayB.dataset.day; set.has(k) ? set.delete(k) : set.add(k); $('#groups').innerHTML = renderItemsView(S.account); return; }
  const grp = e.target.closest('[data-group]');
  if (grp && S.account) { const set = S.expanded[S.account.account.id]; const g = grp.dataset.group; set.has(g) ? set.delete(g) : set.add(g); $('#groups').innerHTML = renderItemsView(S.account); return; }
  if (e.target.closest('input,textarea,select,label,a')) return;
  const nc = e.target.closest('[data-nc]');
  if (nc) return ncDetail(Number(nc.dataset.nc));
  const op = e.target.closest('[data-open]');
  if (op) { closeModal(); $('#searchPop').hidden = true; return openAccount(op.dataset.open); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { $('#searchPop').hidden = true; if ($('#modalRoot .dialog')) requestClose(); }
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); $('#globalQ').focus(); }
  if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); $('#globalQ').focus(); $('#globalQ').select(); }
  if (e.key === 'Enter' && e.target.matches('tr.click')) e.target.click();
});

// Busca global
const gq = $('#globalQ'), pop = $('#searchPop');
gq.addEventListener('input', debounce(async () => {
  const q = gq.value.trim();
  if (!q) { pop.hidden = true; return; }
  const rows = await api('/api/accounts?limit=8&q=' + encodeURIComponent(q));
  pop.innerHTML = rows.length ? rows.map((a) => `<button type="button" data-open="${esc(a.attendance)}"><span class="att">${esc(a.attendance)}</span><span class="who">${esc(a.patient)}</span>${tag(a.audit_status)}</button>`).join('') : `<div class="empty-s">Nenhuma conta encontrada para "${esc(q)}".</div>`;
  pop.hidden = false;
}, 200));
$('#globalSearch').addEventListener('submit', (e) => { e.preventDefault(); const first = pop.querySelector('[data-open]'); if (first) first.click(); });
document.addEventListener('click', (e) => { if (!e.target.closest('#globalSearch')) pop.hidden = true; });
$('#quickNew').addEventListener('click', () => (can('accounts.manage') ? newAccountModal() : null));
$('#topImport').addEventListener('click', () => (can('accounts.manage') ? importModal() : null));
$('#bellBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleBellPop(); });
document.addEventListener('click', (e) => { if (!e.target.closest('#bellPop,#bellBtn')) $('#bellPop')?.remove(); });
$('#menuBtn').addEventListener('click', () => $('#side').classList.toggle('open'));

boot();
