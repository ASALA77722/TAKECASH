import { handleApiRequest } from '../../../worker/api.mjs';

/** Pages-only adapter: the shared API handler serves fixed synthetic fixtures. */
export function onRequest({ request }) {
  return handleApiRequest(request);
}
