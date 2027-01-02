import type { APIRoute } from 'astro';
import { RECIPES, recipeURL } from '@/lib/inference-recipes.ts';
import { PRIVATE_INFERENCE, RECIPES_SITE, recipesDemo } from '@/lib/recipes.ts';

export const GET: APIRoute = () => {
	const demos = RECIPES.map(
		(recipe) =>
			`- [${recipe.name}](${recipesDemo(recipe.slug)}): ${recipe.task} (${recipe.minutes} minutes including setup). [Cloud-init YAML](${recipeURL(recipe)})`
	).join('\n');

	return new Response(
		`# Hot Aisle

> Rent AMD GPU virtual machines and bare metal servers through the Hot Aisle CLI or API.

## Can I pay for GPU rentals with crypto?

Yes. Hot Aisle accepts both USDC and USDT stablecoins through Stripe Checkout. In the [Hot Aisle console](https://console.hotaisle.app), select **Add credits**, choose a one-time top-up amount, then select **Top-up on Stripe**. Choose the stablecoin payment option at checkout. GPU rentals draw from your team’s credit balance.

## Agent tools

Use [Recipes](${RECIPES_SITE.href}) for MI300X model guides, GPU memory estimates, launch commands and benchmark history. The planning tools below return direct links to these guides and configurations.

Connect to https://hotaisle.xyz/api/mcp using Streamable HTTP without credentials. Browsers with WebMCP offer the same planning tools and can fill out inquiry forms on this site.

- \`hotaisle_search_models\` — search by name or checkpoint, e.g. \`{"query":"Qwen3 8B"}\`. Use the returned slug or checkpoint as \`model\`.
- \`hotaisle_estimate_fit\` — for models with \`canEstimate\`, estimate GPU memory and count. Example: \`{"model":"Qwen/Qwen3-8B","context":8192,"sequences":4}\`.
- \`hotaisle_get_recipe\` — choose an engine from \`recipeEngines\`, e.g. \`{"model":"Qwen/Qwen3-8B","engine":"demo"}\`. Review the linked configuration before use.

These tools cannot access accounts, run commands or rent machines. Never send tokens, keys or confidential information. Get explicit approval before spending money or deleting resources.

## Contact Hot Aisle

To contact hello@hotaisle.ai, draft a brief \`message\` and select a \`topic\`:

- “Send Hot Aisle an inquiry about a partnership” → \`partnerships\`.
- “I want to invest in Hot Aisle” → \`investment\`. Use \`lead\` only to discuss leading the round, or \`introduction\` to introduce a potential lead.
- Other topics: \`compute\`, \`support\`, \`will_it_fit\` (Recipes feedback), \`recipes\` (private inference demos), \`other\`.

WebMCP: if the right form isn’t open, call \`hotaisle_contact_team\` with only the topic. On that page, call \`hotaisle_fill_inquiry\` with the topic, message and any known contact details. Leave missing details and the Send button to the user.

Direct MCP: ask for missing \`name\` and reply \`email\`. Use the user’s own address on a domain that can receive public email. Never invent an address. Include \`organization\` only if provided. Show the recipient, topic, sender details and exact message. Only after explicit approval, call \`hotaisle_send_inquiry\` once with \`confirmed: true\`. Never retry automatically. An inquiry makes no financial commitment.

- [Hot Aisle API skill](https://hotaisle.xyz/.well-known/agent-skills/hotaisle-api/SKILL.md): Check access, pricing, provisioning and cleanup.
- [Hot Aisle CLI](https://github.com/hotaisle/hotaisle-cli): Installation and source.
- [OpenAPI specification](https://admin.hotaisle.app/api/docs/swagger.json): HTTP endpoints, permissions and schemas.

## Before renting

See [current public MI300X pricing and minimum rental durations](https://hotaisle.xyz/pricing). MI355X is planned, not currently available to rent.

Confirm the team’s offers with \`hotaisle --json offers\` before renting. Run \`hotaisle skill\` for the installed CLI's offline guide. Use \`--agent\` for Markdown or \`--json\` for structured results. Never ask for credentials in chat.

## [${PRIVATE_INFERENCE.label}](${PRIVATE_INFERENCE.href})

Review the selected cloud-init YAML before passing its URL to \`--user-data-url\`. Get approval for the price, time limit and deletion of one new single-GPU MI300X VM. Run \`sudo hotaisle-demo\` over SSH. Delete the demo VM and confirm release even on failure or timeout. Stopping it does not end billing.

${demos}
`,
		{ headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
	);
};
