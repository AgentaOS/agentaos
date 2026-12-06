import type { IdentityCheck, IdentityCheckStart, RequestOptions } from '../types.js';
import { BaseResource } from './base.js';

const BASE_PATH = '/api/v1/gateway/identity';

/** The ID check is a live-money fact: the server answers "not started" to a session that does
 *  not say live, and refuses to open a check for it. */
const LIVE = { environment: 'live' } as const;

/**
 * The seller's own ID check. Only a person completes it, so these calls are a signed-in
 * person's: the server refuses `start()` to an API key (`serverCode: 'client_must_verify'`).
 * A platform sends its client the link from `businesses.createVerificationLink()` instead.
 */
export class IdentityResource extends BaseResource {
	/**
	 * Open the ID check, or get back the one already open: calling twice opens one check.
	 * `url` is the hosted check for the person to open. The server opens a new check only once
	 * what is sold is filed (`serverCode: 'product_first'`).
	 */
	async start(req?: RequestOptions): Promise<IdentityCheckStart> {
		return this.postJson<IdentityCheckStart>(`${BASE_PATH}/start`, {}, { ...req, ...LIVE });
	}

	/** Where the check stands. While a check is open this asks its partner for the result, so a
	 *  check the person just finished reads as finished. */
	async get(req?: RequestOptions): Promise<IdentityCheck> {
		return this.getJson<IdentityCheck>(BASE_PATH, undefined, { ...req, ...LIVE });
	}
}
