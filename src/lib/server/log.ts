/**
 * Describe an error for the log. The messages of the database, the network, and the
 * parsers can contain request data, session values, or IP addresses. Thus, the text
 * contains a message only if the code of the app made it: an `Error` without a code.
 * For other errors, it contains the type, the code, and the SQL text without values.
 */
export function describeError(error: unknown): string {
	if (!(error instanceof Error)) return `A value of the type ${typeof error}`;

	const { code, query } = error as { code?: unknown; query?: unknown };
	const parts = [error.name];
	if (typeof query === 'string') parts.push(`query=${query}`);
	else if (typeof code === 'string') parts.push(`code=${code}`);
	else if (error.constructor === Error) parts.push(error.message);
	if (error.cause) parts.push(`cause=(${describeError(error.cause)})`);
	return parts.join(' ');
}

/** Get the positions in the code from the stack. Its first lines contain the message. */
export function getStackFrames(error: unknown): string {
	const stack = (error instanceof Error && error.stack) || '';
	return stack
		.split('\n')
		.filter((line) => /^\s+at /.test(line))
		.join('\n');
}
