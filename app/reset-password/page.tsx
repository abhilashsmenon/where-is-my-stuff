"use client";

import { useState } from "react";
import { PasswordForm, RecoverySession } from "../account";
import { Welcome } from "../settings";

export default function ResetPassword() {
  const [complete, setComplete] = useState(false);
  return <RecoverySession>{(session, ready, error) => <Welcome title="Reset your password" subtitle={
    !ready ? "Checking your reset link…" : complete ? "Your password has been updated." :
      session && !error ? "Choose a new password for " + session.user.email : error || "Open the reset link from your email to choose a new password."
  }>
    {ready && session && !error && !complete && <PasswordForm complete={() => setComplete(true)} />}
    {ready && <a className="button secondary" href="/">{complete ? "Open inventory" : "Back to sign in"}</a>}
  </Welcome>}</RecoverySession>;
}
