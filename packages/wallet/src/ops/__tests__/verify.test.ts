import type { AgentaOS } from '@agentaos/pay';
import { describe, expect, it } from 'vitest';
import { GO_LIVE_URL } from '../readiness.js';
import {
	HAND_OVER,
	verifyDeclaration,
	verifyResubmit,
	verifyStatus,
	verifySubmit,
} from '../verify.js';
import { type Script, fakeSdk, refusal, writes } from './fake-sdk.js';
import {
	BADGE_ASK,
	ask,
	asked,
	details,
	fresh,
	idCheckOwed,
	onHold,
	readyToFile,
	rejected,
	review,
	stepForMember,
	verified,
	waiting,
} from './fixtures.js';

/** Every answer a first filing takes, for a company with a website. */
const ANSWERS = {
	entity: 'business' as const,
	url: 'https://acme.example',
	description: 'Invoices for freelancers',
	acceptDeclaration: true,
};

const HOSTED = 'https://verify.didit.me/session/s_1';

/** A check the person has opened and not yet sent. */
const OPEN_CHECK = {
	verified: false,
	verifiedAt: null,
	status: 'In Progress',
	inProgress: true,
	inReview: false,
	declined: false,
	blocked: false,
};

/** Parse the flags as the CLI and the MCP server do, then run. */
async function submit(script: Script, flags: Record<string, unknown> = ANSWERS) {
	const { sdk, calls } = fakeSdk(script);
	const result = await verifySubmit.run(sdk, verifySubmit.input.parse(flags));
	return { result, calls, text: verifySubmit.describe(result) };
}

async function submitError(script: Script, flags: Record<string, unknown> = ANSWERS) {
	const { sdk, calls } = fakeSdk(script);
	const error = await verifySubmit.run(sdk, verifySubmit.input.parse(flags)).catch((e) => e);
	return { message: (error as Error).message, calls };
}

/** A first filing: the page before it, and the page after, with the ID check as the step. */
const FIRST_FILING = [readyToFile(), idCheckOwed()];

// ---------------------------------------------------------------------------
// verify submit — a first filing by the person (the CLI)
// ---------------------------------------------------------------------------

describe('verify submit — a first filing', () => {
	it('saves who gets paid, files what is sold, then opens the ID check, in that order', async () => {
		const { calls } = await submit({ readiness: FIRST_FILING });

		expect(writes(calls)).toEqual([
			'accountReview.saveEntity',
			'accountReview.submitVerification',
			'identity.start',
		]);
	});

	it('sends exactly the fields the server accepts for who gets paid', async () => {
		const { calls } = await submit(
			{ readiness: FIRST_FILING },
			{ ...ANSWERS, entity: 'individual', country: 'mk', taxNumber: '4030000000000' },
		);

		expect(calls).toContainEqual([
			'accountReview.saveEntity',
			{ entityType: 'individual', country: 'MK', taxNumber: '4030000000000' },
		]);
	});

	it('sends a company no tax number: it is asked in own name only', async () => {
		const { calls } = await submit(
			{ readiness: FIRST_FILING },
			{ ...ANSWERS, country: 'EE', taxNumber: '123' },
		);

		expect(calls).toContainEqual([
			'accountReview.saveEntity',
			{ entityType: 'business', country: 'EE' },
		]);
	});

	it('files the product alone, with exactly the fields the server accepts', async () => {
		const { calls } = await submit({ readiness: FIRST_FILING }, { ...ANSWERS, category: 'saas' });

		expect(calls).toContainEqual([
			'accountReview.submitVerification',
			{
				productSource: 'page',
				productUrl: 'https://acme.example',
				productDescription: 'Invoices for freelancers',
				productCategory: 'saas',
				declarationAccepted: true,
			},
		]);
	});

	it('files a seller with no website as invoicing named clients, with no page', async () => {
		const { calls } = await submit(
			{ readiness: FIRST_FILING },
			{ entity: 'business', website: false, description: 'Consulting', acceptDeclaration: true },
		);

		expect(calls).toContainEqual([
			'accountReview.submitVerification',
			{ productSource: 'invoices', productDescription: 'Consulting', declarationAccepted: true },
		]);
	});

	it('returns the hosted ID check for the person, with the hand-over line', async () => {
		const { result } = await submit({ readiness: FIRST_FILING });

		expect(result.idCheck).toEqual({ url: HOSTED, onlyThePerson: true, say: HAND_OVER });
		expect(result.verification.submitted).toBe(true);
		expect(result.verification.step).toBe('id_check');
	});

	it("prints the hand-over line, the link and the server's own sentences", async () => {
		const { text } = await submit({ readiness: FIRST_FILING });

		expect(text).toContain(
			'This last step is yours. Open this link and check your ID. Your AI assistant cannot do it for you.',
		);
		expect(text).toContain(HOSTED);
		expect(text).toContain('One step left: your ID check');
		expect(text).toContain('About 3 minutes. Have your ID and your phone ready.');
	});

	it('names the business first while it is still named by the sign-up email', async () => {
		const unnamed = [readyToFile({ profileDone: false }), idCheckOwed()];
		const { calls, result } = await submit(
			{ readiness: unnamed },
			{ ...ANSWERS, businessName: 'Acme' },
		);

		expect(writes(calls)[0]).toBe('orgs.update');
		expect(calls).toContainEqual(['orgs.update', { name: 'Acme' }]);
		expect(result.business).toEqual({ id: 'org_1', name: 'Acme' });
	});

	// The CLI keeps the business name with the session: it must hear of a rename even when the
	// filing after it is refused.
	it('reports the rename even when the filing after it is refused', async () => {
		const { result } = await submit(
			{
				readiness: [readyToFile({ profileDone: false })],
				refuse: {
					'accountReview.submitVerification': refusal(
						'test_payment_first',
						'Make a test payment first. Then tell us what you sell.',
					),
				},
			},
			{ ...ANSWERS, businessName: 'Acme' },
		);

		expect(result.business).toEqual({ id: 'org_1', name: 'Acme' });
	});

	// Any refusal after the rename, not only the test payment: the name is changed on the
	// server, and on the retry the business is no longer unnamed, so no later run reports it.
	it('reports the rename when who gets paid is refused after it', async () => {
		const { result, text } = await submit(
			{
				readiness: [readyToFile({ profileDone: false })],
				refuse: {
					'accountReview.saveEntity': refusal(
						'country_not_served',
						'We cannot pay out to this country yet.',
					),
				},
			},
			{ ...ANSWERS, businessName: 'Acme' },
		);

		expect(result.business).toEqual({ id: 'org_1', name: 'Acme' });
		expect(result.verification.submitted).toBe(false);
		expect(result.problem).toBe('We cannot pay out to this country yet.');
		expect(text).toContain('Business name: Acme.');
		expect(text).toContain('We cannot pay out to this country yet.');
	});

	it('answers with the plain error when a refusal comes before anything was written', async () => {
		const { message } = await submitError({
			readiness: [readyToFile()],
			refuse: {
				'accountReview.saveEntity': refusal(
					'country_not_served',
					'We cannot pay out to this country yet.',
				),
			},
		});

		expect(message).toBe('We cannot pay out to this country yet.');
	});

	it('leaves a business that has a name alone, whatever --business-name says', async () => {
		const { calls } = await submit(
			{ readiness: FIRST_FILING },
			{ ...ANSWERS, businessName: 'Other' },
		);

		expect(writes(calls)).not.toContain('orgs.update');
	});
});

// ---------------------------------------------------------------------------
// verify submit — what stops it before anything is written
// ---------------------------------------------------------------------------

describe('verify submit — stops before anything is written', () => {
	it('names every missing answer in one error', async () => {
		const { message, calls } = await submitError(
			{ readiness: [readyToFile({ profileDone: false })] },
			{},
		);

		expect(message).toBe(
			'Missing required flags: --business-name, --entity, --url or --no-website, --description, --accept-declaration. Run verify declaration to read what --accept-declaration attests to.',
		);
		expect(writes(calls)).toEqual([]);
	});

	it('asks a person filing in their own name for the country when the account has none', async () => {
		const { message } = await submitError(
			{ readiness: [readyToFile()], details: details(null, null) },
			{ ...ANSWERS, entity: 'individual' },
		);

		expect(message).toBe('Missing required flags: --country.');
	});

	it('takes the account country for a person who passes none', async () => {
		const { calls } = await submit(
			{ readiness: FIRST_FILING, details: details(null, 'MK') },
			{ ...ANSWERS, entity: 'individual' },
		);

		expect(calls).toContainEqual(['accountReview.saveEntity', { entityType: 'individual' }]);
	});

	it('refuses both --url and --no-website', async () => {
		const { message, calls } = await submitError(
			{ readiness: [readyToFile()] },
			{ ...ANSWERS, website: false },
		);

		expect(message).toBe('Pass --url or --no-website, not both.');
		expect(writes(calls)).toEqual([]);
	});

	it('sends a signed-in seller to a test payment first, in the words of the page', async () => {
		const { result, calls, text } = await submit({ readiness: [fresh()] });

		expect(writes(calls)).toEqual([]);
		expect(result.verification).toMatchObject({ submitted: false, reason: 'test_payment_first' });
		expect(result.next?.command).toBe('agenta pay checkout -a 50');
		expect(text).toContain('Nothing was sent.');
		expect(text).toContain(
			'Start with a test payment. Once you know how it fits your store or SaaS, move on to live payments.',
		);
	});

	// The page can be behind: the filing is where the server decides.
	it("gives the same answer when the server's filing asks for the test payment", async () => {
		const { result, text } = await submit({
			readiness: [readyToFile()],
			refuse: {
				'accountReview.submitVerification': refusal(
					'test_payment_first',
					'Make a test payment first. Then tell us what you sell.',
				),
			},
		});

		expect(result.verification).toMatchObject({ submitted: false, reason: 'test_payment_first' });
		expect(text).toContain('Make a test payment first. Then tell us what you sell.');
		expect(text).toContain('agenta pay checkout -a 50');
	});

	it('tells a member to ask an owner or admin, and sends nothing', async () => {
		const asMember = readyToFile({ canNameBusiness: false });
		asMember.verify.next = stepForMember('start');
		const { result, calls, text } = await submit({ readiness: [asMember] });

		expect(writes(calls)).toEqual([]);
		expect(result.verification).toMatchObject({ submitted: false, reason: 'ask_an_owner' });
		expect(text).toContain('Next: ask an owner or admin.');
	});

	it.each([
		[
			'we are checking',
			waiting('wait_check'),
			'Checking your details. Usually a few minutes. Nothing to do. You can keep testing.',
		],
		[
			'a manual review is running',
			waiting('wait_review'),
			"Your details are in review. Nothing to do now. We'll email you by Tuesday 8 December.",
		],
		[
			'a waiting period is running',
			rejected('You can resubmit after 5 March 2027.'),
			'The page does not show a price. You can resubmit after 5 March 2027.',
		],
		['the account is on hold', onHold(), 'Your account is paused while we review it.'],
		['the business is verified', verified(), 'Verified. Acme OÜ · checked 5 December 2026.'],
	])(
		"sends nothing and prints the server's sentence while %s",
		async (_why, readiness, sentence) => {
			const { result, calls, text } = await submit({ readiness: [readiness] });

			expect(writes(calls)).toEqual([]);
			expect(result.verification).toMatchObject({ submitted: false, reason: 'nothing_to_send' });
			expect(text).toContain('Nothing was sent.');
			expect(text).toContain(sentence);
		},
	);

	it('says why an account is on hold, in our own words', async () => {
		const { text } = await submit({ readiness: [onHold()] });

		expect(text).toContain('On hold because: We are looking at a dispute.');
	});

	// A filing would put an approved seller back to pending.
	it('never files for a verified seller, even when we asked something', async () => {
		const approvedAndAsked = asked({ onProduct: [ask()] }, { verifyState: 'verified' });
		const { result, calls } = await submit({ readiness: [approvedAndAsked] });

		expect(writes(calls)).toEqual([]);
		expect(result.next?.command).toBe('agenta verify resubmit');
	});

	it('sends nothing for a question: it is answered by email, then sent back', async () => {
		const question = ask({ id: 'q_1', text: 'Who are your customers?', place: null });
		const { result, calls, text } = await submit({ readiness: [asked({ questions: [question] })] });

		expect(writes(calls)).toEqual([]);
		expect(result.next?.command).toBe('agenta verify resubmit');
		expect(text).toContain('1 thing to sort out before we can approve you');
		expect(text).toContain('  - Who are your customers?');
	});

	// We asked for another name: the answer is the name itself. Sending it back is its own step.
	it('renames the business when we asked for another name, and files nothing', async () => {
		const nameAsk = ask({
			id: 'n_1',
			text: 'Use your brand name, not your own name.',
			place: 'business_name',
		});
		const { result, calls, text } = await submit(
			{ readiness: [asked({ questions: [nameAsk] })] },
			{ businessName: 'Acme' },
		);

		expect(writes(calls)).toEqual(['orgs.update']);
		expect(result.business).toEqual({ id: 'org_1', name: 'Acme' });
		expect(result.next?.command).toBe('agenta verify resubmit');
		expect(text).toContain('Business name: Acme.');
		expect(text).not.toContain('Nothing was sent.');
	});

	it('leaves the name alone when we asked something else', async () => {
		const question = ask({ id: 'q_1', text: 'Who are your customers?', place: null });
		const { calls } = await submit(
			{ readiness: [asked({ questions: [question] })] },
			{ businessName: 'Acme' },
		);

		expect(writes(calls)).toEqual([]);
	});
});

// ---------------------------------------------------------------------------
// verify submit — who gets paid
// ---------------------------------------------------------------------------

describe('verify submit — who gets paid', () => {
	const chosen = details(review({ submittedAt: null, paidAsChosen: true, entityType: 'business' }));

	it('is not sent again once it is saved', async () => {
		const { calls } = await submit({ readiness: FIRST_FILING, details: chosen });

		expect(writes(calls)).toEqual(['accountReview.submitVerification', 'identity.start']);
	});

	it('needs no --entity once it is saved', async () => {
		const { calls } = await submit(
			{ readiness: FIRST_FILING, details: chosen },
			{ url: ANSWERS.url, description: ANSWERS.description, acceptDeclaration: true },
		);

		expect(writes(calls)).toContain('accountReview.submitVerification');
	});

	// An ID check is a person's or a company's by this choice: a switch belongs in the dashboard.
	it('refuses a different kind once one is saved, and sends nothing', async () => {
		const { message, calls } = await submitError(
			{ readiness: FIRST_FILING, details: chosen },
			{ ...ANSWERS, entity: 'individual' },
		);

		expect(message).toBe(
			`Who gets paid is already saved. To change it, use the dashboard: ${GO_LIVE_URL}`,
		);
		expect(writes(calls)).toEqual([]);
	});

	it('saves a changed country for the same kind, keeping the tax number on file', async () => {
		const ownName = details(
			review({
				submittedAt: null,
				entityType: 'individual',
				taxCountry: 'EE',
				checklist: { taxNumber: '38001010000' },
			}),
		);
		const { calls } = await submit(
			{ readiness: FIRST_FILING, details: ownName },
			{ ...ANSWERS, entity: 'individual', country: 'MK' },
		);

		expect(calls).toContainEqual([
			'accountReview.saveEntity',
			{ entityType: 'individual', country: 'MK', taxNumber: '38001010000' },
		]);
	});

	// Its company is who gets paid, and the server refuses the choice for it.
	it('is never sent for an app of a company, which needs no --entity', async () => {
		const app = { orgId: 'org_co', name: 'Acme OÜ', verified: true };
		const { calls } = await submit(
			{
				readiness: [
					readyToFile({ legalEntity: app }),
					waiting('wait_review', { legalEntity: app }),
				],
			},
			{ url: ANSWERS.url, description: ANSWERS.description, acceptDeclaration: true },
		);

		expect(writes(calls)).toEqual(['accountReview.submitVerification']);
	});
});

// ---------------------------------------------------------------------------
// verify submit — the ID check on its own (already filed)
// ---------------------------------------------------------------------------

describe('verify submit — the ID check', () => {
	const filed = details(review());

	it('files nothing new and returns the check again', async () => {
		const { result, calls } = await submit({ readiness: [idCheckOwed()], details: filed }, {});

		expect(writes(calls)).toEqual(['identity.start']);
		expect(result.idCheck?.url).toBe(HOSTED);
		expect(result.verification.submitted).toBe(false);
	});

	// Filed in the dashboard, where who gets paid is asked with the ID check: a check opened
	// now would be a person's by default.
	it('saves who gets paid before opening the check when it was never chosen', async () => {
		const notChosen = details(review({ paidAsChosen: false }));
		const { calls } = await submit(
			{ readiness: [idCheckOwed()], details: notChosen },
			{ entity: 'business' },
		);

		expect(writes(calls)).toEqual(['accountReview.saveEntity', 'identity.start']);
	});

	it('asks for --entity before opening a check when who gets paid was never chosen', async () => {
		const notChosen = details(review({ paidAsChosen: false }));
		const { message, calls } = await submitError(
			{ readiness: [idCheckOwed()], details: notChosen },
			{},
		);

		expect(message).toBe('Missing required flags: --entity.');
		expect(writes(calls)).toEqual([]);
	});

	it.each([
		[
			'the check has passed',
			{ sessionId: 's_1', url: 'https://app.agentaos.ai/verify/done', status: 'Approved' },
		],
		[
			'the partner could not be read',
			{ sessionId: 's_1', url: 'https://app.agentaos.ai/payments/payouts', status: 'In Progress' },
		],
		[
			'a local server answers its own page',
			{ sessionId: 's_1', url: 'http://localhost:3000/verify/done', status: 'In Progress' },
		],
	])('never hands over our own page as a check link when %s', async (_why, start) => {
		const { result, calls } = await submit(
			{ readiness: [idCheckOwed(), waiting('wait_check')], details: filed, start },
			{},
		);

		expect(result.idCheck).toBeUndefined();
		expect(result.verification.step).toBe('wait_check');
		expect(calls.filter(([name]) => name === 'goLive.get')).toHaveLength(2);
	});

	// Go-live reads our own record, which can be a few minutes behind the person: a check
	// they just sent still reads as theirs to do. The check itself knows.
	it('never hands over a check the person has already sent', async () => {
		const { result, calls } = await submit(
			{
				readiness: [idCheckOwed(), waiting('wait_check')],
				details: filed,
				start: { sessionId: 's_1', url: HOSTED, status: 'In Review' },
				identity: { ...OPEN_CHECK, inProgress: false, inReview: true, status: 'In Review' },
			},
			{},
		);

		expect(result.idCheck).toBeUndefined();
		expect(result.verification.step).toBe('wait_check');
		expect(writes(calls)).toEqual([]);
	});

	// A check the partner declined is ours to look at. Opening it again would be a second,
	// paid check, so the check is asked where it stands BEFORE anything is opened.
	it('opens no second check when the one on file was declined', async () => {
		const { result, calls } = await submit(
			{
				readiness: [idCheckOwed(), waiting('wait_review')],
				details: filed,
				identity: { ...OPEN_CHECK, inProgress: false, declined: true, status: 'Declined' },
			},
			{},
		);

		expect(writes(calls)).not.toContain('identity.start');
		expect(result.idCheck).toBeUndefined();
		expect(result.verification.step).toBe('wait_review');
	});

	// A run that files nothing closes no ask, so it asks for no answer to one.
	it('hands over the check without asking for a country while an ask about who gets paid is open', async () => {
		const aboutWho = ask({ text: 'Confirm the country you live in.', place: 'who' });
		const owed = idCheckOwed();
		owed.things.things[2] = { ...owed.things.things[2], state: 'asked', asks: [aboutWho] };
		const { result, calls } = await submit({ readiness: [owed], details: filed }, {});

		expect(writes(calls)).toEqual(['identity.start']);
		expect(result.idCheck?.url).toBe(HOSTED);
	});

	// The partner is down, or go-live cannot be read: what was filed stays filed.
	it('reports a filing that went through when the ID check cannot be opened', async () => {
		const { result, text } = await submit({
			readiness: FIRST_FILING,
			start: refusal('unknown', 'Internal server error'),
		});

		expect(result.verification.submitted).toBe(true);
		expect(result.problem).toBe('Internal server error');
		expect(result.next?.command).toBe('agenta verify submit');
		expect(text).toContain('Sent.');
		expect(text).toContain('Internal server error');
		expect(text).toContain('Next: try again. agenta verify submit picks up where it stopped.');
	});

	it('still hands over the check when where it stands cannot be read', async () => {
		const { result } = await submit(
			{
				readiness: [idCheckOwed()],
				details: filed,
				identity: refusal('unknown', 'Request failed with status 500'),
			},
			{},
		);

		expect(result.idCheck?.url).toBe(HOSTED);
	});
});

// ---------------------------------------------------------------------------
// verify submit — for a client's business (--business)
// ---------------------------------------------------------------------------

describe("verify submit — for a client's business", () => {
	const forClient = { business: 'biz_9' };
	const clientLink = {
		command: 'agenta businesses id-link biz_9',
		why: 'your client does the ID check. agenta businesses id-link biz_9 prints their link.',
	};

	// Only the client can do their ID check: the filing must not end in an error over it.
	it('files for the client, then points at the link only the client can use', async () => {
		const { result, calls, text } = await submit({ ...forClient, readiness: FIRST_FILING });

		expect(writes(calls)).toEqual(['accountReview.saveEntity', 'accountReview.submitVerification']);
		expect(result.verification.submitted).toBe(true);
		expect(result.idCheck).toBeUndefined();
		expect(result.next).toEqual(clientLink);
		expect(text).toContain('Sent.');
		expect(text).toContain(`Next: ${clientLink.why}`);
	});

	it('does the same for a platform key: the Go live page is not the client link', async () => {
		const { result, calls } = await submit({
			...forClient,
			authMode: 'api-key',
			readiness: FIRST_FILING,
		});

		expect(writes(calls)).not.toContain('identity.start');
		expect(result.idCheck).toBeUndefined();
		expect(result.next).toEqual(clientLink);
	});

	it('asks for nothing when only the client ID check is left', async () => {
		const notChosen = details(review({ paidAsChosen: false }));
		const { result, calls } = await submit(
			{ ...forClient, readiness: [idCheckOwed()], details: notChosen },
			{},
		);

		expect(writes(calls)).toEqual([]);
		expect(result.next).toEqual(clientLink);
	});

	// A session whose own business is a managed one names no --business; the server still
	// refuses to open the check.
	it("turns the server's refusal into the same pointer, not an error", async () => {
		const { result } = await submit(
			{
				readiness: [idCheckOwed()],
				details: details(review()),
				start: refusal(
					'client_must_verify',
					'Your client verifies their own identity. Send them the ID check link from Businesses you manage.',
				),
			},
			{},
		);

		expect(result.idCheck).toBeUndefined();
		expect(result.next?.command).toBe('agenta businesses id-link <business id>');
	});
});

// ---------------------------------------------------------------------------
// verify submit — filing again
// ---------------------------------------------------------------------------

describe('verify submit — filing again', () => {
	const onFile = details(review());

	it('reuses the answers on file, so only the changed one is passed', async () => {
		const { calls } = await submit(
			{ readiness: [asked({ onProduct: [ask()] }), waiting('wait_review')], details: onFile },
			{ url: 'https://acme.example/pricing', acceptDeclaration: true },
		);

		expect(calls).toContainEqual([
			'accountReview.submitVerification',
			{
				productSource: 'page',
				productUrl: 'https://acme.example/pricing',
				productDescription: 'Invoices for freelancers',
				productCategory: 'saas',
				declarationAccepted: true,
			},
		]);
	});

	it('still asks for the four statements on every filing', async () => {
		const { message } = await submitError(
			{ readiness: [asked({ onProduct: [ask()] })], details: onFile },
			{},
		);

		expect(message).toBe(
			'Missing required flags: --accept-declaration. Run verify declaration to read what --accept-declaration attests to.',
		);
	});

	// A filing closes every open ask. One about what they sell, or who gets paid, is closed by
	// an answer the seller gives now, never by silence.
	it('asks for the changed answer when we asked about what they sell', async () => {
		const aboutProduct = ask({ text: 'Say what the subscription includes.', place: 'sell' });
		const { message, calls } = await submitError(
			{ readiness: [asked({ onProduct: [aboutProduct] })], details: onFile },
			{ acceptDeclaration: true },
		);

		expect(message).toBe('Missing required flags: --description.');
		expect(writes(calls)).toEqual([]);
	});

	it('asks for the country when we asked about who gets paid', async () => {
		const aboutWho = ask({ text: 'Confirm the country you live in.', place: 'who' });
		const { message } = await submitError(
			{ readiness: [asked({ onIdCheck: [aboutWho] })], details: onFile },
			{ acceptDeclaration: true },
		);

		expect(message).toBe('Missing required flags: --country.');
	});

	// The usual case: we ask after the check has passed. The server locks the kind only, and
	// the dashboard saves a new country for such a seller; so does the CLI.
	it('saves the new country for a seller whose ID check is on file, then files', async () => {
		const aboutWho = ask({ text: 'Confirm the country you live in.', place: 'who' });
		const locked = details(review({ paidAsLocked: true, taxCountry: 'EE' }));
		const { calls } = await submit(
			{ readiness: [asked({ onIdCheck: [aboutWho] }), waiting('wait_review')], details: locked },
			{ country: 'MK', acceptDeclaration: true },
		);

		expect(calls).toContainEqual([
			'accountReview.saveEntity',
			{ entityType: 'business', country: 'MK' },
		]);
		expect(writes(calls)).toEqual(['accountReview.saveEntity', 'accountReview.submitVerification']);
	});

	// Without a country the server takes the account's, which Settings may have changed since.
	it('sends the country on file with a changed tax number', async () => {
		const ownName = details(review({ entityType: 'individual', taxCountry: 'EE' }));
		const { calls } = await submit(
			{ readiness: [asked({ onProduct: [ask()] }), waiting('wait_review')], details: ownName },
			{ taxNumber: '38001010000', acceptDeclaration: true },
		);

		expect(calls).toContainEqual([
			'accountReview.saveEntity',
			{ entityType: 'individual', country: 'EE', taxNumber: '38001010000' },
		]);
	});

	// A filing closes every open ask, the one for another name included.
	it('asks for the name when we asked for another one and a filing is owed', async () => {
		const nameAsk = ask({ id: 'n_1', text: 'Use your brand name.', place: 'business_name' });
		const { message, calls } = await submitError(
			{ readiness: [asked({ onProduct: [ask()], questions: [nameAsk] })], details: onFile },
			{ acceptDeclaration: true },
		);

		expect(message).toBe('Missing required flags: --business-name.');
		expect(writes(calls)).toEqual([]);
	});

	it('files again after a rejection whose waiting period is over', async () => {
		const { calls } = await submit(
			{ readiness: [rejected(null), idCheckOwed()], details: onFile },
			{ acceptDeclaration: true },
		);

		expect(writes(calls)).toContain('accountReview.submitVerification');
	});

	it('returns the badge to paste while the page does not carry it', async () => {
		const { result, text } = await submit({
			readiness: [readyToFile(), asked({ onProduct: [BADGE_ASK] })],
		});

		expect(result.badge?.snippet).toContain('Payments by AgentaOS');
		expect(text).toContain('Add this badge to your page. We approve once it is there.');
		expect(text).toContain(result.badge?.snippet);
	});

	it('returns no badge once the page carries it', async () => {
		const { result } = await submit({ readiness: FIRST_FILING });

		expect(result.badge).toBeUndefined();
	});
});

// ---------------------------------------------------------------------------
// verify submit — an API key (the MCP tools)
// ---------------------------------------------------------------------------

describe('verify submit — an API key', () => {
	const asKey = { authMode: 'api-key' as const };
	/** The server gives a key no role, and shows it the test payment as owed. */
	const pageForKey = fresh({ canNameBusiness: false, profileDone: false });

	it('files without a test payment: the server exempts a key', async () => {
		const { calls } = await submit({ ...asKey, readiness: [pageForKey, idCheckOwed()] });

		expect(writes(calls)).toEqual(['accountReview.saveEntity', 'accountReview.submitVerification']);
	});

	it('never names the business and never opens an ID check', async () => {
		const { calls } = await submit(
			{ ...asKey, readiness: [pageForKey, idCheckOwed()] },
			{ ...ANSWERS, businessName: 'Acme' },
		);

		expect(writes(calls)).not.toContain('orgs.update');
		expect(writes(calls)).not.toContain('identity.start');
	});

	it('hands the person the dashboard Go live page for the ID check', async () => {
		const { result } = await submit({ ...asKey, readiness: [pageForKey, idCheckOwed()] });

		expect(result.idCheck).toEqual({ url: GO_LIVE_URL, onlyThePerson: true, say: HAND_OVER });
	});

	it('hands over the same page again when only the ID check is left', async () => {
		const { result, calls } = await submit({ ...asKey, readiness: [idCheckOwed()] }, {});

		expect(writes(calls)).toEqual([]);
		expect(result.idCheck?.url).toBe(GO_LIVE_URL);
	});
});

// ---------------------------------------------------------------------------
// verify declaration
// ---------------------------------------------------------------------------

describe('verify declaration', () => {
	it('lists the four statements the dashboard shows', async () => {
		const result = await verifyDeclaration.run({} as AgentaOS, {});

		expect(result.declaration).toEqual([
			'My buyers get what they pay for, at the price and on the date I promise.',
			"I don't sell anything on the not-supported list.",
			'Reviews and numbers I show buyers are real.',
			'What I told you is true, I can act for this business, and I accept the seller terms.',
		]);
	});

	it('lists what we do not sell and says an application for one is refused', async () => {
		const result = await verifyDeclaration.run({} as AgentaOS, {});

		const text = verifyDeclaration.describe(result);

		expect(text).toContain(
			'Not supported (we do not sell these): Adult content, Gambling, Weapons, Drugs and supplements, Financial advice, Counterfeit goods, Data scraping, Engagement farming.',
		);
		expect(text).toContain('An application for one of these is refused, not reviewed.');
	});

	it('links the seller terms the fourth statement accepts', async () => {
		const result = await verifyDeclaration.run({} as AgentaOS, {});

		expect(result.sellerTerms).toBe('https://agentaos.ai/terms');
		expect(verifyDeclaration.describe(result)).toContain('Seller terms: https://agentaos.ai/terms');
	});
});

// ---------------------------------------------------------------------------
// verify status, verify resubmit
// ---------------------------------------------------------------------------

describe('verify status', () => {
	// The same read as `agenta status`: the two must not disagree about a check just sent.
	it('asks where the check stands while the ID check is the step', async () => {
		const { sdk } = fakeSdk({
			readiness: [idCheckOwed(), waiting('wait_check')],
			identity: { ...OPEN_CHECK, inProgress: false, inReview: true, status: 'In Review' },
		});

		const result = await verifyStatus.run(sdk, {});

		expect(result.verification.step).toBe('wait_check');
		expect(result.next).toBeNull();
	});

	it("prints the server's sentence, what we asked, and the next step", async () => {
		const { sdk, calls } = fakeSdk({ readiness: [asked({ onProduct: [BADGE_ASK] })] });

		const result = await verifyStatus.run(sdk, {});
		const text = verifyStatus.describe(result);

		expect(writes(calls)).toEqual([]);
		expect(text).toContain(`  - ${BADGE_ASK.text}`);
		expect(text).toContain(
			'Next: change what we asked. agenta verify submit sends the changed answer.',
		);
	});

	it('says why a seller was rejected and when they may apply again, in the server words', async () => {
		const { sdk } = fakeSdk({ readiness: [rejected('You can resubmit after 5 March 2027.')] });

		const text = verifyStatus.describe(await verifyStatus.run(sdk, {}));

		expect(text).toContain('We could not approve this');
		expect(text).toContain('The page does not show a price. You can resubmit after 5 March 2027.');
	});
});

describe('verify resubmit', () => {
	const question = ask({ id: 'q_1', text: 'Who are your customers?', place: null });

	it('sends it back while we are waiting on an answer, then reads where it stands', async () => {
		const { sdk, calls } = fakeSdk({
			readiness: [asked({ questions: [question] }), waiting('wait_review')],
		});

		const result = await verifyResubmit.run(sdk, {});

		expect(calls.map(([name]) => name)).toEqual([
			'goLive.get',
			'accountReview.resubmit',
			'goLive.get',
		]);
		expect(result.verification).toMatchObject({ resubmitted: true, step: 'wait_review' });
		expect(verifyResubmit.describe(result)).toContain(
			"Your details are in review. Nothing to do now. We'll email you by Tuesday 8 December.",
		);
	});

	// The server takes a send-back with nothing open: the review goes back in the queue, the
	// promised day moves and ops get a mail about nothing.
	it.each([
		['a manual review is running', waiting('wait_review')],
		['we are checking', waiting('wait_check')],
		['the business is verified', verified()],
	])('sends nothing while %s and we asked nothing', async (_why, readiness) => {
		const { sdk, calls } = fakeSdk({ readiness: [readiness] });

		const result = await verifyResubmit.run(sdk, {});

		expect(writes(calls)).toEqual([]);
		expect(result.verification.resubmitted).toBe(false);
		expect(verifyResubmit.describe(result)).toContain('Nothing was sent.');
	});

	// The dashboard offers its send-back only when nothing filed is asked about. A send-back
	// never looks at the page again: with only the badge missing it would put the review back
	// in the queue and leave the badge ask open; with an ask on what was filed it would close
	// the ask unanswered.
	it.each([
		['the badge is missing', asked({ onProduct: [BADGE_ASK] })],
		['we asked about what they sell', asked({ onProduct: [ask({ place: 'sell' })] })],
		['we asked about who gets paid', asked({ onIdCheck: [ask({ place: 'who' })] })],
	])('sends nothing when the answer is a filing: %s', async (_why, readiness) => {
		const { sdk, calls } = fakeSdk({ readiness: [readiness] });

		const result = await verifyResubmit.run(sdk, {});

		expect(writes(calls)).toEqual([]);
		expect(result.verification.resubmitted).toBe(false);
		expect(verifyResubmit.describe(result)).toContain(
			'Next: change what we asked. agenta verify submit sends the changed answer.',
		);
	});

	// A filing would put an approved seller back to pending, so their send-back stands.
	it('sends for an approved seller even when the ask is on something filed', async () => {
		const approved = asked({ onProduct: [ask()] }, { verifyState: 'verified' });
		const { sdk, calls } = fakeSdk({ readiness: [approved, verified()] });

		await verifyResubmit.run(sdk, {});

		expect(writes(calls)).toEqual(['accountReview.resubmit']);
	});

	// The server refuses a send-back while the ID check is owed: the check is the step.
	it('sends nothing while the ID check is the step, and names the command for it', async () => {
		const { sdk, calls } = fakeSdk({ readiness: [idCheckOwed()] });

		const result = await verifyResubmit.run(sdk, {});

		expect(writes(calls)).toEqual([]);
		expect(verifyResubmit.describe(result)).toContain(
			'Next: your ID check. agenta verify submit prints your link.',
		);
	});

	it('tells a member to ask an owner or admin, and sends nothing', async () => {
		const asMember = asked({ questions: [question] }, { canNameBusiness: false });
		const { sdk, calls } = fakeSdk({ readiness: [asMember] });

		const result = await verifyResubmit.run(sdk, {});

		expect(writes(calls)).toEqual([]);
		expect(verifyResubmit.describe(result)).toContain('Next: ask an owner or admin.');
	});
});
