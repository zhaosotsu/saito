export function onRequest(context) {
  const key = (context.env && context.env.TIANDITU_KEY) || '';
  return new Response(JSON.stringify({ tdt: key }), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
}
