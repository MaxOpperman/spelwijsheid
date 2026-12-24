// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { User } from '$lib/server/db/schema';

declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			/**
			 * The UUID of this visitor. Without a user in the database it is a new or an
			 * unknown UUID. Thus, it selects no data. Use `ensureUser()` before a write.
			 */
			uid: string;
			/** The record of this visitor. It is absent if the app stores no data of the visitor. */
			user?: User;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
