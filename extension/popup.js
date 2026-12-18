import { describeProgress, describeReview, describeWaiting, send } from "./messages.js";

const $ = (id) => document.getElementById(id);

// Ne touche à la page que si le texte change : les lecteurs d'écran le relisent
function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

let shown;

// Une ligne par phrase, remplacées seulement si elles changent
function setLines(element, lines) {
  if (element.textContent === lines.join("")) return;
  element.replaceChildren(
    ...lines.map((line) => {
      const paragraph = document.createElement("p");
      paragraph.textContent = line;
      return paragraph;
    }),
  );
}

function show({ state, review, progress }) {
  shown = { state, review, progress };
  const { started, ready, paused, waiting, error } = state;

  let phase = "Arrêté. Les images ne sont pas analysées.";
  if (started) phase = !ready ? "Démarrage…" : paused ? "En pause. Les nouvelles images sont ignorées." : "En marche.";
  setText($("phase"), phase);
  setText($("waiting"), describeWaiting(waiting));
  setText($("review"), describeReview(review));
  setLines($("progress"), describeProgress(progress));
  setText($("error"), error ?? "");
  $("error").hidden = !error;

  setText($("power"), started ? "Arrêter" : "Démarrer");
  $("power").classList.toggle("primary", !started);
  setText($("pause"), paused ? "Reprendre" : "Pause");
  $("pause").hidden = !started || !ready;

  const count = review.scam + review.doubt + review.legit + (review.random ?? 0);
  setText($("open"), count === 0 ? "Revoir" : `Revoir (${count})`);
  $("open").hidden = count === 0;
}

async function run(type) {
  try {
    await send(type);
  } catch (error) {
    show({ ...shown, state: { ...shown.state, error: error.message } });
  }
}

$("power").addEventListener("click", () => run(shown.state.started ? "stop" : "start"));
$("pause").addEventListener("click", () => run(shown.state.paused ? "resume" : "pause"));
$("open").addEventListener("click", async (event) => {
  event.preventDefault();
  await chrome.tabs.create({ url: chrome.runtime.getURL("review.html") });
  window.close();
});

show(await send("status"));
chrome.storage.onChanged.addListener(({ state, review, progress }) =>
  show({
    state: state?.newValue ?? shown.state,
    review: review?.newValue ?? shown.review,
    progress: progress?.newValue ?? shown.progress,
  }),
);
