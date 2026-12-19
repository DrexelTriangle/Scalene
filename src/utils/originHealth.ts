// Whether this origin can render a page right now: the process is answering and
// the CMS and its database are too. Never cached, so through Cloudflare it also
// shows whether the tunnel to the origin is up.
//
// Two callers outside this repo depend on the path, the status and the body:
//  - triangle-cms (server/internal/cdnpurge/hold.go) stops purging while this
//    answers 5xx, so an outage cannot evict the last good copy of a page;
//  - triangle-infrastructure (roles/snapshot_failover) looks for the body text.
//
// It is answered in middleware.ts because Astro ignores a page file whose name
// starts with an underscore.

export const ORIGIN_HEALTH_PATH = '/__origin-health';
export const ORIGIN_HEALTH_BODY = 'triangle-origin-ok';

export async function originHealthResponse(checkCms: () => Promise<unknown>): Promise<Response> {
  const headers = {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex',
  };
  try {
    await checkCms();
    return new Response(ORIGIN_HEALTH_BODY, { status: 200, headers });
  } catch {
    // The client has already logged what went wrong.
    return new Response('cms unavailable', { status: 503, headers });
  }
}
