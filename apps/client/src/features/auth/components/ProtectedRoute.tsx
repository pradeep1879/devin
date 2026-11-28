import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import type { useAuthSession } from "../hooks/use-auth-session";

type SessionData = ReturnType<typeof useAuthSession>["data"];

export function ProtectedRoute({ session, children }: { session: SessionData; children: ReactNode }) {
  if (!session) return <Navigate to="/login" replace />;
  return children;
}
