'use strict';
// Lumen 2.6.5 — Eficiência da auditoria: ranking, prazos, qualidade, produtividade e cobertura por auditor.
// Carregado depois do gestao.js: usa os mesmos auxiliares (api, esc, money, ic, toast, S, $, $$, modal, plural, g*).

const AE_TABS = [['ranking', 'Ranking'], ['prazos', 'Prazos'], ['qualidade', 'Qualidade'], ['produtividade', 'Produtividade'], ['cobertura', 'Cobertura']];
const aeKeys = ['from', 'to', 'sector', 'insurer', 'atype'];
const aeH = (v) => (v == null ? '—' : `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h`);
const aeP = (v) => (v == null ? '—' : `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
const aeN = (v) => (v == null ? '—' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 }));
const aeInit = (name) => esc(String(name || '?').trim().charAt(0).toUpperCase());
const aeMedal = (n) => `<span class="ae-pos p${n <= 3 ? n : 0}">${n}</span>`;
const AE_TYPES = [['', 'Todos'], ['enfermeiros', 'Enfermeiros'], ['medicos', 'Médicos'], ['outros', 'Outros']];

function aePeriodTitle(F) {
  const mn = (mk) => { const s = gMonthName(mk); return s.charAt(0).toUpperCase() + s.slice(1); };
  if (F.from && F.to && F.from.slice(0, 7) === F.to.slice(0, 7)) return { head: mn(F.from.slice(0, 7)), text: `${fmtDay(F.from)} a ${fmtDay(F.to)}` };
  if (!F.from && !F.to) return { head: 'Todo o período', text: 'todo o período' };
  return { head: `${F.from ? fmtDay(F.from) : 'início'} a ${F.to ? fmtDay(F.to) : 'hoje'}`, text: `${F.from ? fmtDay(F.from) : 'início'} a ${F.to ? fmtDay(F.to) : 'hoje'}` };
}

/** Colunas de cada guia: [rótulo, função da linha, valor da média da equipe, alinhamento à direita?] */
function aeCols(tab, d) {
  const T = d.team;
  const nm = (o) => `<button type="button" class="ae-name" data-ficha="${esc(o.auditor)}"><span class="ae-av">${aeInit(o.auditor)}</span>${esc(o.auditor)}<small>${esc(o.type)}</small></button>`;
  if (tab === 'prazos') return [['Auditor', nm], ['Até encaminhar (mediana)', (o) => aeH(o.fwd_median_h), aeH(T.fwd_median_h), 1], ['Para validar (mediana)', (o) => aeH(o.val_median_h), aeH(T.val_median_h), 1],
    [`Validadas em até ${d.validation_hours} h úteis`, (o) => aeP(o.val_within_pct), aeP(T.val_within_pct), 1], ['Fora do prazo', (o) => `${o.val_late} de ${o.val_total}`, '—', 1]];
  if (tab === 'qualidade') return [['Auditor', nm], ['Solucionadas', (o) => aeP(o.solved_pct), aeP(T.solved_pct), 1], ['Glosadas', (o) => `${o.glosa_qty} · ${money(o.glosa_value)}`, '—', 1],
    ['Devolvidas pelo setor', (o) => `${o.returned} (${aeP(o.returned_pct)})`, aeP(T.returned_pct), 1], ['Exclusões solicitadas', (o) => o.del_req, '—', 1], ['Valor médio por NC', (o) => money(o.avg_value), money(T.avg_value), 1], ['Gravidade alta', (o) => `${o.high} (${aeP(o.high_pct)})`, '—', 1]];
  if (tab === 'produtividade') return [['Auditor', nm], ['Itens auditados', (o) => gNum(o.items_audited), aeN(T.items_audited), 1], ['NCs registradas', (o) => gNum(o.qty), aeN(T.qty), 1], ['NCs por 100 itens', (o) => aeN(o.nc_per_100), aeN(T.nc_per_100), 1]];
  return [['Auditor', nm], ['Setores auditados', (o) => o.sectors, aeN(T.sectors), 1], ['Convênios', (o) => o.insurers, '—', 1], ['Dias com NC registrada', (o) => o.days_active, aeN(T.days_active), 1],
    ['Dias sem registrar NC', (o) => (o.days_since_last == null ? '—' : o.days_since_last), '—', 1]];
}

function aeRanking(d) {
  const k = d.kpis, tv = k.value || 0;
  const side = (cls, label, qty, val) => `<div class="ae-kpi ${cls}"><small>${label}</small><b>${gNum(qty)}</b><span>${money(val)}${tv ? ` · ${aeP(tv ? (100 * val) / tv : 0)}` : ''}</span></div>`;
  return `<div class="ae-grid"><section class="surface"><div class="table-wrap"><table class="ae-table"><thead><tr><th>Posição</th><th>Auditor</th><th class="n">Setores auditados</th><th class="n">Qtd. NC</th><th class="n">Valor de NC</th><th class="n">Participação</th><th>Resolução (valor)</th></tr></thead><tbody>
    ${d.rows.map((o) => `<tr><td>${aeMedal(o.rank)}</td><td><button type="button" class="ae-name" data-ficha="${esc(o.auditor)}"><span class="ae-av">${aeInit(o.auditor)}</span>${esc(o.auditor)}<small>${esc(o.type)}</small></button></td><td class="n">${o.sectors}</td><td class="n">${gNum(o.qty)}</td><td class="n money">${money(o.value)}</td><td class="n">${aeP(o.share_pct)}</td>
      <td><div class="ae-bar" title="${money(o.solved_value)} resolvidos de ${money(o.value)}"><i style="width:${Math.min(100, o.resolution_pct)}%"></i></div><small>${aeP(o.resolution_pct)}</small></td></tr>`).join('') || '<tr><td colspan="7"><div class="empty"><b>Nenhuma NC nos filtros</b>Mude o período ou os filtros.</div></td></tr>'}
    </tbody>${d.rows.length ? `<tfoot><tr><td></td><td><b>Total</b><small class="sub">${plural(k.sectors, 'setor distinto', 'setores distintos')}</small></td><td class="n">${k.sectors}</td><td class="n"><b>${gNum(k.qty)}</b></td><td class="n money"><b>${money(k.value)}</b></td><td class="n">100%</td><td><small>${aeP(k.value ? (100 * k.solved_value) / k.value : 0)}</small></td></tr></tfoot>` : ''}</table></div></section>
    <aside class="ae-side">${side('', 'Total de NCs', k.qty, k.value)}${side('good', 'Resolvidas', k.solved_qty, k.solved_value)}${side('warn', 'Pendentes', k.pend_qty, k.pend_value)}${side('info', 'Em auditoria', k.valid_qty, k.valid_value)}</aside></div>
    <p class="ae-note">Pendentes: a encaminhar e em correção pelos setores. Em auditoria: aguardando validação. As NCs são contadas para quem as registrou.</p>`;
}

function aeTable(tab, d) {
  const cols = aeCols(tab, d);
  const note = { prazos: `Tempos em horas úteis. "Até encaminhar" vai do registro da NC ao encaminhamento ao setor; "para validar", da resposta do setor à validação.`, qualidade: 'Devolvida pelo setor: NC que voltou para correção ao menos uma vez.', produtividade: 'Itens auditados = marcações "sem NC" feitas no período mais os itens com NC. Marcações antigas sem registro de quem fez não entram.', cobertura: 'Setores e convênios em que o auditor registrou NC no período.' }[tab];
  return `<section class="surface"><div class="table-wrap"><table class="ae-table"><thead><tr>${cols.map(([l, , , r]) => `<th class="${r ? 'n' : ''}">${esc(l)}</th>`).join('')}</tr></thead><tbody>
    ${d.rows.map((o) => `<tr>${cols.map(([, f, , r]) => `<td class="${r ? 'n' : ''}">${f(o)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}"><div class="empty"><b>Nenhuma NC nos filtros</b></div></td></tr>`}
    </tbody>${d.rows.length > 1 ? `<tfoot><tr>${cols.map(([l, , t, r], i) => `<td class="${r ? 'n' : ''}">${i === 0 ? '<b>Média da equipe</b>' : t}</td>`).join('')}</tr></tfoot>` : ''}</table></div></section><p class="ae-note">${note}</p>`;
}

function aeFicha(d, name) {
  const o = d.rows.find((x) => x.auditor === name); if (!o) return;
  const T = d.team;
  const row = (l, v, t) => `<div class="ae-fr"><span>${l}</span><b>${v}</b><small>equipe: ${t}</small></div>`;
  const max = Math.max(1, ...o.monthly.map((m) => m.value));
  modal(`${o.auditor} · ${o.rank}º lugar`, `<div class="ae-ficha">
    <div class="facts"><div><small>Qtd. NC</small><b>${gNum(o.qty)}</b></div><div><small>Valor de NC</small><b class="money">${money(o.value)}</b></div><div><small>Participação</small><b>${aeP(o.share_pct)}</b></div><div><small>Resolução (valor)</small><b>${aeP(o.resolution_pct)}</b></div></div>
    <h4>Prazos</h4>${row('Até encaminhar (mediana)', aeH(o.fwd_median_h), aeH(T.fwd_median_h))}${row('Para validar (mediana)', aeH(o.val_median_h), aeH(T.val_median_h))}${row(`Validadas em até ${d.validation_hours} h úteis`, aeP(o.val_within_pct), aeP(T.val_within_pct))}
    <h4>Qualidade</h4>${row('Solucionadas', aeP(o.solved_pct), aeP(T.solved_pct))}${row('Devolvidas pelo setor', aeP(o.returned_pct), aeP(T.returned_pct))}${row('Valor médio por NC', money(o.avg_value), money(T.avg_value))}${row('Exclusões solicitadas', o.del_req, '—')}
    <h4>Produtividade</h4>${row('Itens auditados', gNum(o.items_audited), aeN(T.items_audited))}${row('NCs por 100 itens', aeN(o.nc_per_100), aeN(T.nc_per_100))}
    <h4>Cobertura</h4>${row('Setores auditados', o.sectors, aeN(T.sectors))}${row('Dias com NC registrada', o.days_active, aeN(T.days_active))}<p class="ae-note">${esc(o.sector_list.join(', '))}</p>
    <h4>Evolução mensal (valor de NC)</h4><div class="ae-months">${o.monthly.map((m) => `<div class="ae-m"><i style="height:${Math.max(4, (100 * m.value) / max)}%" title="${money(m.value)}"></i><small>${m.month.slice(5)}/${m.month.slice(2, 4)}</small><b>${m.qty}</b></div>`).join('') || '<span class="muted">Sem NCs no período.</span>'}</div></div>`, { wide: true });
}

/** Tela cheia: cartaz do ranking, pronto para projetar ou salvar em PDF. */
function aePoster(d, F) {
  const per = aePeriodTitle(F), k = d.kpis;
  const logo = S.logo ? `<img src="/uploads/${encodeURIComponent(S.logo)}" alt="Hospital e Maternidade Natus Lumine">` : '<b class="g-ph-name">Hospital e Maternidade Natus Lumine</b>';
  const trophy = '<svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="#E8C20D" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4h10v5a5 5 0 01-10 0V4zM7 6H4v1a3 3 0 003 3M17 6h3v1a3 3 0 01-3 3M12 14v4M8 21h8M9 18h6"/></svg>';
  const el = document.createElement('div'); el.className = 'pz-overlay'; el.id = 'pzOverlay';
  el.innerHTML = `<div class="pz-bar g-noprint"><button class="btn primary" id="pzPrint">${ic('download')}Imprimir ou salvar em PDF</button><button class="btn" id="pzClose">Fechar</button></div>
    <div class="pz-page"><header class="pz-head"><div class="pz-t">${trophy}<div><h1>Ranking de Auditores – ${esc(per.head)}</h1><p>Período: ${esc(per.text)}${F.atype ? ` · ${esc(AE_TYPES.find((t) => t[0] === F.atype)[1])}` : ''}${F.sector ? ` · ${esc(F.sector)}` : ''}</p></div></div><div class="pz-logo">${logo}</div></header>
    <div class="pz-podium">${d.podium.map((p, i) => `<div class="pz-card c${i}"><div class="pz-lab">${esc(p.label)}</div><div class="pz-av">${aeInit(p.auditor)}</div><div class="pz-who">${esc(p.auditor || '—')}</div><div class="pz-main">${p.money ? money(p.main) : esc(p.main)}</div><small>${esc(p.sub)}</small></div>`).join('')}</div>
    <div class="pz-body"><table class="ae-table pz-table"><thead><tr><th>Posição</th><th>Auditor</th><th class="n">Setores auditados</th><th class="n">Qtd. NC</th><th class="n">Valor de NC</th><th class="n">Participação</th><th>Resolução (valor)</th></tr></thead><tbody>
      ${d.rows.map((o) => `<tr><td>${aeMedal(o.rank)}</td><td><span class="ae-av">${aeInit(o.auditor)}</span> ${esc(o.auditor)}</td><td class="n">${o.sectors}</td><td class="n">${gNum(o.qty)}</td><td class="n">${money(o.value)}</td><td class="n">${aeP(o.share_pct)}</td><td><div class="ae-bar"><i style="width:${Math.min(100, o.resolution_pct)}%"></i></div><small>${aeP(o.resolution_pct)}</small></td></tr>`).join('')}
      </tbody><tfoot><tr><td></td><td><b>Total</b> · ${plural(k.sectors, 'setor distinto', 'setores distintos')}</td><td class="n">${k.sectors}</td><td class="n"><b>${gNum(k.qty)}</b></td><td class="n"><b>${money(k.value)}</b></td><td class="n">100%</td><td></td></tr></tfoot></table>
      <aside class="pz-side">${[['', 'Total de NCs', k.qty, k.value], ['good', 'Resolvidas', k.solved_qty, k.solved_value], ['warn', 'Pendentes', k.pend_qty, k.pend_value], ['info', 'Em auditoria', k.valid_qty, k.valid_value]].map(([c, l, q, v]) => `<div class="ae-kpi ${c}"><small>${l}</small><b>${gNum(q)}</b><span>${money(v)}${k.value ? ` · ${aeP((100 * v) / k.value)}` : ''}</span></div>`).join('')}</aside></div>
    <footer class="pz-foot">Gerência Financeira · Hospital e Maternidade Natus Lumine · emitido em ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })}</footer></div>`;
  document.body.appendChild(el); document.body.classList.add('pz-open');
  const close = () => { el.remove(); document.body.classList.remove('pz-open'); document.removeEventListener('keydown', esc2); };
  const esc2 = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', esc2);
  $('#pzClose').onclick = close; $('#pzPrint').onclick = () => window.print();
}

async function auditEfPage() {
  const F = (S.audEf ||= { ...gPresets().mes, sector: '', insurer: '', atype: '', tab: 'ranking' });
  await gLoadLogo();
  const d = await api('/api/auditoria/eficiencia?' + gQuery(F, aeKeys));
  const tab = AE_TABS.some(([k]) => k === F.tab) ? F.tab : 'ranking';
  const per = aePeriodTitle(F);
  $('#content').innerHTML = `
  <div class="page-head"><div><h2>Eficiência da auditoria</h2><p>${d.full ? 'Comparativo dos auditores' : 'Sua ficha de auditor'} em ${esc(per.text)}. Clique no nome para abrir a ficha.</p></div>
    <div class="row"><button class="btn" id="aeXls">${ic('download')}Exportar Excel</button><button class="btn primary" id="aeFull">${ic('chart')}Tela cheia / PDF</button></div></div>
  <section class="surface ind-filters">${gPeriodBar(F, 'ae')}
    <select class="select" id="aeSector" aria-label="Setor"><option value="">Todos os setores</option>${d.sectors.map((x) => `<option ${x === F.sector ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
    <select class="select" id="aeInsurer" aria-label="Convênio"><option value="">Todos os convênios</option>${d.insurers.map((x) => `<option ${x === F.insurer ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
    <div class="ind-atype"><span>Auditor:</span><div class="seg" id="aeType" role="group" aria-label="Profissão do auditor">${AE_TYPES.map(([v, l]) => `<button type="button" data-v="${v}" class="${F.atype === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>${F.sector || F.insurer || (F.atype && F.atype !== AE_TYPES[0][0]) ? '<button class="btn sm ghost" type="button" id="aeClear">Limpar filtros</button>' : ''}</section>
  <nav class="subtabs ae-tabs" aria-label="Guias">${AE_TABS.map(([k, l]) => `<button type="button" data-tab="${k}" class="${tab === k ? 'on' : ''}" ${tab === k ? 'aria-current="page"' : ''}>${l}</button>`).join('')}</nav>
  ${tab === 'ranking' ? aeRanking(d) : aeTable(tab, d)}`;
  const again = () => auditEfPage().catch((e) => toast(e.message, 'error'));
  gPeriodBind(F, 'ae', again);
  $('#aeClear')?.addEventListener('click', () => { F.sector = ''; F.insurer = ''; F.atype = AE_TYPES[0][0]; again(); });
  $('#aeSector').onchange = (e) => { F.sector = e.target.value; again(); };
  $('#aeInsurer').onchange = (e) => { F.insurer = e.target.value; again(); };
  $('#aeType').onclick = (e) => { const b = e.target.closest('button'); if (b) { F.atype = b.dataset.v; again(); } };
  $$('.ae-tabs [data-tab]').forEach((b) => b.addEventListener('click', () => { F.tab = b.dataset.tab; again(); }));
  $$('#content [data-ficha]').forEach((b) => b.addEventListener('click', () => aeFicha(d, b.dataset.ficha)));
  $('#aeXls').onclick = () => gDownloadXlsx('/api/auditoria/eficiencia/export?' + gQuery(F, aeKeys), $('#aeXls'));
  $('#aeFull').onclick = () => aePoster(d, F);
}
