import type { GoLiveReadiness, GoLiveThing } from '@agentaos/pay';
import { z } from 'zod';
import {
	type NextStep,
	type PageView,
	type Who,
	auditLabel,
	currentReadiness,
	describeNext,
	nextStep,
	pageView,
	standingLines,
	verificationView,
} from './readiness.js';
import { type OperationGroup, operation } from './types.js';
import { lines } from './words.js';

/**
 * `status.get` — how far along going live the merchant is.
 *
 * Test mode is usable the moment you are authenticated; only LIVE money waits
 * on verification. The bank account we pay into is needed before the first
 * payout, not before the first sale. Who you are (email, organization) lives
 * in the CLI session, so the CLI adds it to `account` when it prints.
 */

/** One of the three things we need to accept live payments, with what we asked about it. */
export interface ThingView {
	key: GoLiveThing['key'];
	title: string;
	state: GoLiveThing['state'];
	line: string;
	asks: string[];
}

export interface StatusView {
	account: {
		paymentTools: { ready: true; mode: 'test'; next: string };
	};
	goLive: PageView & {
		canGoLive: boolean;
		progress: GoLiveReadiness['progress'];
		verification: ReturnType<typeof verificationView>;
		/** The three things, in the order they are done, in the server's words. */
		things: ThingView[];
		audit: { label: string; requested: boolean; reportUrl: string | null; grade: string | null };
		payouts: { connected: boolean };
		milestones: GoLiveReadiness['milestones'];
		next: NextStep | null;
	};
}

export function statusView(readiness: GoLiveReadiness, who: Who): StatusView {
	return {
		account: {
			paymentTools: { ready: true, mode: 'test', next: 'agenta pay checkout -a 50' },
		},
		goLive: {
			...pageView(readiness),
			canGoLive: readiness.canGoLive,
			progress: readiness.progress,
			verification: verificationView(readiness),
			things: readiness.things.things.map((thing) => ({
				key: thing.key,
				title: thing.title,
				state: thing.state,
				line: thing.line,
				asks: thing.asks.map((ask) => ask.text),
			})),
			audit: {
				label: auditLabel(readiness),
				requested: !!readiness.audit,
				reportUrl: readiness.audit?.reportUrl ?? null,
				grade: readiness.audit?.grade ?? null,
			},
			payouts: { connected: readiness.hasPayoutAccount },
			milestones: readiness.milestones,
			next: nextStep(readiness, who),
		},
	};
}

/**
 * A verified business can take live payments. `canGoLive` says so on a current
 * server; the verification state says so on one that still counted the payout
 * account as a go-live step. Live checkout never needed that account.
 */
export function headline(goLive: Pick<StatusView['goLive'], 'canGoLive' | 'verification'>): string {
	if (goLive.canGoLive || goLive.verification.state === 'verified') {
		return 'You can take live payments.';
	}
	return 'Test payments work now. Live money waits on verification.';
}

/** The three things are a seller's list until we decide: an approved or paused seller owes none. */
const SHOWS_THE_THINGS: ReadonlySet<GoLiveReadiness['verifyState']> = new Set([
	'unverified',
	'in_review',
	'rejected',
]);

function thingLines(goLive: StatusView['goLive']): string[] {
	if (!SHOWS_THE_THINGS.has(goLive.verification.state)) return [];
	return goLive.things.map((thing, index) => `  ${index + 1}. ${thing.title}: ${thing.line}`);
}

export const statusGet = operation({
	name: 'status.get',
	guidance:
		'Start here: returns whether the account can take live payments, the three things verification needs with the state of each, anything we asked the merchant to change, the pricing audit state, whether a payout account is connected, and the single next step to take. Changes nothing.',
	title: 'Account status',
	effect: 'read',
	description: 'Account and go-live overview',
	input: z.object({}),
	async run(sdk) {
		return statusView(await currentReadiness(sdk), sdk);
	},
	describe({ goLive }) {
		const { verification, audit, payouts, progress } = goLive;
		return lines(
			headline(goLive),
			`Go-live steps done: ${progress.done} of ${progress.total}.`,
			...standingLines(verification, goLive),
			...thingLines(goLive),
			`Free Revenue & Pricing Audit: ${audit.label}.`,
			`Payout account: ${
				payouts.connected ? 'connected' : 'not yet added, needed before your first payout'
			}.`,
			describeNext(goLive.next),
		);
	},
});

export const STATUS: OperationGroup = {
	name: 'status',
	description: 'Account and go-live overview',
	operations: [statusGet],
};
