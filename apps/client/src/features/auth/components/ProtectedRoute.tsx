import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import type { useAuthSession } from "../hooks/use-auth-session";

type SessionData = ReturnType<typeof useAuthSession>["data"];

export function ProtectedRoute({
  session,
  children,
}: {
  session: SessionData;
  children: ReactNode;
}) {
  const location = useLocation();
  const path = location.pathname + location.search;
  if (!session)
    return (
      <Navigate
        to={path === "/" ? "/login" : "/login?next=" + encodeURIComponent(path)}
        replace
      />
    );
  return children;
}
