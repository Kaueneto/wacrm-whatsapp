# Sincronização automática da carteira UAU

A Sincronização tem duas abas. **Configuração** reúne escopo, exclusões, atraso mínimo e consultas; **Agendamento** define frequência, data inicial, fuso e de 1 a 12 horários por dia programado. O botão no topo salva ambas. Configurações antigas permanecem em modo manual.

Para disponibilizar a execução automática:

1. Aplique `supabase/migrations/110_collection_sync_schedule.sql` após as migrations 106 e 108.
2. Configure as duas consultas UAU e salve o agendamento habilitado.
3. Execute `npm run worker:collections` em um processo permanente ou use o serviço `collection-worker` do Docker Compose. `npm run worker:collections:check` verifica apenas a estrutura do banco, sem executar importações.

O worker usa as mesmas variáveis do servidor: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` e `ENCRYPTION_KEY`. Não depende de a página estar aberta. Não executa disparos de mensagens.

As frequências seguem o calendário no fuso configurado: diária, a cada N dias ancorados na data inicial, dias específicos da semana e dia do mês. Dia 1 corresponde ao início do mês; meses sem um dia mensal escolhido são pulados. Ocorrências perdidas não são reproduzidas em massa. Uma execução concluída avança para o próximo horário futuro; falhas são registradas em `schedule_error` e tentadas novamente após cinco minutos.

A função de claim é exclusiva do serviço, usa bloqueio de linha e lease para evitar disputa entre workers. Uma importação já ativa impede outra. O worker não sobrescreve a próxima data de uma configuração alterada durante o processamento. A aplicação final continua atômica e exige a mesma versão da configuração e da conexão UAU.

No ambiente local, apenas `npm run dev` não inicia o worker. A interface permite salvar os parâmetros, mas a execução automática exige a migration e o processo acima.

## Histórico de execuções

A aba Agendamento mostra uma tabela paginada com horários, resultado, contratos no lote e motivo das falhas. A tela consulta o histórico a cada 15 segundos e ao voltar para a janela. A próxima execução exibida vem da configuração salva, não de uma edição ainda não salva.

A migration `116_collection_schedule_history.sql` registra cada reserva do agendamento em `collection_schedule_executions`, na mesma transação do lease. Falhas na validação anterior à importação também ficam preservadas. Cada nova tentativa tem seu próprio registro; o último erro em `schedule_error` não substitui esse histórico. Uma tentativa sem confirmação e com lease expirado aparece como interrompida.

A view `collection_sync_execution_history` reúne as tentativas agendadas com as importações já registradas em `collection_sync_runs`, sem duplicar as vinculadas. Importações antigas ou sem marcador de origem aparecem como “Origem não registrada”. As leituras respeitam RLS e o endpoint exige administrador da própria conta. Nenhum token ou lease é retornado à interface.

Após aplicar a migration, reinicie o worker com a versão atual do código. A checagem `npm run worker:collections:check` verifica também o histórico e não executa importações.

## Valores calculados pelo UAU

Após a conciliação SQL, cada venda com parcelas abertas é enriquecida pela API `Venda/BuscarParcelasAReceber`, com `valor_presente: false` e a mesma data de referência da SQL. A execução consulta até três vendas por vez e renova o lease entre os grupos. Não é necessário alterar as duas consultas SQL ou aplicar nova migration: os totais são armazenados em `data.calculated` no JSON da posição.

O principal base permanece intacto para conciliar recebimentos. O principal com reajuste soma `Valor_prc` e `vlrCorrecao`; não soma novamente `vlrCorrecaoEmb`. O total a pagar usa `ValorReaj` diretamente, sem acrescentar componentes novamente. Correção por atraso (`vlrCorrecaoAtra`) é exibida separadamente no detalhe. A carteira mostra principal com reajuste, total vencido com encargos e saldo atualizado de vencidas e futuras; as análises usam a mesma posição calculada para concentração, faixas de atraso e totais por empresa e obra. O principal vencido das análises inclui os índices e exclui encargos; o saldo aberto inclui encargos e parcelas futuras. Se faltar a posição calculada de algum contrato ou houver datas diferentes no recorte, toda a análise usa valores base, com orientação para sincronizar, sem misturar as duas bases.

Os conjuntos de parcelas, vencimentos e valores base da SQL e da API devem corresponder. Resposta incompleta, duplicada, divergente, sem o componente de reajuste ou falha da API interrompe a execução sem publicar dados parciais. Isso também evita combinar uma posição SQL anterior a uma baixa com uma resposta posterior à baixa. Nesse caso, repita a sincronização. Os valores calculados representam a data da sincronização; abrir o detalhe pode consultar uma posição mais recente.

Posições antigas continuam disponíveis como principal base, com orientação para reimportar. O resumo não soma valores base de contratos antigos a valores atualizados de contratos novos como se fossem um total calculado completo.
