'use client';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

// A modal <dialog>: the browser traps focus in it. It is open for as long as it is mounted.
export default function Sheet({ title, onClose, children }) {
    const ref = useRef(null);
    const titleId = useId();

    useLayoutEffect(() => {
        const dialog = ref.current;
        const opener = document.activeElement;
        dialog.showModal();
        return () => {
            dialog.close();
            if (opener?.isConnected) opener.focus({ preventScroll: true });
        };
    }, []);

    return (
        <dialog ref={ref} className="sheet glass" data-refract aria-labelledby={titleId}
            onCancel={(e) => { e.preventDefault(); onClose(); }}
            onClose={(e) => { if (!e.currentTarget.open && e.currentTarget.isConnected) onClose(); }}
            onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
            <div className="sheet-scroll">
                <div className="sheet-head">
                    <h2 id={titleId}>{title}</h2>
                    <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><X className="icon" aria-hidden="true" /></button>
                </div>
                {children}
            </div>
        </dialog>
    );
}

export function ConfirmSheet({ title, children, action, onConfirm, onClose }) {
    const [busy, setBusy] = useState(false);
    const confirm = async () => {
        setBusy(true);
        await onConfirm();
    };
    return (
        <Sheet title={title} onClose={onClose}>
            <div className="sheet-copy">{children}</div>
            <div className="sheet-actions">
                <button type="button" className="btn btn-plain" autoFocus onClick={onClose}>Keep it</button>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={confirm}>{action}</button>
            </div>
        </Sheet>
    );
}
