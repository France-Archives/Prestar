import { useState } from "react";
import Alert from "@/components/feedback/Alert";
import { InputField } from "@/components/forms/FormField";

/** Case- and space-insensitive: scanners and keyboards disagree on both. */
export function copyCodeMatches(typed: string, expected: string): boolean {
  const want = expected.trim().toUpperCase();
  return want !== "" && typed.trim().toUpperCase() === want;
}

interface CopyCodeFieldProps {
  expected: string;
  value: string;
  onChange: (value: string) => void;
  /** Shown instead of the field when the record has no code, which could never match. */
  missingMessage: string;
}

export default function CopyCodeField({ expected, value, onChange, missingMessage }: CopyCodeFieldProps) {
  const [blurred, setBlurred] = useState(false);
  if (!expected.trim()) return <Alert kind="warn">{missingMessage}</Alert>;
  const typed = value.trim();
  // Don't scold a prefix while the librarian is still typing: wait for a full-length entry or blur.
  const wrong = typed !== "" && !copyCodeMatches(value, expected) && (blurred || typed.length >= expected.trim().length);
  return (
    <InputField
      label="Copy code on the book"
      value={value}
      onChange={(e) => {
        setBlurred(false);
        onChange(e.target.value);
      }}
      onBlur={() => setBlurred(true)}
      // A scanner ends with Enter; it must not submit or close the surrounding dialog.
      onKeyDown={(e) => {
        if (e.key === "Enter") e.preventDefault();
      }}
      hint="Type or scan the code on the book's label."
      error={wrong ? `This is not copy ${expected.trim()}. Check that you have the right book.` : undefined}
      autoComplete="off"
      required
    />
  );
}
