#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
if [[ "$(git branch --show-current)" != develop || -n "$(git status --porcelain)" ]]; then
  echo "Yalnızca temiz bir develop dalından gönderim yapılabilir." >&2
  exit 1
fi
git fetch origin develop
git merge-base --is-ancestor FETCH_HEAD HEAD || {
  echo "Uzak develop dalını önce yerel değişikliklerle birleştirin." >&2
  exit 1
}
node --test scripts/staging.test.cjs
npm run type-check
npm run test:frontend:ci
npm run test:backend:ci
SKPRO_BUILD=staging npm run build
git push origin refs/heads/develop:refs/heads/develop
echo "develop güncel. Yayın durumunu GitHub Actions üzerinden kontrol edin."
