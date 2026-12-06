import type {
	AccountReview,
	AccountReviewDetails,
	GoLiveAsk,
	GoLiveReadiness,
	GoLiveThing,
	VerifyStepKind,
} from '@agentaos/pay';

/**
 * What the server answers, state by state, for the operation tests. The sentences are the
 * server's own (gateway/domain/go-live-things.ts, go-live-verify-row.ts,
 * client-core/src/shared/verify-next-step.ts): a test that prints one proves the CLI passed it
 * through, not that it wrote it.
 */

const STEP_BUTTONS: Record<VerifyStepKind, { label: string | null; action: Action }> = {
	start: { label: 'Start', action: 'open_form' },
	id_check: { label: 'Continue', action: 'open_id_check' },
	answer_asks: { label: 'See changes', action: 'open_asks' },
	resubmit: { label: 'Resubmit', action: 'open_form' },
	wait_check: { label: 'Checking', action: null },
	wait_review: { label: 'In review', action: null },
	wait_cooldown: { label: null, action: null },
	on_hold: { label: 'On hold', action: null },
	done: { label: null, action: null },
};

type Action = GoLiveReadiness['verify']['next']['action'];

/** The step as the server sends it to someone who may act. */
export function step(kind: VerifyStepKind): GoLiveReadiness['verify']['next'] {
	return { kind, ...STEP_BUTTONS[kind] };
}

/** The buttons only an owner or admin may press: filing, and the ID check. */
const OWNER_ONLY: ReadonlySet<Action> = new Set(['open_form', 'open_id_check']);

/** The same step for a viewer who may not act. The kind always stands. Where the button is an
 *  owner's, it says who can press it; reading our asks stays anyone's, so that button stands. */
export function stepForMember(kind: VerifyStepKind): GoLiveReadiness['verify']['next'] {
	const asSent = step(kind);
	return OWNER_ONLY.has(asSent.action)
		? { kind, label: 'Ask an owner or admin', action: null }
		: asSent;
}

export function ask(over: Partial<GoLiveAsk> = {}): GoLiveAsk {
	return {
		id: 'ask_1',
		text: 'Add a refund policy to your page.',
		askedOn: '5 December 2026',
		place: 'site',
		...over,
	};
}

export const BADGE_ASK: GoLiveAsk = {
	id: 'website_badge',
	text: 'We have not found our badge on acme.example. We can approve you once it is there.',
	askedOn: '6 December 2026',
	place: 'site',
};

const TEST_PAYMENT_TODO: GoLiveThing = {
	key: 'test_payment',
	title: 'Test payment',
	state: 'todo',
	line: 'See a payment go through before real ones do. About 2 minutes.',
	asks: [],
};

const TEST_PAYMENT_DONE: GoLiveThing = { ...TEST_PAYMENT_TODO, state: 'done', line: 'Done.' };

const PRODUCT_TODO: GoLiveThing = {
	key: 'product',
	title: 'What you sell',
	state: 'todo',
	line: 'Your website and what you sell, with our badge on it.',
	asks: [],
};

const PRODUCT_DONE: GoLiveThing = {
	...PRODUCT_TODO,
	state: 'done',
	line: 'On file: acme.example.',
};

const ID_CHECK_WAITING: GoLiveThing = {
	key: 'id_check',
	title: 'ID check',
	state: 'waiting',
	line: 'Your ID and a selfie. About 3 minutes, right after step 2.',
	asks: [],
};

const ID_CHECK_TODO: GoLiveThing = {
	...ID_CHECK_WAITING,
	state: 'todo',
	line: 'Who gets paid, then your ID. About 3 minutes.',
};

const ID_CHECK_DONE: GoLiveThing = {
	...ID_CHECK_WAITING,
	state: 'done',
	line: 'Verified as Acme OÜ.',
};

const MILESTONES: GoLiveReadiness['milestones'] = {
	firstProductAt: null,
	firstTestPaymentAt: null,
	firstLivePaymentAt: null,
	livePaymentCount: 0,
};

/** A new account, signed in as its owner: nothing done, the test payment still owed. */
export function fresh(over: Partial<GoLiveReadiness> = {}): GoLiveReadiness {
	return {
		triedIt: false,
		verifyState: 'unverified',
		hasPayoutAccount: false,
		canGoLive: false,
		progress: { done: 0, total: 2 },
		rejectReason: null,
		cooldownUntil: null,
		resubmitLine: null,
		heldReason: null,
		rfi: null,
		audit: null,
		profileDone: true,
		canNameBusiness: true,
		legalEntity: null,
		verify: {
			state: 'not_started',
			line: 'Unlocks real card and bank payments. About 5 minutes. Have your ID and your phone ready. Most are approved in minutes, not days.',
			emailBy: null,
			legalName: null,
			checkedAt: null,
			next: step('start'),
		},
		things: {
			heading: 'To accept live payments, we need 3 things from you:',
			line: 'Start with a test payment. Once you know how it fits your store or SaaS, move on to live payments.',
			things: [
				TEST_PAYMENT_TODO,
				{
					...PRODUCT_TODO,
					state: 'waiting',
					line: 'Your website and what you sell. Right after step 1.',
				},
				ID_CHECK_WAITING,
			],
			questions: [],
			done: 0,
		},
		milestones: MILESTONES,
		...over,
	};
}

/** The test payment is made: what they sell is the step. */
export function readyToFile(over: Partial<GoLiveReadiness> = {}): GoLiveReadiness {
	return fresh({
		triedIt: true,
		things: {
			heading: 'To accept live payments, we need 3 things from you:',
			line: null,
			things: [TEST_PAYMENT_DONE, PRODUCT_TODO, ID_CHECK_WAITING],
			questions: [],
			done: 1,
		},
		...over,
	});
}

/** What they sell is filed: the ID check is the step. */
export function idCheckOwed(over: Partial<GoLiveReadiness> = {}): GoLiveReadiness {
	return fresh({
		triedIt: true,
		verifyState: 'in_review',
		verify: {
			state: 'partly_done',
			line: 'One step left: a quick ID check, about 3 minutes. Have your ID and your phone ready.',
			emailBy: null,
			legalName: null,
			checkedAt: null,
			next: step('id_check'),
		},
		things: {
			heading: 'One step left: your ID check',
			line: 'About 3 minutes. Have your ID and your phone ready.',
			things: [TEST_PAYMENT_DONE, PRODUCT_DONE, ID_CHECK_TODO],
			questions: [],
			done: 2,
		},
		...over,
	});
}

/** Filed, and the check is with us or our partner: nothing for the seller to do. */
export function waiting(
	kind: 'wait_check' | 'wait_review',
	over: Partial<GoLiveReadiness> = {},
): GoLiveReadiness {
	const checking = kind === 'wait_check';
	return fresh({
		triedIt: true,
		verifyState: 'in_review',
		verify: {
			state: checking ? 'checking' : 'person',
			line: checking
				? 'Checking your details. Usually a few minutes. Nothing to do. You can keep testing.'
				: "Your details are in review. Nothing to do now. We'll email you by Tuesday 8 December.",
			emailBy: checking ? null : 'Tuesday 8 December',
			legalName: null,
			checkedAt: null,
			next: step(kind),
		},
		things: {
			heading: 'We are checking your details.',
			line: null,
			things: [
				TEST_PAYMENT_DONE,
				PRODUCT_DONE,
				{
					...ID_CHECK_WAITING,
					line: 'We have your ID check. Usually a few minutes.',
				},
			],
			questions: [],
			done: 2,
		},
		...over,
	});
}

/**
 * Filed, and we asked for changes. The server puts an ask on the thing it is about: the
 * website and what they sell on the product (`onProduct`), who gets paid on the ID check
 * (`onIdCheck`), and a question or the business name on none (`questions`).
 */
export function asked(
	asks: { onProduct?: GoLiveAsk[]; onIdCheck?: GoLiveAsk[]; questions?: GoLiveAsk[] },
	over: Partial<GoLiveReadiness> = {},
): GoLiveReadiness {
	const onProduct = asks.onProduct ?? [];
	const onIdCheck = asks.onIdCheck ?? [];
	const questions = asks.questions ?? [];
	const onThings = onProduct.length + onIdCheck.length;
	const open = onThings + questions.length;
	return fresh({
		triedIt: true,
		verifyState: 'in_review',
		verify: {
			state: 'person',
			line: 'Your details are in review. Nothing to do now. We will email you.',
			emailBy: null,
			legalName: 'Acme OÜ',
			checkedAt: null,
			next: step('answer_asks'),
		},
		things: {
			heading: `${open === 1 ? '1 thing' : `${open} things`} to sort out before we can approve you`,
			line:
				onThings > 0
					? 'Change what we asked below. Confirming your changes sends them back to us.'
					: 'Reply to our email with your answers, then request a re-review.',
			things: [
				TEST_PAYMENT_DONE,
				onProduct.length > 0 ? { ...PRODUCT_DONE, state: 'asked', asks: onProduct } : PRODUCT_DONE,
				onIdCheck.length > 0
					? { ...ID_CHECK_DONE, state: 'asked', asks: onIdCheck }
					: ID_CHECK_DONE,
			],
			questions,
			done: 3 - Number(onProduct.length > 0) - Number(onIdCheck.length > 0),
		},
		...over,
	});
}

/** Approved. */
export function verified(over: Partial<GoLiveReadiness> = {}): GoLiveReadiness {
	return fresh({
		triedIt: true,
		verifyState: 'verified',
		canGoLive: true,
		progress: { done: 2, total: 2 },
		verify: {
			state: 'verified',
			line: 'Verified. Acme OÜ · checked 5 December 2026.',
			emailBy: null,
			legalName: 'Acme OÜ',
			checkedAt: '5 December 2026',
			next: step('done'),
		},
		things: {
			heading: 'To accept live payments, we need 3 things from you:',
			line: null,
			things: [TEST_PAYMENT_DONE, { ...PRODUCT_DONE, line: 'Done.' }, ID_CHECK_DONE],
			questions: [],
			done: 3,
		},
		...over,
	});
}

/** Paused by us. */
export function onHold(over: Partial<GoLiveReadiness> = {}): GoLiveReadiness {
	return verified({
		verifyState: 'on_hold',
		canGoLive: false,
		heldReason: 'We are looking at a dispute.',
		verify: {
			state: 'on_hold',
			line: 'Your account is paused while we review it.',
			emailBy: null,
			legalName: 'Acme OÜ',
			checkedAt: null,
			next: step('on_hold'),
		},
		...over,
	});
}

/** Rejected. With a date, the waiting period still runs; without, they may file again. */
export function rejected(
	resubmitLine: string | null,
	over: Partial<GoLiveReadiness> = {},
): GoLiveReadiness {
	return fresh({
		triedIt: true,
		verifyState: 'rejected',
		rejectReason: 'The page does not show a price.',
		cooldownUntil: resubmitLine ? '2027-03-05T00:00:00.000Z' : null,
		resubmitLine,
		verify: {
			state: 'rejected',
			line: 'We could not approve this business. The email says why.',
			emailBy: null,
			legalName: null,
			checkedAt: null,
			next: step(resubmitLine ? 'wait_cooldown' : 'resubmit'),
		},
		things: {
			heading: 'We could not approve this',
			line: `The page does not show a price. ${resubmitLine ?? 'You can apply again now.'}`,
			// With a waiting period, both things wait and say until when.
			things: resubmitLine
				? [
						TEST_PAYMENT_DONE,
						{ ...PRODUCT_TODO, state: 'waiting', line: resubmitLine },
						{ ...ID_CHECK_WAITING, line: resubmitLine },
					]
				: [TEST_PAYMENT_DONE, PRODUCT_TODO, ID_CHECK_WAITING],
			questions: [],
			done: 1,
		},
		...over,
	});
}

/** The verification on file, as `accountReview.details()` returns it. */
export function review(over: Partial<AccountReview> = {}): AccountReview {
	return {
		status: 'pending',
		entityType: 'business',
		legalName: null,
		registrationNumber: null,
		taxCountry: 'EE',
		address: null,
		productUrl: 'https://acme.example',
		productDescription: 'Invoices for freelancers',
		checklist: { productCategory: 'saas' },
		rejectReason: null,
		cooldownUntil: null,
		submittedAt: '2026-12-05T10:00:00.000Z',
		heldReason: null,
		rfi: null,
		paidAsChosen: true,
		paidAsLocked: false,
		...over,
	};
}

export function details(
	onFile: AccountReview | null = null,
	accountCountry: string | null = null,
): AccountReviewDetails {
	return {
		review: onFile,
		badge: {
			token: 'tok_1',
			snippet: '<a href="https://agentaos.ai/v/tok_1">Payments by AgentaOS</a>',
			snippetDark:
				'<a href="https://agentaos.ai/v/tok_1" data-theme="dark">Payments by AgentaOS</a>',
		},
		prefill: { taxCountryDefault: accountCountry },
	};
}
