import type {
	AccountReview,
	AccountReviewDetails,
	AgentaOS,
	GoLiveAsk,
	GoLiveReadiness,
	IdentityCheckStart,
	SaveEntity,
	SubmitVerification,
	WebsiteBadge,
} from '@agentaos/pay';
import { z } from 'zod';
import { CATEGORIES } from './audit.js';
import {
	GO_LIVE_URL,
	type NextStep,
	type PageView,
	TEST_PAYMENT_STEP,
	TRY_AGAIN_STEP,
	type VerificationView,
	type Who,
	clientIdCheckStep,
	currentReadiness,
	describeNext,
	filingOwed,
	mayAct,
	nextStep,
	openAsks,
	pageView,
	standingLines,
	testPaymentOwed,
	verificationView,
} from './readiness.js';
import { countryCode, liveUrl, oneOf } from './schema.js';
import { type OperationGroup, operation } from './types.js';
import { lines } from './words.js';

/**
 * Business verification: what a seller gives us to accept live payments. The same three
 * things as the dashboard, in the same order: a test payment, what they sell, the ID check.
 *
 * The server decides every rule and words every state; these operations read its one next
 * step and send what that step needs. Built for AI tools and scripts: every input is a flag,
 * and an error names EVERY missing answer at once, because a caller with no terminal cannot
 * be asked twice. The ID check is the one step only the person can do: it is handed to them
 * as a link.
 */

/** The four statements `--accept-declaration` accepts: the ones the dashboard shows above its
 *  Confirm button. Their own operation, so an agent can show them to the merchant who is
 *  actually accepting them, rather than accepting on their behalf blind. */
const DECLARATION = [
	'My buyers get what they pay for, at the price and on the date I promise.',
	"I don't sell anything on the not-supported list.",
	'Reviews and numbers I show buyers are real.',
	'What I told you is true, I can act for this business, and I accept the seller terms.',
];

/** The categories we do not sell. A business that sells one cannot be
 *  verified: the server refuses the application, it does not review it. */
const NOT_SUPPORTED = [
	'Adult content',
	'Gambling',
	'Weapons',
	'Drugs and supplements',
	'Financial advice',
	'Counterfeit goods',
	'Data scraping',
	'Engagement farming',
];

const SELLER_TERMS_URL = 'https://agentaos.ai/terms';

const CONSEQUENCE =
	'If one turns out not to be true, we stop payouts and may close the account. A review rejected for a prohibited product or fraud cannot be resubmitted for three months.';

const NOT_SUPPORTED_RULE = 'An application for one of these is refused, not reviewed.';

export const verifyDeclaration = operation({
	name: 'verify.declaration',
	guidance:
		'Read-only. Returns the four statements a merchant accepts when filing verification, the product categories AgentaOS does not support, the seller terms link, and what happens if a statement is false. Show these to the merchant before calling agenta_verify_submit with acceptDeclaration true.',
	title: 'Show verification declaration',
	effect: 'read',
	offline: true,
	description: 'The four statements --accept-declaration accepts',
	input: z.object({}),
	async run() {
		return {
			declaration: DECLARATION,
			notSupported: NOT_SUPPORTED,
			consequence: CONSEQUENCE,
			sellerTerms: SELLER_TERMS_URL,
		};
	},
	describe(result) {
		return lines(
			'Submitting verification attests that:',
			...result.declaration.map((statement) => `  - ${statement}`),
			'',
			`Not supported (we do not sell these): ${result.notSupported.join(', ')}.`,
			NOT_SUPPORTED_RULE,
			result.consequence,
			`Seller terms: ${result.sellerTerms}`,
		);
	},
});

/** Said with the ID check link, to the person and to the agent that passes it on. */
export const HAND_OVER =
	'This last step is yours. Open this link and check your ID. Your AI assistant cannot do it for you.';

const BADGE_LINE = 'Add this badge to your page. We approve once it is there.';

/** The id the server gives the ask for a badge it did not find on the page filed. */
const BADGE_ASK_ID = 'website_badge';

const WHO_IS_SAVED = `Who gets paid is already saved. To change it, use the dashboard: ${GO_LIVE_URL}`;

const submitInput = z.object({
	businessName: z
		.string()
		.trim()
		.min(1, '--business-name cannot be empty.')
		.max(100, '--business-name is at most 100 characters.')
		.regex(/^[^@]*$/, '--business-name is a name, not an email.')
		.optional()
		.describe(
			'The name buyers see. Needed while the business is still named by the sign-up email, and taken when we asked for another name. A signed-in person gives it; with an API key the business is named in the dashboard',
		),
	entity: oneOf(['business', 'individual'], '--entity')
		.optional()
		.describe(
			'Who gets paid: business (a company) or individual (the person, in their own name). Needed until it is saved',
		),
	country: countryCode('--country')
		.optional()
		.describe('2-letter code: where the company is registered, or where the person lives'),
	taxNumber: z
		.string()
		.trim()
		.max(40, '--tax-number is at most 40 characters.')
		.optional()
		.describe('The tax number of a person paid in their own name (optional)'),
	url: liveUrl('--url').optional().describe('The page where the merchant sells it'),
	website: z
		.boolean()
		.default(true)
		.describe('False when there is no website: the merchant invoices named clients'),
	description: z
		.string()
		.trim()
		.max(500, '--description is at most 500 characters.')
		.optional()
		.describe('What the merchant sells, in a few words'),
	category: oneOf(CATEGORIES, '--category').optional().describe(CATEGORIES.join(' | ')),
	acceptDeclaration: z
		.boolean()
		.optional()
		.describe('Accept the four statements (agenta verify declaration)'),
});

type SubmitInput = z.infer<typeof submitInput>;

/** What the server answered before this run sent anything, and who is asking. */
interface Facts {
	readiness: GoLiveReadiness;
	onFile: AccountReviewDetails;
	who: Who;
}

/** Did we ask about something answered in this place? */
function askedAbout(readiness: GoLiveReadiness, place: GoLiveAsk['place']): boolean {
	return openAsks(readiness).some((ask) => ask.place === place);
}

/** What this run has to do, read off the server's step before anything is sent. */
interface Todo {
	/** A filing is the step. */
	files: boolean;
	/** The ID check is the step and this caller can open it: a signed-in person, for a
	 *  business of their own. */
	opensCheck: boolean;
	/** A name was passed and is wanted: the business has none yet, or we asked for another. */
	names: boolean;
}

function todoOf(input: SubmitInput, { readiness, who }: Facts): Todo {
	const person = who.authMode === 'jwt';
	const nameWanted = !readiness.profileDone || askedAbout(readiness, 'business_name');
	return {
		files: filingOwed(readiness),
		opensCheck: readiness.verify.next.kind === 'id_check' && person && !who.business,
		names: person && nameWanted && !!input.businessName,
	};
}

/** What this run writes, in the order it is written. */
interface WritePlan {
	/** The name buyers see. */
	name?: string;
	/** Who gets paid. Before the filing, and before any ID check: the check is a person's or a
	 *  company's by it. */
	entity?: SaveEntity;
	/** What is sold, and the four statements. */
	product?: SubmitVerification;
}

/** Everything this run will write, or ONE error naming every missing answer. Nothing is sent
 *  before this returns. */
function writePlan(input: SubmitInput, facts: Facts, todo: Todo): WritePlan {
	const missing: string[] = [];
	const plan: WritePlan = {
		name: nameToSave(input, facts, todo, missing),
		entity: todo.files || todo.opensCheck ? entityToSave(input, facts, todo, missing) : undefined,
		product: todo.files ? productToFile(input, facts, missing) : undefined,
	};
	if (missing.length > 0) throw new Error(missingFlags(missing));
	return plan;
}

const DECLARATION_FLAG = '--accept-declaration';

function missingFlags(missing: string[]): string {
	const hint = missing.includes(DECLARATION_FLAG)
		? ` Run verify declaration to read what ${DECLARATION_FLAG} attests to.`
		: '';
	return `Missing required flags: ${missing.join(', ')}.${hint}`;
}

/**
 * A filing needs a name while the business is still named by the sign-up email, and while we
 * asked for another one: a filing closes every open ask, so that one is answered with it. A
 * person gives the name: an API key's business is named in the dashboard.
 */
function nameToSave(
	input: SubmitInput,
	facts: Facts,
	todo: Todo,
	missing: string[],
): string | undefined {
	if (facts.who.authMode !== 'jwt') return undefined;
	const { readiness } = facts;
	const owed = !readiness.profileDone || askedAbout(readiness, 'business_name');
	if (owed && todo.files && !input.businessName) missing.push('--business-name');
	return todo.names ? input.businessName : undefined;
}

/**
 * Who gets paid, when it is still to be saved. An app of a company never says it: its company
 * is. Once a kind is saved the CLI does not switch it (an ID check may be open for that kind);
 * the same kind with a new country or tax number is saved again, as the dashboard does.
 */
function entityToSave(
	input: SubmitInput,
	facts: Facts,
	todo: Todo,
	missing: string[],
): SaveEntity | undefined {
	const { readiness, onFile } = facts;
	if (readiness.legalEntity) return undefined;
	const { review, prefill } = onFile;
	if (!review?.paidAsChosen) {
		if (!input.entity) {
			missing.push('--entity');
			return undefined;
		}
		// A person is paid in the country they live in: theirs, or the account's when it has one.
		const needsCountry = input.entity === 'individual' && !prefill.taxCountryDefault;
		if (needsCountry && !input.country) missing.push('--country');
		return entityBody(input.entity, input.country, input.taxNumber);
	}
	if (input.entity && input.entity !== review.entityType) throw new Error(WHO_IS_SAVED);
	// A filing closes every open ask, so one about who gets paid is answered with it, not by
	// silence. A run that files nothing closes nothing, and asks for nothing.
	const answered = !!input.country || !!input.taxNumber;
	if (todo.files && askedAbout(readiness, 'who') && !answered) missing.push('--country');
	return changedEntity(input, review);
}

/** The same kind with a different country or tax number, or nothing when neither changed. */
function changedEntity(input: SubmitInput, review: AccountReview): SaveEntity | undefined {
	const taxNumberOnFile = review.checklist?.taxNumber;
	const countryChanged = !!input.country && input.country !== review.taxCountry;
	const taxNumberChanged =
		review.entityType === 'individual' && !!input.taxNumber && input.taxNumber !== taxNumberOnFile;
	if (!countryChanged && !taxNumberChanged) return undefined;
	// A save keeps only what it is sent: without a country it takes the account's, and without
	// a tax number it drops the one on file. So what is not changing goes with it.
	return entityBody(
		review.entityType,
		input.country ?? review.taxCountry ?? undefined,
		input.taxNumber ?? taxNumberOnFile,
	);
}

function entityBody(
	entityType: SaveEntity['entityType'],
	country: string | undefined,
	taxNumber: string | undefined,
): SaveEntity {
	return {
		entityType,
		...(country ? { country } : {}),
		// Asked in own name only; a company's comes from the register.
		...(entityType === 'individual' && taxNumber ? { taxNumber } : {}),
	};
}

/**
 * What is sold. A flag not passed takes the answer of an earlier filing, so answering one of
 * our asks means passing the changed answer only. When we asked about what they sell, that
 * answer is given again. The four statements are accepted on every filing.
 */
function productToFile(input: SubmitInput, facts: Facts, missing: string[]): SubmitVerification {
	if (input.url && !input.website) throw new Error('Pass --url or --no-website, not both.');
	const { review } = facts.onFile;
	const filed = review?.submittedAt ? review : null;
	const url = input.website ? (input.url ?? filed?.productUrl ?? undefined) : undefined;
	const invoicesOnly = !input.website || (!!filed && !url);
	if (!url && !invoicesOnly) missing.push('--url or --no-website');
	const descriptionOnFile = askedAbout(facts.readiness, 'sell') ? null : filed?.productDescription;
	const description = input.description || descriptionOnFile || '';
	if (!description) missing.push('--description');
	const category = input.category ?? filed?.checklist?.productCategory;
	if (!input.acceptDeclaration) missing.push(DECLARATION_FLAG);
	return {
		productSource: url ? 'page' : 'invoices',
		...(url ? { productUrl: url } : {}),
		productDescription: description,
		...(category ? { productCategory: category } : {}),
		declarationAccepted: true,
	};
}

/** The business as this run named it. */
interface NamedBusiness {
	id: string;
	name: string;
}

async function nameBusiness(sdk: AgentaOS, name: string): Promise<NamedBusiness> {
	const org = await sdk.orgs.update({ name });
	return { id: org.id, name: org.name ?? name };
}

/** Why a run sent nothing. */
type NothingSent = 'test_payment_first' | 'ask_an_owner' | 'nothing_to_send';

/** The ID check, handed to the person: only they can do it. */
interface IdCheckHandOver {
	url: string;
	onlyThePerson: true;
	/** What to tell the person, word for word. */
	say: string;
}

export interface VerifySubmitView {
	verification: VerificationView & { submitted: boolean; reason?: NothingSent };
	/** The band of the Go live page, in the server's words. */
	goLive: PageView;
	idCheck?: IdCheckHandOver;
	/** The badge to paste, while the page filed does not carry it. */
	badge?: Pick<WebsiteBadge, 'snippet' | 'snippetDark'>;
	/** Set when this run named the business. */
	business?: NamedBusiness;
	/** Set when the run wrote something and then stopped: the sentence of what stopped it. */
	problem?: string;
	/** Absent with an ID check: the check is the next step. */
	next?: NextStep | null;
}

interface Outcome {
	submitted: boolean;
	reason?: NothingSent;
	idCheck?: IdCheckHandOver;
	named?: NamedBusiness;
	/** The server's own sentence for a refusal, in place of the page's. */
	line?: string;
	problem?: string;
	/** The next step, when it is not the one the page alone gives. */
	next?: NextStep;
}

function viewOf(facts: Facts, outcome: Outcome): VerifySubmitView {
	const { readiness, onFile, who } = facts;
	const page = pageView(readiness);
	const badgeOwed = openAsks(readiness).some((ask) => ask.id === BADGE_ASK_ID);
	return {
		verification: {
			...verificationView(readiness),
			submitted: outcome.submitted,
			...(outcome.reason ? { reason: outcome.reason } : {}),
		},
		goLive: outcome.line ? { ...page, line: outcome.line } : page,
		...(outcome.idCheck
			? { idCheck: outcome.idCheck }
			: { next: outcome.next ?? nextStep(readiness, who) }),
		...(badgeOwed
			? { badge: { snippet: onFile.badge.snippet, snippetDark: onFile.badge.snippetDark } }
			: {}),
		...(outcome.named ? { business: outcome.named } : {}),
		...(outcome.problem ? { problem: outcome.problem } : {}),
	};
}

function handOver(url: string): IdCheckHandOver {
	return { url, onlyThePerson: true, say: HAND_OVER };
}

/** The server's own code on a refusal the SDK threw, when it sent one. */
function serverCodeOf(error: unknown): string | undefined {
	const code = (error as { serverCode?: unknown } | null)?.serverCode;
	return typeof code === 'string' ? code : undefined;
}

function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * Where the server sends a person back to after a check (server: `MERCHANT_RETURN_PATH` and
 * `LINK_RETURN_PATH` in identity-verification.service.ts). When there is no check to open, it
 * answers `start` with one of these pages of our own dashboard instead of a check.
 */
const RETURN_PATHS: ReadonlySet<string> = new Set(['/payments/payouts', '/verify/done']);

function isOwnPage(url: string): boolean {
	try {
		return RETURN_PATHS.has(new URL(url).pathname);
	} catch {
		return true;
	}
}

/** Is this the hosted check, for the person to open? Not once it has passed, and not a page
 *  of our own dashboard. */
function isHostedCheck(started: IdentityCheckStart): boolean {
	return started.status !== 'Approved' && !isOwnPage(started.url);
}

interface IdCheckStep {
	/** Go-live as it reads after the step: again, when the check turned out not to be theirs. */
	readiness: GoLiveReadiness;
	idCheck?: IdCheckHandOver;
	next?: NextStep;
}

/**
 * The ID check, when it is the step. A signed-in person gets the hosted check. An API key
 * gets the dashboard page where the person opens it: the server opens a check for a person,
 * never for a key. For a client's business neither applies: only the client can do it, and
 * the next step names the link for them.
 */
async function idCheckStep(sdk: AgentaOS, readiness: GoLiveReadiness): Promise<IdCheckStep> {
	if (readiness.verify.next.kind !== 'id_check' || sdk.business) return { readiness };
	if (sdk.authMode === 'api-key') return { readiness, idCheck: handOver(GO_LIVE_URL) };
	let started: IdentityCheckStart;
	try {
		started = await sdk.identity.start();
	} catch (error) {
		// A session whose own business is a managed one: the server knows it is a client's.
		if (serverCodeOf(error) !== 'client_must_verify') throw error;
		return { readiness, next: clientIdCheckStep(undefined) };
	}
	if (isHostedCheck(started)) return { readiness, idCheck: handOver(started.url) };
	return { readiness: await sdk.goLive.get() };
}

export const verifySubmit = operation({
	name: 'verify.submit',
	guidance:
		'Files what the business sells and the four statements, after saving who gets paid, so the account can take live payments. Returns the verification state and the ID check: a link only the person can complete, with the line to tell them. Called again while the ID check is the step, it files nothing new and returns the same ID check. At a step where a filing is owed, a call with acceptDeclaration true files again. Needs entity (business or individual) until who gets paid is saved, url or website false, description, and acceptDeclaration true. A filing is refused until one test payment exists. Only set acceptDeclaration after the merchant has read agenta_verify_declaration.',
	title: 'Submit verification',
	effect: 'write',
	description: 'File what you sell for verification, and get your ID check link',
	input: submitInput,
	async run(sdk, input): Promise<VerifySubmitView> {
		const [readiness, onFile] = await Promise.all([
			currentReadiness(sdk),
			sdk.accountReview.details(),
		]);
		const before: Facts = { readiness, onFile, who: sdk };
		const todo = todoOf(input, before);
		const atIdCheck = readiness.verify.next.kind === 'id_check';
		if (!todo.files && !atIdCheck && !todo.names) {
			return viewOf(before, { submitted: false, reason: 'nothing_to_send' });
		}
		if (!mayAct(readiness, sdk)) {
			return viewOf(before, { submitted: false, reason: 'ask_an_owner' });
		}
		// The server exempts a filing by key from the test payment, so only a person is stopped.
		if (todo.files && sdk.authMode === 'jwt' && testPaymentOwed(readiness)) {
			return viewOf(before, { submitted: false, reason: 'test_payment_first' });
		}
		return carryOut(sdk, writePlan(input, before, todo), before);
	},
	describe(result) {
		const { idCheck, badge, business, next } = result;
		return lines(
			firstLine(result),
			business ? `Business name: ${business.name}.` : null,
			...whereItStands(result),
			...(badge ? [BADGE_LINE, badge.snippet] : []),
			idCheck ? null : describeNext(next),
		);
	},
});

/**
 * The writes in their order, then the ID check. Who gets paid goes before what is sold, so a
 * refusal of it stops before anything is filed.
 *
 * A run that named the business or filed, and then stopped, still answers with a result: what
 * was done stays done on the server, so the caller must hear of it, and the CLI must keep the
 * new business name. Only a run that did neither answers with the bare error.
 */
async function carryOut(sdk: AgentaOS, plan: WritePlan, before: Facts): Promise<VerifySubmitView> {
	const done: { submitted: boolean; named?: NamedBusiness } = { submitted: false };
	let latest = before.readiness;
	try {
		if (plan.name) done.named = await nameBusiness(sdk, plan.name);
		if (plan.entity) await sdk.accountReview.saveEntity(plan.entity);
		if (plan.product) {
			await sdk.accountReview.submitVerification(plan.product);
			done.submitted = true;
			latest = await sdk.goLive.get();
		}
		const step = await idCheckStep(sdk, latest);
		return viewOf(
			{ ...before, readiness: step.readiness },
			{ ...done, idCheck: step.idCheck, next: step.next },
		);
	} catch (error) {
		// The page can be behind: the filing is where the server decides.
		if (serverCodeOf(error) === 'test_payment_first') {
			return viewOf(before, {
				...done,
				reason: 'test_payment_first',
				line: messageOf(error),
				next: TEST_PAYMENT_STEP,
			});
		}
		if (!done.named && !done.submitted) throw error;
		return viewOf(
			{ ...before, readiness: latest },
			{ ...done, problem: messageOf(error), next: TRY_AGAIN_STEP },
		);
	}
}

/** "Sent." for a filing. "Nothing was sent." only when the run did nothing at all: a link
 *  handed over, or a business named, speaks for itself. */
function firstLine({ verification, idCheck, business }: VerifySubmitView): string | null {
	if (verification.submitted) return 'Sent.';
	return idCheck || business ? null : 'Nothing was sent.';
}

/** The server's sentences for the outcome: the ID check to open, the test payment to make,
 *  or where the verification stands. */
function whereItStands(result: VerifySubmitView): Array<string | null> {
	const { verification, goLive, idCheck, problem } = result;
	// The run stopped part of the way: what stopped it is the news, in the sentence it came in.
	if (problem) return [problem];
	if (idCheck) {
		const asks = verification.changesRequested.map((text) => `  - ${text}`);
		return [goLive.heading, idCheck.say, idCheck.url, goLive.line, ...asks];
	}
	if (verification.reason === 'test_payment_first') return [goLive.line ?? verification.line];
	return standingLines(verification, goLive);
}

export const verifyStatus = operation({
	name: 'verify.status',
	guidance:
		'Returns where the business verification stands, in the words of the dashboard: the state, the one next step, anything we asked the merchant to change, and the reason for a hold or a rejection. Changes nothing. For the whole go-live picture use agenta_status_get.',
	title: 'Verification status',
	effect: 'read',
	description: 'Where the verification has got to',
	input: z.object({}),
	async run(sdk) {
		const readiness = await currentReadiness(sdk);
		return {
			verification: verificationView(readiness),
			goLive: pageView(readiness),
			next: nextStep(readiness, sdk),
		};
	},
	describe({ verification, goLive, next }) {
		return lines(...standingLines(verification, goLive), describeNext(next));
	},
});

export const verifyResubmit = operation({
	name: 'verify.resubmit',
	guidance:
		'Sends the verification back to us, with the application already on file, once the merchant has done what we asked. It sends only while we are waiting on the merchant for something no filing answers, such as a question answered by email. At any other time, and when the answer is a changed filing, it sends nothing and returns where the verification stands.',
	title: 'Resubmit verification',
	effect: 'write',
	description: 'Send it back to us after doing what we asked',
	input: z.object({}),
	async run(sdk) {
		const before = await sdk.goLive.get();
		// Only while we are waiting on them, and never when the answer is a filing. The server
		// takes a send-back at any time: with nothing open it puts a running review back in the
		// queue and moves the day we promised an answer by; with an ask on something filed it
		// closes the ask unanswered. The dashboard offers its send-back in the same case only.
		const sends =
			before.verify.next.kind === 'answer_asks' && !filingOwed(before) && mayAct(before, sdk);
		if (sends) await sdk.accountReview.resubmit();
		const readiness = sends ? await sdk.goLive.get() : before;
		return {
			verification: { ...verificationView(readiness), resubmitted: sends },
			goLive: pageView(readiness),
			next: nextStep(readiness, sdk),
		};
	},
	describe({ verification, goLive, next }) {
		return lines(
			verification.resubmitted
				? 'Sent back to us. Nothing was retyped: the application already on file was reused.'
				: 'Nothing was sent.',
			...standingLines(verification, goLive),
			describeNext(next),
		);
	},
});

export const VERIFY: OperationGroup = {
	name: 'verify',
	description: 'Business verification, so the merchant can accept live payments',
	operations: [verifySubmit, verifyStatus, verifyResubmit, verifyDeclaration],
};
