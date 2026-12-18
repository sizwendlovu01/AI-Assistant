"use client";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { canSpeak, speak, stopSpeaking } from "@/lib/browserVoice";
import {
  canListen,
  listenForAnswer,
  preferredEnglishLang,
  type Listening,
  type ListenStatus,
} from "@/lib/speechListener";
import {
  COACH_CLOSING,
  COACH_DONE,
  COACH_QUESTIONS,
  firstName,
  isUsableAnswer,
  type Answers,
} from "@/lib/coachScript";
import { useUser } from "@clerk/nextjs";
import { useAction } from "convex/react";
import { ConvexError } from "convex/values";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "../../../convex/_generated/api";

type Message = { role: "assistant" | "user"; content: string };

// Plain-language microphone status, so the user can see whether they are heard.
function describeMicStatus(status: ListenStatus, lang: string): string {
  switch (status.kind) {
    case "starting":
      return "Microphone: starting...";
    case "mic-on":
      return `Microphone on (${lang}). Speak whenever you're ready.`;
    case "sound":
      return "Microphone: hearing sound...";
    case "speech":
      return "Microphone: hearing your voice...";
    case "error":
      switch (status.code) {
        case "network":
          return "Microphone error: the browser's speech service can't be reached. Check your internet connection.";
        case "no-speech":
          return "Microphone: no speech detected. Try speaking a little closer to the microphone.";
        case "language-not-supported":
          return `Microphone error: this browser can't recognise ${lang}.`;
        case "not-allowed":
        case "service-not-allowed":
          return "Microphone error: access is blocked. Allow the microphone in the address bar.";
        case "audio-capture":
          return "Microphone error: no microphone was found.";
        case "aborted":
          return "Microphone: stopped.";
        default:
          return `Microphone error: ${status.code}`;
      }
  }
}

// Times a question is asked before the coach gives up waiting for an answer.
const MAX_ATTEMPTS = 3;

const GenerateProgramPage = () => {
  const [callActive, setCallActive] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [awaitingAnswer, setAwaitingAnswer] = useState(false);
  const [voiceInput, setVoiceInput] = useState(true);
  const [typedAnswer, setTypedAnswer] = useState("");
  // Words recognised so far for the current answer, shown while the user speaks.
  const [liveTranscript, setLiveTranscript] = useState("");
  const [micStatus, setMicStatus] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [callEnded, setCallEnded] = useState(false);

  const [startError, setStartError] = useState<string | null>(null);

  const { user, isLoaded } = useUser();
  const router = useRouter();
  const generatePlan = useAction(api.coach.generatePlan);

  const messageContainerRef = useRef<HTMLDivElement>(null);

  // Incremented to cancel a running conversation (End Call, leaving the page).
  const sessionRef = useRef(0);
  const listeningRef = useRef<Listening | null>(null);
  const answerRef = useRef<((text: string) => void) | null>(null);
  const micBlockedRef = useRef(false);

  const fullName = user
    ? [user.firstName, user.lastName].filter(Boolean).join(" ") || "There"
    : "There";

  // auto-scroll messages
  useEffect(() => {
    if (messageContainerRef.current) {
      messageContainerRef.current.scrollTop = messageContainerRef.current.scrollHeight;
    }
  }, [messages, liveTranscript]);

  // navigate user to profile page after the plan is ready
  useEffect(() => {
    if (callEnded) {
      const redirectTimer = setTimeout(() => {
        router.push("/profile");
      }, 1500);

      return () => clearTimeout(redirectTimer);
    }
  }, [callEnded, router]);

  const stopConversation = () => {
    sessionRef.current++;
    listeningRef.current?.stop();
    listeningRef.current = null;
    answerRef.current?.("");
    stopSpeaking();
    setIsSpeaking(false);
    setIsListening(false);
    setAwaitingAnswer(false);
    setCallActive(false);
  };

  // stop speaking and release the microphone when the user leaves the page
  useEffect(() => {
    // These refs hold mutable values, not DOM nodes, so reading them at cleanup is intended.
    const session = sessionRef;
    const listening = listeningRef;
    const answer = answerRef;
    return () => {
      session.current++;
      listening.current?.stop();
      answer.current?.("");
      stopSpeaking();
    };
  }, []);

  const say = async (session: number, text: string) => {
    if (session !== sessionRef.current) return;
    setMessages((prev) => [...prev, { role: "assistant", content: text }]);
    setIsSpeaking(true);
    await speak(text);
    setIsSpeaking(false);
  };

  // Resolves with the user's next answer, spoken or typed, whichever comes
  // first. Resolves with "" when nothing was heard.
  const getAnswer = (): Promise<string> =>
    new Promise((resolve) => {
      let settled = false;
      const finish = (text: string) => {
        if (settled) return;
        settled = true;
        answerRef.current = null;
        const listening = listeningRef.current;
        listeningRef.current = null;
        listening?.stop();
        setIsListening(false);
        setAwaitingAnswer(false);
        setLiveTranscript("");
        resolve(text);
      };
      answerRef.current = finish;
      setAwaitingAnswer(true);

      // Without a microphone, wait for a typed answer.
      if (micBlockedRef.current || !canListen()) return;

      // Start listening straight away so the first words are not lost.
      const lang = preferredEnglishLang(navigator.languages ?? [navigator.language]);
      const listening = listenForAnswer({
        lang,
        onInterim: setLiveTranscript,
        onStatus: (status) => setMicStatus(describeMicStatus(status, lang)),
      });
      listeningRef.current = listening;
      setIsListening(true);
      listening.result.then((outcome) => {
        if (listeningRef.current !== listening) return; // already answered by typing
        listeningRef.current = null;
        setIsListening(false);
        if (outcome.kind === "heard") finish(outcome.text);
        else if (outcome.kind === "silence") finish("");
        else if (outcome.kind === "blocked") {
          micBlockedRef.current = true;
          setVoiceInput(false);
        }
      });
    });

  const runConversation = async (session: number) => {
    const name = firstName(user);
    const answers = {} as Answers;
    const cancelled = () => session !== sessionRef.current;

    for (const question of COACH_QUESTIONS) {
      let answer = "";
      for (let attempt = 0; attempt < MAX_ATTEMPTS && !isUsableAnswer(answer); attempt++) {
        await say(
          session,
          attempt === 0 ? question.ask(name) : `Sorry, I didn't catch that. ${question.retry}`
        );
        if (cancelled()) return;
        answer = await getAnswer();
        if (cancelled()) return;
        if (answer.trim()) {
          setMessages((prev) => [...prev, { role: "user", content: answer.trim() }]);
        }
      }
      if (!isUsableAnswer(answer)) {
        await say(
          session,
          "I couldn't hear an answer, so I'll stop here. Press Start Call whenever you're ready to try again."
        );
        if (!cancelled()) stopConversation();
        return;
      }
      answers[question.key] = answer.trim();
    }

    // Start building the plan right away; the coach's closing line plays while
    // it is generated instead of before.
    setGenerating(true);
    const plan = generatePlan({ answers }).then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error })
    );
    await say(session, COACH_CLOSING);

    try {
      const outcome = await plan;
      if (!outcome.ok) throw outcome.error;
      setGenerating(false);
      await say(session, COACH_DONE);
      setCallActive(false);
      setCallEnded(true);
    } catch (error) {
      console.error("Plan generation failed", error);
      setGenerating(false);
      setCallActive(false);
      setStartError(
        error instanceof ConvexError && typeof error.data === "string"
          ? error.data
          : "Sorry, we couldn't generate your plan. Please try again."
      );
    }
  };

  const startCall = () => {
    if (!user) {
      setStartError("Please wait for your account to load, then try again.");
      return;
    }
    if (!canSpeak()) {
      setStartError("This browser can't play the coach's voice. Please use Chrome or Edge.");
      return;
    }

    const session = ++sessionRef.current;
    micBlockedRef.current = false;
    setVoiceInput(canListen());
    setStartError(null);
    setMessages([]);
    setTypedAnswer("");
    setMicStatus(null);
    setCallEnded(false);
    setCallActive(true);
    void runConversation(session);
  };

  const toggleCall = () => {
    if (callActive) stopConversation();
    else startCall();
  };

  const submitTypedAnswer = (event: React.FormEvent) => {
    event.preventDefault();
    const text = typedAnswer.trim();
    if (!text || !answerRef.current) return;
    setTypedAnswer("");
    answerRef.current(text);
  };

  return (
    <div className="flex flex-col min-h-screen text-foreground overflow-hidden  pb-6 pt-24">
      <div className="container mx-auto px-4 h-full max-w-5xl">
        {/* Title */}
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold font-mono">
            <span>Generate Your </span>
            <span className="text-primary uppercase">Fitness Program</span>
          </h1>
          <p className="text-muted-foreground mt-2">
            Have a voice conversation with our AI assistant to create your personalized plan
          </p>
        </div>

        {/* VIDEO CALL AREA */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
          {/* AI ASSISTANT CARD */}
          <Card className="bg-card/90 backdrop-blur-sm border border-border overflow-hidden relative">
            <div className="aspect-video flex flex-col items-center justify-center p-6 relative">
              {/* AI VOICE ANIMATION */}
              <div
                className={`absolute inset-0 ${
                  isSpeaking ? "opacity-30" : "opacity-0"
                } transition-opacity duration-300`}
              >
                {/* Voice wave animation when speaking */}
                <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 flex justify-center items-center h-20">
                  {[...Array(5)].map((_, i) => (
                    <div
                      key={i}
                      className={`mx-1 h-16 w-1 bg-primary rounded-full ${
                        isSpeaking ? "animate-sound-wave" : ""
                      }`}
                      style={{
                        animationDelay: `${i * 0.1}s`,
                        height: isSpeaking ? `${Math.random() * 50 + 20}%` : "5%",
                      }}
                    />
                  ))}
                </div>
              </div>

              {/* AI IMAGE */}
              <div className="relative size-32 mb-4">
                <div
                  className={`absolute inset-0 bg-primary opacity-10 rounded-full blur-lg ${
                    isSpeaking ? "animate-pulse" : ""
                  }`}
                />

                <div className="relative w-full h-full rounded-full bg-card flex items-center justify-center border border-border overflow-hidden">
                  <div className="absolute inset-0 bg-gradient-to-b from-primary/10 to-secondary/10"></div>
                  <img
                    src="/ai-avatar.png"
                    alt="AI Assistant"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>

              <h2 className="text-xl font-bold text-foreground">CodeFlex AI</h2>
              <p className="text-sm text-muted-foreground mt-1">Fitness & Diet Coach</p>

              {/* SPEAKING INDICATOR */}

              <div
                className={`mt-4 flex items-center gap-2 px-3 py-1 rounded-full bg-card border border-border ${
                  isSpeaking ? "border-primary" : ""
                }`}
              >
                <div
                  className={`w-2 h-2 rounded-full ${
                    isSpeaking ? "bg-primary animate-pulse" : "bg-muted"
                  }`}
                />

                <span className="text-xs text-muted-foreground">
                  {isSpeaking
                    ? "Speaking..."
                    : generating
                      ? "Creating your plan..."
                      : callActive
                        ? awaitingAnswer
                          ? "Waiting for your answer..."
                          : "Thinking..."
                        : callEnded
                          ? "Redirecting to profile..."
                          : "Waiting..."}
                </span>
              </div>
            </div>
          </Card>

          {/* USER CARD */}
          <Card className={`bg-card/90 backdrop-blur-sm border overflow-hidden relative`}>
            <div className="aspect-video flex flex-col items-center justify-center p-6 relative">
              {/* User Image */}
              <div className="relative size-32 mb-4">
                {user?.imageUrl ? (
                  <img
                    src={user.imageUrl}
                    alt="User"
                    className="size-full object-cover rounded-full"
                  />
                ) : (
                  <div className="size-full rounded-full bg-muted" />
                )}
              </div>

              <h2 className="text-xl font-bold text-foreground">You</h2>
              <p className="text-sm text-muted-foreground mt-1">
                {user ? (fullName === "There" ? "Your account" : fullName) : "Guest"}
              </p>

              {/* User Ready Text */}
              <div
                className={`mt-4 flex items-center gap-2 px-3 py-1 rounded-full bg-card border ${
                  isListening ? "border-primary" : ""
                }`}
              >
                <div
                  className={`w-2 h-2 rounded-full ${
                    isListening ? "bg-primary animate-pulse" : "bg-muted"
                  }`}
                />
                <span className="text-xs text-muted-foreground">
                  {isListening ? "Listening..." : "Ready"}
                </span>
              </div>
            </div>
          </Card>
        </div>

        {/* ANSWER TIMING TIP: the microphone needs a moment to switch on after each question */}
        {!callEnded && (
          <div
            role="note"
            className="w-full mb-6 rounded-xl border border-primary/40 bg-primary/10 px-4 py-3 text-center text-sm text-foreground"
          >
            <span className="font-semibold text-primary">Tip:</span> After the coach finishes
            each question, wait about <span className="font-semibold">4 seconds</span> before you
            answer, so the microphone can hear every word.
          </div>
        )}

        {/* MESSAGE COINTER  */}
        {messages.length > 0 && (
          <div
            ref={messageContainerRef}
            className="w-full bg-card/90 backdrop-blur-sm border border-border rounded-xl p-4 mb-8 h-64 overflow-y-auto transition-all duration-300 scroll-smooth"
          >
            <div className="space-y-3">
              {messages.map((msg, index) => (
                <div key={index} className="message-item animate-fadeIn">
                  <div className="font-semibold text-xs text-muted-foreground mb-1">
                    {msg.role === "assistant" ? "CodeFlex AI" : "You"}:
                  </div>
                  <p className="text-foreground">{msg.content}</p>
                </div>
              ))}

              {liveTranscript && (
                <div className="message-item" aria-live="polite">
                  <div className="font-semibold text-xs text-muted-foreground mb-1">
                    You (speaking):
                  </div>
                  <p className="text-foreground/70 italic">{liveTranscript}</p>
                </div>
              )}

              {callEnded && (
                <div className="message-item animate-fadeIn">
                  <div className="font-semibold text-xs text-primary mb-1">System:</div>
                  <p className="text-foreground">
                    Your plan is ready. Redirecting to your profile...
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TYPED ANSWERS: always available, and the only input without a microphone */}
        {callActive && !generating && (
          <form onSubmit={submitTypedAnswer} className="w-full flex gap-2 mb-6">
            <label htmlFor="typed-answer" className="sr-only">
              Type your answer
            </label>
            <input
              id="typed-answer"
              value={typedAnswer}
              onChange={(e) => setTypedAnswer(e.target.value)}
              maxLength={200}
              autoComplete="off"
              placeholder={
                voiceInput ? "Speak your answer, or type it here" : "Type your answer here"
              }
              className="flex-1 rounded-xl border border-border bg-card/90 px-4 py-2 text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
            />
            <Button type="submit" disabled={!awaitingAnswer || !typedAnswer.trim()}>
              Send
            </Button>
          </form>
        )}

        {callActive && voiceInput && micStatus && (
          <p
            className={`mb-4 text-center text-sm ${
              micStatus.startsWith("Microphone error") ? "text-destructive" : "text-muted-foreground"
            }`}
            aria-live="polite"
          >
            {micStatus}
          </p>
        )}

        {callActive && !voiceInput && (
          <p className="mb-4 text-center text-sm text-muted-foreground">
            Voice answers are unavailable (microphone blocked or not supported in this browser).
            Type your answers in the box above.
          </p>
        )}

        {/* CALL CONTROLS */}
        <div className="w-full flex justify-center gap-4">
          <Button
            className={`w-40 text-xl rounded-3xl ${
              callActive
                ? "bg-destructive hover:bg-destructive/90"
                : callEnded
                  ? "bg-green-600 hover:bg-green-700"
                  : "bg-primary hover:bg-primary/90"
            } text-white relative`}
            onClick={toggleCall}
            disabled={generating || callEnded || !isLoaded}
          >
            {generating && (
              <span className="absolute inset-0 rounded-full animate-ping bg-primary/50 opacity-75"></span>
            )}

            <span>
              {generating
                ? "Creating..."
                : callActive
                  ? "End Call"
                  : callEnded
                    ? "View Profile"
                    : "Start Call"}
            </span>
          </Button>
        </div>

        {!callActive && !callEnded && (
          <p className="mt-4 text-center text-xs text-muted-foreground">
            Uses your browser&apos;s built-in voice. Works best in Chrome or Edge.
          </p>
        )}

        {startError && (
          <p role="alert" className="mt-4 text-center text-sm text-destructive">
            {startError}
          </p>
        )}
      </div>
    </div>
  );
};
export default GenerateProgramPage;
