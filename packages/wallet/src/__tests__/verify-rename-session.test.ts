import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applySideEffect } from '../cli/side-effects.js';
import { getSessionOrg, storeSessionOrg } from '../lib/session-store.js';
import { type VerifySubmitView, verifySubmit } from '../ops/verify.js';

// The real store is the file in the user's home directory: a test never touches it.
vi.mock('../lib/session-store.js', () => ({
	getSessionOrg: vi.fn(),
	storeSessionOrg: vi.fn(),
}));

/**
 * The CLI keeps the business name with the session, to say who is signed in. A rename by
 * `verify submit` must reach it, or `agenta status` keeps naming the business by the sign-up
 * email after the server stopped doing so.
 */

function resultOf(business?: VerifySubmitView['business']): VerifySubmitView {
	return {
		verification: {
			state: 'in_review',
			step: 'id_check',
			label: 'ID check needed',
			line: '',
			heldReason: null,
			rejectReason: null,
			cooldownUntil: null,
			changesRequested: [],
			submitted: true,
		},
		goLive: { heading: '', line: null },
		...(business ? { business } : {}),
	};
}

describe('verify submit — the business name kept with the session', () => {
	beforeEach(() => {
		vi.mocked(storeSessionOrg).mockReset();
		vi.mocked(getSessionOrg).mockResolvedValue({ orgId: 'org_1', orgName: 'founder@acme.example' });
	});

	it('takes the new name when this run named the session business', async () => {
		await applySideEffect(verifySubmit, {}, resultOf({ id: 'org_1', name: 'Acme' }));

		expect(storeSessionOrg).toHaveBeenCalledWith({ orgId: 'org_1', orgName: 'Acme' });
	});

	// With --business the rename was a managed business's: the session still names its own.
	it('leaves the session alone when another business was named', async () => {
		await applySideEffect(verifySubmit, {}, resultOf({ id: 'biz_9', name: 'Client Co' }));

		expect(storeSessionOrg).not.toHaveBeenCalled();
	});

	it('leaves the session alone when nothing was named', async () => {
		await applySideEffect(verifySubmit, {}, resultOf());

		expect(storeSessionOrg).not.toHaveBeenCalled();
	});

	it('returns the result unchanged', async () => {
		const result = resultOf({ id: 'org_1', name: 'Acme' });

		expect(await applySideEffect(verifySubmit, {}, result)).toBe(result);
	});
});
