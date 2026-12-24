import { base } from '$app/paths';

/**
 * Delete all data of the visitor on the server and in this browser. The server
 * also deletes the cookies. The result is false if the server deleted nothing.
 */
export async function deleteAllData(): Promise<boolean> {
	try {
		const response = await fetch(`${base}/api/user`, { method: 'DELETE' });
		if (!response.ok) return false;
	} catch {
		return false;
	}
	localStorage.removeItem('locale');
	return true;
}
