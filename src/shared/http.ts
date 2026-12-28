/** What every module uses to read requests, send replies, and fail in the same way. */

export interface ApiErrorBody {
  ok: false;
  code: string;
  message: string;
  triesLeft?: number;
  lockedSecondsLeft?: number;
}

/** A problem worth telling the person about. Anything else thrown becomes a SERVER_ERROR. */
export class AppError extends Error {
  status: number;
  body: ApiErrorBody;

  constructor(
    status: number,
    code: string,
    message: string,
    extra: Omit<ApiErrorBody, 'ok' | 'code' | 'message'> = {}
  ) {
    super(message);
    this.status = status;
    this.body = { ok: false, code, message, ...extra };
  }
}

export function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...extraHeaders },
  });
}

export async function readJson<T>(request: Request): Promise<T> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    throw new AppError(400, 'INVALID_JSON', 'Could not read that request.');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AppError(400, 'INVALID_JSON', 'Please send a valid JSON object.');
  }
  return parsed as T;
}

/** One piece of a web address, such as an ID. */
export function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw new AppError(400, 'INVALID_ID', 'That link was not valid.');
  }
}

/**
 * Writes a problem to the server log. Never pass it a request, body, header, token, or PIN:
 * `where` should only say which module and which step.
 */
export function logProblem(where: string, err: unknown): void {
  const known = err instanceof Error;
  console.error(
    JSON.stringify({
      level: 'error',
      where,
      name: known ? err.name : typeof err,
      message: known ? err.message.slice(0, 500) : 'Something that is not an Error was thrown',
      stack: known ? err.stack?.slice(0, 2000) : undefined,
    })
  );
}

/**
 * Every module's requests run inside this. It turns problems into friendly replies,
 * logs the unexpected ones, and stops browsers from keeping private replies.
 * A reply that is safe to keep can set its own cache-control.
 */
export async function serve(
  moduleName: string,
  request: Request,
  handle: () => Promise<Response>
): Promise<Response> {
  let response: Response;
  try {
    response = await handle();
  } catch (err) {
    if (err instanceof AppError) {
      response = json(err.body, err.status);
    } else {
      logProblem(`${moduleName} ${request.method} ${new URL(request.url).pathname}`, err);
      response = json({ ok: false, code: 'SERVER_ERROR', message: 'Something went wrong.' }, 500);
    }
  }
  if (response.headers.has('cache-control')) return response;
  const copy = new Response(response.body, response);
  copy.headers.set('cache-control', 'no-store');
  return copy;
}
