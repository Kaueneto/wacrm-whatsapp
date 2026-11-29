# Coleta de várias mensagens e inatividade

O nó **Coletar várias mensagens** reúne textos até o cliente tocar no botão de
conclusão ou enviar exatamente a palavra configurada, sem diferenciar maiúsculas.
Os textos são unidos com quebras de linha na variável escolhida, utilizável em
mensagens, notas e e-mails como `{{vars.informacoes}}`. Não há extração automática
de nome/área ou outros campos por IA. Os textos originais continuam na conversa.

Exemplo: menu → Enviar currículo → Coletar várias mensagens (nome e interesses)
→ confirmação opcional → Receber arquivo PDF → Enviar e-mail → confirmação.
Para correções, um botão pode voltar à coleta; a nova visita reinicia o conteúdo
e recebe um novo identificador. Botões antigos não concluem uma coleta nova.
Um clique sem texto anterior não avança. São aceitas até 30 mensagens e 12 mil
caracteres por coleta. A mensagem que exceder o limite não é incluída na variável;
o cliente recebe orientação para concluir ou reduzir o texto. Arquivos não
substituem as respostas textuais desta etapa.

A migration 113 adiciona buffer/identificador à execução e RPCs exclusivas do
servidor. Cada mensagem é registrada atomicamente com seu identificador para
evitar repetição ou perda por concorrência; os eventos guardam só identificador
e tamanho, sem duplicar o texto no log. As respostas ficam na variável do fluxo.

## Inatividade

Nos nós que aguardam o cliente (listas, botões, resposta, PDF e várias mensagens),
o formulário oferece **Lembrar e encerrar por inatividade**, desativado até o
administrador habilitar. Configuram-se minutos para o lembrete, minutos totais
para encerrar e os dois textos. Exemplo: lembrete após 2 minutos; encerramento
após 5 minutos sem resposta. Qualquer nova mensagem reinicia a contagem.

O encerramento marca a execução como `timed_out` e fecha a conversa, preservando
seu histórico. Não transfere, exclui ou fecha atendimentos humanos/em fila ou
sessões de IA. Após uma resposta nova ou avanço do fluxo, ações já reservadas
são conferidas novamente antes de enviar. A pequena corrida entre essa última
conferência e a chamada externa não pode ser eliminada por uma transação local.

Para não encerrar imediatamente depois de uma indisponibilidade do processador,
o primeiro processamento atrasado tenta o lembrete e concede o intervalo entre
lembrete e encerramento antes de fechar. Cada aviso é reservado uma vez por
período de inatividade. Uma falha de envio não provoca reenvio automático, pois
o provedor pode ter aceitado a mensagem. O histórico registra o resultado incerto.
Fora da janela de atendimento do WhatsApp, a ação local continua válida, mas a
mensagem livre não é enviada. O limite de configuração é 1.380 minutos.

## Execução no servidor

1. Aplicar `supabase/migrations/113_flow_collection_inactivity.sql` e
   `114_flow_inactivity_legacy_queue.sql`.
2. Conferir com `npm run worker:flows:check` (não envia mensagens nem fecha chats).
3. Executar `npm run worker:flows` como processo permanente. Docker Compose inclui
   `flow-worker`; usa Supabase e criptografia já configurados no servidor.

O processador consulta a cada 15 segundos, sem depender da página aberta. Os
prazos têm essa granularidade, além do tempo de processamento. Como alternativa,
o endpoint autenticado `/api/flows/cron` também processa inatividade. Não executar
apenas cron muito espaçado se o atendimento usa prazos em minutos. Instâncias
concorrentes usam bloqueio e marcadores no banco para não reservar o mesmo aviso.

O timeout legado do fluxo permanece para etapas sem política válida de
inatividade e para fluxos desativados. Não há alteração automática nos fluxos
existentes nem necessidade de configurar IA para usar a coleta.

## Validação em 28/11/2026

Migration 113 aplicada em transação ao banco configurado após conferir a versão
112 e a ausência das colunas novas. Tipo de nó, registro da migration e execução
das RPCs restrita ao servidor confirmados em leitura. `worker:flows:check` passou
sem processar ações. Processador local iniciado em segundo plano, com logs em
`node_modules/.cache/flow-worker`; em produção, manter o serviço permanente.

A primeira execução contínua revelou ausência do campo opcional
`team_queue_enabled` no banco atual. A migration 114 e a leitura compatível no
processador permitem a execução sem instalar o módulo de fila direta. A correção
foi aplicada e a varredura real passou em transação revertida, sem ações devidas.
Processador reiniciado após a correção; teste específico cobre a ausência do campo.

Suíte completa aprovada: 249 arquivos, 2.415 testes, usando quatro workers de teste.
A execução inicial com concorrência padrão excedeu o timeout de inicialização de
um teste do webhook. Build e TypeScript aprovados. Lint sem erros, com quatro
avisos anteriores de variáveis não utilizadas no editor. Os testes PostgreSQL
cobrem coleta, deduplicação, isolamento por conta, lembrete, retorno do cliente,
período de tolerância e preservação de atendimento humano/IA. Não foi criada uma
conversa real para simular o encerramento. A revisão visual autenticada e o teste
com mensagens reais permanecem para a validação operacional do usuário.

Após a correção de compatibilidade, 23 testes de migração e processamento
passaram, incluindo o novo cenário de banco sem o campo opcional.
