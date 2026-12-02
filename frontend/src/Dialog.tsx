import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

export default function Dialog({ title, onClose, children, busy = false }: { title: string; onClose: () => void; children: ReactNode; busy?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    // React's autofocus runs before a native dialog becomes visible.
    ref.current?.querySelector<HTMLElement>('input, select, textarea')?.focus();
  }, []);
  return <dialog ref={ref} aria-labelledby="dialog-heading" onClose={onClose} onCancel={event => { if (busy) event.preventDefault(); else onClose(); }}>
    <div className="dialog-heading"><h2 id="dialog-heading">{title}</h2><button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose} disabled={busy}>×</button></div>
    {children}
  </dialog>;
}
