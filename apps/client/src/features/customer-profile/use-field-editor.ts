"use client";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { createFieldEditor, type FieldMutation } from "./autosave";

/** Mount with a key equal to account/store identity. No editor may cross a resource switch. */
export function useFieldEditor<T extends object>(read: () => Promise<T>, write: (input: FieldMutation<T>, baseline: T) => Promise<T>, refreshVersion = 0) {
  const editor = useMemo(() => createFieldEditor(read, write), [read, write]);
  const state = useSyncExternalStore(editor.subscribe, editor.snapshot, editor.snapshot);
  const lifecycle = useRef({ editor, token: 0 });
  useEffect(() => {
    // StrictMode cleanup/setup shares the same resource editor; defer final disposal.
    const marker = { editor, token: lifecycle.current.token + 1 };
    lifecycle.current = marker;
    return () => { queueMicrotask(() => { if (lifecycle.current === marker || lifecycle.current.editor !== editor) editor.dispose(); }); };
  }, [editor]);
  useEffect(() => { void editor.load(); }, [editor, refreshVersion]);
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => { if (editor.hasPending()) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [editor]);
  return { editor, state };
}
