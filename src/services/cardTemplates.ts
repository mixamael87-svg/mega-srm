import type { PrismaClient } from '@prisma/client';
import { PDFDocument } from 'pdf-lib';
import { HttpError } from '../http/errors';
import { maxTac } from '../cards/tac';
import { stripTemplate } from '../cards/renderCardPdf';

export const TAC_LIMIT = 250;
export type TemplateInfo = { id: number; fileName: string; createdAt: string };

export function createCardTemplateService(prisma: PrismaClient) {
  return {
    async info(): Promise<TemplateInfo | null> {
      const t = await prisma.cardTemplate.findFirst({ where: { active: true }, orderBy: { id: 'desc' }, select: { id: true, fileName: true, createdAt: true } });
      return t ? { id: t.id, fileName: t.fileName, createdAt: t.createdAt.toISOString() } : null;
    },
    /** Active template bytes and id, or null. */
    async active(): Promise<{ id: number; pdf: Uint8Array } | null> {
      const t = await prisma.cardTemplate.findFirst({ where: { active: true }, orderBy: { id: 'desc' }, select: { id: true, pdf: true } });
      return t ? { id: t.id, pdf: new Uint8Array(t.pdf) } : null;
    },
    /** One-page PDF only; becomes the active template. Reports total ink (warning above 250 %, upload not blocked). */
    async upload(userId: number, fileName: string, bytes: Uint8Array): Promise<{ id: number; maxTac: number | null; warning?: string }> {
      const pages = await PDFDocument.load(bytes, { updateMetadata: false }).then(d => d.getPageCount()).catch(() => 0);
      if (pages !== 1) throw new HttpError(400, 'Шаблон — PDF з однією сторінкою');
      bytes = await stripTemplate(bytes); // keep only the artwork: Illustrator private data is ~14 MB
      const tac = await maxTac(bytes);
      const id = await prisma.$transaction(async tx => {
        await tx.cardTemplate.updateMany({ where: { active: true }, data: { active: false } });
        return (await tx.cardTemplate.create({ data: { fileName: fileName.slice(0, 200), pdf: Buffer.from(bytes), active: true, uploadedById: userId } })).id;
      });
      return { id, maxTac: tac, ...(tac !== null && tac > TAC_LIMIT ? { warning: `Сума фарб у шаблоні до ${tac}% (> ${TAC_LIMIT}%)` } : {}) };
    },
  };
}
