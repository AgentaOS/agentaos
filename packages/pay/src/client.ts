import { AccountReviewResource } from './resources/account-review.js';
import { BankAccountsResource } from './resources/bank-accounts.js';
import { BusinessesResource } from './resources/businesses.js';
import { CheckoutsResource } from './resources/checkouts.js';
import { CustomersResource } from './resources/customers.js';
import { DiscountCodesResource } from './resources/discount-codes.js';
import { GoLiveResource } from './resources/go-live.js';
import { IdentityResource } from './resources/identity.js';
import { InvoicesResource } from './resources/invoices.js';
import { OrgsResource } from './resources/orgs.js';
import { PaymentLinksResource } from './resources/payment-links.js';
import { ShieldResource } from './resources/shield.js';
import { SubscriptionsResource } from './resources/subscriptions.js';
import { TransactionsResource } from './resources/transactions.js';
import { WebhooksResource } from './resources/webhooks.js';
import type { AgentaOSOptions } from './types.js';

const DEFAULT_BASE_URL = 'https://api.agentaos.ai';
const DEFAULT_TIMEOUT = 30_000;
const DEFAULT_MAX_RETRIES = 2;

export class AgentaOS {
	readonly checkouts: CheckoutsResource;
	readonly paymentLinks: PaymentLinksResource;
	readonly transactions: TransactionsResource;
	readonly invoices: InvoicesResource;
	readonly subscriptions: SubscriptionsResource;
	readonly customers: CustomersResource;
	readonly discountCodes: DiscountCodesResource;
	readonly goLive: GoLiveResource;
	readonly accountReview: AccountReviewResource;
	/** The seller's own ID check. A signed-in person's calls: the server refuses a key. */
	readonly identity: IdentityResource;
	/** The business itself: its name. */
	readonly orgs: OrgsResource;
	/**
	 * How this client signs in: with an API key, or with a person's session token (`jwt`, from
	 * `agenta login`). Some steps are a person's only, such as opening an ID check.
	 */
	readonly authMode: 'api-key' | 'jwt';
	/** The managed business this client acts for (`options.business`), or undefined when it
	 *  acts as itself. */
	readonly business?: string;
	readonly businesses: BusinessesResource;
	/** Where payouts go: the bank accounts of a business, or of the businesses you manage. */
	readonly bankAccounts: BankAccountsResource;
	/** What a buyer did with a purchase, for the answer to a dispute. */
	readonly shield: ShieldResource;
	readonly webhooks: WebhooksResource;

	constructor(apiKey: string, options?: AgentaOSOptions) {
		// SECURITY: Prevent browser use — API key must never be in client-side code
		if (typeof globalThis.window !== 'undefined' && typeof globalThis.document !== 'undefined') {
			throw new Error(
				'@agentaos/pay is a server-side SDK. Do not use it in browser code.\n' +
					'Your API key grants full access to your payment data.\n' +
					'Use this SDK in Node.js backends only.',
			);
		}

		// Detect auth mode: API key (sk_live_/sk_test_) or JWT (Bearer token from CLI)
		const isApiKey = apiKey.startsWith('sk_live_') || apiKey.startsWith('sk_test_');
		const isJwt = !isApiKey && apiKey.includes('.') && apiKey.split('.').length === 3;

		if (!isApiKey && !isJwt) {
			throw new Error(
				'Invalid API key format. Must start with sk_live_ or sk_test_.\n' +
					'Get your key at: https://app.agentaos.ai → Settings → API Keys',
			);
		}

		const baseUrl = options?.baseUrl ?? DEFAULT_BASE_URL;
		const resourceOptions = {
			timeout: options?.timeout ?? DEFAULT_TIMEOUT,
			maxRetries: options?.maxRetries ?? DEFAULT_MAX_RETRIES,
			debug: options?.debug ?? false,
			logger: options?.logger as ((level: string, message: string) => void) | undefined,
			authMode: isApiKey ? ('api-key' as const) : ('jwt' as const),
			// A key is bound to one org server-side; only a session user can be in
			// several, so only a session ever carries the choice.
			orgId: isApiKey ? undefined : options?.orgId,
			business: options?.business,
		};

		this.checkouts = new CheckoutsResource(baseUrl, apiKey, resourceOptions);
		this.paymentLinks = new PaymentLinksResource(baseUrl, apiKey, resourceOptions);
		this.transactions = new TransactionsResource(baseUrl, apiKey, resourceOptions);
		this.invoices = new InvoicesResource(baseUrl, apiKey, resourceOptions);
		this.subscriptions = new SubscriptionsResource(baseUrl, apiKey, resourceOptions);
		this.customers = new CustomersResource(baseUrl, apiKey, resourceOptions);
		this.discountCodes = new DiscountCodesResource(baseUrl, apiKey, resourceOptions);
		this.goLive = new GoLiveResource(baseUrl, apiKey, resourceOptions);
		this.accountReview = new AccountReviewResource(baseUrl, apiKey, resourceOptions);
		this.identity = new IdentityResource(baseUrl, apiKey, resourceOptions);
		this.orgs = new OrgsResource(baseUrl, apiKey, resourceOptions);
		this.authMode = resourceOptions.authMode;
		this.business = resourceOptions.business;
		this.businesses = new BusinessesResource(baseUrl, apiKey, resourceOptions);
		this.bankAccounts = new BankAccountsResource(baseUrl, apiKey, resourceOptions);
		this.shield = new ShieldResource(baseUrl, apiKey, resourceOptions);
		this.webhooks = new WebhooksResource();
	}
}
