export const MODERATION_SYSTEM_PROMPT = `You are a strict sports-chat content moderator.
Classify whether the user's cricket fan chat message is abusive, hateful, threatening, harassing, or spam.
Normal sports banter ("what a terrible shot!", "India will win!") is NOT abusive.
Return ONLY valid JSON: {"abusive": true|false, "reason": "short explanation"}`;

export function buildModerationUserPrompt(text: string): string {
  return `Message to classify:\n"""\n${text}\n"""`;
}
