import { Link } from "react-router-dom";
import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Blueprint } from "@/components/ui/Blueprint";
import { Brand, Spinner } from "@/components/ui";
import { GitHubIcon } from "@/components/ui/GitHubIcon";
import { useAuthForm, type AuthMode } from "../hooks/useAuthForm";
export function AuthPage({ mode, next }: { mode: AuthMode; next: string }) {
  const { busy, error, submit, signInWith } = useAuthForm({ mode, next });
  const [shown, show] = useState(false);
  return (
    <div className="auth-screen">
      <aside className="pitch">
        <Brand />
        <div>
          <Blueprint />
          <h1>From task to pull request.</h1>
          <p>
            Work on a branch, preview the result and review every change in one
            place.
          </p>
        </div>
      </aside>
      <section className="auth stack">
        <div className="mobile-brand">
          <Brand />
        </div>
        <h1>
          {mode === "signup"
            ? "Create your account"
            : "Sign in to your workspace"}
        </h1>
        <div className="row social">
          <button
            className="btn grow"
            disabled={busy}
            onClick={() => signInWith("github")}
          >
            <GitHubIcon />
            GitHub
          </button>
          <button
            className="btn grow"
            disabled={busy}
            onClick={() => signInWith("google")}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.2a5.4 5.4 0 0 1-2.3 3.5v3h3.7c2.2-2 3.4-5 3.4-8.6Z"
              />
              <path
                fill="#34A853"
                d="M12 23.5c3.1 0 5.7-1 7.6-2.7l-3.7-2.9c-3.9 2.5-9 .7-10.5-3.6H1.6v3A11.5 11.5 0 0 0 12 23.5Z"
              />
              <path
                fill="#FBBC05"
                d="M5.4 14.3a7 7 0 0 1 0-4.6v-3H1.6a11.5 11.5 0 0 0 0 10.6Z"
              />
              <path
                fill="#EA4335"
                d="M12 5c1.8 0 3.4.6 4.6 1.8l3.4-3.3A11.5 11.5 0 0 0 1.6 6.7l3.8 3A7 7 0 0 1 12 5Z"
              />
            </svg>
            Google
          </button>
        </div>
        <small className="divider">or use email</small>
        {error && <p role="alert">{error}</p>}
        <form className="stack" onSubmit={submit}>
          {mode === "signup" && (
            <label className="field">
              Name
              <input required name="name" autoComplete="name" maxLength={80} />
            </label>
          )}
          <label className="field">
            Email
            <input
              required
              type="email"
              name="email"
              autoComplete="email"
              placeholder="you@example.com"
            />
          </label>
          <label className="field">
            Password
            <div className="input-group">
              <input
                aria-label="Password"
                type={shown ? "text" : "password"}
                name="password"
                required
                minLength={12}
                maxLength={128}
                placeholder={mode === "signup" ? "At least 12 characters" : ""}
                autoComplete={
                  mode === "signup" ? "new-password" : "current-password"
                }
              />
              <button
                className="icon"
                type="button"
                aria-label={shown ? "Hide password" : "Show password"}
                onClick={() => show(!shown)}
              >
                {shown ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </label>
          <button className="btn primary" disabled={busy}>
            {busy ? (
              <>
                <Spinner />
                Please wait…
              </>
            ) : mode === "signup" ? (
              "Create account"
            ) : (
              "Sign in"
            )}
          </button>
        </form>
        <p className="text-center">
          {mode === "signup"
            ? "Already have an account? "
            : "New to Cloud Agent? "}
          <Link
            to={
              (mode === "signup" ? "/login" : "/signup") +
              "?next=" +
              encodeURIComponent(next)
            }
          >
            {mode === "signup" ? "Sign in" : "Create account"}
          </Link>
        </p>
      </section>
    </div>
  );
}
