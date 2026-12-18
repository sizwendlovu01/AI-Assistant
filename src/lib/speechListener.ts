// Listens for one spoken answer with the browser's free SpeechRecognition.
//
// It runs in continuous mode with live (interim) results, so words appear as
// they are spoken and a short pause does not cut the answer off. The answer is
// complete once the user has been quiet for `silenceMs`. Recognition in Chrome
// and Edge is processed by the browser vendor's online speech service.

export type ListenOutcome =
  | { kind: "heard"; text: string }
  | { kind: "silence" }
  | { kind: "blocked" } // microphone permission denied or unavailable
  | { kind: "stopped" };

export type Listening = { result: Promise<ListenOutcome>; stop: () => void };

// What the browser reports while listening, shown to the user so they can see
// whether the microphone is picking them up.
export type ListenStatus =
  | { kind: "starting" }
  | { kind: "mic-on" } // the browser opened the microphone
  | { kind: "sound" } // some sound is reaching it
  | { kind: "speech" } // it recognises the sound as speech
  | { kind: "error"; code: string };

// SpeechRecognition is not in TypeScript's DOM types; declare what is used.
type RecognitionResult = ArrayLike<{ transcript: string }> & { isFinal: boolean };
export interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  onaudiostart: (() => void) | null;
  onsoundstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  start(): void;
  abort(): void;
}
export type RecognitionConstructor = new () => RecognitionLike;

export function getRecognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function canListen(): boolean {
  return getRecognitionConstructor() !== null;
}

// Recognition is more accurate in the user's own variant of English
// (for example en-ZA or en-GB) than in a fixed US English model.
export function preferredEnglishLang(languages: readonly string[]): string {
  const english = languages.find((lang) => /^en-[A-Za-z]{2}$/.test(lang));
  return english ?? "en-US";
}

export const SILENCE_MS = 1200; // quiet time that ends an answer
export const NO_SPEECH_MS = 8000; // time to wait for the user to start talking

const BLOCKED_ERRORS = new Set(["not-allowed", "service-not-allowed", "audio-capture"]);

export function listenForAnswer(options: {
  lang?: string;
  onInterim?: (text: string) => void;
  onStatus?: (status: ListenStatus) => void;
  silenceMs?: number;
  noSpeechMs?: number;
  Recognition?: RecognitionConstructor | null;
}): Listening {
  const Ctor = options.Recognition === undefined ? getRecognitionConstructor() : options.Recognition;
  if (!Ctor) return { result: Promise.resolve({ kind: "blocked" }), stop: () => {} };

  const silenceMs = options.silenceMs ?? SILENCE_MS;
  const recognition = new Ctor();
  recognition.lang = options.lang ?? "en-US";
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let text = "";
  let settled = false;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  let resolveResult: (outcome: ListenOutcome) => void = () => {};
  const result = new Promise<ListenOutcome>((resolve) => {
    resolveResult = resolve;
  });

  const finish = (outcome: ListenOutcome) => {
    if (settled) return;
    settled = true;
    clearTimeout(silenceTimer);
    clearTimeout(noSpeechTimer);
    resolveResult(outcome);
    recognition.abort();
  };
  const finishWithText = () => finish(text ? { kind: "heard", text } : { kind: "silence" });

  const noSpeechTimer = setTimeout(() => {
    if (!text) finish({ kind: "silence" });
  }, options.noSpeechMs ?? NO_SPEECH_MS);

  recognition.onresult = (event) => {
    if (settled) return;
    // All results of this session, finished and in progress, make up the answer.
    text = Array.from(event.results)
      .map((r) => r[0]?.transcript ?? "")
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) return;
    options.onInterim?.(text);
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(finishWithText, silenceMs);
  };
  const report = (status: ListenStatus) => {
    if (!settled) options.onStatus?.(status);
  };
  recognition.onaudiostart = () => report({ kind: "mic-on" });
  recognition.onsoundstart = () => report({ kind: "sound" });
  recognition.onspeechstart = () => report({ kind: "speech" });
  recognition.onerror = (event) => {
    report({ kind: "error", code: event.error });
    console.warn("Speech recognition error:", event.error);
    if (BLOCKED_ERRORS.has(event.error)) finish({ kind: "blocked" });
  };
  // The browser may end the session on its own (network hiccup, its own
  // no-speech timeout); keep whatever was heard.
  recognition.onend = finishWithText;

  report({ kind: "starting" });
  try {
    recognition.start();
  } catch {
    finish({ kind: "blocked" });
  }

  return { result, stop: () => finish({ kind: "stopped" }) };
}
