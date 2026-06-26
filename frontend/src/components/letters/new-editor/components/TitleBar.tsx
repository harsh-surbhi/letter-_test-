import { useEditorStore } from '../store';

interface Props {
  onSave: () => void;
  onPrint: () => void;
  onOpenDocs: () => void;
  onFileAction: (action: string) => void;
}

export default function TitleBar({ onSave, onPrint, onOpenDocs }: Props) {
  const { saveStatus, toggleTheme } = useEditorStore();

  const statusText: Record<typeof saveStatus, string> = {
    saved: 'All changes saved',
    saving: 'Saving…',
    dirty: 'Unsaved changes',
    error: 'Save failed'
  };

  return (
    <header className="titlebar">
      <div className="titlebar-left">
        <span className={`save-status status-${saveStatus}`}>{statusText[saveStatus]}</span>
      </div>
      <div className="titlebar-center">
        <button className="qa-btn" onClick={onSave} title="Save (Ctrl+S)">💾</button>
        <button className="qa-btn" onClick={onPrint} title="Print / PDF (Ctrl+P)">🖨</button>
      </div>
      <div className="titlebar-right">
        <button className="icon-btn" onClick={onOpenDocs} title="My Documents">📁</button>
        <button className="icon-btn" onClick={toggleTheme} title="Toggle theme">🌓</button>
      </div>
    </header>
  );
}
