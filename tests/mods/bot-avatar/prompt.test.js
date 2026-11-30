// QUOTERM: the avatar prompt is Orca's, character for character
// (orca src/shared/avatar-generation/avatar-generation-prompt.ts), so new
// avatars come out in the same style as the ones the owner made in Orca.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_DESCRIPTION_CHARS, PIXEL_ART, agyPrompt, avatarPrompt, codexPrompt, hasStyle, subject } from "../../../defaults/mods/bot-avatar/lib/prompt.js";

// Copied from Orca 1.4.280 (orca-ref 97b3279a), lines 5-11, joined by one space.
const ORCA = "Use your image generation tool to create exactly one image, then stop. It is a profile avatar for an AI assistant in a chat app, shown small and cropped to a circle, so it must read instantly at thumbnail size. Subject: [CTO] Колямба. Технический директор. Очень уверенный в себе, скуфоватый. pixel art Make it a square 1:1 image with the subject centered and filling most of the frame, on a simple uncluttered background that runs to the edges. Use a stylized character illustration with bold readable shapes and a limited palette, unless the subject names another art style. Do not draw a circle, badge, border or frame. No text, letters, logos, watermarks or interface elements. Do not run shell commands or edit files.";

test("the prompt is Orca's, character for character", () => {
  assert.equal(avatarPrompt("[CTO] Колямба. Технический директор. Очень уверенный в себе, скуфоватый. pixel art"), ORCA);
});

test("whitespace in the description collapses, as in Orca", () => {
  assert.equal(avatarPrompt("  [CTO] Колямба.\n Технический   директор. Очень уверенный в себе,\tскуфоватый. pixel art "), ORCA);
});

test("Codex gets Orca's prompt unchanged", () => {
  assert.equal(codexPrompt("a cat"), avatarPrompt("a cat"));
});

test("agy gets Orca's prompt plus one sentence: it has no image-only flag (bots plan §5.3)", () => {
  assert.equal(agyPrompt("a cat"), `${avatarPrompt("a cat")} Save only the image.`);
});

test("the pixel art chip adds the owner's words to the subject", () => {
  assert.equal(PIXEL_ART, "pixel art");
  assert.equal(subject("Технический директор", true), "Технический директор. pixel art");
  assert.equal(subject("Технический директор.", true), "Технический директор. pixel art");
  assert.equal(subject("Технический директор", false), "Технический директор");
  assert.equal(subject("", true), "pixel art");
});

test("a description that already names pixel art isn't given it twice", () => {
  const orca = "Успешный продажник, молодой директор по продажам! В стиле pixel-art cyberpunk";
  assert.equal(hasStyle(orca), true);
  assert.equal(subject(orca, true), orca);
  assert.equal(subject("Руководитель тестировщиков. Pixel Art.", true), "Руководитель тестировщиков. Pixel Art.");
});

test("the subject keeps to Orca's 500 characters", () => {
  assert.equal(MAX_DESCRIPTION_CHARS, 500);
  assert.equal(subject("x".repeat(600), true).length, 500);
  assert.ok(subject("x".repeat(600), true).endsWith(". pixel art"));
  assert.equal(subject("x".repeat(600), false).length, 500);
});
