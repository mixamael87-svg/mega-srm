import { z } from 'zod';

export const CardBody = z.object({
  sku: z.string().nullish(),
  title: z.string().optional(),
  age: z.string().optional(),
  text: z.string().optional(),
  barcode: z.string().nullish(),
  showMark: z.boolean().optional(),
  comment: z.string().optional(),
});
export const CardImportBody = z.array(CardBody).max(2000);

const Kind = z.enum(['IN', 'OUT', 'ADJUST']);
export const MoveBody = z.object({
  kind: Kind,
  qty: z.number().optional(),
  fact: z.number().optional(),
  date: z.string().optional(),
  comment: z.string().max(500).optional(),
});
export const InventoryBody = z.object({
  rows: z.array(z.object({ cardId: z.number().int().positive(), fact: z.number().nullable() })).max(2000),
  comment: z.string().max(500).optional(),
});
export const MoveKindParam = Kind.optional();
