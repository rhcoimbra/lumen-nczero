'use strict';
// Lumen 2.5 — Indicadores de Eficiência, Relatório mensal de NCs, Apresentação semanal e cadastros de feriados e logomarca.
// Carregado depois do app.js: usa os mesmos auxiliares (api, post, esc, money, ic, toast, go, S, can, fmtDT, fmtDay, plural, $, $$).

const gDur = (m) => {
  m = Math.round(Number(m) || 0);
  if (m <= 0) return '0 min';
  const h = Math.floor(m / 60), mm = m % 60;
  if (h >= 48) return `${Math.floor(h / 24)} d ${h % 24} h`;
  return h ? `${h} h${mm ? ` ${mm} min` : ''}` : `${mm} min`;
};
const gNum = (v) => Number(v || 0).toLocaleString('pt-BR');
const gPct = (v) => `${Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const gMonthName = (mk) => { const [y, m] = String(mk).split('-').map(Number); return ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'][m - 1] + ' de ' + y; };
const gMon = (i) => ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][i];
const gToday = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const gAddDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const gMonthStart = (d) => d.slice(0, 8) + '01';
const gPrevMonth = (d) => { const [y, m] = d.slice(0, 7).split('-').map(Number); const pm = m === 1 ? 12 : m - 1, py = m === 1 ? y - 1 : y; const last = new Date(Date.UTC(py, pm, 0)).getUTCDate(); const mk = `${py}-${String(pm).padStart(2, '0')}`; return { from: `${mk}-01`, to: `${mk}-${String(last).padStart(2, '0')}` }; };
const gPresets = () => { const t = gToday(); return { mes: { from: gMonthStart(t), to: t }, ant: gPrevMonth(t), '30': { from: gAddDays(t, -29), to: t }, tudo: { from: '', to: '' } }; };
const gPresetOf = (F) => Object.entries(gPresets()).find(([, p]) => p.from === F.from && p.to === F.to)?.[0] || '';
const gQuery = (F, keys) => { const q = new URLSearchParams(); for (const k of keys) if (F[k]) q.set(k, F[k]); return q.toString(); };

async function gDownloadXlsx(url, btn) {
  if (btn) btn.disabled = true;
  try {
    const r = await api(url);
    const bin = atob(r.base64), arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const href = URL.createObjectURL(new Blob([arr], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a'); a.href = href; a.download = r.filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 2000);
    toast('Excel gerado.');
  } catch (e) { toast(e.message, 'error'); } finally { if (btn) btn.disabled = false; }
}

/** Cabeçalho e rodapé que só aparecem na impressão/PDF: logomarca do Natus (ou o nome do hospital) e a assinatura da Gerência Financeira. */
function gPrintHead(title, sub) {
  const logo = S.logo ? `<img src="/uploads/${encodeURIComponent(S.logo)}" alt="Hospital e Maternidade Natus Lumine">` : '<b class="g-ph-name">Hospital e Maternidade Natus Lumine</b>';
  return `<div class="g-ph">${logo}<div><h2>${esc(title)}</h2><p>${esc(sub)}</p></div></div>`;
}
const gPrintFoot = () => `<div class="g-pf">Gerência Financeira · Hospital e Maternidade Natus Lumine · emitido em ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })}</div>`;
async function gLoadLogo() { try { S.logo = (await api('/api/settings')).logo_file || ''; } catch (_) { S.logo = ''; } }

/** Filtros de período (atalhos + datas) reutilizados pelas telas. */
function gPeriodBar(F, id) {
  const p = gPresetOf(F);
  return `<div class="seg" id="${id}Preset">${[['mes', 'Mês atual'], ['ant', 'Mês anterior'], ['30', '30 dias'], ['tudo', 'Tudo']].map(([k, l]) => `<button type="button" data-v="${k}" class="${p === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <label class="ind-date">De <input class="input" type="date" id="${id}From" value="${esc(F.from)}"></label><label class="ind-date">até <input class="input" type="date" id="${id}To" value="${esc(F.to)}"></label>`;
}
function gPeriodBind(F, id, again) {
  $(`#${id}Preset`).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { Object.assign(F, gPresets()[b.dataset.v]); again(); } });
  $(`#${id}From`).addEventListener('change', (e) => { F.from = e.target.value; again(); });
  $(`#${id}To`).addEventListener('change', (e) => { F.to = e.target.value; again(); });
}

// ---------------- Indicadores de Eficiência ----------------
async function efficiencyPage() {
  const F = (S.eff ||= { ...gPresets().mes, sector: '', insurer: '', auditor: '' });
  const keys = ['from', 'to', 'sector', 'insurer', 'auditor'];
  const d = await api('/api/efficiency?' + gQuery(F, keys));
  const k = d.kpis, st = d.setor;
  const sel = (id, label, list, val) => `<select class="select" id="${id}" aria-label="${label}"><option value="">${label}: todos</option>${list.map((x) => `<option ${x === val ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
  const tone = st.n ? (st.within_pct >= 90 ? 'good' : st.within_pct >= 70 ? 'warn' : 'bad') : '';
  const calendar = d.sla_mode === 'relogio'
    ? `${d.sector_hours} horas corridas, sem contar sábados, domingos e feriados`
    : `${d.sector_hours} horas úteis, só dentro do expediente`;
  $('#content').innerHTML = `
  <div class="page-head"><div><h2>Indicadores de Eficiência</h2><p>Quanto tempo cada etapa leva e se os prazos estão sendo cumpridos. Os indicadores de valores ficam em Indicadores financeiros.</p></div>
    <div class="row g-noprint"><button class="btn" id="effXls">${ic('download')}Exportar Excel</button></div></div>
  <section class="surface ind-filters g-noprint">${gPeriodBar(F, 'ef')}${sel('efSector', 'Setor', d.sectors, F.sector)}${sel('efInsurer', 'Convênio', d.insurers, F.insurer)}${d.scoped ? '' : sel('efAuditor', 'Auditor', d.auditors, F.auditor)}${F.sector || F.insurer || F.auditor ? '<button class="btn sm ghost" id="efClear">Limpar filtros</button>' : ''}</section>
  <section class="g-sla ${tone}">
    <div class="g-sla-main"><span class="g-sla-tag">${ic('clock')}Prazo do setor</span><h3>${esc(calendar)}</h3>
      <p>Conta do encaminhamento até o setor informar a correção. Sexta às 18h vence segunda às 18h. NC enviada em sábado, domingo ou feriado começa a contar na primeira hora do dia útil seguinte.</p></div>
    <div class="g-sla-nums">
      <div><b>${st.n ? gPct(st.within_pct) : '—'}</b><span>responderam no prazo</span></div>
      <div><b>${st.n ? gDur(st.avg) : '—'}</b><span>tempo médio do setor</span></div>
      <div class="${k.overdue_open ? 'bad' : ''}"><b>${k.overdue_open}</b><span>${k.overdue_open === 1 ? 'vencida em aberto' : 'vencidas em aberto'} (de ${k.open_setor} com o setor)</span></div>
      <div><b>${gPct(k.returned_pct)}</b><span>voltaram ao setor para retrabalho</span></div>
    </div></section>
  <section class="surface"><div class="s-head"><div><h3>Tempo por etapa</h3><p>Meta de cada etapa. Etapas da auditoria contam só dentro do expediente (${esc(String(d.work.start))} às ${esc(String(d.work.end))}, dias úteis).</p></div></div>
    <div class="g-stages">${d.stages.map((s) => { const isSetor = s.key === 'S'; const t = s.n ? (s.within_pct >= 90 ? 'good' : s.within_pct >= 70 ? 'warn' : 'bad') : ''; return `<div class="g-stage${isSetor ? ' sector' : ''} ${t}"><span class="g-stage-l">${esc(s.label)}</span><b class="g-stage-v">${s.n ? gDur(s.avg) : '—'}</b><span class="g-stage-s">média de ${plural(s.n, 'registro', 'registros')} · mediana ${s.n ? gDur(s.median) : '—'}</span><div class="g-bar"><i style="width:${s.within_pct}%"></i></div><span class="g-stage-s">${s.n ? `${gPct(s.within_pct)} dentro da meta de ${isSetor ? d.sector_hours + ' h' : d.stage_hours + ' h'}` : 'Sem registros no período'}</span></div>`; }).join('')}</div>
    <div class="g-total">Tempo total, da auditoria à conclusão: <b>${d.total.n ? gDur(d.total.avg) : '—'}</b> em média (${plural(d.total.n, 'NC concluída', 'NCs concluídas')}).</div></section>
    <section class="surface"><div class="s-head"><div><h3>Por setor</h3><p>Ordenado pelas vencidas em aberto.</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>Setor</th><th class="n">NCs</th><th class="n">Respondidas</th><th>No prazo</th><th class="n">Tempo médio</th><th class="n">Em aberto</th><th class="n">Vencidas</th><th class="n">Devolvidas</th></tr></thead><tbody>${d.by_sector.length ? d.by_sector.map((r) => `<tr><td><b>${secTxt(r.label)}</b></td><td class="n">${r.qty}</td><td class="n">${r.answered}</td><td>${r.answered ? `<div class="g-mini"><i style="width:${r.within_pct}%" class="${r.within_pct >= 90 ? 'ok' : r.within_pct >= 70 ? 'mid' : 'low'}"></i></div><span class="sub">${gPct(r.within_pct)}</span>` : '<span class="muted">—</span>'}</td><td class="n">${r.answered ? gDur(r.avg_min) : '—'}</td><td class="n">${r.open}</td><td class="n ${r.overdue ? 'g-late' : ''}">${r.overdue}</td><td class="n">${r.returns}</td></tr>`).join('') : '<tr><td colspan="8" class="muted" style="padding:22px">Nenhuma NC nos filtros.</td></tr>'}</tbody></table></div></section>
  <div class="cols g-cols2">
      <section class="surface"><div class="s-head"><div><h3>Vencidas em aberto</h3><p>As mais atrasadas primeiro.</p></div></div><div class="s-body">${d.overdue.length ? `<ul class="g-list">${d.overdue.map((o) => `<li><button type="button" class="linkish" data-nc="${o.id}"><b>#${o.id}</b> ${esc(o.sector)}</button><span>${esc(o.reason || '')}</span><em>${gDur(o.late_minutes)} de atraso${o.value != null ? ' · ' + money(o.value) : ''}</em></li>`).join('')}</ul>` : '<p class="muted">Nenhuma NC vencida com o setor.</p>'}</div></section>
      <section class="surface"><div class="s-head"><div><h3>Prazo cumprido por mês</h3><p>Respostas do setor dentro de ${d.sector_hours} h.</p></div></div><div class="s-body">${d.by_month.length ? d.by_month.map((m) => `<div class="g-mrow"><span>${gMon(Number(m.month.slice(5)) - 1)}/${m.month.slice(2, 4)}</span><div class="g-mini wide"><i style="width:${m.within_pct}%" class="${m.within_pct >= 90 ? 'ok' : m.within_pct >= 70 ? 'mid' : 'low'}"></i></div><b>${gPct(m.within_pct)}</b><small>${m.within}/${m.answered}</small></div>`).join('') : '<p class="muted">Sem respostas no período.</p>'}</div></section>
  </div>
  <div class="note">O período considera a data da auditoria. "Devolvidas" são NCs que a auditoria devolveu ao setor ao menos uma vez. Prazo e feriados em Configurações.</div>`;
  const again = () => efficiencyPage().catch((e) => toast(e.message, 'error'));
  gPeriodBind(F, 'ef', again);
  $('#efSector').addEventListener('change', (e) => { F.sector = e.target.value; again(); });
  $('#efInsurer').addEventListener('change', (e) => { F.insurer = e.target.value; again(); });
  $('#efAuditor')?.addEventListener('change', (e) => { F.auditor = e.target.value; again(); });
  $('#efClear')?.addEventListener('click', () => { F.sector = F.insurer = F.auditor = ''; again(); });
  $('#effXls').addEventListener('click', (e) => gDownloadXlsx('/api/efficiency/export?' + gQuery(F, keys), e.currentTarget));
}

// ---------------- Relatório mensal de NCs ----------------
function gHeat(c, metric) {
  const max = Math.max(1, ...c.rows.flatMap((r) => c.cols.map((k) => r.cells[k] || 0)));
  const fmt = (v) => (metric === 'qty' ? gNum(v) : money(v));
  return `<div class="table-wrap"><table class="g-heat"><thead><tr><th></th>${c.cols.map((k) => `<th class="n" title="${esc(k)}">${esc(k)}</th>`).join('')}<th class="n">Total</th></tr></thead><tbody>${c.rows.map((r) => `<tr><th scope="row">${esc(r.label)}</th>${c.cols.map((k) => { const v = r.cells[k] || 0, a = v ? 0.1 + 0.8 * (v / max) : 0; return `<td class="n" style="${v ? `background:rgba(0,103,132,${a.toFixed(2)});color:${a > 0.5 ? '#fff' : 'var(--ink)'}` : 'color:var(--ink-3)'}">${v ? fmt(v) : '·'}</td>`; }).join('')}<td class="n"><b>${fmt(r.total)}</b></td></tr>`).join('')}<tr class="g-tot"><th scope="row">Total</th>${c.cols.map((k) => `<td class="n">${fmt(c.col_totals[k] || 0)}</td>`).join('')}<td class="n"><b>${fmt(c.rows.reduce((s, r) => s + r.total, 0))}</b></td></tr></tbody></table></div>`;
}
/** Nome curto para o rótulo do gráfico: frase com só a primeira letra maiúscula, sem ligações (de, da, do...) e, se preciso, com abreviações. O nome completo fica na dica ao passar o mouse. */
const G_ABBR = { justificativa: 'justif.', insuficiente: 'insuf.', lançamento: 'lanç.', prescrição: 'prescr.', devolução: 'devol.', documentação: 'docum.', identificação: 'ident.', administração: 'admin.', medicamentos: 'medic.', medicamento: 'medic.', evolução: 'evol.', assinatura: 'assin.', procedimento: 'proced.', procedimentos: 'proced.', informação: 'info.', informações: 'infos.' };
function gShortLines(label, maxChars, maxLines = 2) {
  const base = String(label || '').toLocaleLowerCase('pt-BR').trim();
  let words = base.split(/\s+/).filter(Boolean);
  if (words.length > 2) words = words.filter((w, i) => i === 0 || !/^(de|da|do|das|dos|e|em|no|na|para|por|a|o)$/.test(w));
  const wrap = (ws) => { const out = []; let cur = ''; for (const w of ws) { if (cur && (cur + ' ' + w).length > maxChars) { out.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; } if (cur) out.push(cur); return out; };
  let lines = wrap(words);
  if (lines.length > maxLines || lines.some((l) => l.length > maxChars)) {
    words = words.map((w) => G_ABBR[w] || (w.length > 11 ? w.slice(0, 9) + '.' : w));
    lines = wrap(words);
  }
  if (lines.length > maxLines) { lines = lines.slice(0, maxLines); lines[maxLines - 1] = lines[maxLines - 1].replace(/\.?$/, '').slice(0, Math.max(1, maxChars - 1)) + '…'; }
  if (lines[0]) lines[0] = lines[0].charAt(0).toLocaleUpperCase('pt-BR') + lines[0].slice(1);
  return lines;
}
function gPareto(list, metric) {
  if (!list.length) return '<p class="muted" style="padding:18px 22px">Sem NCs no período.</p>';
  const W = 760, H = 292, L = 24, R = 44, T = 26, B = 58, cw = (W - L - R) / list.length;
  const val = (r) => (metric === 'qty' ? r.qty : r.value), max = Math.max(1, ...list.map(val));
  const y = (v) => T + (H - T - B) * (1 - v / max), yp = (p) => T + (H - T - B) * (1 - p / 100);
  const pts = list.map((r, i) => `${(L + cw * i + cw / 2).toFixed(1)},${yp(r.cum_pct).toFixed(1)}`).join(' ');
  const fm = (v) => (metric === 'qty' ? gNum(v) : v >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : gNum(Math.round(v)));
  const maxChars = Math.max(8, Math.floor((cw - 6) / 5.6));
  return `<svg class="g-pareto" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de Pareto dos motivos de NC"><title>Pareto dos motivos</title>
    ${[0, 50, 100].map((p) => `<line x1="${L}" x2="${W - R}" y1="${yp(p)}" y2="${yp(p)}" class="g-grid"/><text x="${W - R + 8}" y="${yp(p) + 3.5}" class="g-ax">${p}%</text>`).join('')}
    <line x1="${L}" x2="${W - R}" y1="${yp(80)}" y2="${yp(80)}" class="g-80"/><text x="${W - R + 8}" y="${yp(80) + 3.5}" class="g-ax g-ax80">80%</text>
    ${list.map((r, i) => {
      const w = Math.min(46, cw * 0.5), x = L + cw * i + (cw - w) / 2, top = y(val(r)), h = Math.max(1.5, H - B - top), prev = i ? list[i - 1].cum_pct : 0, vital = prev < 80;
      const lines = gShortLines(r.label, maxChars);
      return `<g><title>${esc(r.label)}: ${metric === 'qty' ? plural(r.qty, 'NC', 'NCs') : money(r.value)} (${gPct(r.pct)}), acumulado ${gPct(r.cum_pct)}</title><rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(5, w / 2, h)}" class="${vital ? 'g-barfill' : 'g-barfill g-bar-minor'}"/><text x="${(x + w / 2).toFixed(1)}" y="${(top - 7).toFixed(1)}" text-anchor="middle" class="g-val">${fm(val(r))}</text><text text-anchor="middle" class="g-cat">${lines.map((l, k) => `<tspan x="${(x + w / 2).toFixed(1)}" y="${H - B + 17 + k * 13}">${esc(l)}</tspan>`).join('')}</text></g>`;
    }).join('')}
    <polyline points="${pts}" class="g-cum"/>${list.map((r, i) => `<circle cx="${(L + cw * i + cw / 2).toFixed(1)}" cy="${yp(r.cum_pct).toFixed(1)}" r="3.4" class="g-dot"/>`).join('')}
  </svg>`;
}
function gRankTable(list, metric, label) {
  const mx = Math.max(1, ...list.map((r) => r.value));
  return `<div class="table-wrap"><table class="g-rank"><thead><tr><th>#</th><th>${label}</th><th class="n">NCs</th><th class="n">Valor</th><th class="n">% do total</th><th>Resolvida · glosa · pendente</th><th class="n">% acumulado</th></tr></thead><tbody>${list.length ? list.map((r, i) => { const tot = r.resolved + r.glosa + r.pending || 1; return `<tr><td>${i + 1}</td><td class="g-name">${esc(r.label)}</td><td class="n">${r.qty}</td><td class="n">${money(r.value)}</td><td class="n">${gPct(r.pct)}</td><td><div class="g-stack" title="Resolvida ${money(r.resolved)} · Glosa ${money(r.glosa)} · Pendente ${money(r.pending)}" style="width:${Math.max(8, Math.round(100 * r.value / mx))}%"><i class="res" style="width:${100 * r.resolved / tot}%"></i><i class="glo" style="width:${100 * r.glosa / tot}%"></i><i class="pen" style="width:${100 * r.pending / tot}%"></i></div><span class="sub">${money(r.resolved)} · ${money(r.glosa)} · ${money(r.pending)}</span></td><td class="n">${gPct(r.cum_pct)}</td></tr>`; }).join('') : '<tr><td colspan="7" class="muted" style="padding:20px">Sem NCs no período.</td></tr>'}</tbody></table></div>`;
}
async function ncReportPage() {
  const F = (S.rep ||= { ...gPresets().mes, metric: 'value' });
  const d = await api('/api/reports/nc-monthly?' + gQuery(F, ['from', 'to', 'metric']));
  await gLoadLogo();
  const m = F.metric, b = d.benchmark, t = d.totals;
  const unit = m === 'qty' ? 'quantidade de NCs' : 'valor em R$';
  const block = (n, title, sub, body) => `<section class="surface g-block"><div class="s-head"><div><h3>${n}. ${esc(title)}</h3><p>${esc(sub)}</p></div></div><div class="s-body flush">${body}</div></section>`;
  const periodTxt = `${fmtDay(d.from)} a ${fmtDay(d.to)}`;
  $('#content').innerHTML = `${gPrintHead('Relatório mensal de não conformidades', `Período: ${periodTxt}${d.scoped ? ' · ' + [...(b?.own_sectors || []), ...(b?.own_categories || [])].join(', ') : ''}`)}
  <div class="page-head g-noprint"><div><h2>Relatório mensal de NCs</h2><p>${d.scoped ? 'Os dados do seu setor ou da sua categoria profissional, sem dados de pacientes.' : 'Motivos, itens, categorias e setores que mais pesam nas NCs do período.'}</p></div>
    <div class="row"><button class="btn" id="repPdf">${ic('doc')}Exportar PDF</button><button class="btn" id="repXls">${ic('download')}Exportar Excel</button></div></div>
  <section class="surface ind-filters g-noprint">${gPeriodBar(F, 'rp')}<div class="seg" id="repMetric"><button type="button" data-v="value" class="${m === 'value' ? 'on' : ''}">R$</button><button type="button" data-v="qty" class="${m === 'qty' ? 'on' : ''}">Quantidade</button></div></section>
  <section class="surface g-block"><div class="kpis"><div class="kpi"><div class="kpi-l">NCs no período</div><div class="kpi-v">${gNum(t.qty)}</div><div class="kpi-s">${esc(periodTxt)}</div></div><div class="kpi"><div class="kpi-l">Valor das NCs</div><div class="kpi-v money">${money(t.value)}</div><div class="kpi-s">valor em disputa, não é valor recebido</div></div><div class="kpi good"><div class="kpi-l">Resolvida</div><div class="kpi-v money">${money(t.resolved)}</div><div class="kpi-s">${gPct(t.value ? 100 * t.resolved / t.value : 0)} do valor</div></div><div class="kpi bad"><div class="kpi-l">Glosa</div><div class="kpi-v money">${money(t.glosa)}</div><div class="kpi-s">${gPct(t.value ? 100 * t.glosa / t.value : 0)} · pendente ${money(t.pending)}</div></div></div></section>
  ${b ? `<section class="surface g-bench g-block"><div class="s-head"><div><h3>Como você está em relação ao hospital</h3><p>Comparação anônima: nenhum outro setor é identificado.</p></div></div><div class="s-body"><div class="g-bench-grid"><div><b>${money(b.own_value)}</b><span>${plural(b.own_qty, 'NC', 'NCs')} no seu recorte</span></div><div><b>${money(b.hospital_avg_value)}</b><span>média por setor no hospital (${b.sectors_with_ncs} ${b.sectors_with_ncs === 1 ? 'setor com NC' : 'setores com NC'})</span></div><div><b class="${b.vs_avg_pct > 0 ? 'g-late' : 'g-okc'}">${b.vs_avg_pct > 0 ? '+' : ''}${b.vs_avg_pct}%</b><span>${b.vs_avg_pct > 0 ? 'acima' : 'abaixo ou igual'} da média do hospital</span></div><div><b>${gPct(b.own_share_pct)}</b><span>do valor total de NCs do hospital</span></div>${b.rank ? `<div><b>${b.rank}º de ${b.of}</b><span>posição entre os setores (1º = maior valor)</span></div>` : ''}</div></div></section>` : ''}
  ${block(1, 'NCs de maior impacto', `Por ${unit}, com a linha de acumulado (Pareto). As barras escuras são as que somam até 80% do total`, `<div class="g-chartbox">${gPareto(d.reasons, m)}</div>${gRankTable(d.reasons, m, 'Motivo da NC')}`)}
  ${block(2, 'Motivos por categoria profissional', `Em ${unit}`, gHeat(d.reason_cat, m))}
  ${block(3, 'Motivos por setor', `Em ${unit}, só os motivos do quadro 1`, gHeat(d.reason_sector, m))}
  ${block(4, 'Itens de maior impacto', `Por ${unit}`, gRankTable(d.items, m, 'Item'))}
  ${block(5, 'Itens por categoria profissional', `Em ${unit}`, gHeat(d.item_cat, m))}
  ${block(6, 'Itens por setor', `Em ${unit}`, gHeat(d.item_sector, m))}
  ${block(7, 'Itens que mais se repetem', 'Por quantidade de NCs, até 15 itens', `<div class="table-wrap"><table class="g-rank"><thead><tr><th>#</th><th>Item</th><th class="n">NCs</th><th class="n">% do total</th><th class="n">Valor</th><th class="n">% acumulado</th></tr></thead><tbody>${d.repeat.length ? d.repeat.map((r, i) => `<tr><td>${i + 1}</td><td class="g-name">${esc(r.label)}</td><td class="n"><b>${r.qty}</b></td><td class="n">${gPct(r.pct)}</td><td class="n">${money(r.value)}</td><td class="n">${gPct(r.cum_pct)}</td></tr>`).join('') : '<tr><td colspan="6" class="muted" style="padding:20px">Sem NCs no período.</td></tr>'}</tbody></table></div>`)}
  ${block(8, 'Itens que mais se repetem por categoria', 'Quantidade de NCs', gHeat(d.repeat_cat, 'qty'))}
  <div class="note g-noprint">Valor da NC não é valor recebido. Situação: resolvida (validada pela auditoria), glosa (setor não corrigiu) e pendente (ainda em tratamento). O período considera a data da auditoria.</div>
  ${gPrintFoot()}`;
  const again = () => ncReportPage().catch((e) => toast(e.message, 'error'));
  gPeriodBind(F, 'rp', again);
  $('#repMetric').addEventListener('click', (e) => { const x = e.target.closest('button'); if (x) { F.metric = x.dataset.v; again(); } });
  $('#repPdf').addEventListener('click', () => window.print());
  $('#repXls').addEventListener('click', (e) => gDownloadXlsx('/api/reports/nc-monthly/export?' + gQuery(F, ['from', 'to']), e.currentTarget));
}

// ---------------- Apresentação semanal ----------------
const gWeekly = (S.wk ||= { from: '', to: '', slide: 0 });
function gColumns(list, { max = 10, color = 'var(--petrol-2)', fmt = money, sector = false } = {}) {
  if (!list.length) return '<p class="muted g-empty">Sem dados no período.</p>';
  const top = list.slice(0, max), mx = Math.max(1, ...top.map((x) => Math.abs(x.value)));
  return `<div class="g-hbars">${top.map((x) => `<div class="g-hrow"><span class="g-hl" title="${esc(x.label)}">${sector ? secIcon(x.label, 'sm') : ''}${esc(x.label)}</span><div class="g-hb"><i style="width:${Math.max(2, 100 * Math.abs(x.value) / mx)}%;background:${color}"></i></div><b>${fmt(x.value)}</b></div>`).join('')}${list.length > max ? `<p class="g-more">e mais ${list.length - max}</p>` : ''}</div>`;
}
function gYearChart(series) {
  const W = 820, H = 300, L = 62, R = 16, T = 26, B = 34, cw = (W - L - R) / 12;
  const ys = series.filter((s) => s.has_data), mx = Math.max(1, ...ys.flatMap((s) => s.months.map((v) => v || 0)));
  const cols = ['#9DB4B8', 'var(--petrol-2)', 'var(--amber)', '#3F6FB5'];
  const bw = ys.length ? (cw * 0.8) / ys.length : cw * 0.8;
  const fm = (v) => (v >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : String(Math.round(v)));
  return `<svg class="g-year" viewBox="0 0 ${W} ${H}" role="img" aria-label="NCs por mês e por ano">${[0, .25, .5, .75, 1].map((p) => { const yy = T + (H - T - B) * (1 - p); return `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" class="g-grid"/><text x="${L - 8}" y="${yy + 4}" text-anchor="end" class="g-ax">${fm(mx * p)}</text>`; }).join('')}
    ${Array.from({ length: 12 }, (_, i) => `<text x="${L + cw * i + cw / 2}" y="${H - 10}" text-anchor="middle" class="g-ax">${gMon(i)}</text>`).join('')}
    ${ys.map((s, si) => s.months.map((v, i) => { if (!v) return ''; const h = (H - T - B) * (v / mx), x = L + cw * i + cw * 0.1 + bw * si; return `<rect x="${x.toFixed(1)}" y="${(H - B - h).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${cols[si % cols.length]}"><title>${gMon(i)}/${s.year}: ${money(v)}</title></rect>${ys.length <= 2 ? `<text x="${(x + (bw - 2) / 2).toFixed(1)}" y="${(H - B - h - 4).toFixed(1)}" text-anchor="middle" class="g-val sm">${fm(v)}</text>` : ''}`; }).join('')).join('')}
  </svg><div class="g-legend">${ys.map((s, si) => `<span><i style="background:${cols[si % cols.length]}"></i>${s.year} · ${money(s.total)}</span>`).join('')}</div>`;
}
function gSlides(d) {
  const a = d.summary, cur = gMonthName(d.months.current), closed = gMonthName(d.months.closed), before = gMonthName(d.months.before_closed);
  const periodTxt = `${fmtDay(d.from)} a ${fmtDay(d.to)}`;
  const pend = d.pending_before.qty ? `<p class="g-foot">Além do mês corrente, ${plural(d.pending_before.qty, 'NC segue pendente', 'NCs seguem pendentes')} de meses anteriores (${money(d.pending_before.value)}).</p>` : '';
  const deltas = (list, good) => (list.length ? `<div class="g-hbars">${list.slice(0, 8).map((x) => `<div class="g-hrow"><span class="g-hl" title="${esc(x.label)}">${esc(x.label)}</span><div class="g-hb"><i style="width:${Math.max(3, Math.min(100, 100 * Math.abs(x.delta) / Math.max(1, ...list.map((y) => Math.abs(y.delta)))))}%;background:${good ? 'var(--sage)' : 'var(--coral)'}"></i></div><b class="${good ? 'g-okc' : 'g-late'}">${x.delta > 0 ? '+' : ''}${money(x.delta)}</b></div>`).join('')}</div>` : '<p class="muted g-empty">Nenhum setor nesta situação.</p>');
  const slide = (title, body, cls = '') => `<section class="g-slide ${cls}"><header><h3>${esc(title)}</h3></header><div class="g-slide-body">${body}</div><footer><span>Gerência Financeira</span><span>Resultados semanais · ${esc(periodTxt)}</span></footer></section>`;
  return [
    `<section class="g-slide cover"><div class="g-cover">${S.logo ? `<img src="/uploads/${encodeURIComponent(S.logo)}" alt="Hospital e Maternidade Natus Lumine">` : '<b class="g-ph-name">Hospital e Maternidade Natus Lumine</b>'}<h2>Apresentação de resultados semanais</h2><p>Não conformidades · ${esc(periodTxt)}</p><small>Gerência Financeira</small></div></section>`,
    slide('Resumo da semana', `<div class="g-sum"><div><b>${gNum(a.altas)}</b><span>altas no período${a.altas_manual != null ? ' (ajustado)' : ''}</span></div><div><b>${gNum(a.ncs)}</b><span>registros analisados (NCs)</span></div><div class="${a.glosa_value ? 'bad' : ''}"><b>${money(a.glosa_value)}</b><span>glosa: NCs que não responderam a tempo (${plural(a.glosa_qty, 'NC', 'NCs')})</span></div><div><b>${money(a.value)}</b><span>valor das NCs da semana</span></div></div>`),
    slide('Valor das NCs por mês, ano contra ano', gYearChart(d.series)),
    slide(`NCs por setor · ${closed}`, `<p class="g-sub">Mês fechado. Total ${money(d.closed_total)}</p>${gColumns(d.closed_by_sector, { max: 12, sector: true })}`),
    slide('Desempenho negativo', `<p class="g-sub">Setores em que as NCs aumentaram de ${before} para ${closed}</p>${deltas(d.negative, false)}`),
    slide('Desempenho positivo', `<p class="g-sub">Setores em que as NCs diminuíram de ${before} para ${closed}</p>${deltas(d.positive, true)}`),
    slide(`NCs por setor · ${cur}`, `<p class="g-sub">Mês corrente até agora. Total ${money(d.current_total)}</p>${gColumns(d.current_by_sector, { max: 12, color: 'var(--amber)', sector: true })}`),
    slide(`NCs por categoria · ${cur}`, gColumns(d.current_by_category, { max: 10, color: '#3F6FB5' })),
    slide(`NCs por motivo · ${cur}`, gColumns(d.current_by_reason, { max: 12, color: 'var(--petrol-2)' })),
    slide('Pendências de resolução por setor', `<p class="g-sub">NCs de ${cur} ainda em aberto. Total ${money(d.pending_total)}</p>${gColumns(d.pending_by_sector, { max: 12, color: 'var(--coral)', sector: true })}${pend}`),
    slide('Pendências de resolução por categoria', `<p class="g-sub">NCs de ${cur} ainda em aberto</p>${gColumns(d.pending_by_category, { max: 10, color: 'var(--coral)' })}`),
  ];
}
async function weeklyPage() {
  const W = gWeekly;
  const d = await api('/api/weekly?' + gQuery(W, ['from', 'to']));
  W.from = d.from; W.to = d.to;
  await gLoadLogo();
  const slides = gSlides(d);
  W.slide = Math.min(W.slide, slides.length - 1);
  $('#content').innerHTML = `
  <div class="page-head g-noprint"><div><h2>Apresentação semanal</h2><p>Resultado das não conformidades para a reunião de faturamento. Só gerência, diretoria e coordenação de auditoria.</p></div>
    <div class="row"><button class="btn" id="wkFull">${ic('chart')}Tela cheia</button><button class="btn primary" id="wkPdf">${ic('doc')}Exportar PDF</button></div></div>
  <section class="surface ind-filters g-noprint"><label class="ind-date">Semana de <input class="input" type="date" id="wkFrom" value="${esc(d.from)}"></label><label class="ind-date">até <input class="input" type="date" id="wkTo" value="${esc(d.to)}"></label>
    <label class="ind-date">Altas no período <input class="input" type="number" min="0" id="wkAltas" style="width:100px" value="${a_(d)}" placeholder="${d.summary.altas_auto}"></label><button class="btn sm" id="wkSave">Salvar altas</button>
    <small class="muted">${d.summary.altas_manual != null ? `Valor lançado manualmente (a leitura das contas indica ${d.summary.altas_auto}). Apague o campo e salve para voltar ao automático.` : `Contadas pelas contas com data de alta no período: ${d.summary.altas_auto}. Digite outro número para ajustar.`}</small></section>
  <div class="g-deck" id="wkDeck"><div class="g-deck-view" id="wkView"></div>
    <div class="g-deck-nav g-noprint"><button class="btn" id="wkPrev" aria-label="Slide anterior">${ic('chevron')}</button><span id="wkPos"></span><button class="btn" id="wkNext" aria-label="Próximo slide">${ic('chevron')}</button></div></div>
  <div class="g-print-all" aria-hidden="true">${slides.join('')}</div>`;
  const view = $('#wkView');
  const show = () => { view.innerHTML = slides[W.slide]; $('#wkPos').textContent = `${W.slide + 1} de ${slides.length}`; $('#wkPrev').disabled = W.slide === 0; $('#wkNext').disabled = W.slide === slides.length - 1; };
  show();
  $('#wkPrev').addEventListener('click', () => { W.slide = Math.max(0, W.slide - 1); show(); });
  $('#wkNext').addEventListener('click', () => { W.slide = Math.min(slides.length - 1, W.slide + 1); show(); });
  const key = (e) => { if (!$('#wkDeck')) return document.removeEventListener('keydown', key); if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return; if (e.key === 'ArrowRight') $('#wkNext').click(); if (e.key === 'ArrowLeft') $('#wkPrev').click(); };
  document.addEventListener('keydown', key);
  $('#wkFull').addEventListener('click', () => { const el = $('#wkDeck'); (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.())?.catch?.(() => {}); });
  $('#wkPdf').addEventListener('click', () => { document.body.classList.add('g-print-deck'); window.print(); });
  window.addEventListener('afterprint', () => document.body.classList.remove('g-print-deck'), { once: true });
  const again = () => weeklyPage().catch((e) => toast(e.message, 'error'));
  $('#wkFrom').addEventListener('change', (e) => { W.from = e.target.value; again(); });
  $('#wkTo').addEventListener('change', (e) => { W.to = e.target.value; again(); });
  $('#wkSave').addEventListener('click', async () => {
    try { await api('/api/weekly/altas', { method: 'PUT', body: JSON.stringify({ from: d.from, to: d.to, altas: $('#wkAltas').value === '' ? null : Number($('#wkAltas').value) }) }); toast('Altas salvas.'); again(); } catch (e) { toast(e.message, 'error'); }
  });
}
const a_ = (d) => (d.summary.altas_manual != null ? d.summary.altas_manual : '');

// ---------------- Configurações: feriados, modo do prazo e logomarca ----------------
async function holidaysPanel() {
  const [{ holidays }, s] = await Promise.all([api('/api/holidays'), api('/api/settings')]);
  const year = new Date().getFullYear();
  const rows = holidays.filter((h) => h.day >= `${year}-01-01`).slice(0, 80);
  return `<section class="surface" id="holPanel"><div class="s-head"><div><h3>Feriados</h3><p>Não contam no prazo do setor. Sábados e domingos já ficam de fora pelos dias de funcionamento.</p></div></div><div class="s-body">
    <div class="table-wrap g-holtable"><table><thead><tr><th>Data</th><th>Feriado</th><th>Tipo</th><th>Vale</th><th></th></tr></thead><tbody>${rows.map((h) => `<tr class="${h.active ? '' : 'g-off'}"><td>${fmtDay(h.day)}</td><td>${esc(h.name)}</td><td><span class="sub">${esc(h.scope)}</span></td><td><label class="check"><input type="checkbox" data-hol-act="${esc(h.day)}" ${h.active ? 'checked' : ''}>${h.active ? 'Sim' : 'Não'}</label></td><td><button type="button" class="btn sm ghost" data-hol-del="${esc(h.day)}" aria-label="Remover ${esc(h.name)}">${ic('trash')}</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted" style="padding:16px">Nenhum feriado a partir deste ano.</td></tr>'}</tbody></table></div>
    <div class="row" style="margin-top:12px"><input class="input" type="date" id="holDay" aria-label="Data"><input class="input" id="holName" placeholder="Nome do feriado ou dia sem expediente" maxlength="80" style="flex:1;min-width:220px"><button class="btn" id="holAdd" type="button">Adicionar</button></div>
    <div class="row" style="margin-top:10px"><label class="ind-date">Carregar feriados do ano <input class="input" type="number" id="holYear" min="2020" max="2100" value="${year + 1}" style="width:100px"></label><button class="btn sm" id="holLoad" type="button">Carregar</button></div>
    <small class="muted">Carnaval e Corpus Christi são pontos facultativos: entram desmarcados e só contam se você marcar "Vale".</small>
    <div class="sec-sep" style="margin:16px 0 12px"></div>
    <div class="field"><label for="slaMode">Como contar o prazo do setor</label><select id="slaMode"><option value="relogio" ${s.sla_mode !== 'expediente' ? 'selected' : ''}>Horas corridas, sem sábado, domingo e feriado (sexta 18h vence segunda 18h)</option><option value="expediente" ${s.sla_mode === 'expediente' ? 'selected' : ''}>Só dentro do expediente (modo anterior)</option></select><small>Vale para NCs encaminhadas daqui para frente. As que já estão com o setor mantêm o prazo que receberam.</small></div>
    <div class="row" style="margin-top:12px"><button class="btn primary" id="slaSave" type="button">Salvar modo do prazo</button></div>
    <div class="sec-sep" style="margin:16px 0 12px"></div>
    <div class="field"><label>Logomarca dos relatórios e da apresentação</label>${s.logo_file ? `<img src="/uploads/${encodeURIComponent(s.logo_file)}" alt="Logomarca atual" style="max-height:56px;max-width:260px;object-fit:contain;margin:4px 0">` : '<small class="muted">Nenhuma enviada. Os relatórios usam o nome do hospital em texto.</small>'}<input type="file" id="logoFile" accept="image/png,image/jpeg"><small>PNG ou JPG, fundo claro. Aparece no cabeçalho do PDF.</small></div>
    <div class="row" style="margin-top:8px"><button class="btn" id="logoSave" type="button">Enviar logomarca</button>${s.logo_file ? '<button class="btn ghost" id="logoDel" type="button">Remover</button>' : ''}</div>
  </div></section>`;
}
function holidaysBind(reload) {
  const run = async (fn, ok) => { try { await fn(); if (ok) toast(ok); reload(); } catch (e) { toast(e.message, 'error'); } };
  $$('#holPanel [data-hol-act]').forEach((c) => c.addEventListener('change', () => run(() => api('/api/holidays/' + c.dataset.holAct, { method: 'PUT', body: JSON.stringify({ active: c.checked }) }))));
  $$('#holPanel [data-hol-del]').forEach((b) => b.addEventListener('click', () => run(() => api('/api/holidays/' + b.dataset.holDel, { method: 'DELETE' }), 'Feriado removido.')));
  $('#holAdd').addEventListener('click', () => run(() => post('/api/holidays', { day: $('#holDay').value, name: $('#holName').value }), 'Feriado cadastrado.'));
  $('#holLoad').addEventListener('click', async () => { try { const r = await post('/api/holidays/load-year', { year: Number($('#holYear').value) }); toast(r.added ? `${plural(r.added, 'feriado carregado', 'feriados carregados')}.` : 'Esse ano já estava carregado.'); reload(); } catch (e) { toast(e.message, 'error'); } });
  $('#slaSave').addEventListener('click', () => run(() => api('/api/settings', { method: 'PUT', body: JSON.stringify({ sla_mode: $('#slaMode').value }) }), 'Modo do prazo salvo.'));
  $('#logoSave').addEventListener('click', () => run(async () => { const f = $('#logoFile').files[0]; if (!f) throw new Error('Escolha o arquivo da logomarca.'); await post('/api/settings/logo', { file_base64: await fileToBase64(f), name: f.name }); }, 'Logomarca atualizada.'));
  $('#logoDel')?.addEventListener('click', () => run(() => api('/api/settings/logo', { method: 'DELETE' }), 'Logomarca removida.'));
}
