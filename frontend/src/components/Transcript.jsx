import { WELCOME_MESSAGE } from "../lib/orchestrator";

const ACTIVE_HINT = {
  idle: "Tap the orb, press Space to speak, or type a command below.",
  listening: "Listening… Tap the orb or press Space to send.",
  thinking: "Thinking it through…",
  executing: "Working on it…",
  speaking: "",
};

export function Transcript({ isActivated, view, liveTranscript = "" }) {
  const speaking = view.state === "speaking" && Boolean(view.reply);
  const listening = isActivated && view.state === "listening";
  const hasAuthoritativeUserText = Boolean(view.userText);
  const showLivePreview =
    !hasAuthoritativeUserText &&
    Boolean(liveTranscript) &&
    (view.state === "listening" || view.state === "thinking" || view.state === "executing");

  return (
    <div
      className="flex min-h-[6.5rem] w-full max-w-xl flex-col items-center justify-start gap-2 text-center"
      aria-live="polite"
    >
      {!isActivated ? (
        <p className="ink-primary text-balance text-[18px] font-medium leading-relaxed">
          {WELCOME_MESSAGE}
        </p>
      ) : listening ? (
        showLivePreview ? (
          <div className="flex flex-col items-center gap-1.5">
            <span className="micro-label inline-flex items-center gap-1.5 rounded-full border border-[#05F2DB]/30 bg-[#01171a]/75 px-2.5 py-0.5 text-[#05F2DB]/85">
              <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-[#05F2DB]" />
              Live Preview
            </span>
            <p className="text-pretty text-[17px] font-medium italic leading-relaxed text-[#E6F4F5]/65">
              <span className="sr-only">Live preview: </span>
              {`“${liveTranscript}”`}
            </p>
            <p className="text-[13px] font-medium tracking-wide text-[#05F2DB]/75">
              Tap the orb or press Space to send
            </p>
          </div>
        ) : (
          <p className="text-pretty text-[18px] font-medium leading-relaxed text-[#E6F4F5]/80">
            {ACTIVE_HINT.listening}
          </p>
        )
      ) : (
        <>
          {hasAuthoritativeUserText ? (
            <p className="ink-primary text-pretty text-[16px] font-semibold not-italic leading-relaxed transition-colors duration-200">
              <span className="sr-only">You said: </span>
              {`“${view.userText}”`}
            </p>
          ) : (
            showLivePreview && (
              <div className="flex flex-col items-center gap-1">
                <span className="micro-label inline-flex items-center gap-1.5 rounded-full border border-[#05F2DB]/25 bg-[#01171a]/70 px-2 py-0.5 text-[#05F2DB]/75">
                  Live Preview
                </span>
                <p className="text-pretty text-[16px] font-medium italic leading-relaxed text-[#E6F4F5]/60">
                  <span className="sr-only">Live preview: </span>
                  {`“${liveTranscript}”`}
                </p>
              </div>
            )
          )}
          {view.reply ? (
            <div key={view.reply} className="flex flex-col items-center gap-2">
              {speaking && (
                <span className="micro-label flex items-center gap-2 text-[#F205CB]">
                  <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-[#F205CB]" />
                  Assistant is speaking
                </span>
              )}
              <p className="ink-primary text-pretty text-[18px] font-medium leading-relaxed">{view.reply}</p>
            </div>
          ) : (
            <p className="text-pretty text-[18px] font-medium leading-relaxed text-[#E6F4F5]/80">
              {ACTIVE_HINT[view.state]}
            </p>
          )}
        </>
      )}
    </div>
  );
}
