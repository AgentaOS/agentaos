// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { AgentaOS } from '../client.js';

afterEach(() => vi.unstubAllGlobals());

function stub(status = 200, answer: unknown = { recorded: true }) {
	const send = vi.fn(async (_url: string, _init?: RequestInit) =>
		Response.json(answer, { status }),
	);
	vi.stubGlobal('fetch', send);
	const agentaos = new AgentaOS('sk_test_key', { baseUrl: 'https://api.example.com' });
	const sent = () => {
		const [url, init] = send.mock.calls[0] ?? [];
		return { path: new URL(url ?? '').pathname, method: init?.method, body: init?.body };
	};
	return { agentaos, sent };
}

it('reports what a buyer did with a checkout', async () => {
	const { agentaos, sent } = stub();
	const use = { checkoutId: 'chk_1', event: 'content.opened', item: 'Lesson 1' } as const;
	expect(await agentaos.shield.capture(use)).toEqual({ recorded: true });
	expect(sent()).toEqual({
		path: '/api/v1/gateway/shield',
		method: 'POST',
		body: JSON.stringify(use),
	});
});

it('names the purchase with one field, for a checkout or a subscription, and sends its details', async () => {
	const { agentaos, sent } = stub();
	const use = {
		purchaseId: 'mZrESFyR7RC9RPsJfZCVkg',
		event: 'feature.used',
		item: 'Export',
		properties: { format: 'pdf', pages: 12, first_time: true },
	} as const;
	expect(await agentaos.shield.capture(use)).toEqual({ recorded: true });
	expect(sent().body).toBe(JSON.stringify(use));
});

it('reports what a subscriber did', async () => {
	const { agentaos, sent } = stub();
	await agentaos.shield.capture({ subscriptionId: 'sub-1', event: 'feature.used' });
	expect(sent().body).toBe('{"subscriptionId":"sub-1","event":"feature.used"}');
});

it('tells the caller about a purchase that is not paid', async () => {
	const { agentaos } = stub(409, { statusCode: 409, message: 'This purchase is not paid yet.' });
	await expect(
		agentaos.shield.capture({ checkoutId: 'chk_1', event: 'content.opened' }),
	).rejects.toThrow('This purchase is not paid yet.');
});

it('takes one of the nine names and one purchase', () => {
	const { agentaos } = stub();
	const { capture } = agentaos.shield;
	type Use = Parameters<typeof capture>[0];
	// @ts-expect-error a name that does not exist
	const unknown: Use = { checkoutId: 'chk_1', event: 'lesson.opened' };
	// @ts-expect-error two purchases
	const two: Use = { checkoutId: 'chk_1', subscriptionId: 'sub-1', event: 'content.opened' };
	// @ts-expect-error no purchase
	const none: Use = { event: 'content.opened' };
	// @ts-expect-error a purchase named twice
	const twice: Use = { purchaseId: 'chk_1', checkoutId: 'chk_1', event: 'content.opened' };
	// @ts-expect-error a detail that is a list
	const list: Use = { purchaseId: 'chk_1', event: 'content.opened', properties: { files: ['a'] } };
	expect([unknown, two, none, twice, list]).toHaveLength(5);
});
