import type { CreatePaymentLinkParams, PaymentLink } from '@agentaos/pay';
import { z } from 'zod';
import { httpsUrl, issuesText, oneOf, pageLimit, positiveAmount } from './schema.js';
import { type OperationGroup, operation } from './types.js';
import { cadence, count, lines, money, moreLine } from './words.js';

/**
 * A product is a payment link: a priced, reusable, shareable checkout. One-time
 * or a subscription plan. `pay checkout` makes a single session; this makes
 * the thing the dashboard's Products grid shows, and it is what go-live counts
 * as the merchant's first product.
 */

const TRIAL_MESSAGE = '--trial-days must be a whole number of days, 1 to 730.';
const INTERVAL_COUNT_MESSAGE = '--interval-count must be a whole number from 1.';

const createInput = z.object({
	name: z.string().min(1).describe('Product name buyers see'),
	amount: positiveAmount.describe('Price (e.g. 49.00)'),
	currency: z.string().optional().describe('Currency code (e.g. EUR, USD)'),
	description: z.string().optional().describe('Description shown on the checkout page'),
	subscription: z.boolean().optional().describe('Recurring plan instead of a one-time product'),
	interval: oneOf(['week', 'month', 'year'], '--interval')
		.optional()
		.describe('Billing cadence for a plan: week, month or year'),
	intervalCount: z.coerce
		.number({ invalid_type_error: INTERVAL_COUNT_MESSAGE })
		.int(INTERVAL_COUNT_MESSAGE)
		.min(1, INTERVAL_COUNT_MESSAGE)
		.optional()
		.describe(
			'How many weeks, months or years between charges (default 1): 3 with interval month bills every 3 months. At most one year',
		),
	trialDays: z.coerce
		.number({ invalid_type_error: TRIAL_MESSAGE })
		.int(TRIAL_MESSAGE)
		.min(1, TRIAL_MESSAGE)
		.max(730, TRIAL_MESSAGE)
		.optional()
		.describe('Trial length for a plan, in days'),
	trialAmount: positiveAmount
		.optional()
		.describe('Price of the whole trial (e.g. 9.00). Leave it out and the trial is free'),
	successUrl: httpsUrl('--success-url')
		.optional()
		.describe('https URL buyers return to after paying (we append ?sessionId=…)'),
	cancelUrl: httpsUrl('--cancel-url')
		.optional()
		.describe('https URL buyers return to if they back out'),
});

type CreateInput = z.infer<typeof createInput>;

/** Flags → API params, or the one sentence that explains why they cannot be. */
export function buildCreateParams(
	flags: unknown,
): { ok: true; params: CreatePaymentLinkParams } | { ok: false; error: string } {
	const parsed = createInput.safeParse(flags);
	if (!parsed.success) return { ok: false, error: issuesText(parsed.error) };
	const planError = planRuleBroken(parsed.data);
	if (planError) return { ok: false, error: planError };
	return { ok: true, params: toParams(parsed.data) };
}

/** The rules that span two flags; zod checks one field at a time. */
function planRuleBroken(input: CreateInput): string | null {
	if (!input.subscription) {
		return input.interval || input.intervalCount !== undefined || hasTrial(input)
			? '--interval, --interval-count, --trial-days and --trial-amount need --subscription.'
			: null;
	}
	if (!input.interval) return '--subscription needs --interval week, month or year.';
	// A price for a trial nobody gets is a price that is never charged; the API says the
	// same, and a founder should hear it before the round-trip.
	return input.trialAmount !== undefined && input.trialDays === undefined
		? '--trial-amount needs --trial-days: a trial price needs a trial to price.'
		: null;
}

function hasTrial(input: CreateInput): boolean {
	return input.trialDays !== undefined || input.trialAmount !== undefined;
}

function toParams(input: CreateInput): CreatePaymentLinkParams {
	const params: CreatePaymentLinkParams = {
		name: input.name,
		amount: input.amount,
		currency: input.currency,
		description: input.description,
		successUrl: input.successUrl,
		cancelUrl: input.cancelUrl,
	};
	if (input.subscription) {
		params.type = 'subscription';
		params.billingInterval = input.interval;
		// Left out for every one unit, which is what the API takes a missing count to mean.
		if ((input.intervalCount ?? 1) > 1) params.billingIntervalCount = input.intervalCount;
		if (input.trialDays !== undefined) params.trialPeriodDays = input.trialDays;
		if (input.trialAmount !== undefined) params.trialAmount = input.trialAmount;
	}
	return params;
}

export interface ProductView {
	id: string;
	name: string | null;
	type: PaymentLink['type'];
	billingInterval: PaymentLink['billingInterval'];
	/** Units between charges: "every 3 months" is month and 3. 1 for a one-time product. */
	billingIntervalCount: number;
	amount: number;
	currency: string;
	status: PaymentLink['status'];
	checkoutUrl: string;
	successUrl: string | null;
	cancelUrl: string | null;
	trialPeriodDays: number | null;
	trialAmount: number | null;
}

function productView(link: PaymentLink): ProductView {
	return {
		id: link.id,
		name: link.name,
		type: link.type,
		billingInterval: link.billingInterval,
		billingIntervalCount: link.billingIntervalCount ?? 1,
		amount: link.amount,
		currency: link.currency,
		status: link.status,
		checkoutUrl: link.checkoutUrl,
		successUrl: link.successUrl,
		cancelUrl: link.cancelUrl,
		trialPeriodDays: link.trialPeriodDays ?? null,
		trialAmount: link.trialAmount ?? null,
	};
}

/** `€29.00/month` or `€49.00 every 3 months` for a plan, `€49.00` for a one-time product. */
function price(product: ProductView): string {
	const period = cadence(product.billingInterval, product.billingIntervalCount);
	return `${money(product.amount, product.currency)}${period}`;
}

/** What a new subscriber pays before the first full cycle, when there is a trial. */
function trialLine(product: ProductView): string | null {
	const days = product.trialPeriodDays;
	if (days === null) return null;
	const trial =
		product.trialAmount === null
			? `${count(days, 'day')} free`
			: `${count(days, 'day')} for ${money(product.trialAmount, product.currency)}`;
	return `New subscribers get ${trial}, then it renews at ${price(product)}.`;
}

export const productsCreate = operation({
	name: 'products.create',
	guidance:
		'Creates something buyers can pay for: a one-time product, or a subscription plan with an interval. Returns the product id and its buyer link, which can be shared as is. Use the id with agenta_pay_checkout or as a plan for agenta_subscriptions_change_plan.',
	title: 'Create product',
	effect: 'write',
	description: 'Create a product (one-time) or a subscription plan',
	input: createInput,
	async run(sdk, input): Promise<ProductView> {
		const built = buildCreateParams(input);
		if (!built.ok) throw new Error(built.error);
		return productView(await sdk.paymentLinks.create(built.params));
	},
	describe(product) {
		const kind = product.type === 'subscription' ? 'plan' : 'product';
		return lines(
			`Created the ${kind} "${product.name}" at ${price(product)}.`,
			trialLine(product),
			`Buyers pay at ${product.checkoutUrl}; share it anywhere, it works for every sale.`,
			`Its id is ${product.id} (the linkId for checkouts and plan changes).`,
		);
	},
});

export const productsList = operation({
	name: 'products.list',
	guidance:
		"Returns the merchant's products and subscription plans with their ids, prices, currencies and buyer links, up to limit (1 to 100). Changes nothing.",
	title: 'List products',
	effect: 'read',
	description: 'List products and plans',
	input: z.object({ limit: pageLimit }),
	async run(sdk, input) {
		const page = await sdk.paymentLinks.list({ limit: input.limit });
		return { total: page.total, hasMore: page.hasMore, items: page.items.map(productView) };
	},
	describe(page) {
		if (!page.items.length) return 'No products yet. Create one with products create.';
		return lines(
			`${count(page.total, 'product')}:`,
			...page.items.map(
				(product) =>
					`  - ${product.name ?? '(unnamed)'} — ${price(product)} — ${product.status} — ${product.id}`,
			),
			moreLine(page.items.length, page.total, page.hasMore),
		);
	},
});

export const PRODUCTS: OperationGroup = {
	name: 'products',
	description: 'Products and subscription plans (reusable payment links)',
	operations: [productsCreate, productsList],
};
