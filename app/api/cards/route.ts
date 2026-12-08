import { requireUser } from '@/auth/session';
import { jsonResponse, route } from '@/http/errors';
import { cardService } from '@/services';
import { CardBody } from '@/cards/schema';

/** Cards: GET ?q=… (sku, title or text). */
export const GET = route(async (req: Request) => {
  await requireUser(req);
  const q = new URL(req.url).searchParams.get('q') ?? undefined;
  return jsonResponse(await cardService().listCards(q));
});

export const POST = route(async (req: Request) => {
  await requireUser(req);
  return jsonResponse(await cardService().createCard(CardBody.parse(await req.json())), 201);
});
