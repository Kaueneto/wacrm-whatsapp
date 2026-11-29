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
