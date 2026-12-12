import { GoogleGenerativeAI } from "@google/generative-ai";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import {
  DEFAULT_GEMINI_MODEL,
  buildDietPrompt,
  buildWorkoutPrompt,
  normalizeAnswers,
  sanitizeDietPlan,
  sanitizeWorkoutPlan,
} from "./lib/planGeneration";

const MAX_PLANS_PER_HOUR = 5;
const HOUR_MS = 60 * 60 * 1000;

const MAX_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [500, 1500];

async function generateJson(apiKey: string, modelName: string, prompt: string): Promise<unknown> {
  const model = new GoogleGenerativeAI(apiKey).getGenerativeModel({
    model: modelName,
    generationConfig: {
      temperature: 0.4,
      topP: 0.9,
      responseMimeType: "application/json",
    },
  });
  const result = await model.generateContent(prompt);
  return JSON.parse(result.response.text());
}

// Gemini occasionally fails briefly (overloaded, rate limited) or returns a
// malformed plan, so each part of the plan gets a few attempts before giving up.
async function generateValid<T>(
  apiKey: string,
  modelName: string,
  prompt: string,
  sanitize: (raw: unknown) => T,
  label: string
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return sanitize(await generateJson(apiKey, modelName, prompt));
    } catch (error) {
      lastError = error;
      console.warn(
        `${label} attempt ${attempt} failed:`,
        error instanceof Error ? error.message : String(error)
      );
      if (attempt < MAX_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt - 1]));
      }
    }
  }
  throw lastError;
}

// Called by the Generate page once the voice conversation has collected the
// user's answers. The plan is always stored for the signed-in user; the client
// cannot choose whose plan it creates.
export const generatePlan = action({
  args: {
    answers: v.object({
      age: v.string(),
      height: v.string(),
      weight: v.string(),
      injuries: v.string(),
      workoutDays: v.string(),
      fitnessGoal: v.string(),
      fitnessLevel: v.string(),
      dietaryRestrictions: v.string(),
    }),
  },
  handler: async (ctx, args): Promise<{ planId: string }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Please sign in to generate a plan.");
    const userId = identity.subject;

    // Each plan costs two Gemini calls, so cap how often one user can generate.
    const recent = await ctx.runQuery(internal.plans.countRecentPlans, {
      userId,
      since: Date.now() - HOUR_MS,
      limit: MAX_PLANS_PER_HOUR,
    });
    if (recent >= MAX_PLANS_PER_HOUR) {
      throw new ConvexError(
        "You've generated several plans in the last hour. Please try again a bit later."
      );
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      console.error("GEMINI_API_KEY is not set");
      throw new ConvexError("Plan generation is not configured yet. Please try again later.");
    }
    const modelName = process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
    const input = normalizeAnswers(args.answers);

    try {
      // The two generations are independent, so run them in parallel.
      const [workoutPlan, dietPlan] = await Promise.all([
        generateValid(apiKey, modelName, buildWorkoutPrompt(input), sanitizeWorkoutPlan, "Workout plan"),
        generateValid(apiKey, modelName, buildDietPrompt(input), sanitizeDietPlan, "Diet plan"),
      ]);

      const planId = await ctx.runMutation(internal.plans.createPlan, {
        userId,
        name: `${input.fitnessGoal.slice(0, 60)} Plan - ${new Date().toLocaleDateString("en-US")}`,
        workoutPlan,
        dietPlan,
        isActive: true,
      });
      return { planId };
    } catch (error) {
      // Log details server-side only; never echo internal errors to the client.
      console.error(
        "Error generating fitness plan:",
        error instanceof Error ? error.message : String(error)
      );
      throw new ConvexError("Sorry, we couldn't generate your plan. Please try again.");
    }
  },
});
