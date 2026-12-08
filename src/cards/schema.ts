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
