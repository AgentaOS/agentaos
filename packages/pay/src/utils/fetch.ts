import {
	AgentaOSError,
	ApiError,
	AuthenticationError,
	IdempotencyError,
	NotFoundError,
	PermissionError,
	RateLimitError,
	TimeoutError,
	ValidationError,
} from '../errors.js';
import { snakeToCamel } from './transform.js';

interface RequestOptions {
	baseUrl: string;
	apiKey: string;
	method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
	path: string;
	query?: Record<string, string | number | undefined>;
	body?: unknown;
	timeout: number;
	maxRetries: number;
	idempotencyKey?: string;
	debug?: boolean;
	logger?: (level: string, message: string) => void;
	authMode?: 'api-key' | 'jwt';
	/** Act for a business the key's platform manages: sent as `AgentaOS-Account` (Stripe's `Stripe-Account`). */
	business?: string;
	/**
	 * Test or live, for this call, sent as `X-Environment`. Only a session token needs it: the
	 * server reads a session with no header as test, and takes a key's mode from the key itself.
	 */
	environment?: 'test' | 'live';
}

/** The methods that carry a JSON body. */
const WITH_BODY: ReadonlySet<RequestOptions['method']> = new Set(['POST', 'PATCH']);

function buildUrl(
	baseUrl: string,
	path: string,
	query?: Record<string, string | number | undefined>,
): string {
	const url = new URL(`${baseUrl}${path}`);
	if (query) {
		for (const [key, value] of Object.entries(query)) {
			if (value !== undefined) {
				url.searchParams.set(key, String(value));
			}
		}
	}
	return url.toString();
}

function generateIdempotencyKey(): string {
	return crypto.randomUUID();
}

function log(options: RequestOptions, level: string, message: string): void {
	if (!options.debug) return;
	if (options.logger) {
		options.logger(level, message);
	} else {
		process.stderr.write(`[agentaos] ${message}\n`);
	}
}

async function handleErrorResponse(
	response: Response,
	requestId: string | undefined,
): Promise<never> {
	let body: Record<string, unknown> = {};
	try {
		body = (await response.json()) as Record<string, unknown>;
	} catch {
		// body stays empty
	}
	const error = errorOf(response, body, requestId);
	if (typeof body.code === 'string') error.serverCode = body.code;
	throw error;
}

/**
 * The server's own words for a refusal. One sentence for a rule it refused by; a list of
 * sentences from its request validation, joined here so none is lost behind "Bad Request".
 */
function messageOf(body: Record<string, unknown>): string | undefined {
	if (typeof body.message === 'string') return body.message;
	if (Array.isArray(body.message)) {
		const sentences = body.message.filter((part): part is string => typeof part === 'string');
		if (sentences.length > 0) return sentences.join('; ');
	}
	return typeof body.error === 'string' ? body.error : undefined;
}

/** The error class for the status, with the server's message. */
function errorOf(
	response: Response,
	body: Record<string, unknown>,
	requestId: string | undefined,
): AgentaOSError {
	const message = messageOf(body) ?? `Request failed with status ${response.status}`;

	switch (response.status) {
		case 400: {
			// Field errors come as `errors` (field, message) or, from a form the bank partner
			// validates, as `fieldErrors` (path, message); both reach the caller as `errors`.
			const errors = Array.isArray(body.errors)
				? (body.errors as Array<{ field: string; message: string }>)
				: Array.isArray(body.fieldErrors)
					? (body.fieldErrors as Array<{ path: string; message: string }>).map((e) => ({
							field: e.path,
							message: e.message,
						}))
					: [];
			return new ValidationError(message, errors, requestId);
		}
		case 401:
			return new AuthenticationError(message, requestId);
		case 403:
			return new PermissionError(message, requestId);
		case 404:
			return new NotFoundError(
				'Resource not found. Ensure the resource belongs to your organization.',
				requestId,
			);
		case 409:
			return new IdempotencyError(message, requestId);
		case 429: {
			const retryAfterHeader = response.headers.get('retry-after');
			const retryAfter = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) * 1000 : 60_000;
			// A limit the server worded itself comes with its own code ("Too many website checks.
			// Try again in an hour."); a general throttle does not, and gets these words.
			const worded = typeof body.code === 'string' && typeof body.message === 'string';
			return new RateLimitError(
				worded
					? message
					: `Rate limited. Retry after ${retryAfter}ms. Consider reducing request frequency.`,
				retryAfter,
				requestId,
			);
		}
		default:
			if (response.status >= 500) {
				return new ApiError(message, response.status, requestId);
			}
			return new AgentaOSError(message, response.status, 'unknown_error', requestId);
	}
}

export async function request<T>(options: RequestOptions): Promise<T> {
	const { baseUrl, apiKey, method, path, query, body, timeout, maxRetries, idempotencyKey } =
		options;

	const url = buildUrl(baseUrl, path, query);

	const headers: Record<string, string> = {
		accept: 'application/json',
	};
	if (options.authMode === 'jwt') {
		headers.authorization = `Bearer ${apiKey}`;
	} else {
		headers['x-api-key'] = apiKey;
	}
	if (options.business) headers['agentaos-account'] = options.business;
	if (options.environment) headers['x-environment'] = options.environment;

	const sendsBody = WITH_BODY.has(method) && body !== undefined;
	if (sendsBody) {
		headers['content-type'] = 'application/json';
	}

	if (method === 'POST') {
		headers['idempotency-key'] = idempotencyKey ?? generateIdempotencyKey();
	}

	// Server DTOs use camelCase — don't transform request bodies
	const serializedBody = sendsBody ? JSON.stringify(body) : undefined;

	let lastError: Error | undefined;

	for (let attempt = 0; attempt <= maxRetries; attempt++) {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), timeout);
		const start = Date.now();

		try {
			const response = await fetch(url, {
				method,
				headers,
				body: serializedBody,
				signal: controller.signal,
			});

			clearTimeout(timer);

			const elapsed = Date.now() - start;
			log(options, 'debug', `${method} ${path} -> ${response.status} (${elapsed}ms)`);

			const requestId = response.headers.get('x-request-id') ?? undefined;

			if (response.ok) {
				// 204 No Content (a DELETE): success with no body to parse.
				if (response.status === 204) return undefined as T;
				const json = await response.json();
				return snakeToCamel(json) as T;
			}

			// Handle 429 — retry once if Retry-After is reasonable
			if (response.status === 429 && attempt < maxRetries) {
				const retryAfterHeader = response.headers.get('retry-after');
				const retryAfterSec = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : 1;
				if (retryAfterSec <= 60) {
					log(options, 'warn', `Rate limited, retrying after ${retryAfterSec}s`);
					await sleep(retryAfterSec * 1000);
					continue;
				}
			}

			// Handle 5xx — retry with exponential backoff
			if (response.status >= 500 && attempt < maxRetries) {
				const delay = Math.min(1000 * 2 ** attempt, 10_000);
				log(
					options,
					'warn',
					`Server error ${response.status}, retrying in ${delay}ms (attempt ${attempt + 1}/${maxRetries})`,
				);
				await sleep(delay);
				lastError = new ApiError(`Server error ${response.status}`, response.status, requestId);
				continue;
			}

			await handleErrorResponse(response, requestId);
		} catch (error) {
			clearTimeout(timer);

			if (error instanceof AgentaOSError) {
				throw error;
			}

			if (error instanceof DOMException && error.name === 'AbortError') {
				throw new TimeoutError(
					`Request timed out after ${timeout}ms. Try increasing the timeout option.`,
				);
			}

			// Network errors — retry
			if (attempt < maxRetries) {
				const delay = Math.min(1000 * 2 ** attempt, 10_000);
				log(
					options,
					'warn',
					`Network error, retrying in ${delay}ms (attempt ${attempt + 1}/${maxRetries})`,
				);
				lastError = error instanceof Error ? error : new Error(String(error));
				await sleep(delay);
				continue;
			}

			throw new AgentaOSError(
				`Failed to connect to ${baseUrl}. Check your internet connection and firewall settings.`,
				0,
				'network_error',
			);
		}
	}

	// Should not be reached, but as a safety net
	throw lastError ?? new AgentaOSError('Request failed after retries', 0, 'unknown_error');
}

export async function requestRaw(options: RequestOptions): Promise<Buffer> {
	const { baseUrl, apiKey, path, query, timeout } = options;
	const url = buildUrl(baseUrl, path, query);

	const headers: Record<string, string> = {};
	if (options.authMode === 'jwt') {
		headers.authorization = `Bearer ${apiKey}`;
	} else {
		headers['x-api-key'] = apiKey;
	}
	if (options.business) headers['agentaos-account'] = options.business;

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeout);

	try {
		const response = await fetch(url, {
			method: 'GET',
			headers,
			signal: controller.signal,
		});

		clearTimeout(timer);

		if (!response.ok) {
			const requestId = response.headers.get('x-request-id') ?? undefined;
			await handleErrorResponse(response, requestId);
		}

		const arrayBuffer = await response.arrayBuffer();
		return Buffer.from(arrayBuffer);
	} catch (error) {
		clearTimeout(timer);
		if (error instanceof AgentaOSError) throw error;
		if (error instanceof DOMException && error.name === 'AbortError') {
			throw new TimeoutError(
				`Request timed out after ${timeout}ms. Try increasing the timeout option.`,
			);
		}
		throw new AgentaOSError(
			`Failed to connect to ${baseUrl}. Check your internet connection and firewall settings.`,
			0,
			'network_error',
		);
	}
}

export async function requestText(options: RequestOptions): Promise<string> {
	const { baseUrl, apiKey, path, query, timeout } = options;
	const url = buildUrl(baseUrl, path, query);

	const headers: Record<string, string> = {};
	if (options.authMode === 'jwt') {
		headers.authorization = `Bearer ${apiKey}`;
	} else {
		headers['x-api-key'] = apiKey;
	}
	if (options.business) headers['agentaos-account'] = options.business;

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeout);

	try {
		const response = await fetch(url, {
			method: 'GET',
			headers,
			signal: controller.signal,
		});

		clearTimeout(timer);

		if (!response.ok) {
			const requestId = response.headers.get('x-request-id') ?? undefined;
			await handleErrorResponse(response, requestId);
		}

		return await response.text();
	} catch (error) {
		clearTimeout(timer);
		if (error instanceof AgentaOSError) throw error;
		if (error instanceof DOMException && error.name === 'AbortError') {
			throw new TimeoutError(
				`Request timed out after ${timeout}ms. Try increasing the timeout option.`,
			);
		}
		throw new AgentaOSError(
			`Failed to connect to ${baseUrl}. Check your internet connection and firewall settings.`,
			0,
			'network_error',
		);
	}
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
