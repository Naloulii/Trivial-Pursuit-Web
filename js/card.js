import { getContrastTextColor } from "../shared/board.js";

const LETTERS = ["A", "B", "C", "D"];
const RING_CIRCUMFERENCE = 2 * Math.PI * 16; // r = 16 -> ~100.53

export function createCardController({
  onSubmitAnswer,
  onOralReveal,
  onOralResolve,
  onCardFlip,
  onUrgentTick
}) {
  const modal = document.getElementById("card-modal");
  const cardEl = document.getElementById("trivia-card");
  const frontEl = document.getElementById("card-front");
  const foilEl = document.getElementById("card-foil");
  const headerEl = document.getElementById("card-header");
  const catNameEl = document.getElementById("card-cat-name");
  const badgeEl = document.getElementById("card-special-badge");
  const audBadgeEl = document.getElementById("card-aud-badge");
  const playerChipEl = document.getElementById("card-player-chip");
  const ringTimerWrap = document.getElementById("card-ring-timer");
  const ringFg = document.getElementById("card-rt-fg");
  const ringText = document.getElementById("card-rt-text");
  const questionEl = document.getElementById("card-question");
  const choicesEl = document.getElementById("card-choices");
  const oralEl = document.getElementById("card-oral");
  const oralAnswerBox = document.getElementById("oral-answer-box");
  const oralAnswerText = document.getElementById("oral-answer-text");
  const btnOralReveal = document.getElementById("btn-oral-reveal");
  const oralValidateRow = document.getElementById("oral-validate-row");
  const feedbackEl = document.getElementById("card-feedback");
  const feedbackHeadline = document.getElementById("feedback-headline");
  const feedbackInfo = document.getElementById("feedback-info");

  let activeCardId = null;
  let timerInterval = null;
  let hasSubmitted = false;
  let lastTickSec = null;

  ringFg.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;

  btnOralReveal.addEventListener("click", () => onOralReveal?.());
  document.getElementById("btn-oral-right").addEventListener("click", () => onOralResolve?.(true));
  document.getElementById("btn-oral-wrong").addEventListener("click", () => onOralResolve?.(false));

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  // #18: Circular SVG countdown timer
  function startTimer(deadline, durationSeconds) {
    stopTimer();
    if (!deadline || !durationSeconds) {
      ringTimerWrap.classList.add("hidden");
      return;
    }
    ringTimerWrap.classList.remove("hidden");
    const totalMs = durationSeconds * 1000;

    const tick = () => {
      const remaining = Math.max(0, deadline - Date.now());
      const frac = Math.max(0, Math.min(1, remaining / totalMs));
      ringFg.style.strokeDashoffset = `${RING_CIRCUMFERENCE * (1 - frac)}`;
      const secs = Math.ceil(remaining / 1000);
      ringText.textContent = String(secs);
      ringTimerWrap.classList.toggle("urgent", secs <= 5 && secs > 0);
      if (secs <= 5 && secs > 0 && secs !== lastTickSec) {
        lastTickSec = secs;
        onUrgentTick?.(secs);
      }
      if (remaining <= 0) stopTimer();
    };
    tick();
    timerInterval = setInterval(tick, 100);
  }

  function hide() {
    stopTimer();
    activeCardId = null;
    hasSubmitted = false;
    cardEl.classList.remove("flipped");
    frontEl.classList.remove("shake", "glow-ok");
    modal.classList.remove("open");
  }

  function showCard(card, { categories, activePlayerName, canAnswer, isHost }) {
    if (!card) {
      hide();
      return;
    }

    const cat = categories[card.categoryIndex] || { name: "Catégorie", color: "#2563eb" };
    const fg = getContrastTextColor(cat.color);
    const isNewCard = activeCardId !== card.id;

    headerEl.style.background = cat.color;
    headerEl.style.color = fg;
    catNameEl.textContent = cat.name;
    playerChipEl.textContent = activePlayerName || "";
    playerChipEl.style.color = fg === "#0f172a" ? "#0f172a" : "#ffffff";
    playerChipEl.style.background = fg === "#0f172a" ? "rgba(15, 23, 42, 0.14)" : "rgba(0, 0, 0, 0.28)";

    const isKid = card.audience === "kid";
    audBadgeEl.textContent = isKid ? "Enfant" : "Adulte";
    audBadgeEl.className = `aud-badge ${isKid ? "kid" : "adult"}`;

    // #16: Holographic foil sheen on HQ Camembert & Finale cards
    foilEl.classList.toggle("active", Boolean(card.isHQ || card.isFinal));

    if (card.isFinal) {
      badgeEl.textContent = "🏆 FINALE";
      badgeEl.classList.remove("hidden");
    } else if (card.isHQ) {
      badgeEl.textContent = "★ CAMEMBERT";
      badgeEl.classList.remove("hidden");
    } else if (card.isCenter) {
      badgeEl.textContent = "CENTRE";
      badgeEl.classList.remove("hidden");
    } else {
      badgeEl.classList.add("hidden");
    }

    questionEl.textContent = card.q;

    if (isNewCard) {
      activeCardId = card.id;
      hasSubmitted = false;
      lastTickSec = null;
      frontEl.classList.remove("shake", "glow-ok");
      feedbackEl.classList.add("hidden");
      feedbackEl.classList.remove("ok", "ko");
      onCardFlip?.();

      modal.classList.add("open");
      cardEl.classList.remove("flipped");
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          cardEl.classList.add("flipped");
        });
      });
    } else {
      modal.classList.add("open");
      cardEl.classList.add("flipped");
    }

    if (card.answerMode === "oral") {
      stopTimer();
      ringTimerWrap.classList.add("hidden");
      choicesEl.classList.add("hidden");
      oralEl.classList.remove("hidden");

      if (card.revealed) {
        oralAnswerText.textContent = card.choices && card.correctIndex !== null ? card.choices[card.correctIndex] : "";
        oralAnswerBox.classList.remove("hidden");
        btnOralReveal.classList.add("hidden");
        oralValidateRow.classList.toggle("hidden", !(canAnswer || isHost));
      } else {
        oralAnswerBox.classList.add("hidden");
        btnOralReveal.classList.toggle("hidden", !(canAnswer || isHost));
        oralValidateRow.classList.add("hidden");
      }
      return;
    }

    oralEl.classList.add("hidden");
    choicesEl.classList.remove("hidden");

    if (!card.revealed) startTimer(card.deadline, card.durationSeconds);
    else {
      stopTimer();
      ringTimerWrap.classList.add("hidden");
    }

    choicesEl.innerHTML = "";
    (card.choices || []).forEach((text, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-btn";
      btn.disabled = !canAnswer || card.revealed || hasSubmitted;

      if (card.revealed) {
        if (idx === card.correctIndex) btn.classList.add("correct");
        else if (idx === card.chosenIndex && idx !== card.correctIndex) btn.classList.add("wrong");
      }

      const letter = document.createElement("span");
      letter.className = "choice-letter";
      letter.textContent = LETTERS[idx] || String(idx + 1);
      const label = document.createElement("span");
      label.textContent = text;
      btn.appendChild(letter);
      btn.appendChild(label);

      btn.addEventListener("click", () => {
        if (hasSubmitted || !canAnswer || card.revealed) return;
        hasSubmitted = true;
        choicesEl.querySelectorAll("button").forEach((b) => (b.disabled = true));
        onSubmitAnswer?.(idx);
      });

      choicesEl.appendChild(btn);
    });
  }

  // #20: Shake on wrong / green glow on right
  function showResult(result) {
    stopTimer();
    ringTimerWrap.classList.add("hidden");
    frontEl.classList.remove("shake", "glow-ok");
    void frontEl.offsetWidth;
    frontEl.classList.add(result.correct ? "glow-ok" : "shake");

    feedbackEl.classList.remove("hidden", "ok", "ko");
    feedbackEl.classList.add(result.correct ? "ok" : "ko");

    if (result.correct) {
      feedbackHeadline.textContent = result.victory
        ? `🏆 ${result.playerName} remporte la victoire !`
        : result.gainedWedge
          ? `★ Bravo ${result.playerName} ! Camembert gagné + rejouer !`
          : `✓ Bonne réponse de ${result.playerName} !`;
    } else if (result.timedOut) {
      feedbackHeadline.textContent = `⏱ Temps écoulé ! Tour suivant.`;
    } else {
      feedbackHeadline.textContent = `✕ Mauvaise réponse de ${result.playerName}.`;
    }

    feedbackInfo.textContent = result.info || "";
  }

  return { showCard, showResult, hide };
}
