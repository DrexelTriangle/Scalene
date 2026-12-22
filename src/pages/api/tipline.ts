import type { APIContext } from "astro";
import { relayFormToSlack } from "../../utils/slackWebhook";

export const prerender = false;
export const POST = ({ request }: APIContext) =>
  relayFormToSlack(request, import.meta.env.SLACK_WEBHOOK_TIPS, (data) =>
    `NEW TIP \n-----\n *Subject*: ${data.name} \n *Contact*: ${data.email} \n\n Additional Info: ${data.message}`);
