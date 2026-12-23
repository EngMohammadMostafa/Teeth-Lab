import { CircleAlert, CircleCheck } from 'lucide-react';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Kind = 'success' | 'error';
const Context = createContext<(message: string, kind?: Kind) => void>(() => {});
export const useToast = () => useContext(Context);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; message: string; kind: Kind }[]>([]);
  const push = useCallback((message: string, kind: Kind = 'success') => {
    const id = Date.now() + Math.random();
    setItems((list) => [...list, { id, message, kind }]);
    setTimeout(() => setItems((list) => list.filter((i) => i.id !== id)), kind === 'error' ? 7000 : 4000);
  }, []);
  return (
    <Context.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed bottom-4 start-4 z-50 flex w-[min(360px,90vw)] flex-col gap-2">
        {items.map((i) => (
          <div key={i.id} className={cn('card pointer-events-auto flex items-start gap-2 p-3 shadow-pop', i.kind === 'error' && 'border-danger/40')}>
            {i.kind === 'error' ? <CircleAlert className="h-5 w-5 shrink-0 text-danger" /> : <CircleCheck className="h-5 w-5 shrink-0 text-success" />}
            <p>{i.message}</p>
          </div>
        ))}
      </div>
    </Context.Provider>
  );
}
