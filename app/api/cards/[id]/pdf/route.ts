import { requireUser } from '@/auth/session';
import { route } from '@/http/errors';
import { intParam, pdfResponse } from '@/http/params';
import { cardService } from '@/services';

/** Print-ready PDF of one card (inline: preview iframe; ?download=1 → attachment). */
export const GET = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requireUser(req);
  const { pdf, fileName } = await cardService().cardsPdf([intParam((await ctx.params).id)]);
  return pdfResponse(pdf, fileName, new URL(req.url).searchParams.get('download') !== '1');
});
