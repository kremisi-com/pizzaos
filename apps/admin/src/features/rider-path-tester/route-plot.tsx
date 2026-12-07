import { useEffect, useRef } from "react";
import type { RoutePath } from "../rider-path";
import styles from "./rider-path-tester.module.css";

const width = 720;
const height = 340;
const inset = 42;

export function RoutePlot({ path }: { path?: RoutePath }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !path) return;
    const pixelRatio = window.devicePixelRatio || 1;
    canvas.width = width * pixelRatio;
    canvas.height = height * pixelRatio;
    context.scale(pixelRatio, pixelRatio);

    const origin = path.origin;
    const longitudeScale = Math.cos(origin.latitude * Math.PI / 180);
    const points = [origin, ...path.legs.map(leg => leg.to)].map(point => ({
      x: (((point.longitude - origin.longitude + 540) % 360) - 180) * longitudeScale,
      y: origin.latitude - point.latitude
    }));
    const bounds = points.reduce((box, point) => ({
      left: Math.min(box.left, point.x), right: Math.max(box.right, point.x),
      top: Math.min(box.top, point.y), bottom: Math.max(box.bottom, point.y)
    }), { left: 0, right: 0, top: 0, bottom: 0 });
    const scale = Math.min(
      (width - 2 * inset) / Math.max(0.00001, bounds.right - bounds.left),
      (height - 2 * inset) / Math.max(0.00001, bounds.bottom - bounds.top)
    );
    const projected = points.map(point => ({
      x: width / 2 + (point.x - (bounds.left + bounds.right) / 2) * scale,
      y: height / 2 + (point.y - (bounds.top + bounds.bottom) / 2) * scale
    }));

    const colors = getComputedStyle(canvas);
    const accent = colors.getPropertyValue("--pizzaos-color-primary").trim();
    const foreground = colors.getPropertyValue("--pizzaos-color-foreground").trim();
    context.strokeStyle = accent;
    context.lineWidth = 3;
    context.lineJoin = "round";
    context.beginPath();
    projected.forEach(({ x, y }, index) => {
      if (index === 0) context.moveTo(x, y); else context.lineTo(x, y);
    });
    context.stroke();
    context.font = "600 17px sans-serif";
    projected.forEach(({ x, y }, index) => {
      context.fillStyle = index === 0 ? foreground : accent;
      context.beginPath();
      context.arc(x, y, index === 0 ? 8 : 6, 0, 2 * Math.PI);
      context.fill();
      const label = path.legs[index - 1]?.orderId;
      if (label) {
        context.fillStyle = foreground;
        context.fillText(label, x + 11, y - 10);
      }
    });
  }, [path]);

  return path ? <canvas ref={ref} className={styles.plot} width={width} height={height} aria-hidden="true" /> : null;
}
