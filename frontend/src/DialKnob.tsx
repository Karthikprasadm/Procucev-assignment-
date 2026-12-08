import { useEffect, useRef, useState } from "react";

interface DialKnobProps {
  label: string;
  ariaLabel: string;
  value: number;
  defaultValue: number;
  title: string;
  onChange: (next: number) => void;
  onStepTick: () => void;
}

export function DialKnob({
  label,
  ariaLabel,
  value,
  defaultValue,
  title,
  onChange,
  onStepTick,
}: DialKnobProps) {
  const knobRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    const el = knobRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const prev = valueRef.current;
      const step = e.deltaY < 0 ? 3 : -3;
      const next = Math.max(0, Math.min(100, prev + step));
      if (Math.floor(next / 5) !== Math.floor(prev / 5)) {
        onStepTick();
      }
      onChange(next);
    };

    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [onChange, onStepTick]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);

    const startX = e.clientX;
    const startY = e.clientY;
    const startVal = value;
    let latest = value;
    let moved = false;

    const onMove = (moveEvt: PointerEvent) => {
      const dx = moveEvt.clientX - startX;
      const dy = startY - moveEvt.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      const delta = (dy + dx) * 0.7;
      const next = Math.max(0, Math.min(100, startVal + delta));
      if (Math.floor(next / 5) !== Math.floor(latest / 5)) {
        onStepTick();
      }
      latest = next;
      onChange(next);
    };

    const onUp = () => {
      setDragging(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (!moved) {
        const stepped = startVal >= 98 ? 0 : Math.min(100, startVal + 10);
        onStepTick();
        onChange(stepped);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (e.key === "ArrowUp" || e.key === "ArrowRight") next = value + 5;
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") next = value - 5;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = 100;

    if (next !== null) {
      e.preventDefault();
      const clamped = Math.max(0, Math.min(100, next));
      if (Math.floor(clamped / 5) !== Math.floor(value / 5)) {
        onStepTick();
      }
      onChange(clamped);
    }
  };

  return (
    <div className="retro-dial-unit">
      <div
        ref={knobRef}
        className={`retro-knob ${dragging ? "is-dragging" : ""}`}
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value)}
        title={`${title} (double-click to reset)`}
        style={{ "--dial-angle": `${(value / 100) * 270 - 135}deg` } as React.CSSProperties}
        onPointerDown={handlePointerDown}
        onKeyDown={handleKeyDown}
        onDoubleClick={() => {
          onStepTick();
          onChange(defaultValue);
        }}
      />
      <span>
        {label} {Math.round(value)}
      </span>
    </div>
  );
}
