import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Env } from '../env.js';
import { handleMcp } from '../mcp.js';

const EXPECTED_TOOLS = [
	'agenta_status_get',
	'agenta_audit_request',
	'agenta_audit_show',
	'agenta_verify_declaration',
	'agenta_verify_submit',
	'agenta_verify_status',
	'agenta_verify_resubmit',
	'agenta_products_create',
	'agenta_products_list',
	'agenta_pay_checkout',
	'agenta_pay_get',
	'agenta_pay_list',
	'agenta_subscriptions_list',
	'agenta_subscriptions_cancel',
	'agenta_subscriptions_change_plan',
	'agenta_subscriptions_credit',
	'agenta_subscriptions_credits',
	'agenta_discounts_create',
	'agenta_discounts_list',
	'agenta_discounts_show',
	'agenta_discounts_archive',
	'agenta_customers_list',
	'agenta_invoices_list',
	'agenta_invoices_receipt',
	'agenta_invoices_send_receipt',
	'agenta_businesses_list',
	'agenta_businesses_get',
	'agenta_businesses_create',
	'agenta_businesses_invite',
	'agenta_businesses_revoke_invite',
	'agenta_businesses_id_link',
];

const env = {
	AGENTAOS_API_URL: 'http://api.test',
	MCP_PUBLIC_URL: 'http://mcp.test',
} as Env;

/** The transport answers JSON or SSE depending on negotiation; read either. */
async function readJsonRpcResult(response: Response): Promise<{ tools: { name: string }[] }> {
	const body = await response.text();
	const contentType = response.headers.get('content-type') ?? '';
	const payload = contentType.includes('text/event-stream')
		? (body
				.split('\n')
				.find((line) => line.startsWith('data:'))
				?.slice('data:'.length)
				.trim() ?? '')
		: body;
	return JSON.parse(payload).result;
}

describe('remote MCP endpoint', () => {
	it('tells the assistant to set up Dispute Shield where the app gives access', async () => {
		const request = new Request('http://mcp.test/mcp', {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				accept: 'application/json, text/event-stream',
			},
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: 1,
				method: 'initialize',
				params: {
					protocolVersion: '2025-03-26',
					capabilities: {},
					clientInfo: { name: 'test', version: '1' },
				},
			}),
		});
		const response = await handleMcp(request, env, {
			apiKey: 'sk_test_dummy',
			keyPrefix: 'sk_test_dumm',
			mode: 'test',
		});
		const { result } = JSON.parse(await response.text());
		expect(result.instructions).toContain('agentaos.shield.capture');
		// Each of the nine events comes with the moment to send it, so the assistant can place the call.
		expect(result.instructions).toContain('feature.used (the buyer uses a paid feature');
		expect(result.instructions).toContain('work.accepted (the buyer approves the work)');
		expect(result.instructions).toContain('access.granted alone does not show use');
	});

	it('turns the server-initiated SSE stream down instead of holding one open', async () => {
		// The stream this GET asks for is the one that put the Worker in a reconnect loop.
		const request = new Request('http://mcp.test/mcp', {
			method: 'GET',
			headers: { accept: 'text/event-stream' },
		});

		const response = await handleMcp(request, env, {
			apiKey: 'sk_test_dummy',
			keyPrefix: 'sk_test_dumm',
			mode: 'test',
		});

		expect(response.status).toBe(405);
		expect(response.headers.get('allow')).toBe('POST');
		// No body and no content type: nothing for the client to hold open.
		expect(response.headers.get('content-type')).toBeNull();
	});

	it('lists every merchant operation as a tool for a connection', async () => {
		const request = new Request('http://mcp.test/mcp', {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				accept: 'application/json, text/event-stream',
			},
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
		});

		const response = await handleMcp(request, env, {
			apiKey: 'sk_test_dummy',
			keyPrefix: 'sk_test_dumm',
			mode: 'test',
		});

		expect(response.status).toBe(200);
		const { tools } = await readJsonRpcResult(response);
		expect(tools.map((t) => t.name).sort()).toEqual([...EXPECTED_TOOLS].sort());
	});

	// Connect (PRD §6.1 R9-3): a tool called with `business` acts for that business upstream —
	// on the hosted connector too, never silently as the platform.
	it('a tool called with business sends AgentaOS-Account to the API', async () => {
		const seen: Array<string | null> = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (_url: string, init?: RequestInit) => {
				seen.push(((init?.headers ?? {}) as Record<string, string>)['agentaos-account'] ?? null);
				return new Response(JSON.stringify({ items: [], total: 0, hasMore: false }), {
					status: 200,
					headers: { 'content-type': 'application/json' },
				});
			}),
		);
		const call = (args: Record<string, unknown>) =>
			handleMcp(
				new Request('http://mcp.test/mcp', {
					method: 'POST',
					headers: {
						'content-type': 'application/json',
						accept: 'application/json, text/event-stream',
					},
					body: JSON.stringify({
						jsonrpc: '2.0',
						id: 2,
						method: 'tools/call',
						params: { name: 'agenta_products_list', arguments: args },
					}),
				}),
				env,
				{ apiKey: 'sk_test_dummy', keyPrefix: 'sk_test_dumm', mode: 'test' },
			);

		await (await call({ business: 'biz_1' })).text();
		await (await call({})).text();

		expect(seen).toEqual(['biz_1', null]);
	});
});

afterEach(() => vi.unstubAllGlobals());
