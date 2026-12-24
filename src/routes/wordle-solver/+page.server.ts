import type { PageServerLoad } from './$types';
import { getWordListUrls } from '$lib/server/word-lists';

export const load = (() => ({
	wordListUrls: getWordListUrls('wordle-solver')
})) satisfies PageServerLoad;
