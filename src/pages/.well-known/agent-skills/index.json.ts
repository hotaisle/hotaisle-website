import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { APIRoute } from 'astro';
import matter from 'gray-matter';

// Discovery clients compare this identifier literally; it is not a downloadable schema.
const DISCOVERY_SCHEMA = 'https://schemas.agentskills.io/discovery/0.2.0/schema.json';
const SKILL_URL = '/.well-known/agent-skills/hotaisle-api/SKILL.md';

export const GET: APIRoute = async () => {
	const contents = await readFile(join('public', SKILL_URL));
	const { name, description } = matter(contents).data;
	if (typeof name !== 'string' || !name || typeof description !== 'string' || !description) {
		throw new Error(`${SKILL_URL} requires a name and description in its frontmatter`);
	}

	return Response.json({
		$schema: DISCOVERY_SCHEMA,
		skills: [
			{
				name,
				type: 'skill-md',
				description,
				url: SKILL_URL,
				digest: `sha256:${createHash('sha256').update(contents).digest('hex')}`,
			},
		],
	});
};
