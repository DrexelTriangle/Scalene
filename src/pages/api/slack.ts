import type { APIContext } from "astro";
import { relayFormToSlack } from "../../utils/slackWebhook";

export const prerender = false;
export const POST = ({ request }: APIContext) =>
  relayFormToSlack(request, import.meta.env.SLACK_WEBHOOK, (data) =>
    `NEW INQUIRY \n From: ${data.name} (${data.email}) \n Message: ${data.message}`);
