import { CommandBar } from "./CommandBar";
import { HudBackdrop } from "./HudBackdrop";
import { QuickChips } from "./QuickChips";
import { ShortcutBar } from "./ShortcutBar";
import { SpokePill } from "./SpokePill";
import { Transcript } from "./Transcript";
import { VoiceOrb } from "./VoiceOrb";

export function VoiceStage({
  isActivated,
  view,
  liveTranscript,
  focusSignal,
  onActivate,
  onToggleMic,
  onCommand,
  getAnalyser,
}) {
  const calmPeripheral = view.state === "idle" || view.state === "listening";

  return (
    <div className="relative h-full min-h-0 overflow-hidden">
      <HudBackdrop activated={isActivated} />

      <section
        aria-label="Voice stage"
        className="relative z-10 flex h-full min-h-0 flex-col overflow-x-hidden overflow-y-auto"
      >
        <div className="flex flex-1 flex-col items-center justify-center gap-5 px-6 py-6">
          <VoiceOrb
            state={view.state}
            isActivated={isActivated}
            onPress={onActivate}
            getAnalyser={getAnalyser}
          />

          <div
            className={`flex w-full justify-center transition-[min-height] duration-500 ${
              isActivated ? "min-h-10" : "min-h-0"
            }`}
          >
            {isActivated && view.spoke && <SpokePill spoke={view.spoke} detail={view.detail} />}
          </div>

          <Transcript isActivated={isActivated} view={view} liveTranscript={liveTranscript} />

          {!isActivated && (
            <button
              type="button"
              onClick={onActivate}
              className="cursor-pointer rounded-full bg-[#05F2DB] px-7 py-2 text-[17px] font-bold tracking-wide text-[#012326] shadow-[0_0_24px_-4px_rgba(5,242,219,0.55)] transition-[filter,transform] duration-200 hover:-translate-y-0.5 hover:brightness-110"
            >
              Activate Voice Assistant
            </button>
          )}

          <div
            className={`transition-opacity duration-500 ${
              calmPeripheral ? "opacity-75 hover:opacity-100 focus-within:opacity-100" : "opacity-100"
            }`}
          >
            <QuickChips onSelect={onCommand} subtle={calmPeripheral} />
          </div>
        </div>

        <div
          className={`flex flex-col items-center gap-2.5 px-6 pb-5 transition-opacity duration-500 ${
            calmPeripheral ? "opacity-80 hover:opacity-100 focus-within:opacity-100" : "opacity-100"
          }`}
        >
          <CommandBar
            focusSignal={focusSignal}
            micLive={view.micLive}
            onToggleMic={onToggleMic}
            onSubmit={onCommand}
          />
          <ShortcutBar />
        </div>
      </section>
    </div>
  );
}
