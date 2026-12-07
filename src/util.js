'use strict';
// Utilitários de valores, textos e datas do AUDIT MED.

/**
 * Converte valores digitados ou importados em número.
 * Aceita: 10.5 (número), "10.50", "10,50", "1.234,56", "1,234.56", "R$ 1.234,56".
 * Regra: quando houver ponto e vírgula, o último separador é o decimal.
 * Com apenas vírgula, a vírgula é decimal. Com apenas um ponto, o ponto é decimal.
 * Com vários pontos e nenhuma vírgula, os pontos são separadores de milhar.
 */
function parseNumber(v, d = 0) {
  if (v === undefined || v === null || v === '') return d;
  if (typeof v === 'number') return Number.isFinite(v) ? v : d;
  let s = String(v).trim().replace(/\s/g, '').replace(/^R\$/i, '');
  if (!s) return d;
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (lastComma >= 0) {
    s = s.replace(/\./g, '').replace(/,/g, (m, i) => (i === lastComma ? '.' : ''));
  } else if ((s.match(/\./g) || []).length > 1) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : d;
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Número do atendimento: sem espaços e, quando só tem dígitos, sem zeros à esquerda. */
function normalizeAttendance(v) {
  const s = String(v ?? '').trim().replace(/\s+/g, '');
  if (/^\d+$/.test(s)) return s.replace(/^0+(?=\d)/, '');
  return s;
}

// ---------- Datas ----------
// O banco guarda instantes em UTC no formato 'AAAA-MM-DD HH:MM:SS'.
// Os cálculos de expediente usam o fuso do hospital (Brasília, UTC-03:00, sem horário de verão desde 2019),
// independentemente do fuso configurado no computador.
const TZ_OFFSET_MIN = -180;

const toDbString = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
const nowDb = () => toDbString(new Date());
const fromDbString = (s) => (s ? new Date(String(s).replace(' ', 'T') + 'Z') : null);

// "Relógio local" representado como Date cujos campos UTC são a hora de Brasília.
const toLocalClock = (d) => new Date(d.getTime() + TZ_OFFSET_MIN * 60000);
const fromLocalClock = (d) => new Date(d.getTime() - TZ_OFFSET_MIN * 60000);

function parseCalendar(cfg) {
  const days = new Set(String(cfg.workdays || '').split(',').map((x) => Number(x)).filter(Boolean));
  const [sh, sm] = String(cfg.work_start || '08:00').split(':').map(Number);
  const [eh, em] = String(cfg.work_end || '18:00').split(':').map(Number);
  const start = sh * 60 + sm, end = eh * 60 + em;
  if (!(end > start)) throw Error('O horário final do expediente deve ser posterior ao inicial.');
  if (!days.size) throw Error('Selecione ao menos um dia de funcionamento.');
  const holidays = new Set(String(cfg.holidays || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean));
  return { days, start, end, holidays };
}

function dayWindow(localDayStartMs, cal) {
  const day = new Date(localDayStartMs);
  const ds = day.toISOString().slice(0, 10);
  const wd = day.getUTCDay() || 7;
  if (!cal.days.has(wd) || cal.holidays.has(ds)) return null;
  return { a: localDayStartMs + cal.start * 60000, b: localDayStartMs + cal.end * 60000 };
}

/** Soma minutos úteis a partir de um instante (Date). Retorna Date (UTC). */
function businessDue(start, minutes, cfg) {
  const cal = parseCalendar(cfg);
  let t = toLocalClock(new Date(start)).getTime();
  let left = Math.max(0, Math.round(Number(minutes) || 0));
  if (left === 0) return fromLocalClock(new Date(t));
  let dayStart = Math.floor(t / 86400000) * 86400000;
  for (let i = 0; i < 3700; i++) {
    const w = dayWindow(dayStart, cal);
    if (w) {
      const from = Math.max(t, w.a);
      if (from < w.b) {
        const avail = (w.b - from) / 60000;
        if (avail >= left) return fromLocalClock(new Date(from + left * 60000));
        left -= avail;
      }
    }
    dayStart += 86400000;
    t = dayStart;
  }
  throw Error('Não foi possível calcular o prazo com o calendário configurado.');
}

/** Minutos úteis entre dois instantes (Date). */
function businessMinutesBetween(start, end, cfg) {
  const cal = parseCalendar(cfg);
  const s = toLocalClock(new Date(start)).getTime(), e = toLocalClock(new Date(end)).getTime();
  if (!(e > s)) return 0;
  let total = 0;
  for (let dayStart = Math.floor(s / 86400000) * 86400000, i = 0; dayStart < e && i < 3700; dayStart += 86400000, i++) {
    const w = dayWindow(dayStart, cal);
    if (!w) continue;
    const lo = Math.max(s, w.a), hi = Math.min(e, w.b);
    if (hi > lo) total += (hi - lo) / 60000;
  }
  return Math.round(total);
}

// ---- 2.5: prazo do setor em "relógio de dias úteis" ----
// 24 horas corridas de relógio, mas sábados, domingos e feriados não contam (o relógio para e volta no próximo dia útil).
const dayOk = (dayStartMs, cal) => { const d = new Date(dayStartMs); return cal.days.has(d.getUTCDay() || 7) && !cal.holidays.has(d.toISOString().slice(0, 10)); };

/** Se o instante cai em dia sem expediente, a contagem começa na primeira hora útil do primeiro dia útil seguinte. */
function calendarStart(localMs, cal) {
  let dayStart = Math.floor(localMs / 86400000) * 86400000;
  if (dayOk(dayStart, cal)) return localMs;
  for (let i = 0; i < 3700; i++) { dayStart += 86400000; if (dayOk(dayStart, cal)) return dayStart + cal.start * 60000; }
  throw Error('Não foi possível calcular o prazo com o calendário configurado.');
}
/** Soma minutos de relógio, pulando os dias sem expediente (fins de semana e feriados). Retorna Date (UTC). */
function calendarDue(start, minutes, cfg) {
  const cal = parseCalendar(cfg);
  let t = calendarStart(toLocalClock(new Date(start)).getTime(), cal);
  let left = Math.max(0, Math.round(Number(minutes) || 0));
  for (let i = 0; i < 3700 && left > 0; i++) {
    const dayStart = Math.floor(t / 86400000) * 86400000, dayEnd = dayStart + 86400000;
    if (!dayOk(dayStart, cal)) { t = dayEnd; continue; }
    const avail = (dayEnd - t) / 60000;
    if (avail >= left) { t += left * 60000; left = 0; break; }
    left -= avail; t = dayEnd;
  }
  return fromLocalClock(new Date(t));
}
/** Minutos de relógio entre dois instantes, sem contar os dias sem expediente. */
function calendarMinutesBetween(start, end, cfg) {
  const cal = parseCalendar(cfg);
  const s = calendarStart(toLocalClock(new Date(start)).getTime(), cal), e = toLocalClock(new Date(end)).getTime();
  if (!(e > s)) return 0;
  let total = 0;
  for (let dayStart = Math.floor(s / 86400000) * 86400000, i = 0; dayStart < e && i < 3700; dayStart += 86400000, i++) {
    if (!dayOk(dayStart, cal)) continue;
    const lo = Math.max(s, dayStart), hi = Math.min(e, dayStart + 86400000);
    if (hi > lo) total += (hi - lo) / 60000;
  }
  return Math.round(total);
}
/** Prazo do SETOR conforme o modo configurado: 'relogio' (padrão da 2.5) ou 'expediente' (modo antigo). */
const slaMode = (cfg) => (cfg && cfg.sla_mode === 'expediente' ? 'expediente' : 'relogio');
const slaDue = (start, minutes, cfg) => (slaMode(cfg) === 'relogio' ? calendarDue(start, minutes, cfg) : businessDue(start, minutes, cfg));
const slaMinutes = (start, end, cfg) => (slaMode(cfg) === 'relogio' ? calendarMinutesBetween(start, end, cfg) : businessMinutesBetween(start, end, cfg));

/** Domingo de Páscoa (algoritmo gregoriano) como Date UTC à meia-noite. */
function easterSunday(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const hh = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - hh - k) % 7, m = Math.floor((a + 11 * hh + 22 * l) / 451);
  const month = Math.floor((hh + l - 7 * m + 114) / 31), day = ((hh + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}
/** Feriados do ano: nacionais, do Maranhão e de São Luís (ativos) e pontos facultativos (inativos até o usuário marcar). */
function holidaysOfYear(year) {
  const E = easterSunday(year);
  const mv = (n) => new Date(E.getTime() + n * 86400000).toISOString().slice(0, 10);
  const fx = (m, d) => `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return [
    [fx(1, 1), 'Confraternização Universal', 'Nacional', 1], [mv(-2), 'Sexta-feira Santa', 'Nacional', 1], [fx(4, 21), 'Tiradentes', 'Nacional', 1],
    [fx(5, 1), 'Dia do Trabalho', 'Nacional', 1], [fx(9, 7), 'Independência do Brasil', 'Nacional', 1], [fx(10, 12), 'Nossa Senhora Aparecida', 'Nacional', 1],
    [fx(11, 2), 'Finados', 'Nacional', 1], [fx(11, 15), 'Proclamação da República', 'Nacional', 1], [fx(11, 20), 'Dia da Consciência Negra', 'Nacional', 1], [fx(12, 25), 'Natal', 'Nacional', 1],
    [fx(7, 28), 'Adesão do Maranhão à Independência', 'Maranhão', 1], [fx(9, 8), 'Aniversário de São Luís (N. Sra. da Vitória)', 'São Luís', 1],
    [mv(-48), 'Carnaval (segunda-feira)', 'Facultativo', 0], [mv(-47), 'Carnaval (terça-feira)', 'Facultativo', 0], [mv(60), 'Corpus Christi', 'Facultativo', 0],
  ];
}

/**
 * Chave de um item importado do PDF: identifica o mesmo lançamento entre exportações da mesma conta.
 * Lançamentos idênticos na mesma conta são diferenciados pela ordem de ocorrência (1ª, 2ª...).
 */
function pdfItemKeys(items, withDate = false) {
  const crypto = require('crypto');
  const seen = {};
  return items.map((it) => {
    // 2.4: novo PDF e CSV usam os mesmos códigos do sistema do hospital: a chave ("pdf3:") é código + data/hora + quantidade,
    // sem grupo, setor ou descrição, para que os dois formatos atualizem a mesma conta sem duplicar.
    if (it.key_v3) {
      const base = [it.code || '', it.item_date || '', it.item_time || '', Number(it.quantity || 0).toFixed(4)].join('|').toUpperCase();
      seen['v3|' + base] = (seen['v3|' + base] || 0) + 1;
      return 'pdf3:' + crypto.createHash('sha1').update(base + '|' + seen['v3|' + base]).digest('hex');
    }
    const parts = [it.group || '', it.usage_sector || '', it.code || '', it.description || '', Number(it.quantity || 0).toFixed(4), Number(it.billed_unit_value || 0).toFixed(4)];
    // 2.1: a chave nova ("pdf2:") inclui a data e a hora do lançamento; a antiga ("pdf:") segue valendo para reconhecer itens importados antes.
    if (withDate) parts.push(it.item_date || '', it.item_time || '');
    const base = parts.join('|').toUpperCase();
    seen[base] = (seen[base] || 0) + 1;
    return (withDate ? 'pdf2:' : 'pdf:') + crypto.createHash('sha1').update(base + '|' + seen[base]).digest('hex');
  });
}

/** Data no formato AAAA-MM-DD (aceita DD/MM/AAAA e AAAA-MM-DD). Retorna '' se não reconhecer. */
function toIsoDate(v) {
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return '';
}

/** Tipo de produto padronizado a partir do nome do grupo da conta (de-para da importação). */
const PRODUCT_TYPES = ['Materiais', 'OPME', 'Medicamentos', 'Honorários', 'Diárias e Taxas', 'Pacotes', 'Exames', 'Nutrição Clínica', 'Outros'];
function productType(groupName) {
  const norm = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const full = norm(groupName), sub = full.includes(' / ') ? full.split(' / ').slice(1).join(' / ') : full;
  if (/recursos complementares|exame|patologia|laborat|imagem|radiolog/.test(full)) return 'Exames';
  if (/nutri|dieta/.test(sub)) return 'Nutrição Clínica';
  if (/solu|medicament/.test(sub) && !/^materia/.test(sub)) return 'Medicamentos';
  if (/opme|ortese|protese/.test(sub)) return 'OPME';
  if (/materia/.test(sub)) return 'Materiais';
  if (/honorar|servicos profissionais|procediment/.test(full)) return 'Honorários';
  if (/diaria|taxa|servicos hospitalares/.test(full)) return 'Diárias e Taxas'; // título misto "Pacotes, diárias e taxas" fica aqui
  if (/pacote/.test(full)) return 'Pacotes';
  return 'Outros';
}
/** Preenche o tipo dos grupos que ainda não têm (grupos novos criados por importação ou lançamento manual). */
function typeGroups(h) {
  for (const g of h.all("SELECT id,name FROM groups_catalog WHERE COALESCE(product_type,'')=''"))
    h.run('UPDATE groups_catalog SET product_type=? WHERE id=?', productType(g.name), g.id);
}

module.exports = { PRODUCT_TYPES, productType, typeGroups,
  toIsoDate,
  pdfItemKeys,
  parseNumber, round2, normalizeAttendance, TZ_OFFSET_MIN,
  toDbString, nowDb, fromDbString, businessDue, businessMinutesBetween, parseCalendar, calendarDue, calendarMinutesBetween, slaDue, slaMinutes, slaMode, holidaysOfYear, toLocalClock,
};
