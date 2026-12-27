// Downloads the word lists from the fixed versions in wordlist-sources.js.
// A file with an incorrect checksum stops the installation and the build.
import { createHash } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import { join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { DUTCH_LICENSE_SOURCE, WORD_LIST_SOURCES } from './wordlist-sources.js';

const STATIC_DIRECTORY = fileURLToPath(new URL('../static', import.meta.url));

/**
 * @param {string | Uint8Array} content
 * @param {string} expected
 * @param {string} name
 */
function verifyChecksum(content, expected, name) {
	const actual = createHash('sha256').update(content).digest('hex');
	if (actual !== expected) {
		throw new Error(`Incorrect SHA-256 checksum for ${name}: expected ${expected}, got ${actual}`);
	}
}

/**
 * Parse a Hunspell .dic file and return an array of unique lowercase alphabetic words.
 *
 * Hunspell .dic format:
 *   Line 1 : word count (skip)
 *   Line N : word[/affixes]   – everything after the first '/' is stripped
 * @param {string} content
 */
function parseHunspellDic(content) {
	const lines = content.split('\n');
	// Skip the first line (word count header)
	const words = lines
		.slice(1)
		.map((line) => line.split('/', 1)[0].trim().toLowerCase())
		.filter((word) => /^[a-z]+$/.test(word));

	return [...new Set(words)];
}

/** @param {import('./wordlist-sources.js').DownloadSource} source */
async function downloadVerified({ url, sha256 }) {
	console.log(`Downloading ${url}`);
	const response = await fetch(url);
	if (!response.ok) {
		throw new Error(`Failed to download ${url}: ${response.status} ${response.statusText}`);
	}
	const content = new Uint8Array(await response.arrayBuffer());
	verifyChecksum(content, sha256, url);
	return content;
}

/** @param {import('./wordlist-sources.js').WordListSource} source */
async function downloadWordList(source) {
	const content = await downloadVerified(source);
	const output =
		source.format === 'hunspell'
			? parseHunspellDic(new TextDecoder().decode(content)).join('\n')
			: content;
	verifyChecksum(output, source.outputSha256, source.file);
	return output;
}

/**
 * Downloads and examines all files before it writes the first file.
 * @param {object} [options]
 * @param {import('./wordlist-sources.js').WordListSource[]} [options.wordLists]
 * @param {import('./wordlist-sources.js').DownloadSource} [options.license]
 * @param {string} [options.directory]
 */
export async function downloadWordLists({
	wordLists = Object.values(WORD_LIST_SOURCES),
	license = DUTCH_LICENSE_SOURCE,
	directory = STATIC_DIRECTORY
} = {}) {
	const files = await Promise.all([
		downloadVerified(license).then((content) => ({ name: license.file, content })),
		...wordLists.map(async (source) => ({
			name: source.file,
			content: await downloadWordList(source)
		}))
	]);
	await mkdir(directory, { recursive: true });
	for (const { name, content } of files) {
		await writeFile(join(directory, name), content);
		console.log(`✓ ${name}`);
	}
}

// Download only when a person or a script starts this file directly, not when a test imports it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	await downloadWordLists();
}
