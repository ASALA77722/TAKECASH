import { handleApiRequest, isApiPath, isStaticReadMethod } from './api.mjs';

/** Worker Static Assets entry point; only /api routes invoke compute in production. */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (isApiPath(url.pathname)) return handleApiRequest(request);

    if (!isStaticReadMethod(request.method)) {
      return new Response('Method Not Allowed', {
        status: 405,
        headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' },
      });
    }

    if (!env?.ASSETS || typeof env.ASSETS.fetch !== 'function') {
      return new Response('Static assets binding is unavailable.', {
        status: 503,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    return env.ASSETS.fetch(request);
  },
};
