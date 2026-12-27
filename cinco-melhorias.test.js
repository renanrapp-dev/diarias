/* Cinco melhorias: backup, repetir, meta Respira, tema ciano, projeção e busca (jsdom). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const C = require('./core.js');
const html = fs.readFileSync('index.html', 'utf8');

function seed(opts = {}) {
  const d = C.blank();
  d.companies = [{ id: 'a', name: 'Casa Azul', color: '#0ea5e9', rates: { wk: 15000, sat: 15000, sun: 15000, hol: 15000 }, extras: [], pay: { type: 'eod' } }];
  const t = C.today();
  const ent = (id, date, base, payDate) => ({ id, companyId: 'a', date, base, lines: [], avulso: 0, payDate: payDate || date, payCustom: !!payDate, note: '', start: '', end: '', brk: 0 });
  d.entries = [
    ent('e1', C.addDays(t, -1), 15000),                    // ontem (repetir)
    ent('e2', C.addDays(t, -5), 15000, C.addDays(t, -3))  // vencido a confirmar
  ];
  d.settings.name = 'Renan';
  if (opts.lastBackup !== undefined) d.settings.lastBackup = opts.lastBackup;
  return C.migrate(d);
}
function respiraSeed() {
  const t = C.today(), p = C.parse(t);
  const dueDay = p.d <= 10 ? 10 : p.d <= 20 ? 20 : 10;
  const ym = dueDay === 10 && p.d > 20 ? C.ymOf(C.addDays(C.iso(p.y, p.m, 28), 7)) : C.ymOf(t);
  return { tx: [{ id: 'x1', tipo: 'despesa', desc: 'Aluguel', valor: 900, cat: 'Moradia', mes: ym, dia: dueDay, rec: true, meses: 0, dv: '', pg: {} }], debts: [], esposa: { nome: 'Inayane', debts: [] } };
}
async function load(opts = {}) {
  const errors = [], vc = new VirtualConsole();
  vc.on('jsdomError', e => { if (!/Could not load|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, {
    url: 'http://localhost/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.localStorage.setItem('diarias.v1', JSON.stringify(seed(opts)));
      if (opts.respira) w.localStorage.setItem('mapa-dividas-v1', JSON.stringify(respiraSeed()));
      w.matchMedia = q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} });
      w.scrollTo = () => {};
      w.addEventListener('error', e => errors.push(e.message));
    }
  });
  await new Promise(r => setTimeout(r, 80));
  const w = dom.window, d = w.document;
  const click = el => { assert.ok(el, 'elemento para clicar existe'); el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); };
  const view = () => d.querySelector('#view').textContent;
  const tab = name => click([...d.querySelectorAll('nav.tabbar button')].find(b => b.textContent.includes(name)));
  return { w, d, errors, click, view, tab };
}

test('backup: Ajustes mostra idade e selo atrasado; inicial sem aviso de proteção', async () => {
  const t = C.today();
  const x = await load({ lastBackup: C.addDays(t, -10) });
  assert.doesNotMatch(x.view(), /sem baixar/, '10 dias não polui a inicial');
  x.tab('Ajustes');
  assert.match(x.view(), /Último backup há 10 dias/);
  assert.match(x.view(), /Atrasado/);
  assert.ok(x.d.querySelector('.dotbadge'), 'ponto discreto no Ajustes');
  assert.deepEqual(x.errors, []);

  const y = await load({ lastBackup: C.addDays(t, -20) });
  assert.doesNotMatch(y.view(), /sem baixar|Backup:/, 'nem com 20 dias o aviso de backup polui a inicial');
  assert.ok(y.d.querySelector('.dotbadge'), 'ponto discreto no Ajustes continua');
  y.tab('Ajustes');
  assert.match(y.view(), /Último backup há 20 dias/);

  const z = await load({ lastBackup: t });
  z.tab('Ajustes');
  assert.match(z.view(), /Último backup hoje/);
  assert.doesNotMatch(z.view(), /Atrasado/);
});

test('inicial: anotação da diária no topo, sem próximo pagamento; repetir e vencido discreto', async () => {
  const x = await load({ lastBackup: C.today() });
  const entry = x.d.querySelector('.entrycard'), status = x.d.querySelector('.statuscard'), repeat = x.d.querySelector('.repeat');
  assert.ok(entry && status && repeat, 'formulário, status e repetir existem');
  assert.ok(entry.compareDocumentPosition(status) & x.w.Node.DOCUMENT_POSITION_FOLLOWING, 'anotação vem antes do card de status');
  assert.ok(entry.compareDocumentPosition(repeat) & x.w.Node.DOCUMENT_POSITION_FOLLOWING, 'anotação vem antes do repetir ontem');
  assert.doesNotMatch(x.view(), /PRÓXIMO PAGAMENTO|A CONFIRMAR|Nada pendente/);
  assert.match(x.view(), /Repetir ontem/);
  assert.match(x.view(), /Pagamento vencido a confirmar:.*mais antigo venceu há 3 dias/);
  const before = x.w.__diarias.state.entries.length;
  x.click(x.d.querySelector('.repeat'));
  assert.equal(x.w.__diarias.state.entries.length, before + 1);
  assert.ok(x.w.__diarias.state.entries.some(e => e.date === C.today()));
  const undo = [...x.d.querySelectorAll('.toast button')].find(b => /Desfazer/i.test(b.textContent));
  assert.ok(undo, 'toast com desfazer');
  x.click(undo);
  assert.equal(x.w.__diarias.state.entries.length, before);
  x.tab('Pagamentos');
  assert.match(x.view(), /Pagamento vencido a confirmar/);
  assert.deepEqual(x.errors, []);
});

test('meta Respira dia 10/20 aparece só com dados e estima diárias', async () => {
  const sem = await load({ lastBackup: C.today() });
  assert.doesNotMatch(sem.view(), /Respira · dia/);
  const com = await load({ lastBackup: C.today(), respira: true });
  assert.match(com.view(), /Respira · dia (10|20):/);
  assert.match(com.view(), /faltam R\$|coberto/);
  assert.deepEqual(com.errors, []);
});

test('projeção do mês rotulada no final da inicial e busca no histórico leva ao dia', async () => {
  const x = await load({ lastBackup: C.today() });
  assert.match(x.view(), /Projeção do mês \(estimativa pelo seu ritmo\)/);
  const entry = x.d.querySelector('.entrycard'), summary = x.d.querySelector('.summarycard'), proj = x.d.querySelector('.monthprojcard');
  assert.ok(entry && summary && proj, 'lançamento, resumo e projeção existem');
  assert.ok(entry.compareDocumentPosition(proj) & x.w.Node.DOCUMENT_POSITION_FOLLOWING, 'projeção depois do lançamento');
  assert.ok(summary.compareDocumentPosition(proj) & x.w.Node.DOCUMENT_POSITION_FOLLOWING, 'projeção depois do resumo');
  assert.equal(x.d.querySelector('#view .view').lastElementChild, proj, 'projeção é o último bloco da inicial');
  x.tab('Pagamentos');
  const inp = x.d.querySelector('.searchbox input[type=search]');
  assert.ok(inp, 'campo de busca existe');
  inp.value = 'casa azul';
  inp.dispatchEvent(new x.w.Event('input', { bubbles: true }));
  assert.match(x.view(), /resultado/);
  const hit = [...x.d.querySelectorAll('.searchbox .item')][0];
  x.click(hit);
  assert.match(x.d.body.textContent, /Casa Azul/);
  assert.deepEqual(x.errors, []);
});

test('tema grafite/ciano e modo teste não grava repetir nem backup', async () => {
  assert.match(html, /--bg:#141E30/);
  assert.match(html, /--pri:#12E6D8/);
  assert.ok(fs.existsSync('icon.svg'));
  assert.match(fs.readFileSync('manifest.webmanifest', 'utf8'), /icon\.svg/);
  const x = await load({ lastBackup: C.addDays(C.today(), -20) });
  const realBefore = x.w.localStorage.getItem('diarias.v1');
  x.w.__diarias.toggleTestMode();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(x.w.localStorage.getItem('diarias.v1'), realBefore, 'teste não grava');
  assert.doesNotMatch(x.view(), /sem baixar/, 'sem aviso de backup no teste');
});
