// 2.6.0: ícones dos setores (Natus) e marca do Lumen.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const pub = path.join(__dirname, '..', 'public');
const src = fs.readFileSync(path.join(pub, 'app.js'), 'utf8');
const start = src.indexOf('const SEC_ICON_RULES'), stop = src.indexOf('/** Ícone + nome do setor');
const code = src.slice(start, stop) + 'const secTxt = (name, cls = "") => secIcon(name, cls) + esc(name);\nreturn { secIconName, secIcon, secTxt };';
const { secIconName, secIcon, secTxt } = new Function('esc', code)((s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]));

test('setores do sistema casam com o ícone certo do Natus', () => {
  const casos = {
    AUDITORIA: 'auditoria-de-contas', 'CENTRO CIRURGICO': 'cc', EMERGENCIA: 'emergencia', FARMACIA: 'farmacia', 'NUTRIÇÃO': 'nutricao-producao',
    'UI ADULTO': 'uni-adulto', 'UI AMARELO': 'uni-adulto', 'UI PEDIATRICA': 'uni-ped', 'UTI 1': 'uti-adulto', 'UTI 2': 'uti-adulto',
    'UTI NEONATAL': 'uti-neo', 'UTI PEDIÁTRICA': 'uti-ped', 'UTI PEDIATRICA': 'uti-ped', 'Faturamento': 'faturamento', 'Tesouraria': 'tesouraria',
    'Central de Material (CME)': 'cme', 'Fisioterapia': 'fisio-e-fono', 'TI': 'ti',
  };
  for (const [nome, arq] of Object.entries(casos)) assert.equal(secIconName(nome), arq, nome);
});
test('setor sem ícone parecido usa o neutro e setor vazio não mostra ícone', () => {
  for (const nome of ['CENTRAL OPME', 'ENDOSCOPIA', 'HEMODINÂMICA', 'IMAGEM']) assert.equal(secIconName(nome), 'generico', nome);
  assert.equal(secIcon(''), '');
  assert.equal(secIcon('Setor não informado'), '');
});
test('o nome do setor é protegido contra HTML', () => {
  assert.match(secTxt('<b>X</b>'), /&lt;b&gt;X&lt;\/b&gt;/);
});
test('todo ícone citado nas regras existe nos arquivos e a marca do Lumen está presente', () => {
  const nomes = new Set([...src.slice(start, stop).matchAll(/\/, '([a-z-]+)'\]/g)].map((m) => m[1]));
  assert.ok(nomes.size >= 35);
  for (const n of [...nomes, 'generico']) assert.ok(fs.existsSync(path.join(pub, 'icons', 'setores', n + '.png')), n);
  for (const f of ['favicon.svg', 'favicon.png', 'lumen-lumen.svg', 'lumen-nc-zero.svg', 'lumen-glosa-zero.svg', 'lumen-orcamento.svg', 'lumen-repasse-medico.svg'])
    assert.ok(fs.existsSync(path.join(pub, 'icons', 'lumen', f)), f);
  const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
  assert.match(html, /\/icons\/lumen\/favicon\.svg/);
  assert.match(html, /class="brand-mark"/);
});
