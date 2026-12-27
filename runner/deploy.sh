#!/bin/bash
# Deploys the application. The runner user starts this script as root through sudo.
# The image repository, the Compose file, and the project name are constants, because
# a caller that can select them can get root access to the host.
set -euo pipefail
# With a different locale, a range such as [a-f] can match other characters.
export LC_ALL=C

readonly REPOSITORY="ghcr.io/maxopperman/spelwijsheid"

if (($# > 0)); then
    echo "This command accepts no arguments." >&2
    exit 2
fi

# Accept only a full commit hash. It becomes the tag of the image.
if [[ ! "${DEPLOY_COMMIT:-}" =~ ^[0-9a-f]{40}$ ]]; then
    echo "DEPLOY_COMMIT must be a full commit hash." >&2
    exit 2
fi

# Accept only a port, or an IPv4 address and a port.
if [[ -n "${HOST_PORT:-}" && ! "$HOST_PORT" =~ ^([0-9]{1,3}(\.[0-9]{1,3}){3}:)?[0-9]{1,5}$ ]]; then
    echo "HOST_PORT is not valid." >&2
    exit 2
fi

# The Compose file has a default origin for local development. With an incorrect origin,
# the application rejects all forms.
if [[ ! "${ORIGIN:-}" =~ ^https?://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$ ]]; then
    echo "ORIGIN is empty or is not an address such as https://example.com. See 'Public address' in README.md." >&2
    exit 2
fi

# An empty value selects the default of the Compose file.
check_optional() {
    if [[ -n "${!1:-}" && ! "${!1}" =~ $2 ]]; then
        echo "$1 is not valid." >&2
        exit 2
    fi
}
check_optional BODY_SIZE_LIMIT '^[1-9][0-9]{0,8}[KM]?$'
check_optional ADDRESS_HEADER '^[A-Za-z0-9-]{1,64}$'
check_optional XFF_DEPTH '^[1-9][0-9]?$'
check_optional PINPOINT_MAX_CONCURRENT '^[1-9][0-9]?$'
check_optional PINPOINT_MAX_QUEUE '^[0-9]{1,4}$'

# The Compose file has a published default password for local development.
if [[ -z "${POSTGRES_PASSWORD:-}" || "$POSTGRES_PASSWORD" == "spelwijsheid_password" ]]; then
    echo "POSTGRES_PASSWORD is empty or has the default value. See 'Database password' in README.md." >&2
    exit 2
fi

export SPELWIJSHEID_IMAGE="$REPOSITORY:$DEPLOY_COMMIT"

# Keep the registry token in a temporary directory, and remove it at the end.
DOCKER_CONFIG="$(mktemp -d)"
export DOCKER_CONFIG
trap 'rm -rf "$DOCKER_CONFIG"' EXIT

printf '%s' "$REGISTRY_TOKEN" | docker login ghcr.io --username="$REGISTRY_USER" --password-stdin
unset REGISTRY_TOKEN REGISTRY_USER

image_id() {
    docker image inspect --format '{{.Id}}' "$1" 2>/dev/null || true
}

# The local tag `deployed` is the last image that passed the health check, and
# `previous` is the one before it. Earlier versions of this script deployed `latest`.
if [[ -z "$(image_id "$REPOSITORY:deployed")" && -n "$(image_id "$REPOSITORY:latest")" ]]; then
    docker tag "$REPOSITORY:latest" "$REPOSITORY:deployed"
fi

# The project name selects the data volumes. A different name starts an empty database.
compose=(docker compose --project-name spelwijsheid --file /etc/spelwijsheid/docker-compose.yml)
if ! "${compose[@]}" pull spelwijsheid; then
    if [[ -z "$(image_id "$SPELWIJSHEID_IMAGE")" ]]; then
        echo "The image for this commit is not available." >&2
        exit 1
    fi
    echo "The download failed. The local image for this commit is used." >&2
fi

# Do not print the container logs here. The workflow logs are public.
if ! "${compose[@]}" up -d --no-build --wait --wait-timeout 300; then
    echo "The application is not healthy. See 'Rollback' in README.md." >&2
    exit 1
fi

current="$(image_id "$SPELWIJSHEID_IMAGE")"
deployed="$(image_id "$REPOSITORY:deployed")"
if [[ -n "$deployed" && "$deployed" != "$current" ]]; then
    docker tag "$REPOSITORY:deployed" "$REPOSITORY:previous"
fi
docker tag "$SPELWIJSHEID_IMAGE" "$REPOSITORY:deployed"

# Remove only images of this application, and keep the image for a rollback.
previous="$(image_id "$REPOSITORY:previous")"
for id in $(docker image ls --no-trunc --quiet "$REPOSITORY" | sort -u); do
    if [[ "$id" != "$current" && "$id" != "$previous" ]]; then
        docker image rm --force "$id" || echo "An old image was not removed." >&2
    fi
done
