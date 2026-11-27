import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { authClient } from "../../services/auth";

interface Props { onAuthenticated: () => void }

export function AuthPage({ onAuthenticated }: Props) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    try {
      const result = mode === "signup"
        ? await authClient.signUp.email({ email, password, name: String(form.get("name")) })
        : await authClient.signIn.email({ email, password });
      if (result.error) {
        toast.error(result.error.message ?? "Authentication failed");
        return;
      }
      toast.success(mode === "signup" ? "Account created" : "Welcome back");
      onAuthenticated();
    } catch {
      toast.error("Could not reach the authentication service");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-screen">
      <section className="auth-card">
        <div className="brand-mark">✳</div>
        <p className="eyebrow">CLOUD AGENT</p>
        <h1>{mode === "signup" ? "Create your workspace" : "Build something great"}</h1>
        <p className="muted">Start with a GitHub repository or upload a project folder.</p>
        <form className="auth-form" onSubmit={submit}>
          {mode === "signup" && <label>Name<input name="name" autoComplete="name" required maxLength={80} /></label>}
          <label>Email<input name="email" type="email" autoComplete="email" required /></label>
          <label>Password<input name="password" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={12} required /></label>
          <button className="button button-primary w-full" disabled={busy}>{busy ? "Please wait…" : mode === "signup" ? "Create account" : "Sign in"}</button>
        </form>
        <button className="text-button" onClick={() => setMode(mode === "signup" ? "signin" : "signup")}>
          {mode === "signup" ? "Already have an account? Sign in" : "New here? Create an account"}
        </button>
      </section>
    </main>
  );
}
