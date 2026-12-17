import { useEffect, useRef, useState, type ComponentType } from "react";

export type Scene = ComponentType<{ step: number }>;

export function Player({ Scene, steps = 3 }: { Scene: Scene; steps?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [step, setStep] = useState(0);
  const [reduced, setReduced] = useState(false);
  const [interaction, setInteraction] = useState(0);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [run, setRun] = useState(0);
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncMotion = () => {
      setReduced(motion.matches);
      if (motion.matches) setStep(steps);
    };
    syncMotion();
    motion.addEventListener("change", syncMotion);
    if (!("IntersectionObserver" in window)) {
      setVisible(true);
      return () => motion.removeEventListener("change", syncMotion);
    }
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { threshold: 0.18 },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", syncMotion);
    };
  }, [steps]);
  useEffect(() => {
    if (!visible || reduced || keyboardFocus) return;
    const restart = step >= steps || interaction > 0;
    const timer = setTimeout(() => {
      if (restart) {
        setStep(0);
        if (interaction > 0) {
          setInteraction(0);
          setRun((value) => value + 1);
        }
      } else {
        setStep((value) => value + 1);
      }
    }, restart ? 3000 : 1550);
    return () => clearTimeout(timer);
  }, [step, steps, visible, reduced, keyboardFocus, interaction]);
  function interact() {
    setInteraction((value) => value + 1);
  }
  return (
    <div ref={host} className="stage">
      <div
        key={run}
        onFocusCapture={(event) =>
          setKeyboardFocus(event.target.matches(":focus-visible"))
        }
        onKeyDownCapture={() => setKeyboardFocus(true)}
        onBlurCapture={() => setKeyboardFocus(false)}
        onClickCapture={interact}
        onChangeCapture={interact}
      >
        <Scene step={step} />
      </div>
    </div>
  );
}
