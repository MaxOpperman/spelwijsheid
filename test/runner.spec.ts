import { spawnSync } from 'node:child_process';
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const DEPLOY_WORKFLOW = 'deploy-self-hosted.yml';
const read = (path: string) => readFileSync(path, 'utf-8');

describe('workflows', () => {
	const workflows = readdirSync('.github/workflows').map((name) => ({
		name,
		content: read(join('.github/workflows', name))
	}));

	it('uses the self-hosted runner only in the deploy workflow', () => {
		// The runner also has the `docker` label, thus a workflow can select it with that label.
		const selfHosted = workflows.filter(({ content }) =>
			[...content.matchAll(/^\s*runs-on:(.*(?:\n\s*- .*)*)/gm)].some(([, value]) =>
				/self-hosted|\bdocker\b|^\s*$/.test(value)
			)
		);
		expect(selfHosted.map(({ name }) => name)).toEqual([DEPLOY_WORKFLOW]);
	});

	it('starts the deploy workflow only from a push to main or a manual start', () => {
		const content = read(join('.github/workflows', DEPLOY_WORKFLOW));
		expect(content).toContain(
			"\non:\n  push:\n    branches: ['main']\n  workflow_dispatch:\n\npermissions:"
		);
		const guard =
			"if: github.repository == 'MaxOpperman/spelwijsheid' && github.ref == 'refs/heads/main'";
		expect(content.split(guard)).toHaveLength(3);
	});
});

describe('runner privileges', () => {
	it('has no privileged container and no wide sudo or Docker access', () => {
		expect(read('runner/docker-compose.yml')).not.toMatch(/privileged|cap_add|group_add/);
		expect(read('runner/Dockerfile')).not.toMatch(/usermod|NOPASSWD|groupadd/);
	});

	it('permits only the deploy command without arguments', () => {
		const rules = read('runner/sudoers')
			.split('\n')
			.filter((line) => line !== '' && !line.startsWith('#') && !line.startsWith('Defaults'));
		expect(rules).toEqual(['runner ALL=(root) NOPASSWD: /usr/local/sbin/spelwijsheid-deploy ""']);
	});

	it('gives the deploy command each variable that the workflow and the Compose file use', () => {
		const kept = [...read('runner/sudoers').matchAll(/env_keep \+= "([^"]*)"/g)].flatMap(
			([, names]) => names.split(' ')
		);
		const workflow = read(join('.github/workflows', DEPLOY_WORKFLOW));
		const step = workflow.slice(workflow.indexOf('- name: Pull and deploy'));
		const sent = [...step.matchAll(/^ {10}([A-Z_]+): /gm)].map(([, name]) => name);
		expect(kept.toSorted()).toEqual(sent.toSorted());

		const used = [...read('docker-compose.yml').matchAll(/\$\{([A-Z_]+)/g)].map(([, name]) => name);
		// The deploy command sets the image itself.
		expect(kept).toEqual(
			expect.arrayContaining(used.filter((name) => name !== 'SPELWIJSHEID_IMAGE'))
		);
		expect(kept).not.toContain('SPELWIJSHEID_IMAGE');
	});
});

describe('deploy command', () => {
	const COMPOSE = 'compose --project-name spelwijsheid --file /etc/spelwijsheid/docker-compose.yml';
	let directory: string;

	beforeEach(() => {
		directory = mkdtempSync(join(tmpdir(), 'deploy-'));
		mkdirSync(join(directory, 'tmp'));
		// A replacement for the Docker CLI. It records its calls, and FAIL_ON makes a call fail.
		const docker = join(directory, 'docker');
		writeFileSync(
			docker,
			`#!/bin/bash
echo "$*" >> "$LOG"
echo "$SPELWIJSHEID_IMAGE" > "$LOG.image"
echo "\${REGISTRY_TOKEN-unset}" > "$LOG.token"
if [[ "$1" == login ]]; then
	cat > "$LOG.password"
	echo secret > "$DOCKER_CONFIG/config.json"
fi
if [[ -n "$FAIL_ON" && "$*" == *"$FAIL_ON"* ]]; then exit 1; fi
`
		);
		chmodSync(docker, 0o755);
	});

	afterEach(() => rmSync(directory, { recursive: true, force: true }));

	/** Runs the deploy command, and returns its exit code and the Docker calls. */
	function deploy(env: Record<string, string> = {}, args: string[] = []) {
		const log = join(directory, 'log');
		const { status } = spawnSync('bash', ['runner/deploy.sh', ...args], {
			env: {
				PATH: `${directory}:${process.env.PATH}`,
				TMPDIR: join(directory, 'tmp'),
				LOG: log,
				REGISTRY_USER: 'user',
				REGISTRY_TOKEN: 'token',
				...env
			}
		});
		const calls = existsSync(log) ? read(log).trim().split('\n') : [];
		return { status, calls, log };
	}

	it('pulls and starts the fixed image with the fixed Compose file', () => {
		const { status, calls, log } = deploy({ SPELWIJSHEID_IMAGE: 'example.com/other:latest' });
		expect(status).toBe(0);
		expect(calls).toEqual([
			'login ghcr.io --username=user --password-stdin',
			`${COMPOSE} pull spelwijsheid`,
			`${COMPOSE} up -d --no-build`,
			'image prune -af --filter until=24h'
		]);
		expect(read(`${log}.image`).trim()).toBe('ghcr.io/maxopperman/spelwijsheid:latest');
		expect(read(`${log}.password`)).toBe('token');
	});

	it('does not keep the registry token', () => {
		const { log } = deploy();
		expect(read(`${log}.token`).trim()).toBe('unset');
		expect(readdirSync(join(directory, 'tmp'))).toEqual([]);
	});

	it('rejects arguments', () => {
		expect(deploy({}, ['--file', 'other.yml'])).toMatchObject({ status: 2, calls: [] });
	});

	it.each(['', '3000', '127.0.0.1:3000'])('accepts the host port "%s"', (HOST_PORT) => {
		expect(deploy({ HOST_PORT }).status).toBe(0);
	});

	it.each(['3000:22', '/etc', '3000 ', '3000\n4000'])('rejects the host port "%s"', (HOST_PORT) => {
		expect(deploy({ HOST_PORT })).toMatchObject({ status: 2, calls: [] });
	});

	it.each(['login', 'pull', 'up'])('stops and removes the token when "%s" fails', (FAIL_ON) => {
		const { status, calls } = deploy({ FAIL_ON });
		expect(status).toBe(1);
		expect(calls.at(-1)).toContain(FAIL_ON);
		expect(readdirSync(join(directory, 'tmp'))).toEqual([]);
	});
});
