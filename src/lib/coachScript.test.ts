import { describe, expect, test } from "vitest";
import { COACH_QUESTIONS, firstName, isUsableAnswer, pickVoice } from "./coachScript";

const voice = (name: string, lang: string) => ({ name, lang }) as SpeechSynthesisVoice;

describe("pickVoice", () => {
  test("prefers Microsoft George", () => {
    const voices = [
      voice("Microsoft Hazel - English (United Kingdom)", "en-GB"),
      voice("Microsoft George - English (United Kingdom)", "en-GB"),
    ];
    expect(pickVoice(voices)?.name).toContain("George");
  });

  test("falls back to a natural English voice, then any English voice", () => {
    expect(
      pickVoice([
        voice("Google Deutsch", "de-DE"),
        voice("Microsoft Guy Online (Natural) - English (United States)", "en-US"),
        voice("Microsoft David - English (United States)", "en-US"),
      ])?.name
    ).toContain("Guy");
    expect(pickVoice([voice("Google Deutsch", "de-DE"), voice("Alex", "en-US")])?.name).toBe("Alex");
  });

  test("returns undefined when no English voice exists", () => {
    expect(pickVoice([voice("Google Deutsch", "de-DE")])).toBeUndefined();
    expect(pickVoice([])).toBeUndefined();
  });
});

describe("isUsableAnswer", () => {
  test("rejects empty or filler answers", () => {
    expect(isUsableAnswer("")).toBe(false);
    expect(isUsableAnswer("   ")).toBe(false);
    expect(isUsableAnswer("um")).toBe(false);
    expect(isUsableAnswer("uh...")).toBe(false);
  });

  test("accepts short real answers", () => {
    expect(isUsableAnswer("30")).toBe(true);
    expect(isUsableAnswer("no")).toBe(true);
    expect(isUsableAnswer("I want to build muscle")).toBe(true);
  });
});

describe("COACH_QUESTIONS", () => {
  test("covers every field the plan generator needs, once each", () => {
    const keys = COACH_QUESTIONS.map((q) => q.key).sort();
    expect(keys).toEqual(
      [
        "age",
        "dietaryRestrictions",
        "fitnessGoal",
        "fitnessLevel",
        "height",
        "injuries",
        "weight",
        "workoutDays",
      ].sort()
    );
  });

  test("greets the user by first name in the first question", () => {
    expect(COACH_QUESTIONS[0].ask("Sizwe")).toMatch(/^Hi Sizwe!/);
    expect(COACH_QUESTIONS[0].ask("")).toMatch(/^Hi there!/);
  });
});

describe("firstName", () => {
  test("uses the first name when present", () => {
    expect(firstName({ firstName: "Sizwe" })).toBe("Sizwe");
    expect(firstName({ firstName: null })).toBe("");
    expect(firstName(null)).toBe("");
  });
});
