# IronTeal contact form setup

The general contact form is integrated with Formspree. It does not require a
server-side API key in the website.

## Activate submissions

1. Create a form at https://formspree.io/ using the inbox that should receive
   IronTeal enquiries.
2. Verify the receiving email address in Formspree.
3. Copy the form endpoint. It looks like
   `https://formspree.io/f/xxxxxxxx`.
4. Replace the empty value in `forms-config.js` with that endpoint:
   `window.IRONTEAL_FORMSPREE_ENDPOINT = "https://formspree.io/f/xxxxxxxx";`
5. Commit the change to `main`. The website's existing Cloudflare Pages Git
   integration should publish it automatically.
6. Send a test enquiry from `https://ironteal.pages.dev/work.html#contact`
   and confirm it reaches the verified inbox.

The endpoint is designed to be public. Do not put a Formspree private API token
or other secret in this file. The form includes browser validation and a hidden
honeypot field; Formspree provides its own submission controls and spam filtering.

Until the endpoint is configured, the form displays a clear setup message and
the existing email and WhatsApp contact options remain available.
