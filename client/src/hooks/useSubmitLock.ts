import { useRef, useState } from 'react';

// A second submit can fire before React renders the disabled button.
export function useSubmitLock() {
  const pending = useRef(false);
  const [submitting, setSubmitting] = useState(false);

  const begin = () => {
    if (pending.current) return false;
    pending.current = true;
    setSubmitting(true);
    return true;
  };

  const finish = () => {
    pending.current = false;
    setSubmitting(false);
  };

  return { submitting, begin, finish };
}
