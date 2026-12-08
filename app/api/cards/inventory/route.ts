import { requireUser } from '@/auth/session';
import { jsonResponse, route } from '@/http/errors';
import { cardStockService } from '@/services';
import { InventoryBody } from '@/cards/schema';

/** Mass adjustment to counted facts. */
export const POST = route(async (req: Request) => {
  const user = await requireUser(req);
  const { rows, comment } = InventoryBody.parse(await req.json());
  return jsonResponse(await cardStockService().inventory(user.id, rows, comment));
});
