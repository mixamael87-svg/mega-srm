import { requireUser } from '@/auth/session';
import { jsonResponse, route } from '@/http/errors';
import { intParam } from '@/http/params';
import { cardStockService } from '@/services';
import { MoveBody } from '@/cards/schema';

/** Receipt / write-off / adjustment of one card. 201 {move}; 200 {move:null} if an adjustment changes nothing. */
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser(req);
  const move = await cardStockService().addMove(intParam((await ctx.params).id), user.id, MoveBody.parse(await req.json()));
  return jsonResponse({ move }, move ? 201 : 200);
});
