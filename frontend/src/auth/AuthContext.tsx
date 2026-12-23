import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, setSignedOutHandler, tokens } from '@/api/client';
import type { Data, Schema } from '@/api/types';
import { Loading } from '@/components/ui/Display';

export type Role = Schema['UserRole'];
type Me = Data<'/auth/me', 'get'>;
export type Login = Data<'/auth/login', 'post'>;

export const HOME: Record<Role, string> = {
  ADMIN: '/admin',
  DENTIST: '/dentist',
  LAB_MANAGER: '/lab',
  TECHNICIAN: '/technician',
};

interface Session {
  me: Me | null;
  /** A rejected applicant holds a limited session: only the resubmission screens. */
  restricted: boolean;
  signIn: (identifier: string, password: string) => Promise<string>;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
}

const Context = createContext<Session>(null as unknown as Session);
export const useAuth = () => useContext(Context);

const RESTRICTED = 'teethlab.restricted';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [restricted, setRestricted] = useState(() => localStorage.getItem(RESTRICTED) === '1');
  const [ready, setReady] = useState(!tokens.get());
  const queries = useQueryClient();

  const clear = useCallback(() => {
    tokens.set(null);
    localStorage.removeItem(RESTRICTED);
    setRestricted(false);
    setMe(null);
    queries.clear();
  }, [queries]);

  const reload = useCallback(async () => {
    setMe(await api.get<Me>('/auth/me'));
  }, []);

  useEffect(() => {
    setSignedOutHandler(clear);
    if (!tokens.get() || localStorage.getItem(RESTRICTED) === '1') {
      setReady(true);
      return;
    }
    reload()
      .catch(clear)
      .finally(() => setReady(true));
  }, [clear, reload]);

  const signIn = async (identifier: string, password: string) => {
    const session = await api.post<Login>('/auth/login', { identifier, password });
    queries.clear();
    tokens.set({ accessToken: session.accessToken, refreshToken: session.refreshToken });
    if (session.requiresVerificationResubmission) {
      localStorage.setItem(RESTRICTED, '1');
      setRestricted(true);
      return '/verification-resubmit';
    }
    localStorage.removeItem(RESTRICTED);
    setRestricted(false);
    setMe(session as unknown as Me);
    return HOME[session.user.role as Role];
  };

  const signOut = async () => {
    await api.post('/auth/logout', { refreshToken: tokens.get()?.refreshToken }).catch(() => undefined);
    clear();
  };

  if (!ready) return <Loading />;
  return <Context.Provider value={{ me, restricted, signIn, signOut, reload }}>{children}</Context.Provider>;
}
