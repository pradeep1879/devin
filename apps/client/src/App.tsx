import { useEffect } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { Toaster, toast } from "sonner";
import { ProtectedRoute } from "./features/auth/components/ProtectedRoute";
import { useAuthSession } from "./features/auth/hooks/use-auth-session";
import { AuthPage } from "./features/auth/pages/AuthPage";
import { authClient } from "./features/auth/services/auth-client";

function HomePage({ name }: { name: string }) {
  async function signOut() {
    try {
      const result = await authClient.signOut();
      if (result.error)
        toast.error(
          result.error.message ?? "Could not sign out. Please try again.",
        );
    } catch {
      toast.error("Could not sign out. Please try again.");
    }
  }

  return (
    <section className="w-full max-w-xl rounded-3xl border border-white/10 bg-slate-900/90 p-8 shadow-2xl">
      <p className="text-sm font-semibold uppercase tracking-[0.2em] text-violet-300">
        Cloud Agent
      </p>
      <h1 className="mt-3 text-3xl font-semibold text-white">
        Welcome, {name}
      </h1>
      <p className="mt-2 text-slate-300">
        You are signed in and your session is active.
      </p>
      <button
        className="mt-8 rounded-xl bg-violet-400 px-5 py-3 font-semibold text-slate-950 hover:bg-violet-300"
        onClick={() => void signOut()}
      >
        Sign out
      </button>
    </section>
  );
}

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
