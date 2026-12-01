#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
DOCKER_IMAGE="${DOCKER_IMAGE:-node:22-bookworm-slim}"
CONTAINER_HOME="/tmp/gitx-home"
CONTAINER_CACHE="/tmp/gitx-npm-cache"

if ! command -v docker >/dev/null 2>&1; then
	echo "docker is required to run tests inside Docker" >&2
	exit 1
fi

docker run --rm \
	--user "$(id -u):$(id -g)" \
	--volume "${REPO_ROOT}:/workspace-src:ro" \
	--env CI=true \
	--env HOME="${CONTAINER_HOME}" \
	--env npm_config_cache="${CONTAINER_CACHE}" \
	"${DOCKER_IMAGE}" \
	bash -lc '
		set -euo pipefail

		mkdir -p "$HOME" "$npm_config_cache"
		workspace="$(mktemp -d /tmp/gitx-worktree.XXXXXX)"
		trap '\''rm -rf "$workspace"'\'' EXIT

		cp -a /workspace-src/. "$workspace"/
		cd "$workspace"

		rm -f package-lock.json
		npm install --package-lock=false --no-audit --no-fund

		mapfile -t test_scripts < <(
			node --input-type=module -e "
				import { readFile } from '\''node:fs/promises'\'';

				const pkg = JSON.parse(await readFile(new URL('\''./package.json'\'', import.meta.url), '\''utf8'\''));
				for (const name of Object.keys(pkg.scripts ?? {})) {
					if (/^test(?::.+)?$/.test(name) && name !== '\''test:docker'\'') {
						console.log(name);
					}
				}
			"
		)

		if [ "${#test_scripts[@]}" -eq 0 ]; then
			echo "No test scripts found in package.json" >&2
			exit 1
		fi

		for script in "${test_scripts[@]}"; do
			echo "==> npm run ${script}"
			npm run "${script}"
		done
	'
