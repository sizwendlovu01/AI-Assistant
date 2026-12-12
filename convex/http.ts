import { httpRouter } from "convex/server";
import type { WebhookEvent } from "@clerk/nextjs/server";
import { Webhook } from "svix";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";

const http = httpRouter();

type ClerkUserData = {
  email_addresses?: { id: string; email_address: string }[];
  primary_email_address_id?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  image_url?: string | null;
};

function primaryEmail(data: ClerkUserData): string {
  const emails = data.email_addresses ?? [];
  const primary = emails.find((e) => e.id === data.primary_email_address_id);
  return (primary ?? emails[0])?.email_address ?? "";
}

http.route({
  path: "/clerk-webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const webhookSecret = process.env.CLERK_WEBHOOK_SECRET;
    if (!webhookSecret) {
      console.error("CLERK_WEBHOOK_SECRET is not set");
      return new Response("Webhook not configured", { status: 500 });
    }

    const svixId = request.headers.get("svix-id");
    const svixSignature = request.headers.get("svix-signature");
    const svixTimestamp = request.headers.get("svix-timestamp");
    if (!svixId || !svixSignature || !svixTimestamp) {
      return new Response("No svix headers found", { status: 400 });
    }

    // Verify the signature over the exact bytes Clerk sent.
    const body = await request.text();
    let evt: WebhookEvent;
    try {
      evt = new Webhook(webhookSecret).verify(body, {
        "svix-id": svixId,
        "svix-timestamp": svixTimestamp,
        "svix-signature": svixSignature,
      }) as WebhookEvent;
    } catch {
      return new Response("Invalid signature", { status: 400 });
    }

    try {
      if (evt.type === "user.created" || evt.type === "user.updated") {
        const data = evt.data as ClerkUserData & { id: string };
        await ctx.runMutation(internal.users.upsertUser, {
          clerkId: data.id,
          email: primaryEmail(data),
          name: `${data.first_name || ""} ${data.last_name || ""}`.trim(),
          image: data.image_url || undefined,
        });
      } else if (evt.type === "user.deleted" && evt.data.id) {
        await ctx.runMutation(internal.users.deleteUser, { clerkId: evt.data.id });
      }
    } catch (error) {
      console.error("Error processing Clerk webhook:", error);
      return new Response("Error processing webhook", { status: 500 });
    }

    return new Response("Webhook processed", { status: 200 });
  }),
});

export default http;
