import { requireUser } from '@/auth/session';
import { jsonResponse, route } from '@/http/errors';
import { cardService } from '@/services';
import { CardImportBody } from '@/cards/schema';

/** One-off bulk upsert of cards (migration from the spreadsheet) — admin only. */
export const POST = route(async (req: Request) => {
  await requireUser(req, 'admin');
  return jsonResponse(await cardService().importCards(CardImportBody.parse(await req.json())));
});
