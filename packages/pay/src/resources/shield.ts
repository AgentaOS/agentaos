import type { CaptureShieldParams, RequestOptions, ShieldRecorded } from '../types.js';
import { BaseResource } from './base.js';

/** What a buyer did with a purchase. It goes to their bank if they dispute the payment. */
export class ShieldResource extends BaseResource {
	/**
	 * Report it at the moment it happens: the time of the record is the time the call arrives.
	 * The same event with the same `item` and the same `properties` is kept once a day, so you
	 * can call this every time.
	 */
	async capture(params: CaptureShieldParams, req?: RequestOptions): Promise<ShieldRecorded> {
		return this.postJson<ShieldRecorded>('/api/v1/gateway/shield', params, req);
	}
}
