import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadWordLists } from '../scripts/download-wordlist.js';
import {
	DUTCH_LICENSE_SOURCE,
	WORD_LIST_SOURCES,
	WORD_LIST_VERSIONS,
	type WordListSource
} from '../scripts/wordlist-sources.js';

const sha256 = (content: string | Buffer) => createHash('sha256').update(content).digest('hex');

const FILES: Record<string, string> = {
	'/dutch.txt': 'één\nIJs\n',
	'/english.dic': "4\nColor/MS\ncolor\ndon't\nzebra\n",
	'/license.txt': 'The license'
};

describe('word list sources', () => {
	it('uses a fixed commit for each download', () => {
		for (const { url } of [...Object.values(WORD_LIST_SOURCES), DUTCH_LICENSE_SOURCE]) {
			expect(url).toMatch(/^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[0-9a-f]{40}\//);
		}
	});

	it('agrees with the installed files, and gives each list a version', () => {
		for (const [locale, { file, outputSha256 }] of Object.entries(WORD_LIST_SOURCES)) {
			expect(sha256(readFileSync(join('static', file))), locale).toBe(outputSha256);
			expect(outputSha256.startsWith(WORD_LIST_VERSIONS[locale as 'nl-NL'])).toBe(true);
		}
		expect(new Set(Object.values(WORD_LIST_VERSIONS)).size).toBe(3);
	});
});

describe('downloadWordLists', () => {
	let server: Server;
	let origin: string;
	let directory: string;

	beforeEach(async () => {
		vi.spyOn(console, 'log').mockImplementation(() => {});
		directory = mkdtempSync(join(tmpdir(), 'wordlist-'));
		server = createServer((request, response) => {
			const content = FILES[request.url!];
			response.statusCode = content === undefined ? 404 : 200;
			response.end(content);
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});

	afterEach(() => {
		vi.restoreAllMocks();
		server.close();
		rmSync(directory, { recursive: true, force: true });
	});

	const dutch = (): WordListSource => ({
		url: `${origin}/dutch.txt`,
		sha256: sha256(FILES['/dutch.txt']),
		file: 'dutch.txt',
		format: 'plain',
		outputSha256: sha256(FILES['/dutch.txt'])
	});
	const english = (): WordListSource => ({
		url: `${origin}/english.dic`,
		sha256: sha256(FILES['/english.dic']),
		file: 'english.txt',
		format: 'hunspell',
		outputSha256: sha256('color\nzebra')
	});
	const license = () => ({
		url: `${origin}/license.txt`,
		sha256: sha256(FILES['/license.txt']),
		file: 'LICENSE.md'
	});
	const read = (file: string) => readFileSync(join(directory, file), 'utf-8');

	it('writes the files if all checksums are correct', async () => {
		await downloadWordLists({ wordLists: [dutch(), english()], license: license(), directory });
		expect(read('dutch.txt')).toBe(FILES['/dutch.txt']);
		expect(read('english.txt')).toBe('color\nzebra');
		expect(read('LICENSE.md')).toBe(FILES['/license.txt']);
	});

	it.each([
		['a changed Dutch list', { dutch: { sha256: sha256('other') } }],
		['a changed English list', { english: { sha256: sha256('other') } }],
		['a changed license', { license: { sha256: sha256('other') } }],
		['a changed conversion', { english: { outputSha256: sha256('other') } }]
	])('writes no file after %s', async (_name, change) => {
		const changes: Record<string, object> = change;
		await expect(
			downloadWordLists({
				wordLists: [
					{ ...dutch(), ...changes.dutch },
					{ ...english(), ...changes.english }
				],
				license: { ...license(), ...changes.license },
				directory
			})
		).rejects.toThrow('Incorrect SHA-256 checksum');
		expect(readdirSync(directory)).toEqual([]);
	});

	it('writes no file if the server does not have a list', async () => {
		const missing = { ...dutch(), url: `${origin}/missing.txt` };
		await expect(
			downloadWordLists({ wordLists: [missing], license: license(), directory })
		).rejects.toThrow('404');
		expect(readdirSync(directory)).toEqual([]);
	});

	it('stops the installation if a download has a changed file', () => {
		// The preload gives each download the content of a changed file.
		const preload = join(directory, 'preload.mjs');
		writeFileSync(preload, "globalThis.fetch = async () => new Response('changed');");
		const before = readFileSync('static/wordlist-nl-nl.txt');
		const { status, stderr } = spawnSync(
			process.execPath,
			['--import', pathToFileURL(preload).href, 'scripts/download-wordlist.js'],
			{ encoding: 'utf-8' }
		);
		expect(status).toBe(1);
		expect(stderr).toContain('Incorrect SHA-256 checksum');
		expect(readFileSync('static/wordlist-nl-nl.txt').equals(before)).toBe(true);
	});
});
