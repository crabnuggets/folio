import type { S } from './api';

/** The ten Binder tab colours in palette order. A section takes the colour at its position on the sheet. */
export const toneNames = ['Mint', 'Sky', 'Lilac', 'Butter', 'Peach', 'Pink', 'Aqua', 'Lime', 'Sand', 'Slate'] as const;

export function sectionTone(sheet: S['MonthlySheet'], sectionId: string): number {
  const index = sheet.sections.findIndex(section => section.id === sectionId);
  return Math.max(index, 0) % toneNames.length;
}

export const nextTone = (sheet: S['MonthlySheet']) => sheet.sections.length % toneNames.length;
