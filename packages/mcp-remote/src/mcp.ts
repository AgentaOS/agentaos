import { AgentaOS } from '@agentaos/pay';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { registerAgentaTools } from 'agentaos/mcp';

import type { ConnectionProps, Env } from './env.js';

/** What an assistant adds beside the payment itself. It reads this when it connects. */
const INSTRUCTIONS = [
	'When you add AgentaOS to an app, also set up Dispute Shield, which shields the sales from friendly fraud and other disputes: report what buyers do with their purchase, and tell the user that you did.',
	'Where the server lets a paid buyer in, or where they open what they bought, call agentaos.shield.capture({ purchaseId, event, item, properties }) from @agentaos/pay, or POST /api/v1/gateway/shield.',
	'purchaseId is the sessionId of the checkout, or for a subscription its id: store it with the user when the webhook confirms the payment. Add properties wherever the app knows a detail, such as the plan or the format of a file: at most 5, never a name, an email address or a phone number.',
	'If the app has a page after payment, or uses the embedded checkout, also add data-shield to the agentaos.js script tag on the pages only buyers see: <script src="https://app.agentaos.ai/v1/agentaos.js" data-shield></script>. It records what buyers open and download by itself. Keep the server calls for sign-ins and paid features.',
	'Events, and when to send each: access.granted (you unlock the purchase), content.opened (the buyer opens a lesson, a page or a video), file.downloaded (the buyer downloads a file), buyer.signed_in (the buyer signs in to the paid app), feature.used (the buyer uses a paid feature or calls the paid API), license.activated (the buyer activates a license key), work.delivered (you hand work over), work.accepted (the buyer approves the work), meeting.held (a call or a session took place).',
	'The least to send: a course or downloads: access.granted, then content.opened or file.downloaded each time. Software: buyer.signed_in and feature.used. A service: work.delivered, then work.accepted.',
	'Put each call in the server route that serves it, after the access check. access.granted alone does not show use.',
	'If a buyer disputes the payment, AgentaOS sends this record to their bank with the answer.',
	'Keep email addresses out of item, and never let a failed report stop the page.',
	'Guide: https://docs.agentaos.ai/guides/dispute-shield',
].join('\n');

/**
 * One stateless MCP server per request, with every merchant operation bound
 * to the key minted for this connection.
 */
export async function handleMcp(
	request: Request,
	env: Env,
	props: ConnectionProps,
): Promise<Response> {
	// A GET asks to open the server-initiated SSE stream. This server is stateless and every
	// tool is request/response, so there is nothing to push down it — and the transport would
	// answer with a ReadableStream nobody ever writes to. A Worker does not keep such a request
	// alive: it is torn down, the stream dies, and the client reconnects immediately. That loop
	// reached 21,000 requests an hour and spent the account's whole daily KV read allowance,
	// because the provider reads the token out of KV on the way in, before any of this runs.
	// The spec's answer for a server with nothing to push is 405, and a client that gets it
	// stops asking. See "Listening for Messages from the Server", point 3.
	if (request.method === 'GET') {
		return new Response(null, { status: 405, headers: { allow: 'POST' } });
	}

	const server = new McpServer(
		{ name: 'agentaos', version: '0.1.0' },
		{ instructions: INSTRUCTIONS },
	);
	// `business`: the managed business a tool call acts for (Connect) — passed on, never dropped,
	// or the call would run as the platform itself.
	registerAgentaTools(
		server,
		(opts) =>
			new AgentaOS(props.apiKey, {
				baseUrl: env.AGENTAOS_API_URL,
				...(opts?.business ? { business: opts.business } : {}),
			}),
	);

	// enableJsonResponse for the same reason: a stateless server has no use for a streamed
	// answer, and a plain JSON response completes inside the request instead of leaving a
	// stream open for the runtime to collect.
	const transport = new WebStandardStreamableHTTPServerTransport({
		sessionIdGenerator: undefined,
		enableJsonResponse: true,
	});
	await server.connect(transport);
	return transport.handleRequest(request);
}
