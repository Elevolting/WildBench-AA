// Holding Enter on “继续编辑” can carry auto-repeat to the newly focused
// use-case input, where the browser would implicitly submit the form.
export function blockRepeatedUseCaseEnter(key: Pick<KeyboardEvent, "key" | "repeat" | "isComposing" | "keyCode">) {
  return key.key === "Enter" && key.repeat && !key.isComposing && key.keyCode !== 229;
}

type UseCaseKey = Pick<KeyboardEvent, "key" | "code" | "repeat" | "isComposing" | "keyCode">;

function isEnter(key: UseCaseKey) {
  return key.key === "Enter" || key.code === "Enter" || key.code === "NumpadEnter";
}

// Keep the IME's key default intact. Chromium can also generate a default
// button click and submit before keyup, even if compositionend already fired.
export function createUseCaseEnterGuard<T>() {
  let composing: T | null = null;
  let confirming: T | null = null;
  return {
    start(input: T) { composing = input; },
    end() { composing = null; },
    down(input: T, key: UseCaseKey) {
      const ime = composing === input || key.isComposing || key.keyCode === 229;
      confirming = isEnter(key) && ime ? input : null;
      return !ime && blockRepeatedUseCaseEnter(key);
    },
    up(key: UseCaseKey) { if (isEnter(key)) confirming = null; },
    blur() { composing = confirming = null; },
    pointer() { confirming = null; },
    blocksSave(active: T | null) { return confirming !== null && confirming === active; },
  };
}
