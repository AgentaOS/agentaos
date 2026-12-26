import type { Command } from 'commander';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { subscriptionsChangePlan } from '../ops/subscriptions.js';

const quote = {
	direction: 'upgrade',
	currency: 'eur',
	dueTodayMinor: 1234,
	dueTodayVatMinor: 239,
	effectiveAt: '2026-09-03T10:00:00.000Z',
	nextInvoiceMinor: 4900,
	nextInvoiceVatMinor: 1176,
	nextInvoiceAt: '2026-10-03T10:45:13.000Z',
	prorationDate: 1788434542,
	requiresBuyerConfirmation: false,
};

const previewPlanChange = vi.fn(async () => quote);
const chargedNow = {
	direction: 'upgrade',
	applied: true,
	status: 'active',
	unitAmountMinor: 4900,
	currency: 'eur',
} as const;
const paidBySubscriber = {
	direction: 'upgrade',
	applied: false,
	paymentUrl: 'https://app.agentaos.ai/manage/upgrade#u1.a.b',
	expiresAt: '2026-09-10T10:00:00.000Z',
	unitAmountMinor: 4900,
	currency: 'eur',
} as const;
const changePlan = vi.fn(async (): Promise<object> => chargedNow);

vi.mock('@agentaos/pay', () => ({
	AgentaOS: class {
		subscriptions = { previewPlanChange, changePlan };
	},
}));

vi.mock('../lib/ensure-session.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('../lib/ensure-session.js')>()),
	ensureSession: async () => ({ ok: true, token: 't', serverUrl: 'https://api.example.com' }),
}));

function exitOverrideAll(command: Command): Command {
	command.exitOverride();
	for (const subcommand of command.commands) exitOverrideAll(subcommand);
	return command;
}

/**
 * Fresh command tree per run. The command objects are module singletons and
 * commander keeps parsed option values on them, so a `--dry-run` from one run
 * would leak into the next.
 */
async function run(args: string[]): Promise<string> {
	vi.resetModules();
	const { buildProgram } = await import('../cli/index.js');
	const lines: string[] = [];
	const stdout = vi.spyOn(console, 'log').mockImplementation((line: string) => {
		lines.push(String(line));
	});
	process.exitCode = 0;
	try {
		await exitOverrideAll(buildProgram()).parseAsync(args, { from: 'user' });
	} finally {
		stdout.mockRestore();
	}
	return lines.join('\n');
}

describe('agenta subscriptions change-plan', () => {
	beforeEach(() => {
		previewPlanChange.mockClear();
		changePlan.mockClear();
	});

	it('--dry-run quotes and applies nothing', async () => {
		const out = await run([
			'subscriptions',
			'change-plan',
			'sub_1',
			'--to',
			'link_2',
			'--dry-run',
			'--json',
		]);
		expect(previewPlanChange).toHaveBeenCalledWith('sub_1', 'link_2');
		expect(changePlan).not.toHaveBeenCalled();
		expect(JSON.parse(out)).toMatchObject({
			applied: false,
			direction: 'upgrade',
			dueTodayMinor: 1234,
		});
	});

	// The apply must carry the quote's prorationDate, otherwise the charge can
	// drift from what the merchant was shown.
	it('applies with the prorationDate from the quote it just showed', async () => {
		const out = await run(['subscriptions', 'change-plan', 'sub_1', '--to', 'link_2', '--json']);
		expect(changePlan).toHaveBeenCalledWith('sub_1', {
			targetLinkId: 'link_2',
			prorationDate: 1788434542,
		});
		expect(JSON.parse(out)).toMatchObject({
			applied: true,
			unitAmountMinor: 4900,
			quote: { prorationDate: 1788434542 },
		});
	});

	it('keeps the link in the JSON answer when the subscriber pays the upgrade', async () => {
		previewPlanChange.mockResolvedValueOnce({ ...quote, requiresBuyerConfirmation: true });
		changePlan.mockResolvedValueOnce(paidBySubscriber);

		const out = await run(['subscriptions', 'change-plan', 'sub_1', '--to', 'link_2', '--json']);

		expect(JSON.parse(out)).toMatchObject({
			applied: false,
			paymentUrl: 'https://app.agentaos.ai/manage/upgrade#u1.a.b',
			quote: { requiresBuyerConfirmation: true },
		});
	});
});

describe('what the change-plan answer says', () => {
	const quoted = { ...quote, direction: 'upgrade' as const };
	const bySubscriber = { ...quoted, requiresBuyerConfirmation: true };

	it('gives the link when the subscriber pays, and says nothing was charged', () => {
		const text = subscriptionsChangePlan.describe({ ...paidBySubscriber, quote: bySubscriber });

		expect(text).toContain('Nothing is charged yet.');
		expect(text).toContain('https://app.agentaos.ai/manage/upgrade#u1.a.b');
		expect(text).toContain('It works until 10 Sep 2026.');
		expect(text).not.toContain('Quote only');
		expect(text).not.toContain('saved card');
	});

	it('says Upgraded only when the saved card was charged', () => {
		const text = subscriptionsChangePlan.describe({ ...chargedNow, quote: quoted });

		expect(text).toContain('Upgraded.');
		expect(text).toContain('charged to the saved card');
	});

	it('says in a quote who pays', () => {
		expect(subscriptionsChangePlan.describe({ applied: false, ...quoted })).toContain(
			'charged to the saved card',
		);
		expect(subscriptionsChangePlan.describe({ applied: false, ...bySubscriber })).toContain(
			'The subscriber pays it on their own page.',
		);
	});
});
