import { useEffect } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { Toaster, toast } from "sonner";
import { ProtectedRoute } from "./features/auth/components/ProtectedRoute";
import { useAuthSession } from "./features/auth/hooks/use-auth-session";
import { AuthPage } from "./features/auth/pages/AuthPage";
import { GitHubSetupPage } from "./features/github/pages/GitHubSetupPage";
import { HomePage } from "./features/home/pages/HomePage";

export function App() {
  const session = useAuthSession();
  useEffect(() => {
    if (session.error)
      toast.error(
        "Could not load your session. Check your connection and try again.",
      );
  }, [session.error]);

  return (
    <>
      <Toaster position="top-right" theme="dark" richColors />
      <main className="relative flex min-h-screen w-full items-center justify-center overflow-x-hidden px-5 py-8 text-slate-100">
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
        >
          <div className="absolute -top-48 left-1/2 size-136 -translate-x-1/2 rounded-full bg-violet-700/15 blur-[120px]" />
          <div className="absolute -bottom-64 -right-40 size-120 rounded-full bg-indigo-500/10 blur-[120px]" />
        </div>
        {session.isPending ? (
          <p className="text-sm text-slate-400">Checking your session…</p>
        ) : (
          <Routes>
            <Route path="/github/setup" element={<GitHubSetupPage />} />
            <Route
              path="/login"
              element={
                session.data ? (
                  <Navigate to="/" replace />
                ) : (
                  <AuthPage mode="login" />
                )
              }
            />
            <Route
              path="/signup"
              element={
                session.data ? (
                  <Navigate to="/" replace />
                ) : (
                  <AuthPage mode="signup" />
                )
              }
            />
            <Route
              path="/"
              element={
                <ProtectedRoute session={session.data}>
                  <HomePage name={session.data?.user.name ?? "there"} />
                </ProtectedRoute>
              }
            />
            <Route
              path="/integrations/github"
              element={<Navigate to="/" replace />}
            />
            <Route
              path="*"
              element={<Navigate to={session.data ? "/" : "/login"} replace />}
            />
          </Routes>
        )}
      </main>
    </>
  );
}

export default App;
