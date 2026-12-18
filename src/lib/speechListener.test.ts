import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { listenForAnswer, preferredEnglishLang, type RecognitionLike } from "./speechListener";

type Segment = { transcript: string; isFinal: boolean };

// Minimal stand-in for the browser's SpeechRecognition.
class FakeRecognition implements RecognitionLike {
  static last: FakeRecognition;
  lang = "";
  interimResults = false;
  continuous = false;
  maxAlternatives = 1;
  onresult: RecognitionLike["onresult"] = null;
  onerror: RecognitionLike["onerror"] = null;
  onend: RecognitionLike["onend"] = null;
  onaudiostart: RecognitionLike["onaudiostart"] = null;
  onsoundstart: RecognitionLike["onsoundstart"] = null;
  onspeechstart: RecognitionLike["onspeechstart"] = null;
  started = false;
  aborted = false;
  constructor() {
    FakeRecognition.last = this;
  }
  start() {
    this.started = true;
  }
  abort() {
    this.aborted = true;
    this.onend?.();
  }
  emit(segments: Segment[]) {
    const results = segments.map((s) => Object.assign([{ transcript: s.transcript }], { isFinal: s.isFinal }));
    this.onresult?.({ results });
  }
  fail(error: string) {
    this.onerror?.({ error });
    this.onend?.();
  }
}

const listen = (overrides: Partial<Parameters<typeof listenForAnswer>[0]> = {}) =>
  listenForAnswer({ Recognition: FakeRecognition, silenceMs: 1200, noSpeechMs: 8000, ...overrides });

describe("listenForAnswer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test("listens continuously with live (interim) results in the given language", () => {
    listen({ lang: "en-ZA" });
    const r = FakeRecognition.last;
    expect(r.started).toBe(true);
    expect(r.continuous).toBe(true);
    expect(r.interimResults).toBe(true);
    expect(r.lang).toBe("en-ZA");
  });

  test("shows words live and answers soon after the user stops talking", async () => {
    const onInterim = vi.fn();
    const { result } = listen({ onInterim });
    const r = FakeRecognition.last;
    r.emit([{ transcript: "I am", isFinal: false }]);
    r.emit([{ transcript: "I am twenty eight", isFinal: false }]);
    expect(onInterim).toHaveBeenLastCalledWith("I am twenty eight");

    vi.advanceTimersByTime(1199);
    r.emit([{ transcript: "I am twenty eight years old", isFinal: false }]); // still talking
    vi.advanceTimersByTime(1200);
    await expect(result).resolves.toEqual({ kind: "heard", text: "I am twenty eight years old" });
    expect(r.aborted).toBe(true);
  });

  test("keeps every word across a pause, joining finished and in-progress phrases", async () => {
    const { result } = listen();
    const r = FakeRecognition.last;
    r.emit([{ transcript: "I want to build muscle", isFinal: true }]);
    vi.advanceTimersByTime(900); // short pause mid-answer
    r.emit([
      { transcript: "I want to build muscle", isFinal: true },
      { transcript: " and lose some fat", isFinal: false },
    ]);
    vi.advanceTimersByTime(1200);
    await expect(result).resolves.toEqual({
      kind: "heard",
      text: "I want to build muscle and lose some fat",
    });
  });

  test("keeps what was said if the browser ends the session early", async () => {
    const { result } = listen();
    const r = FakeRecognition.last;
    r.emit([{ transcript: "three days", isFinal: false }]);
    r.onend?.();
    await expect(result).resolves.toEqual({ kind: "heard", text: "three days" });
  });

  test("reports silence when nothing is said", async () => {
    const { result } = listen();
    vi.advanceTimersByTime(8000);
    await expect(result).resolves.toEqual({ kind: "silence" });
    expect(FakeRecognition.last.aborted).toBe(true);
  });

  test("reports a blocked microphone", async () => {
    const { result } = listen();
    FakeRecognition.last.fail("not-allowed");
    await expect(result).resolves.toEqual({ kind: "blocked" });
  });

  test("can be stopped", async () => {
    const { result, stop } = listen();
    FakeRecognition.last.emit([{ transcript: "half an answer", isFinal: false }]);
    stop();
    await expect(result).resolves.toEqual({ kind: "stopped" });
  });

  test("reports blocked when speech recognition is unavailable", async () => {
    const { result } = listenForAnswer({ Recognition: null });
    await expect(result).resolves.toEqual({ kind: "blocked" });
  });
});

describe("listenForAnswer status reporting", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test("reports each step so the user can see whether the microphone hears them", () => {
    const onStatus = vi.fn();
    listen({ onStatus });
    const r = FakeRecognition.last;
    expect(onStatus).toHaveBeenLastCalledWith({ kind: "starting" });
    r.onaudiostart?.();
    expect(onStatus).toHaveBeenLastCalledWith({ kind: "mic-on" });
    r.onsoundstart?.();
    expect(onStatus).toHaveBeenLastCalledWith({ kind: "sound" });
    r.onspeechstart?.();
    expect(onStatus).toHaveBeenLastCalledWith({ kind: "speech" });
  });

  test("reports recognition errors by name", () => {
    const onStatus = vi.fn();
    listen({ onStatus });
    FakeRecognition.last.fail("network");
    expect(onStatus).toHaveBeenCalledWith({ kind: "error", code: "network" });
  });
});

describe("preferredEnglishLang", () => {
  test("uses the user's own English variant for better accent recognition", () => {
    expect(preferredEnglishLang(["en-ZA", "en"])).toBe("en-ZA");
    expect(preferredEnglishLang(["af-ZA", "en-GB"])).toBe("en-GB");
  });

  test("falls back to US English", () => {
    expect(preferredEnglishLang(["fr-FR"])).toBe("en-US");
    expect(preferredEnglishLang([])).toBe("en-US");
    expect(preferredEnglishLang(["en"])).toBe("en-US");
  });
});
