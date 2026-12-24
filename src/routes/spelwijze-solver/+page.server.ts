import type { PageServerLoad } from './$types';
import { getWordListUrls } from '$lib/server/word-lists';

export const load = (() => ({ wordListUrls: getWordListUrls('solver') })) satisfies PageServerLoad;
