/**
 * Posts to a Slack incoming webhook and throws unless Slack accepted it. For
 * tips and contact messages Slack is the only record, so a refused post has to
 * reach the reader as an error, not as "submitted".
 */
export async function postToSlack(
  webhookUrl: string | undefined,
  payload: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  if (!webhookUrl) throw new Error("Slack webhook is not configured");
  const response = await fetchImpl(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Slack webhook returned ${response.status}`);
}

/** Relays a submitted form (JSON or form-encoded) to Slack: 200 only if it arrived. */
export async function relayFormToSlack(
  request: Request,
  webhookUrl: string | undefined,
  toText: (data: Record<string, unknown>) => string,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const contentType = request.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await request.json()
    : Object.fromEntries((await request.formData()).entries());

  try {
    await postToSlack(webhookUrl, { text: toText(data) }, fetchImpl);
  } catch (err) {
    console.error(`${new URL(request.url).pathname}: message not delivered`, err);
    return new Response("could not send message", { status: 502 });
  }
  return new Response("ok");
}
