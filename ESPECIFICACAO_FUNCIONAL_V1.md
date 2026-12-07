# Lumen · NC Zero (antigo AUDIT MED) — Especificação funcional (atualizada na V2.5)

## Regras da V2.5 (somam-se às anteriores)
- **Prazo do setor:** 24 h de relógio a partir do encaminhamento, sem contar sábado, domingo e feriado cadastrado. NC enviada em dia não útil começa a contar na primeira hora (início do expediente) do próximo dia útil. Modo anterior (horas úteis do expediente) disponível em Configurações.
- **Demais etapas** (Auditoria→Encaminhamento, Correção→Validação/devolução, Validação→Conclusão): meta de 4 h contadas só no expediente (seg a sex, 8h às 18h, configurável).
- **Feriados:** tabela própria (nacionais, Maranhão, São Luís; facultativos entram inativos).
- **Visibilidade do relatório mensal:** auditoria, diretoria e gerência veem tudo; setor vê as NCs já encaminhadas dos seus setores; coordenação de categoria vê a categoria em todos os setores; ambos veem comparação anônima com a média do hospital. Sem dados de paciente.
- **Apresentação semanal:** só com a permissão "Painel gerencial de NCs". Altas = contagem pelas contas com data de alta no período, com ajuste manual. Glosa = valor das NCs da semana encerradas como glosa.

## Regras da V2.4 (somam-se às anteriores)
1. **Formatos aceitos na importação da conta:** PDF antigo, PDF novo (S.P.Data, com "CDC:" e "PRONT./REG.") e CSV da consulta (um atendimento por arquivo). O formato é reconhecido pelo conteúdo.
2. **Chave dos itens (PDF novo e CSV):** código + data + hora + quantidade (+ ordem, para lançamentos idênticos). Os dois formatos atualizam a mesma conta sem duplicar.
3. **Valores:** usa o valor total de cada linha; no CSV sem VALOR_TOTAL, quantidade × valor unitário (pode diferir centavos do PDF). Conferência pelo total da conta; subtotais por setor ignorados.
4. **Alta vazia:** conta de paciente internado; uma importação posterior com alta preenche a data.
5. **Materiais × medicamentos (grupo misto):** 1) memória por código; 2) coluna de tipo do CSV; 3) nome de material; 4) dose/concentração ou unidade de medicamento (AMP, CMP...); 5) material. A correção na conta grava a memória do código e atualiza os itens desse código em todas as contas.
6. **Títulos trocados:** se 60% ou mais dos itens de um grupo Materiais/Medicamentos (mínimo 5) parecerem do outro tipo, a tela de importação avisa.

## Regras da V2.3 (somam-se às anteriores)
1. **Visão do fluxo:** quem vê todas as contas e audita (Auditor, Administrador) vê a visão da auditoria; quem vê todas e não audita (Gestão financeira) vê a mesma com o dono de cada etapa; quem responde NCs dos seus setores (Setor) vê a visão do setor; quem não vê todas e não responde (Gestor assistencial ou administrativo) vê a visão do setor somando os setores do cadastro, com o dono de cada etapa.
2. **Gestores de área:** permissões iniciais = ver indicadores; setores obrigatórios no cadastro; enxergam só NCs já encaminhadas dos seus setores; não respondem NC. Indicadores deles consideram só essas NCs.
3. **A receber (setor e gestores de área):** quantidade de NCs registradas e ainda não encaminhadas para os seus setores; o conteúdo não é exibido, porque a auditoria ainda pode revisar.
4. **Gargalo:** prazo do setor vencido; se não houver, validação atrasada na auditoria.
5. **Perfil Gestor → Gestão financeira:** só o nome muda; o nome antigo continua aceito ao cadastrar.

## Regras da V2.2 (somam-se às anteriores; só interface)
1. **Fila de hoje (Início):** % = contas auditadas hoje ÷ (auditadas hoje + contas com itens pendentes). "Auditada hoje" = conta com "Lançamentos do dia auditados" ou "Auditoria da conta concluída" registrado hoje e sem itens pendentes agora. Sem nada pendente nem auditado, mostra 100%.
2. **Por onde começar:** a conta com itens pendentes incluídos nas últimas 24 horas mais recente; se não houver, a conta com o item pendente mais antigo.
3. **Comparação dos indicadores:** mesmos filtros no período anterior de mesmo tamanho (ex.: 01 a 27/11 compara com os 27 dias anteriores). Só aparece quando há data inicial e final.
4. **Coluna de dias da conta:** abre no dia mais recente com pendência (ou no mais recente). "Todos os dias" mostra a visão anterior, com os dias abrindo e fechando.

## Regras da V2.1 (somam-se às anteriores)
1. **Data do lançamento:** cada item importado do PDF guarda a data do lançamento; a hora só quando o PDF a traz ao lado do item (materiais, medicamentos, soluções, nutrição). Sem ano no PDF, o ano é o do início do tratamento; data anterior ao início em mais de 31 dias passa ao ano seguinte. Item manual informa a data (padrão: hoje).
2. **Visão da conta:** por data (padrão; dias do mais recente ao mais antigo; itens sem data por último) ou por setor de uso.
3. **Auditoria do dia:** marca como "Auditado sem NC" os itens pendentes do dia sem NC e registra o dia como auditado (data, hora e usuário). Bloqueada enquanto houver item do dia fora do último PDF sem decisão. "Auditar conta completa" registra todos os dias.
4. **Lançamento retroativo:** item vindo do PDF, pendente, incluído depois da auditoria do seu dia. Fica destacado no dia, no item e na fila da etapa 1, até o dia ser auditado de novo. Itens incluídos manualmente pela auditoria não contam como retroativos.
6. **Datas retroativas (2.1.1):** na atualização, itens de PDF sem data recebem data e hora relendo o PDF guardado da conta (identificação antiga do item); itens manuais sem data recebem o dia da inclusão. Nada mais muda.
5. **Reimportação:** a identificação dos itens passa a considerar data e hora; itens importados antes da 2.1 são reconhecidos pela identificação antiga, recebem a data e não são duplicados.


## Regras da V1.9 (somam-se às anteriores)
1. **Leitura do PDF:** o código do item pode vir só com dígitos, com dígito verificador separado por ponto ou no formato de procedimento. O setor de uso é o texto ao lado do grupo (ex.: "Material Hospitalar - Pronto Socorro") ou o título logo abaixo das diárias; o cabeçalho nunca define setor de uso. Honorários e exames ficam sem setor quando o PDF não informa.
2. **Conferência por bloco:** cada bloco do PDF é comparado com o subtotal impresso. A importação continua exigindo que a soma dos itens seja igual ao total do PDF.
3. **Tipos de produto:** Materiais, OPME, Medicamentos, Honorários, Diárias e Taxas, Pacotes, Exames, Nutrição Clínica e Outros.
4. **Setores de uso:** cadastro próprio, separado dos setores responsáveis. Nome novo entra "a revisar". O nome padrão vale para as próximas importações e para os itens já importados; o nome original do PDF é preservado. Grafias diferentes podem receber o mesmo nome padrão.
5. **Grupos da conta:** grupo novo entra "a revisar" com o tipo sugerido pelo de-para; o tipo revisado prevalece sobre o de-para.
6. **Setor responsável:** continua sendo escolhido em cada NC; não há de-para automático entre setor de uso e setor responsável.


## Regras da V1.8 (somam-se às anteriores)
1. **Tipo de produto:** todo grupo de conta pertence a um tipo padronizado (Materiais, OPME, Medicamentos, Honorários, Diárias e Taxas, Pacotes, Exames, Nutrição Clínica ou Outros), definido pelo nome do grupo na importação.
2. **Importação por seleção (PDF):** a auditoria marca os tipos que entram; nada vem marcado. Os tipos importados ficam gravados na conta. Na reimportação, itens de tipos não marcados não entram e não contam como novidade; itens já importados nunca são removidos por desmarcar o tipo.
3. **Importação parcial:** a conta avisa quando há tipos do PDF que não foram importados; o total faturado é a soma dos itens importados.
4. **Indicadores:** contam NCs pela data de registro, com filtros de período, convênio, situação, setor responsável, motivo, profissional que gerou, gravidade e tipo de produto. Cada visão aplica os filtros das outras visões. NC sem item aparece como "Sem item".
5. **Exclusão de NC:** disponível na linha para quem audita ou administra. Administrador exclui direto; auditor solicita e gestor ou administrador autoriza; NC encerrada só o Administrador. Motivo obrigatório. Setores não excluem.
6. **Resposta do setor:** abaixo do limite de valor a descrição é opcional (máximo de 300 caracteres); acima, a justificativa é obrigatória com o mínimo configurado.


## Regras da V1.7 (somam-se às da V1.6)
1. **Início:** primeira tela de todos os perfis, com o resumo do dia. Setor vê só os próprios setores; valores só para quem tem permissão de ver valores.
2. **Educação continuada:** guia por perfil e 5 leituras fixas, alteradas apenas por atualização do sistema. Cada leitura tem quiz de 3 perguntas; com 2 acertos registra "Li e compreendi". Pode refazer; fica guardada a melhor nota, e uma leitura concluída não volta a pendente.
3. **No nosso hospital:** cada leitura mostra números do AUDIT MED dos últimos 30 dias, dentro do que o usuário pode ver, e os números de convênio digitados em Configurações pela diretoria.
4. **Adesão:** quem tem permissão de indicadores ou de gerenciar usuários vê as leituras concluídas por setor e por pessoa. Usuários sem setor aparecem em "Auditoria e gestão".
5. **WhatsApp:** envio pelo link gratuito do WhatsApp (wa.me), a partir do computador de quem envia. O número e o responsável ficam no cadastro do setor (10 a 13 dígitos). A mensagem nunca leva nome do paciente nem dado clínico; leva o número da NC, o motivo e o prazo.


## Regras da V1.6 (prevalecem sobre as anteriores)
1. **Fluxo em 5 etapas:** Auditar (por conta) → A encaminhar → Em correção → A validar → Concluídas (solucionadas ou glosadas). Cada ação fica em um lugar só.
2. **Menus:**
   - auditoria: Fluxo, Contas, Indicadores e Administração;
   - setor: Minhas NCs;
   - gestor: o Fluxo só para consulta.
3. **NC:**
   - categoria e nome do profissional que gerou, obrigatórios;
   - "Registrado por" automático;
   - gravidade e local no prontuário opcionais.
4. **Item não cobrado:** item e NC de cobrança ausente são criados juntos.
5. **"Concluir auditoria desta conta":** os itens pendentes sem NC viram Auditado. Exige decidir antes os itens fora do último PDF.
6. **Justificativa do setor:**
   - obrigatória acima do valor configurado (padrão R$ 150,00), com mínimo de caracteres configurado (padrão 50);
   - anexo opcional.
7. **Validação da auditoria:** observação opcional. Devolução sem limite de vezes. Glosa manual em "A validar" e nas NCs com prazo vencido.

## Regras da V1.5
1. **Um único registro: a não conformidade.** O registro separado de pendência assistencial deixa de existir. A NC é registrada pela auditoria e encaminhada ao setor responsável.
2. Campos da NC:
   - **"Registrado por"**: preenchido automaticamente com o usuário logado e não editável;
   - **Gravidade** (Baixa/Média/Alta): opcional;
   - **Local no prontuário**: opcional.
3. Cada setor tem uma **área**: **Assistência** ou **Apoio**. A área é editável em Administração › Setores e aparece nas listas, na ficha da NC e nos indicadores.
4. **"Encaminhadas aos setores"** lista só as NCs já encaminhadas, nas etapas:
   - Com o setor;
   - Prazo vencido;
   - Aguardando validação;
   - Concluídas.

   Tem filtro por área e filtros salvos. O usuário de setor vê apenas os seus setores.
5. Migração: as pendências assistenciais da V1.4 viram NCs com valor zero (o tipo vira o motivo), preservando situação, tratativas, anexos, histórico e pedidos de exclusão.
6. **V1.5.1 — envio do setor:** o setor envia a correção para validação na própria linha da NC. Até R$ 150,00 o envio é direto, com confirmação. Acima de R$ 150,00, justificativa e anexo são obrigatórios. O setor não vê valores.
7. As regras 4, 6 e 7 da V1.4, no que se referem a pendência assistencial, ficam substituídas por estas.

## Regras da V1.4
1. Conta do paciente organizada por **Setor de uso › Grupo › Item**.
2. **Finalizar auditoria do dia**: itens pendentes do filtro atual sem NC (e não marcados como fora do último PDF) passam a "Checado", com registro no histórico.
3. **Modalidade** da conta (Conta aberta / Pacote) obrigatória na importação e no cadastro manual.
4. **Profissional envolvido obrigatório** na NC e na pendência assistencial ("Não identificado" é aceito).
5. **"Checado pela assistência"** (antes "Resolvida"): observação obrigatória quando o valor da NC é maior que R$ 150,00.
6. **Exclusão de NC/pendência**: direta com a permissão "Excluir"; sem ela, por solicitação autorizada por quem tem "Autorizar exclusão". Registros encerrados só o Administrador exclui. O conteúdo completo fica arquivado (registros excluídos).
7. **Pendências assistenciais**: tipo, setor responsável, profissional, gravidade opcional, descrição, local no prontuário, anexo; fluxo encaminhar → resposta → checado pela assistência / devolvida → não regularizada; prazo próprio; não bloqueiam a conta.

## Regras da V1.3 (foco no item e na NC)
1. A unidade de trabalho é o **item** da conta; a auditoria é contínua, com o paciente internado ou de alta. A conta nunca fecha.
2. **Não existe liberação para faturamento.** A situação da conta é só informativa.
3. **Reimportar o PDF de um Registro existente atualiza a conta**: entram só os lançamentos novos (identificados por grupo, setor de uso, código, descrição, quantidade e valor, com a ordem de ocorrência para lançamentos idênticos). Itens que não vierem no novo PDF ficam sinalizados para o auditor manter ou remover; nada é apagado automaticamente.
4. O **responsável** pela NC é o **setor** (setor responsável). O profissional envolvido é opcional.
5. Tela inicial do auditor: **Itens a auditar**, com filtros e filtros salvos por usuário.

## Regras da V1.2 (Fase 2)
1. **Acesso**: login `nome.sobrenome` + senha; primeiro administrador criado na primeira abertura; senha provisória com troca obrigatória; bloqueio de 15 min após 5 erros; sessão encerra após 60 min sem uso.
2. **Permissões por usuário** (o perfil é modelo): importar/cadastrar/incluir itens; auditar itens e registrar NC; encaminhar/validar/devolver; aplicar glosa; liberar para faturamento; responder pendências dos seus setores; ver todas as contas; ver indicadores e valores; excluir conta (lixeira); gerenciar usuários; configurações.
3. **Setor**: sem "ver todas as contas", o usuário enxerga só as ocorrências já encaminhadas aos seus setores (e as contas delas), sem valores.
4. **Usuários não são excluídos**, apenas desativados. Sempre há ao menos um administrador ativo.
5. **Lixeira**: exclusão com motivo e confirmação do atendimento; restauração por 30 dias; exclusão definitiva após o prazo ou ao esvaziar; registro permanente.
6. **Anexos**: somente PDF, PNG e JPG.

## Regras alteradas ou detalhadas na V1.1
1. **Número do atendimento = Registro.** No PDF do SPData o atendimento é o campo *Registro*; a *Guia* fica guardada à parte. Números só com dígitos são guardados sem zeros à esquerda (`000028929` → `28929`) e a busca aceita as duas formas.
2. **Situação da conta é calculada pelo sistema**:
   - *Aguardando auditoria*: nenhum item auditado e nenhuma ocorrência.
   - *Em auditoria*: análise iniciada (algum item auditado ou ocorrência aberta ainda não encaminhada).
   - *Em correção*: ao menos uma ocorrência com o setor (encaminhada, em tratamento, devolvida ou aguardando validação).
   - *Auditada*: todos os itens auditados e nenhuma ocorrência em aberto.
   - *Liberada para faturamento*: ação própria do auditor; é definitiva.
   - Filas: *Contas para auditar* = Aguardando + Em auditoria; *Contas em correção* = Em correção; *Contas auditadas* = Auditada + Liberada.
3. **Inclusão de item após a auditoria**: itens podem ser incluídos em qualquer conta. Em conta *Auditada* ou *Liberada*, o item (ou a ocorrência) entra como **pendência pós-auditoria**: a conta não muda de fila, o lançamento fica sinalizado e aparece na fila *Pós-auditoria*. A liberação exige que todos os itens estejam auditados.
4. **Glosa = perda definitiva porque o setor não corrigiu.** Só pode ser aplicada a ocorrências já encaminhadas e não encerradas, com justificativa.
5. **Transições da ocorrência** validadas no servidor: Aberta → Encaminhada → (resposta) Aguardando reauditoria → Resolvida ou Devolvida (com motivo; prazo retoma o saldo) → …; glosa a partir de Encaminhada, Em tratamento, Devolvida ou Aguardando reauditoria.
6. **Prazos** calculados no horário de Brasília. O prazo do setor pausa quando o setor responde; a ocorrência passa a contar no prazo de validação da auditoria.
7. **Item com ocorrência** fica sempre "Auditado com NC".

---

## Especificação original V1.0

## 1. Objetivo
Aplicação local para apoiar a auditoria interna pré-faturamento de contas hospitalares, identificar não conformidades, encaminhar tratativas aos setores, controlar o prazo de resolução e registrar decisões do auditor sobre glosas.

## 2. Escopo da V1
- Entrada de contas por cadastro manual ou importação Excel.
- Busca da conta pelo número do atendimento.
- Importação de itens cobrados e organização por grupo.
- Auditoria individual de cada item.
- Registro de NC vinculada ao item da conta.
- Registro de cobrança ausente (item utilizado/realizado e não lançado).
- Comparação entre valor faturado e valor de referência.
- Encaminhamento a setor responsável, com SLA configurável em horas úteis.
- Resposta do setor com justificativa e anexo.
- Reauditoria pelo auditor.
- Decisão manual do auditor para classificar uma NC como glosa.
- Liberação da conta somente quando os itens estiverem auditados e as ocorrências encerradas.
- Dashboard e central de pendências.

## 3. Entidades principais
- **Conta:** atendimento, paciente, convênio, tipo, datas, valor total, situação e origem.
- **Grupo:** diárias, medicamentos, materiais, OPME, procedimentos, exames, taxas, honorários e outros.
- **Item de referência:** código, descrição, grupo e valor de referência.
- **Item da conta:** item efetivamente importado/cadastrado, quantidade, valor faturado, valor de referência e status da auditoria.
- **Não conformidade:** ocorrência vinculada à conta e, quando aplicável, ao item; também pode ser vinculada diretamente a um grupo e item de referência quando se tratar de cobrança ausente.
- **Tratativa:** resposta da área e anexo.
- **Notificação:** registro interno de encaminhamento.
- **Evento de auditoria:** histórico de ações relevantes.

## 4. Regras de negócio
1. O número do atendimento identifica a conta.
2. Uma conta possui diversos grupos; cada grupo possui diversos itens.
3. Cada item da conta deve ser marcado como Não auditado, Auditado sem NC ou Auditado com NC.
4. Não se presume que um item esteja regular por ausência de registro de NC; o auditor deve marcar que o item foi auditado.
5. A NC inicial tem fase **NC** e status operacional próprio.
6. O prazo de 24 horas úteis começa no encaminhamento ao setor, não no rascunho ou simples salvamento da ocorrência.
7. O expediente, dias de funcionamento e feriados são configuráveis. O sistema não encaminha/inicia o SLA enquanto o calendário não estiver configurado.
8. Ao vencer o prazo, o sistema sinaliza a ocorrência. Não converte automaticamente a NC em glosa.
9. Somente o auditor pode classificar a ocorrência como glosa, mediante justificativa registrada.
10. A área informa a solução e anexa evidências; somente o auditor pode validar a reauditoria.
11. O auditor pode devolver uma solução inadequada.
12. Cobrança ausente permite selecionar grupo e item de referência, informar quantidade, valor potencial e evidência do prontuário; o valor faturado é zero.
13. Os valores faturados e de referência são armazenados separadamente. Valores históricos devem ser preservados.
14. A auditoria pode ser salva parcialmente e retomada.
15. A liberação exige pelo menos um item cadastrado, todos os itens auditados e nenhuma NC em aberto. NC resolvida ou formalmente classificada como glosa é considerada encerrada para a trava de liberação.
16. As movimentações relevantes geram eventos de histórico.

## 5. Perfis previstos
- Administrador: configurações e cadastros.
- Auditor: importa/cadastra contas, audita itens, registra NCs, reaudita e decide sobre glosa.
- Setor responsável: recebe pendências, responde e anexa evidências.
- Gestor/Diretoria: consulta painéis e relatórios.

**Na entrega local atual, esses perfis ainda são demonstrativos e não substituem autenticação e autorização reais.**

## 6. Importação Excel
O importador lê a primeira aba do arquivo `.xlsx`, permite mapear cabeçalhos e agrupa as linhas pelo número de atendimento. O formato recomendado é uma linha por item, repetindo o atendimento para cada item. Campos recomendados: número do atendimento, paciente, convênio, tipo de conta, data de entrada, data de alta, grupo, código do item, descrição, quantidade, valor unitário faturado e valor unitário de referência.

A planilha enviada pelo setor foi usada para extrair o cadastro de referência e listas auxiliares. Ela é a planilha atual de acompanhamento de NCs, não uma exportação inequívoca de todos os itens cobrados por atendimento. A planilha efetiva de entrada de contas deverá ser testada no importador e seu mapeamento validado.

## 7. Situações e fases
- Status do item: Não auditado / Auditado sem NC / Auditado com NC.
- Fase da ocorrência: NC / GLOSA.
- Status operacional da ocorrência: Aberta / Encaminhada / Em tratamento / Aguardando reauditoria / Devolvida / Resolvida / Encerrada como glosa.

## 8. Limites da versão local
A V1 é um MVP de validação operacional, executado em `127.0.0.1` e com banco SQLite local. Ainda não possui integração SPData, autenticação forte, envio efetivo de e-mail, gestão corporativa de perfis, criptografia de anexos, backups automáticos, alta disponibilidade ou controles de produção. A central interna registra notificações de encaminhamento; o envio de e-mail depende de configuração SMTP e implementação posterior.

Antes de utilizar dados reais ou implantar na rede hospitalar, realizar revisão de segurança, LGPD, permissões, retenção, backup, logs, armazenamento de prontuários e validação da TI e do Jurídico.
