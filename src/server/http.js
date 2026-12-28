import { randomUUID } from 'node:crypto';
import { getGuest } from './db.js';

// An answer the visitor can understand: `code` has a message in src/lib/messages.js.
export class Fail extends Error {
  constructor(code, status = 409, extra = {}) {
    super(code);
    Object.assign(this, { code, status, extra });
  }
}

// One line per problem, with the request id the visitor can quote. Never a name, a token or a key.
export const log = (id, event, more = {}) => console.log(JSON.stringify({ id, event, ...more }));

export const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function readText(request, limit) {
  if (Number(request.headers.get('content-length')) > limit) throw new Fail('bad_request', 413);
  const text = await request.text();
  if (Buffer.byteLength(text) > limit) throw new Fail('bad_request', 413);
  return text;
}

export async function readJson(request) {
  try {
    const body = JSON.parse(await readText(request, 2048));
    if (body && typeof body === 'object') return body;
  } catch (error) {
    if (error instanceof Fail) throw error;
  }
  throw new Fail('bad_request', 400);
}

// Wraps a route for signed-in guests: checks the token, gives every answer an id and turns errors into codes.
export const guestRoute = (run) => async (request, context) => {
  const id = randomUUID().slice(0, 8);
  try {
    const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
    const guest = token && await getGuest(token);
    if (!guest) throw new Fail('signed_out', 401);
    return reply(await run({ id, guest, request, params: await context.params }));
  } catch (error) {
    if (!(error instanceof Fail)) log(id, 'crash', { error: `${error.name} ${error.code ?? ''}`, at: error.stack?.split('\n')[1]?.trim() });
    const { code, status, extra } = error instanceof Fail ? error : new Fail('unknown', 500);
    if (status >= 500) log(id, code);
    return reply({ code, id, ...extra }, status);
  }
};
