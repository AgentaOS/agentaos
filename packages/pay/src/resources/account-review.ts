import { NotFoundError } from '../errors.js';
import type {
	AccountReview,
	AccountReviewDetails,
	AuditRequested,
	RequestAudit,
	RequestOptions,
	SaveEntity,
	SubmitAccountReview,
	SubmitVerification,
} from '../types.js';
import { BaseResource } from './base.js';

const BASE_PATH = '/api/v1/gateway/account-review';

/** Every account-review endpoint wraps the row the same way; only GET can
 *  carry null (nothing on file yet). */
interface ReviewEnvelope<T extends AccountReview | null = AccountReview> {
	review: T;
}

/**
 * Business verification and the free Revenue & Pricing Audit — the two
 * onboarding steps a merchant takes before accepting live payments. Reviews
 * are live-only: the server ignores the key's environment here.
 */
export class AccountReviewResource extends BaseResource {
	/** The verification on file, or null when the merchant has never asked for
	 *  an audit nor submitted anything. */
	async get(req?: RequestOptions): Promise<AccountReview | null> {
		try {
			const { review } = await this.getJson<ReviewEnvelope<AccountReview | null>>(
				BASE_PATH,
				undefined,
				req,
			);
			return review;
		} catch (error) {
			if (error instanceof NotFoundError) return null;
			throw error;
		}
	}

	/** The verification on file with what goes with it: the business's badge for its website,
	 *  and the account's country. `review` is null when nothing is on file yet. */
	async details(req?: RequestOptions): Promise<AccountReviewDetails> {
		return this.getJson<AccountReviewDetails>(BASE_PATH, undefined, req);
	}

	/** Save who gets paid: the person in their own name, or their company. Files nothing. The ID
	 *  check that follows is a person's or a company's by this choice, so it is saved first. */
	async saveEntity(body: SaveEntity, req?: RequestOptions): Promise<AccountReview> {
		const { review } = await this.postJson<ReviewEnvelope>(`${BASE_PATH}/entity`, body, req);
		return review;
	}

	/** File what is sold and the four statements. The server refuses it until one test payment
	 *  exists (`serverCode: 'test_payment_first'`), on a verified business, during a hold and
	 *  during a waiting period. The ID check (`identity.start()`) opens once this is filed. */
	async submitVerification(body: SubmitVerification, req?: RequestOptions): Promise<AccountReview> {
		const { review } = await this.postJson<ReviewEnvelope>(`${BASE_PATH}/verify`, body, req);
		return review;
	}

	/**
	 * Submit business details through the older route, with a typed legal name and address.
	 *
	 * @deprecated Use `saveEntity()`, `submitVerification()` and `identity.start()`: the legal
	 * name and the address then come from the ID check.
	 */
	async submit(body: SubmitAccountReview, req?: RequestOptions): Promise<AccountReview> {
		const { review } = await this.postJson<ReviewEnvelope>(BASE_PATH, body, req);
		return review;
	}

	/** Send the details already on file back for review after making the
	 *  changes ops asked for. No body: nothing is retyped. */
	async resubmit(req?: RequestOptions): Promise<AccountReview> {
		const { review } = await this.postJson<ReviewEnvelope>(`${BASE_PATH}/resubmit`, {}, req);
		return review;
	}

	/** Ask for the free audit. Gates nothing and never marks the account as
	 *  submitted; asking twice updates the product details but keeps the
	 *  original `requestedAt`. */
	async requestAudit(body: RequestAudit, req?: RequestOptions): Promise<AuditRequested> {
		const { review } = await this.postJson<ReviewEnvelope>(`${BASE_PATH}/audit`, body, req);
		return review;
	}
}
