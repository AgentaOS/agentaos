import type { GoLiveReadiness } from '@agentaos/pay';
import { describe, expect, it } from 'vitest';
import {
	PAYOUT_ACCOUNTS_URL,
	auditLabel,
	filingOwed,
	mayAct,
	nextStep,
	verificationView,
	verifyLabel,
} from '../readiness.js';
import {
	BADGE_ASK,
	ask,
	asked,
	fresh,
	idCheckOwed,
	onHold,
	readyToFile,
	rejected,
	stepForMember,
	verified,
	waiting,
} from './fixtures.js';

/** Asked for, not yet written — the state an audit spends most of its life in. */
function requestedAudit(): GoLiveReadiness['audit'] {
	return {
		requestedAt: '2026-08-26T09:00:00.000Z',
		publishedAt: null,
		reportUrl: null,
		grade: null,
	};
}

const QUESTION = ask({ id: 'q_1', text: 'Who are your customers?', place: null });

/** A person signed in with `agenta login`, and an API key, each acting as itself. */
const PERSON = { authMode: 'jwt' } as const;
const KEY = { authMode: 'api-key' } as const;

// ---------------------------------------------------------------------------
// mayAct
// ---------------------------------------------------------------------------

describe('mayAct', () => {
	it('lets an owner or admin act', () => {
		expect(mayAct(fresh({ canNameBusiness: true }), PERSON)).toBe(true);
	});

	it('does not let a signed-in member act', () => {
		expect(mayAct(fresh({ canNameBusiness: false }), PERSON)).toBe(false);
	});

	// The server gives a key no role, so `canNameBusiness` is false for it; it files all the same.
	it('lets an API key act although the server gives it no role', () => {
		expect(mayAct(fresh({ canNameBusiness: false }), KEY)).toBe(true);
	});
});

// ---------------------------------------------------------------------------
// verifyLabel
// ---------------------------------------------------------------------------

describe('verifyLabel', () => {
	it.each([
		[fresh(), 'Not submitted'],
		[idCheckOwed(), 'ID check needed'],
		[waiting('wait_check'), 'Checking'],
		[waiting('wait_review'), 'In review'],
		[verified(), 'Verified'],
		[rejected(null), 'Rejected'],
		[onHold(), 'On hold'],
	])('names the state the server answers', (readiness, label) => {
		expect(verifyLabel(readiness)).toBe(label);
	});

	// The merchant is the one being waited on, and "In review" would tell them to sit still.
	it('says changes are requested while answering our asks is the step', () => {
		expect(verifyLabel(asked({ onProduct: [ask()] }))).toBe('Changes requested');
	});
});

// ---------------------------------------------------------------------------
// auditLabel
// ---------------------------------------------------------------------------

describe('auditLabel', () => {
	it('reads "Not requested" before they ask', () => {
		expect(auditLabel(fresh())).toBe('Not requested');
	});

	it('reads "Being written" once asked but before the report exists', () => {
		expect(auditLabel(fresh({ audit: requestedAudit() }))).toBe('Being written');
	});

	it('reads the grade once the report is published', () => {
		const r = fresh({
			audit: {
				requestedAt: '2026-08-26T09:00:00.000Z',
				publishedAt: '2026-08-26T12:00:00.000Z',
				reportUrl: 'https://example.test/report.pdf',
				grade: 'C',
			},
		});
		expect(auditLabel(r)).toBe('Ready (graded C)');
	});

	// A published report with no grade must still read as ready, not as pending.
	it('reads "Ready" for a published report with no grade', () => {
		const r = fresh({
			audit: {
				requestedAt: '2026-08-26T09:00:00.000Z',
				publishedAt: '2026-08-26T12:00:00.000Z',
				reportUrl: 'https://example.test/report.pdf',
				grade: null,
			},
		});
		expect(auditLabel(r)).toBe('Ready');
	});
});

// ---------------------------------------------------------------------------
// verificationView
// ---------------------------------------------------------------------------

describe('verificationView', () => {
	it("carries the server's state, step and sentence", () => {
		const view = verificationView(idCheckOwed());
		expect(view.state).toBe('in_review');
		expect(view.step).toBe('id_check');
		expect(view.line).toBe(
			'One step left: a quick ID check, about 3 minutes. Have your ID and your phone ready.',
		);
	});

	// The badge ask is not in the older `rfi` field: the three things carry every open ask.
	it('lists every open ask, on a thing or on none, in our own words', () => {
		const view = verificationView(asked({ onProduct: [BADGE_ASK], questions: [QUESTION] }));
		expect(view.changesRequested).toEqual([BADGE_ASK.text, 'Who are your customers?']);
	});

	it('lists nothing when nothing is asked', () => {
		expect(verificationView(waiting('wait_review')).changesRequested).toEqual([]);
	});
});

// ---------------------------------------------------------------------------
// filingOwed
// ---------------------------------------------------------------------------

describe('filingOwed', () => {
	it.each([
		['a new seller', readyToFile()],
		['a rejected seller who may apply again', rejected(null)],
		['a seller asked to change what they filed', asked({ onProduct: [ask()] })],
	])('is owed by %s', (_who, readiness) => {
		expect(filingOwed(readiness)).toBe(true);
	});

	it.each([
		['a seller asked a question only', asked({ questions: [QUESTION] })],
		['a seller whose ID check is the step', idCheckOwed()],
		['a seller we are checking', waiting('wait_check')],
		['a seller in a waiting period', rejected('You can resubmit after 5 March 2027.')],
		['a seller on hold', onHold()],
		['a verified seller', verified()],
	])('is not owed by %s', (_who, readiness) => {
		expect(filingOwed(readiness)).toBe(false);
	});

	// A filing puts a review back in the queue, which takes an approved seller out of live payments.
	it('is never owed by a verified seller, even with an ask on a thing', () => {
		const approvedAndAsked = asked(
			{ onProduct: [ask()] },
			{ verifyState: 'verified', canGoLive: true },
		);
		expect(filingOwed(approvedAndAsked)).toBe(false);
	});
});

// ---------------------------------------------------------------------------
// nextStep — one row per server state. Every command is a real `agenta` command.
// ---------------------------------------------------------------------------

describe('nextStep', () => {
	it('starts a new seller on a test payment', () => {
		const step = nextStep(fresh(), PERSON);
		expect(step?.command).toBe('agenta pay checkout -a 50');
		expect(step?.why).toContain('test card');
	});

	// The server exempts a filing by key from the test payment, so a key is sent to file.
	it('sends an API key to file although the page shows the test payment as owed', () => {
		expect(nextStep(fresh({ canNameBusiness: false }), KEY)?.command).toBe('agenta verify submit');
	});

	it('moves to the filing once a test payment is made', () => {
		expect(nextStep(readyToFile(), PERSON)?.command).toBe('agenta verify submit');
	});

	it('sends a rejected seller who may apply again back to the filing', () => {
		expect(nextStep(rejected(null), PERSON)?.command).toBe('agenta verify submit');
	});

	it('points the ID check at verify submit, in the approved words', () => {
		expect(nextStep(idCheckOwed(), PERSON)).toEqual({
			command: 'agenta verify submit',
			why: 'your ID check. agenta verify submit prints your link.',
		});
	});

	// The server refuses to open a client's check for the platform's people or its key.
	it.each([
		['a person', 'jwt'],
		['a key', 'api-key'],
	] as const)(
		'sends %s acting for a client to the link only the client can use',
		(_who, authMode) => {
			expect(nextStep(idCheckOwed(), { authMode, business: 'biz_9' })).toEqual({
				command: 'agenta businesses id-link biz_9',
				why: 'your client does the ID check. agenta businesses id-link biz_9 prints their link.',
			});
		},
	);

	it('sends a changed answer through verify submit when we asked about what was filed', () => {
		expect(nextStep(asked({ onProduct: [BADGE_ASK] }), PERSON)?.command).toBe(
			'agenta verify submit',
		);
	});

	// Nothing in the filing answers a question: filing again would loop.
	it('sends a question back with verify resubmit, never a new filing', () => {
		expect(nextStep(asked({ questions: [QUESTION] }), PERSON)?.command).toBe(
			'agenta verify resubmit',
		);
	});

	// A filing would put an approved seller back to pending. Resubmit closes the asks and the
	// approval stands.
	it('sends an approved seller we asked something to verify resubmit', () => {
		const approvedAndAsked = asked(
			{ onProduct: [ask()] },
			{ verifyState: 'verified', canGoLive: true },
		);
		expect(nextStep(approvedAndAsked, PERSON)?.command).toBe('agenta verify resubmit');
	});

	it.each([
		['we are checking', waiting('wait_check')],
		['a manual review is running', waiting('wait_review')],
		['a waiting period is running', rejected('You can resubmit after 5 March 2027.')],
		['the account is on hold', onHold()],
	])('offers no step while %s', (_why, readiness) => {
		expect(nextStep(readiness, PERSON)).toBeNull();
	});

	// Bank accounts are added in the dashboard; there is no command. The account is needed
	// before the first payout, never to go live.
	it('gives a verified seller the dashboard link for the bank account, in the approved words', () => {
		expect(nextStep(verified({ hasPayoutAccount: false }), PERSON)).toEqual({
			command: null,
			why: `add the bank account we pay into: ${PAYOUT_ACCOUNTS_URL}`,
		});
	});

	it('has nothing to chase once a verified seller has a payout account', () => {
		expect(nextStep(verified({ hasPayoutAccount: true }), PERSON)).toBeNull();
	});

	// The audit is a gift, never a gate: it is not a next step for anyone.
	it('never offers the audit as the next step', () => {
		expect(nextStep(readyToFile({ audit: null }), PERSON)?.command).not.toBe(
			'agenta audit request',
		);
	});

	it.each([
		['the filing', readyToFile()],
		['the ID check', idCheckOwed()],
		['our asks', asked({ onProduct: [ask()] })],
	])('tells a member who cannot act on %s to ask an owner or admin', (_what, readiness) => {
		const asMember = {
			...readiness,
			canNameBusiness: false,
			verify: { ...readiness.verify, next: stepForMember(readiness.verify.next.kind) },
		};
		expect(nextStep(asMember, PERSON)).toEqual({ command: null, why: 'ask an owner or admin.' });
	});
});
