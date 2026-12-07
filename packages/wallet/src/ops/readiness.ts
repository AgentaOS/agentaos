import type { AgentaOS, GoLiveAsk, GoLiveReadiness, VerifyStepKind } from '@agentaos/pay';

/**
 * Plain words for the go-live readiness the server returns. The server decides the step
 * (`verify.next.kind`) and words the sentences; nothing here recomputes readiness from parts.
 * This file only names the command that takes the step.
 */

const DASHBOARD_URL = 'https://app.agentaos.ai';
/** Where the three things are done in the dashboard, the ID check among them. */
export const GO_LIVE_URL = `${DASHBOARD_URL}/go-live`;
/** Where the bank account we pay into is added. There is no command for it. */
export const PAYOUT_ACCOUNTS_URL = `${DASHBOARD_URL}/payments/payout-account`;

/** Who is asking: a signed-in person (`jwt`) or an API key, and the managed business they act
 *  for, if any. The SDK client says both. */
export type Who = Pick<AgentaOS, 'authMode' | 'business'>;

/**
 * May this caller file, check or send back? An owner or admin may. The server gives an API key
 * no role, so `canNameBusiness` reads false for it, yet it accepts a key's filing: the key's
 * creator is checked to be an owner or admin on every request.
 */
export function mayAct(r: GoLiveReadiness, who: Who): boolean {
	return who.authMode === 'api-key' || r.canNameBusiness;
}

/**
 * Go-live as the server reads it now. While the ID check is the step, the check is asked where
 * it stands first: the person may have just finished it, and the server otherwise learns that
 * from a sweep that runs every few minutes. Asking brings its record up to date at no cost, so
 * a check that passed, was declined or is with our partner is never offered, or opened, again.
 * This reads a check; it never opens one, which costs money.
 */
export async function currentReadiness(sdk: AgentaOS): Promise<GoLiveReadiness> {
	const readiness = await sdk.goLive.get();
	if (readiness.verify.next.kind !== 'id_check') return readiness;
	try {
		const check = await sdk.identity.get();
		// Still the person's to do: the first read stands.
		if (!check.verified && !check.inReview && !check.declined) return readiness;
	} catch {
		// The command must still answer when the check cannot be read.
		return readiness;
	}
	return sdk.goLive.get();
}

const STATE_LABELS: Record<GoLiveReadiness['verify']['state'], string> = {
	not_started: 'Not submitted',
	partly_done: 'ID check needed',
	checking: 'Checking',
	person: 'In review',
	verified: 'Verified',
	rejected: 'Rejected',
	on_hold: 'On hold',
};

/** A short name for where the verification stands. The whole sentence is `verify.line`. */
export function verifyLabel(r: GoLiveReadiness): string {
	if (r.verify.next.kind === 'answer_asks') return 'Changes requested';
	return STATE_LABELS[r.verify.state];
}

export function auditLabel(r: GoLiveReadiness): string {
	if (!r.audit) return 'Not requested';
	if (!r.audit.reportUrl) return 'Being written';
	return r.audit.grade ? `Ready (graded ${r.audit.grade})` : 'Ready';
}

/** The first of the three things: one payment in test mode, before what is sold is filed. */
export function testPaymentOwed(r: GoLiveReadiness): boolean {
	return r.things.things.some((thing) => thing.key === 'test_payment' && thing.state === 'todo');
}

/** What we asked them to change in something they filed: answered by filing the change. */
export function asksOnThings(r: GoLiveReadiness): GoLiveAsk[] {
	return r.things.things.flatMap((thing) => thing.asks);
}

/** Every open ask: those on a thing, then the questions and the rest that sit on none. */
export function openAsks(r: GoLiveReadiness): GoLiveAsk[] {
	return [...asksOnThings(r), ...r.things.questions];
}

const APPROVED: ReadonlySet<GoLiveReadiness['verifyState']> = new Set(['verified', 'on_hold']);

/**
 * Is a filing the step? A new seller's and a rejected one's is. Our asks are answered by a
 * filing only when they are about what was filed, and never by an approved seller: a filing
 * puts the review back in the queue, which would take them out of live payments.
 */
export function filingOwed(r: GoLiveReadiness): boolean {
	const kind = r.verify.next.kind;
	if (kind === 'start' || kind === 'resubmit') return true;
	return kind === 'answer_asks' && !APPROVED.has(r.verifyState) && asksOnThings(r).length > 0;
}

export interface NextStep {
	/** Null when the step is not a command: a dashboard page, or somebody else's to take. */
	command: string | null;
	/** What follows "Next: ", as a whole sentence. */
	why: string;
}

const SUBMIT = 'agenta verify submit';

const STEPS = {
	testPayment: {
		command: 'agenta pay checkout -a 50',
		why: 'a test payment. agenta pay checkout -a 50 creates one; pay it with a test card.',
	},
	file: { command: SUBMIT, why: `tell us what you sell. ${SUBMIT} sends it.` },
	idCheck: { command: SUBMIT, why: `your ID check. ${SUBMIT} prints your link.` },
	changedAnswer: {
		command: SUBMIT,
		why: `change what we asked. ${SUBMIT} sends the changed answer.`,
	},
	sendBack: {
		command: 'agenta verify resubmit',
		why: 'do what we asked. agenta verify resubmit then sends it back to us.',
	},
	payoutAccount: {
		command: null,
		why: `add the bank account we pay into: ${PAYOUT_ACCOUNTS_URL}`,
	},
	askAnOwner: { command: null, why: 'ask an owner or admin.' },
} as const satisfies Record<string, NextStep>;

/** The step when the server's filing asks for a test payment the page did not show as owed. */
export const TEST_PAYMENT_STEP: NextStep = STEPS.testPayment;

/** The step after a run that wrote something and then stopped on an error. */
export const TRY_AGAIN_STEP: NextStep = {
	command: SUBMIT,
	why: `try again. ${SUBMIT} picks up where it stopped.`,
};

/**
 * The ID check of a business somebody else manages. Only the client can do it, with a link of
 * their own: the server refuses to open their check for the platform's people or its key.
 */
export function clientIdCheckStep(business: string | undefined): NextStep {
	const command = `agenta businesses id-link ${business ?? '<business id>'}`;
	return { command, why: `your client does the ID check. ${command} prints their link.` };
}

/** The steps where the next move is ours or our partner's. The server's sentence says so. */
const NOTHING_TO_DO: ReadonlySet<VerifyStepKind> = new Set([
	'wait_check',
	'wait_review',
	'wait_cooldown',
	'on_hold',
]);

/**
 * The command that takes the server's next step, or null when there is nothing to chase.
 *
 * Every non-null command here MUST be a real `agenta` command: agents run these verbatim. Each
 * has an MCP tool of the same name (`agenta_verify_submit`). While we or our partner hold the
 * next move there is no step, and `verify.line` says what is happening.
 */
export function nextStep(r: GoLiveReadiness, who: Who): NextStep | null {
	const kind = r.verify.next.kind;
	if (NOTHING_TO_DO.has(kind)) return null;
	if (kind === 'done') return r.hasPayoutAccount ? null : STEPS.payoutAccount;
	if (!mayAct(r, who)) return STEPS.askAnOwner;
	if (kind === 'id_check') return who.business ? clientIdCheckStep(who.business) : STEPS.idCheck;
	if (kind === 'answer_asks') return filingOwed(r) ? STEPS.changedAnswer : STEPS.sendBack;
	// The server exempts a filing by key from the test payment, so a key goes straight to it.
	if (who.authMode === 'jwt' && testPaymentOwed(r)) return STEPS.testPayment;
	return STEPS.file;
}

/** "Next: …", or nothing when there is no step. */
export function describeNext(next: NextStep | null | undefined): string | null {
	return next ? `Next: ${next.why}` : null;
}

/** The verification block the status and verify operations both return. */
export interface VerificationView {
	state: GoLiveReadiness['verifyState'];
	/** The server's one next step on verification. */
	step: VerifyStepKind;
	label: string;
	/** The server's whole sentence for where the verification stands. */
	line: string;
	heldReason: string | null;
	rejectReason: string | null;
	cooldownUntil: string | null;
	/** Non-empty means we are waiting on the merchant, not the other way round. */
	changesRequested: string[];
}

export function verificationView(r: GoLiveReadiness): VerificationView {
	return {
		state: r.verifyState,
		step: r.verify.next.kind,
		label: verifyLabel(r),
		line: r.verify.line,
		heldReason: r.heldReason,
		rejectReason: r.rejectReason,
		cooldownUntil: r.cooldownUntil,
		changesRequested: openAsks(r).map((ask) => ask.text),
	};
}

/** The band of the Go live page: its heading, and the sentence under it when it has one. */
export interface PageView {
	heading: string;
	line: string | null;
}

export function pageView(r: GoLiveReadiness): PageView {
	return { heading: r.things.heading, line: r.things.line };
}

/**
 * Where the verification stands, in the server's sentences. The page's band says a rejection
 * (the reason, and when they may apply again) and our asks (how many, and what to do); the
 * verify row says everything else.
 */
export function standingLines(v: VerificationView, page: PageView): Array<string | null> {
	if (v.state === 'on_hold') {
		return [v.line, v.heldReason ? `On hold because: ${v.heldReason}` : null];
	}
	const asks = v.changesRequested.map((text) => `  - ${text}`);
	if (v.state === 'rejected' || asks.length > 0) return [page.heading, page.line, ...asks];
	return [v.line];
}
