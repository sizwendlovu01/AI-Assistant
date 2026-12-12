import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import * as plans from "./plans";
import * as users from "./users";

const samplePlan = (userId: string, name = "Plan") => ({
  userId,
  name,
  isActive: true,
  workoutPlan: {
    schedule: ["Monday"],
    exercises: [{ day: "Monday", routines: [{ name: "Squat", sets: 3, reps: 10 }] }],
  },
  dietPlan: {
    dailyCalories: 2000,
    meals: [{ name: "Breakfast", foods: ["Oats"] }],
  },
});

describe("function visibility", () => {
  test("write operations are internal and cannot be called from browsers", () => {
    expect((plans.createPlan as any).isInternal).toBe(true);
    expect((users.upsertUser as any).isInternal).toBe(true);
    expect((users.deleteUser as any).isInternal).toBe(true);
  });

  test("getUserPlans is the only public function", () => {
    expect((plans.getUserPlans as any).isPublic).toBe(true);
  });
});

describe("getUserPlans", () => {
  test("returns only the signed-in user's plans", async () => {
    const t = convexTest(schema);
    await t.mutation(internal.plans.createPlan, samplePlan("user_alice123", "Alice plan"));
    await t.mutation(internal.plans.createPlan, samplePlan("user_bob45678", "Bob plan"));

    const result = await t
      .withIdentity({ subject: "user_alice123" })
      .query(api.plans.getUserPlans, { userId: "user_alice123" });

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("Alice plan");
  });

  test("works without a userId argument", async () => {
    const t = convexTest(schema);
    await t.mutation(internal.plans.createPlan, samplePlan("user_alice123"));
    const result = await t
      .withIdentity({ subject: "user_alice123" })
      .query(api.plans.getUserPlans, {});
    expect(result).toHaveLength(1);
  });

  test("refuses to return another user's plans when their id is passed", async () => {
    const t = convexTest(schema);
    await t.mutation(internal.plans.createPlan, samplePlan("user_bob45678"));
    const result = await t
      .withIdentity({ subject: "user_alice123" })
      .query(api.plans.getUserPlans, { userId: "user_bob45678" });
    expect(result).toEqual([]);
  });

  test("returns nothing to unauthenticated callers", async () => {
    const t = convexTest(schema);
    await t.mutation(internal.plans.createPlan, samplePlan("user_alice123"));
    const result = await t.query(api.plans.getUserPlans, { userId: "user_alice123" });
    expect(result).toEqual([]);
  });
});

describe("createPlan", () => {
  test("keeps exactly one active plan per user, newest first", async () => {
    const t = convexTest(schema);
    await t.mutation(internal.plans.createPlan, samplePlan("user_alice123", "First"));
    await t.mutation(internal.plans.createPlan, samplePlan("user_alice123", "Second"));
    await t.mutation(internal.plans.createPlan, samplePlan("user_bob45678", "Bob"));

    const alicePlans = await t
      .withIdentity({ subject: "user_alice123" })
      .query(api.plans.getUserPlans, {});
    expect(alicePlans.map((p) => [p.name, p.isActive])).toEqual([
      ["Second", true],
      ["First", false],
    ]);

    const bobPlans = await t
      .withIdentity({ subject: "user_bob45678" })
      .query(api.plans.getUserPlans, {});
    expect(bobPlans[0].isActive).toBe(true);
  });
});
