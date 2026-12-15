import { Skeleton } from '@/components/ui/skeleton';
import { useRouterState } from '@tanstack/react-router';

function AuthenticatedPending() {
  const path = useRouterState({select: state => state.location.pathname});
  return path === '/app' || path.startsWith('/app/') || path === '/account' || path === '/setup' ? <PageSkeleton /> : null;
}

/** Neutral page placeholder: pages with tables set their own table skeleton. */
function PageSkeleton() {
  return <div role="status" aria-label="Loading page" className="mx-auto max-w-5xl space-y-4"><span className="sr-only">Loading page</span><Skeleton className="h-7 w-48" /><Skeleton className="h-4 w-72" /><Skeleton className="mt-6 h-32 w-full" /></div>;
}

import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPendingComponent: AuthenticatedPending,
    defaultPreloadStaleTime: 0,
    defaultPendingMs: 300,
    defaultPendingMinMs: 200,
  });

  return router;
};
