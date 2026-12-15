import { Dithering } from "@paper-design/shaders-react";
import { usePageVisible } from "./useStillMode";

/**
 * Warping dithered grain in two near-ink colours. Loaded lazily by
 * ShaderBackdrop. The pixel count is capped so large or high-DPR screens
 * stay at 60 fps, and the clock stops when the tab is hidden.
 */
export default function ShaderField() {
  const visible = usePageVisible();
  return (
    <Dithering
      className="backdrop-canvas"
      width="100%"
      height="100%"
      colorBack="#0b0b0a"
      colorFront="#2a1508"
      shape="warp"
      type="4x4"
      size={3}
      scale={1.4}
      speed={visible ? 0.35 : 0}
      minPixelRatio={1}
      maxPixelCount={1920 * 1080}
    />
  );
}
