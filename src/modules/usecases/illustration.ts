import { z } from 'zod';
import { LocalizableSchema } from '../project/model.ts';

const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const paint = z.union([color, z.literal('none')]);
const coord = z.number().finite().min(-1000).max(1000);
const size = z.number().finite().positive().max(1000);
const stroke = { stroke: paint.optional(), strokeWidth: z.number().finite().min(0).max(40).optional() };

export const IllustrationShapeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('rect'), x: coord, y: coord, width: size, height: size, rx: z.number().finite().min(0).max(500).optional(), fill: paint, ...stroke }),
  z.object({ type: z.literal('circle'), cx: coord, cy: coord, r: size, fill: paint, ...stroke }),
  z.object({ type: z.literal('ellipse'), cx: coord, cy: coord, rx: size, ry: size, fill: paint, ...stroke }),
  z.object({ type: z.literal('line'), x1: coord, y1: coord, x2: coord, y2: coord, stroke: color, strokeWidth: size }),
  z.object({ type: z.literal('path'), d: z.string().min(1).max(1200).regex(/^[MmLlHhVvCcSsQqTtAaZz0-9.,+\-\s]+$/), fill: paint, ...stroke }),
  z.object({ type: z.literal('text'), x: coord, y: coord, text: z.string().trim().min(1).max(50), fill: color, fontSize: z.number().finite().min(8).max(48) }),
]);

export const UseCaseIllustrationSchema = z.object({
  alt: LocalizableSchema.refine((value) => typeof value === 'string' ? !!value.trim() : !!value.ja.trim() && !!value.en.trim()),
  background: color,
  shapes: z.array(IllustrationShapeSchema).min(4).max(50),
});

export const UseCasePresentationSchema = z.object({
  executiveSummary: LocalizableSchema,
  narrative: LocalizableSchema,
  illustration: UseCaseIllustrationSchema,
  processStages: z.array(z.object({ id: z.string(), name: LocalizableSchema })).max(40),
  inputEntityIds: z.array(z.string().min(1)).max(80).optional(),
  /** The listed use case this draft was written from (all-list generation); confirming it replaces that use case. */
  basedOnId: z.string().min(1).optional(),
});

export type UseCaseIllustration = z.infer<typeof UseCaseIllustrationSchema>;
export type UseCasePresentation = z.infer<typeof UseCasePresentationSchema>;
