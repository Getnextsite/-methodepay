import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** A product photo. Public, like the checkout it is shown on; a new photo gets a new address. */
export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const image = /^[a-z0-9]{10,40}$/.test(id) ? await prisma.productImage.findUnique({ where: { id }, select: { mime: true, bytes: true } }) : null;
  if (!image) return new Response('Not found', { status: 404 });
  return new Response(Buffer.from(image.bytes), {
    headers: {
      'Content-Type': image.mime,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
