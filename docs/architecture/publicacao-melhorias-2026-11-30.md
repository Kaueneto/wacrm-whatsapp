# Publicação das melhorias pendentes — 30/11/2026

## Organização das branches

As melhorias foram organizadas em commits descritivos e branches encadeadas para preservar as dependências existentes. A integração em `main` inclui o fluxo de importação manual, o painel de desempenho e a auditoria de atendimento que já estavam registrados localmente, além das alterações pendentes abaixo.

| Branch | Conteúdo |
| --- | --- |
| `correcao-importacao-carteira` | Fila durável de importação manual, tentativas, reserva do worker e progresso. |
| `desempenho-equipes` | Comparação de equipes, ranking de atendentes e auditoria de encerramentos. |
| `melhoria/base-conhecimento-ia` | Recuperação de conhecimento com RLS, tratamento de indisponibilidade, identidade empresarial apoiada em evidências e contagem de trechos no playground. |
| `melhoria/desempenho-equipes` | Compatibilidade com métricas ausentes e classificação sem resultados inventados. |
| `melhoria/historico-atendimento` | Data completa nos marcadores de atendimento. |
| `melhoria/carteira-atendimentos` | Histórico UAU persistido, filtro por situação/categoria, etiquetas opcionais, timeline do cliente, proteção de convites e refinamentos de árvore/filtros. |
| `correcao/historico-importacoes` | Histórico resistente a estados novos/datas inválidas e indicação explícita de fila sem processamento iniciado. |
| `integracao/melhorias-producao` | Documentação da entrega e configuração das verificações locais. |
| `correcao/tipos-rotas-ci` | Geração de tipos de rotas antes do TypeScript em cópias limpas do repositório. |
| `correcao/leitura-carteira-lotes` | Leitura de snapshots e resumos em páginas de 100 contratos para reduzir timeouts no banco sem truncar a carteira. |

## Banco e compatibilidade

As migrations 124, 125 e 126 foram aplicadas anteriormente em transação, com verificação da API. Na preparação desta publicação, as migrations 127 e 128 também foram aplicadas e registradas: a primeira acrescenta autoria de encerramentos às métricas de equipe; a segunda inclui o cache de atendimentos na proteção ao aceitar convites. Permissões e funções foram verificadas após a aplicação.

O filtro da carteira lê o cache persistido; não consulta o UAU ao abrir a tela. O worker da mesma versão atualiza esse cache durante a importação. Até o novo worker assumir a solicitação já enfileirada, não existe progresso de contratos a exibir. Os atendimentos do UAU são relacionados ao cliente, sem inventar vínculo com uma venda específica.

## Validação e operação

A suíte completa passou com **282 arquivos e 2.618 testes**, incluindo isolamento entre contas, falhas parciais, tentativas de importação e compatibilidade de respostas antigas. Foram ajustadas expectativas de tradução que ainda utilizavam textos anteriores. O lint mantém os avisos existentes e exclui apenas artefatos locais e o uso legítimo de CommonJS nos geradores `.cjs` da marca. Logs de diagnóstico não são publicados.

A publicação precisa atualizar o site e os quatro workers da VPS. O workflow `Deploy VPS workers` executa os modos `--check` antes de substituir os containers e tenta restaurar as imagens anteriores se o rollout falhar. As migrations não iniciam importações nem enviam mensagens. O novo worker deve assumir a importação manual que já foi solicitada, respeitando a reserva do banco e preservando a carteira anterior até concluir o lote completo.

Na primeira retomada em produção houve falha de comunicação com o UAU durante o cálculo e uma tentativa posterior encontrou timeout PostgreSQL `57014` na leitura da posição anterior. Os registros e a carteira anterior foram preservados. A leitura em páginas menores passou por três testes adicionais de paginação completa e falha intermediária, além dos testes direcionados da carteira. A disponibilidade do UAU continua necessária durante a importação; reiniciar o worker não transforma uma consulta indisponível em sucesso.
