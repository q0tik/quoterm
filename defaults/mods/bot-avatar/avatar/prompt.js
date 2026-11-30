// QUOTERM: what an image agent is asked for a bot's avatar. Pure.
//
// The prompt is Orca's, word for word (MIT, see THIRD_PARTY_NOTICES.md):
// src/shared/avatar-generation/avatar-generation-prompt.ts. One line, with the
// person's description as the subject inside fixed instructions, so avatars
// made here match the ones made in Orca from the same description.

/** Orca keeps a description to 500 characters (avatar-generation-contract.ts). */
export const MAX_DESCRIPTION_CHARS = 500;

/** The style chip, on by default: every avatar the owner made in Orca says it. */
export const PIXEL_ART = "pixel art";
const STYLE = /pixel[\s-]?art/i;

/** Orca's prompt, unchanged. */
export function avatarPrompt(description) {
  const subject = String(description ?? "").replace(/\s+/g, " ").trim();
  return [
    "Use your image generation tool to create exactly one image, then stop.",
    "It is a profile avatar for an AI assistant in a chat app, shown small and cropped to a circle, so it must read instantly at thumbnail size.",
    `Subject: ${subject}`,
    "Make it a square 1:1 image with the subject centered and filling most of the frame, on a simple uncluttered background that runs to the edges.",
    "Use a stylized character illustration with bold readable shapes and a limited palette, unless the subject names another art style.",
    "Do not draw a circle, badge, border or frame. No text, letters, logos, watermarks or interface elements.",
    "Do not run shell commands or edit files.",
  ].join(" ");
}

/** Codex: as Orca runs it. */
export const codexPrompt = (description) => avatarPrompt(description);

/** agy has no flag that leaves it only the image tool: one more sentence (bots plan §5.3). */
export const agyPrompt = (description) => `${avatarPrompt(description)} Save only the image.`;

/** Whether the description already names the pixel art style. */
export const hasStyle = (text) => STYLE.test(String(text ?? ""));

/** The subject: the description, plus "pixel art" while the chip is on, within Orca's limit. */
export function subject(text, pixelArt) {
  const own = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!pixelArt || hasStyle(own)) return own.slice(0, MAX_DESCRIPTION_CHARS);
  const tail = own ? `. ${PIXEL_ART}` : PIXEL_ART;
  const room = MAX_DESCRIPTION_CHARS - tail.length;
  return `${own.slice(0, room).replace(/[\s.]+$/, "")}${tail}`;
}
