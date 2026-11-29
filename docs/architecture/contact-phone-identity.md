# Identidade de contatos brasileiros

A Meta pode retornar um celular brasileiro sem o nono dígito depois de receber um envio com esse dígito. O nome do contato não define sua identidade. A comparação mantém país e DDD e aceita apenas a variação `55 + DDD + [6-9]XXXXXXX` / `55 + DDD + 9[6-9]XXXXXXX`. Telefones fixos e números estrangeiros não usam essa equivalência.

`contactPhoneKey` e `contact_phone_identity` usam a mesma regra. A comparação não modifica o telefone armazenado nem os destinos de tentativas de envio. A importação, a preparação da campanha e a resolução do contato no webhook compartilham essa identidade. O índice por conta impede que importações e webhooks simultâneos criem os dois cadastros.

## Migração de instalações com duplicados

A migration 118 recusa a criação do índice quando já existem duplicados. Antes de aplicá-la, consulte os grupos por `account_id, contact_phone_identity(phone)`. Confirme os pares por recibos da Meta (`recipient_id` e `wamid`) e pelos identificadores `wa_user_id`, sem usar nomes como evidência.

Em uma transação administrativa, aplique a parte da migration anterior ao comentário `-- Existing deployments:`, chame `merge_contact_phone_alias(id_mantido, id_removido)` para cada par explicitamente revisado e finalize com a criação do índice. Primeiro simule essa transação com `ROLLBACK`; depois execute com `COMMIT` e registre a migration. Não faça uma união automática de todos os grupos.

A função conserva o cadastro e o estado de atendimento escolhidos, reúne as mensagens, preserva os limites de atendimento e soma as mensagens não lidas. Atualiza os vínculos de contatos e conversas usando as chaves estrangeiras, inclusive vínculos compostos por conta. Os cadastros e conversas originais ficam em `contact_identity_merge_audit`, acessível apenas à administração pelo serviço. Valores de metadados já preenchidos no cadastro mantido prevalecem; os anteriores continuam na auditoria.

Identificadores Meta conflitantes, contas diferentes e conflitos em filhos únicos (por exemplo, dois fluxos ativos, duas ligações UAU ou o mesmo `wamid` nas duas conversas) interrompem a transação inteira para revisão. A função não apaga silenciosamente esses conflitos e não dispara mensagens. Depois da operação, verifique que os IDs e a quantidade de mensagens permanecem iguais e que cada identidade tem um único contato e uma única conversa.

Essa correção reúne o histórico da plataforma. O espelhamento Cloud API → aplicativo WhatsApp Business é separado: um recibo `delivered` comprova a entrega ao destinatário, não a exibição no aplicativo do remetente.
