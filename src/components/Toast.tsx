import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, X } from 'lucide-react';

type ToastContextValue = { showToast: (message: string) => void };
const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  const timeout = useRef<number | undefined>(undefined);
  const showToast = useCallback((next: string) => {
    window.clearTimeout(timeout.current);
    setMessage(next);
    timeout.current = window.setTimeout(() => setMessage(null), 4600);
  }, []);

  useEffect(() => () => window.clearTimeout(timeout.current), []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {message && (
        <div className="toast" role="status" aria-live="polite">
          <span className="toast__icon"><Check size={15} strokeWidth={2.5} /></span>
          <span>{message}</span>
          <button className="toast__close" type="button" aria-label="Fermer la notification" onClick={() => setMessage(null)}>
            <X size={16} />
          </button>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast doit être utilisé à l’intérieur de ToastProvider.');
  return context.showToast;
}
