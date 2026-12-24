// The fixed upstream version of each word list. See "Update the word lists" in README.md.
const OPENTAAL_COMMIT = 'b250510dda431785f962019167d1415198ff3905';
const WOOORM_COMMIT = '8cfea406b505e4d7df52d5a19bce525df98c54ab';

const OPENTAAL_URL = `https://raw.githubusercontent.com/OpenTaal/opentaal-wordlist/${OPENTAAL_COMMIT}`;
const WOOORM_URL = `https://raw.githubusercontent.com/wooorm/dictionaries/${WOOORM_COMMIT}/dictionaries`;

/**
 * @typedef {object} DownloadSource
 * @property {string} url The file at a fixed commit.
 * @property {string} sha256 The SHA-256 checksum of the downloaded file.
 * @property {string} file The name of the output file in the static directory.
 */

/**
 * @typedef {DownloadSource & { format: 'plain' | 'hunspell', outputSha256: string }} WordListSource
 * `outputSha256` is the SHA-256 checksum of the output file.
 */

/** @type {Record<'nl-NL' | 'en-US' | 'en-GB', WordListSource>} */
export const WORD_LIST_SOURCES = {
	'nl-NL': {
		url: `${OPENTAAL_URL}/wordlist.txt`,
		sha256: '12e5fb5e3c73840b583b30016926d1f63a75e9bf1652a3a6634b2ba7c49ad7be',
		file: 'wordlist-nl-nl.txt',
		format: 'plain',
		outputSha256: '12e5fb5e3c73840b583b30016926d1f63a75e9bf1652a3a6634b2ba7c49ad7be'
	},
	'en-US': {
		url: `${WOOORM_URL}/en/index.dic`,
		sha256: 'f0b1a234bd178bdd01875b2a392a9647f888b8fe879f79c52aae62c2759b3647',
		file: 'wordlist-en-us.txt',
		format: 'hunspell',
		outputSha256: 'a4a0ec883f72aa99a223070e4408a5aeed5f267dbccaf44d642a6ef10fd6ef03'
	},
	'en-GB': {
		url: `${WOOORM_URL}/en-GB/index.dic`,
		sha256: '869fe17ba4ee4b5401c60a666ee2d6a3dcc237f460b7294435df1cc6a799aa57',
		file: 'wordlist-en-gb.txt',
		format: 'hunspell',
		outputSha256: '7f1a52e442de0e6ecf300a0b95a6b4d40b00ede79b1d0d284ba87c941d792db2'
	}
};

/** @type {DownloadSource} */
export const DUTCH_LICENSE_SOURCE = {
	url: `${OPENTAAL_URL}/LICENSE.txt`,
	sha256: '4633afec7da0033afad9271d3d4e2d5e531c255339517d65ffe15fbf6e4292d8',
	file: 'LICENSE.md'
};

/**
 * A short version of the content of each word list. Use it in cache URLs.
 * It changes when the upstream version or the conversion changes the output file.
 */
export const WORD_LIST_VERSIONS = {
	'nl-NL': WORD_LIST_SOURCES['nl-NL'].outputSha256.slice(0, 16),
	'en-US': WORD_LIST_SOURCES['en-US'].outputSha256.slice(0, 16),
	'en-GB': WORD_LIST_SOURCES['en-GB'].outputSha256.slice(0, 16)
};
