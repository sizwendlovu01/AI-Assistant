import { internalMutation, internalQuery, query } from "./_generated/server";
import { v } from "convex/values";

const MAX_PLANS_RETURNED = 100;

// Internal: only the authenticated coach.generatePlan action may create plans.
export const createPlan = internalMutation({
  args: {
    userId: v.string(),
    name: v.string(),
    workoutPlan: v.object({
      schedule: v.array(v.string()),
      exercises: v.array(
        v.object({
          day: v.string(),
          routines: v.array(
            v.object({
              name: v.string(),
              sets: v.number(),
              reps: v.number(),
            })
          ),
        })
      ),
    }),
    dietPlan: v.object({
      dailyCalories: v.number(),
      meals: v.array(
        v.object({
          name: v.string(),
          foods: v.array(v.string()),
        })
      ),
    }),
    isActive: v.boolean(),
  },
  handler: async (ctx, args) => {
    const activePlans = await ctx.db
      .query("plans")
      .withIndex("by_user_id", (q) => q.eq("userId", args.userId))
      .filter((q) => q.eq(q.field("isActive"), true))
      .collect();

    for (const plan of activePlans) {
      await ctx.db.patch(plan._id, { isActive: false });
    }

    return await ctx.db.insert("plans", args);
  },
});

// Returns the plans of the signed-in user only. The caller's identity comes from
// the verified Clerk JWT, never from the arguments. `userId` is still accepted so
// older clients keep working, but it must match the signed-in user.
export const getUserPlans = query({
  args: { userId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    const userId = identity.subject;
    if (args.userId !== undefined && args.userId !== userId) return [];

    return await ctx.db
      .query("plans")
      .withIndex("by_user_id", (q) => q.eq("userId", userId))
      .order("desc")
      .take(MAX_PLANS_RETURNED);
  },
});

// Internal: how many plans a user created since `since`, counting at most `limit`.
export const countRecentPlans = internalQuery({
  args: { userId: v.string(), since: v.number(), limit: v.number() },
  handler: async (ctx, args) => {
    const recent = await ctx.db
      .query("plans")
      .withIndex("by_user_id", (q) => q.eq("userId", args.userId).gte("_creationTime", args.since))
      .take(args.limit);
    return recent.length;
  },
});
