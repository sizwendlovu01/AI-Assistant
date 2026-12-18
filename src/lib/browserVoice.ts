// The coach's voice: a thin wrapper around the browser's free speechSynthesis.
// Call these only from event handlers or effects (they need `window`).
// Listening lives in speechListener.ts.

import { COACH_SPEECH_RATE, pickVoice } from "./coachScript";

export function canSpeak(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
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
