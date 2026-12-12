// The spoken interview the coach runs before generating a plan. Pure data and
// helpers only, so it can be tested without a browser.

export type AnswerKey =
  | "age"
  | "height"
  | "weight"
  | "injuries"
  | "workoutDays"
  | "fitnessGoal"
  | "fitnessLevel"
  | "dietaryRestrictions";

export type Answers = Record<AnswerKey, string>;

export type CoachQuestion = {
  key: AnswerKey;
  ask: (firstName: string) => string;
  retry: string;
};

export const COACH_QUESTIONS: CoachQuestion[] = [
  {
    key: "age",
    ask: (name) =>
      `Hi ${name || "there"}! I'm your CodeFlex fitness coach. I'll ask you a few quick questions, then build a workout and meal plan just for you. First, how old are you?`,
    retry: "How old are you?",
  },
  {
    key: "height",
    ask: () => "Great. How tall are you?",
    retry: "What is your height?",
  },
  {
    key: "weight",
    ask: () => "And how much do you weigh?",
    retry: "What is your weight?",
  },
  {
    key: "injuries",
    ask: () => "Do you have any injuries or health conditions I should know about?",
    retry: "Any injuries or health conditions? You can just say none.",
  },
  {
    key: "workoutDays",
    ask: () => "How many days a week can you work out?",
    retry: "How many days per week can you train?",
  },
  {
    key: "fitnessGoal",
    ask: () =>
      "What's your main fitness goal? For example losing fat, building muscle, or getting fitter.",
    retry: "What would you like to achieve with your training?",
  },
  {
    key: "fitnessLevel",
    ask: () => "How would you describe your fitness level: beginner, intermediate, or advanced?",
    retry: "Are you a beginner, intermediate, or advanced?",
  },
  {
    key: "dietaryRestrictions",
    ask: () => "Last one. Do you have any dietary restrictions or foods you avoid?",
    retry: "Any foods you don't eat? You can just say none.",
  },
];

export const COACH_CLOSING =
  "Thanks, that's everything I need. I'm creating your personalized workout and meal plan now. This usually takes a few seconds.";
export const COACH_DONE = "Your plan is ready! Taking you to your profile now.";

// Spoken answers that carry no information and should be asked again.
const FILLER = /^(um+|uh+|er+|hmm+|ah+)$/i;

export function isUsableAnswer(text: string): boolean {
  const cleaned = text.trim().replace(/[.,!?…]+$/g, "");
  return cleaned.length > 0 && !FILLER.test(cleaned);
}

export function firstName(user: { firstName?: string | null } | null | undefined): string {
  return user?.firstName?.trim() || "";
}

// The voice the user picked: Microsoft George. Other systems fall back to a
// natural-sounding English voice, then any English voice.
export function pickVoice(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const english = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  return (
    english.find((v) => /george/i.test(v.name)) ??
    english.find((v) => /natural|online/i.test(v.name)) ??
    english[0]
  );
}

export const COACH_SPEECH_RATE = 1.25;
