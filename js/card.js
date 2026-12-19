import { getContrastTextColor } from "../shared/board.js";

const LETTERS = ["A", "B", "C", "D"];

export function createCardController({
  onSubmitAnswer,
  onOralReveal,
  onOralResolve
}) {
  const modal = document.getElementById("card-modal");
  const cardEl = document.getElementById("trivia-card");
  const headerEl = document.getElementById("card-header");
  const catNameEl = document.getElementById("card-cat-name");
  const badgeEl = document.getElementById("card-special-badge");
  const playerChipEl = document.getElementById("card-player-chip");
  const timerWrap = document.getElementById("card-timer-wrap");
  const timerBar = document.getElementById("card-timer-bar");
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

  btnOralReveal.addEventListener("click", () => {
    if (typeof onOralReveal === "function") onOralReveal();
  });
  document.getElementById("btn-oral-right").addEventListener("click", () => {
    if (typeof onOralResolve === "function") onOralResolve(true);
  });
  document.getElementById("btn-oral-wrong").addEventListener("click", () => {
    if (typeof onOralResolve === "function") onOralResolve(false);
  });

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function startTimer(deadline, durationSeconds) {
    stopTimer();
    if (!deadline || !durationSeconds) {
      timerWrap.classList.add("hidden");
      return;
    }
    timerWrap.classList.remove("hidden");
    const totalMs = durationSeconds * 1000;

    const tick = () => {
      const remaining = Math.max(0, deadline - Date.now());
      const pct = Math.max(0, Math.min(100, (remaining / totalMs) * 100));
      timerBar.style.width = `${pct.toFixed(1)}%`;
      if (remaining <= 0) {
        stopTimer();
      }
    };
    tick();
    timerInterval = setInterval(tick, 100);
  }

  function hide() {
    stopTimer();
    activeCardId = null;
    hasSubmitted = false;
    cardEl.classList.remove("flipped");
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

    if (card.isFinal) {
      badgeEl.textContent = "🏆 QUESTION FINALE";
      badgeEl.classList.remove("hidden");
    } else if (card.isHQ) {
      badgeEl.textContent = "★ CASE CAMEMBERT";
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
      feedbackEl.classList.add("hidden");
      feedbackEl.classList.remove("ok", "ko");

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
      timerWrap.classList.add("hidden");
      choicesEl.classList.add("hidden");
      oralEl.classList.remove("hidden");

      if (card.revealed) {
        const answerText = card.choices && card.correctIndex !== null
          ? card.choices[card.correctIndex]
          : "";
        oralAnswerText.textContent = answerText;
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

    // QCM mode
    oralEl.classList.add("hidden");
    choicesEl.classList.remove("hidden");

    if (!card.revealed) {
      startTimer(card.deadline, card.durationSeconds);
    } else {
      stopTimer();
      timerWrap.classList.add("hidden");
    }

    choicesEl.innerHTML = "";
    (card.choices || []).forEach((text, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-btn";
      btn.disabled = !canAnswer || card.revealed || hasSubmitted;

      if (card.revealed) {
        if (idx === card.correctIndex) {
          btn.classList.add("correct");
        } else if (idx === card.chosenIndex && idx !== card.correctIndex) {
          btn.classList.add("wrong");
        }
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
        // Optimistically lock buttons
        choicesEl.querySelectorAll("button").forEach((b) => (b.disabled = true));
        if (typeof onSubmitAnswer === "function") onSubmitAnswer(idx);
      });

      choicesEl.appendChild(btn);
    });
  }

  function showResult(result) {
    stopTimer();
    timerWrap.classList.add("hidden");
    feedbackEl.classList.remove("hidden", "ok", "ko");
    feedbackEl.classList.add(result.correct ? "ok" : "ko");

    if (result.correct) {
      if (result.victory) {
        feedbackHeadline.textContent = `🏆 ${result.playerName} remporte la victoire !`;
      } else if (result.gainedWedge) {
        feedbackHeadline.textContent = `★ Bravo ${result.playerName} ! Camembert gagné + rejouer !`;
      } else {
        feedbackHeadline.textContent = `✓ Bonne réponse de ${result.playerName} !`;
      }
    } else if (result.timedOut) {
      feedbackHeadline.textContent = `⏱ Temps écoulé ! Tour suivant.`;
    } else {
      feedbackHeadline.textContent = `✕ Mauvaise réponse de ${result.playerName}.`;
    }

    feedbackInfo.textContent = result.info || "";
  }

  return {
    showCard,
    showResult,
    hide
  };
}
