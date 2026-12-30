import { useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster, toast } from "sonner";
import { createQueryClient } from "./lib/query-client";
import { useAuthSession } from "./features/auth/hooks/use-auth-session";
import { ProtectedRoute } from "./features/auth/components/ProtectedRoute";
import { AuthPage } from "./features/auth/pages/AuthPage";
import { GitHubSetupPage } from "./features/github/pages/GitHubSetupPage";
import { HomePage } from "./features/home/pages/HomePage";
import { Workspace } from "./layouts/Workspace";
import { Shell } from "./layouts/Shell";
import { Brand, Splash } from "./components/ui";

type Session = ReturnType<typeof useAuthSession>["data"];
export function App() {
  const session = useAuthSession();
  const authenticated =
    session.data?.session?.id && session.data.user?.id ? session.data : null;
  useEffect(() => {
    function expired() {
      void session.refetch();
    }
    function offline() {
      toast.error("Offline. Reconnect to resume work.", {
        id: "offline",
        duration: Infinity,
      });
    }
    function online() {
      toast.dismiss("offline");
      void session.refetch();
    }
    window.addEventListener("session-expired", expired);
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("session-expired", expired);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
    };
  }, [session.refetch]);
  return (
    <main>
      <Toaster
        theme="dark"
        position="top-center"
        closeButton
        duration={3500}
        visibleToasts={3}
      />
      {session.isPending ? (
        <Splash />
      ) : session.error ? (
        <div className="splash">
          <Brand />
          <p>Couldn’t check your session. Check your connection.</p>
          <button className="btn" onClick={() => session.refetch()}>
            Retry
          </button>
        </div>
      ) : (
        <Screens
          key={authenticated?.session.id ?? "guest"}
          session={authenticated}
        />
      )}
    </main>
  );
}
function Screens({ session }: { session: Session }) {
  const [client] = useState(createQueryClient);
  const location = useLocation();
  useEffect(
    () => () => {
      client.clear();
      toast.dismiss();
    },
    [client],
  );
  const target = new URLSearchParams(location.search).get("next") ?? "/";
  const next = /^\/(conversations\/[\da-f-]+|github\/setup|)(\?.*)?$/i.test(
    target,
  )
    ? target
    : "/";
  return (
    <QueryClientProvider client={client}>
      <Routes>
        {(["login", "signup"] as const).map((mode) => (
          <Route
            key={mode}
            path={"/" + mode}
            element={
              session ? (
                <Navigate replace to={next} />
              ) : (
                <AuthPage mode={mode} next={next} />
              )
            }
          />
        ))}
        <Route
          path="*"
          element={
            <ProtectedRoute session={session}>
              <Routes>
                <Route path="/github/setup" element={<GitHubSetupPage />} />
                <Route
                  element={
                    <Shell
                      name={session?.user.name ?? ""}
                      email={session?.user.email ?? ""}
                      userId={session?.user.id ?? ""}
                    />
                  }
                >
                  <Route path="/" element={<HomePage />} />
                  <Route path="/conversations/:id" element={<Workspace />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </ProtectedRoute>
          }
        />
      </Routes>
    </QueryClientProvider>
  );
}
export default App;
