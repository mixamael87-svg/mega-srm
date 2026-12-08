import { requireUser } from '@/auth/session';
import { jsonResponse, route } from '@/http/errors';
import { intParam } from '@/http/params';
import { cardStockService } from '@/services';

/** Any user may delete a movement (owner's decision 08.12). */
export const DELETE = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requireUser(req);
  await cardStockService().deleteMove(intParam((await ctx.params).id));
  return jsonResponse({ ok: true });
});
