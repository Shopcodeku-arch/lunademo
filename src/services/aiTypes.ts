/** Tipe pesan yang dikirim ke server AI (format OpenAI). */
export type ContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

export interface AiMessage {
  id: string;
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}
