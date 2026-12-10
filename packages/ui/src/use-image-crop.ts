"use client";

import { useCallback, useState, type CSSProperties } from "react";

/** Render an image at a multiple of cover, using the sized clipping frame as its query container. */
export function useImageCrop(source: string | undefined, { x, y, zoom }: { x: number; y: number; zoom: number }) {
  const [decoded, setDecoded] = useState<{ source: string | undefined; width: number; height: number }>();
  const readImageSize = useCallback((image: { naturalWidth: number; naturalHeight: number } | null) => {
    if (!image?.naturalWidth || !image.naturalHeight) return;
    const { naturalWidth: width, naturalHeight: height } = image;
    setDecoded(current => current && current.source === source && current.width === width && current.height === height
      ? current
      : { source, width, height });
  }, [source]);
  const size = decoded?.source === source ? decoded : undefined;
  const position = `${x * 100}% ${y * 100}%`;
  const imageStyle: CSSProperties = zoom >= 1
    ? {
      position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover",
      objectPosition: position, transform: `scale(${zoom})`, transformOrigin: position
    }
    : {
      position: "absolute", left: `${x * 100}%`, top: `${y * 100}%`,
      width: size ? `max(${zoom * 100}cqw, ${zoom * size.width / size.height * 100}cqh)` : 0,
      height: "auto", maxWidth: "none", maxHeight: "none",
      transform: `translate(${-x * 100}%, ${-y * 100}%)`
    };
  const frameStyle: CSSProperties | undefined = zoom < 1 ? { containerType: "size" } : undefined;

  return { size, readImageSize, imageStyle, frameStyle };
}
