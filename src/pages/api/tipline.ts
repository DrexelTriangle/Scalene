import type { APIContext } from "astro";
import { relayFormToSlack } from "../../utils/slackWebhook";

export const prerender = false;
export async function POST({ request, redirect }: APIContext) {
  const response = await relayFormToSlack(request, import.meta.env.SLACK_WEBHOOK_TIPS, (data) =>
    `NEW TIP \n-----\n *Subject*: ${data.name} \n *Contact*: ${data.email} \n\n Additional Info: ${data.message}`);

  // The page's script sends JSON and picks the next page itself. A plain form
  // post is a browser navigation, so it needs a page to land on.
  if (request.headers.get("content-type")?.includes("application/json")) return response;
  return redirect(response.ok ? "/submitted" : "/error", 303);
}
