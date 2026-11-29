# E-mail Brevo e documentos nos fluxos

## Configuração

Em Configurações → Integrações → E-mail · Brevo, informar chave de API, nome e
e-mail do remetente. A chave é de API, não uma chave SMTP nem a senha da conta.
Ao salvar, o servidor consulta os remetentes do Brevo e exige que o endereço esteja
ativo. Essa consulta não envia e-mail e não substitui a autenticação do domínio.
A chave fica criptografada no banco e nunca é devolvida ao navegador. Campo vazio
na edição mantém a chave existente. Somente administradores configuram a conexão.

Aplicar `111_flow_email.sql` e `112_invitation_guard_email.sql`. A 112 preserva
credenciais e histórico de envios ao impedir exclusão de uma conta com dados durante
o aceite de convite. Ambas são independentes do agendamento da migration 110.

## Exemplo de RH

1. Coletar resposta: nome → variável `nome`.
2. Coletar resposta: área de interesse → variável `area`.
3. Receber arquivo PDF → variável `curriculo`.
4. Opcional: Enviar e-mail → destinatário fixo do RH, assunto e mensagem com
   `{{vars.nome}}` e `{{vars.area}}`, anexo `curriculo` (somente o nome da variável).
5. Saída de sucesso → mensagem de confirmação.
6. Saída de falha/não confirmado → transferência para RH, distinta da confirmação.

O nó de PDF aceita apenas documentos PDF de até 5 MB, verifica os bytes do arquivo
salvo e guarda a referência da mensagem na execução. Nome de arquivo e legenda não
substituem uma resposta textual. O documento deve ter sido copiado para o Storage;
um link temporário da Meta não é suficiente para confirmar sua captura.

## Destinos e armazenamento

Para guardar somente na plataforma, ligar Receber arquivo PDF à confirmação e/ou
transferência. Para encaminhar também ao e-mail da empresa, inserir Enviar e-mail.
Não há integração com Drive, OneDrive ou outros repositórios nesta entrega.

Os PDFs usam o armazenamento de anexos já existente (`chat-media`) e ficam na
conversa, sem criar um módulo de candidaturas ou uma tela de banco de talentos.
O encaminhamento por e-mail **não remove** a cópia local. O bucket atual utiliza
links públicos: esta entrega não torna privados os anexos nem revoga links já
existentes. Um banco de talentos com armazenamento privado e retenção específica
exige evolução própria do armazenamento e do acesso aos anexos.

O servidor só lê documentos de cliente da mesma conversa/empresa e do bucket e
projeto Supabase configurados. Não aceita URLs arbitrários para anexar nem publica
outros links para o Brevo: transmite o conteúdo como base64.

## Confirmação e repetição

Sucesso significa que o Brevo aceitou o pedido e retornou `messageId`; não comprova
entrega, leitura ou ausência de spam. As credenciais e o PDF não entram nos eventos
do fluxo. Destinatário é um endereço fixo definido pelo administrador; assunto e
texto podem usar variáveis coletadas.

`flow_email_deliveries` registra uma tentativa por nó/execução. Um registro já
aceito não é reenviado; em processamento, recusado ou incerto também não há novo
envio automático. Timeout, resposta de servidor incerta ou falha ao persistir o
aceite encaminham pela saída de falha. Conferir o histórico do Brevo antes de criar
uma nova tentativa deliberada. Há chave de idempotência no provedor, mas a proteção
persistente local independe da janela oferecida pelo Brevo. Não há promessa de
exactly-once externo, retentativa automática ou fila de campanhas por e-mail.

Referências: [API de envio](https://developers.brevo.com/reference/send-transac-email)
e [autenticação do domínio](https://help.brevo.com/hc/en-us/articles/12163873383186-Authenticate-your-domain-with-Brevo-Brevo-code-DKIM-DMARC).

## Validação em 28/11/2026

Migrations 111–112 aplicadas em transação ao banco configurado após conferência de
ausência das tabelas/versões. Histórico, tipos de nó, vínculo composto de
execução/empresa e permissões exclusivos do servidor confirmados em leitura.
A migration 110, de agendamento, não foi aplicada por esta entrega.

Suíte completa: 245 arquivos e 2.371 testes aprovados. TypeScript e build de
produção aprovados; lint dos módulos revisados sem erros, com quatro avisos
preexistentes de variáveis não usadas no editor. O primeiro build encontrou
bloqueio ao baixar Inter; a repetição com rede concluiu. Uma primeira execução
concorrente com o build excedeu o timeout de um teste do webhook; a execução
completa seguinte passou. Testes também detectaram a necessidade da proteção de
convites, adicionada na migration 112 antes da aplicação remota.

Não houve configuração de conta Brevo, envio real de e-mail ou teste operacional
com WhatsApp/PDF real. A revisão visual autenticada permanece pendente.
