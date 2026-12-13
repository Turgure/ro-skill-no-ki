export function feedbackFormId(environment) {
  return environment === "production" ? "aOB6Pv" : "vXNyOg";
}

export function setupFeedback() {
  const formId = feedbackFormId(document.documentElement.dataset.environment);
  const feedbackLink = document.querySelector("#feedback-entry");
  const feedbackDialog = document.querySelector("#feedback-dialog");
  const feedbackFold = document.querySelector("#feedback-fold");
  feedbackLink.href = `https://tally.so/r/${formId}`;
  feedbackDialog.querySelector("a").href = feedbackLink.href;
  feedbackLink.hidden = false;

  function setFeedbackFolded(folded) {
    feedbackDialog.toggleAttribute("data-folded", folded);
    feedbackFold.setAttribute("aria-expanded", String(!folded));
    feedbackFold.textContent = folded ? "お問い合わせを再開" : "折りたたむ";
  }
  feedbackFold.addEventListener("click", () => {
    setFeedbackFolded(!feedbackDialog.hasAttribute("data-folded"));
  });
  feedbackLink.addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !feedbackDialog.show) return;
    event.preventDefault();
    setFeedbackFolded(false);
    if (feedbackDialog.open) {
      feedbackDialog.querySelector("[autofocus]").focus();
      return;
    }
    feedbackDialog.show();
    const frame = feedbackDialog.querySelector("iframe");
    if (!frame.hasAttribute("src")) frame.src = `https://tally.so/embed/${formId}?alignLeft=1`;
  });
}
