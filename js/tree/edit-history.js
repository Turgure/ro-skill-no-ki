// Level and JobLv arrays are replaced on edits, so past plans can share them safely.
export function createEditHistory() {
  const past = [];
  const future = [];

  function move(from, to, current) {
    if (!from.length) return null;
    to.push(current);
    return from.pop();
  }

  return {
    record(current) {
      past.push(current);
      future.length = 0;
    },
    undo: current => move(past, future, current),
    redo: current => move(future, past, current),
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
  };
}
