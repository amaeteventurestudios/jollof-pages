#!/usr/bin/env bash
# Pulls the branch the server is on and rebuilds the site when there is a new commit.
# Run every two minutes by the jollof-autodeploy systemd timer (see install-autodeploy.sh).
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/jollof-pages}"
cd "$APP_DIR"

# one run at a time: a build can take longer than the timer interval
exec 9>/run/jollof-autodeploy.lock
flock -n 9 || exit 0

branch="$(git rev-parse --abbrev-ref HEAD)"
git fetch -q origin "$branch"
# The commit the running site was last built from. A failed build leaves this behind, so the next
# run tries again instead of seeing an up-to-date checkout and stopping.
stamp="$APP_DIR/.deployed-commit"
target="$(git rev-parse "origin/$branch")"
if [ "$(cat "$stamp" 2>/dev/null)" = "$target" ]; then
  exit 0
fi

# a commit whose build failed is retried at most once an hour, so a broken build can't loop all day
failed="$APP_DIR/.deploy-failed"
if [ -f "$failed" ] && [ "$(cut -d' ' -f1 "$failed")" = "$target" ] && [ $(( $(date +%s) - $(cut -d' ' -f2 "$failed") )) -lt 3600 ]; then
  exit 0
fi
trap 'echo "$target $(date +%s)" > "$failed"; docker image prune -f >/dev/null 2>&1 || true' ERR

echo "Updating $branch to $(git log --oneline -1 "$target")."
git pull -q --ff-only origin "$branch"

files=(-f docker-compose.yml)
[ -f docker-compose.override.yml ] && files+=(-f docker-compose.override.yml)
docker compose "${files[@]}" up -d --build
docker image prune -f >/dev/null
git rev-parse HEAD > "$stamp"
rm -f "$failed"
echo "Now running $(git log --oneline -1)."
