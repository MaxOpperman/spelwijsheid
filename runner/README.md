# Self-hosted runner

This folder builds the GitHub Actions runner that deploys the application. The runner operates in a container on the production host.

## Access

- The container is not privileged. The `runner` user is not in the `docker` group or the `sudo` group.
- `sudoers` permits one command as root: `/usr/local/sbin/spelwijsheid-deploy`, without arguments. Its source is `deploy.sh`.
- The deploy command uses a fixed image repository, a fixed project name, and a fixed Compose file. A job cannot change them. A job can select only the commit, and the command accepts only a full commit hash.
- The deploy command stops if the database password is empty or has the default value. See "Database password" in the root `README.md`.
- The deploy command stops if `ORIGIN` is empty or not valid. See "Public address" in the root `README.md`. It also checks the format of the optional variables for the proxy, the body size, and Pinpoint.
- The runner image contains copies of the root `docker-compose.yml` and of `deploy.sh`. The deploy job fails if a copy is different from the file in the commit.

Rebuild the runner after each change to `docker-compose.yml`, `deploy.sh`, `sudoers`, `Dockerfile`, or `entrypoint.sh`. The deploy job checks only `docker-compose.yml` and `deploy.sh`.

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
5. Make sure that the `POSTGRES_PASSWORD` secret is not empty and is not the default value. If it is, read "Database password" in the root `README.md`, and do its steps 2 to 5 immediately before step 11. The merge then starts the deployment.
6. Make sure that the `ORIGIN` secret contains the public address of the application. If the application is behind a reverse proxy, also set `ADDRESS_HEADER` and `XFF_DEPTH`. See "Reverse proxy" in the root `README.md`.
7. Check out the pull request branch on the host.
8. In `runner/`, run `docker compose down`. This stops only the runner.
9. Run `docker volume rm runner_runner-data`. This removes the work files of the earlier jobs. Do not use `docker compose down -v` as an alternative, because in the wrong folder it removes the application database.
10. Do the [set up](#set-up) steps with a new token. Remove `DOCKER_GID` from `.env`.
11. Merge the pull request immediately. The merge starts a deployment.
12. Make sure that the deploy job passes, and that the application shows its earlier data.

For a later change, do steps 2, 6, 7, 8, 10, 11, and 12.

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
- A job can deploy the image of each published commit, also an old one with a known vulnerability. A person who can push to `main` or publish the package controls the application container.

To remove the socket risk, use a separate host for the runner, or replace the runner with a deployment service that only downloads published images.
