import type { Org, RequestOptions, UpdateOrg } from '../types.js';
import { BaseResource } from './base.js';

const BASE_PATH = '/api/v1/orgs';

/** The business itself: today, its name. */
export class OrgsResource extends BaseResource {
	/**
	 * Name the business: the name buyers see. Owner or admin only.
	 *
	 * The route names the business in its path, so the client must know which one: a session
	 * client created with `orgId`, or one acting for a managed `business`. An API key acting as
	 * itself is not told its business id; name the business in the dashboard instead.
	 */
	async update(body: UpdateOrg, req?: RequestOptions): Promise<Org> {
		const id = this.actingBusinessId(req);
		if (!id) {
			throw new Error(
				'orgs.update() needs the business id: create the client with orgId, or act for a business.',
			);
		}
		return this.patchJson<Org>(`${BASE_PATH}/${id}`, body, req);
	}
}
