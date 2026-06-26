import { useEffect, useRef, useState } from 'react';
import { useEditorStore } from '../store';

interface Props {
  pageWmm: number;
  marginMm: number;
  zoom: number;
}

/**
 * Word-like horizontal ruler.
 *
 *   ┌──── left margin (shaded) ────┬──── content area (numbered 0..n cm) ────┬──── right margin (shaded) ────┐
 *
 * Numbering resets to 0 at the left margin and counts outward in both
 * directions, exactly like Microsoft Word.
 *
 * The two margin handles are DRAGGABLE — grab them and slide to live-resize
 * the page margins. Left/right margins are kept symmetric (Word default).
 * A live readout shows the current value while dragging.
 */
export default function Ruler({ pageWmm, marginMm, zoom }: Props) {
  const setMarginMm = useEditorStore((s) => s.setMarginMm);

  const rulerRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<null | 'left' | 'right'>(null);

  const contentMm = pageWmm - marginMm * 2;
  const rightStart = marginMm + contentMm;

  // Drag handlers
  useEffect(() => {
    if (!dragging) return;

    const onMove = (e: MouseEvent) => {
      const ruler = rulerRef.current;
      if (!ruler) return;
      const rect = ruler.getBoundingClientRect();
      // Convert mouse-x → mm. `rect` already reflects the zoom transform.
      const ratio = pageWmm / rect.width; // mm per zoomed-px
      const xMm = (e.clientX - rect.left) * ratio;
      const snap = (v: number) => Math.round(v * 2) / 2; // snap to 0.5 mm

      let mm: number;
      if (dragging === 'left') {
        mm = snap(xMm);
      } else {
        mm = snap(pageWmm - xMm);
      }
      mm = Math.max(5, Math.min((pageWmm - 20) / 2, mm));
      setMarginMm(mm);
    };

    const onUp = () => setDragging(null);

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.body.style.cursor = 'ew-resize';
    document.body.style.userSelect = 'none';
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [dragging, pageWmm, setMarginMm]);

  // Build major (1 cm) ticks with Word-style numbering: 0 at left margin.
  const majors: { mm: number; label: number }[] = [];
  const leftCm = Math.floor(marginMm / 10);
  for (let i = leftCm; i >= 1; i--) majors.push({ mm: marginMm - i * 10, label: i });
  majors.push({ mm: marginMm, label: 0 });
  const contentCm = Math.floor(contentMm / 10);
  for (let i = 1; i <= contentCm; i++) majors.push({ mm: marginMm + i * 10, label: i });
  const rightCm = Math.floor((pageWmm - rightStart) / 10);
  for (let i = 1; i <= rightCm; i++) majors.push({ mm: rightStart + i * 10, label: i });

  // Minor (5 mm) ticks
  const minors: number[] = [];
  for (let mm = 5; mm < pageWmm; mm += 5) if (mm % 10 !== 0) minors.push(mm);

  return (
    <div
      ref={rulerRef}
      className="ruler"
      style={{
        width: `${pageWmm}mm`,
        transform: `scale(${zoom})`,
        transformOrigin: 'top center'
      }}
    >
      {/* Margin shading */}
      <div className="ruler-margin" style={{ left: 0, width: `${marginMm}mm` }} />
      <div
        className="ruler-margin"
        style={{ left: `${rightStart}mm`, width: `${pageWmm - rightStart}mm` }}
      />

      {/* Minor ticks */}
      {minors.map((mm) => (
        <div key={`m-${mm}`} className="ruler-tick minor" style={{ left: `${mm}mm` }} />
      ))}

      {/* Major ticks with cm labels */}
      {majors.map((t, idx) => (
        <div key={`M-${idx}`} className="ruler-tick major" style={{ left: `${t.mm}mm` }}>
          {t.label > 0 && <span className="ruler-num">{t.label}</span>}
        </div>
      ))}

      {/* Draggable margin handles at the content boundaries */}
      <button
        type="button"
        className={`ruler-handle left ${dragging === 'left' ? 'active' : ''}`}
        style={{ left: `${marginMm}mm` }}
        title={`Left margin: ${marginMm.toFixed(1)} mm — drag to adjust`}
        onMouseDown={(e) => { e.preventDefault(); setDragging('left'); }}
        aria-label="Left margin"
      />
      <button
        type="button"
        className={`ruler-handle right ${dragging === 'right' ? 'active' : ''}`}
        style={{ left: `${rightStart}mm` }}
        title={`Right margin: ${marginMm.toFixed(1)} mm — drag to adjust`}
        onMouseDown={(e) => { e.preventDefault(); setDragging('right'); }}
        aria-label="Right margin"
      />

      {/* Live readout while dragging */}
      {dragging && (
        <div className="ruler-readout">
          {dragging === 'left' ? 'Left' : 'Right'} margin: {marginMm.toFixed(1)} mm
        </div>
      )}
    </div>
  );
}
