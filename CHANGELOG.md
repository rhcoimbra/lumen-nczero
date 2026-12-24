# Lumen · NC Zero (antigo AUDIT MED) — histórico de versões

## 2.7.4 — 24/12/2026 (auditar só o setor filtrado)
- **Conta do paciente › Por data:** com setor filtrado, o botão passa a ser **"Auditar UTI 1 de 22/12"** (ou "Auditar 2 setores de 22/12") e audita só o que está no filtro. Sem setor filtrado, continua **"Auditar lançamentos de 22/12"**.
- **Correção (2.7.0 a 2.7.3):** com filtro de setor ligado, "Auditar lançamentos de..." mostrava a quantidade do filtro, mas auditava todos os setores do dia.
- **Por setor:** botão **"Auditar setor ..."**, que audita o setor em todos os dias da conta; a confirmação lista os dias e as quantidades.
- **Desfazer** logo após auditar por setor (na mensagem, por 20 segundos). Item que ganhou NC nesse meio-tempo não é alterado.
- **Setores pendentes neste dia:** cada dia mostra os setores que faltam; clicar filtra por ele. O dia só fica "Auditado" quando todos os setores terminam.
- **Lançado após a auditoria** passa a valer também por setor, mesmo com o dia ainda aberto.
- **Auditar conta completa** avisa quando há filtro de setor ligado, porque audita todos os setores.
- Escolher um setor mantém o dia selecionado. A auditoria por setor entra no histórico e nos indicadores de eficiência.
- Banco: migração 21 (backup automático antes). Dias já auditados continuam como estão.

## 2.7.3 — 24/12/2026 (acabamento visual dos filtros)
- O filtro de **vários setores** (conta do paciente) agora tem a mesma altura, largura e seta dos demais filtros, com o texto centralizado.
- A permissão de importação passa a se chamar **"Importar e cadastrar contas"** (sem "incluir itens").

## 2.7.2 — 24/12/2026 (botão de envio em lote também no rodapé)
- Em **A encaminhar** e **Em correção**, uma barra no rodapé da lista repete o botão **Encaminhar selecionadas** / **Enviar selecionadas para validação** e mostra quantas NCs estão marcadas (aparece só quando há seleção). O botão do topo continua.

## 2.7.1 — 24/12/2026 (envio em lote também no Fluxo da auditoria › 3. Em correção)
- A tela **Fluxo da auditoria › 3. Em correção** ganhou caixas de seleção e o botão **Enviar selecionadas para validação** (antes só existia em Minhas NCs). NC acima do limite de justificativa continua sendo enviada uma a uma.

## 2.7.0 — 24/12/2026 (devolutiva: filtros, ordenação, auditor ligado ao usuário, visibilidade por categoria, editar NC, lote)
- **Limpar filtros** em Contas, Auditar, NCs (fluxo e Minhas NCs), conta do paciente e Eficiência da auditoria.
- **Contas:** clique no cabeçalho para ordenar (paciente, convênio, internação, progresso, total faturado; clicar de novo inverte; seta indica o sentido). Novos filtros separados **"Importação: responsável"** (quem fez a última importação/atualização, inclui "Não informado") e **"NC gerada por"**; a lista mostra "Atualizada por Fulano · data".
- **Conta do paciente:** filtro de **setor de uso com vários setores**, valendo para "Por data" (inclusive a coluna de dias) e "Por setor"; itens em **ordem alfabética ou padrão da conta** (a escolha fica lembrada).
- **Removido "Incluir item na conta"** de todas as telas.
- **Auditor ligado ao usuário (corrige a duplicidade da Mylenna):** a NC passa a guardar quem registrou pelo **usuário**, não pelo texto do nome. O ranking e os filtros mostram o nome do cadastro. Administração › Usuários › **"Nomes de auditor sem cadastro"** liga nomes soltos de NCs antigas ao usuário correto. Novo campo **Profissão** no usuário define Enfermeiro/Médico/Outros no ranking.
- **Visibilidade por usuário:** no cadastro do usuário escolha os **setores** e as **categorias de profissional** que ele vê nas NCs (vê o que está nos setores marcados E nas categorias marcadas; nada marcado = todas). Vale para quem não é da auditoria.
- **Fluxo com o setor:** marcar NCs e **Enviar selecionadas** para validação (as que exigem justificativa são enviadas uma a uma).
- **Anexar várias contas de uma vez:** vários PDFs/CSVs em fila, com resumo no fim (novas, atualizadas, precisam de atenção, erro).
- **Editar NC** (em vez de excluir): quantidade, valor, motivo, descrição e gravidade. Livre antes de enviar ao setor; depois, só a auditoria; o histórico guarda antes e depois.
- Banco: migração 20 (backup automático antes). Importações novas registram o responsável; as antigas foram preenchidas pelo histórico.

## 2.6.6 — 24/12/2026 (manter todos os itens fora do último PDF)
- Novo botão **"Manter todos os itens fora do último PDF"** no aviso amarelo da conta do paciente: pede confirmação, mantém de uma vez todos os itens que não vieram no último PDF (sem decidir um por um) e libera a conclusão da auditoria. A ação fica no histórico da conta. Remover continua item a item.

## 2.6.5 — 23/12/2026 (devolutiva da auditoria: NC com mais informação, dias no setor, indicador por auditor e Eficiência da auditoria)
- **Gerar NC pede a quantidade da NC** (padrão = quantidade do item) e o valor é **proporcional** (unitário × quantidade da NC). Quando o item foi importado só com o total (unitário zerado), o unitário é calculado por total ÷ quantidade. NCs antigas mantêm o valor que já tinham.
- **Card da NC na visão do setor** com 8 campos: Atendimento, Situação, Quantidade NC (com "de N do item"), Data NC (com hora), Lançamento do item (data e hora), Prazo, Valor unit. e Valor total. Auditoria e Gestão financeira mantêm o card de 4 campos.
- **Minhas NCs / NCs dos setores** ganha a coluna de dias no mesmo padrão da conta do paciente ("Todos os dias" + um bloco por dia, com NCs, valor e "N de M corrigidas"). Os dias seguem a **data de lançamento do item**; um botão troca para **data de registro da NC** (a escolha fica guardada no navegador). Há legenda explicando a data. Gestores com vários setores também têm "Por setor". A lista mostra "Qtd. NC · lançado · NC · unit.".
- **Indicadores financeiros:** nova visão **Auditor (quem registrou)**, em quantidade e R$, e o flag **"Auditor: Todos | Enfermeiros | Médicos | Outros"** (pela categoria profissional do cadastro do usuário; sem categoria = Outros), que filtra a página, os KPIs, a lista e o Excel. O Excel traz a coluna "Registrada por".
- **Nova guia Análise › Eficiência da auditoria:** Ranking (posição, setores, qtd., valor, participação, resolução e KPIs laterais), Prazos, Qualidade, Produtividade e Cobertura; ficha de cada auditor comparada com a média da equipe e evolução mensal; filtros de período, setor, convênio e profissão; **Exportar Excel** (uma aba por guia) e **Tela cheia / PDF** (cartaz com pódio, tabela e KPIs, com a logomarca do Natus). Quem tem a permissão "painel gerencial" vê todos; o auditor vê só a própria ficha.
- O tipo do auditor (Enfermeiros/Médicos/Outros) casa o nome da NC com o cadastro **sem diferenciar maiúsculas, acentos e espaços extras**, e o ranking mostra o nome como está no cadastro.

## 2.6.4 — 07/12/2026 (correção da marca no menu)
- Some a **borda escura** em volta do ícone do Lumen no menu lateral (o contorno padrão dos ícones estava sendo aplicado ao quadrado). Sem outras mudanças.

## 2.6.3 — 07/12/2026 (ícone do Lumen)
- A marca do Lumen volta a ser o **sol no horizonte** (menu, tela de entrada e aba do navegador), agora nas cores do Natus (petróleo e amarelo). Os ícones dos módulos e os ícones dos setores do Natus continuam como na 2.6.2.

## 2.6.2 — 07/12/2026 (cores do Natus e gráfico de Pareto)
- **Cores do sistema = cores do Natus:** petróleo #006784 (menu, banner, botões, títulos, tela de entrada), azul #4B92AC e amarelo #E8C20D nos destaques, em vez do verde-azulado escuro de antes. A marca do Lumen passa a combinar com a tela; na entrada ela ganha um contorno branco fino.
- **Gráfico de Pareto do relatório mensal mais elegante:** barras mais finas, as que somam até 80% em petróleo e as demais em azul claro; linha de acumulado fina; menos linhas de grade; **nomes das barras curtos**, em até duas linhas na horizontal (sem "de/da/do" e com abreviações quando precisa). O nome completo aparece ao passar o mouse.

## 2.6.1 — 07/12/2026 (ajuste visual da marca)
- A marca do Lumen e os ícones dos módulos (NC Zero, Glosa Zero, Orçamento, Repasse médico) passam a ser **quadrados petróleo cheios, sem borda e sem pontos**, mais fortes e legíveis em tamanho pequeno. Ícone maior na tela de entrada; some o quadradinho cinza ao lado de "NC Zero". Os ícones de setor do Natus ficam como na 2.6.0.

## 2.6.0 — 07/12/2026 (identidade visual do Lumen e ícones dos setores)
- **Identidade visual do Lumen:** novo ícone do sistema (moldura quadrada com faíscas de luz) no menu, na tela de entrada e na aba do navegador. O módulo NC Zero aparece com o ícone próprio ao lado do nome. Os ícones de Glosa Zero, Orçamento e Repasse médico ficam prontos em `public/icons/lumen` (SVG e PNG) para quando os módulos entrarem.
- **Ícones dos setores do Natus** (48 ícones do material do Natus) ao lado do nome do setor nas NCs (lista, cartões e detalhe), nas contas agrupadas por setor, na lista de setores, nas tabelas de Indicadores e de Eficiência e na Apresentação semanal. O ícone é escolhido pelo nome do setor; setor sem ícone parecido recebe um ícone neutro.
- Nenhuma regra, dado ou migração mudou (banco continua na migração 19).

## 2.5.1 — 07/12/2026 (nome)
- O programa passa a se chamar **Lumen NC Zero** nas mensagens do servidor, no `run.bat`, no relatório de atualização do banco e no instalador. Nenhuma regra mudou.

## 2.5.0 — 07/12/2026 (Indicadores de Eficiência, relatório mensal, apresentação semanal, feriados)
- **Excel dos Indicadores** com as datas: Data da Auditoria, do Encaminhamento, da correção, da validação ou devolução e da conclusão, mais devoluções ao setor, tempo do setor e situação do prazo.
- **Novo menu Indicadores de Eficiência** (o antigo vira "Indicadores financeiros"): prazo do setor em destaque, tempo de cada etapa, atrasos, devoluções, cortes por setor, convênio, auditor e período, e Excel.
- **Prazo do setor = 24 horas corridas sem sábado, domingo e feriado** (sexta 18h vence segunda 18h). Demais etapas: 4 horas dentro do expediente. NC enviada fora de dia útil começa a contar na primeira hora do dia útil seguinte. Em Configurações dá para voltar ao modo anterior.
- **Cadastro de feriados** em Configurações, já com nacionais, Maranhão e São Luís (Carnaval e Corpus Christi entram desativados); botão para carregar outro ano.
- **Relatório mensal de NCs** (8 quadros: motivos, itens, categorias, setores, repetições; Pareto, mapas de calor, R$ ou quantidade), PDF e Excel. Setor vê o próprio recorte e uma comparação anônima com a média do hospital; coordenação de categoria vê a categoria inteira.
- **Apresentação semanal** (somente quem tem a permissão "Painel gerencial de NCs"): slides na tela, tela cheia e PDF, com campo de altas editável.
- **Usuários:** categorias profissionais coordenadas; novas permissões "Relatório mensal de NCs" e "Painel gerencial de NCs". Logomarca do Natus enviada em Configurações.
- **Banco:** migração 19.

## 2.4.1 — 07/12/2026 (Diárias e Taxas, Pacotes, OPME)
- **Tipo "Taxas" renomeado para "Diárias e Taxas"** em todas as telas, filtros e indicadores; as contas já importadas são atualizadas sem perder auditoria.
- **Novo tipo Pacotes**, separado de Diárias e Taxas (reconhecido pelo título do grupo; grupos de pacote já existentes são reclassificados).
- **Novo tipo OPME**, separado de Materiais (órteses, próteses e materiais especiais). Corrige o leitor do PDF S.P.Data, que não reconhecia títulos de grupo com menos de 6 letras (ex.: "OPME" ficava dentro do grupo anterior).
- **Materiais e Medicamentos seguem o relatório:** a classificação vem do título do grupo; a separação automática só atua no grupo misto "Materiais e medicamentos". O aviso de títulos trocados virou uma observação discreta, que não bloqueia a importação.
- **Banco:** migração 18.

## 2.4.0 — 04/12/2026 (novo PDF da conta e CSV da consulta)
- **Leitor do novo modelo de PDF** (S.P.Data "Gerador de relatórios"): cabeçalho com PRONT./REG./CONTA, entrada e alta com hora, setor de uso pelo CDC, data e hora de cada item e valor total da linha. Confere pelo total da conta; os subtotais por setor do relatório são ignorados (estão com erro). O PDF antigo continua funcionando.
- **Importação por CSV** (consulta do sistema do hospital): acentos em UTF-8 ou no padrão do Windows, separador ";" ou ",", números com ponto ou vírgula, hora "0807". Alta vazia = paciente internado. Colunas opcionais aproveitadas quando vierem: VALOR_TOTAL, NUMERO_GUIA, TIPO_CONTA, TIPO_PRODUTO.
- **PDF novo e CSV atualizam a mesma conta sem duplicar:** a comparação é por código + data/hora + quantidade.
- **Materiais × medicamentos:** quando o relatório traz os dois no mesmo grupo, o sistema separa automaticamente (descrição, dose, unidade). Na conta, o botão "É medicamento" / "É material" corrige o item; a escolha fica guardada pelo código e vale para todas as contas e as próximas importações.
- **Aviso de títulos trocados:** se o grupo "Medicamentos" vier cheio de materiais (ou o contrário), a tela de importação avisa antes de importar.
- Grupo "Serviços hospitalares" passa a ser classificado como Taxas.
- **Banco:** migração 17 (memória por código).

## 2.3.0 — 27/11/2026 (fluxo que fala com cada perfil)
- **Barra do fluxo por perfil:** cada etapa mostra de quem é a vez ("Sua vez", "Com a auditoria", "Com o setor", "Resultado"), o nome conforme o perfil, o número e o próximo passo. Os cards em que a ação é de quem está logado têm borda na cor da luz. Uma frase calculada com os números do momento diz o que fazer agora.
  - Auditoria: Auditar → Encaminhar → Em correção no setor → Validar → Concluídas.
  - Setor: Em auditoria → A receber → A corrigir → Em validação → Concluídas (concluídas do mês). "A receber" mostra só a quantidade; "Em auditoria", o total de contas do hospital.
  - Gestores e Gestão financeira: a etiqueta mostra o dono da etapa e a marca "Gargalo" aponta onde o fluxo está parado.
- **Perfis novos:** Gestor assistencial e Gestor administrativo. Veem só os setores marcados no cadastro, acompanham e cobram pelo WhatsApp, não corrigem nem respondem NC. Indicadores filtrados pelos setores deles.
- **Gestor passa a se chamar Gestão financeira** (mesmas permissões; os usuários existentes mudam de nome automaticamente).
- Guia da Educação continuada para os gestores de área e tabela "Quem faz o quê" atualizada.
- **Banco:** migração 16 (nome do perfil).

## 2.2.0 — 27/11/2026 (novo visual Lumen, mesmas funções)
- **Nome na tela:** "Lumen · NC Zero" no menu, na aba do navegador, no login e nas mensagens de WhatsApp. Pasta, endereço, banco e arquivos não mudam.
- **Identidade nova:** menu claro, cor da "luz" só no que pede ação, títulos em Bricolage Grotesque e textos em Figtree (as duas embutidas, funcionam sem internet), botões e cartões mais arejados.
- **Menu em 3 grupos** (Trabalho, Análise, Sistema). As telas de administração viram uma entrada só, com abas no topo e os mesmos contadores.
- **Barra do topo:** busca com atalho Ctrl K, botão "Importar conta" sempre visível e sino com o que precisa de atenção.
- **Início:** frase do dia, sugestão de por onde começar ("Continuar pela conta X"), sol com a % da fila de hoje auditada e os 3 passos do dia.
- **Fluxo:** etapas em caminho, frase explicando cada etapa, lista com nome do paciente em letra normal, barra de progresso e marcas "Itens novos", "Retroativo" e "Prazo vencido".
- **Conta:** cabeçalho novo, trilha do processo da conta (Auditar itens → Registrar NCs → Encaminhar → Auditar conta completa) e coluna de dias à esquerda, com a opção "Todos os dias". Nada saiu: "Por setor de uso", auditar o dia, auditar a conta completa, retroativos e itens sem data continuam iguais.
- **Indicadores:** frase-resumo calculada dos dados, comparação com o período anterior de mesmo tamanho e composição por tipo de produto.
- **Banco:** sem migração nova.

## 2.1.1 — 27/11/2026 (tipos de item em destaque e datas nas contas antigas)
- **Tipos de item em destaque dentro da conta:** Materiais, Medicamentos, Honorários, Taxas, Exames e Nutrição Clínica ganham um bloco próprio, com nome maior, ícone e cor. Na mesma linha aparecem itens, valor e situação ("X pendentes" ou "tudo auditado"). Cada bloco abre e fecha; os que têm pendência já abrem sozinhos. Vale para as visões "Por data" e "Por setor de uso".
- **Datas nas contas já importadas:** na primeira inicialização, o sistema relê o PDF guardado de cada conta e preenche data e hora dos itens que ainda não tinham. Não cria itens nem muda situações ou NCs. Itens manuais antigos recebem a data em que foram incluídos.
- **Aviso de porta ocupada:** se outro AUDIT MED já estiver aberto, a janela explica em português e sai sem abrir nem alterar o banco.
- **Banco:** migração 15 (preenchimento das datas).

## 2.1.0 — 27/11/2026 (conta por data do lançamento e auditoria do dia)
- **Data do lançamento em cada item:** a importação do PDF guarda a data de cada item e, em materiais, medicamentos, soluções e nutrição, a hora que vem ao lado do item. O ano vem do período da conta (inclusive internações que viram o ano).
- **Conta por data:** a conta abre em Data > Tipo de item > Item, do dia mais recente ao mais antigo. O botão "Por setor de uso" volta à visão anterior.
  - Cada dia mostra itens, valor e situação: Pendente, Auditado (quando e por quem) ou "itens lançados depois da auditoria".
- **Auditar lançamentos do dia:** botão em cada dia. Os itens do dia sem NC passam a auditados; os com NC seguem o fluxo da NC. O botão "Concluir auditoria desta conta" passa a se chamar **"Auditar conta completa"**.
- **Reimportação:** itens novos entram no dia deles. Item novo num dia já auditado (lançamento retroativo) fica destacado na conta, no item e na fila da etapa 1. A tela de importação mostra os dias com lançamentos novos.
- **Contas já importadas:** recebem as datas na próxima reimportação do PDF, sem duplicar itens.
- **Item lançado manualmente:** novo campo "Data do lançamento" (padrão: hoje).
- Inclui as adaptações para servidor da 2.0 (no Windows nada muda: continua em http://127.0.0.1:8765).
- **Banco:** migração 14 (data e hora dos itens e registro dos dias auditados).

## 2.0.0 — 16/11/2026 (primeira versão para servidor)
- **Pronto para o servidor da intranet** (Ubuntu Server 24.04, Node.js 24, Nginx com HTTPS):
  - porta pela variável `PORT` (padrão 3000 no servidor; no Windows continua 8765);
  - configuração por `.env` (com `.env.example` documentado): `APP_URL`, `PORT`, `HOST` e os caminhos do banco, dos anexos e dos backups;
  - dados fora da pasta do código (`/var/lib/audit-med`);
  - `trust proxy` habilitado e cookie de sessão `Secure` quando a `APP_URL` é https;
  - `GET /health` para monitoramento;
  - `npm run migrate` cria ou atualiza o banco sem subir o sistema;
  - cabeçalhos de segurança (CSP, X-Frame-Options, nosniff, Referrer-Policy);
  - encerramento limpo ao parar o serviço.
- **README.md** com a instalação no Ubuntu, arquivo do serviço systemd, arquivo do Nginx, cópia dos dados do Windows, backup e roteiro de atualização (`deploy/atualizar.sh`).
- Testado no Node.js 24.
- Sem mudança nas telas, regras ou banco de dados.

## 1.9.0 — 16/11/2026 (leitura completa do PDF e padronização de setores de uso e grupos)
- **Leitura do PDF (Emissão de Contas Analítica):**
  - lê o código de material e medicamento com dígito verificador (ex.: 7844262.1); antes essas linhas eram descartadas;
  - reconhece o setor "U.T.I" (com pontos), inclusive nas diárias;
  - Guia vazia fica vazia (antes gravava "Remessa:");
  - reconhece o subgrupo Nutrição Clínica;
  - o setor de uso vem só do que está ao lado do grupo; o cabeçalho (última localização do paciente) não é usado como setor.
- **Conferência por bloco:** cada bloco do PDF é comparado com o subtotal impresso nele; a tela diz qual bloco não fechou. A trava continua: a conta só é importada quando a soma dos itens bate com o total do PDF. A tela mostra o modelo reconhecido.
- **Novo tipo de produto: Nutrição Clínica** (sexto tipo, ao lado de Materiais, Medicamentos, Honorários, Taxas e Exames).
- **Administração › Setores de uso e grupos** (novo):
  - setores de uso: cada nome novo vindo do PDF entra "a revisar"; o nome padrão escolhido vale para as próximas importações e para as contas já importadas (o nome original do PDF fica guardado);
  - grupos da conta: grupo novo fica "a revisar" com o tipo sugerido pelo de-para, e o tipo pode ser trocado;
  - na importação, aviso "Novos neste PDF", com a opção de padronizar ali mesmo.
- **Banco:** migração 13 (cadastro de setores de uso, revisão dos grupos e nome original do setor nos itens).

## 1.8.2 — 16/11/2026 (semana de 7 dias)
- **Gráfico "A semana" na tela de Início:** passa a mostrar os **últimos 7 dias corridos** (hoje e os 6 anteriores), sempre com as 7 colunas.
  - Dia sem NC solucionada aparece com um traço na base e "0" em cinza (substitui o ocultar dias zerados da 1.8.1).
  - Rótulos com o dia da semana; o dia atual aparece como "hoje".
  - A frase e o valor que deixou de virar glosa consideram os 7 dias.

## 1.8.1 — 16/11/2026 (ajustes na tela de Início)
- **Gráfico "A semana":** a área cresce com as barras, e o nome do dia não invade mais o texto abaixo. Dias sem NC solucionada ficam ocultos.
- **Frase de abertura:** sem o "há nenhuma". Para quem acompanha (Gestor), a frase mostra as NCs em correção nos setores e quantas estão vencidas, e depois as respostas esperando validação.
- **"Precisa de atenção" vazio:** mensagem conforme o perfil. A sugestão de "adiantar a auditoria" aparece só para quem audita.

## 1.8.0 — 16/11/2026 (escolha do que importar, indicadores dinâmicos e exclusão na linha)
- **Tipo de produto padronizado** na importação (de-para do grupo do PDF):
  - Material Hospitalar e OPME → **Materiais**;
  - Medicamentos e Soluções → **Medicamentos**;
  - Serviços profissionais, honorários e procedimentos → **Honorários**;
  - Diárias e taxas → **Taxas**;
  - Patologia clínica e recursos complementares → **Exames**;
  - o que não se encaixar → **Outros**.
  - As contas já importadas recebem o mesmo de-para. Na conta, os itens aparecem agrupados pelo tipo.
- **Escolha do que importar (PDF):** depois de analisar o arquivo, a tela mostra os tipos com quantidade de itens e valor, **todos desmarcados**. Só o que for marcado entra na conta.
  - Na reimportação, a escolha anterior já vem marcada, e o que ficou de fora não entra sozinho.
  - A conta mostra o aviso **"Importação parcial: 2 de 5 tipos"**, com o botão "Importar outros tipos". O total faturado considera só o que foi importado.
- **Indicadores dinâmicos:**
  - cinco visões, em R$ e em quantidade: setor responsável, motivo, profissional que gerou a NC, gravidade e tipo de produto;
  - botão **R$ / Qtde**;
  - **clicar em uma barra filtra** todas as outras visões e os totais; os cliques se acumulam;
  - filtros de período (padrão: mês atual), convênio e situação; filtros ativos aparecem no topo;
  - lista das NCs filtradas e **exportação em Excel**.
- **Excluir NC na linha:** botão de lixeira nas etapas 2 a 5 do Fluxo e nas NCs da conta. O Administrador exclui direto; o Auditor solicita e o gestor ou administrador autoriza; NC encerrada só o Administrador exclui. O motivo continua obrigatório.
- **Descrição breve ao enviar para validação:** o campo abre na própria linha. Abaixo do limite é opcional (até 300 caracteres); em branco, vai "Corrigido pelo setor". Acima do limite, a justificativa obrigatória continua igual.
- **Banco:** migração 12, com o tipo de produto dos grupos e os tipos importados de cada conta.

## 1.7.0 — 14/11/2026 (educação continuada, WhatsApp e tela de início)
- **Tela "Início"** para cada perfil.
  - **Auditoria:** saudação, "Seu dia em três passos" (contas para auditar, respostas para validar e NCs para encaminhar), o que precisa de atenção, a semana de validações, a próxima leitura e a dica do dia.
  - **Setor:** as NCs para corrigir com o prazo, um reconhecimento com as NCs solucionadas no mês e a próxima leitura.
- **Educação continuada** (novo menu).
  - Guia do sistema para o perfil de quem entra.
  - 5 leituras fixas, cada uma com um quiz de 3 perguntas. Com 2 acertos, a leitura fica registrada como "Li e compreendi"; dá para refazer.
  - Quadro "No nosso hospital": números do AUDIT MED dos últimos 30 dias, mais os números de convênio informados em Configurações.
  - Gestor e Administrador veem a adesão por setor e por pessoa.
  - O conteúdo só muda por atualização.
- **Enviar no WhatsApp** (link gratuito do WhatsApp, sem integração paga).
  - Botão "WhatsApp" em cada NC em correção.
  - Botão "Enviar resumo ao gestor" por setor.
  - A mensagem não leva nome de paciente nem dado clínico, e pode ser editada antes de enviar.
- **Setores:** novos campos "Responsável" e "WhatsApp".
- **Configurações:** seção "Números de convênio" (glosa inicial, glosa final, prazo de recebimento e período).
- **Visual renovado:** mesma identidade (petróleo e âmbar), nova tela de entrada e a "linha do cuidado".
- **Banco:** migração 11, com o contato do setor, o progresso das leituras e os números de convênio.

## 1.6.1 — 13/11/2026 (proteção contra perder o que foi digitado)
- **Categorias do profissional que gerou a NC:** Enfermagem, Médico, Farmácia, Fisioterapia, Psicologia, Nutrição e Outro.
  - "Outro" abre o campo **"Qual?"**, obrigatório; a NC mostra "Outro: Fonoaudiologia".
  - Nos indicadores, tudo o que é "Outro" soma em Outro.
- **Aviso antes de sair sem salvar** nas janelas de formulário, na tela de Configurações e nos campos que abrem na linha (justificativa, devolução e glosa).
  - Aparece ao clicar no X, em Cancelar, apertar Esc, voltar no navegador, ou fechar ou recarregar a página.
  - Botões: Salvar, Sair sem salvar e Continuar editando. Sem nada digitado, fecha direto.
  - Clicar fora da janela não fecha mais formulários.
- **Aviso de sistema atualizado:** se o servidor for atualizado com a tela aberta, aparece "Recarregar" no topo. O servidor recusa alterações enviadas por uma tela de versão anterior, o que evita o erro de "categoria do profissional" visto na 1.6.
- **Banco:** migração 10, com o campo da descrição de "Outro".

## 1.6.0 — 13/11/2026 (o fluxo vira a tela)

### Navegação mais simples
- **Auditoria**, com 4 entradas no menu: **Fluxo**, **Contas**, **Indicadores** e **Administração**.
- **Setor**, com 1 entrada: **Minhas NCs** (abas Para corrigir, Enviadas e Concluídas).
- **Gestor:** vê o Fluxo só para consulta, mais Indicadores e aprovação de exclusões.
- **Barra fixa com as 5 etapas e as quantidades:** 1. Auditar → 2. A encaminhar → 3. Em correção → 4. A validar → 5. Concluídas.
- **Telas que saíram:**
  - Painel e Itens a auditar viraram a etapa 1, organizada por conta;
  - Não conformidades, Cobranças ausentes e Encaminhadas aos setores viraram as etapas 2 a 5;
  - as 5 páginas de indicadores viraram uma só;
  - "Meus filtros" passou para dentro de cada lista.

### Auditoria da conta
- **"Gerar NC"** na linha do item. Na tela da NC: **categoria do profissional que gerou** (Enfermagem / Médico / Farmácia / Outro) e o **nome**, os dois obrigatórios; "Registrado por" é automático.
- **Salvar a NC:** "Salvar" (fica em "A encaminhar") ou "Salvar e encaminhar ao setor".
- **"Lançar item não cobrado":** uma tela só. O item entra na conta e a NC de cobrança ausente é criada junto.
- **"Concluir auditoria desta conta"** substitui "Finalizar auditoria do dia": os itens sem NC viram Auditado e a conta sai da etapa 1. Só conclui depois de decidir os itens que não vieram no último PDF.

### Etapas das NCs
- **2. A encaminhar:** seleção múltipla e "Encaminhar selecionadas".
- **3. Em correção:** o setor envia pela linha. Com prazo vencido, aparece o botão Glosar.
- **4. A validar:** Validar (com confirmação), Devolver e Glosar na própria linha. A resposta do setor aparece na lista.
- **Nomes:**
  - NC: A encaminhar, Em correção, Aguardando validação, Solucionada, Glosada;
  - item: Pendente ou Auditado.

### Regra da justificativa configurável
- Em **Administração › Configurações**:
  - **Valor que exige justificativa** (padrão R$ 150,00);
  - **Mínimo de caracteres** (padrão 50).
  - As alterações ficam no histórico.
- **Setor, acima do valor:** justificativa obrigatória com contador de caracteres; **anexo opcional**.
- **Auditoria:** **valida sem observação obrigatória**.

### Atualização do banco (migração 9)
- Novo campo de categoria do profissional. As NCs antigas ficam com "não informada".
- Filtros salvos de NCs passam para as listas do fluxo.
- Filtros de "Itens a auditar" passam para a lista de contas quando há equivalente (busca, convênio, setor de uso); os demais são removidos e listados no relatório da atualização.

## 1.5.1 — 12/11/2026 (envio da correção em um clique)
- **"Enviar para validação" direto na linha da NC**, nas telas "Encaminhadas aos setores". O botão aparece para quem tem a permissão "Responder NCs encaminhadas aos seus setores".
  - **Até R$ 150,00:** clique em Enviar e depois em Confirmar envio. O sistema registra "Corrigido pelo setor".
  - **Acima de R$ 150,00:** abre embaixo da linha a justificativa e o anexo (PDF, PNG ou JPG), os dois **obrigatórios**. O servidor também confere essa regra.
  - O setor continua sem ver valores; o sistema só informa se a justificativa é exigida.
- **Novos nomes de situação:**
  - NC encaminhada passa a aparecer como **Em correção**; devolvida passa a **Devolvida para correção**.
  - A situação "Em correção" da conta passa a **Com NC em correção**.
- O botão **Nova conta** não aparece nas telas "Encaminhadas aos setores".

## 1.5.0 — 12/11/2026 (um único registro: a NC, encaminhada às áreas)

### A NC é o único registro
- **"Registrar pendência assistencial" foi removido.** A auditoria registra apenas **não conformidades**, que são encaminhadas aos setores (Assistência ou Apoio) para correção.
- Na tela **Registrar não conformidade**:
  - campo **"Registrado por"**, preenchido sozinho com o usuário logado e não editável;
  - campos opcionais **Gravidade** (Baixa/Média/Alta) e **Local no prontuário**.
- A ficha da NC mostra a gravidade, o local no prontuário e a área do setor.

### Setores: Assistência e Apoio
- Nova tela **Administração › Setores**: cada setor é classificado como **Assistência** ou **Apoio**. Você pode criar setores, mudar a área e desativar setores.
- Classificação inicial: Farmácia, OPME, Central OPME, Faturamento, Almoxarifado, Recepção e Auditoria são **Apoio**; os demais são **Assistência**.

### Menu "Encaminhadas aos setores" (substitui "Pendências assistenciais")
- Mostra só as NCs já encaminhadas, em quatro etapas: **Com o setor**, **Prazo vencido**, **Aguardando validação** (com o botão **Checado** na linha) e **Concluídas**.
- Filtro **Assistência / Apoio**, mais filtros por setor, motivo, profissional, auditor, situação, gravidade e período. Os filtros podem ser salvos em "Meus filtros".
- O usuário de setor vê só as NCs dos seus setores. "Não conformidades" continua sendo a visão completa da auditoria.

### Conversão automática dos dados da 1.4
- Cada pendência assistencial vira uma NC (valor R$ 0,00; o tipo da pendência vira o motivo) e mantém:
  - a situação;
  - as tratativas, o anexo e o histórico;
  - os pedidos de exclusão.
- O histórico registra "Convertida de pendência assistencial".
- Os tipos de pendência, a central, os indicadores e as permissões de pendência assistencial foram removidos.
- Os indicadores ganharam **Ocorrências por área** e **Ocorrências por gravidade**.

## 1.4.0 — 12/11/2026 (ajustes do time de auditoria + pendências assistenciais)

### Ajustes pedidos pelo time
- **Conta do paciente em Setor › Grupo › Item** (itens sem setor de uso ficam em "Setor não informado"), com filtro de setor.
- **Coluna de alerta antes do valor**: "Não encaminhada" com botão **Encaminhar** ao lado; e "Encaminhar N NC(s) pendente(s)" no topo da conta.
- **"Finalizar auditoria do dia"** (conta e Itens a auditar): os itens pendentes **do filtro atual** que não têm NC passam a **Checado**. Mostra antes quantos itens serão marcados, por setor e grupo, e registra no histórico. O "Conferido" item a item foi removido (fica o "Reabrir").
- **Lista de Contas com filtros**: período por data de entrada, de alta ou de importação; setor de uso; convênio; modalidade; internados/com alta; **auditor** (quem lançou a NC); situação.
- **Modalidade da conta** (Conta aberta ou Pacote): obrigatória ao importar (PDF/Excel) e no cadastro manual; editável na conta; contas antigas ficam "Não informada".
- **Profissional obrigatório** na NC: campo de texto com sugestões, nomes novos entram no cadastro, opção "Não identificado".
- **"Checado pela assistência"** substitui "Resolvido". Na Central, em "Aguardando validação", botão **Checado** direto na linha. Observação **obrigatória acima de R$ 150,00**. Devolver e Glosa continuam na ficha da NC.
- **Exclusão de NC**: quem tem a permissão exclui direto (com motivo); quem não tem **solicita**, e um gestor/administrador autoriza em **Administração › Exclusões a autorizar**. NC já checada ou glosada: só o Administrador. O registro completo fica guardado em "Registros excluídos".

### Pendências assistenciais (Fase 5)
- Tipos de pendência com lista inicial editável (**Administração › Tipos de pendência**).
- Registro na conta ou a partir de um item: tipo, setor responsável, profissional (obrigatório), gravidade (opcional), descrição, local no prontuário e anexo. Sem valor e sem bloqueio.
- Fluxo: encaminhar → resposta do setor → **Checado pela assistência** / devolver → **Não regularizada** (com justificativa). Prazo próprio configurável (24 h úteis).
- Central com filtros e filtros salvos; atalhos do menu (Em aberto, Com o setor, Aguardando validação, Concluídas); indicadores por tipo, setor, profissional e gravidade.

### Permissões novas
- Excluir NC ou pendência sem autorização · Autorizar exclusão · Registrar/encaminhar/validar pendências assistenciais · Responder pendências assistenciais. Administradores recebem todas; Auditor, Setor e Gestor recebem as do seu perfil.

## 1.3.0 — 12/11/2026 (foco no item e na não conformidade)

### A conta nunca fecha
- **"Liberar para faturamento" foi removido** (botão, regra e permissão). Contas que estavam liberadas voltam a "Auditada"; a data da liberação continua no histórico.
- A regra e a fila de **pós-auditoria** foram removidas: item novo é simplesmente um item pendente.
- A situação da conta passa a ser **apenas informativa** (itens pendentes, NCs abertas, NCs vencidas).

### Atualizar a conta pelo PDF
- Importar o PDF de um Registro que **já existe atualiza a conta**, com prévia antes de gravar:
  itens novos (entram pendentes), já existentes (ignorados, análises preservadas), itens que **não vieram no novo PDF** (sinalizados, nada é apagado) e totais antes/depois.
- Itens fora do último PDF: o auditor decide **Manter** ou **Remover** (item com NC não pode ser removido).
- Aviso de atendimento na lixeira com botão **"Restaurar conta"** para quem tem permissão.

### Itens a auditar (tela inicial do auditor)
- Lista de trabalho com os itens de todas as contas: filtros por busca, convênio, grupo, setor de uso, tipo de conta, situação (pendentes, conferidos, com NC, fora do último PDF) e período (hoje, 7 dias, 30 dias).
- "Conferido" e "NC" direto na lista; **conferência em lote** (seleção) e "marcar os pendentes deste grupo" na conta.
- **Filtros salvos por usuário** em "Meus filtros", no menu (itens e não conformidades).

### Não conformidades no centro
- Central com filtros por setor responsável, motivo, profissional, situação, tipo, prazo e período, e filtros salvos.
- O setor responsável é sugerido pelo setor de uso do item.
- Painel reorganizado: **fluxo das não conformidades** (registradas → com o setor → aguardando validação → encerradas), itens a auditar, itens que chegaram hoje, NCs por setor e por motivo.
- Menu: Itens a auditar · Contas · Não conformidades · Cobranças ausentes.

## 1.2.0 — 12/11/2026 (Fase 2: acesso, permissões e lixeira)

### Acesso
- **Primeiro acesso**: na primeira abertura o sistema pede a criação do usuário Administrador.
- **Login** com usuário no formato `nome.sobrenome` e senha (mínimo de 8 caracteres, com letras e números), guardada de forma protegida (scrypt).
- Senha provisória definida pelo administrador; **troca obrigatória** no primeiro acesso.
- **Bloqueio de 15 minutos** após 5 senhas erradas.
- **Sessão encerra após 60 minutos sem uso** (ajustável em Configurações).
- Botões de trocar senha e sair na barra lateral.

### Usuários e permissões (Administração > Usuários)
- Cadastro, edição, redefinição de senha, ativação e desativação. Usuários **não são excluídos**, para preservar o histórico.
- **Permissões por usuário**: o perfil (Administrador, Auditor, Setor, Gestor) traz as permissões iniciais e cada uma pode ser ligada ou desligada. Usuário com permissões diferentes do perfil aparece como "personalizado".
- Travas: sempre existe ao menos um administrador ativo; ninguém retira a própria administração nem se desativa.
- Usuários de setor veem apenas as contas e pendências **encaminhadas** aos seus setores, **sem valores**, e só respondem pelos seus setores.
- O servidor confere a permissão em todas as ações (não basta esconder o botão).

### Histórico
- Toda ação registra o **nome do usuário** (registros anteriores continuam como "Usuário local").
- Entradas no sistema, criação e alteração de usuários e de permissões ficam registradas.

### Lixeira de contas (Administração > Lixeira)
- Excluir conta exige permissão, **motivo** e a digitação do número do atendimento.
- A conta sai das filas e dos indicadores, mas pode ser **restaurada com todas as análises por 30 dias** (ajustável). Botão "Desfazer" logo após excluir.
- Depois do prazo, ou ao esvaziar a lixeira, a exclusão é definitiva (dados e anexos).
- **Registro permanente** de cada exclusão: quem, quando, por quê, resumo da conta e desfecho.
- Cadastrar ou importar um atendimento que está na lixeira é recusado com aviso.

### Anexos
- Somente **PDF, PNG e JPG**, conferindo também o conteúdo do arquivo.

## 1.1.0 — 12/11/2026 (Fases 0 e 1 + nova interface)

### Base segura (Fase 0)
- Servidor reorganizado em módulos (`src/`), com as mesmas rotas da V1.0.
- Atualizações do banco numeradas (`schema_migrations`): cada uma roda uma única vez.
- Backup automático do banco a cada inicialização (`data/backups`, últimos 30). Antes de uma atualização é criada uma cópia marcada `antes-atualizacao`, que não é apagada pela rotação.
- Relatório de cada atualização do banco em `data/backups/relatorio_atualizacao_*.txt`.
- Testes automáticos (`npm test`): valores, prazos, filas, situações da ocorrência, item pós-auditoria, importação Excel.
- Instalador `INSTALAR_ATUALIZACAO.bat` com cópia de segurança completa da pasta.

### Correções (Fase 1)
- **Valores**: `42.39` não vira mais `4239`; aceita `10,50`, `10.50`, `1.234,56`.
- **Dados corrigidos automaticamente** (ver relatório): SONDA FOLEY R$ 69.000,00 → R$ 690,00; NC #2 R$ 4.239,00 → R$ 42,39; NC #3 R$ 8.452,00 → R$ 845,20; itens com NC ajustados para "Auditado com NC".
- **Atendimento = Registro** do PDF (Guia guardada à parte); números guardados sem zeros à esquerda e encontrados dos dois jeitos.
- **Filas**: situação da conta calculada pelo sistema (Aguardando auditoria, Em auditoria, Em correção, Auditada, Liberada). Nenhuma conta fica fora das filas.
- **Prazos**: calculados e exibidos no horário de Brasília; nunca vencem em fim de semana ou feriado; ocorrência respondida sai da contagem de vencidas.
- **Ocorrências**: o servidor só aceita ações na ordem correta (encaminhar → responder → validar/devolver; glosa só após encaminhamento).
- **Item × NC**: item com ocorrência fica "Auditado com NC" e não pode ser marcado de outra forma.
- **Inclusão de itens em qualquer conta**: em conta auditada ou liberada, o item entra como pendência pós-auditoria; a conta não muda de fila. A liberação exige que o item seja auditado.
- **Cadastro duplicado**: oferece abrir a conta existente.
- **Importação Excel**: reimportar não duplica itens; total da conta calculado.
- Anexos que não sejam PDF ou imagem são baixados em vez de abertos no navegador.

### Nova interface
- Identidade visual nova (petróleo e âmbar, tipografia Figtree embutida).
- Painel com o fluxo das contas, prazos e atividade recente.
- Busca global de contas em todas as filas (atalho: tecla `/`).
- Tela da conta com progresso, bloqueios de liberação, filtros de itens, ocorrências e histórico lado a lado.
- Central de pendências com filtros por prazo e ações guiadas por situação.
- Nova fila "Pós-auditoria".
