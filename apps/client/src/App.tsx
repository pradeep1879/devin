import { Navigate, Route, Routes } from "react-router-dom";
import { authClient } from "./services/auth";
import { AuthPage } from "./pages/auth/AuthPage";
import { DashboardPage } from "./pages/dashboard/DashboardPage";
import { GitHubSetupPage } from "./pages/github/GitHubSetupPage";

export function App() {
  const session = authClient.useSession();
  if (session.isPending) {
    return <main className="grid min-h-screen place-items-center"><div className="skeleton h-12 w-48" /></main>;
  }
  if (!session.data) return <AuthPage onAuthenticated={() => void session.refetch()} />;
  return (
    <Routes>
      <Route path="/github/setup" element={<GitHubSetupPage />} />
      <Route path="/" element={<DashboardPage userName={session.data.user.name} onSignOut={async () => { await authClient.signOut()}} />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
