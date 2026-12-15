import { Suspense, lazy } from "react";
import { useStillMode } from "./useStillMode";

// Heavy WebGL stays out of the first paint bundle.
const ShaderField = lazy(() => import("./ShaderField"));

/**
 * Fixed full-viewport background behind the whole app. The static dot grid is
 * always painted (it is the fallback and the loading state); the shader fades
 * in over it only when motion and WebGL are available.
 */
export function ShaderBackdrop() {
  const still = useStillMode();
  return (
    <div className="backdrop" aria-hidden="true" data-still={still ? "true" : "false"}>
      {still ? null : (
        <Suspense fallback={null}>
          <ShaderField />
        </Suspense>
      )}
    </div>
  );
}
