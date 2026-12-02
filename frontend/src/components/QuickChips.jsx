import { QUICK_COMMANDS } from "../lib/orchestrator";

export function QuickChips({ onSelect, subtle = false }) {
  return (
    <ul className="flex flex-wrap justify-center gap-2.5" aria-label="Quick commands">
      {QUICK_COMMANDS.map((command, index) => (
        <li key={command}>
          <button
            type="button"
            onClick={() => onSelect(command)}
            className={`tactile-chip cursor-pointer rounded-full px-4 py-1.5 text-[15px] font-semibold transition-colors ${
              subtle
                ? "border-[#E6F4F5]/5 border-t-[#05F2DB]/18 text-[#E6F4F5]/65 hover:text-[#E6F4F5]"
                : "text-[#E6F4F5]/80 hover:text-[#E6F4F5]"
            } ${
              index % 2 === 0
                ? "hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_12px_24px_rgba(0,6,10,0.6),0_0_14px_-4px_rgba(5,242,219,0.35)]"
                : "hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_12px_24px_rgba(0,6,10,0.6),0_0_14px_-4px_rgba(242,5,203,0.35)]"
            }`}
          >
            {command}
          </button>
        </li>
      ))}
    </ul>
  );
}
