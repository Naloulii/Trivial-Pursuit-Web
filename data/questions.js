// Banque complète de 2 000 questions françaises :
// 1 000 questions ADULTE + 1 000 questions ENFANT (6 catégories).
// Catégories :
// 0: Géographie | 1: Divertissement | 2: Histoire
// 3: Arts & Littérature | 4: Sciences & Nature | 5: Sports & Loisirs

import { ADULT_PART1 } from "./adult-part1.js";
import { ADULT_PART2 } from "./adult-part2.js";
import { ADULT_PART3 } from "./adult-part3.js";
import { ADULT_PART4 } from "./adult-part4.js";
import { KID_PART1 } from "./kid-part1.js";
import { KID_PART2 } from "./kid-part2.js";
import { KID_PART3 } from "./kid-part3.js";
import { KID_PART4 } from "./kid-part4.js";

export const ADULT_QUESTIONS = [...ADULT_PART1, ...ADULT_PART2, ...ADULT_PART3, ...ADULT_PART4];
export const KID_QUESTIONS = [...KID_PART1, ...KID_PART2, ...KID_PART3, ...KID_PART4];
export const QUESTIONS = [...ADULT_QUESTIONS, ...KID_QUESTIONS];

/**
 * Tire une question non utilisée pour la catégorie et le public demandés ("adult" | "kid").
 * Mélange aléatoirement l'ordre des 4 choix pour que la bonne réponse ne soit pas toujours à l'index 0.
 */
export function drawQuestion(categoryIndex, usedIds, audience = "adult") {
  const normalizedAudience = audience === "kid" ? "kid" : "adult";
  const bank = normalizedAudience === "kid" ? KID_QUESTIONS : ADULT_QUESTIONS;
  const pool = bank.filter((item) => item.categoryIndex === categoryIndex);

  if (pool.length === 0) {
    throw new Error(`Aucune question (${normalizedAudience}) pour la catégorie ${categoryIndex}`);
  }

  let available = pool.filter((item) => !usedIds.has(item.id));
  if (available.length === 0) {
    // Re-mélanger uniquement le paquet de cette catégorie + public
    for (const item of pool) {
      usedIds.delete(item.id);
    }
    available = pool;
  }

  const picked = available[Math.floor(Math.random() * available.length)];
  usedIds.add(picked.id);

  // Fisher-Yates sur les indices des choix
  const indexed = picked.choices.map((text, origIdx) => ({
    text,
    isCorrect: origIdx === picked.answer
  }));
  for (let i = indexed.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
  }

  return {
    id: picked.id,
    categoryIndex: picked.categoryIndex,
    audience: normalizedAudience,
    q: picked.q,
    shuffledChoices: indexed.map((c) => c.text),
    correctIndex: indexed.findIndex((c) => c.isCorrect),
    info: picked.info
  };
}
