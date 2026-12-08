import { z } from 'zod';
import { requireUser } from '@/auth/session';
import { route } from '@/http/errors';
import { pdfResponse } from '@/http/params';
import { cardService } from '@/services';

const Body = z.object({ ids: z.array(z.number().int().positive()).min(1).max(500) });

/** One PDF with the selected cards, one card per page. */
export const POST = route(async (req: Request) => {
  await requireUser(req);
  const { pdf, fileName } = await cardService().cardsPdf(Body.parse(await req.json()).ids);
  return pdfResponse(pdf, fileName, false);
});
