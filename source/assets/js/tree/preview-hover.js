// The inspector and the level preview share one mouse. Keep the current
// popup reachable even when the path to it crosses other triggers.
const grace = 350;

function distance(rect, { clientX: x, clientY: y }) {
  return Math.hypot(Math.max(rect.left - x, 0, x - rect.right),
    Math.max(rect.top - y, 0, y - rect.bottom));
}

export function createPreviewHover() {
  let active, pending, timer, route;

  function stop() {
    clearTimeout(timer);
    pending = route = null;
  }

  function finish() {
    const next = pending;
    stop();
    if (active && active !== next?.owner) active.close();
    if (next) {
      active = next.owner;
      next.show();
    }
  }

  function schedule(delay) {
    clearTimeout(timer);
    timer = setTimeout(finish, delay);
  }

  window.addEventListener("pointermove", event => {
    if (!route || event.pointerType !== "mouse") return;
    const remaining = distance(route.rect, event);
    if (remaining < route.remaining) {
      route.remaining = remaining;
      schedule(grace);
    }
  }, { passive: true });

  function bind(panel, close) {
    const owner = { panel, close };
    function queue(show, delay) {
      pending = { owner, show };
      schedule(route ? grace : delay);
    }

    function leave(event) {
      if (event.pointerType && event.pointerType !== "mouse") return;
      pending = null;
      if (!active || active.panel.hidden) return finish();
      if (!route) {
        const rect = active.panel.getBoundingClientRect();
        route = { rect, remaining: distance(rect, event) };
      }
      schedule(grace);
    }

    function cancel() {
      if (active === owner) {
        active = null;
        stop();
      } else if (pending?.owner === owner) {
        pending = null;
        if (!active) stop();
      }
    }

    panel.addEventListener("pointerenter", () => {
      if (active === owner) stop();
    });
    panel.addEventListener("pointerleave", event => {
      if (active === owner) leave(event);
    });
    return { queue, leave, cancel };
  }

  window.addEventListener("blur", () => {
    stop();
    active?.close();
  });
  return { bind };
}
