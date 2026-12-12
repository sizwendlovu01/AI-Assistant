// Thin wrappers around the browser's free Web Speech API: speechSynthesis for
// the coach's voice and SpeechRecognition for the user's answers. Call these
// only from event handlers or effects (they need `window`).

import { COACH_SPEECH_RATE, pickVoice } from "./coachScript";

// SpeechRecognition is not in TypeScript's DOM types; declare what is used.
type RecognitionResultEvent = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type RecognitionErrorEvent = { error: string };
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}
type RecognitionConstructor = new () => Recognition;

function getRecognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function canSpeak(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function canListen(): boolean {
  return getRecognitionConstructor() !== null;
}

// Voices load asynchronously in Chrome; wait briefly for them.
function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    const existing = window.speechSynthesis.getVoices();
    if (existing.length > 0) return resolve(existing);
    const done = () => resolve(window.speechSynthesis.getVoices());
    window.speechSynthesis.addEventListener("voiceschanged", done, { once: true });
    setTimeout(done, 1500);
  });
}

// Utterances are kept referenced until they finish: Chrome can drop the `end`
// event of an utterance that has been garbage collected.
const speaking = new Set<SpeechSynthesisUtterance>();

export async function speak(text: string): Promise<void> {
  if (!canSpeak()) return;
  const voice = pickVoice(await loadVoices());
  await new Promise<void>((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    }
    utterance.rate = COACH_SPEECH_RATE;
    const finish = () => {
      speaking.delete(utterance);
      resolve();
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    speaking.add(utterance);
    window.speechSynthesis.speak(utterance);
  });
}

export function stopSpeaking(): void {
  if (canSpeak()) window.speechSynthesis.cancel();
}

export type ListenOutcome =
  | { kind: "heard"; text: string }
  | { kind: "silence" }
  | { kind: "blocked" } // microphone permission denied or unavailable
  | { kind: "stopped" };

export type Listening = { result: Promise<ListenOutcome>; stop: () => void };

// Listens for one spoken answer. Speech recognition in Chrome and Edge is
// processed by the browser vendor's online service.
export function listenOnce(lang = "en-US"): Listening {
  const Ctor = getRecognitionConstructor();
  if (!Ctor) return { result: Promise.resolve({ kind: "blocked" }), stop: () => {} };

  const recognition = new Ctor();
  recognition.lang = lang;
  recognition.interimResults = false;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;

  let outcome: ListenOutcome = { kind: "silence" };
  const result = new Promise<ListenOutcome>((resolve) => {
    recognition.onresult = (event) => {
      const text = Array.from(event.results)
        .map((r) => r[0]?.transcript ?? "")
        .join(" ")
        .trim();
      outcome = text ? { kind: "heard", text } : { kind: "silence" };
    };
    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed" || event.error === "audio-capture") {
        outcome = { kind: "blocked" };
      } else if (event.error === "aborted") {
        outcome = { kind: "stopped" };
      }
    };
    recognition.onend = () => resolve(outcome);
  });

  try {
    recognition.start();
  } catch {
    return { result: Promise.resolve({ kind: "blocked" }), stop: () => {} };
  }

  return {
    result,
    stop: () => {
      outcome = { kind: "stopped" };
      recognition.abort();
    },
  };
}
