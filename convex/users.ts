import { internalMutation } from "./_generated/server";
import { v } from "convex/values";

// These mutations are internal: only server code (the verified Clerk webhook
// in http.ts) can call them. Browsers cannot reach internal functions.

export const upsertUser = internalMutation({
  args: {
    name: v.string(),
    email: v.string(),
    clerkId: v.string(),
    image: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existingUser = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", args.clerkId))
      .first();

    if (existingUser) {
      await ctx.db.patch(existingUser._id, args);
      return existingUser._id;
    }

    return await ctx.db.insert("users", args);
  },
});

export const deleteUser = internalMutation({
  args: { clerkId: v.string() },
  handler: async (ctx, args) => {
    const users = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", args.clerkId))
      .collect();
    for (const user of users) {
      await ctx.db.delete(user._id);
    }

    // Remove the deleted account's fitness plans as well.
    const plans = await ctx.db
      .query("plans")
      .withIndex("by_user_id", (q) => q.eq("userId", args.clerkId))
      .collect();
    for (const plan of plans) {
      await ctx.db.delete(plan._id);
    }

    return { deletedUsers: users.length, deletedPlans: plans.length };
  },
});
