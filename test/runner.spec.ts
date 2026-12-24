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

/** Returns the text of one job in a workflow. */
function jobOf(workflow: string, name: string): string {
	const [, rest] = workflow.split(`\n  ${name}:\n`);
	return rest.split(/\n {2}\w+:\n/)[0];
}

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
			"\non:\n  push:\n    branches: ['main']\n  workflow_dispatch:\n    inputs:\n"
		);
		const triggers = content.slice(content.indexOf('\non:'), content.indexOf('\npermissions:'));
		expect([...triggers.matchAll(/^ {2}(\w+):/gm)].map(([, name]) => name)).toEqual([
			'push',
			'workflow_dispatch'
		]);
		const guard =
			"github.repository == 'MaxOpperman/spelwijsheid' && github.ref == 'refs/heads/main'";
		for (const job of ['checks', 'build', 'deploy']) {
			expect(jobOf(content, job), job).toContain(guard);
		}
	});

	it('deploys a commit only after all checks and the build pass', () => {
		const content = read(join('.github/workflows', DEPLOY_WORKFLOW));
		expect(jobOf(content, 'checks')).toContain('uses: ./.github/workflows/test.yml');
		expect(jobOf(content, 'build')).toContain('needs: checks');
		// Without `always()` or a similar function, a failed check stops the build.
		expect(jobOf(content, 'build')).not.toMatch(/always\(|failure\(|cancelled\(/);
		const deploy = jobOf(content, 'deploy');
		expect(deploy).toContain('needs: build');
		expect(deploy).toContain(
			"(needs.build.result == 'success' || (inputs.rollback_commit && needs.build.result == 'skipped'))"
		);
		expect(content).not.toContain('continue-on-error');
	});

	it('includes the unit, type, style, e2e, and audit checks', () => {
		const content = read('.github/workflows/test.yml');
		expect(content).toContain('\n  workflow_call:\n');
		for (const command of [
			'pnpm run check:style',
			'pnpm run check',
			'pnpm run test:coverage',
			'pnpm run test:e2e',
			'node scripts/audit.js'
		]) {
			expect(content).toContain(`run: ${command}\n`);
		}
		expect(content).not.toContain('continue-on-error');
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
	const UP = `${COMPOSE} up -d --no-build --wait --wait-timeout 300`;
	const REPOSITORY = 'ghcr.io/maxopperman/spelwijsheid';
	const COMMIT = 'a'.repeat(40);
	const OTHER_COMMIT = 'b'.repeat(40);
	let directory: string;

	beforeEach(() => {
		directory = mkdtempSync(join(tmpdir(), 'deploy-'));
		mkdirSync(join(directory, 'tmp'));
		mkdirSync(join(directory, 'images'));
		// A replacement for the Docker CLI. It records its calls, and FAIL_ON makes a call fail.
		// Each file in `images` is a local tag of the application, and its content is the image ID.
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
cd "$IMAGES"
case "$*" in
	*" pull spelwijsheid") echo "id-\${SPELWIJSHEID_IMAGE##*:}" > "\${SPELWIJSHEID_IMAGE##*:}" ;;
	"image inspect "*) cat "\${5##*:}" ;;
	"tag "*) cp "\${2##*:}" "\${3##*:}" ;;
	"image ls "*) cat ./* ;;
	"image rm --force "*) grep -lx "$4" ./* | xargs rm ;;
esac
`
		);
		chmodSync(docker, 0o755);
	});

	afterEach(() => rmSync(directory, { recursive: true, force: true }));

	/** Runs the deploy command, and returns its exit code and the Docker calls. */
	function deploy(env: Record<string, string> = {}, args: string[] = []) {
		const log = join(directory, 'log');
		rmSync(log, { force: true });
		const { status, stderr } = spawnSync('bash', ['runner/deploy.sh', ...args], {
			encoding: 'utf-8',
			env: {
				PATH: `${directory}:${process.env.PATH}`,
				TMPDIR: join(directory, 'tmp'),
				LOG: log,
				IMAGES: join(directory, 'images'),
				REGISTRY_USER: 'user',
				REGISTRY_TOKEN: 'token',
				DEPLOY_COMMIT: COMMIT,
				POSTGRES_PASSWORD: 'a-private-password',
				ORIGIN: 'https://example.com',
				...env
			}
		});
		const calls = existsSync(log) ? read(log).trim().split('\n') : [];
		return { status, stderr, calls, log };
	}

	const addImage = (tag: string, id: string) =>
		writeFileSync(join(directory, 'images', tag), `${id}\n`);
	/** Returns the local tags of the application with their image IDs. */
	const localImages = () =>
		Object.fromEntries(
			readdirSync(join(directory, 'images')).map((tag) => [
				tag,
				read(join(directory, 'images', tag)).trim()
			])
		);

	it('pulls and starts the image of the commit with the fixed Compose file', () => {
		const { status, calls, log } = deploy({ SPELWIJSHEID_IMAGE: 'example.com/other:latest' });
		expect(status).toBe(0);
		expect(calls[0]).toBe('login ghcr.io --username=user --password-stdin');
		expect(calls.filter((call) => call.startsWith('compose'))).toEqual([
			`${COMPOSE} pull spelwijsheid`,
			UP
		]);
		expect(read(`${log}.image`).trim()).toBe(`${REPOSITORY}:${COMMIT}`);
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

	it.each([
		'',
		'latest',
		'a'.repeat(39),
		'a'.repeat(41),
		'A'.repeat(40),
		`${COMMIT}\n`,
		`${COMMIT}@sha256:0`,
		`../other:${COMMIT}`
	])('rejects the commit "%s"', (DEPLOY_COMMIT) => {
		expect(deploy({ DEPLOY_COMMIT })).toMatchObject({ status: 2, calls: [] });
	});

	it('rejects an empty database password and the default of the Compose file', () => {
		const [, defaultPassword] = /\$\{POSTGRES_PASSWORD:-([^}]+)\}/.exec(
			read('docker-compose.yml')
		)!;
		for (const POSTGRES_PASSWORD of ['', defaultPassword]) {
			const result = deploy({ POSTGRES_PASSWORD });
			expect(result).toMatchObject({ status: 2, calls: [] });
			expect(result.stderr).toContain('POSTGRES_PASSWORD');
		}
	});

	it.each(['', '3000', '127.0.0.1:3000'])('accepts the host port "%s"', (HOST_PORT) => {
		expect(deploy({ HOST_PORT }).status).toBe(0);
	});

	it.each(['3000:22', '/etc', '3000 ', '3000\n4000'])('rejects the host port "%s"', (HOST_PORT) => {
		expect(deploy({ HOST_PORT })).toMatchObject({ status: 2, calls: [] });
	});

	it.each(['https://example.com', 'https://a.example.com:8443', 'http://192.0.2.1:3000'])(
		'accepts the origin "%s"',
		(ORIGIN) => {
			expect(deploy({ ORIGIN }).status).toBe(0);
		}
	);

	it.each([
		'',
		'example.com',
		'https://',
		'https://example.com/',
		'https://example.com/path',
		'https://user@example.com',
		'https://example.com\nX=1',
		'ftp://example.com',
		'https://example.com $(id)'
	])('rejects the origin "%s"', (ORIGIN) => {
		const result = deploy({ ORIGIN });
		expect(result).toMatchObject({ status: 2, calls: [] });
		expect(result.stderr).toContain('ORIGIN');
	});

	it.each([
		['BODY_SIZE_LIMIT', ['', '64K', '1M', '70000'], ['0', 'Infinity', '64KB', '-1']],
		['ADDRESS_HEADER', ['', 'x-forwarded-for', 'CF-Connecting-IP'], ['a b', 'a:b', 'a\nb']],
		['XFF_DEPTH', ['', '1', '2'], ['0', '-1', 'x', '1\n']],
		['PINPOINT_MAX_CONCURRENT', ['', '1', '10'], ['0', '1.5', 'x']],
		['PINPOINT_MAX_QUEUE', ['', '0', '50'], ['-1', 'x', '1 ']]
	])('checks the variable %s', (name, valid, invalid) => {
		for (const value of valid) expect(deploy({ [name]: value }).status, value).toBe(0);
		for (const value of invalid) {
			const result = deploy({ [name]: value });
			expect(result, value).toMatchObject({ status: 2, calls: [] });
			expect(result.stderr).toContain(name);
		}
	});

	it.each(['login', 'pull', 'up -d'])('stops and removes the token when "%s" fails', (FAIL_ON) => {
		const { status } = deploy({ FAIL_ON });
		expect(status).toBe(1);
		expect(localImages()).not.toHaveProperty('deployed');
		expect(readdirSync(join(directory, 'tmp'))).toEqual([]);
	});

	it('uses the local image if the download fails', () => {
		addImage(COMMIT, `id-${COMMIT}`);
		const { status, calls } = deploy({ FAIL_ON: 'pull' });
		expect(status).toBe(0);
		expect(calls).toContain(UP);
	});

	it('keeps the image of the earlier deploy command for a rollback', () => {
		addImage('latest', 'id-latest');
		expect(deploy().status).toBe(0);
		expect(localImages()).toEqual({
			latest: 'id-latest',
			previous: 'id-latest',
			[COMMIT]: `id-${COMMIT}`,
			deployed: `id-${COMMIT}`
		});
	});

	it('keeps only the current and the previous image', () => {
		deploy({ DEPLOY_COMMIT: 'c'.repeat(40) });
		deploy({ DEPLOY_COMMIT: OTHER_COMMIT });
		const { calls } = deploy();
		const expected = {
			[COMMIT]: `id-${COMMIT}`,
			deployed: `id-${COMMIT}`,
			[OTHER_COMMIT]: `id-${OTHER_COMMIT}`,
			previous: `id-${OTHER_COMMIT}`
		};
		expect(localImages()).toEqual(expected);
		// `docker image prune` also removes images of other projects.
		expect(calls.join('\n')).not.toContain('prune');
		expect(calls).toContain(`image ls --no-trunc --quiet ${REPOSITORY}`);

		// A second deployment of the same commit must not remove the image for a rollback.
		deploy();
		expect(localImages()).toEqual(expected);
	});

	it('keeps the last healthy image after a failed health check', () => {
		deploy({ DEPLOY_COMMIT: OTHER_COMMIT });
		const failed = deploy({ DEPLOY_COMMIT: 'c'.repeat(40), FAIL_ON: 'up -d' });
		expect(failed.status).toBe(1);
		expect(failed.stderr).toContain('not healthy');
		expect(localImages()).toMatchObject({ deployed: `id-${OTHER_COMMIT}` });

		expect(deploy().status).toBe(0);
		expect(localImages()).toEqual({
			[COMMIT]: `id-${COMMIT}`,
			deployed: `id-${COMMIT}`,
			[OTHER_COMMIT]: `id-${OTHER_COMMIT}`,
			previous: `id-${OTHER_COMMIT}`
		});
	});

	it('does not fail when Docker cannot remove an old image', () => {
		deploy({ DEPLOY_COMMIT: 'c'.repeat(40) });
		deploy({ DEPLOY_COMMIT: OTHER_COMMIT });
		const { status, stderr } = deploy({ FAIL_ON: 'image rm' });
		expect(status).toBe(0);
		expect(stderr).toContain('not removed');
	});
});
