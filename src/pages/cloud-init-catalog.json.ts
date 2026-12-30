import { cloudInitCatalog } from '@/lib/cloud-init-catalog.ts';

export function GET() {
	return Response.json(cloudInitCatalog(), {
		headers: { 'Cache-Control': 'public, max-age=300' },
	});
}
