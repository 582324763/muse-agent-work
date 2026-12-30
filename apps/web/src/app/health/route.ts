const HEALTH_BODY = '{"status":"ok"}';

export function GET(): Response {
  return new Response(HEALTH_BODY, {
    status: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store"
    }
  });
}
