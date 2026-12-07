'use strict';
/**
 * Conteúdo fixo da Educação continuada (V1.7). Só muda por atualização do sistema.
 * Revisado pela diretoria financeira do hospital.
 * Blocos: {h} subtítulo, {p} parágrafo, {ul}/{ol} listas, {table:{head,rows}}, {note} destaque.
 * No texto, **negrito**; {valor} e {min} são trocados pelas regras atuais de Configurações.
 */

const GUIDE_COMMON = [
  { p: 'O Lumen existe para que nenhum item usado no paciente deixe de ser cobrado e nenhuma cobrança vá para o convênio sem o registro que a sustenta. A auditoria encontra a falha; o setor que gerou a falha corrige; a auditoria confere.' },
  { h: 'Conceitos' },
  { ul: [
    '**Conta do paciente**: tudo o que foi usado ou realizado no atendimento, importado do PDF do SPData pelo número de Registro. A conta nunca fecha: pode ser reimportada ou receber itens a qualquer momento.',
    '**Não conformidade (NC)**: uma falha encontrada na auditoria — item sem checagem, sem prescrição, sem registro, cobrado errado ou não cobrado.',
    '**Cobrança ausente**: item usado ou realizado que não está na conta. É lançado pela auditoria como "item não cobrado" e gera a NC junto.',
    '**Setor responsável**: quem vai corrigir. Pode ser da **Assistência** (cuidado ao paciente) ou do **Apoio** (farmácia, OPME, faturamento...).',
    '**Profissional que gerou a NC**: categoria e nome de quem originou a falha. Serve para orientar e treinar, não para punir.',
    '**Glosa (no Lumen)**: perda definitiva porque o setor não corrigiu. Não é a glosa do convênio, mas costuma ser a causa dela.',
    '**Prazo**: contado em horas úteis, conforme o calendário em Configurações. Começa quando a NC é encaminhada.',
  ] },
  { h: 'As 5 etapas' },
  { ol: [
    '**Auditar**: a auditoria abre a conta, confere os itens com o prontuário, gera as NCs e conclui a auditoria da conta.',
    '**A encaminhar**: a auditoria confere as NCs registradas e encaminha ao setor. O prazo começa aqui.',
    '**Em correção**: o setor corrige (ou justifica por que não há o que corrigir) e envia para validação.',
    '**A validar**: a auditoria confere a resposta: valida, devolve ao setor ou registra a glosa.',
    '**Concluídas**: a NC termina como **Solucionada** (corrigida e validada) ou **Glosada** (não corrigida).',
  ] },
  { h: 'Regras que valem para todos' },
  { ul: [
    'Acima de **{valor}** o setor precisa justificar a resposta com pelo menos **{min}** caracteres. O anexo é sempre opcional.',
    'A devolução ao setor não tem limite de vezes; a cada devolução o prazo volta a correr.',
    'A glosa é decisão da auditoria, sempre com justificativa, e fica no histórico.',
    'Tudo o que acontece com uma conta ou NC fica registrado: quem fez, o quê e quando.',
    'Cada pessoa usa o próprio login. Login compartilhado tira o valor do histórico.',
  ] },
  { h: 'Quem faz o quê' },
  { table: { head: ['Etapa (auditoria · setor)', 'Auditor', 'Setor (quem corrige)', 'Gestor assistencial ou administrativo', 'Gestão financeira', 'Administrador'], rows: [
    ['1. Auditar · Em auditoria', 'Importa a conta, audita os itens, gera NC, lança item não cobrado, audita o dia ou a conta', '—', '—', 'Consulta', 'Tudo o que o auditor faz'],
    ['2. Encaminhar · A receber', 'Confere e encaminha', 'Vê só a quantidade', 'Vê só a quantidade', 'Consulta', 'Idem'],
    ['3. Em correção · A corrigir', 'Acompanha o prazo; glosa se vencer', 'Corrige ou justifica e envia dentro do prazo', 'Acompanha as equipes e cobra; não corrige', 'Acompanha os gargalos', 'Idem'],
    ['4. Validar · Em validação', 'Valida, devolve ou glosa', 'Corrige de novo se devolvida', 'Acompanha', 'Consulta', 'Idem'],
    ['5. Concluídas', 'Consulta', 'Consulta', 'Indicadores dos seus setores', 'Indicadores do hospital; autoriza exclusões', 'Usuários, setores, configurações, lixeira'],
  ] } },
  { h: 'Perguntas frequentes' },
  { ul: [
    '**Recebi uma NC que não é do meu setor. O que faço?** Responda justificando que não é do setor. A auditoria devolve ou corrige o encaminhamento.',
    '**Não há o que corrigir. Posso enviar mesmo assim?** Sim. Explique na justificativa e indique onde a auditoria pode conferir.',
    '**A NC voltou como "devolvida". Por quê?** A auditoria não aceitou a resposta. O motivo aparece na NC.',
    '**O que acontece se o prazo vencer?** A NC continua com o setor, mas a auditoria pode registrar a glosa.',
    '**Digitei e fechei sem querer. Perdi tudo?** O sistema pergunta antes de sair sem salvar.',
    '**A tela pediu para recarregar. Por quê?** O sistema foi atualizado. Recarregue para usar a versão nova.',
  ] },
];

/** O que cada perfil faz no dia a dia (aparece no topo do guia do perfil). */
const GUIDE_PROFILE = {
  Auditor: { title: 'Guia do Lumen para a Auditoria', steps: [
    'Comece pela tela de início: ela mostra as contas para auditar, as respostas para validar e os prazos que vencem hoje.',
    'Na etapa 1, abra a conta, confira os itens com o prontuário e use "Gerar NC" na linha do item. Item usado e não cobrado: "Lançar item não cobrado".',
    'Audite os lançamentos de cada dia ou, ao terminar, clique em "Auditar conta completa".',
    'Na etapa 2, marque as NCs e encaminhe. Use "Enviar no WhatsApp" para avisar o responsável do setor.',
    'Na etapa 4, valide, devolva com o motivo ou registre a glosa.',
  ] },
  Setor: { title: 'Guia do Lumen para o Setor', steps: [
    'Abra "Minhas NCs": ali estão as NCs que a auditoria encaminhou para o seu setor, com o prazo de cada uma.',
    'Leia o que foi encontrado e o local no prontuário. Corrija o registro, se couber, ou explique por que não há o que corrigir.',
    'Clique em "Enviar para validação". Acima de {valor}, escreva a justificativa (mínimo de {min} caracteres); o anexo é opcional.',
    'Se a auditoria devolver, o motivo aparece na NC. Corrija e envie de novo.',
    'Acompanhe em "Enviadas" e "Concluídas" o que já foi resolvido.',
  ] },
  'Gestor de área': { title: 'Guia do Lumen para Gestores assistenciais e administrativos', steps: [
    'Você acompanha as NCs dos setores marcados no seu cadastro. Quem corrige é a equipe do setor; você orienta e cobra.',
    'Em "NCs dos meus setores", a etapa "Em correção nas equipes" mostra o que está com cada setor e o que vence hoje.',
    'Use "Cobrar no WhatsApp" para enviar o resumo ao responsável do setor.',
    'Nos Indicadores, veja onde as NCs se repetem nos seus setores, por motivo e categoria profissional.',
    'Use os números para orientar as equipes: o objetivo é corrigir a causa, não procurar culpados.',
  ] },
  'Gestão financeira': { title: 'Guia do Lumen para a Gestão financeira', steps: [
    'Acompanhe o Fluxo (só consulta) e os Indicadores: onde as NCs se repetem, por setor, motivo e categoria profissional.',
    'Autorize ou recuse os pedidos de exclusão de NC em "Exclusões a autorizar".',
    'Na Educação continuada, acompanhe a adesão às leituras por setor e por pessoa.',
    'Use os números para orientar as equipes: o objetivo é corrigir a causa, não procurar culpados.',
  ] },
  Administrador: { title: 'Guia do Lumen para o Administrador', steps: [
    'Cadastre usuários com o login nome.sobrenome e as permissões de cada um.',
    'Em Setores, defina a área (Assistência ou Apoio), o responsável e o WhatsApp de cada setor.',
    'Em Configurações, mantenha o calendário de horas úteis, a regra da justificativa e os números de convênio usados na Educação continuada.',
    'A lixeira guarda contas excluídas pelo prazo configurado; depois a exclusão é definitiva.',
  ] },
};

const READINGS = [
  {
    id: 'qualidade-eficiencia', minutes: 6,
    title: 'A qualidade da operação assistencial e seus reflexos sobre a eficiência financeira do hospital',
    stats: 'geral',
    body: [
      { p: 'Qualidade assistencial e resultado financeiro não são assuntos separados: são o mesmo processo visto de dois lados. Todo cuidado bem feito e bem registrado vira receita que o hospital consegue defender. Todo cuidado com falha — no ato ou no registro — vira custo, retrabalho ou perda.' },
      { h: 'O cuidado que não dá certo custa caro' },
      { p: 'O 2º Anuário da Segurança Assistencial Hospitalar no Brasil, do IESS, estimou que os eventos adversos consumiram R$ 10,6 bilhões só no sistema privado de saúde e ocuparam 14,3 milhões de leitos-dia em um ano. O 1º Anuário observou que pacientes com evento adverso ficavam internados cerca de três vezes mais do que o previsto.' },
      { p: 'Para o hospital, isso significa leito ocupado sem novo paciente, insumos consumidos sem previsão e uma conta que o convênio tende a contestar. Antes de ser financeiro, o prejuízo é humano: o mesmo estudo estimou 36 mil mortes evitáveis por eventos adversos graves em um ano.' },
      { h: 'O cuidado que dá certo, mas não está registrado, também custa' },
      { p: 'Há um segundo tipo de perda, menos visível: o cuidado prestado corretamente que não aparece na conta, ou aparece sem o registro que o comprova. Nos hospitais associados à Anahp, a glosa inicial das operadoras ficou em cerca de 15,9% em 2025: de cada R$ 100 faturados, quase R$ 16 foram contestados de início. A maior parte é revertida em recurso, mas o hospital financia esse valor enquanto espera — o prazo médio de recebimento chegou a 77 dias.' },
      { p: 'Cada glosa revertida exige alguém buscando prontuário, escrevendo recurso e acompanhando prazo. Cada glosa mantida é receita perdida de um serviço já prestado e já pago pelo hospital: mão de obra, medicamento, material.' },
      { h: 'Onde nasce a eficiência' },
      { ol: [
        '**Prescrição completa**: o que não foi prescrito não se sustenta na cobrança.',
        '**Execução checada**: o que foi feito precisa estar checado, com horário e responsável.',
        '**Consumo lançado**: o material e o medicamento usados precisam estar na conta.',
        '**Registro coerente**: evolução, prescrição, checagem e conta contando a mesma história.',
      ] },
      { p: 'Quando os quatro estão alinhados, a conta sai certa na primeira vez, o convênio tem menos o que contestar e o caixa entra mais cedo.' },
      { h: 'O papel do Lumen' },
      { p: 'A auditoria interna funciona como um filtro antes do convênio. Cada NC registrada é uma falha encontrada dentro de casa, quando ainda dá para corrigir sem prejuízo. Os indicadores mostram onde as falhas se repetem — por setor, motivo e categoria profissional — e permitem agir na causa, e não só no efeito.' },
    ],
    keys: ['Qualidade e resultado financeiro são o mesmo processo.', 'Falha no cuidado gera custo; falha no registro gera glosa.', 'A conta certa nasce na prescrição, na checagem, no lançamento e no registro.', 'Corrigir dentro de casa é sempre mais barato do que recorrer depois.'],
    quiz: [
      { q: 'Segundo o 2º Anuário do IESS, quanto os eventos adversos consumiram no sistema privado em um ano?', options: ['R$ 1 milhão', 'R$ 10,6 bilhões', 'R$ 100 mil'], answer: 1, explain: 'Além do dano ao paciente, o evento adverso prolonga a internação e consome recursos.' },
      { q: 'Nos hospitais Anahp, a glosa inicial em 2025 ficou perto de:', options: ['1%', '5%', '16%'], answer: 2, explain: 'Quase R$ 16 de cada R$ 100 foram contestados de início, mesmo que boa parte seja revertida.' },
      { q: 'Onde nasce a conta certa?', options: ['No faturamento', 'Na prescrição, checagem, lançamento e registro', 'No recurso de glosa'], answer: 1, explain: 'O faturamento só consegue cobrar o que a assistência registrou.' },
    ],
    refs: [
      ['IESS e Feluma — 2º Anuário da Segurança Assistencial Hospitalar no Brasil (resumo)', 'https://medicinasa.com.br/?p=3321'],
      ['IESS e UFMG — 1º Anuário da Segurança Assistencial Hospitalar no Brasil (resumo)', 'https://www.iess.org.br/cms/rep/bracada5minutos3brasileirosmorremnoshospitaisporfalhasquepoderiamserevitadas_0trmo95q.pdf'],
      ['Futuro da Saúde — glosa inicial e final nos hospitais Anahp em 2025', 'https://futurodasaude.com.br/?p=45965'],
      ['Legismap — Balanço Observatório Anahp, 9ª edição: prazo médio de recebimento', 'https://legismap.com.br/conteudos/artigos-e-noticias/alerta-hospitais-fecham-2025-com-glosas-e-prazos-de-recebimento-ainda-em-patamares-criticos'],
    ],
  },
  {
    id: 'enfermagem-perdas', minutes: 6,
    title: 'A enfermagem não é só cuidado: é garantia de redução de perdas e de crescimento institucional',
    stats: 'enfermagem',
    body: [
      { p: 'A enfermagem é a equipe que está com o paciente 24 horas por dia, e por isso é também quem mais produz informação sobre o atendimento. Um parecer do Coren-BA, citando o Cofen, aponta que os registros de enfermagem representam cerca de metade das informações do prontuário. Quando esse registro é completo, o hospital tem como provar o que fez. Quando falha, o cuidado existiu, mas para o convênio é como se não tivesse existido.' },
      { h: 'O registro é dever profissional, não burocracia' },
      { ul: [
        '**Resolução Cofen nº 736/2024**: dispõe sobre o Processo de Enfermagem. Cabe ao enfermeiro registrar todas as etapas; aos demais membros da equipe, a anotação de enfermagem e a checagem.',
        '**Resolução Cofen nº 754/2024**: normatiza o prontuário eletrônico na enfermagem e admite como assinatura o login e a senha individual e intransferível. Revogou a antiga Resolução nº 429/2012.',
        '**Código de Ética (Resolução Cofen nº 564/2017)**: inclui entre os deveres registrar no prontuário as informações indispensáveis ao processo de cuidar.',
      ] },
      { p: 'Ou seja: o registro protege o paciente, o profissional e o hospital ao mesmo tempo.' },
      { h: 'Onde a enfermagem evita perdas' },
      { table: { head: ['Situação', 'O que acontece', 'Como evitar'], rows: [
        ['Medicamento administrado sem checagem', 'O convênio glosa: não há prova de que foi dado', 'Checar no horário, no ato'],
        ['Material usado e não lançado', 'O hospital paga o material e não cobra', 'Lançar o consumo no turno em que foi usado'],
        ['Procedimento sem anotação (curativo, sondagem, acesso)', 'Cobrança sem sustentação', 'Anotar o que foi feito, quando e por quem'],
        ['Material sobrando sem devolução', 'Cobrança indevida ou perda de estoque', 'Devolver à farmácia e registrar'],
        ['Login compartilhado', 'Registro sem autor confiável', 'Cada profissional com o próprio acesso'],
      ] } },
      { h: 'De custo a valor' },
      { p: 'Um hospital que confia nos registros da enfermagem fatura melhor, recorre menos e negocia com mais força com as operadoras, porque tem dados para mostrar. A equipe de enfermagem que domina esse processo deixa de ser vista só como custo de pessoal e passa a ser reconhecida como parte do resultado da instituição — e isso abre espaço para investimento em pessoas, treinamento e estrutura.' },
      { p: 'No Lumen, cada NC com a categoria Enfermagem não é uma acusação. É um ponto concreto de melhoria, que o setor pode corrigir e transformar em aprendizado para a equipe.' },
    ],
    keys: ['O registro de enfermagem é dever ético e legal, previsto nas normas do Cofen.', 'Sem checagem e anotação, o cuidado prestado não se sustenta na conta.', 'Lançar consumo e devolver sobras evita perda e cobrança indevida.', 'Login individual é o que dá validade ao registro eletrônico.'],
    quiz: [
      { q: 'Pela Resolução Cofen nº 736/2024, a quem cabe a checagem e a anotação de enfermagem?', options: ['Só ao médico', 'Aos membros da equipe de enfermagem', 'Ao faturamento'], answer: 1, explain: 'O enfermeiro registra todas as etapas do Processo de Enfermagem; a equipe faz anotação e checagem.' },
      { q: 'Um medicamento foi administrado, mas não foi checado. O que tende a acontecer?', options: ['Nada', 'O convênio glosa por falta de prova', 'O valor dobra'], answer: 1, explain: 'Sem checagem, não há comprovação de que o medicamento foi dado.' },
      { q: 'Por que o login deve ser individual?', options: ['Para facilitar a troca de turno', 'Porque ele funciona como a assinatura do profissional no prontuário eletrônico', 'Não precisa ser'], answer: 1, explain: 'A Resolução Cofen nº 754/2024 admite login e senha individuais e intransferíveis como assinatura.' },
    ],
    refs: [
      ['Cofen — Resolução nº 736/2024 (Processo de Enfermagem)', 'https://www.cofen.gov.br/resolucao-cofen-no-736-de-17-de-janeiro-de-2024'],
      ['Cofen — Resolução nº 754/2024 (prontuário eletrônico na enfermagem)', 'https://cofen.gov.br/wp-content/uploads/2024/05/Resolucao-754-2024_DOU-no-Pag.-229.pdf'],
      ['Cofen — Resolução nº 429/2012, revogada pela nº 754/2024', 'https://cofen.gov.br/?p=9263'],
      ['Coren-BA — Parecer técnico sobre checagem de medicamentos', 'https://www.coren-ba.gov.br/wp-content/uploads/2016/11/PT-014-PADR%C3%83O-CORRETO-DE-CHECAGEM-DE-MEDICAMENTOS.pdf'],
    ],
  },
  {
    id: 'faturamento-leito', minutes: 5,
    title: 'O faturamento começa no leito: o papel da assistência na conta hospitalar',
    stats: 'registro',
    body: [
      { p: 'O setor de faturamento monta e envia a conta, mas não cria o que está nela. Tudo o que pode ser cobrado nasce de um ato assistencial registrado: uma prescrição, uma checagem, uma evolução, um consumo lançado. Por isso a responsabilidade pela conta é compartilhada — e a maior parte dela está com quem cuida do paciente.' },
      { h: 'O caminho da receita' },
      { ol: [
        '**Admissão e autorização**: recepção e guias verificam cobertura e pedem autorização ao convênio.',
        '**Atendimento**: médicos, enfermagem e equipe multiprofissional prestam o cuidado.',
        '**Registro**: prescrição, checagem, anotação, evolução e lançamento de consumo.',
        '**Conta**: o sistema do hospital consolida os itens registrados.',
        '**Auditoria interna**: confere conta e prontuário e aponta as não conformidades (o Lumen).',
        '**Faturamento**: envia a conta ao convênio no padrão TISS.',
        '**Análise do convênio**: paga, ou glosa o que não está sustentado.',
        '**Recurso e recebimento**: o hospital recorre das glosas e recebe.',
      ] },
      { p: 'As etapas 2 e 3 definem o que as etapas 6 a 8 conseguem fazer. Um faturamento excelente não recupera um registro que não existe.' },
      { h: 'O convênio analisa documentos, não intenções' },
      { p: 'O padrão TISS, obrigatório pela Resolução Normativa ANS nº 501/2022, define como hospital e operadora trocam guias, contas e demonstrativos de análise. Quando o auditor do convênio analisa uma conta, ele compara o que foi cobrado com o que está no prontuário. A Resolução CFM nº 1.638/2002 define o prontuário como documento único do atendimento, e um parecer do CRM-MG lembra que o relatório de gastos com materiais e medicamentos também faz parte dele.' },
      { p: 'Se a conta diz uma coisa e o prontuário diz outra — ou não diz nada — o convênio fica com o prontuário.' },
      { h: 'Quem faz o quê na conta' },
      { table: { head: ['Quem', 'Contribuição para a conta'], rows: [
        ['Médico', 'Prescrição completa, evolução, justificativa de procedimentos e materiais especiais'],
        ['Enfermagem', 'Checagem, anotação de procedimentos, lançamento de consumo, devoluções'],
        ['Multiprofissional (fisioterapia, nutrição, psicologia...)', 'Registro de cada atendimento realizado'],
        ['Farmácia e OPME', 'Dispensação correta, rastreabilidade e baixa do que foi usado'],
        ['Auditoria interna', 'Conferência, NCs e acompanhamento da correção'],
        ['Faturamento', 'Montagem, envio, recurso e recebimento'],
      ] } },
      { h: 'O que isso muda no dia a dia' },
      { p: 'Cada profissional da assistência pode se perguntar, ao fim do turno: o que eu fiz hoje está registrado de forma que outra pessoa consiga comprovar? Se a resposta for sim, a conta daquele paciente já está mais perto de sair certa.' },
    ],
    keys: ['O faturamento só cobra o que a assistência registrou.', 'O convênio confronta a conta com o prontuário.', 'A responsabilidade pela conta é de todos que tocam o paciente.', 'Auditoria interna é a chance de corrigir antes de o convênio ver.'],
    quiz: [
      { q: 'Qual etapa define o que o faturamento consegue cobrar?', options: ['O recurso de glosa', 'O registro assistencial', 'O pagamento'], answer: 1, explain: 'O faturamento só cobra o que está registrado e sustentado no prontuário.' },
      { q: 'Qual norma torna obrigatório o padrão TISS?', options: ['Resolução Normativa ANS nº 501/2022', 'Lei Geral de Proteção de Dados', 'Código de Defesa do Consumidor'], answer: 0, explain: 'O TISS padroniza guias, contas e demonstrativos entre hospitais e operadoras.' },
      { q: 'Quando conta e prontuário divergem, em geral o convênio:', options: ['Aceita a conta', 'Fica com o que está no prontuário', 'Paga em dobro'], answer: 1, explain: 'O prontuário é o documento que comprova o atendimento.' },
    ],
    refs: [
      ['ANS — RN nº 501/2022, padrão TISS (parecer CBR com a referência)', 'https://cbr.org.br/wp-content/uploads/2022/05/Parecer-sobre-Adocao-do-Padrao-TISS.pdf'],
      ['CFM — Resolução nº 1.638/2002 (prontuário médico)', 'https://www.legisweb.com.br/legislacao/?id=98099'],
      ['CRM-MG — Parecer nº 13/2019 (relatório de gastos como documento do prontuário)', 'https://sistemas.cfm.org.br/normas/arquivos/pareceres/MG/2019/13_2019.pdf'],
    ],
  },
  {
    id: 'registro-prova', minutes: 5,
    title: '"O que não está registrado não foi feito": o prontuário como prova assistencial, legal e financeira',
    stats: 'registro',
    body: [
      { p: 'A frase é dura, mas resume como o prontuário funciona fora do leito. Para a equipe que assume o plantão, para um processo judicial ou para o auditor do convênio, o atendimento é aquilo que está registrado. Um cuidado excelente sem registro não pode ser comprovado.' },
      { h: 'Três funções do mesmo documento' },
      { table: { head: ['Função', 'Para quem', 'O que precisa estar lá'], rows: [
        ['Assistencial', 'Equipe que continua o cuidado', 'O que foi avaliado, decidido e feito, em ordem cronológica'],
        ['Legal', 'Paciente, profissional, hospital, Justiça', 'Autoria, data, hora e conteúdo fiel ao que aconteceu'],
        ['Financeira', 'Faturamento e convênio', 'Prescrição, execução e consumo que sustentam cada item cobrado'],
      ] } },
      { p: 'A Resolução CFM nº 1.638/2002 define o prontuário como documento único do atendimento e tornou obrigatória a Comissão de Revisão de Prontuários nas instituições de saúde. Na enfermagem, o Cofen orienta o registro pelas Resoluções nº 736/2024 e nº 754/2024 e pelo Guia de Recomendações para Registro de Enfermagem (Resolução nº 514/2016). A Lei nº 13.787/2018 trata da digitalização e do uso de sistemas informatizados para a guarda do prontuário.' },
      { h: 'O que torna um registro válido' },
      { ul: [
        '**Identificado**: quem fez, com nome e registro profissional, ou login individual no sistema.',
        '**Datado**: data e horário do ato, e não só do registro.',
        '**Legível e claro**: sem abreviações que só o autor entende.',
        '**Completo**: o que foi feito, como, com qual material ou medicamento e qual foi a resposta do paciente.',
        '**Fiel e no tempo certo**: escrito durante ou logo após o ato, sem "completar depois de memória".',
        '**Corrigido do jeito certo**: erro se corrige com nova anotação identificada, nunca apagando ou rasurando.',
      ] },
      { h: 'Os erros que mais viram NC' },
      { ol: [
        'Medicamento ou material na conta sem prescrição correspondente.',
        'Prescrição sem checagem de administração.',
        'Procedimento realizado sem anotação (curativo, sondagem, punção, aspiração).',
        'Horários incoerentes entre prescrição, checagem e evolução.',
        'Registro sem identificação do profissional.',
      ] },
      { p: 'Cada um desses pontos é pequeno no plantão e grande na conta: é exatamente o tipo de inconsistência que o convênio usa para glosar.' },
    ],
    keys: ['Para quem não estava presente, o atendimento é o que está registrado.', 'O prontuário tem função assistencial, legal e financeira ao mesmo tempo.', 'Registro válido: identificado, datado, legível, completo, fiel e corrigido sem rasura.', 'Coerência entre prescrição, checagem, evolução e conta evita glosa.'],
    quiz: [
      { q: 'Como se corrige um erro no registro?', options: ['Apagando', 'Rasurando por cima', 'Com nova anotação identificada'], answer: 2, explain: 'A correção precisa deixar claro o que mudou, quem corrigiu e quando.' },
      { q: 'Qual norma do CFM define o prontuário como documento único?', options: ['Resolução nº 1.638/2002', 'Resolução nº 736/2024', 'RN nº 501/2022'], answer: 0, explain: 'A nº 736/2024 é do Cofen e a RN nº 501/2022 é da ANS.' },
      { q: 'Um curativo foi feito, mas não anotado. Para o convênio:', options: ['Foi feito', 'Não pode ser comprovado', 'É cobrado em dobro'], answer: 1, explain: 'Sem anotação não há prova, e a cobrança tende a ser glosada.' },
    ],
    refs: [
      ['CFM — Resolução nº 1.638/2002 (texto anexado pela Vigilância Sanitária do Rio)', 'https://vigilanciasanitaria.prefeitura.rio/wp-content/uploads/sites/84/2023/05/RESOLUCAOCFMN1.638DE10DEJULHODE2002.pdf'],
      ['Cofen — Resolução nº 736/2024 (cita a Resolução nº 514/2016, Guia de Registro)', 'https://cofen.gov.br/wp-content/uploads/2024/01/Resolucao-736-2024.pdf'],
      ['Cofen — Resolução nº 754/2024 (prontuário eletrônico)', 'https://cofen.gov.br/wp-content/uploads/2024/05/Resolucao-754-2024_DOU-no-Pag.-229.pdf'],
      ['Legismap — Prontuário eletrônico e a Lei nº 13.787/2018', 'https://legismap.com.br/conteudos/artigos-e-noticias/a-evolucao-do-prontuario-eletronico-comunicacao-eficaz-e-segura-na-jornada-do-paciente'],
    ],
  },
  {
    id: 'glosas', minutes: 6,
    title: 'Glosas: o que são, por que acontecem e como cada setor ajuda a evitá-las',
    stats: 'glosa',
    body: [
      { p: 'Glosa é o valor da conta que o convênio se recusa a pagar, total ou parcialmente, por considerar a cobrança indevida ou mal comprovada. Nos hospitais associados à Anahp, cerca de R$ 5,8 bilhões em serviços prestados ficaram retidos em glosas ao longo de 2024, o equivalente a 15,89% do valor faturado.' },
      { note: 'No Lumen, "glosa" tem outro sentido: é a perda definitiva registrada pela auditoria interna quando o setor não corrige a NC. Ela existe justamente para evitar a glosa do convênio — ou para medir quanto o hospital perderia com ela.' },
      { h: 'Glosa inicial e glosa final' },
      { p: 'A glosa inicial é o que o convênio contesta na primeira análise. A glosa final é o que fica perdido depois dos recursos. Nos hospitais Anahp, de uma glosa inicial de cerca de 15%, só por volta de 2% acaba mantida. Parece pouco, mas a diferença custa caro: o hospital financia o valor contestado durante meses, enquanto recorre.' },
      { h: 'Os três grandes tipos' },
      { table: { head: ['Tipo', 'Exemplos', 'Quem mais previne'], rows: [
        ['Administrativa', 'Dados do paciente errados, falta de autorização, guia TISS incompleta, prazo de envio perdido', 'Recepção, guias, faturamento'],
        ['Técnica', 'Item sem prescrição, sem checagem, sem justificativa clínica; material incompatível com o procedimento', 'Médicos, enfermagem, farmácia, OPME'],
        ['Contratual ou de preço', 'Valor diferente da tabela negociada, item não previsto no contrato ou no pacote', 'Faturamento, comercial, auditoria'],
      ] } },
      { p: 'As glosas técnicas são as que mais dependem da assistência — e as que o Lumen mais ajuda a evitar.' },
      { h: 'O ciclo de vida de uma glosa evitável' },
      { ol: [
        'Um material é usado no paciente, mas a checagem não é feita.',
        'A conta é enviada com o material cobrado.',
        'O auditor do convênio não encontra a comprovação no prontuário e glosa.',
        'O faturamento busca o prontuário, não encontra o registro e não tem como recorrer.',
        'O hospital perde o valor do material — que já comprou, estocou e usou.',
      ] },
      { p: 'Se a auditoria interna encontra a falha no passo 2, o setor ainda pode corrigir o registro dentro das regras, ou a cobrança é ajustada antes do envio. Essa é a lógica do fluxo do Lumen.' },
      { h: 'Como cada um ajuda' },
      { ul: [
        '**Assistência**: prescrever, checar e anotar no momento do ato; lançar e devolver material corretamente.',
        '**Farmácia e OPME**: dispensar o que foi prescrito, com rastreabilidade.',
        '**Recepção e guias**: cadastro correto e autorização antes do procedimento.',
        '**Auditoria interna**: encontrar a falha cedo e acompanhar a correção até o fim.',
        '**Faturamento**: enviar no prazo e recorrer com base em documento.',
      ] },
    ],
    keys: ['Glosa é receita de serviço já prestado que o hospital não recebe.', 'A maior parte da glosa inicial é revertida, mas custa tempo, trabalho e caixa.', 'Glosas técnicas nascem na assistência e são as mais evitáveis.', 'Encontrar a falha antes do envio é o melhor recurso de glosa.'],
    quiz: [
      { q: 'Quanto os hospitais Anahp tiveram retido em glosas em 2024?', options: ['Cerca de R$ 5,8 bilhões', 'Cerca de R$ 58 mil', 'Nada'], answer: 0, explain: 'O valor equivale a 15,89% do que deveriam receber.' },
      { q: 'Item sem checagem é exemplo de glosa:', options: ['Administrativa', 'Técnica', 'Contratual'], answer: 1, explain: 'Glosas técnicas envolvem falta de comprovação ou justificativa clínica.' },
      { q: 'Qual a diferença entre glosa inicial e final?', options: ['Nenhuma', 'A inicial é a contestação na primeira análise; a final é o que fica perdido após recurso', 'A final é sempre maior'], answer: 1, explain: 'Nos hospitais Anahp, de cerca de 15% de glosa inicial, por volta de 2% acaba mantida.' },
    ],
    refs: [
      ['Anahp — Balanço Observatório, 7ª edição (glosa inicial e glosa mantida)', 'https://www.anahp.com.br/wp-content/uploads/2025/09/Balanco_Observatorio_Anahp_7a-edicao.pdf'],
      ['Legismap — R$ 5,8 bilhões retidos em glosas em 2024', 'https://legismap.com.br/conteudos/artigos-e-noticias/hospitais-apelam-por-mudancas-na-relacao-com-as-operadoras'],
      ['ANS — RN nº 114/2005, padrão TISS: guias e demonstrativo de análise de conta', 'https://www.legisweb.com.br/legislacao/?id=102555'],
    ],
  },
];

/** Dicas do dia (uma por dia, em rodízio). */
const TIPS = [
  'Ao gerar uma NC, informe o local no prontuário. O setor corrige mais rápido quando sabe exatamente onde olhar.',
  'Antes de concluir a auditoria da conta, decida os itens que não vieram no último PDF: manter ou remover.',
  'Justificativa boa diz o que foi corrigido e onde a auditoria pode conferir. Exemplo: "checagem registrada na folha de 10/11, 22h".',
  'Devolver uma NC com o motivo claro economiza uma segunda devolução.',
  'Login é assinatura: nunca compartilhe o seu.',
  'Use "Enviar no WhatsApp" para avisar o responsável do setor logo depois de encaminhar.',
  'NC acima do valor de justificativa merece atenção redobrada: é ali que está a maior parte do risco.',
];

const PASS_MIN = 2; // acertos mínimos (de 3) para registrar "Li e compreendi"

function publicReading(r) { // sem as respostas do quiz
  return { ...r, quiz: r.quiz.map((x) => ({ q: x.q, options: x.options })) };
}

module.exports = { GUIDE_COMMON, GUIDE_PROFILE, READINGS, TIPS, PASS_MIN, publicReading };
