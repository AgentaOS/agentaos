import { describe, expect, it } from 'vitest';
import { headline, statusGet } from '../status.js';
import { fakeSdk, refusal, writes } from './fake-sdk.js';
import {
	BADGE_ASK,
	asked,
	fresh,
	idCheckOwed,
	onHold,
	rejected,
	verified,
	waiting,
} from './fixtures.js';

type Verification = Parameters<typeof headline>[0]['verification'];

function verification(state: Verification['state']): Verification {
	return {
		state,
		step: 'start',
		label: '',
		line: '',
		heldReason: null,
		rejectReason: null,
		cooldownUntil: null,
		changesRequested: [],
	};
}

const CHECK = {
	verified: false,
	verifiedAt: null,
	status: 'In Progress',
	inProgress: true,
	inReview: false,
	declined: false,
	blocked: false,
};

describe('status headline', () => {
	it('says live payments are on once the server says the merchant can go live', () => {
		expect(headline({ canGoLive: true, verification: verification('verified') })).toBe(
			'You can take live payments.',
		);
	});

	// A server that still counted the payout account as a go-live step answers
	// canGoLive false for a verified merchant without one. Live checkout never
	// needed that account, so the headline follows the verification.
	it('says live payments are on for a verified merchant without a payout account', () => {
		expect(headline({ canGoLive: false, verification: verification('verified') })).toBe(
			'You can take live payments.',
		);
	});

	it.each(['unverified', 'in_review', 'on_hold', 'rejected'] as const)(
		'says live money waits on verification while the business is %s',
		(state) => {
			const line = headline({ canGoLive: false, verification: verification(state) });
			expect(line).toBe('Test payments work now. Live money waits on verification.');
			expect(line).not.toMatch(/payout account/);
		},
	);
});

describe('status — reading the ID check', () => {
	it('reads go-live once and nothing else while the ID check is not the step', async () => {
		const { sdk, calls } = fakeSdk({ readiness: [waiting('wait_review')] });

		await statusGet.run(sdk, {});

		expect(calls.map(([name]) => name)).toEqual(['goLive.get']);
	});

	// The server learns a result from a sweep that runs every few minutes; a person who just
	// finished must not read "one step left".
	it('asks for the result of the check while the ID check is the step', async () => {
		const { sdk, calls } = fakeSdk({
			readiness: [idCheckOwed(), waiting('wait_check')],
			identity: { ...CHECK, inProgress: false, inReview: true, status: 'In Review' },
		});

		const result = await statusGet.run(sdk, {});

		expect(calls.map(([name]) => name)).toEqual(['goLive.get', 'identity.get', 'goLive.get']);
		expect(result.goLive.verification.step).toBe('wait_check');
	});

	it('reads go-live again when the check has passed', async () => {
		const { sdk } = fakeSdk({
			readiness: [idCheckOwed(), verified()],
			identity: { ...CHECK, inProgress: false, verified: true, status: 'Approved' },
		});

		expect((await statusGet.run(sdk, {})).goLive.verification.state).toBe('verified');
	});

	// A declined check is ours to look at: "your ID check" must not stay as the next step.
	it('reads go-live again when the check was declined', async () => {
		const { sdk } = fakeSdk({
			readiness: [idCheckOwed(), waiting('wait_review')],
			identity: { ...CHECK, inProgress: false, declined: true, status: 'Declined' },
		});

		expect((await statusGet.run(sdk, {})).goLive.next).toBeNull();
	});

	it('keeps the first read while the check is still the person to finish', async () => {
		const { sdk, calls } = fakeSdk({ readiness: [idCheckOwed()], identity: CHECK });

		await statusGet.run(sdk, {});

		expect(calls.map(([name]) => name)).toEqual(['goLive.get', 'identity.get']);
	});

	it('still answers when the result of the check cannot be read', async () => {
		const { sdk } = fakeSdk({
			readiness: [idCheckOwed()],
			identity: refusal('unknown', 'Request failed with status 500'),
		});

		expect((await statusGet.run(sdk, {})).goLive.verification.step).toBe('id_check');
	});

	// A new check costs money: a read never opens one.
	it('never opens an ID check and never writes', async () => {
		const { sdk, calls } = fakeSdk({ readiness: [idCheckOwed()], identity: CHECK });

		await statusGet.run(sdk, {});

		expect(writes(calls)).toEqual([]);
	});
});

describe('status — what it prints', () => {
	async function textOf(readiness: Parameters<typeof fakeSdk>[0]['readiness'][number]) {
		const { sdk } = fakeSdk({ readiness: [readiness], identity: CHECK });
		return statusGet.describe(await statusGet.run(sdk, {}));
	}

	it('prints the three things with the sentences of the page, and the next step', async () => {
		const text = await textOf(fresh());

		expect(text).toContain(
			'  1. Test payment: See a payment go through before real ones do. About 2 minutes.',
		);
		expect(text).toContain(
			'  2. What you sell: Your website and what you sell. Right after step 1.',
		);
		expect(text).toContain(
			'  3. ID check: Your ID and a selfie. About 3 minutes, right after step 2.',
		);
		expect(text).toContain(
			'Next: a test payment. agenta pay checkout -a 50 creates one; pay it with a test card.',
		);
	});

	it('points the ID check at verify submit, in the approved words', async () => {
		const text = await textOf(idCheckOwed());

		expect(text).toContain(
			'One step left: a quick ID check, about 3 minutes. Have your ID and your phone ready.',
		);
		expect(text).toContain('Next: your ID check. agenta verify submit prints your link.');
	});

	// The badge ask is not in the older `rfi` field: the three things carry every open ask.
	it('prints what we asked, the badge included', async () => {
		const text = await textOf(asked({ onProduct: [BADGE_ASK] }));

		expect(text).toContain('1 thing to sort out before we can approve you');
		expect(text).toContain(`  - ${BADGE_ASK.text}`);
		expect(text).toContain(
			'Next: change what we asked. agenta verify submit sends the changed answer.',
		);
	});

	it('prints our reason and when a rejected seller may apply again', async () => {
		const text = await textOf(rejected('You can resubmit after 5 March 2027.'));

		expect(text).toContain('We could not approve this');
		expect(text).toContain('The page does not show a price. You can resubmit after 5 March 2027.');
		expect(text).not.toContain('Next:');
	});

	it('prints why an account is on hold, and not the three things', async () => {
		const text = await textOf(onHold());

		expect(text).toContain('Your account is paused while we review it.');
		expect(text).toContain('On hold because: We are looking at a dispute.');
		expect(text).not.toContain('1. Test payment');
	});

	it('gives a verified seller the dashboard link for the bank account, in the approved words', async () => {
		const text = await textOf(verified({ hasPayoutAccount: false }));

		expect(text).toContain('You can take live payments.');
		expect(text).toContain('Verified. Acme OÜ · checked 5 December 2026.');
		expect(text).toContain(
			'Next: add the bank account we pay into: https://app.agentaos.ai/payments/payout-account',
		);
		expect(text).not.toContain('1. Test payment');
	});

	// The audit is a gift, never a gate: it is not offered as the first step.
	it('never names the audit as the next step', async () => {
		expect(await textOf(fresh())).not.toContain('agenta audit request');
	});
});
