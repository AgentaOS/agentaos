import { writeFileSync } from 'node:fs';
import type { z } from 'zod';
import { getSessionOrg, storeSessionOrg } from '../lib/session-store.js';
import { auditShow } from '../ops/audit.js';
import { invoicesReceipt } from '../ops/invoices.js';
import type { Operation, OperationInput } from '../ops/types.js';
import { verifySubmit } from '../ops/verify.js';

/**
 * What only a CLI can do with a result: write a file next to the merchant, and keep what it
 * stores about the session true. The operations return the bytes, the link or the new name;
 * this layer saves them, so `describe` can name the file and the next command names the
 * business right.
 */

interface SideEffect<I extends OperationInput = OperationInput, O = unknown> {
	op: Operation<I, O>;
	apply(input: z.infer<I>, result: O): Promise<O>;
}

function sideEffect<I extends OperationInput, O>(
	op: Operation<I, O>,
	apply: (input: z.infer<I>, result: O) => Promise<O>,
): SideEffect<I, O> {
	return { op, apply };
}

/** Saving is the point of asking, so it is the default. Only ever the
 *  merchant's OWN report, from the URL the server just handed us. */
const saveAuditReport = sideEffect(auditShow, async (input, result) => {
	const reportUrl = result.audit.reportUrl;
	if (!input.download || !reportUrl) return result;
	const savedTo = input.output ?? './revenue-audit.pdf';
	const res = await fetch(reportUrl, { signal: AbortSignal.timeout(30_000) });
	if (!res.ok) throw new Error(`Could not download the report (${res.status}).`);
	writeFileSync(savedTo, Buffer.from(await res.arrayBuffer()));
	return { audit: { ...result.audit, savedTo } };
});

const saveReceipt = sideEffect(invoicesReceipt, async (input, result) => {
	const saved = input.output ?? `./receipt-${input.id}.pdf`;
	writeFileSync(saved, Buffer.from(result.pdfBase64 ?? '', 'base64'));
	return { ...result, pdfBase64: null, saved };
});

/**
 * The CLI keeps the business name with the session, to say who is signed in. A rename by
 * `verify submit` reaches it here. Only the session's own business: one renamed with
 * `--business` is a managed business, which the session does not name.
 */
const rememberBusinessName = sideEffect(verifySubmit, async (_input, result) => {
	const named = result.business;
	if (!named) return result;
	const session = await getSessionOrg();
	if (session?.orgId === named.id) {
		await storeSessionOrg({ orgId: named.id, orgName: named.name });
	}
	return result;
});

const SIDE_EFFECTS: readonly SideEffect[] = [saveAuditReport, saveReceipt, rememberBusinessName];

export async function applySideEffect(
	op: Operation,
	input: Record<string, unknown>,
	result: unknown,
): Promise<unknown> {
	const effect = SIDE_EFFECTS.find((candidate) => candidate.op === op);
	return effect ? effect.apply(input, result) : result;
}
