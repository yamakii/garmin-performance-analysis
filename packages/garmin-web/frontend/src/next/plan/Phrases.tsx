/** Short facts in a row; a line breaks between two of them, not inside one. */
export default function Phrases({ parts }: { parts: string[] }) {
  return (
    <>
      {parts.map((part, index) => (
        <span key={part} className="nx-phrase">
          {part}
          {index < parts.length - 1 && "、"}
        </span>
      ))}
    </>
  );
}
