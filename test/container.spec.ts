import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const dockerfile = readFileSync('Dockerfile', 'utf-8');
const compose = readFileSync('docker-compose.yml', 'utf-8');

/** Returns the text of one service in the Compose file. */
function serviceOf(name: string): string {
	return compose.split(`\n  ${name}:\n`)[1].split(/\n {2}[\w-]+:\n|\n\w+:\n/)[0];
}

describe('application container', () => {
	const productionStage = dockerfile.slice(dockerfile.lastIndexOf('\nFROM '));

	it('runs as a user without root privileges', () => {
		expect(productionStage.match(/^USER .*$/gm)).toEqual(['USER node']);
		expect(serviceOf('spelwijsheid')).not.toMatch(/^ {4}user:/m);
	});

	it('gives the GeoIP directory to that user in new and existing volumes', () => {
		expect(productionStage).toContain('mkdir -p geoip && chown node:node geoip');
		expect(serviceOf('geoip-permissions')).toContain("['chown', '-R', '1000:1000', '/geoip']");
		expect(serviceOf('spelwijsheid')).toContain(
			'geoip-permissions:\n        condition: service_completed_successfully'
		);
	});

	it('starts with the script that adds the security headers', () => {
		expect(productionStage).toContain('node scripts/server.js');
		expect(productionStage).toContain('COPY scripts ./scripts');
	});

	it('accepts the forms of a local installation, and limits the request size', () => {
		const service = serviceOf('spelwijsheid');
		expect(service).toContain('ORIGIN=${ORIGIN:-http://localhost:${HOST_PORT:-3000}}');
		expect(service).toContain('BODY_SIZE_LIMIT=${BODY_SIZE_LIMIT:-64K}');
		expect(service).toContain('ADDRESS_HEADER=${ADDRESS_HEADER:-}');
	});

	it('has a health check that does not use the database', () => {
		// The server sends files in `static` without the request hook, which reads the user.
		const [, path] = /http:\/\/127\.0\.0\.1:3000\/([^']+)'/.exec(serviceOf('spelwijsheid'))!;
		expect(readFileSync(`static/${path}`, 'utf-8')).not.toBe('');
	});
});
