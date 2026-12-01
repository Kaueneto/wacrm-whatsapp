'use client';

import { createContext, useContext, useState } from 'react';
import { useAuth } from './use-auth';
import { createPortfolioWorkspaceCache } from '@/lib/collections/workspace-cache';

const Context = createContext<ReturnType<
  typeof createPortfolioWorkspaceCache
> | null>(null);

function AccountWorkspace({ children }: { children: React.ReactNode }) {
  const [cache] = useState(() => createPortfolioWorkspaceCache());
  return <Context.Provider value={cache}>{children}</Context.Provider>;
}

export function PortfolioWorkspaceProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, accountId, accountRole } = useAuth();
  if (!user || !accountId) return children;
  return (
    <AccountWorkspace key={`${user.id}:${accountId}:${accountRole}`}>
      {children}
    </AccountWorkspace>
  );
}

export function usePortfolioWorkspace() {
  const cache = useContext(Context);
  if (!cache) throw new Error('Carteira fora da sessão autenticada.');
  return cache;
}
