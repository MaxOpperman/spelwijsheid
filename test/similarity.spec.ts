import { describe, expect, it } from 'vitest';
import type { User } from '../src/lib/server/db/schema';
import { scoreSimilarity } from '../src/lib/server/similarity';

const score = (a: Partial<User>, b: Partial<User>) => scoreSimilarity(a as User, b as User);

describe('scoreSimilarity', () => {
	it('is zero if the two users have no common signal', () => {
		const now = new Date();
		expect(score({ os: 'Linux' }, { browser: 'Firefox' })).toBe(0);
		expect(score({ lastActiveAt: now }, { lastActiveAt: now })).toBe(0);
	});

	it('ignores the signals that only one user has', () => {
		expect(score({ os: 'Linux', browser: 'Firefox' }, { os: 'Linux' })).toBe(1);
	});

	it('uses the weight of each signal, and is never more than one', () => {
		const now = new Date();
		// The weight is 10 for the operating system and 9 for the browser.
		const me = { os: 'Linux', browser: 'Firefox', lastActiveAt: now };
		expect(score(me, { os: 'Linux', browser: 'Chrome' })).toBeCloseTo(10 / 19);
		expect(score(me, me)).toBe(1);
	});
});
