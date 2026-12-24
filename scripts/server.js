/**
 * Start the production server. adapter-node sends the static and prerendered files
 * before the hooks of SvelteKit. Thus, this script adds the security headers to each
 * response first. SvelteKit can then replace a header, for example the policy of a page.
 */
import { server } from '../build/index.js';
import { SECURITY_HEADERS } from './security-headers.js';

server.server.prependListener('request', (_request, response) => {
	for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.setHeader(name, value);
});
