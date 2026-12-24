#!/bin/bash
# Deploys the application. The runner user starts this script as root through sudo.
# The image, the Compose file, and the project name are constants, because a caller
# that can select them can get root access to the host.
set -euo pipefail

if (($# > 0)); then
    echo "This command accepts no arguments." >&2
    exit 2
fi

# Accept only a port, or an IPv4 address and a port.
if [[ -n "${HOST_PORT:-}" && ! "$HOST_PORT" =~ ^([0-9]{1,3}(\.[0-9]{1,3}){3}:)?[0-9]{1,5}$ ]]; then
    echo "HOST_PORT is not valid." >&2
    exit 2
fi

export SPELWIJSHEID_IMAGE="ghcr.io/maxopperman/spelwijsheid:latest"

# Keep the registry token in a temporary directory, and remove it at the end.
DOCKER_CONFIG="$(mktemp -d)"
export DOCKER_CONFIG
trap 'rm -rf "$DOCKER_CONFIG"' EXIT

printf '%s' "$REGISTRY_TOKEN" | docker login ghcr.io --username="$REGISTRY_USER" --password-stdin
unset REGISTRY_TOKEN REGISTRY_USER

# The project name selects the data volumes. A different name starts an empty database.
compose=(docker compose --project-name spelwijsheid --file /etc/spelwijsheid/docker-compose.yml)
"${compose[@]}" pull spelwijsheid
"${compose[@]}" up -d --no-build

docker image prune -af --filter "until=24h"
