import { useEffect, useId, useRef, type ReactNode } from 'react';

export function Dialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), label = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="dialog" aria-labelledby={label}
    onCancel={e => { e.preventDefault(); close(); }}
    onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className="dialog-body">
      <header className="panel-head"><h2 id={label}>{title}</h2><button onClick={close} aria-label="Close dialog">Close</button></header>
      {children}
    </div>
  </dialog>;
}
