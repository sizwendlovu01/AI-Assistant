import { convexTest } from "convex-test";
import { Webhook } from "svix";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { internal } from "./_generated/api";
import schema from "./schema";

const SECRET = "whsec_" + btoa("test-signing-secret-0123456789ab");

function signedRequest(event: unknown, secret = SECRET) {
  const body = JSON.stringify(event);
  const id = "msg_test_1";
  const timestamp = new Date();
  const signature = new Webhook(secret).sign(id, timestamp, body);
  return {
    method: "POST",
    headers: {
      "svix-id": id,
      "svix-timestamp": String(Math.floor(timestamp.getTime() / 1000)),
      "svix-signature": signature,
    },
    body,
  };
}

const userCreated = {
  type: "user.created",
  object: "event",
  data: {
    id: "user_alice123",
    first_name: "Alice",
    last_name: null,
    image_url: "https://img.clerk.com/alice.png",
    primary_email_address_id: "idn_2",
    email_addresses: [
      { id: "idn_1", email_address: "old@example.com" },
      { id: "idn_2", email_address: "alice@example.com" },
    ],
  },
};

describe("/clerk-webhook", () => {
  beforeEach(() => vi.stubEnv("CLERK_WEBHOOK_SECRET", SECRET));
  afterEach(() => vi.unstubAllEnvs());

  test("creates a user from a correctly signed event, using the primary email", async () => {
    const t = convexTest(schema);
    const res = await t.fetch("/clerk-webhook", signedRequest(userCreated));
    expect(res.status).toBe(200);

    const users = await t.run((ctx) => ctx.db.query("users").collect());
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({
      clerkId: "user_alice123",
      name: "Alice",
      email: "alice@example.com",
    });
  });

  test("updates instead of duplicating on repeated or updated events", async () => {
    const t = convexTest(schema);
    await t.fetch("/clerk-webhook", signedRequest(userCreated));
    await t.fetch(
      "/clerk-webhook",
      signedRequest({ ...userCreated, type: "user.updated", data: { ...userCreated.data, first_name: "Alicia" } })
    );
    const users = await t.run((ctx) => ctx.db.query("users").collect());
    expect(users).toHaveLength(1);
    expect(users[0].name).toBe("Alicia");
  });

  test("handles users without any email address", async () => {
    const t = convexTest(schema);
    const res = await t.fetch(
      "/clerk-webhook",
      signedRequest({ ...userCreated, data: { ...userCreated.data, email_addresses: [] } })
    );
    expect(res.status).toBe(200);
  });

  test("rejects events signed with a different secret", async () => {
    const t = convexTest(schema);
    const otherSecret = "whsec_" + btoa("attacker-secret-0123456789abcdef");
    const res = await t.fetch("/clerk-webhook", signedRequest(userCreated, otherSecret));
    expect(res.status).toBe(400);
    expect(await t.run((ctx) => ctx.db.query("users").collect())).toHaveLength(0);
  });

  test("rejects a tampered body", async () => {
    const t = convexTest(schema);
    const request = signedRequest(userCreated);
    const res = await t.fetch("/clerk-webhook", {
      ...request,
      body: request.body.replace("Alice", "Mallory"),
    });
    expect(res.status).toBe(400);
  });

  test("rejects requests without svix headers", async () => {
    const t = convexTest(schema);
    const res = await t.fetch("/clerk-webhook", { method: "POST", body: JSON.stringify(userCreated) });
    expect(res.status).toBe(400);
  });

  test("user.deleted removes the user and their plans", async () => {
    const t = convexTest(schema);
    await t.fetch("/clerk-webhook", signedRequest(userCreated));
    await t.mutation(internal.plans.createPlan, {
      userId: "user_alice123",
      name: "Plan",
      isActive: true,
      workoutPlan: { schedule: [], exercises: [] },
      dietPlan: { dailyCalories: 2000, meals: [] },
    });

    const res = await t.fetch(
      "/clerk-webhook",
      signedRequest({ type: "user.deleted", object: "event", data: { id: "user_alice123", deleted: true } })
    );
    expect(res.status).toBe(200);
    expect(await t.run((ctx) => ctx.db.query("users").collect())).toHaveLength(0);
    expect(await t.run((ctx) => ctx.db.query("plans").collect())).toHaveLength(0);
  });

  test("returns 500 when the signing secret is not configured", async () => {
    vi.stubEnv("CLERK_WEBHOOK_SECRET", "");
    const t = convexTest(schema);
    const res = await t.fetch("/clerk-webhook", signedRequest(userCreated));
    expect(res.status).toBe(500);
  });
});
