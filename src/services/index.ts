import { prisma } from '../db/prisma';
import { salesDrive } from '../salesdrive/fromEnv';
import { createDocumentService } from './documents';

/** SalesDrive client is created on first use (getter), so actions that don't need it never require its env. */
export const documentService = () => createDocumentService({ prisma, get sd() { return salesDrive(); } });
import { createLabelService } from './labels';

export const labelService = () => createLabelService(prisma);
import { createCardService } from './cards';

export const cardService = () => createCardService(prisma);
import { createCardStockService } from './cardStock';

export const cardStockService = () => createCardStockService(prisma);
import { createCardTemplateService } from './cardTemplates';

export const cardTemplateService = () => createCardTemplateService(prisma);
