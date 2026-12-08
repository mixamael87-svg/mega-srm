import { requireUser } from '@/auth/session';
import { jsonResponse, route } from '@/http/errors';
import { prisma } from '@/db/prisma';

/** Text of the "Загальна" label with this sku (shown next to a card for comparison). */
export const GET = route(async (req: Request, ctx: { params: Promise<{ sku: string }> }) => {
  await requireUser(req);
  const sku = (await ctx.params).sku;
  const l = await prisma.label.findFirst({ where: { sku, set: { name: 'Загальна' } }, select: { text: true } });
  return jsonResponse({ text: l?.text ?? null });
});
