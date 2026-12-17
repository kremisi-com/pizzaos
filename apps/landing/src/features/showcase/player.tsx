import { useEffect, useRef, useState, type ComponentType } from "react";

export type Scene = ComponentType<{ step: number }>;

export function Player({ Scene, steps = 3 }: { Scene: Scene; steps?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState(false);
  const [run, setRun] = useState(0);
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const stop = () => {
      if (motion.matches) {
        setPaused(true);
        setStep(steps);
      }
    };
    stop();
    motion.addEventListener("change", stop);
    if (!("IntersectionObserver" in window)) {
      setVisible(true);
      return () => motion.removeEventListener("change", stop);
    }
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { threshold: 0.18 },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", stop);
    };
  }, [steps]);
  useEffect(() => {
    if (!visible || paused || step >= steps) return;
    const timer = setTimeout(() => setStep((value) => value + 1), 1550);
    return () => clearTimeout(timer);
  }, [step, steps, visible, paused]);
  function pause() {
    setPaused(true);
  }
  return (
    <div ref={host} className="stage">
      <div
        key={run}
        onFocusCapture={pause}
        onPointerDownCapture={pause}
        onClickCapture={pause}
      >
        <Scene step={step} />
      </div>
      <div className="transport">
        <span>Simulazione</span>
        <progress max={steps} value={step} />
        {step < steps && !paused && (
          <button type="button" onClick={pause}>
            Ⅱ Pausa
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setRun((r) => r + 1);
            setPaused(false);
            setStep(0);
          }}
        >
          ↻ Ripeti
        </button>
      </div>
    </div>
  );
}
