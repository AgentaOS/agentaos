import { randomUUID } from 'node:crypto';
import type {
	ChangePlanResult,
	Credit,
	CreditList,
	PlanChangePreview,
	Subscription,
} from '@agentaos/pay';
import { z } from 'zod';
import { minorUnits, pageLimit, positiveAmount } from './schema.js';
import { type OperationGroup, operation } from './types.js';
import { cadence, count, day, lines, moneyMinor, moreLine, plainMinor } from './words.js';

/**
 * Recurring subscribers. Subscriptions are CREATED by buyers paying for a plan
 * on the hosted checkout; this is the merchant-side management surface.
 */

function planPrice(s: Subscription): string {
	const period = cadence(s.billingInterval, s.billingIntervalCount ?? 1);
	return `${moneyMinor(s.unitAmountMinor, s.currency)}${period}`;
}

export const subscriptionsList = operation({
	name: 'subscriptions.list',
	guidance:
		"Returns the merchant's subscriptions with their id, plan, status and subscriber; pass code to see only subscribers who used that discount code. Changes nothing. Use an id with agenta_subscriptions_cancel, agenta_subscriptions_change_plan or agenta_subscriptions_credit.",
	title: 'List subscriptions',
	effect: 'read',
	description: 'List subscriptions',
	input: z.object({
		limit: pageLimit,
		code: z.string().optional().describe('Only subscribers who typed this discount code'),
	}),
	async run(sdk, input) {
		const page = await sdk.subscriptions.list({ limit: input.limit, discountCode: input.code });
		return { total: page.total, hasMore: page.hasMore, items: page.items };
	},
	describe(page) {
		if (!page.items.length) return 'No subscriptions yet. A buyer paying for a plan creates one.';
		return lines(
			`${count(page.total, 'subscription')}:`,
			...page.items.map(
				(s) =>
					`  - ${s.status} — ${planPrice(s)} — ${s.customerEmail ?? s.customerName ?? 'unknown buyer'}${s.planName ? ` on ${s.planName}` : ''}${codeNote(s)} — ${s.id}`,
			),
			moreLine(page.items.length, page.total, page.hasMore),
		);
	},
});

/** ` via LAUNCH20` when the subscriber typed a code, nothing when they did not. */
function codeNote(s: Subscription): string {
	return s.discount ? ` via ${s.discount.code}` : '';
}

export const subscriptionsCredit = operation({
	name: 'subscriptions.credit',
	guidance:
		"Adds credit to one subscription, in the plan's currency; it is taken off the subscriber's next invoices. The reason is stored for the merchant only. Returns the credit given.",
	title: 'Credit subscription',
	effect: 'write',
	description: 'Put credit on a subscriber’s account, taken off their next invoice',
	input: z.object({
		id: z.string().min(1).describe('The subscription id'),
		amount: positiveAmount.describe('Credit to give (e.g. 5.00), in the plan’s currency'),
		reason: z.string().min(1).describe('Why you are giving it — for you, not the subscriber'),
	}),
	positional: 'id',
	async run(sdk, input): Promise<CreditGiven> {
		// One key per invocation. Running the command twice is two deliberate credits;
		// a network retry inside this one call is not, and the key is what tells them
		// apart. It is reported so a caller who must retry can send the same one.
		const idempotencyKey = randomUUID();
		const credit = await sdk.subscriptions.credit(input.id, {
			amountMinor: minorUnits(input.amount),
			reason: input.reason,
			idempotencyKey,
		});
		return { ...credit, idempotencyKey };
	},
	describe(credit) {
		return lines(
			`${moneyMinor(credit.amountMinor, credit.currency)} credited.`,
			`It comes off their next invoice on ${day(credit.nextInvoiceAt)}, leaving ${moneyMinor(credit.nextInvoiceDueAfterCreditMinor, credit.currency)} to pay.`,
			`They now hold ${moneyMinor(credit.creditBalanceMinor, credit.currency)} in unspent credit with you.`,
		);
	},
});

type CreditGiven = Credit & { idempotencyKey: string };

export const subscriptionsCredits = operation({
	name: 'subscriptions.credits',
	guidance:
		'Returns the credits given on one subscription and how much is still unspent. Changes nothing.',
	title: 'List subscription credits',
	effect: 'read',
	description: 'Credits given on a subscription, and what is still unspent',
	input: z.object({ id: z.string().min(1).describe('The subscription id') }),
	positional: 'id',
	async run(sdk, input): Promise<CreditList> {
		return sdk.subscriptions.credits(input.id);
	},
	// The history reports amounts without naming a currency, so these print as plain
	// figures: they are in the plan's own currency, and saying which one would be us
	// guessing rather than the server telling.
	describe(page) {
		if (!page.items.length) {
			return 'No credit given on this subscription yet. Give some with subscriptions credit.';
		}
		return lines(
			`${count(page.items.length, 'credit')} given, in the plan’s currency:`,
			...page.items.map(
				(entry) =>
					`  - ${plainMinor(entry.amountMinor)} — ${entry.reason} — ${day(entry.createdAt)}`,
			),
			`${plainMinor(page.balanceMinor)} is still unspent, across every subscription this buyer has with you.`,
		);
	},
});

export const subscriptionsCancel = operation({
	name: 'subscriptions.cancel',
	guidance:
		'Cancels one subscription. By default it stays active until the end of the paid period; set immediately to end it now. Ask the merchant before calling this.',
	title: 'Cancel subscription',
	effect: 'destructive',
	description: 'Cancel a subscription (at period end by default)',
	input: z.object({
		id: z.string().min(1).describe('The subscription id'),
		now: z
			.boolean()
			.optional()
			.describe('Cancel immediately instead of at the end of the current period'),
	}),
	positional: 'id',
	async run(sdk, input) {
		const result = await sdk.subscriptions.cancel(input.id, { atPeriodEnd: !input.now });
		return {
			status: result.status,
			cancelAtPeriodEnd: result.cancelAtPeriodEnd,
			effectiveCancelDate: result.effectiveCancelDate,
			currentPeriodEnd: result.currentPeriodEnd,
		};
	},
	describe(result) {
		if (result.cancelAtPeriodEnd) {
			const until = result.effectiveCancelDate ?? result.currentPeriodEnd;
			return lines(
				'Cancellation scheduled. The subscriber keeps what they paid for; no refund.',
				until ? `Access ends ${day(until)}, and nothing is charged after that.` : null,
			);
		}
		return 'Cancelled now. No further charges; nothing is refunded.';
	},
});

/**
 * Two API calls behind one operation: the quote, then the apply with the
 * quote's prorationDate echoed back so a charge on the saved card is what was shown.
 * `dryRun` stops after the quote.
 */
export const subscriptionsChangePlan = operation({
	name: 'subscriptions.changePlan',
	guidance:
		'Moves one subscription to another plan with the same currency and billing period (a weekly plan to a weekly plan, never weekly to monthly): a downgrade applies at period end; for an upgrade the answer has a paymentUrl: give it to the user to send to the subscriber, the plan changes when the subscriber pays there. If the account may charge saved cards, the upgrade is charged now (prorated) instead. Set dryRun to get the price quote without changing anything.',
	title: 'Change subscription plan',
	effect: 'write',
	description: 'Move a subscription to another plan (upgrade: a link the subscriber pays on)',
	input: z.object({
		id: z.string().min(1).describe('The subscription id'),
		to: z
			.string()
			.min(1)
			.describe('Target plan: the product id (same currency and billing period)'),
		dryRun: z.boolean().optional().describe('Show the quote only; apply nothing'),
	}),
	positional: 'id',
	async run(sdk, input): Promise<PlanChangeView> {
		const quote = await sdk.subscriptions.previewPlanChange(input.id, input.to);
		if (input.dryRun) return { applied: false, ...quote };
		const result = await sdk.subscriptions.changePlan(input.id, {
			targetLinkId: input.to,
			prorationDate: quote.prorationDate,
		});
		return { ...result, quote };
	},
	describe(view) {
		if (!('quote' in view)) return lines('Quote only; nothing was changed.', quoteLines(view));
		return lines(resultLine(view), quoteLines(view.quote));
	},
});

type PlanChangeView =
	| ({ applied: false } & PlanChangePreview)
	| (ChangePlanResult & { quote: PlanChangePreview });

function quoteLines(quote: PlanChangePreview): string {
	const next = `${moneyMinor(quote.nextInvoiceMinor, quote.currency)} (VAT ${moneyMinor(quote.nextInvoiceVatMinor, quote.currency)})`;
	switch (quote.direction) {
		case 'upgrade':
			return lines(
				`Upgrade: ${moneyMinor(quote.dueTodayMinor, quote.currency)} due today (VAT ${moneyMinor(quote.dueTodayVatMinor, quote.currency)})${quote.requiresBuyerConfirmation ? '. The subscriber pays it on their own page.' : ', charged to the saved card.'}`,
				`Next renewal ${day(quote.nextInvoiceAt)} at ${next}.`,
			);
		case 'downgrade':
			return lines(
				`Downgrade: nothing due today; the new plan starts ${day(quote.effectiveAt)}.`,
				`First renewal on it ${day(quote.nextInvoiceAt)} at ${next}.`,
			);
		default:
			return `Revert: the scheduled downgrade is dropped and the current plan stays; nothing is charged. Next renewal ${day(quote.nextInvoiceAt)} at ${next}.`;
	}
}

function resultLine(result: ChangePlanResult): string {
	const amount = moneyMinor(result.unitAmountMinor, result.currency);
	switch (result.direction) {
		case 'upgrade':
			if (result.applied) return `Upgraded. The plan now renews at ${amount} per cycle.`;
			return lines(
				'Nothing is charged yet. Send this link to the subscriber; the plan changes when they pay:',
				result.paymentUrl,
				`It works until ${day(result.expiresAt)}.`,
			);
		case 'downgrade':
			return `Downgrade scheduled for ${day(result.effectiveAt)}; from then it renews at ${amount} per cycle.`;
		default:
			return `The scheduled downgrade was cancelled; the plan stays at ${amount} per cycle.`;
	}
}

export const SUBSCRIPTIONS: OperationGroup = {
	name: 'subscriptions',
	description: 'Subscription management (list, cancel, change-plan, credit)',
	operations: [
		subscriptionsChangePlan,
		subscriptionsList,
		subscriptionsCancel,
		subscriptionsCredit,
		subscriptionsCredits,
	],
};
