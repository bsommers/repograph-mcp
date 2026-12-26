export function RingMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx="18"
        cy="18"
        r="14"
        stroke="var(--or-accent)"
        strokeWidth="2.5"
      />
      <circle
        cx="18"
        cy="18"
        r="9.5"
        stroke="var(--or-border)"
        strokeWidth="1"
        strokeDasharray="3 3"
      />
      <circle cx="18" cy="4" r="1.8" fill="var(--or-accent)" />
      <circle cx="32" cy="18" r="1.5" fill="var(--or-muted)" />
      <circle cx="18" cy="32" r="1.5" fill="var(--or-muted)" />
      <circle cx="4" cy="18" r="1.5" fill="var(--or-muted)" />
    </svg>
  );
}
