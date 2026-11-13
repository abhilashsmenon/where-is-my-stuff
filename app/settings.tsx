"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Bell, Box, Check, Cloud, Download, LockKeyhole, LogOut, Smartphone, Users } from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import { cloud, vapidPublicKey, type HouseholdState, type Invite } from "../lib/cloud";
import { PasswordForm, RecoveryRequest } from "./account";

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const failure = (error: unknown) => error instanceof Error ? error.message : "Something went wrong. Try again.";

export function Welcome({ children, title, subtitle }: { children?: ReactNode; title: string; subtitle: string }) {
  return <main className="welcome"><div className="welcome-card">
    <div className="brand-mark"><Box size={25} /></div>
    <h1>{title}</h1><p>{subtitle}</p>{children}
  </div></main>;
}

export function SignIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [recovering, setRecovering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { error } = await cloud!.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
      setPassword("");
    } catch (reason) { setError(failure(reason)); }
    finally { setBusy(false); }
  }
  return <Welcome title="Where Is My Stuff?" subtitle={recovering ? "Recover your account." : "Sign in to your household with your email and password."}>
    {recovering ? <RecoveryRequest initialEmail={email} back={() => setRecovering(false)} /> :
    <form className="form-stack" onSubmit={submit}>
      <label>Email<input autoFocus type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)} /></label>
      <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary" disabled={busy}><LockKeyhole size={17} />{busy ? "Signing in…" : "Sign in"}</button>
      <button className="text-button" type="button" disabled={busy} onClick={() => { setPassword(""); setError(""); setRecovering(true); }}>Forgot password?</button>
    </form>}
  </Welcome>;
}

export function Onboard({ session, offers, syncError, refresh }: { session: Session; offers: Invite[]; syncError: string; refresh: () => Promise<void> }) {
  const [name, setName] = useState("Our household");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(invitedHousehold?: string) {
    setBusy(true);
    setError("");
    try {
      const result = invitedHousehold
        ? await cloud!.rpc("accept_household_invite", { invited_household: invitedHousehold })
        : await cloud!.rpc("create_household", { household_name: name.trim() });
      if (result.error) throw new Error(result.error.message);
      await refresh();
    } catch (reason) { setError(failure(reason)); }
    finally { setBusy(false); }
  }
  return <Welcome title="Set up your household" subtitle={"Signed in as " + session.user.email}>
    {offers.map(offer => <div className="info-box invite-card" key={offer.id}>
      <strong>{offer.name}</strong><span>Invited by {offer.owner_email}</span>
      <button className="button secondary" disabled={busy} onClick={() => void run(offer.id)}>Join this household</button>
    </div>)}
    <form className="form-stack" onSubmit={event => { event.preventDefault(); void run(); }}>
      <label>Household name<input required maxLength={80} value={name} onChange={event => setName(event.target.value)} /></label>
      {(error || syncError) && <p className="error" role="alert">{error || syncError}</p>}
      <button className="button primary" disabled={busy}>Create a household</button>
      {!offers.length && <p className="muted">Invitations for this email will appear here once the household owner saves one.</p>}
      <button className="text-button" type="button" onClick={() => void cloud!.auth.signOut({ scope: "local" })}>Sign out</button>
    </form>
  </Welcome>;

}

export default function Settings({ session, snapshot, refresh }: {
  session: Session | null; snapshot: HouseholdState | null; refresh: () => Promise<void>;
}) {
  const [email, setEmail] = useState("");
  const [timezone, setTimezone] = useState(browserZone);
  const [time, setTime] = useState("09:00");
  const [enabled, setEnabled] = useState(false);
  const [supported, setSupported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [pushReady, setPushReady] = useState(false);
  const [serverConfigured, setServerConfigured] = useState<boolean | null>(null);
  const [zones, setZones] = useState<string[]>([]);
  const household = snapshot?.household;
  const owner = household?.owner_id === session?.user.id;
  const token = session?.access_token;
  useEffect(() => {
    setSupported(window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window);
    setZones(Array.from(new Set([browserZone(), "UTC", ...(Intl.supportedValuesOf?.("timeZone") ?? [])])));
    if (!token || !vapidPublicKey) return;
    let active = true;
    fetch("/api/push", { headers: { Authorization: "Bearer " + token }, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error("Could not load notification preferences.");
        return response.json();
      }).then(({ configured, preference }) => {
        if (!active) return;
        setServerConfigured(configured);
        setEnabled(Boolean(preference));
        if (preference) { setTime(preference.delivery_time.slice(0, 5)); setTimezone(preference.timezone); }
        setPushReady(true);
      }).catch(reason => { if (active) setError(failure(reason)); });
    return () => { active = false; };
  }, [token]);

  async function task(action: () => Promise<void>) {
    setBusy(true);
    setNotice("");
    setError("");
    try { await action(); }
    catch (reason) { setError(failure(reason)); }
    finally { setBusy(false); }
  }

  async function invite(event: FormEvent) {
    event.preventDefault();
    await task(async () => {
      const { error } = await cloud!.rpc("invite_household_member", { invited_email: email });
      if (error) throw new Error(error.message);
      setEmail("");
      setNotice("Invitation saved. Share this app’s address with your household member so they can sign in and accept it.");
      await refresh();
    });
  }

  async function notifications(disable: boolean) {
    await task(async () => {
      let subscription: PushSubscription | null = null;
      if (!disable) {
        if (!vapidPublicKey || !supported) throw new Error("Push is unavailable on this device.");
        // Keep the permission request in the tap handler for Home Screen web apps.
        const permission = await Notification.requestPermission();
        if (permission !== "granted") throw new Error("Allow notifications in your device settings to receive daily reminders.");
        const registration = await navigator.serviceWorker.getRegistration() ?? await navigator.serviceWorker.register("/sw.js");
        const ready = registration.active ? registration : await navigator.serviceWorker.ready;
        subscription = await ready.pushManager.getSubscription();
        if (!subscription) {
          const key = vapidPublicKey.replace(/-/g, "+").replace(/_/g, "/");
          const applicationServerKey = Uint8Array.from(atob(key.padEnd(Math.ceil(key.length / 4) * 4, "=")), character => character.charCodeAt(0));
          subscription = await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
        }
      }
      const response = await fetch("/api/push", {
        method: disable ? "DELETE" : "PUT",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: disable ? undefined : JSON.stringify({ subscription: subscription?.toJSON(), timezone, time }),
      });
      if (!response.ok) throw new Error((await response.json()).error ?? "Could not save notification settings.");
      setEnabled(!disable);
      setNotice(disable ? "Daily push is disabled." : "Daily push preferences saved for this device.");
    });
  }

  return <div className="settings-grid">
    {notice && <p className="success settings-note" role="status"><Check size={17} />{notice}</p>}
    {error && <p className="error settings-note" role="alert">{error}</p>}
    {session && <section className="panel setting-card"><span className="entry-icon sage"><LockKeyhole size={20} /></span><h2>Your account</h2>
      <p>Signed in as <strong>{session.user.email}</strong></p>
      <p>{owner ? "Household owner" : "Household member"}</p>
      <details><summary>Change password</summary><PasswordForm currentRequired complete={() => setNotice("Your password has been updated.")} /></details>
    </section>}
    <section className="panel setting-card"><span className="entry-icon sage"><Users size={20} /></span><h2>Household access</h2>
      {session && household ? <>
        <p>{household.name} · {snapshot.members.length} {snapshot.members.length === 1 ? "member" : "members"}</p>
        <ul className="member-list">{snapshot.members.map(member => <li key={member.user_id}>{member.email}{member.user_id === household.owner_id && <span className="pill keep">Owner</span>}</li>)}</ul>
        {snapshot.invites.length > 0 && <ul className="member-list">{snapshot.invites.map(address => <li key={address}>{address}
          <button className="text-button" disabled={busy} onClick={() => void task(async () => {
            const { error } = await cloud!.rpc("cancel_household_invite", { invited_email: address });
            if (error) throw new Error(error.message);
            await refresh();
          })}>Cancel invite</button></li>)}</ul>}
        {owner && <form className="form-stack" onSubmit={invite}><label>Invite by email<input required type="email" placeholder="name@example.com" value={email} onChange={event => setEmail(event.target.value)} /></label><button className="button secondary" disabled={busy}>Save invitation</button></form>}
        <button className="text-button sign-out" onClick={() => void task(async () => {
          const registration = await navigator.serviceWorker?.getRegistration();
          const subscription = await registration?.pushManager?.getSubscription();
          if (subscription) {
            const response = await fetch("/api/push", {
              method: "DELETE",
              headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
              body: JSON.stringify({ endpoint: subscription.endpoint }),
            }).catch(() => null);
            if (response?.ok) await subscription.unsubscribe().catch(() => false);
          }
          const { error } = await cloud!.auth.signOut({ scope: "local" });
          if (error) throw error;
        })}><LogOut size={16} /> Sign out</button>
      </> : <p><Cloud size={16} /> You’re using the demo. Records are saved in this browser. Household sync becomes available when Supabase is configured.</p>}
    </section>
    <section className="panel setting-card"><span className="entry-icon sand"><Bell size={20} /></span><h2>Daily notifications</h2>
      <p>Use Soon is always available. Daily push sends a summary when an enabled food reminder is due.</p>
      {!session || !vapidPublicKey || serverConfigured === false ? <div className="info-box">External notifications are not configured.</div> :
        <>
          {!supported && <div className="info-box">Push is unavailable in this browser. On iPhone, add this app to your Home Screen and open it from there.</div>}
          <form className="form-stack" onSubmit={event => { event.preventDefault(); void notifications(false); }}>
            <div className="form-grid">
              <label>Delivery time<input required type="time" value={time} onChange={event => setTime(event.target.value)} /></label>
              <label>Time zone<select value={timezone} onChange={event => setTimezone(event.target.value)}>{Array.from(new Set([timezone, ...zones])).sort().map(zone => <option key={zone}>{zone}</option>)}</select></label>
            </div>
            <p className="muted">{enabled ? "Daily push is enabled on one device for this account." : "Enabling here uses this device for your account’s daily push."}</p>
            <div className="button-row"><button className="button primary" disabled={busy || !supported || !pushReady}>{enabled ? "Save on this device" : "Enable on this device"}</button>
              {enabled && <button type="button" className="button secondary" disabled={busy} onClick={() => void notifications(true)}>Disable push</button>}</div>
          </form>
        </>}
    </section>
    <section className="panel setting-card"><span className="entry-icon lavender"><Smartphone size={20} /></span><h2>Add to Home Screen</h2>
      <p><Download size={17} /> In iPhone Safari, open Share and choose Add to Home Screen. Open the app from its new icon to use it in standalone mode.</p>
    </section>
  </div>;
}
