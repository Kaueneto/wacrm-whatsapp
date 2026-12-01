# Backlog do produto

## Anotações de 30/11/2026 — atendimento, importação e custos

Pedidos registrados por Kauê às 18h40, 18h46 e 18h47, após reunião de cobrança
de indicadores. Priorizar a revisão da BL-006 e a interrupção da importação
descrita na BL-012; a navegação dos custos Meta está na BL-013. Esta atualização
registra requisitos e diagnóstico. O primeiro incremento da BL-012 foi implementado
e validado localmente; os indicadores de atendimento e a aba de custos seguem pendentes.

## Revisão de 29/11/2026

Esta revisão distingue código entregue de validação operacional concluída. Os fluxos, filas por equipe, ordem de chegada, importação revisável da campanha e painel pessoal do atendente foram entregues; isso não comprova todos os cenários de produção.

**Prioridades de validação e refinamento:**

1. **Coexistência WhatsApp:** os templates da campanha têm recibos oficiais de entrega, mas o usuário relatou que alguns não aparecem no aplicativo do remetente. O espelhamento Cloud API → celular continua pendente de confirmação; não confundir com a duplicidade de contatos já corrigida. Validar também celular → plataforma com novas mensagens reais.
2. **Campanhas e sincronização agendadas:** validar uma execução automática completa em produção, os horários/fuso e logs; testar pausa/cancelamento e retomada sem duplicar destinatários, usando contatos de teste autorizados. Workers estão na VPS com reinício automático e deploy por GitHub Actions; conferir recuperação após reinício/interrupção e eventual backlog.
3. **Permissões e ciclo de atendimento:** complementar os testes automatizados com o percurso real de fluxo → fila da equipe → assumir → responder → transferir → encerrar → reabrir. Conferir duas tentativas simultâneas de assumir, isolamento entre equipes/organizações e autoria nos indicadores.
4. **Confiabilidade da entrega:** o CI geral ainda falha em seis imports CommonJS nos scripts de marca em `docs/brand/octa`; os builds, testes específicos e validação de migrações passam. Corrigir essa pendência para que o CI geral volte a sinalizar regressões novas. As migrations 104/105/115 que faltavam em produção foram aplicadas; a verificação da fila agora participa do deploy e da checagem do schema.
5. **Operação e recuperação:** conferir alertas de worker parado, tarefas com falha e uma restauração de backup testada. Não presumir que reinício automático ou backup contratado equivalem a uma restauração validada.

**Próximas evoluções de produto:** ocorrências/pendências (BL-002), resumo da jornada (BL-008), formulário UAU completo sugerido por IA (BL-005), e-mails em massa (BL-001), evolução de SLA/avaliações (BL-006), upload de documentos para a base de conhecimento da IA (BL-010) e tempos de espera e lembretes configuráveis, incluindo o nó de IA (BL-011). BL-010 e BL-011 adicionados em 30/11/2026. A emissão de boletos (BL-007) permanece separada por depender da confirmação de autoria e comissão no UAU.

## BL-001 — Avaliar notificações a clientes por email

- **Evolução em 28/11/2026:** envio individual pelo Brevo e recebimento de PDF nos fluxos implementados no código; configuração, limites e ativação em [e-mail nos fluxos](architecture/flow-email-brevo.md). Campanhas em massa e comprovação de notificações continuam fora desta entrega. Os itens históricos abaixo descrevem a proposta original.

- **Registrado em:** 18/11/2026.
- **Status:** ideia registrada; sem implementação autorizada.
- **Prioridade:** futura, após estabilização dos fluxos principais de WhatsApp, atendimento e campanhas.
- **Objetivo:** avaliar email como canal adicional de comunicação e notificação de clientes, com histórico vinculado ao CRM.
- **Contexto do pedido:** o responsável levantou a hipótese de que email possa ser adequado para notificações com efeitos jurídicos. Essa hipótese não está validada; não tratar email comum como comprovação automática de notificação, recebimento, leitura ou validade jurídica.

### Avaliação futura

- Validar com assessoria jurídica os casos de uso, contratos e requisitos aplicáveis, inclusive quando forem necessários outros meios de notificação ou serviços específicos de comprovação.
- Definir evidências necessárias, sua integridade e retenção: conteúdo enviado, destinatário, data/hora, identificadores do provedor e eventos disponíveis. Separar aceite pelo provedor, entrega técnica, leitura e confirmação do destinatário.
- Avaliar provedor de envio, autenticação de domínio (SPF/DKIM/DMARC), entregabilidade, devoluções, limites e custos.
- Definir remetentes e permissões por organização, modelos de mensagem, preferências de contato e tratamento de dados pessoais.
- Integrar os registros à linha do tempo do cliente e prever fila persistente, deduplicação, tentativas e auditoria.

### Resultado esperado da avaliação

Proposta técnica e jurídica revisável com escopo inicial, limitações das evidências, custos e critérios de aceite antes de decidir pela implementação.

## BL-002 — Ocorrências e pendências no atendimento

- **Registrado em 22/11/2026.**
- Evoluir a linha do tempo de notas do contato para registrar ocorrências que precisam de acompanhamento.
- Exibir um ícone de cadeado na Caixa de Entrada de WhatsApp da plataforma quando o contato tiver uma pendência aberta. Remover o indicador assim que todas as pendências forem resolvidas.
- Definir antes da implementação quem pode abrir e resolver ocorrências, quais dados entram no histórico e em quais pontos da conversa o indicador deve aparecer.

## BL-003 — Carteira centralizada e régua de cobrança integrada ao UAU

- **Registrado em:** 23/11/2026.
- **Status em 29/11/2026:** carteira, configuração de escopo, sincronização persistente/agendada e histórico de execuções implementados. Regras e jornadas têm base no código; homologação financeira, casos de exceção e automação completa da régua continuam pendentes. O detalhamento abaixo também contém objetivos futuros.
- **Detalhamento:** [carteira, régua, trilha e Kanban](architecture/carteira-regua-cobranca.md), com os pontos recuperados da reunião, limites da integração atual e sequência proposta de entregas.
- **Configuração e proteção:** parâmetros de implantação por organização, sem filtros fixos da Castel; vendas distratadas não podem receber cobrança automática, independentemente de serem importadas para histórico. Revalidar contrato/saldo antes do envio e cancelar ações pendentes quando houver distrato confirmado.
- **Objetivo:** apresentar contratos por cliente, empresa, empreendimento/obra e venda, com situação financeira, dias em atraso e histórico das etapas de cobrança.
- **Origem dos dados:** avaliar consulta geral cadastrada no UAU e executada pela API já integrada, ou endpoints nativos que atendam à descoberta e atualização da carteira. Validar parâmetros, retornos, paginação e permissões na versão instalada.
- **Sincronização:** carga inicial e atualização diária em lotes, identificando contratos pela conexão UAU + empresa + obra + venda. Preservar histórico local e indicar a última atualização. A ausência em uma consulta de inadimplentes não comprova pagamento; reconciliar pagamentos, cancelamentos e consultas incompletas antes de alterar a situação.
- **Régua:** etapas configuráveis de mensagens e tarefas de ligação, com deduplicação por contrato e ciclo de cobrança, pausa por acordo e encaminhamento jurídico conforme regras explícitas da empresa. Conferir a situação financeira antes de executar cada cobrança e definir como tratar contratos já atrasados na carga inicial, sem disparar todas as etapas passadas.
- **Detalhes e linha do tempo:** contatos, contratos/unidades, parcelas a receber, vencidas e recebidas; mensagens de cobrança, documentos, ligações registradas e eventual integração de atendimentos do UAU, distinguindo notas internas de lançamentos no ERP.
- **Identificação:** aproveitar o código da pessoa e CPF/CNPJ importados para sugerir ou estabelecer vínculos com contatos; exigir conferência em telefones compartilhados ou associações conflitantes.
- **Separação de escopo:** esta proposta é o painel coletivo de cobrança. A consulta individual na conversa — informar CPF/CNPJ, localizar a pessoa, selecionar uma venda e visualizar parcelas pela API — é uma funcionalidade distinta e pode ser desenvolvida antes deste painel.

## BL-004 — Lançar atendimentos no UAU pela plataforma

- **Registrado em:** 24/11/2026.
- **Status em 29/11/2026:** formulário e endpoint de envio ao UAU já implementados, com revisão, confirmação e proteção contra duplicidade. A preparação completa do formulário por IA permanece na BL-005. Conferir o lançamento e a auditoria na instalação real antes de considerar a homologação encerrada.
- Permitir criar um atendimento no contexto do cliente vinculado e enviá-lo ao UAU.
- Validar o endpoint de inclusão, campos obrigatórios, categorias, responsável e permissões na versão instalada.
- Distinguir explicitamente nota interna de atendimento enviado ao UAU, com confirmação de envio, identificador retornado e atualização da linha do tempo.
- Prever deduplicação, falhas e tentativas para evitar atendimentos duplicados, além de auditoria por usuário/conta e invalidação do cache após sucesso.

## BL-005 — Preparar atendimento UAU completo com IA para revisão

- **Registrado em:** 25/11/2026.
- **Status:** ideia registrada no backlog; implementação futura.
- **Objetivo:** evoluir a geração atual de descrição para entregar o formulário de atendimento já preenchido, deixando ao usuário a conferência, eventuais ajustes e a confirmação de envio.
- **Entrada:** adicionar um botão ao lado das ações atuais de atendimento/IA, com rótulo provisório **Preparar atendimento com IA**.
- **Contexto:** carregar as mensagens da conversa no período considerado, o cliente vinculado e o contrato selecionado. Informar ao usuário o período e eventuais limitações do contexto; não presumir conteúdo de mídias sem processamento disponível.
- **Opções do UAU:** consultar as categorias com workflow e os tipos de atendimento disponíveis na conexão da empresa. Validar a compatibilidade entre categoria, tipo e empreendimento conforme as consultas suportadas pela instalação, sem inventar códigos ou presumir que a consulta geral de categorias filtre por tipo.
- **Preenchimento pela IA:** gerar a descrição factual do que foi conversado e realizado, sugerir a categoria mais adequada e, quando houver compatibilidade confirmada, o tipo de atendimento. Sugerir retorno ao cliente e reincidência apenas quando sustentados pelo contexto. Preservar os dados confirmados do cliente/contrato, o login UAU do usuário e o canal configurado na integração.
- **Ambiguidade:** se não houver evidência suficiente ou opção compatível confirmada, destacar o campo para escolha do usuário; manter o tipo sem informar quando apropriado. Não apresentar uma escolha incerta como configuração validada.
- **Revisão e envio:** abrir o formulário editável com as sugestões preenchidas. Gerar/preparar o atendimento não o grava no ERP; o lançamento ocorre somente após o usuário conferir e clicar para enviar, reaproveitando a validação, a proteção contra duplicidade e a confirmação já existentes.
- **Critério de aceite:** o usuário consegue solicitar a preparação, receber descrição e classificação sugeridas com base no contexto e nas opções reais do UAU, corrigir o necessário e confirmar o lançamento em uma única revisão.

## BL-006 — Produtividade, SLA e avaliação dos atendimentos

- **Registrado em:** 25/11/2026, após relato da reunião com Laércio.
- **Status em 29/11/2026:** painéis de administrador/supervisor e painel pessoal do atendente implementados, com métricas de resposta, conversas, espera e fila por chegada. Horário útil, pausas, SLA completo por ciclo, responsabilidade histórica detalhada e avaliação de qualidade/satisfação ainda precisam de definição e evolução.
- **Complemento em 30/11/2026 (18h40 e 18h46): prioridade alta.** Conferir a apresentação e ampliar os indicadores para responder quem atende mais, quem encerra mais atendimentos, quanto o cliente espera e quanto tempo cada atendente/equipe leva para resolver. Avaliar um painel próprio de desempenho, reaproveitando os painéis existentes.
- **O que já existe no código:** contagens de abertos, pendentes e encerrados; fila aguardando resposta e tempo de espera; tabela gerencial com respostas e mediana por atendente, com encerrados por atendente no painel de supervisor. O painel pessoal tem contagens próprias, encerrados no período, **média** de resposta e espera/fila da equipe; ainda não oferece ranking nominal dos colegas nem mediana pessoal. As funções correspondentes existem no banco consultado, mas falta homologar a experiência com cada perfil e exemplos reais.
- **Ranking e comparação:** permitir ordenar por atendimentos respondidos, turnos de resposta, encerramentos, mediana de resposta e tempo até resolução, com período, equipe e quantidade de amostras visíveis. Distinguir mensagens de conversas atendidas, média de mediana e encerramento de resolução efetiva. Não criar uma pontuação única de produtividade sem regra acordada. Contar a autoria das respostas e a responsabilidade por cada ciclo/encerramento, inclusive após transferências e reaberturas; não atribuir todo o histórico ao responsável atual.
- **Visão do atendente:** permitir consultar seus indicadores e comparação com colegas das equipes autorizadas, com agregação da equipe e definições acessíveis. O supervisor vê suas equipes/departamento e o administrador a organização; validar as permissões no servidor. Mostrar o tempo mediano de resposta e o tempo médio/mediano até resolução, sem substituir uma medida pela outra.
- **Detalhamento confirmado em 30/11/2026 — desempenho por equipe:** apresentar dois níveis complementares: comparação agregada entre equipes para a gestão e ranking nominal dentro de cada equipe. A tabela atual do supervisor com abertos, pendentes, encerrados e fila por equipe não equivale a esse painel de desempenho; a tabela de respostas por pessoa também não substitui uma comparação agregada entre equipes.
- **Implementação em 30/11/2026:** comparativo de equipes e ranking por equipe implementados no dashboard de administrador, supervisor e atendente, na branch `desempenho-equipes`. Critérios disponíveis: conversas respondidas, mensagens efetivamente enviadas, respostas ao cliente, encerrados sob responsabilidade e mediana de resposta. A RPC `team_performance` (migration 123) limita o escopo no servidor e entrega apenas agregados, sem abrir conversas dos colegas. As equipes são reconstruídas no momento de cada evento a partir do histórico de transferências. Encerrados representam o último encerramento das conversas atualmente fechadas e seu responsável, com essa limitação explicada na interface; não são uma auditoria de todos os ciclos ou do autor do encerramento. Tempos até resolução, horários úteis e ociosidade permanecem como evoluções separadas. Testes automatizados e conferência visual em desktop/celular concluídos; publicação em andamento.
- **Composição visual:** usar barras horizontais ordenadas para comparar equipes pelo indicador selecionado e, ao selecionar uma equipe, apresentar seus totais e ranking dos membros. Mostrar posição, nome, quantidade e período de forma explícita; destacar a linha do usuário com “Você”. Permitir alternar entre atendimentos respondidos, respostas, encerramentos e tempos de resposta/resolução, indicando quando menor tempo é melhor. Empates compartilham posição; ausência de amostra aparece como “Sem dados”, sem inventar produtividade. Incluir membros sem respostas no período com zero quando a cobertura dos dados permitir comprovar esse resultado. Não eleger um vencedor geral usando só quantidade de mensagens.
- **Acesso do atendente à equipe:** o atendente deve ver o agregado da própria equipe, os indicadores dos colegas e sua posição no mesmo ranking. Se participar de várias equipes, pode alternar apenas entre elas. Supervisores e administradores têm escopo conforme suas permissões. Restringir consultas no servidor; não buscar toda a organização e ocultar linhas no navegador. Comparar todos no mesmo período e critério, atribuindo atendimentos à equipe responsável no momento do evento quando esse histórico existir.
- **Aceite visual adicional:** gestão identifica quais equipes se destacam; cada atendente identifica quem mais respondeu/encerrou e sua própria colocação na equipe sem precisar interpretar tabelas dispersas. A troca do critério deve atualizar ordem, unidade e explicação, sem confundir carga atual de atendimentos com desempenho no período.
- **Ociosidade e ocupação:** separar atendimento aguardando ação humana, atendimento aguardando cliente, fila sem responsável, disponibilidade do atendente sem demanda e pausa/fora do turno. Definir o tempo médio de espera sem ação, limiares e alertas por equipe. Presença ou ausência de mensagens, isoladamente, não comprova ociosidade do funcionário. Usar eventos verificáveis de atribuição, resposta, pausa e encerramento, com horário útil, amostras e cobertura conhecidos; dados ausentes ficam indisponíveis.
- **Critério de aceite dessa evolução:** gestão e atendente conseguem responder, para o mesmo período e escopo, quantos atendimentos cada pessoa respondeu/encerrou, quem concentra espera, suas medianas de resposta e tempos até resolução. Rankings explicam critérios e tamanho da amostra. Casos com transferência, reabertura, espera pelo cliente, automação/IA, pausas e ausência de demanda não distorcem a comparação.
- Relatórios e gráficos por período, empresa/obra, departamento/equipe e responsável, com volume, tarefas, pendências e conclusões.
- Separar SLA (primeira resposta, retorno, resolução e cumprimento de metas) de avaliação de qualidade/satisfação. Confirmar se a avaliação será dada pelo cliente, pelo supervisor ou por ambos.
- Definir horário útil, pausas, início/fim dos relógios e tratamento de transferências; preservar autoria e responsabilidade histórica.
- Relatórios de inadimplência associados à BL-003: saldo vencido, faixas de atraso, evolução, pagamentos confirmados, promessas e casos jurídicos, com cobertura e data de sincronização visíveis.
- **Detalhamento:** [carteira, régua e indicadores](architecture/carteira-regua-cobranca.md).
- **Referência visual e métricas:** [painel de cobrança](architecture/painel-cobranca-indicadores.md), a partir das capturas fornecidas, com posição da carteira, recuperação, promessas, fila, produtividade e definições das taxas.

## BL-007 — Consultar e emitir boletos pela plataforma

- **Registrado em:** 25/11/2026.
- **Status:** documentação conferida; implementação e homologação operacional pendentes.
- Separar consulta/reimpressão de boleto existente, nova emissão, reaproveitamento e envio ao cliente.
- Endpoint de venda conferido: `Venda/GerarBoletoBancario`. O pedido e as parcelas não contêm campo de usuário emissor; a operação usa usuário autenticado, com permissão `VEBOLETOAVULSO`.
- A conexão atual usa sessão técnica compartilhada. Login UAU salvo no perfil não troca essa sessão. Avaliar autenticação nominal e confirmar a auditoria ERP antes de prometer identificação por atendente.
- Manter autoria local do CRM e identidade técnica separadas, com contrato/parcelas e resultado; prever limites, duplicidade e resultado incerto antes de executar efeitos externos.
- **Conferência:** [emissão de boletos UAU](architecture/uau-emissao-boletos.md). Nenhum boleto foi emitido nesta análise.

## BL-008 — Resumo da jornada do atendimento no chat

- **Registrado em:** 25/11/2026.
- **Status:** ideia registrada no backlog; implementação futura.
- **Objetivo:** permitir que o usuário entenda rapidamente por quais etapas o atendimento passou e quem ficou responsável em cada momento.
- **Entrada e apresentação:** adicionar uma ação no chat que abra um modal compacto com uma linha do tempo sequencial dos principais eventos do atendimento. Exibir etapas e mudanças de responsabilidade, sem listar mensagem por mensagem.
- **Eventos:** início do atendimento; entrada e saída do fluxo automático; início e fim do atendimento por IA; encaminhamento e espera na fila humana; início do atendimento humano; retorno do humano para a IA, quando esse recurso estiver disponível; transferências entre atendentes e equipes; encerramento e reabertura em um novo ciclo de atendimento.
- **Informações por evento:** data e hora, tipo da etapa, fluxo ou assistente envolvido, atendente/equipe de origem e destino quando aplicável e motivo da transferência, se registrado. Indicar a etapa atual e apresentar a duração das etapas quando houver início e fim conhecidos.
- **Histórico e ciclos:** manter a sequência mesmo quando houver várias transferências ou alternâncias entre automação, IA e humano. Distinguir os ciclos de atendimento dentro da mesma conversa, sem confundir encerramento do atendimento com a janela de mensagens do WhatsApp.
- **Origem dos dados:** aproveitar os registros existentes de execução de fluxos, sessões de IA e atribuição de responsáveis; avaliar os eventos adicionais necessários para registrar todas as transições de forma persistente. Não deduzir transições apenas pelo texto das mensagens nem inventar etapas em históricos incompletos; indicar quando os dados não estiverem disponíveis.
- **Critério de aceite:** ao abrir o resumo no chat, o usuário identifica quando o atendimento começou, quais trechos foram automáticos, com IA ou humanos, quando e para quem ocorreram as transferências e se o atendimento está em andamento ou foi encerrado, sem precisar percorrer toda a conversa.

## BL-009 — Exibir a descrição dos telefones cadastrados no UAU

- **Registrado em:** 26/11/2026.
- **Status:** verificação antecipada em 26/11/2026 por solicitação do responsável. A API retornou `Complemento`; o normalizador foi ajustado para preservá-lo e a tela para exibi-lo junto ao número. No cliente de teste o campo veio vazio; confirmar em um exemplo preenchido se corresponde à descrição operacional desejada.
- **Contexto:** a equipe cadastra na descrição do telefone nomes ou vínculos como pai, mãe, irmão e fiador, para identificar quem utiliza cada número relacionado ao titular do contrato.
- **Investigar:** conferir no retorno real de `Pessoas/ConsultarTelefones`, endpoint já usado no financeiro do contato, se há descrição/observação ou nome do contato. Confirmar o campo e sua semântica na instalação; não inferir o vínculo pelo código numérico de tipo de telefone.
- **Implementação prevista:** preservar o texto no normalizador e no modelo do telefone e exibi-lo junto ao número nas informações do contato. Manter separados descrição, tipo de telefone e indicação de principal. Se a API não fornecer a informação, avaliar uma fonte documentada ou consulta específica antes de ampliar a integração.
- **Integridade:** não perder descrições distintas ao normalizar números iguais; não assumir que telefone relacionado pertence ao titular nem selecioná-lo automaticamente para cobranças por causa do parentesco/descrição.
- **Critério de aceite:** o usuário identifica a descrição cadastrada ao lado de cada telefone quando disponível, sem rótulos inventados quando o campo estiver vazio; conferir exemplos com familiar, fiador, titular e múltiplos números.

## BL-010 — Alimentar a base de conhecimento da IA com múltiplos documentos

- **Registrado em:** 30/11/2026.
- **Status:** ideia registrada no backlog; implementação futura.
- **Objetivo:** permitir que cada empresa ensine à IA seu contexto, serviços, políticas e procedimentos enviando documentos já existentes, reduzindo a necessidade de digitar ou copiar tudo nos campos atuais da plataforma.
- **Upload:** permitir selecionar e enviar vários documentos Word (.docx) e PDF de uma vez na área da base de conhecimento. Definir limites de quantidade e tamanho e avaliar suporte a Word legado (.doc) e PDFs digitalizados/OCR antes da implementação.
- **Processamento:** extrair e organizar o conteúdo dos arquivos para consulta pela IA, aproveitando a base de conhecimento existente. Exibir o estado de cada documento (processando, disponível ou com falha) e explicar quando o texto não puder ser extraído.
- **Gestão e revisão:** permitir conferir o conteúdo extraído, identificar o documento de origem e substituir ou excluir documentos, atualizando o conhecimento usado nas respostas. Manter o cadastro manual como opção complementar.
- **Uso nas respostas:** disponibilizar o conhecimento processado para os recursos de IA que consultam a base, incluindo o atendimento iniciado pelo nó de IA dos fluxos. Respeitar o isolamento entre empresas e as permissões de gestão da base.
- **Critério de aceite:** o usuário envia vários arquivos Word/PDF sobre sua empresa, acompanha o resultado por arquivo e consegue testar respostas fundamentadas no conteúdo processado sem transcrevê-lo manualmente. Documentos com falha ficam identificados e não aparecem como conhecimento disponível.

## BL-011 — Configurar tempos de espera e lembretes de retorno, incluindo o nó de IA

- **Registrado em:** 30/11/2026.
- **Status:** ideia registrada no backlog; implementação futura.
- **Contexto:** o responsável considera que o lembrete atual em cerca de dois minutos pode ser curto para alguns atendimentos e deseja permitir que o usuário escolha um prazo de até cinco minutos. Também relatou que, após a transferência para a IA, não há configuração de lembrete no nó de IA quando o cliente deixa de responder a uma pergunta.
- **Espera nos fluxos:** revisar a configuração existente de inatividade e disponibilizar de forma clara a escolha do prazo para lembrar o cliente de retornar, permitindo valores de até cinco minutos. Dois minutos podem permanecer como valor inicial sugerido, sem obrigar todas as empresas a usar o mesmo intervalo.
- **Espera no atendimento por IA:** adicionar ao nó de IA a opção de ativar/desativar o lembrete, escolher o intervalo de espera pelo retorno do cliente e personalizar a mensagem. Exemplo: após cerca de dois minutos sem resposta a uma pergunta da IA, enviar “Você ainda está aí? Podemos continuar?”.
- **Contagem e cancelamento:** contar a espera a partir da mensagem da IA que aguarda retorno; cancelar o lembrete pendente quando o cliente responder e iniciar uma nova contagem quando a IA voltar a aguardar resposta. Evitar lembretes duplicados ou repetidos indefinidamente e cancelar os agendamentos ao encerrar o atendimento ou transferi-lo para um humano.
- **Distinção dos prazos:** apresentar separadamente o intervalo do lembrete e o prazo de eventual encerramento por inatividade. Definir o comportamento após o lembrete e validar que o encerramento, se habilitado, ocorra depois dele.
- **Critério de aceite:** o usuário configura a espera de até cinco minutos nos fluxos e encontra configuração equivalente no nó de IA. Em um atendimento transferido para IA, uma pergunta sem retorno gera um único lembrete no prazo configurado; responder antes do prazo, encerrar ou transferir para humano impede o envio do lembrete pendente.

## BL-012 — Importação de carteiras com execução durável, desempenho e progresso verificável

- **Registrado em:** 30/11/2026, a partir do relato das 18h40.
- **Prioridade:** alta, confiabilidade operacional. Fila manual, recuperação, progresso e histórico de tentativas implementados na branch `correcao-importacao-carteira`; 217 testes específicos passaram. Ativação da migration 122, publicação e homologação de lote real na VPS pendentes. Otimização de duração depende das novas métricas.
- **Relato confirmado no banco:** execução manual iniciada às 18h13min32s de 30/11 (America/Sao_Paulo), com 815 contratos e 237 registros preparados. Última renovação de prazo estimada às 18h18min27s, 294 segundos após o início. Prazo expirado às 18h38min27s; o registro bruto ainda mantém `running`, sem erro final gravado. Não tratar como um processo que continua avançando. A leitura da API já transforma prazo expirado em falha, mas é preciso conferir o comportamento da tela que o usuário viu parada.
- **Causa provável da interrupção:** a importação manual executa `executePortfolioSync` no `after()` da rota HTTP na Vercel. Esse processamento continua sujeito ao limite da função. A interrupção perto de cinco minutos é compatível com esse limite; confirmar a causa exata nos logs da função antes de afirmar timeout comprovado. A VPS já processa importações agendadas, mas não assume automaticamente essa execução manual interrompida.
- **Por que demora:** a descoberta é paginada; a conciliação roda em lotes de até 25 contratos; os valores atualizados são buscados na API UAU contrato por contrato, com até três chamadas simultâneas. Cada grupo gera gravações e renova o prazo. No histórico consultado, lotes de 838 levaram entre 11min48s e 14min23s; um lote de 298 levou 4min38s. Duração total não identifica sozinha qual etapa é mais lenta.
- **Correção de execução:** enfileirar importações manuais e agendadas para o worker durável da VPS. A rota deve validar/enfileirar e devolver o identificador, sem processar todo o ERP dentro do ciclo HTTP. Prever reserva exclusiva, prazo renovável, recuperação/reinício controlado e registro final de falha, preservando isolamento, revisão da conexão e versão da configuração.
- **Visibilidade:** mostrar etapa atual, descobertos/previstos/preparados/aplicados, último avanço, última renovação, duração por etapa, tentativas e motivo legível de falha. Instrumentar latência das consultas SQL, chamadas financeiras UAU e gravações no Supabase, sem expor credenciais ou dados sensíveis em logs. Registrar erro técnico para diagnóstico, sem sugerir migration ausente para qualquer falha de leitura.
- **Otimização:** medir antes de aumentar o paralelismo; avaliar limites do UAU, chamadas repetidas, carga de históricos completos, agrupamento de gravações e atualização incremental. Reutilizar valores calculados apenas quando a validade, a referência financeira e a correspondência das parcelas estiverem comprovadas. Retomadas não podem misturar datas nem publicar um lote incompleto; mudanças na configuração/conexão invalidam a aplicação.
- **Critério de aceite:** lote de aproximadamente 815–838 contratos conclui pelo worker mesmo após fechar o navegador ou encerrar a requisição HTTP; uma interrupção é identificada e recuperada/encerrada com informação útil. Nenhum lote parcial substitui a carteira anterior, nenhum contrato/evento se duplica e a aplicação financeira continua atômica. Medir antes/depois em escopo comparável e acordar a meta de duração a partir desses dados.
- **Referência:** [sincronização e diagnóstico da carteira](architecture/collection-worker.md#diagnóstico-da-importação-manual-em-30112026).

## BL-013 — Aba de uso e custos Meta nas configurações do WhatsApp

- **Registrado em:** 30/11/2026, a partir da anotação das 18h47.
- **Status:** evolução de navegação e apresentação; implementação futura.
- **Objetivo:** acrescentar uma aba “Uso e custos” ou “Cobranças Meta” dentro das configurações do WhatsApp, com o detalhamento do gráfico de custos do dashboard. Distinguir essa cobrança da Meta da carteira de cobrança de clientes integrada ao UAU.
- **Base existente:** o cartão do dashboard já abre o relatório em `/dashboard/costs`; existem os endpoints de resumo/detalhes e comparação entre valores oficiais e estimados. Reutilizar essa lógica, os recortes e as permissões; não implementar uma segunda apuração divergente.
- **Conteúdo:** período, moeda, volume e custos por categoria/dimensões já disponíveis, diferença entre dado oficial e estimativa, cobertura, fonte e última atualização. Exibir detalhamentos de campanha/equipe/usuário somente quando houver atribuição comprovada. Ausência de custo informado não deve aparecer como gratuidade confirmada.
- **Navegação e acesso:** permitir abrir o detalhamento tanto pelo dashboard quanto pelas configurações, preservando filtros/período quando possível. Validar visão administrativa da organização e eventual visão restrita de supervisor, sem ampliar acesso à faturação de outras equipes ou contas.
- **Critério de aceite:** o responsável abre a nova aba pelo WhatsApp e entende quais usos geraram o valor exibido no dashboard; o mesmo período, escopo e moeda produzem os mesmos totais nas duas entradas. Diferenças entre estimativa, valor oficial e valor ainda indisponível ficam explicadas.
