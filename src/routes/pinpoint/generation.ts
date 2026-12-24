import { env } from '$env/dynamic/private';

/** The player sees the error of a failed generation during this period. */
export const FAILURE_LIFETIME_MS = 10 * 60 * 1000;

interface Generation {
	uid: string;
	status: 'generating' | 'failed';
	failedAt: number;
	work: (isCurrent: () => boolean) => Promise<void>;
}

// The progress stays in the memory of this process. A restart stops the generations,
// and the players can then start them again.
const generations = new Map<string, Generation>();
/** The generations that wait for a place, in the order of their start. */
const waiting: Generation[] = [];
let running = 0;

function getLimit(value: string | undefined, min: number, fallback: number): number {
	const limit = Number(value || fallback);
	return Number.isInteger(limit) && limit >= min ? limit : fallback;
}

const getMaxConcurrent = () => getLimit(env.PINPOINT_MAX_CONCURRENT, 1, 2);
const getMaxQueue = () => getLimit(env.PINPOINT_MAX_QUEUE, 0, 10);

export function isQueueFull(): boolean {
	return running >= getMaxConcurrent() && waiting.length >= getMaxQueue();
}

export function getGenerationState(uid: string): Generation['status'] | null {
	return generations.get(uid)?.status ?? null;
}

/**
 * Do the work when there is a free place. A visitor can have only one generation at a
 * time. The result is false if the queue is full.
 * `isCurrent` becomes false if the visitor stops the generation.
 */
export function startGeneration(uid: string, work: Generation['work']): boolean {
	removeExpired();
	if (getGenerationState(uid) === 'generating') return true;
	if (isQueueFull()) return false;
	const generation: Generation = { uid, status: 'generating', failedAt: 0, work };
	generations.set(uid, generation);
	waiting.push(generation);
	runNext();
	return true;
}

/** Forget the generation of a visitor. A generation that waits then does not start. */
export function stopGeneration(uid: string): void {
	const index = waiting.findIndex((generation) => generation.uid === uid);
	if (index !== -1) waiting.splice(index, 1);
	generations.delete(uid);
}

function runNext(): void {
	while (running < getMaxConcurrent() && waiting.length > 0) {
		running += 1;
		void run(waiting.shift()!);
	}
}

async function run(generation: Generation): Promise<void> {
	const { uid, work } = generation;
	const isCurrent = () => generations.get(uid) === generation;
	try {
		await work(isCurrent);
		if (isCurrent()) generations.delete(uid);
	} catch {
		generation.status = 'failed';
		generation.failedAt = Date.now();
	} finally {
		running -= 1;
		runNext();
	}
}

/** The timeout of the AI requests ends each generation, so only the failures stay. */
function removeExpired(): void {
	const expiry = Date.now() - FAILURE_LIFETIME_MS;
	for (const [uid, { status, failedAt }] of generations) {
		if (status === 'failed' && failedAt < expiry) generations.delete(uid);
	}
}
