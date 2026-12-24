import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

const dev = process.argv.includes('dev');

/** The hash of the theme script, because it is not a script of SvelteKit. */
const appHtml = readFileSync(new URL('./src/app.html', import.meta.url), 'utf-8');
const themeScript = appHtml.split('<script>')[1].split('</script>')[0];
const themeScriptHash = createHash('sha256').update(themeScript).digest('base64');

/** The hash of the style element that `@neoconfetti/svelte` 2.2.2 adds after a win. */
const CONFETTI_STYLE_HASH = '9H+glDF/dlyN0R2OA1TxDWtGamAMfk1jr7hE+l1PAzI=';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	// Consult https://svelte.dev/docs/kit/integrations
	// for more information about preprocessors
	preprocess: vitePreprocess(),

	kit: {
		// Use adapter for server-side rendering
		adapter: adapter(),
		paths: {
			base: dev ? '' : process.env.BASE_PATH || ''
		},
		csp: {
			// Dynamic pages get nonces. Prerendered pages get hashes in a `<meta>` element.
			mode: 'auto',
			directives: {
				'default-src': ['self'],
				'script-src': ['self', `sha256-${themeScriptHash}`],
				'style-src': ['self', `sha256-${CONFETTI_STYLE_HASH}`],
				// The components use `style` attributes for values such as the board size.
				// An attribute cannot have a nonce, and it cannot start a script.
				'style-src-attr': ['unsafe-inline'],
				'img-src': ['self', 'data:'],
				'font-src': ['self', 'data:'],
				'object-src': ['none'],
				'base-uri': ['none'],
				'form-action': ['self'],
				'frame-ancestors': ['none']
			}
		}
	}
};

export default config;
