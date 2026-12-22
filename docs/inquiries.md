# Contact and investor inquiries

## Delivery

The Contact Us form posts JSON to `POST /api/contact-inquiry`. Contact Us and Quick Start let visitors choose a topic. The calculator and private inference demos use fixed feedback subjects instead.

| Page                           | Website CTA placement | Subject                         |
| ------------------------------ | --------------------- | ------------------------------- |
| `/contact`                     | `contact`             | Selected topic                  |
| `/quick-start`                 | `quick_start`         | Selected topic                  |
| `/will-it-fit`                 | `will_it_fit`         | Will it fit? Feedback           |
| `/recipes` and its model pages | `recipes`             | Private inference demo feedback |

`/investors` uses a separate form and `POST /api/investor-inquiry`. Only investor inquiries include campaign and audience details.

The Worker validates submissions, applies a shared rate limit and sends plain-text email through the Cloudflare `INQUIRY_EMAIL` binding. Both forms send from `support@hotaisle.app` to `hello@hotaisle.ai` with the visitor's address as `Reply-To`. Credentials stay on the server. Visitors can retry failed submissions or use the direct email link, which also works without JavaScript.

The calculator's [setup emails](inference.md#setup-emails) use a different endpoint and mail binding.

## Analytics

In GA4, compare `contact_submit_click` (Send message clicks) and `contact_inquiry_submit` (accepted messages) by **Website CTA placement** using the values above. Clicks are not conversions.

GA4 counts `contact_inquiry_submit` and `investor_inquiry_submit` as separate key events only after the mail service returns a message ID. A contact submission is a lead, not a purchase. It has no monetary value and sends no form fields to analytics. The Google tag tracks `investor_cta_click` and `investor_email_click` separately.

## Verify delivery

Run `bun run test src/scripts/inquiry-form.test.ts` to exercise both forms with a local test inbox. After deployment, confirm inbox delivery separately for contact and investor inquiries.
