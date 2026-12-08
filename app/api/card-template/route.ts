import { requireUser } from '@/auth/session';
import { HttpError, jsonResponse, route } from '@/http/errors';
import { cardTemplateService } from '@/services';

const MAX = 30 * 1024 * 1024;

/** Active template: {id, fileName, createdAt} | null. */
export const GET = route(async (req: Request) => {
  await requireUser(req);
  return jsonResponse(await cardTemplateService().info());
});

/** Upload the designer's blank card (multipart `file`, one-page PDF ≤ 30 MB) — admin only. */
export const POST = route(async (req: Request) => {
  const user = await requireUser(req, 'admin');
  if (Number(req.headers.get('content-length') ?? 0) > MAX + 64 * 1024) throw new HttpError(413, 'Файл завеликий');
  const form = await req.formData().catch(() => { throw new HttpError(400, 'Оберіть файл'); });
  const file = form.get('file');
  if (!(file instanceof Blob) || file.size === 0) throw new HttpError(400, 'Оберіть файл');
  if (file.size > MAX) throw new HttpError(413, 'Файл завеликий');
  const name = file instanceof File ? file.name : 'template.pdf';
  return jsonResponse(await cardTemplateService().upload(user.id, name, new Uint8Array(await file.arrayBuffer())), 201);
});
