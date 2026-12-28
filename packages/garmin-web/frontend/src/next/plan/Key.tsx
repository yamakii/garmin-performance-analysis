/** What the bars of a figure mean, a swatch and a word each. */
export default function Key({ items }: { items: [look: string, label: string][] }) {
  return (
    <ul className="nx-key" aria-label="図の見方">
      {items.map(([look, label]) => (
        <li key={label}>
          <svg className="nx-swatch" viewBox="0 0 9 9" aria-hidden="true">
            {look === "nx-s-planned" ? (
              <path d="M0 4.5H9" className={look} />
            ) : (
              <rect x={1} y={1} width={7} height={7} className={look} />
            )}
          </svg>
          {label}
        </li>
      ))}
    </ul>
  );
}
