# Where Is My Stuff?

**You remember packing the ski goggles. Which room is the suitcase in now?**

This mobile-first household inventory lets you search for an item and see the containers and room that lead to it. Move the suitcase once and every item inside follows it. The same app keeps a **Use Soon** list for food dates.

[Try the demo](#try-the-demo) · [Share a household](#configure-shared-inventory) · [Verification](#verification)

## One move, many items

The inventory tracks which container holds each item. Try these steps with the sample data to see how paths and reminders change.

| Try this | What to check |
| --- | --- |
| Search for **gloves** in the demo. | The result shows the storage path through **Blue Suitcase**. |
| Move **Blue Suitcase** to the **Pantry**. | A new search for **gloves** shows the new room and the same suitcase. |
| Mark the demo yogurt **Used**. | It leaves the active **Use Soon** reminders. |

A bulk move keeps selected items inside their selected containers. If another household member has edited a selected record, the app rejects the whole move so you can review the changes.

## Try the demo

Use Node.js 22.18 or newer and pnpm 11.

~~~sh
pnpm install --frozen-lockfile
pnpm dev
~~~

Open [the local app](http://127.0.0.1:3000). Leave the Supabase variables unset to use the demo. It seeds nine rooms and fictional belongings, then saves edits and resized photos in this browser. Demo records stay separate from a shared household.

**Ready to share?** Connect Supabase and deploy over HTTPS. Each household member signs in with their own email and password. On iPhone, open the deployed address in Safari and choose **Share → Add to Home Screen**.

## Configure shared inventory

1. Create an empty Supabase project. In **SQL Editor**, run [supabase/0001_household.sql](supabase/0001_household.sql), [supabase/0002_sell_flag.sql](supabase/0002_sell_flag.sql), and [supabase/0003_quantity_bulk_moves.sql](supabase/0003_quantity_bulk_moves.sql) in that order, once each. On an existing installation, apply only the migrations you have not run. For a CLI-managed project, place the files in its migration directory with ordered timestamp prefixes and use the normal migration workflow.
2. Enable the Email sign-in provider and keep email confirmation enabled. In **Authentication → Users → Add user → Create new user**, create an account with a distinct password for each adult. Select **Auto Confirm User** only for addresses you’ve verified directly with the household members. The app uses these passwords for sign-in. Set the Auth Site URL to the production HTTPS origin. [Supabase password authentication](https://supabase.com/docs/guides/auth/passwords)
3. Copy [.env.example](.env.example) to **.env.local** and set the Supabase URL and publishable key. Restart the dev server after changing values. In production, configure the variables on the host before building.
4. The first adult signs in and creates a household. Open **Settings → Household access** and save an invitation for the second adult’s email. Share the app’s address with them. They sign in using that verified email, check the household name and inviter, and choose **Join this household**. Invitations expire after seven days and can be canceled. Each account belongs to one household.
5. Shared edits refresh immediately after a save and on the other device when it opens, regains focus, reconnects, or polls while visible. If a record changed during an edit, reopen it before saving. Photos use an authenticated, private bucket. Shared mode requires a connection for writes.

For an existing deployment, apply [supabase/0003_quantity_bulk_moves.sql](supabase/0003_quantity_bulk_moves.sql) before publishing the quantity and bulk-move features. It preserves existing food quantities and older clients.

The signed-in email appears below the search bar and in **Settings → Your account**. Use **Change password** there while signed in. **Forgot password?** on the sign-in screen requests a reset email. Add the exact production **/reset-password** URL to Supabase Auth’s redirect allow list and keep the Reset Password email template’s confirmation link. Recovery email delivery requires working SMTP. [Supabase password recovery](https://supabase.com/docs/guides/auth/passwords)

**Quantity** accepts a saved amount and unit such as **4 pieces**, **2 packs**, or **1.5 kg**. **Bulk move** selects several records and moves them together. Selected descendants stay inside selected ancestors, and stale revisions reject the whole move.

**Ask inventory** answers common questions about locations, contents, quantities, declutter flags, and food dates. For example, ask **Where are the gloves?**, **What’s inside the blue suitcase?**, or **How many batteries do we have?** It uses the household records already loaded in the app. Questions stay in memory while the panel is open and there are no AI API calls.

### Environment variables

| Variable | Purpose |
| --- | --- |
| NEXT_PUBLIC_SUPABASE_URL | Supabase project URL. Set with the publishable key to enable shared mode. |
| NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | Public Supabase client key. |
| NEXT_PUBLIC_VAPID_PUBLIC_KEY | Public Web Push application key. |
| SUPABASE_SERVICE_ROLE_KEY | Server-only Supabase privileged key for the reminder job. |
| VAPID_PRIVATE_KEY | Server-only Web Push private key. |
| VAPID_SUBJECT | Contact URI for push services, for example **mailto:admin@example.com**. |
| CRON_SECRET | Server-only random bearer secret for the scheduled endpoint. |

## Deploy and install

Deploy the Next.js app to a Node.js host with HTTPS, such as a Next.js project on Vercel or a Node service behind an HTTPS reverse proxy. Use **pnpm install --frozen-lockfile** and **pnpm build**. On a self-managed Node host, start with **pnpm start**. The public environment variables are embedded at build time. Use the host’s secret settings for the server variables.

For the first shared deployment, set only **NEXT_PUBLIC_SUPABASE_URL** and **NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY** in the host’s production environment. Deploy, then enter the assigned HTTPS origin in Supabase Auth’s **Site URL**. Keep the two variables unset in your local shell to continue using the demo. On Vercel, redeploy after editing environment variables. [Vercel environment settings](https://vercel.com/academy/vercel-foundations/vercel-settings)

Before entering real inventory, have one adult add a test item with a photo and flag it **Sell**. Sign in as the second adult on another device, confirm the item appears in **Review → Sell**, move it, and check that the first adult sees the new path after refresh.

On iPhone, open the HTTPS URL in Safari, use **Share → Add to Home Screen**, then open the app from its icon. Web Push requires iOS 16.4 or later, Home Screen installation, and explicit notification permission from the installed app. [WebKit Home Screen push requirements](https://webkit.org/blog/13878/)

### Schedule daily Web Push

1. Run **pnpm exec web-push generate-vapid-keys** privately and configure the two VAPID variables, the VAPID subject, service role key, and cron secret. Keep the same VAPID key pair across deployments.
2. Configure your host scheduler to make an HTTPS **GET /api/cron/reminders** every five minutes with **Authorization: Bearer** followed by the configured secret. Use a scheduler that supports a five-minute interval and secret request headers. Confirm the job returns HTTP 200. A 502 reports a delivery failure, 503 means push configuration is incomplete, and 401 means the cron credentials did not match.
3. In the installed app, each adult opens **Settings → Daily notifications**, chooses a local time and IANA time zone, and taps **Enable on this device**. Each account has one active push device. Re-enabling on a different device replaces the previous one. Use the same origin for installation and delivery.
4. Set a food date within its lead time and set the delivery time a few minutes ahead. Check delivery with the app closed, then tap the notification to open **Use Soon**. Repeat the cron request that day to verify there is only one delivery. On a later day, repeat after marking that food Used or Discarded and clearing other due reminders.

If your app host lacks a five-minute scheduler, use Supabase Cron with the `pg_net` extension. Save the HTTPS origin and the reminder bearer secret as Vault entries named `household_app_origin` (without a trailing slash) and `household_cron_secret`. Schedule the following SQL and check both Cron history and the HTTP response in `net._http_response`. [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart) · [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net)

~~~sql
select cron.schedule('household-food-reminders', '*/5 * * * *', $job$
  select net.http_get(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'household_app_origin') || '/api/cron/reminders',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'household_cron_secret')
    ),
    timeout_milliseconds := 60000
  );
$job$);
~~~

Delivery runs on the first scheduler tick at or after the chosen wall-clock time that day. If a spring-forward jump skips the requested time, delivery is eligible immediately after the jump. A repeated fall-back hour shares the same date claim. An ambiguous push transport failure keeps the claim to avoid a second delivery that day. Use Soon continues to show the entered dates and in-app reminders even when push is unavailable. Food dates are user-entered labels and carry no food-safety judgment.

## Verification

~~~sh
pnpm typecheck
pnpm test
pnpm test:database
pnpm build
~~~

The database test runs the actual migration in embedded PostgreSQL with test versions of the Supabase Auth and Storage tables. It exercises two members, an unrelated household, an unverified invitee, photo policies, stale edits, cycle prevention, guarded deletion, and push claims. The date tests exercise both daylight-saving transitions. Live SMTP, hosted Supabase Storage, hosted cron, and delivery to an installed iPhone require the configured environment above.

For device acceptance, use two iPhones and a third test account. Verify a saved edit and photo become visible to the other member, the unrelated account cannot fetch that photo or record, refresh preserves both, and add, search, move, and Use Soon work in Safari and Home Screen mode.

## License

A license has not been selected for this repository.
