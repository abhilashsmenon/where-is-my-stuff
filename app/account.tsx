"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { cloud } from "../lib/cloud";

export function PasswordForm({ currentRequired = false, complete }: { currentRequired?: boolean; complete: () => void }) {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (password !== confirmation) { setError("The new passwords don’t match."); return; }
    setBusy(true);
    try {
      const { error } = await cloud!.auth.updateUser({
        password, ...(currentRequired ? { current_password: current } : {}),
      });
      if (error) throw error;
      setCurrent("");
      setPassword("");
      setConfirmation("");
      complete();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update your password."); }
    finally { setBusy(false); }
  }
  return <form className="form-stack" onSubmit={submit}>
    <fieldset className="form-stack fields" disabled={busy}>
      {currentRequired && <label>Current password<input required type="password" autoComplete="current-password" value={current} onChange={event => setCurrent(event.target.value)} /></label>}
      <label>New password<input required minLength={8} type="password" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} /></label>
      <label>Confirm new password<input required type="password" autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} /></label>
    </fieldset>
    {error && <p className="error" role="alert">{error}</p>}
    <button className="button primary" disabled={busy}>{busy ? "Updating…" : "Update password"}</button>
  </form>;
}

export function RecoveryRequest({ initialEmail = "", back }: { initialEmail?: string; back: () => void }) {
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { error } = await cloud!.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin + "/reset-password",
      });
      if (error) throw error;
      setSent(true);
    } catch {
      setError("Could not send the reset email. Try again later or ask your household administrator to check email delivery in Supabase.");
    } finally { setBusy(false); }
  }
  return <form className="form-stack" onSubmit={submit}>
    <p className="muted">Request a link to choose a new password.</p>
    <label>Email<input required type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} disabled={busy} /></label>
    {sent && <p className="success" role="status">If an account exists for this address, a reset link has been requested. Check your inbox and spam folder.</p>}
    {error && <p className="error" role="alert">{error}</p>}
    <button className="button primary" disabled={busy}>{busy ? "Requesting…" : "Send reset link"}</button>
    <button className="text-button" type="button" disabled={busy} onClick={back}>Back to sign in</button>
  </form>;
}

export function RecoverySession({ children }: { children: (session: Session | null, ready: boolean, error: string) => React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!cloud) { setError("Password recovery requires a connected household account."); setReady(true); return; }
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    if (fragment.has("error")) setError("This password reset link is invalid or expired. Request a new link.");
    const { data } = cloud.auth.onAuthStateChange((_event, active) => {
      setSession(active);
      setReady(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return children(session, ready, error);
}
