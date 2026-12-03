import { getModelDef } from '../models';

/**
 * Nama yang tampil di gelembung jawaban.
 * Mengenali label alat (TikTok, Vision) dan nilai lama ('Luna', 'Luna Pro', 'standard', 'pro') yang tersimpan di obrolan lama.
 */
export function getModelLabel(model?: string): string {
  if (model && /tiktok/i.test(model)) return 'Luna TikTok';
  if (model && /vision/i.test(model)) return 'Luna Vision';
  return getModelDef(model).name;
}
