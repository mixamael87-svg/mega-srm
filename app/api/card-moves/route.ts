import { requireUser } from '@/auth/session';
import { jsonResponse, route } from '@/http/errors';
import { intParam } from '@/http/params';
import { cardStockService } from '@/services';
import { MoveKindParam } from '@/cards/schema';

/** Journal: GET ?cardId=&kind=IN|OUT|ADJUST&from=YYYY-MM-DD&to=YYYY-MM-DD */
export const GET = route(async (req: Request) => {
  await requireUser(req);
  const p = new URL(req.url).searchParams;
  const cardId = p.get('cardId');
  return jsonResponse(await cardStockService().listMoves({
    cardId: cardId ? intParam(cardId) : undefined,
    kind: MoveKindParam.parse(p.get('kind') || undefined),
    from: p.get('from') || undefined,
    to: p.get('to') || undefined,
  }));
});
