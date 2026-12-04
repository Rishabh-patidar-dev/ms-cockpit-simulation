/**
 * Forwards the app's Gemini calls to Google from Vercel (US), for a backend whose own host Google
 * refuses ("User location is not supported for the API use"). The backend points the Gemini SDK
 * here with GEMINI_BASE_URL=https://<this site>/api/gemini; vercel.json rewrites
 * /api/gemini/<path> to this function as ?p=<path>.
 *
 * Only generateContent and countTokens on a model are forwarded, so this is not an open proxy to
 * Google. The API key travels in the x-goog-api-key header, as the SDK sends it, and is never logged.
 */
const ALLOWED = /^v1(beta|alpha)?\/models\/[\w.-]+:(generateContent|countTokens)$/;
const PASS_HEADERS = ['content-type', 'x-goog-api-key', 'x-goog-api-client', 'user-agent'];

async function forward(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.searchParams.get('p') ?? '';
  if (!ALLOWED.test(path)) return new Response('Not found', { status: 404 });
  // The rewrite's own parameters (p, and the :path* capture Vercel adds as "path") are not Google's.
  url.searchParams.delete('p');
  url.searchParams.delete('path');

  const headers = new Headers();
  for (const name of PASS_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const upstream = await fetch(`https://generativelanguage.googleapis.com/${path}${url.search}`, {
    method: request.method,
    headers,
    body: request.method === 'GET' ? undefined : await request.arrayBuffer(),
  });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json' },
  });
}

export async function POST(request: Request) {
  return forward(request);
}

export async function GET(request: Request) {
  return forward(request);
}
