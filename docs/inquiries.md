# Contact and investor inquiries

## Delivery

The Contact Us form posts JSON to `POST /api/contact-inquiry`. Contact Us and Quick Start let visitors choose a topic. The calculator and private inference demos use fixed feedback subjects instead.

| Page                                     | Website CTA placement | Subject                         |
| ---------------------------------------- | --------------------- | ------------------------------- |
| `/contact`                               | `contact`             | Selected topic                  |
| `/quick-start`                           | `quick_start`         | Selected topic                  |
| `/will-it-fit`                           | `will_it_fit`         | Will it fit? Feedback           |
| `/private-inference` and its model pages | `recipes`             | Private inference demo feedback |

`/investors` uses a separate form and `POST /api/investor-inquiry`. Only investor inquiries include campaign and audience details.

The Worker validates submissions, applies a shared rate limit and sends plain-text email through the Cloudflare `INQUIRY_EMAIL` binding. Both forms send from `support@hotaisle.app` to `hello@hotaisle.ai` with the visitor's address as `Reply-To`. Credentials stay on the server. Visitors can retry failed submissions or use the direct email link, which also works without JavaScript.

The website forms and direct MCP both check the reply domain’s public mail route before sending. Reserved domains such as `.invalid`, domains that explicitly refuse mail (null MX), and unverified routes are rejected. An MX host must resolve to a public IPv4 or IPv6 address. If DNS confirms there are no MX records, the domain itself must have a public address. Only domain names go to the DNS resolver. This check can’t prove that a mailbox exists or belongs to the sender. If the check fails, visitors can correct their email address or retry later without losing their draft.

## Contact through an AI assistant

Ask “Send Hot Aisle an inquiry about a partnership” or “I want to invest in Hot Aisle.” General investment interest is distinct from offering to lead the round or introduce a lead.

In a WebMCP browser, `hotaisle_contact_team` opens the right form for the topic. `hotaisle_fill_inquiry` fills in the draft and any details you’ve provided. You can edit the form and fill in missing details before clicking Send. Filling the form doesn’t send anything.

Without a browser, connect to `https://hotaisle.xyz/api/mcp` with Streamable HTTP. `hotaisle_send_inquiry` uses the same inbox and rate limit as the forms. The client must show the full draft and collect approval before passing `confirmed: true`. This is a client assertion, not proof of identity or consent. Don’t retry automatically if delivery is uncertain. The server counts accepted contact and investor inquiries separately; it doesn’t record form clicks or campaign details for direct MCP.

## Analytics

In GA4, compare `contact_submit_click` (Send message clicks) and `contact_inquiry_submit` (accepted messages) by **Website CTA placement** using the values above. Clicks are not conversions.

GA4 counts `contact_inquiry_submit` and `investor_inquiry_submit` as separate key events only after the mail service returns a message ID. A contact submission is a lead, not a purchase. It has no monetary value and sends no form fields to analytics. The Google tag tracks `investor_cta_click` and `investor_email_click` separately.

## Verify delivery

Run `bun run test src/scripts/inquiry-form.test.ts src/worker/mcp.test.ts` to exercise both forms and direct MCP with a local test inbox. After deployment, confirm inbox delivery separately for contact and investor inquiries.
