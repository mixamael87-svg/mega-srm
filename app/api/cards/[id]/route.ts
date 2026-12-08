import { requireUser } from '@/auth/session';
import { jsonResponse, route } from '@/http/errors';
import { intParam } from '@/http/params';
import { cardService } from '@/services';
import { CardBody } from '@/cards/schema';

type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (req: Request, ctx: Ctx) => {
  await requireUser(req);
  return jsonResponse(await cardService().getCard(intParam((await ctx.params).id)));
});

export const PATCH = route(async (req: Request, ctx: Ctx) => {
  await requireUser(req);
  return jsonResponse(await cardService().updateCard(intParam((await ctx.params).id), CardBody.parse(await req.json())));
});

/** Delete a card without movements — admin only. */
export const DELETE = route(async (req: Request, ctx: Ctx) => {
  await requireUser(req, 'admin');
  await cardService().deleteCard(intParam((await ctx.params).id));
  return jsonResponse({ ok: true });
});
