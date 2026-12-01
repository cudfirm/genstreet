// All /api/* requests. Logic lives in _lib/api.js so share pages can reuse it.
import { handle, fail } from '../_lib/api.js';

export async function onRequest({ request, env }) {
  try {
    return await handle(request, env);
  } catch (e) {
    console.error(e);
    return fail(500, 'Something went wrong. Please try again.');
  }
}
