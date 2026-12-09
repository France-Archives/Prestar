// Shared modal stack store so nested modals know their depth, topmost state, and z-index.

type Listener = () => void;

let stack: string[] = [];
const listeners = new Set<Listener>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

export function registerModal(id: string): () => void {
  if (!stack.includes(id)) {
    stack = [...stack, id];
    emit();
  }
  return () => {
    if (stack.includes(id)) {
      stack = stack.filter((entry) => entry !== id);
      emit();
    }
  };
}

export function subscribeModalStack(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getModalStack(): readonly string[] {
  return stack;
}

export const MODAL_BASE_Z_INDEX = 1000;
export const MODAL_Z_STEP = 10;
