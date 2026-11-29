#!/usr/bin/env bash
# Run or check the SDD workbench package without ad-hoc package-manager commands.
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-test}" in
  test)
    shift
    exec pnpm exec vitest run packages/experimental/sdd-workbench/tests "$@"
    ;;
  typecheck)
    exec pnpm exec tsc -b tsconfig.host.json tsconfig.client.json
    ;;
  lint)
    exec pnpm exec oxlint --config .oxlintrc.json packages/experimental/sdd-workbench
    ;;
  build)
    exec pnpm --filter @deepseek-ai/dsh-sdd-workbench run bundle
    ;;
  *)
    echo "usage: scripts/check-sdd-workbench.sh [test|typecheck|lint|build]" >&2
    exit 2
    ;;
esac
