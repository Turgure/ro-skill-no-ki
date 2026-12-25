// Keep native panning and pinch zoom. A cancelled gesture must not become a level change.
export function setupTouch(card, onHold) {
  let pointer, origin, timer, blocked = false;
  let lastTouch = 0;
  function cancel() {
    clearTimeout(timer);
    blocked = true;
    pointer = undefined;
  }
  card.addEventListener("pointerdown", event => {
    cancel();
    if (event.pointerType === "mouse") {
      lastTouch = 0;
      blocked = false;
      return;
    }
    lastTouch = Date.now();
    if (!event.isPrimary) return;
    blocked = false;
    pointer = event.pointerId;
    origin = [event.clientX, event.clientY];
    // Consume the click generated on release after a sustained touch.
    timer = setTimeout(() => {
      cancel();
      onHold?.(event.target);
    }, 500);
  });
  card.addEventListener("pointermove", event => {
    if (pointer !== undefined && event.pointerId === pointer &&
      Math.hypot(event.clientX - origin[0], event.clientY - origin[1]) >= 8) cancel();
  });
  card.addEventListener("pointercancel", cancel);
  card.addEventListener("pointerup", event => {
    if (pointer !== event.pointerId) return;
    clearTimeout(timer);
    pointer = undefined;
  });
  card.addEventListener("click", event => {
    if (blocked && event.detail !== 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
  card.addEventListener("contextmenu", event => {
    if (event.pointerType === "touch" || event.pointerType === "pen" ||
        event.sourceCapabilities?.firesTouchEvents || Date.now() - lastTouch < 1500) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
}
