import type { ReactNode } from "react";

/**
 * A paragraph the coach wrote; its line breaks are kept. Older notes hold long
 * internal names, which no phone line can fit unbroken.
 */
export function Prose({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      className={`max-w-[720px] wrap-anywhere text-[15px] leading-[1.8] whitespace-pre-line text-ink-soft ${className}`}
    >
      {children}
    </p>
  );
}
