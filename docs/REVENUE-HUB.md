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

1. Apply the existing advertising-order migration (`supabase/migration-15-ad-orders.sql`) if it has not already been applied.
2. Apply `supabase/migration-19-site-settings.sql` if Payment Settings has not already been enabled.
3. Apply `supabase/migration-20-advertiser-portal.sql`.
4. Apply `supabase/migration-21-ad-packages.sql`.
5. Apply `supabase/migration-22-order-currency.sql`.
6. Apply `supabase/migration-24-site-content-settings.sql` for the editable business profile.
7. Deploy this branch to a preview environment, not the production branch.
6. Sign in as the administrator and test create, edit, hide and publish in `admin.html` -> Revenue Office.
7. Open `advertise.html` and confirm the live packages and prices match the admin rate card. Submit a test USD and KES booking and verify the stored currency and amount.
8. Open `advertiser.html` and confirm the signed-in advertiser sees its own booking.
9. Sign in with a second test account and confirm it cannot see the first account's booking.
10. Confirm an administrator can still see and manage all orders in `admin.html`.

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
