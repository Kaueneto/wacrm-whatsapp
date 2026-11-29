#!/usr/bin/env bash
# Installed root-owned as /usr/local/sbin/octa-deploy; invoked by a restricted SSH key.
set -euo pipefail
if [[ ${SSH_ORIGINAL_COMMAND:-} =~ ^deploy\ ([0-9a-f]{40})$ ]]; then
  revision=${BASH_REMATCH[1]}
else
  echo 'Only deploy <40-character commit> is allowed.' >&2
  exit 64
fi
exec 9>/var/lock/octa-workers-deploy.lock
flock -w 2400 9
repository=/opt/octa-source
target=/opt/octa
if [[ ! -d $repository/.git ]]; then
  git init -q "$repository"
  git -C "$repository" remote add origin https://github.com/Kaueneto/wacrm-whatsapp.git
fi
git -C "$repository" fetch --quiet origin main
head_revision=$(git -C "$repository" rev-parse FETCH_HEAD)
if [[ $revision != "$head_revision" ]]; then
  echo 'A newer main commit exists; skipping this superseded deployment.'
  exit 0
fi
test -s "$target/.env.workers"
test "$(stat -c %a "$target/.env.workers")" = 600
git -C "$repository" archive "$revision" package.json package-lock.json tsconfig.json \
  Dockerfile.worker .dockerignore docker-compose.workers.yml scripts src messages |
  tar -x -C "$target"
cd "$target"
export WORKERS_IMAGE="octa-workers:$revision"
compose=(docker compose -f docker-compose.workers.yml)
"${compose[@]}" config --quiet
"${compose[@]}" build campaign-worker
for spec in 'campaign-worker campaign-worker' 'flow-worker flow-worker' \
  'collection-worker collection-worker' 'webhook-worker whatsapp-webhook-worker'; do
  read -r service script <<< "$spec"
  "${compose[@]}" run -T --rm --no-deps "$service" node --import tsx "scripts/$script.ts" --check
done

rollback=$(mktemp /root/octa-rollback.XXXXXX.yml)
printf 'services:\n' > "$rollback"
for service in campaign-worker flow-worker collection-worker webhook-worker; do
  previous=$(docker inspect "octa-workers-$service-1" --format '{{.Image}}')
  [[ $previous =~ ^sha256:[0-9a-f]{64}$ ]]
  printf '  %s:\n    image: "%s"\n' "$service" "$previous" >> "$rollback"
done
rollback_on_error() {
  echo 'Rollout failed; restoring the previous container images.' >&2
  docker compose -f docker-compose.workers.yml -f "$rollback" up -d --no-build || true
  rm -f -- "$rollback"
}
trap rollback_on_error ERR
"${compose[@]}" up -d --no-build
sleep 10
for service in campaign-worker flow-worker collection-worker webhook-worker; do
  [[ $(docker inspect "octa-workers-$service-1" --format '{{.State.Running}}') == true ]]
  [[ $(docker inspect "octa-workers-$service-1" --format '{{.RestartCount}}') == 0 ]]
done
printf '%s\n' "$revision" > DEPLOYED_COMMIT
printf 'WORKERS_IMAGE=%s\n' "$WORKERS_IMAGE" > .env
chmod 600 .env
trap - ERR
rm -f -- "$rollback"
"${compose[@]}" ps
echo "Workers deployed: $revision"
