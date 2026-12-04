export async function onClientRequest(
  request: EW.IngressClientRequest,
): Promise<void> {
  request.respondWith(
    200,
    { "Content-Type": ["text/plain; charset=utf-8"] },
    "Hello World\n",
  );
}