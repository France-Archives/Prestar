import { useEffect, useRef, useState, type FormEvent } from "react";
import Button from "@/components/common/Button";
import { InputField } from "@/components/forms/FormField";
import * as librarianService from "@/services/librarianService";
import { describeError } from "@/utils/errors";

export type FoundStudent = Awaited<ReturnType<typeof librarianService.lookupDeskCode>>;

interface StudentCodeLookupProps {
  student: FoundStudent | null;
  onFound: (student: FoundStudent) => void;
  onClear: () => void;
  /** A code read by the camera scan page: looked up once on open. */
  initialCode?: string | null;
}

// A USB scanner types the code and Enter into the focused input, so Enter is just a form submit.
export default function StudentCodeLookup({ student, onFound, onClear, initialCode }: StudentCodeLookupProps) {
  const [text, setText] = useState(initialCode?.trim() ?? "");
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  const inflight = useRef<string | null>(null);
  // Bumping seq on unmount makes any late response a no-op.
  useEffect(() => () => { seq.current += 1; }, []);

  const lookup = async (code: string) => {
    if (!code || inflight.current === code) return; // double Enter/click on the same code
    const id = ++seq.current; // the newest lookup wins, whatever order responses arrive in
    inflight.current = code;
    setError(null);
    try {
      const found = await librarianService.lookupDeskCode(code);
      if (id !== seq.current) return;
      onFound(found);
      input.current?.select();
    } catch (e) {
      if (id !== seq.current) return;
      onClear(); // don't leave the previous student's list under a failed scan
      setError(describeError(e));
      input.current?.focus();
      input.current?.select(); // the next scan replaces the text
    } finally {
      if (id === seq.current) inflight.current = null;
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void lookup(text.trim());
  };

  const firstCode = useRef(initialCode?.trim() ?? "");
  useEffect(() => {
    if (firstCode.current) void lookup(firstCode.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the code the page opened with
  }, []);

  const clear = () => {
    seq.current += 1;
    inflight.current = null;
    setText("");
    setError(null);
    onClear();
  };

  return (
    <div className="scan-lookup">
      <form className="scan-lookup__form" onSubmit={submit}>
        <div className="scan-lookup__input">
          <InputField
            ref={input}
            label="Scan or type the student's code"
            placeholder="e.g. 3F-K7P4QX"
            value={text}
            onChange={(e) => setText(e.target.value)}
            error={error}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <Button type="submit" className="scan-lookup__submit" disabled={!text.trim()}>Find</Button>
      </form>
      {student && (
        <p className="subtle scan-lookup__found">
          Showing <strong>{student.firstName} {student.lastName}</strong> ({student.studentNumber}) ·{" "}
          <button type="button" className="link-btn" onClick={clear}>Clear</button>
        </p>
      )}
    </div>
  );
}
