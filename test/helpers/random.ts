import { vi } from 'vitest';

/** Replace Math.random with a repeatable generator (mulberry32). */
export function seedRandom(seed: number): void {
	let state = seed;
	vi.spyOn(Math, 'random').mockImplementation(() => {
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	});
}
