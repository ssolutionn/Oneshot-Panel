// Retire the former webcam code page, including copies cached at the edge.
export function onRequest() {
  return new Response('Webcam codes are no longer available.', {
    status: 410,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
