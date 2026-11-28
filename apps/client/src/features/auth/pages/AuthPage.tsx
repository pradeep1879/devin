import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { authClient } from "../services/auth-client";

type AuthMode = "login" | "signup";

function getSocialSignInError(error: string, provider: string | null) {
  if (error === "signup_disabled" && provider === "github") {
    return "No Cloud Agent account is linked to this GitHub email. Create an account with that email first, then try GitHub sign-in again.";
  }
  if (error === "account_not_linked") {
    return provider === "github"
      ? "A Cloud Agent account already uses this email. Sign in with the method you used before. To use GitHub, verify that same email in your GitHub account."
      : "A Cloud Agent account already uses this email. Sign in with the method you used before.";
  }
  if (error === "email_not_verified") {
    return `Verify your ${provider === "github" ? "GitHub" : "account"} email, then try signing in again.`;
  }
  if (error === "unable_to_get_user_info" || error === "email_not_found") {
    return provider === "github"
      ? "GitHub did not provide a verified email. Add and verify an email in GitHub Settings → Emails, then try again."
      : "Your provider did not provide an email address. Add and verify one with the provider, then try again.";
  }
  if (error === "account_already_linked_to_different_user") {
    return "This GitHub account is already linked to another Cloud Agent account. Sign in with that account instead.";
  }
  if (error === "email_does_not_match") {
    const providerName = provider === "github" ? "GitHub" : provider === "google" ? "Google" : "provider";
    return `The verified ${providerName} email does not match this Cloud Agent account. Use the same email or sign in with your existing method.`;
  }
  return `Could not complete ${provider === "github" ? "GitHub" : provider === "google" ? "Google" : "social"} sign-in. Try again or use email and password.`;
}

export function AuthPage({ mode }: { mode: AuthMode }) {
  const [busy, setBusy] = useState(false);
  const [socialSignInError, setSocialSignInError] = useState<string | null>(null);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const socialErrorCode = searchParams.get("error");
  const socialErrorProvider = searchParams.get("provider");

  useEffect(() => {
    if (!socialErrorCode) return;

    setSocialSignInError(getSocialSignInError(socialErrorCode, socialErrorProvider));
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("error");
    nextParams.delete("error_description");
    nextParams.delete("provider");
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams, socialErrorCode, socialErrorProvider]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));

    try {
      const result = mode === "signup"
        ? await authClient.signUp.email({ email, password, name: String(form.get("name")).trim() })
        : await authClient.signIn.email({ email, password });
      if (result.error) {
        toast.error(result.error.message ?? "Check your details and try again.");
        return;
      }
      await navigate("/", { replace: true });
    } catch {
      toast.error("Could not reach the authentication service. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function signInWith(provider: "google" | "github") {
    setBusy(true);
    setSocialSignInError(null);
    try {
      const errorCallbackURL = new URL("/login", window.location.origin);
      errorCallbackURL.searchParams.set("provider", provider);
      const result = await authClient.signIn.social({
        provider,
        callbackURL: `${window.location.origin}/`,
        errorCallbackURL: errorCallbackURL.toString(),
      });
      if (result.error) toast.error(result.error.message ?? `Could not sign in with ${provider}.`);
    } catch {
      toast.error(`Could not start ${provider} sign-in. Please try again.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="w-full max-w-[440px] rounded-[28px] border border-white/10 bg-slate-900/90 p-6 shadow-[0_28px_100px_-40px_rgba(124,79,220,0.45)] backdrop-blur-xl sm:p-8">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="grid size-10 place-items-center rounded-xl border border-violet-300/20 bg-violet-400/10 text-xl text-violet-300">✳</span>
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-violet-200">Cloud Agent</p>
      </div>
      <h1 className="mt-5 text-[2rem] font-semibold leading-tight tracking-tight text-white">{mode === "signup" ? "Create your account" : "Welcome back"}</h1>
      <p className="mt-2 text-[15px] leading-6 text-slate-400">{mode === "signup" ? "One account to start building with your agent." : "Sign in to continue to your workspace."}</p>

      {socialSignInError && (
        <p className="mt-4 rounded-xl border border-rose-400/30 bg-rose-400/10 px-4 py-3 text-sm leading-5 text-rose-100" role="alert">
          {socialSignInError}
        </p>
      )}

      <form className="mt-5 space-y-3" onSubmit={submit}>
        {mode === "signup" && <label className="block text-sm font-medium text-slate-200">Name<input className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-4 py-2.5 text-white placeholder:text-slate-600 transition focus:border-violet-400 focus:outline-none" name="name" autoComplete="name" placeholder="Your name" required maxLength={80} /></label>}
        <label className="block text-sm font-medium text-slate-200">Email<input className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-4 py-2.5 text-white placeholder:text-slate-600 transition focus:border-violet-400 focus:outline-none" name="email" type="email" autoComplete="email" placeholder="you@example.com" required /></label>
        <label className="block text-sm font-medium text-slate-200">Password<input className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-4 py-2.5 text-white placeholder:text-slate-600 transition focus:border-violet-400 focus:outline-none" name="password" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} placeholder="At least 12 characters" minLength={12} maxLength={128} required /></label>
        <button className="w-full rounded-xl bg-violet-400 px-5 py-3 font-semibold text-slate-950 transition hover:bg-violet-300 disabled:cursor-wait disabled:opacity-60" disabled={busy}>
          {busy ? "Please wait…" : mode === "signup" ? "Create account" : "Sign in"}
        </button>
      </form>

      <div className="my-4 flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.16em] text-slate-500"><span className="h-px flex-1 bg-slate-700/80" />or continue with<span className="h-px flex-1 bg-slate-700/80" /></div>
      <div className="grid grid-cols-2 gap-3">
        <button type="button" className="rounded-xl border border-slate-700 bg-slate-800/40 px-3 py-2.5 text-sm font-medium text-slate-100 transition hover:border-slate-500 hover:bg-slate-800 disabled:opacity-60" disabled={busy} onClick={() => void signInWith("google")}>Google</button>
        <button type="button" className="rounded-xl border border-slate-700 bg-slate-800/40 px-3 py-2.5 text-sm font-medium text-slate-100 transition hover:border-slate-500 hover:bg-slate-800 disabled:opacity-60" disabled={busy} onClick={() => void signInWith("github")}>GitHub</button>
      </div>
      <p className="mt-5 text-center text-sm text-slate-400">
        {mode === "signup" ? "Already have an account? " : "New to Cloud Agent? "}
        <Link className="font-semibold text-violet-300 hover:text-violet-200" to={mode === "signup" ? "/login" : "/signup"}>{mode === "signup" ? "Sign in" : "Create account"}</Link>
      </p>
    </section>
  );
}
