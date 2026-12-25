// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentaOS } from '../client.js';

interface FetchCall {
	url: string;
	method?: string;
	headers: Record<string, string>;
	body?: string;
}

/** Capture method + url + body of each call and return a scripted response body. */
function stubRoutes(responseBody: unknown = { ok: true }, status = 200): FetchCall[] {
	const calls: FetchCall[] = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init?: RequestInit) => {
			calls.push({
				url: String(url),
				method: init?.method,
				headers: (init?.headers ?? {}) as Record<string, string>,
				body: init?.body as string | undefined,
			});
			const isText = typeof responseBody === 'string';
			return new Response(isText ? (responseBody as string) : JSON.stringify(responseBody), {
				status,
				headers: isText ? {} : { 'content-type': 'application/json' },
			});
		}),
	);
	return calls;
}

function client(): AgentaOS {
	return new AgentaOS('sk_test_key', { baseUrl: 'https://api.example.com' });
}

function pathOf(call: FetchCall | undefined): string {
	return new URL(call?.url ?? '').pathname;
}

afterEach(() => vi.unstubAllGlobals());

describe('checkouts', () => {
	it('create → POST /api/v1/gateway/sessions', async () => {
		const calls = stubRoutes();
		await client().checkouts.create({ amount: 10 });
		expect(calls[0]?.method).toBe('POST');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/sessions');
	});

	it('list → GET /api/v1/gateway/sessions with query params', async () => {
		const calls = stubRoutes({ items: [], total: 0, has_more: false });
		await client().checkouts.list({ status: 'open', limit: 5, offset: 10 });
		const url = new URL(calls[0]?.url ?? '');
		expect(calls[0]?.method).toBe('GET');
		expect(url.pathname).toBe('/api/v1/gateway/sessions');
		expect(url.searchParams.get('status')).toBe('open');
		expect(url.searchParams.get('limit')).toBe('5');
		expect(url.searchParams.get('offset')).toBe('10');
	});

	it('retrieve → GET /api/v1/gateway/sessions/:id', async () => {
		const calls = stubRoutes();
		await client().checkouts.retrieve('sess_123');
		expect(calls[0]?.method).toBe('GET');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/sessions/sess_123');
	});

	it('cancel → POST /api/v1/gateway/sessions/:id/cancel', async () => {
		const calls = stubRoutes();
		await client().checkouts.cancel('sess_123');
		expect(calls[0]?.method).toBe('POST');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/sessions/sess_123/cancel');
	});

	it('camelizes the create response', async () => {
		stubRoutes({ id: 'sess_1', seller_mode: 'mor', payment_link_id: 'pl_1' });
		const checkout = await client().checkouts.create({ amount: 10 });
		expect(checkout).toMatchObject({ sellerMode: 'mor', paymentLinkId: 'pl_1' });
	});
});

describe('paymentLinks', () => {
	it('create → POST /api/v1/gateway/payment-links', async () => {
		const calls = stubRoutes();
		await client().paymentLinks.create({ amount: 29.99 });
		expect(calls[0]?.method).toBe('POST');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/payment-links');
	});

	it('list → GET /api/v1/gateway/payment-links with pagination params', async () => {
		const calls = stubRoutes({ items: [], total: 0, has_more: false });
		await client().paymentLinks.list({ limit: 25, offset: 50 });
		const url = new URL(calls[0]?.url ?? '');
		expect(calls[0]?.method).toBe('GET');
		expect(url.pathname).toBe('/api/v1/gateway/payment-links');
		expect(url.searchParams.get('limit')).toBe('25');
		expect(url.searchParams.get('offset')).toBe('50');
	});

	it('retrieve → GET /api/v1/gateway/payment-links/:id', async () => {
		const calls = stubRoutes();
		await client().paymentLinks.retrieve('pl_9');
		expect(calls[0]?.method).toBe('GET');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/payment-links/pl_9');
	});

	it('cancel → DELETE /api/v1/gateway/payment-links/:id', async () => {
		const calls = stubRoutes();
		await client().paymentLinks.cancel('pl_9');
		expect(calls[0]?.method).toBe('DELETE');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/payment-links/pl_9');
	});

	it('camelizes the create response, including name and image_url', async () => {
		stubRoutes({ id: 'pl_1', name: 'Pro Plan', image_url: 'https://cdn.example.com/pro-plan.png' });
		const link = await client().paymentLinks.create({ amount: 29.99 });
		expect(link).toMatchObject({
			name: 'Pro Plan',
			imageUrl: 'https://cdn.example.com/pro-plan.png',
		});
	});
});

describe('transactions', () => {
	it('list → GET /api/v1/gateway/all-transactions with filter params', async () => {
		const calls = stubRoutes({ items: [], total: 0, has_more: false });
		await client().transactions.list({
			direction: 'inbound',
			from: '2026-01-01',
			to: '2026-02-01',
			limit: 20,
		});
		const url = new URL(calls[0]?.url ?? '');
		expect(calls[0]?.method).toBe('GET');
		expect(url.pathname).toBe('/api/v1/gateway/all-transactions');
		expect(url.searchParams.get('direction')).toBe('inbound');
		expect(url.searchParams.get('from')).toBe('2026-01-01');
		expect(url.searchParams.get('to')).toBe('2026-02-01');
		expect(url.searchParams.get('limit')).toBe('20');
	});

	it('camelizes list items in the response', async () => {
		stubRoutes({
			items: [{ id: 't1', payer_address: '0xabc', settlement_token: 'EURC' }],
			total: 1,
			has_more: false,
		});
		const page = await client().transactions.list();
		expect(page.hasMore).toBe(false);
		expect(page.items[0]).toMatchObject({ payerAddress: '0xabc', settlementToken: 'EURC' });
	});
});

describe('invoices', () => {
	it('list → GET /api/v1/gateway/invoices with status filter', async () => {
		const calls = stubRoutes({ items: [], total: 0, has_more: false });
		await client().invoices.list({ status: 'issued', from: '2026-01-01', to: '2026-02-01' });
		const url = new URL(calls[0]?.url ?? '');
		expect(calls[0]?.method).toBe('GET');
		expect(url.pathname).toBe('/api/v1/gateway/invoices');
		expect(url.searchParams.get('status')).toBe('issued');
	});

	it('retrieve → GET /api/v1/gateway/invoices/:id', async () => {
		const calls = stubRoutes();
		await client().invoices.retrieve('inv_5');
		expect(calls[0]?.method).toBe('GET');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/invoices/inv_5');
	});

	it('void → POST /api/v1/gateway/invoices/:id/void', async () => {
		const calls = stubRoutes();
		await client().invoices.void('inv_5');
		expect(calls[0]?.method).toBe('POST');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/invoices/inv_5/void');
	});

	it('downloadPdf → GET /api/v1/gateway/invoices/:id/pdf returning a Buffer', async () => {
		const calls = stubRoutes('%PDF-1.7 bytes');
		const buffer = await client().invoices.downloadPdf('inv_5');
		expect(calls[0]?.method).toBe('GET');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/invoices/inv_5/pdf');
		expect(Buffer.isBuffer(buffer)).toBe(true);
		expect(buffer.toString('utf-8')).toBe('%PDF-1.7 bytes');
	});

	it('downloadStatement → GET /api/v1/gateway/invoices/statement with from/to', async () => {
		const calls = stubRoutes('statement-bytes');
		await client().invoices.downloadStatement({ from: '2026-01-01', to: '2026-03-01' });
		const url = new URL(calls[0]?.url ?? '');
		expect(calls[0]?.method).toBe('GET');
		expect(url.pathname).toBe('/api/v1/gateway/invoices/statement');
		expect(url.searchParams.get('from')).toBe('2026-01-01');
		expect(url.searchParams.get('to')).toBe('2026-03-01');
	});

	it('exportCsv → GET /api/v1/gateway/invoices/export returning raw text', async () => {
		const calls = stubRoutes('number,amount\nINV-1,100');
		const csv = await client().invoices.exportCsv({ status: 'issued' });
		const url = new URL(calls[0]?.url ?? '');
		expect(calls[0]?.method).toBe('GET');
		expect(url.pathname).toBe('/api/v1/gateway/invoices/export');
		expect(url.searchParams.get('status')).toBe('issued');
		expect(csv).toBe('number,amount\nINV-1,100');
	});

	it('getReceipt → GET /api/v1/gateway/invoices/:id/receipt returning a Buffer', async () => {
		const calls = stubRoutes('%PDF-receipt-bytes');
		const buffer = await client().invoices.getReceipt('inv_5');
		expect(calls[0]?.method).toBe('GET');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/invoices/inv_5/receipt');
		expect(Buffer.isBuffer(buffer)).toBe(true);
		expect(buffer.toString('utf-8')).toBe('%PDF-receipt-bytes');
	});

	it('sendReceipt → POST /api/v1/gateway/invoices/:id/send-receipt (camelized)', async () => {
		const calls = stubRoutes({ ok: true, sent_to: 'buyer@example.com' });
		const res = await client().invoices.sendReceipt('inv_5');
		expect(calls[0]?.method).toBe('POST');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/invoices/inv_5/send-receipt');
		expect(res).toMatchObject({ ok: true, sentTo: 'buyer@example.com' });
	});
});

describe('subscriptions', () => {
	it('list → GET /api/v1/gateway/subscriptions with pagination params, returning a camelized envelope', async () => {
		const calls = stubRoutes({
			items: [
				{
					id: 'sub_1',
					customer_email: 'a@b.com',
					unit_amount_minor: 1999,
					current_period_end: '2026-09-01T00:00:00Z',
					stripe_subscription_id: 'sub_x',
				},
			],
			total: 1,
			has_more: false,
		});
		const page = await client().subscriptions.list({ limit: 5, offset: 10 });
		const url = new URL(calls[0]?.url ?? '');
		expect(calls[0]?.method).toBe('GET');
		expect(url.pathname).toBe('/api/v1/gateway/subscriptions');
		expect(url.searchParams.get('limit')).toBe('5');
		expect(url.searchParams.get('offset')).toBe('10');
		expect(page.total).toBe(1);
		expect(page.hasMore).toBe(false);
		expect(page.items[0]).toMatchObject({
			customerEmail: 'a@b.com',
			unitAmountMinor: 1999,
			currentPeriodEnd: '2026-09-01T00:00:00Z',
			stripeSubscriptionId: 'sub_x',
		});
	});

	it('cancel → POST /api/v1/gateway/subscriptions/:id/cancel with atPeriodEnd:true by default', async () => {
		const calls = stubRoutes({ status: 'active', cancel_at_period_end: true });
		const res = await client().subscriptions.cancel('sub_1');
		expect(calls[0]?.method).toBe('POST');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/subscriptions/sub_1/cancel');
		expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({ atPeriodEnd: true });
		expect(res).toMatchObject({ cancelAtPeriodEnd: true });
	});

	it('cancel({ atPeriodEnd: false }) → sends the immediate-cancel body', async () => {
		const calls = stubRoutes({ status: 'canceled', cancel_at_period_end: false });
		await client().subscriptions.cancel('sub_1', { atPeriodEnd: false });
		expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({ atPeriodEnd: false });
	});

	it('previewPlanChange → GET …/plan-change/preview?targetLinkId=… and returns the quote', async () => {
		const calls = stubRoutes({
			direction: 'upgrade',
			currency: 'eur',
			due_today_minor: 1234,
			due_today_vat_minor: 239,
			effective_at: '2026-09-03T10:00:00.000Z',
			next_invoice_minor: 4900,
			next_invoice_vat_minor: 1176,
			next_invoice_at: '2026-10-03T10:45:13.000Z',
			proration_date: 1788434542,
		});
		const quote = await client().subscriptions.previewPlanChange('sub_1', 'link_2');
		const url = new URL(calls[0]?.url ?? '');
		expect(calls[0]?.method ?? 'GET').toBe('GET');
		expect(url.pathname).toBe('/api/v1/gateway/subscriptions/sub_1/plan-change/preview');
		expect(url.searchParams.get('targetLinkId')).toBe('link_2');
		expect(quote).toMatchObject({
			direction: 'upgrade',
			dueTodayMinor: 1234,
			prorationDate: 1788434542,
		});
	});

	it('changePlan → POST …/plan-change echoing the quoted prorationDate', async () => {
		const calls = stubRoutes({
			direction: 'upgrade',
			applied: true,
			status: 'active',
			unit_amount_minor: 4900,
			currency: 'eur',
		});
		const res = await client().subscriptions.changePlan('sub_1', {
			targetLinkId: 'link_2',
			prorationDate: 1788434542,
		});
		expect(calls[0]?.method).toBe('POST');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/subscriptions/sub_1/plan-change');
		expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({
			targetLinkId: 'link_2',
			prorationDate: 1788434542,
		});
		expect(res).toMatchObject({ direction: 'upgrade', applied: true, unitAmountMinor: 4900 });
	});

	it('changePlan → an upgrade the subscriber pays comes back with the page to send them to', async () => {
		const calls = stubRoutes({
			direction: 'upgrade',
			applied: false,
			payment_url: 'https://app.agentaos.ai/manage/upgrade#u1.a.b',
			expires_at: '2026-09-10T10:00:00.000Z',
			unit_amount_minor: 4900,
			currency: 'eur',
		});
		const res = await client().subscriptions.changePlan('sub_1', {
			targetLinkId: 'link_2',
			prorationDate: 1788434542,
			returnUrl: 'https://shop.example.com/account',
		});
		expect(JSON.parse(calls[0]?.body ?? '{}')).toMatchObject({
			returnUrl: 'https://shop.example.com/account',
		});
		if (res.applied) throw new Error('nothing was applied yet');
		expect(res.paymentUrl).toBe('https://app.agentaos.ai/manage/upgrade#u1.a.b');
		expect(res.expiresAt).toBe('2026-09-10T10:00:00.000Z');
	});

	it('invoices → GET /api/v1/gateway/subscriptions/:id/invoices', async () => {
		const calls = stubRoutes([
			{ id: 'inv_1', invoice_number: 'INV-2026-0001', issued_at: '2026-08-18T00:00:00Z' },
		]);
		const rows = await client().subscriptions.invoices('sub_1');
		expect(calls[0]?.method).toBe('GET');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/subscriptions/sub_1/invoices');
		expect(rows[0]).toMatchObject({
			invoiceNumber: 'INV-2026-0001',
			issuedAt: '2026-08-18T00:00:00Z',
		});
	});

	it('list({ discountCode }) → sends the code as a query filter', async () => {
		const calls = stubRoutes({ items: [], total: 0, has_more: false });
		await client().subscriptions.list({ discountCode: 'LAUNCH20' });
		expect(new URL(calls[0]?.url ?? '').searchParams.get('discountCode')).toBe('LAUNCH20');
	});

	it('list carries each row’s redeemed code through', async () => {
		stubRoutes({
			items: [{ id: 'sub_1', discount: { code: 'LAUNCH20', kind: 'discount' } }],
			total: 1,
			has_more: false,
		});
		const page = await client().subscriptions.list();
		expect(page.items[0]?.discount).toEqual({ code: 'LAUNCH20', kind: 'discount' });
	});
});

describe('subscription credits', () => {
	const granted = {
		id: 'cbtxn_1',
		amount_minor: 500,
		currency: 'eur',
		reason: 'Two days of downtime',
		credit_balance_minor: 500,
		next_invoice_minor: 1900,
		next_invoice_due_after_credit_minor: 1400,
		next_invoice_at: '2026-10-01T00:00:00.000Z',
		created_by: 'user_1',
		created_at: '2026-09-14T10:00:00.000Z',
	};

	it('credit → POST /api/v1/gateway/subscriptions/:id/credits', async () => {
		const calls = stubRoutes(granted);
		await client().subscriptions.credit('sub_1', {
			amountMinor: 500,
			reason: 'Two days of downtime',
			idempotencyKey: 'key-1',
		});
		expect(calls[0]?.method).toBe('POST');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/subscriptions/sub_1/credits');
	});

	// The key is a header, not a field: sending it in the body would make the server
	// reject the call for an unknown property and leave the retry unprotected.
	it('credit sends the caller’s key as the Idempotency-Key header, not in the body', async () => {
		const headers: Array<Record<string, string>> = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (_url: string, init?: RequestInit) => {
				headers.push(init?.headers as Record<string, string>);
				return new Response(JSON.stringify(granted), {
					status: 200,
					headers: { 'content-type': 'application/json' },
				});
			}),
		);
		await client().subscriptions.credit('sub_1', {
			amountMinor: 500,
			reason: 'Two days of downtime',
			idempotencyKey: 'key-1',
		});
		expect(headers[0]?.['idempotency-key']).toBe('key-1');
	});

	it('credit keeps amountMinor and reason in the body', async () => {
		const calls = stubRoutes(granted);
		await client().subscriptions.credit('sub_1', {
			amountMinor: 500,
			reason: 'Two days of downtime',
			idempotencyKey: 'key-1',
		});
		expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({
			amountMinor: 500,
			reason: 'Two days of downtime',
		});
	});

	it('credit camelizes the figures the merchant is shown', async () => {
		stubRoutes(granted);
		const credit = await client().subscriptions.credit('sub_1', {
			amountMinor: 500,
			reason: 'Two days of downtime',
			idempotencyKey: 'key-1',
		});
		expect(credit).toMatchObject({
			creditBalanceMinor: 500,
			nextInvoiceDueAfterCreditMinor: 1400,
		});
	});

	it('credits → GET /api/v1/gateway/subscriptions/:id/credits', async () => {
		const calls = stubRoutes({ items: [], balance_minor: 0 });
		const page = await client().subscriptions.credits('sub_1');
		expect(calls[0]?.method).toBe('GET');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/subscriptions/sub_1/credits');
		expect(page.balanceMinor).toBe(0);
	});
});

describe('discountCodes', () => {
	it('create → POST /api/v1/gateway/discount-codes with the terms', async () => {
		const calls = stubRoutes({ id: 'dc_1', code: 'LAUNCH20', kind: 'discount' });
		await client().discountCodes.create({ code: 'LAUNCH20', percentOff: 20 });
		expect(calls[0]?.method).toBe('POST');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/discount-codes');
		expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({ code: 'LAUNCH20', percentOff: 20 });
	});

	it('list → GET /api/v1/gateway/discount-codes with pagination params', async () => {
		const calls = stubRoutes({ items: [], total: 0, has_more: false });
		await client().discountCodes.list({ limit: 5, offset: 10 });
		const url = new URL(calls[0]?.url ?? '');
		expect(calls[0]?.method).toBe('GET');
		expect(url.pathname).toBe('/api/v1/gateway/discount-codes');
		expect(url.searchParams.get('limit')).toBe('5');
	});

	it('list camelizes the plan each code is limited to', async () => {
		stubRoutes({
			items: [{ id: 'dc_1', code: 'LAUNCH20', plan_link_id: 'link_1', plan_name: 'Pro' }],
			total: 1,
			has_more: false,
		});
		const page = await client().discountCodes.list();
		expect(page.items[0]).toMatchObject({ planLinkId: 'link_1', planName: 'Pro' });
	});

	it('get → GET /api/v1/gateway/discount-codes/:id, the one call that carries the terms', async () => {
		const calls = stubRoutes({
			id: 'dc_1',
			code: 'LAUNCH20',
			terms_label: '20% off',
			times_redeemed: 14,
			max_redemptions: 100,
		});
		const detail = await client().discountCodes.get('dc_1');
		expect(calls[0]?.method).toBe('GET');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/discount-codes/dc_1');
		expect(detail).toMatchObject({ termsLabel: '20% off', timesRedeemed: 14 });
	});

	it('archive → POST /api/v1/gateway/discount-codes/:id/archive', async () => {
		const calls = stubRoutes({ id: 'dc_1', code: 'LAUNCH20', active: false });
		const code = await client().discountCodes.archive('dc_1');
		expect(calls[0]?.method).toBe('POST');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/discount-codes/dc_1/archive');
		expect(code.active).toBe(false);
	});
});

describe('customers', () => {
	it('list → GET /api/v1/gateway/customers with pagination params, returning a camelized envelope', async () => {
		const calls = stubRoutes({
			items: [{ id: 'cus_1', email: 'a@b.com', vat_number: 'DE123', stripe_customer_id: 'cus_x' }],
			total: 1,
			has_more: false,
		});
		const page = await client().customers.list({ limit: 5, offset: 10 });
		const url = new URL(calls[0]?.url ?? '');
		expect(calls[0]?.method).toBe('GET');
		expect(url.pathname).toBe('/api/v1/gateway/customers');
		expect(url.searchParams.get('limit')).toBe('5');
		expect(url.searchParams.get('offset')).toBe('10');
		expect(page.total).toBe(1);
		expect(page.hasMore).toBe(false);
		expect(page.items[0]).toMatchObject({
			email: 'a@b.com',
			vatNumber: 'DE123',
			stripeCustomerId: 'cus_x',
		});
	});
});

describe('goLive', () => {
	it('get → GET /api/v1/gateway/go-live returning the readiness object as-is', async () => {
		const calls = stubRoutes({
			triedIt: true,
			verifyState: 'unverified',
			hasPayoutAccount: false,
			canGoLive: false,
			progress: { done: 1, total: 2 },
			rfi: null,
			audit: null,
		});
		const readiness = await client().goLive.get();
		expect(calls[0]?.method).toBe('GET');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/go-live');
		expect(readiness).toMatchObject({ verifyState: 'unverified', progress: { done: 1, total: 2 } });
	});
});

describe('accountReview', () => {
	const review = {
		status: 'in_review',
		entity_type: 'business',
		legal_name: 'Acme OÜ',
		registration_number: '16961316',
		tax_country: 'EE',
		address: { street: 'Sepapaja 6', city: 'Tallinn', country: 'EE' },
		product_url: 'https://acme.example',
		product_description: null,
		checklist: { prohibited_ok: true, product_category: 'saas' },
		reject_reason: null,
		cooldown_until: null,
		submitted_at: '2026-09-09T10:00:00Z',
		heldReason: null,
		rfi: null,
	};

	it('get → GET /api/v1/gateway/account-review, unwrapping and camelizing the review', async () => {
		const calls = stubRoutes({ review, prefill: { legal_name_default: null } });
		const res = await client().accountReview.get();
		expect(calls[0]?.method).toBe('GET');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/account-review');
		expect(res).toMatchObject({
			status: 'in_review',
			entityType: 'business',
			legalName: 'Acme OÜ',
			submittedAt: '2026-09-09T10:00:00Z',
			checklist: { prohibitedOk: true, productCategory: 'saas' },
		});
	});

	it('get → null when nothing is on file yet', async () => {
		stubRoutes({ review: null, prefill: { legal_name_default: null } });
		expect(await client().accountReview.get()).toBeNull();
	});

	it('get → null on 404', async () => {
		stubRoutes({ message: 'Not found' }, 404);
		expect(await client().accountReview.get()).toBeNull();
	});

	it('submit → POST /api/v1/gateway/account-review with the body untouched', async () => {
		const calls = stubRoutes({ review });
		const body = {
			entityType: 'business' as const,
			legalName: 'Acme OÜ',
			registrationNumber: '16961316',
			taxCountry: 'EE',
			address: { street: 'Sepapaja 6', city: 'Tallinn', country: 'EE' },
			productUrl: 'https://acme.example',
			displayName: 'Acme',
			checklist: {
				prohibited_ok: true,
				checklist_ack: true,
				cooldown_ack: true,
				privacy_ok: true,
				tos_ok: true,
				product_category: 'saas' as const,
				volume_band: '1k_10k' as const,
			},
		};
		const res = await client().accountReview.submit(body);
		expect(calls[0]?.method).toBe('POST');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/account-review');
		expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual(body);
		expect(res).toMatchObject({ status: 'in_review', legalName: 'Acme OÜ' });
	});

	it('resubmit → POST /api/v1/gateway/account-review/resubmit with an empty body', async () => {
		const calls = stubRoutes({ review });
		const res = await client().accountReview.resubmit();
		expect(calls[0]?.method).toBe('POST');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/account-review/resubmit');
		expect(JSON.parse(calls[0]?.body ?? 'null')).toEqual({});
		expect(res).toMatchObject({ status: 'in_review' });
	});

	it('requestAudit → POST /api/v1/gateway/account-review/audit with the product facts', async () => {
		const calls = stubRoutes({
			review: {
				...review,
				status: 'pending',
				submitted_at: null,
				checklist: { audit: { requestedAt: '2026-09-09T10:00:00Z' } },
			},
		});
		const body = {
			productUrl: 'https://acme.example',
			productDescription: 'Invoices for freelancers',
			productCategory: 'saas' as const,
			deliveryMethod: 'instant_digital' as const,
		};
		const res = await client().accountReview.requestAudit(body);
		expect(calls[0]?.method).toBe('POST');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/account-review/audit');
		expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual(body);
		expect(res).toMatchObject({
			submittedAt: null,
			checklist: { audit: { requestedAt: '2026-09-09T10:00:00Z' } },
		});
	});

	it('details → the review with who gets paid, the badge and the account country', async () => {
		const calls = stubRoutes({
			review: { ...review, paid_as_chosen: true, paid_as_locked: false },
			badge: { token: 'tok_1', snippet: '<a>light</a>', snippetDark: '<a>dark</a>' },
			prefill: { legal_name_default: null, tax_country_default: 'EE', address_default: null },
		});
		const res = await client().accountReview.details();
		expect(calls[0]?.method).toBe('GET');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/account-review');
		expect(res.review).toMatchObject({ paidAsChosen: true, paidAsLocked: false });
		expect(res.badge).toEqual({
			token: 'tok_1',
			snippet: '<a>light</a>',
			snippetDark: '<a>dark</a>',
		});
		expect(res.prefill.taxCountryDefault).toBe('EE');
	});

	it('details → a null review when nothing is on file yet, with the badge all the same', async () => {
		stubRoutes({
			review: null,
			badge: { token: 'tok_1', snippet: '<a>light</a>', snippetDark: '<a>dark</a>' },
			prefill: { legal_name_default: null, tax_country_default: null, address_default: null },
		});
		const res = await client().accountReview.details();
		expect(res.review).toBeNull();
		expect(res.badge.snippet).toBe('<a>light</a>');
	});

	it('saveEntity → POST /api/v1/gateway/account-review/entity with the body untouched', async () => {
		const calls = stubRoutes({ review });
		const body = { entityType: 'individual' as const, country: 'MK', taxNumber: '4030000000000' };
		const res = await client().accountReview.saveEntity(body);
		expect(calls[0]?.method).toBe('POST');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/account-review/entity');
		expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual(body);
		expect(res).toMatchObject({ status: 'in_review' });
	});

	it('submitVerification → POST /api/v1/gateway/account-review/verify with the body untouched', async () => {
		const calls = stubRoutes({ review });
		const body = {
			productSource: 'page' as const,
			productUrl: 'https://acme.example',
			productDescription: 'Invoices for freelancers',
			productCategory: 'saas',
			declarationAccepted: true as const,
		};
		const res = await client().accountReview.submitVerification(body);
		expect(calls[0]?.method).toBe('POST');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/account-review/verify');
		expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual(body);
		expect(res).toMatchObject({ status: 'in_review' });
	});
});

describe('identity', () => {
	it('start → POST /api/v1/gateway/identity/start, as live, with an empty body', async () => {
		const calls = stubRoutes({
			sessionId: 's_1',
			url: 'https://verify.example/s_1',
			status: 'Not Started',
		});
		const res = await sessionClient('org_1').identity.start();
		expect(calls[0]?.method).toBe('POST');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/identity/start');
		expect(calls[0]?.headers['x-environment']).toBe('live');
		expect(JSON.parse(calls[0]?.body ?? 'null')).toEqual({});
		expect(res).toEqual({
			sessionId: 's_1',
			url: 'https://verify.example/s_1',
			status: 'Not Started',
		});
	});

	it('get → GET /api/v1/gateway/identity, as live', async () => {
		const calls = stubRoutes({
			verified: false,
			verifiedAt: null,
			status: 'In Progress',
			inProgress: true,
			inReview: false,
			declined: false,
			blocked: false,
		});
		const res = await sessionClient('org_1').identity.get();
		expect(calls[0]?.method).toBe('GET');
		expect(pathOf(calls[0])).toBe('/api/v1/gateway/identity');
		expect(calls[0]?.headers['x-environment']).toBe('live');
		expect(res).toMatchObject({ verified: false, inProgress: true, inReview: false });
	});
});

describe('orgs', () => {
	it('update → PATCH /api/v1/orgs/<the session business> with the name only', async () => {
		const calls = stubRoutes({ id: 'org_1', name: 'Acme' });
		const res = await sessionClient('org_1').orgs.update({ name: 'Acme' });
		expect(calls[0]?.method).toBe('PATCH');
		expect(pathOf(calls[0])).toBe('/api/v1/orgs/org_1');
		expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({ name: 'Acme' });
		expect(res).toMatchObject({ id: 'org_1', name: 'Acme' });
	});

	it('update → the managed business when the client acts for one', async () => {
		const calls = stubRoutes({ id: 'biz_9', name: 'Client Co' });
		const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1XzEifQ.c2ln';
		const acting = new AgentaOS(jwt, {
			baseUrl: 'https://api.example.com',
			orgId: 'org_1',
			business: 'biz_9',
		});
		await acting.orgs.update({ name: 'Client Co' });
		expect(pathOf(calls[0])).toBe('/api/v1/orgs/biz_9');
	});

	it('update → refuses an API key acting as itself, before any request', async () => {
		const calls = stubRoutes();
		await expect(client().orgs.update({ name: 'Acme' })).rejects.toThrow(/business id/);
		expect(calls).toHaveLength(0);
	});
});

function sessionClient(orgId?: string): AgentaOS {
	const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1XzEifQ.c2ln';
	return new AgentaOS(jwt, { baseUrl: 'https://api.example.com', orgId });
}

describe('orgId option', () => {
	it('never sends orgId for an API key, even when the option is set', async () => {
		const calls = stubRoutes({ 'GET /api/v1/gateway/customers': { items: [], total: 0 } });
		const client = new AgentaOS('sk_test_abc123', {
			baseUrl: 'https://api.example.com',
			orgId: 'org_1',
		});
		await client.customers.list({ limit: 1 });
		expect(calls[0]?.url).not.toContain('orgId');
	});

	it('appends orgId to every request, reads and writes alike, when set', async () => {
		const calls = stubRoutes({ items: [], total: 0, has_more: false });
		const client = sessionClient('org_7');
		await client.goLive.get();
		await client.paymentLinks.list({ limit: 5 });
		await client.subscriptions.cancel('sub_1');
		expect(calls.map((call) => new URL(call.url).searchParams.get('orgId'))).toEqual([
			'org_7',
			'org_7',
			'org_7',
		]);
	});

	it('sends no orgId when the option is absent', async () => {
		const calls = stubRoutes({ items: [], total: 0, has_more: false });
		await sessionClient().customers.list({ limit: 5 });
		expect(new URL(calls[0]?.url ?? '').searchParams.has('orgId')).toBe(false);
	});
});
