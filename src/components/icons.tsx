/**
 * 20×20 outline icons in one stroke weight, drawn to match the staff navigation.
 * Use these instead of emoji or Unicode glyphs, which render differently on every device.
 */
const PATHS = {
  speaker: "M3.5 7.5h3l4-3.5v12l-4-3.5h-3zM13.5 7a4 4 0 0 1 0 6M15.6 4.9a7 7 0 0 1 0 10.2",
  check: "M4.5 10.5l3.5 3.5 7.5-8",
  alert: "M10 3.5 2.5 16.5h15zM10 8.5v3.5M10 14.4v.1",
  arrowLeft: "M16 10H4.5M9 5.5 4.5 10 9 14.5",
  arrowRight: "M4 10h11.5M11 5.5l4.5 4.5-4.5 4.5",
  grip: "M8 6v.1M12 6v.1M8 10v.1M12 10v.1M8 14v.1M12 14v.1",
  flag: "M5 17.5v-14M5 4h9l-2 3.5 2 3.5H5",
  help: "M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15ZM7.8 7.8a2.3 2.3 0 0 1 4.4.9c0 1.6-2.2 2-2.2 3.3M10 14.2v.1",
  mic: "M10 12.5a2.5 2.5 0 0 0 2.5-2.5V5a2.5 2.5 0 0 0-5 0v5a2.5 2.5 0 0 0 2.5 2.5ZM5 9.5a5 5 0 0 0 10 0M10 14.5v3",
  play: "M6.5 4.5v11l9-5.5z",
  stop: "M5.5 5.5h9v9h-9z",
  close: "M5 5l10 10M15 5 5 15",
  cross: "M6 6l8 8M14 6l-8 8",
  cloudOff: "M6 15.5h7.5a3.5 3.5 0 0 0 .9-6.9A5 5 0 0 0 5 7.5a4 4 0 0 0 1 8ZM3 3l14 14",
  clock: "M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15ZM10 6v4l2.5 2.5",
  more: "M5 10h.1M10 10h.1M15 10h.1",
  sliders: "M3.5 6h8M14.5 6h2M3.5 14h2M8.5 14h8M13 4v4M7 12v4",
  undo: "M7 4.5 3.5 8 7 11.5M3.5 8h8.5a4.5 4.5 0 0 1 0 9H9",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "size-[18px]", label }: { name: IconName; className?: string; label?: string }) {
  // Dot-like marks need a heavier stroke to read at 18 px.
  const dots = name === "grip" || name === "more";
  return (
    <svg
      viewBox="0 0 20 20"
      fill={name === "play" || name === "stop" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={dots ? 2.5 : 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`shrink-0 ${className}`}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
