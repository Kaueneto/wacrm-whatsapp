# Workers na VPS com o site na Vercel

O arquivo `docker-compose.workers.yml` instala apenas os quatro processadores,
sem publicar portas HTTP. O site e o webhook da Meta continuam na Vercel;
os workers acessam o mesmo Supabase e as APIs externas por conexões de saída.

## Instalação

Use Ubuntu 24.04 LTS com Docker Engine e Compose v2. Habilite o serviço Docker
no boot com `sudo systemctl enable --now docker`.

Mantenha o código em `/opt/octa` e crie ali `.env.workers`, com permissão 600.
Use os mesmos valores de produção, especialmente `ENCRYPTION_KEY`; não gere
uma nova chave, pois isso impediria a leitura das credenciais existentes.

Variáveis básicas: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
`ENCRYPTION_KEY`. Inclua `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `META_APP_SECRET`
e `NEXT_PUBLIC_SITE_URL` para os caminhos de processamento compartilhados
com a aplicação. Credenciais das integrações são lidas do banco.
Não versione esse arquivo e não copie segredos para dentro da imagem.

Construir e conferir não inicia os loops:

```sh
docker compose -f docker-compose.workers.yml build campaign-worker
docker compose -f docker-compose.workers.yml run --rm --no-deps campaign-worker node --import tsx scripts/campaign-worker.ts --check
docker compose -f docker-compose.workers.yml run --rm --no-deps flow-worker node --import tsx scripts/flow-worker.ts --check
docker compose -f docker-compose.workers.yml run --rm --no-deps collection-worker node --import tsx scripts/collection-worker.ts --check
docker compose -f docker-compose.workers.yml run --rm --no-deps webhook-worker node --import tsx scripts/whatsapp-webhook-worker.ts --check
```

## Ativação e operação

Antes de iniciar, revise as campanhas e filas já existentes. O worker de
campanhas consome todos os jobs elegíveis do banco e também agendas vencidas;
o de fluxos pode enviar lembretes, o de webhook pode responder mensagens e o
de carteira pode iniciar sincronizações. Cancele/recrie snapshots incorretos
pela interface antes da ativação e pare outros workers locais desnecessários.

```sh
docker compose -f docker-compose.workers.yml up -d --no-build
docker compose -f docker-compose.workers.yml ps
docker compose -f docker-compose.workers.yml logs --tail=100 -f
```

`restart: unless-stopped` recupera processos que terminam e inicia containers
após o boot do Docker, exceto os explicitamente parados. Para pará-los:

```sh
docker compose -f docker-compose.workers.yml stop
```

Após atualizar o código, construa a imagem antes de substituir os containers:

```sh
docker compose -f docker-compose.workers.yml build campaign-worker
docker compose -f docker-compose.workers.yml up -d --no-build
```

Os logs têm rotação de três arquivos de 10 MB por serviço. Os workers não
precisam de domínio nem de portas públicas; libere SSH apenas para a
administração. Não desabilite o acesso por senha antes de testar a chave SSH.
Reinício de container não resolve falhas de credenciais ou banco: acompanhe
os logs e os registros de execução na aplicação.

## Atualização automática pelo GitHub

O workflow `.github/workflows/deploy-workers.yml` executa em pushes da `main`
que alteram código ou configuração dos workers. Também permite **Run workflow**
na aba **Actions → Deploy VPS workers**. Não é necessário escolher ou enviar
imagens manualmente no painel da Hostinger.

1. Instale Git e o script `scripts/deploy-workers.sh` na VPS como
   `/usr/local/sbin/octa-deploy`, proprietário root e permissão 700.
2. Gere uma chave exclusiva de deploy. Cadastre a pública em `authorized_keys`
   com o prefixo `restrict,command="/usr/local/sbin/octa-deploy"`. Essa chave
   só aceita `deploy <commit de 40 caracteres>`, sem shell ou redirecionamentos.
3. Em **Settings → Secrets and variables → Actions**, configure `VPS_HOST`,
   `VPS_SSH_KEY` (privada exclusiva) e `VPS_KNOWN_HOSTS` (chave do servidor
   previamente conferida). Não use a chave pessoal do administrador.
4. Publique na `main`. O Actions conecta por SSH; a VPS busca o commit no
   repositório público e só aceita a revisão atual da `main`.
5. A VPS constrói uma imagem identificada pelo commit, executa os quatro
   `--check` e só depois substitui os containers. A parada respeita os períodos
   de encerramento definidos no Compose. Se a verificação inicial falhar, o
   script tenta restaurar as imagens anteriores.
6. Confira a execução verde em **Actions**. Na VPS, `DEPLOYED_COMMIT` registra
   a revisão instalada; `.env` fixa a imagem usada em comandos manuais.

Os dados e `.env.workers` permanecem na VPS; o Actions não recebe as chaves do
Supabase/Meta. O ambiente atual já tem o acesso e os secrets configurados.
Migrations continuam sendo aplicadas separadamente antes do código que depende
delas. Alterações no próprio comando privilegiado de deploy exigem atualização
administrativa de `/usr/local/sbin/octa-deploy`.
