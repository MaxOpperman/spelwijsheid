import { json, type RequestHandler } from '@sveltejs/kit';
import { getEffectivePreferences } from '$lib/server/preferences';
import { getChosenTheme } from '$lib/server/visitor';

/** The state of a visitor who has no user in the database. */
const NEW_VISITOR = {
	known: false,
	darkMode: null,
	locale: null,
	timezone: null,
	reducedMotion: false,
	highContrast: false,
	soundEnabled: true,
	onboardingCompleted: false,
	consentDecided: false,
	consentFunctional: false,
	consentAnalytics: false
};

/**
 * Get the current preferences and the consent state for the client. A prerendered
 * page has no such data. This route does not create a user.
 */
export const GET: RequestHandler = async ({ locals, cookies }) => {
	const u = locals.user;
	if (!u) return json(NEW_VISITOR);
	// Merge in shared preferences from a strong cross-device match, if any.
	const prefs = await getEffectivePreferences(u);
	return json({
		known: true,
		darkMode: getChosenTheme(prefs.darkMode, cookies),
		locale: prefs.locale,
		timezone: u.timezone,
		reducedMotion: prefs.reducedMotion,
		highContrast: prefs.highContrast,
		soundEnabled: prefs.soundEnabled,
		onboardingCompleted: u.onboardingCompleted,
		consentDecided: u.consentUpdatedAt != null,
		consentFunctional: u.consentFunctional,
		consentAnalytics: u.consentAnalytics
	});
};
