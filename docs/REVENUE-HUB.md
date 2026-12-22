# IronTeal Revenue Hub — advertiser portal

## Current isolated build

This branch adds the first advertiser self-service slice without changing `main`:

- `advertiser.html` and `advertiser.js` provide a signed-in advertiser booking dashboard.
- `advertise.html` links to the dashboard and attaches the signed-in Supabase user ID to new bookings. Guest bookings remain available.
- `supabase/migration-20-advertiser-portal.sql` adds the nullable owner reference and row-level security policy so an advertiser can read only their own bookings.
- Existing admin order management remains the operational control point. Only the admin marks orders paid or live.
- `supabase/migration-21-ad-packages.sql` creates the editable public rate card, seeds the three current introductory packages, and restricts package management to admins.
- `revenue-office.js` adds package creation, editing, price changes, ordering and public visibility controls inside `admin.html` -> Revenue Office.
- `revenue-public.js` loads active packages into `advertise.html`; public bookings save the selected amount and currency.
- `supabase/migration-22-order-currency.sql` adds the booking currency field. USD bookings can use the existing PayPal link; KES bookings display the configured M-Pesa payment details.

## Setup on a test Supabase project

Apply migrations in this order on a **test Supabase project first**:

1. Apply `supabase/migration-15-ad-orders.sql` if advertising orders are not already enabled.
2. Apply `supabase/migration-19-site-settings.sql` if Payment Settings are not already enabled.
3. Apply `supabase/migration-20-advertiser-portal.sql`.
4. Apply `supabase/migration-21-ad-packages.sql`.
5. Apply `supabase/migration-22-order-currency.sql`.
6. Apply `supabase/migration-24-site-content-settings.sql`.

Then deploy this branch to a **preview environment**, not the production branch. Test:

- Admin sign-in and access denial for a non-admin account.
- Add, edit, hide and republish a rate package.
- Confirm the public Advertise page shows the same active rates and currency.
- Submit one test USD booking and one KES booking; verify amount and currency are stored correctly.
- Confirm the correct PayPal or M-Pesa instructions appear after booking.
- Edit the About profile, services/prices, contact email, social links, sponsor block and Advertise introduction; confirm the public portfolio and Advertise pages update after reload.
- Confirm payment settings save and load after signing out and back in.
- Confirm an advertiser sees only their own linked orders and an admin can manage all orders.

Do not apply these migrations to production until the test project passes and the production schema has been checked.

## Payment safety

The dashboard is read-only. It does not accept payment callbacks, trust browser claims, or mark bookings paid. Existing PayPal/M-Pesa instructions remain manual. M-Pesa STK Push and automated confirmation require a trusted server-side endpoint with credentials stored as server secrets; never put Daraja consumer secrets or passkeys in browser JavaScript or public repository files.

## Next slices

1. Admin-side advertiser CRM and contact history.
2. Campaign inventory and newsletter sponsorship scheduling.
3. Server-side M-Pesa STK Push with callback signature/transaction validation and idempotency.
4. Jobs and business directory listings.
5. Impression/click reporting with privacy-aware analytics.


## No-code Site Details Office

The Admin page now includes a Site Details Office alongside Revenue Office and Payment Settings. It provides editable fields for the public contact email and WhatsApp number, About biography and credentials, four service titles/descriptions/prices, social profile URLs, sponsor details, and the Advertise-page introduction. Values are stored in `public.site_content_settings` and read by the public site through `site-settings.js`. The portfolio/services page refreshes its service cards, About section, sponsor block, social links, and contact links after the saved profile loads.

Apply `supabase/migration-24-site-content-settings.sql` after migrations 20–22. Only the authenticated IronTeal admin can insert or update the singleton settings row; public visitors can read the fields needed to render the site. The admin editor is on the isolated development branch and is not live until deployment.


## Release status and branch safety

The Revenue Hub remains isolated on `feature/ironteal-revenue-hub`. The branch has accumulated its own development commits while `main` has continued receiving daily newsroom content. The histories have diverged, so do not merge this branch directly or deploy it as-is. Reconcile the four newer `main` commits with the feature branch first, preserving the daily news feed, archive, newsletter and research-kit updates. Keep production unchanged until the reconciled preview passes the test list above.
