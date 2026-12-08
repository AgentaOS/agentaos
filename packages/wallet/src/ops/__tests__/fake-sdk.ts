import type {
	AccountReviewDetails,
	AgentaOS,
	GoLiveReadiness,
	IdentityCheck,
	IdentityCheckStart,
} from '@agentaos/pay';
import { details } from './fixtures.js';

/** One call the operation made on the SDK: its name and what it sent. */
export type Call = [name: string, body?: unknown];

export interface Script {
	/** What `goLive.get()` answers, read by read. The last one repeats. */
	readiness: GoLiveReadiness[];
	details?: AccountReviewDetails;
	/** What `identity.start()` answers, or the refusal it throws. */
	start?: IdentityCheckStart | Error;
	identity?: IdentityCheck | Error;
	/** A call that the server refuses, by name. */
	refuse?: Partial<Record<string, Error>>;
	authMode?: AgentaOS['authMode'];
	/** The managed business the client acts for (`--business`). */
	business?: string;
}

/** A refusal as the SDK throws it: the server's sentence and its own code. */
export function refusal(serverCode: string, message: string): Error {
	return Object.assign(new Error(message), { serverCode });
}

const NOT_STARTED: IdentityCheck = {
	verified: false,
	verifiedAt: null,
	status: null,
	inProgress: false,
	inReview: false,
	declined: false,
	blocked: false,
};

/**
 * An SDK that records every call in order and answers from the script. Only the calls the
 * verification operations may make exist: any other call is a TypeError, so a test fails on a
 * call nobody planned.
 */
export function fakeSdk(script: Script): { sdk: AgentaOS; calls: Call[] } {
	const calls: Call[] = [];
	let reads = 0;
	const answer = <T>(name: string, body: unknown, value: T): T => {
		calls.push(body === undefined ? [name] : [name, body]);
		const refused = script.refuse?.[name];
		if (refused) throw refused;
		if (value instanceof Error) throw value;
		return value;
	};
	const sdk = {
		authMode: script.authMode ?? 'jwt',
		business: script.business,
		goLive: {
			get: async () => {
				const index = Math.min(reads, script.readiness.length - 1);
				reads += 1;
				return answer('goLive.get', undefined, script.readiness[index] as GoLiveReadiness);
			},
		},
		accountReview: {
			details: async () => answer('accountReview.details', undefined, script.details ?? details()),
			saveEntity: async (body: unknown) => answer('accountReview.saveEntity', body, {}),
			submitVerification: async (body: unknown) =>
				answer('accountReview.submitVerification', body, {}),
			resubmit: async () => answer('accountReview.resubmit', undefined, {}),
		},
		identity: {
			start: async () =>
				answer(
					'identity.start',
					undefined,
					script.start ?? {
						sessionId: 's_1',
						url: 'https://verify.didit.me/session/s_1',
						status: 'Not Started',
					},
				),
			get: async () => answer('identity.get', undefined, script.identity ?? NOT_STARTED),
		},
		orgs: {
			update: async (body: { name: string }) =>
				answer('orgs.update', body, { id: 'org_1', name: body.name }),
		},
	};
	return { sdk: sdk as unknown as AgentaOS, calls };
}

/** The names of the calls that changed something. */
export function writes(calls: Call[]): string[] {
	return calls.map(([name]) => name).filter((name) => !READS.has(name));
}

const READS = new Set(['goLive.get', 'accountReview.details', 'identity.get']);
