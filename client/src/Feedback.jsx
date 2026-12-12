import React, { createContext, useContext, useEffect, useState } from "react";

const ToastContext = createContext(() => {});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <ToastContext.Provider value={(message) => setToast(message ? { message } : null)}>
      {children}
      <div className="toast-region" role="status" aria-atomic="true">
        {toast && (
          <div className="toast">
            <span aria-hidden="true">✓</span>
            <span>{toast.message}</span>
            <button type="button" aria-label="Dismiss notification" onClick={() => setToast(null)}>
              ×
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export function Skeleton({ children, report = false }) {
  return (
    <div role="status" className={report ? "skeleton panel comparison-report" : "skeleton"}>
      <span className="help">{children}</span>
      <div aria-hidden="true" className={report ? "skeleton-report" : "skeleton-list"}>
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}
