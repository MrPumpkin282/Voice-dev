import { useEffect, useId, useRef, useState } from "react";
import { ArrowUp, Mic } from "lucide-react";

export function CommandBar({ focusSignal, micLive, onToggleMic, onSubmit }) {
  const [value, setValue] = useState("");
  const inputRef = useRef(null);
  const inputId = useId();
  const hasText = value.trim().length > 0;

  useEffect(() => {
    if (focusSignal > 0) inputRef.current?.focus();
  }, [focusSignal]);

  const handleSubmit = (event) => {
    event.preventDefault();
    if (!hasText) return;
    onSubmit(value);
    setValue("");
  };

  const handleKeyDown = (event) => {
    if (event.key !== "Escape") return;
    setValue("");
    event.currentTarget.blur();
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="sunken-well flex w-full max-w-xl items-center gap-3 rounded-full py-1.5 pl-4 pr-1.5"
    >
      <button
        type="button"
        onClick={onToggleMic}
        aria-label={micLive ? "Stop recording and send" : "Start voice capture"}
        className={`flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors ${
          micLive
            ? "bg-[#05F2DB]/20 text-[#05F2DB] shadow-[0_0_12px_rgba(5,242,219,0.45)]"
            : "text-[#E6F4F5]/60 hover:text-[#05F2DB]"
        }`}
      >
        <Mic className="size-4" aria-hidden="true" />
      </button>

      <label htmlFor={inputId} className="sr-only">
        Developer command
      </label>
      <input
        id={inputId}
        ref={inputRef}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={handleKeyDown}
        autoComplete="off"
        placeholder="Type a command, e.g. summarize PR 1"
        className="min-w-0 flex-1 border-0 bg-transparent py-2 font-sans text-[17px] font-medium text-[#E6F4F5]/87 outline-none placeholder:text-[#E6F4F5]/38 focus:ring-0 focus-visible:outline-none"
      />
      <button
        type="submit"
        disabled={!hasText}
        tabIndex={hasText ? 0 : -1}
        aria-label="Send command"
        className={`flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#05F2DB] text-[#012326] transition-[opacity,scale] duration-200 hover:brightness-110 ${
          hasText ? "scale-100 opacity-100" : "pointer-events-none scale-90 opacity-0"
        }`}
      >
        <ArrowUp className="size-4" aria-hidden="true" />
      </button>
    </form>
  );
}
