import 'server-only';
import { prisma } from './db';
import { sniffType } from './confirmation/files';
import { env } from './env';

/** The browser shrinks a photo well below this before sending it. */
export const PHOTO_MAX_BYTES = 200 * 1024;

/** The photo inside a data: address, or null. The type is read from the file's own bytes. */
export function readPhoto(dataUrl: string): { mime: string; bytes: Buffer } | null {
  const body = /^data:image\/(?:webp|jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl)?.[1];
  if (!body) return null;
  const bytes = Buffer.from(body, 'base64');
  const type = sniffType(bytes);
  if (!type || !type.mime.startsWith('image/') || bytes.length > PHOTO_MAX_BYTES) return null;
  return { mime: type.mime, bytes };
}

const photoUrl = (id: string) => `${env.checkoutUrl}/api/images/${id}`;

/** Makes this the product's photo and removes the one it replaces. */
export async function saveProductPhoto(productId: string, photo: { mime: string; bytes: Buffer }): Promise<string> {
  return prisma.$transaction(async (tx) => {
    await tx.productImage.deleteMany({ where: { productId } });
    const { id } = await tx.productImage.create({ data: { productId, mime: photo.mime, bytes: photo.bytes }, select: { id: true } });
    const imageUrl = photoUrl(id);
    await tx.product.update({ where: { id: productId }, data: { imageUrl } });
    return imageUrl;
  });
}

/** Removes an uploaded photo the product no longer shows. */
export async function dropUnusedPhotos(productId: string, imageUrl: string | null) {
  const shown = imageUrl?.startsWith(photoUrl('')) ? imageUrl.slice(photoUrl('').length) : '';
  await prisma.productImage.deleteMany({ where: { productId, id: { not: shown } } });
}
