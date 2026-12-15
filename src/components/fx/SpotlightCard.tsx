// Adapted from Aceternity UI "Card Spotlight" and Magic UI "Magic Card" (MIT).
// The pointer position is written to CSS variables; the card reveals a hard
// signal-orange border and a dot grid around the cursor instead of a soft glow.
import { useRef, type CSSProperties, type ElementType, type ReactNode } from "react";

interface SpotlightCardProps {
  children: ReactNode;
  as?: ElementType;
  className?: string;
  style?: CSSProperties;
}

export function SpotlightCard({
  children,
  as: Tag = "div",
  className = "",
  style,
}: SpotlightCardProps) {
  const ref = useRef<HTMLElement>(null);
  return (
    <Tag
      ref={ref}
      className={`spot ${className}`}
      style={style}
      onPointerMove={(e: React.PointerEvent<HTMLElement>) => {
        const el = ref.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        el.style.setProperty("--mx", `${e.clientX - r.left}px`);
        el.style.setProperty("--my", `${e.clientY - r.top}px`);
      }}
    >
      {children}
    </Tag>
  );
}
