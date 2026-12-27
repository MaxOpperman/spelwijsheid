/** One rule from a `.dockerignore` file. */
interface Rule {
	regex: RegExp;
	exclude: boolean;
}

/** Converts a pattern to a regular expression that also matches the content of a directory. */
function toRegex(pattern: string): RegExp {
	const source = pattern
		.split(/(\*\*\/|\*|\?)/)
		.map((part) => {
			if (part === '**/') return '(?:.*/)?';
			if (part === '*') return '[^/]*';
			if (part === '?') return '[^/]';
			return part.replace(/[.+^${}()|[\]\\]/g, '\\$&');
		})
		.join('');
	return new RegExp(`^${source}(?:/.*)?$`);
}

/**
 * Returns a function that tells if Docker sends a path to the build.
 * It supports comments, `!`, `*`, `?`, and `**` before a slash. The last rule that matches applies.
 */
export function parseDockerignore(content: string): (path: string) => boolean {
	const rules: Rule[] = content
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line !== '' && !line.startsWith('#'))
		.map((line) => ({
			regex: toRegex(line.replace(/^!/, '').replace(/^\/|\/$/g, '')),
			exclude: !line.startsWith('!')
		}));
	return (path) => !rules.findLast((rule) => rule.regex.test(path))?.exclude;
}
