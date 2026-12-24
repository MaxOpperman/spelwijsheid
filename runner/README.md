# Self-hosted runner

This folder builds the GitHub Actions runner that deploys the application. The runner operates in a container on the production host.

## Access

- The container is not privileged. The `runner` user is not in the `docker` group or the `sudo` group.
- `sudoers` permits one command as root: `/usr/local/sbin/spelwijsheid-deploy`, without arguments. Its source is `deploy.sh`.
- The deploy command uses a fixed image name, a fixed project name, and a fixed Compose file. A job cannot change them.
- The runner image contains a copy of the root `docker-compose.yml`. The deploy job fails if this copy is different from the file in the commit.

Rebuild the runner after each change to `docker-compose.yml`, `deploy.sh`, `sudoers`, `Dockerfile`, or `entrypoint.sh`. The deploy job checks only `docker-compose.yml`.

## Necessary GitHub setting

The repository is public. A pull request from a fork can add its own workflow that uses `runs-on: self-hosted`. The files in this repository cannot prevent this. Only this repository setting can hold such a workflow:

1. Open **Settings → Actions → General**.
2. Find **Approval for running fork pull request workflows from contributors**.
3. Select **Require approval for all external contributors**, and save.

Before you approve a run, examine all changes in `.github/workflows/`. Do not approve a run that uses the self-hosted runner. An approval starts the workflow from the fork.

## Set up

Do these steps on the host, in a checkout of this repository. You need Docker with the Compose plugin.

1. In `runner/`, copy `.env.example` to `.env`.
2. Get a registration token from **Settings → Actions → Runners → New self-hosted runner**. Set `GITHUB_RUNNER_TOKEN` in `.env`. The token expires after one hour.
3. In `runner/`, run `docker compose up -d --build`.
4. Do the [access check](#access-check).

## Rebuild

The workflow and the runner must agree. If they do not, the deploy job fails and the application continues to operate with the earlier version.

To change from the runner with full access to this runner:

1. Set the [necessary GitHub setting](#necessary-github-setting).
2. Make sure that no deployment is in progress.
3. Run `docker compose ls` on the host. Make sure that the application has the project name `spelwijsheid`. If the name is different, stop: a deployment with this runner would start an empty database. Change the project name in `deploy.sh` first.
4. Make sure that the application image is `ghcr.io/maxopperman/spelwijsheid`. Run `docker ps` to see it.
5. Check out the pull request branch on the host.
6. In `runner/`, run `docker compose down`. This stops only the runner.
7. Run `docker volume rm runner_runner-data`. This removes the work files of the earlier jobs. Do not use `docker compose down -v` as an alternative, because in the wrong folder it removes the application database.
8. Do the [set up](#set-up) steps with a new token. Remove `DOCKER_GID` from `.env`.
9. Merge the pull request immediately. The merge starts a deployment.
10. Make sure that the deploy job passes, and that the application shows its earlier data.

For a later change, do steps 2, 5, 6, 8, and 9.

To go back, revert the merge, check out the reverted commit on the host, and rebuild the runner from it.

## Access check

Run these commands on the host after each rebuild:

```bash
docker inspect --format '{{.HostConfig.Privileged}}' github-actions-runner # false
docker exec github-actions-runner id                                      # no docker or sudo group
docker exec github-actions-runner docker ps                               # permission denied
docker exec github-actions-runner sudo -n id                              # a password is required
docker exec github-actions-runner sudo -n -l                              # only the deploy command
```

## Remaining risk

This configuration decreases the risk, but it does not isolate the runner from the host.

- The Docker socket is in the container. Root in the container has root access to the host. A defect in `sudo`, the kernel, or the deploy command can give that access to a job.
- A job on the runner can read all data of the `runner` user, and can change the runner files. A job can thus change later jobs, and can read the secrets that they receive. The runner is not replaced after each job.
- A job can start the deploy command with different values, for example a different database password. This can stop the application.
- The deploy command deploys the `latest` image. A person who can push to `main` or publish the package controls the application container.
- The deploy command removes all unused images on the host that are older than 24 hours, also images of other projects.

To remove the socket risk, use a separate host for the runner, or replace the runner with a deployment service that only downloads published images.
