import { handleApiRequest } from '../../worker/api.mjs';

export function onRequest({ request }) {
  return handleApiRequest(request);
}
