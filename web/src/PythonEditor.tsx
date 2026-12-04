import { useEffect, useRef } from "react";
import * as monaco from "monaco-editor/esm/vs/editor/editor.api";
import "monaco-editor/esm/vs/basic-languages/python/python.contribution";
import worker from "monaco-editor/esm/vs/editor/editor.worker?worker";
self.MonacoEnvironment = { getWorker: () => new worker() };
export default function PythonEditor({
  value,
  onChange,
}: {
  value: string;
  onChange: (s: string) => void;
}) {
  const node = useRef<HTMLDivElement>(null),
    changed = useRef(onChange),
    initial = useRef(value);
  changed.current = onChange;
  useEffect(() => {
    if (!node.current) return;
    const editor = monaco.editor.create(node.current, {
      value: initial.current,
      language: "python",
      theme: "vs-dark",
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 14,
      lineHeight: 24,
      padding: { top: 14 },
      scrollBeyondLastLine: false,
      tabSize: 4,
      insertSpaces: true,
      ariaLabel: "Python 풀이 코드",
      fixedOverflowWidgets: true,
      wordWrap: "on",
      folding: false,
      overviewRulerLanes: 0,
    });
    const sub = editor.onDidChangeModelContent(() =>
      changed.current(editor.getValue()),
    );
    return () => {
      sub.dispose();
      const model = editor.getModel();
      editor.dispose();
      model?.dispose();
    };
  }, []);
  return <div className="monaco-host" ref={node} />;
}
