import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { authClient } from "../services/auth-client";

export type AuthMode = "login" | "signup";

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
    const providerName =
      provider === "github"
        ? "GitHub"
        : provider === "google"
          ? "Google"
          : "provider";
    return `The verified ${providerName} email does not match this Cloud Agent account. Use the same email or sign in with your existing method.`;
  }
  return `Could not complete ${provider === "github" ? "GitHub" : provider === "google" ? "Google" : "social"} sign-in. Try again or use email and password.`;
}

export function useAuthForm({ mode, next }: { mode: AuthMode; next: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const socialErrorCode = searchParams.get("error");
  const socialErrorProvider = searchParams.get("provider");

  useEffect(() => {
    if (!socialErrorCode) return;

    setError(getSocialSignInError(socialErrorCode, socialErrorProvider));
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("error");
    nextParams.delete("error_description");
    nextParams.delete("provider");
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams, socialErrorCode, socialErrorProvider]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));

    try {
      const result =
        mode === "signup"
          ? await authClient.signUp.email({
              email,
              password,
              name: String(form.get("name")).trim(),
            })
          : await authClient.signIn.email({ email, password });
      if (result.error) {
        setError(result.error.message ?? "Check your details and try again.");
        return;
      }
      await navigate(next, { replace: true });
    } catch {
      setError("Could not reach the authentication service. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function signInWith(provider: "google" | "github") {
    setBusy(true);
    setError(null);
    try {
      const errorCallbackURL = new URL("/login", window.location.origin);
      errorCallbackURL.searchParams.set("provider", provider);
      errorCallbackURL.searchParams.set("next", next);
      const result = await authClient.signIn.social({
        provider,
        callbackURL: new URL(next, window.location.origin).href,
        errorCallbackURL: errorCallbackURL.toString(),
      });
      if (result.error)
        setError(result.error.message ?? `Could not sign in with ${provider}.`);
    } catch {
      setError(`Could not start ${provider} sign-in. Please try again.`);
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, submit, signInWith };
}
