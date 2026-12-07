'use strict';
// Leitor do PDF da conta hospitalar (layout SPData).
// O pdfjs avisa que não há 'canvas' (só necessário para desenhar páginas, não para ler texto): silencia o aviso.
const _warn = console.warn, _log = console.log; console.warn = () => {}; console.log = () => {};
const pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');
console.warn = _warn; console.log = _log;
const { normalizeAttendance, toIsoDate } = require('../util');

async function parsePDF(b64){
  const data=Buffer.from(b64,'base64');
  let pdf;
  try{
    const task=pdfjsLib.getDocument({data:Uint8Array.from(data), useSystemFonts:true, verbosity:0});
    pdf=await task.promise;
  }catch(e){
    throw Error('Não foi possível abrir este PDF. O leitor identificou uma estrutura inválida ou protegida. Tente exportar novamente pelo sistema de origem. Detalhe: '+e.message);
  }
  const pageLines=[];
  for(let pageNo=1;pageNo<=pdf.numPages;pageNo++){
    const page=await pdf.getPage(pageNo);
    const content=await page.getTextContent();
    const rows=new Map();
    for(const item of content.items){
      if(!item.str || !item.str.trim()) continue;
      const y=Math.round(item.transform[5]*2)/2;
      if(!rows.has(y)) rows.set(y,[]);
      rows.get(y).push({x:item.transform[4],s:item.str});
    }
    const ys=[...rows.keys()].sort((a,b)=>b-a);
    for(const y of ys){
      const row=rows.get(y).sort((a,b)=>a.x-b.x).map(x=>x.s).join(' ').replace(/\s+/g,' ').trim();
      if(row) pageLines.push(row);
    }
  }
  let model='';
  try{ const meta=await pdf.getMetadata(); model=String(meta?.info?.Title||'').trim(); }catch(_){}
  const text=pageLines.join('\n');
  if(!text.trim()) throw Error('Não foi possível extrair texto deste PDF. Se for digitalizado como imagem, será necessário OCR.');
  const lines=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const find=(re)=>lines.find(x=>re.test(x))||'';
  const patientLine=find(/Paciente:/i),guideLine=find(/Guia:/i),insurerLine=find(/Convenio:/i),stayLine=find(/Inicio Tratamento:/i);
  const patient=(patientLine.match(/Paciente:\s*(.*?)\s+Idade:/i)||[])[1]||'';
  const registroLine=find(/Registro:/i);
  // Guia vazia no PDF: o próximo rótulo ("Remessa:", "Senha:") não é a guia.
  const guide=(lines.map(x=>(x.match(/Guia:\s*(\d[\d.\-\/]*)/i)||[])[1]).find(Boolean))||'';
  const registro=(registroLine.match(/Registro:\s*(\d+)/i)||[])[1]||'';
  // O número do atendimento é o Registro; a Guia fica guardada à parte.
  const attendanceRaw=registro||guide;
  const attendance=normalizeAttendance(attendanceRaw);
  const insurer=(insurerLine.match(/Convenio:\s*\d*\s*(.*?)\s+Registro:/i)||[])[1]||'';
  const admission=(stayLine.match(/Inicio Tratamento:\s*(\d{2}\/\d{2}\/\d{4})/i)||[])[1]||'';
  const discharge=(stayLine.match(/Alta:\s*(\d{2}\/\d{2}\/\d{4})/i)||[])[1]||'';
  let mainGroup='Não classificado',subGroup='',sector='',items=[];
  // Conferência por seção: cada bloco do PDF termina com uma linha "Total ..." com o subtotal dele.
  const checks=[];let open=null;
  const closeOpen=(expected)=>{ if(open&&open.items){ checks.push({...open,sum:Math.round(open.sum*100)/100,expected,ok:expected==null?null:Math.abs(open.sum-expected)<0.02}); } open=null; };
  const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
  const parseMoney=s=>{const v=String(s||'').replace(/[^\d,.-]/g,'').replace(/\./g,'').replace(',','.');return Number(v)||0;};
  for(const rawLine of lines){
    const line=rawLine.replace(/\s+/g,' ').trim();
    if(!line.startsWith('|')&&/(^|\s)Total\b/i.test(line)&&open&&open.items){
      const m=line.match(/([\d.]+,\d{2})\s*$/);
      closeOpen(m?parseMoney(m[1]):null);
      continue;
    }
    const main=line.match(/^\*---\s*(.*?)\s*---\*$/);
    if(main){
      closeOpen(null);
      let heading=main[1].trim().replace(/\s+/g,' ');
      // Dados do prestador (nome empresarial/CNPJ) não fazem parte do grupo de cobrança.
      heading=heading.split(/\s+CNPJ\s*:/i)[0].trim();
      if(/^RECURSOS COMPLEMENTARES\s*\//i.test(heading)){
        const rest=heading.replace(/^RECURSOS COMPLEMENTARES\s*\/\s*/i,'').trim();
        const subMatch=rest.match(/^(Outros|Patologia Clínica|Patologia Clinica|Laboratório|Laboratorio)\b/i);
        mainGroup='RECURSOS COMPLEMENTARES';
        subGroup=subMatch?subMatch[1].toUpperCase():'';
      }else{
        mainGroup=heading.toUpperCase();
        subGroup='';
      }
      sector='';
      continue;
    }
    const materialSub=line.match(/^\*---\s*(Material Hospitalar|Medicamentos|Soluções|Solucoes|Nutrição Clínica|Nutricao Clinica|Nutrição|Nutricao)\s*-\s*(.*?)\s*$/i);
    if(materialSub){closeOpen(null);subGroup=materialSub[1].trim().toUpperCase();sector=materialSub[2].split(/\s+CNPJ\s*:/i)[0].trim();continue;}
    const heading=line.match(/^\*---\s*(.*?)\s*$/);
    if(heading){
      closeOpen(null);
      const h=heading[1].trim();
      // Nas diárias, o título logo abaixo do grupo é sempre o setor de uso (ex.: "U.T.I", "Enfermaria").
      if(norm(mainGroup).includes('DIARIAS E TAXAS')) sector=h.replace(/\s{2,}.*/,'').trim();
      else if(/^(Centro Cirurgico|Pronto Socorro|Apartamento|Enfermaria|U\.?T\.?I\.?(?:\s+\w+)?)$/i.test(h)) sector=h;
      else {subGroup=h.replace(/\s{2,}.*/,'').trim();sector='';}
      continue;
    }
    if(!line.startsWith('|'))continue;
    const c=line.split('|').map(x=>x.trim());
    const code=(c[1]||'').replace(/\s/g,'');
    const desc=(c[2]||'').trim();
    // Código do item: só dígitos (78214548), com dígito verificador (7844262.1) ou de procedimento (10.10.401/1).
    if(!/^(?:\d{5,12}|\d{5,10}\.\d{1,2}|(?:\d{2}\.){1,4}\d{2,4}\/\d+)$/.test(code)||!desc)continue;
    if(/^(CODIGO|PROCEDIMENTO|DESCRICAO)$/i.test(norm(desc)))continue;
    let qty=1,unit=0,total=0;
    const groupNorm=norm(mainGroup);
    if(groupNorm.includes('DIARIAS E TAXAS') && c.length>=11){
      qty=parseMoney(c[7]);unit=parseMoney(c[8]);total=parseMoney(c[9]);
    }else if(groupNorm.includes('SERVICOS PROFISSIONAIS') && c.length>=14){
      qty=parseMoney(c[11]);total=parseMoney(c[12]);unit=qty?total/qty:total;
    }else if(groupNorm.includes('RECURSOS COMPLEMENTARES') && c.length>=11){
      qty=parseMoney(c[5]);unit=parseMoney(c[8]);total=parseMoney(c[9]);
    }else if(groupNorm.includes('MATERIAIS E MEDICAMENTOS') && c.length>=12){
      qty=parseMoney(c[8]);unit=parseMoney(c[9]);total=parseMoney(c[10]);
    }else continue;
    if(!total && unit && qty)total=qty*unit;
    if(!qty)qty=1;
    if(!unit)unit=total/qty;
    const effectiveGroup=subGroup?`${mainGroup} / ${subGroup}`:mainGroup;
    const key=effectiveGroup+'|'+sector;
    if(!open||open.key!==key){ closeOpen(null); open={key,group:effectiveGroup||'Não classificado',sector,items:0,sum:0}; }
    open.items++; open.sum+=total;
    items.push({group:effectiveGroup||'Não classificado',report_group:mainGroup,sub_group:subGroup,usage_sector:sector,code,description:desc,quantity:qty,billed_unit_value:unit,line_total:total,reference_unit_value:0});
  }
  closeOpen(null);
  if(!patient||!attendance)throw Error('PDF aberto, mas não identifiquei paciente e número do Registro/atendimento. Confira se o layout segue o padrão da conta hospitalar.');
  if(!items.length)throw Error('PDF aberto, mas não localizei itens nas tabelas. O layout precisa ser ajustado para este modelo de conta.');
  const totalLine=find(/Total Geral da Conta/i);
  const totalMatch=totalLine.match(/([\d.]+,\d{2})\s*\|?\s*$/);
  const total=totalMatch?parseMoney(totalMatch[1]):0;
  return {metadata:{attendance,attendance_raw:attendanceRaw,guide_number:guide,patient,insurer,account_type:'Internação',admission_date:toIsoDate(admission)||admission,discharge_date:toIsoDate(discharge)||discharge,total_billed:total||items.reduce((a,x)=>a+(x.line_total||x.quantity*x.billed_unit_value),0)},items,text_pages:pdf.numPages,model,checks};
}

module.exports = { parsePDF };
