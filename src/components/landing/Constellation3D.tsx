// Interactive 3D constellation of watched doc sites (react-three-fiber).
// Ambient orbit, cursor lean and bend, scroll pull-back, hover labels, click
// ripple with particles, and draggable nodes that spring back to their orbit.
import { Html } from "@react-three/drei";
import { Canvas, useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  Plane,
  Vector3,
  type Camera,
} from "three";
import { SEVERITY_WORD, SKY_LINKS, SKY_NODES, type SkyNode } from "./constellationData";

const RADIUS = 2.1;
const PARTICLES = 96;
const RIPPLES = 4;
const COLORS = {
  bone: "#ECE7D6",
  signal: "#FF5B1F",
  tape: "#FFD23F",
  mint: "#8FD3B6",
  rule: "#7C7A6D",
  acid: "#C6FF3D",
};

function must<T>(v: T | undefined): T {
  if (v === undefined) throw new Error("index out of range");
  return v;
}

interface Shared {
  pointer: { x: number; y: number };
  scroll: number;
}

function sevColor(node: SkyNode): string {
  if (!node.drift) return COLORS.bone;
  return node.drift.severity === "high"
    ? COLORS.signal
    : node.drift.severity === "medium"
      ? COLORS.tape
      : COLORS.mint;
}

/** All per-frame mutable state lives here, outside React's render model. */
function createEngine() {
  const n = SKY_NODES.length;
  const pos = SKY_NODES.map(() => new Vector3());
  const offsets = SKY_NODES.map(() => new Vector3());
  const lineGeo = new BufferGeometry();
  lineGeo.setAttribute("position", new BufferAttribute(new Float32Array(SKY_LINKS.length * 6), 3));
  const pulseGeo = new BufferGeometry();
  pulseGeo.setAttribute("position", new BufferAttribute(new Float32Array(SKY_LINKS.length * 3), 3));
  const pulseColors = new Float32Array(SKY_LINKS.length * 3);
  SKY_LINKS.forEach(([a, b], i) => {
    const hot = must(SKY_NODES[a]).drift ?? must(SKY_NODES[b]).drift;
    const c = new Color(hot ? COLORS.signal : COLORS.acid);
    pulseColors.set([c.r, c.g, c.b], i * 3);
  });
  pulseGeo.setAttribute("color", new BufferAttribute(pulseColors, 3));
  const partGeo = new BufferGeometry();
  partGeo.setAttribute("position", new BufferAttribute(new Float32Array(PARTICLES * 3), 3));
  partGeo.setAttribute("color", new BufferAttribute(new Float32Array(PARTICLES * 3), 3));
  const vel = new Float32Array(PARTICLES * 3);
  const life = new Float32Array(PARTICLES);
  const ripples = Array.from({ length: RIPPLES }, () => ({ t: 9, at: new Vector3() }));
  const tmp = new Vector3();
  const plane = new Plane(new Vector3(0, 0, 1), 0);
  let nextParticle = 0;
  let nextRipple = 0;
  let dragging = -1;
  let dragMoved = 0;

  return {
    n,
    pos,
    lineGeo,
    pulseGeo,
    partGeo,
    ripples,
    get dragging() {
      return dragging;
    },

    burst(at: Vector3, hot: boolean) {
      const col = new Color(hot ? COLORS.signal : COLORS.acid);
      const colors = partGeo.getAttribute("color") as BufferAttribute;
      const p = partGeo.getAttribute("position") as BufferAttribute;
      for (let k = 0; k < 24; k++) {
        const i = nextParticle++ % PARTICLES;
        const a = Math.random() * Math.PI * 2;
        const s = 1.2 + Math.random() * 2.4;
        p.setXYZ(i, at.x, at.y, at.z);
        vel.set([Math.cos(a) * s, Math.sin(a) * s, (Math.random() - 0.5) * s * 1.2], i * 3);
        life[i] = 1;
        colors.setXYZ(i, col.r, col.g, col.b);
      }
      const r = must(ripples[nextRipple++ % RIPPLES]);
      r.t = 0;
      r.at.copy(at);
    },

    burstAtRay(ray: ThreeEvent<PointerEvent>["ray"]) {
      plane.constant = 0;
      const hit = ray.intersectPlane(plane, tmp.set(0, 0, 0));
      if (hit) this.burst(hit, false);
    },

    pointerDown(i: number) {
      dragging = i;
      dragMoved = 0;
    },

    pointerMove(i: number, ray: ThreeEvent<PointerEvent>["ray"]) {
      if (dragging !== i) return;
      plane.constant = -must(pos[i]).z;
      const hit = ray.intersectPlane(plane, tmp);
      if (!hit) return;
      const o = must(offsets[i]);
      const next = hit.clone().sub(must(pos[i]).clone().sub(o));
      dragMoved += next.distanceTo(o);
      o.copy(next);
    },

    /** Returns true when the gesture was a click rather than a drag. */
    pointerUp(i: number): boolean {
      if (dragging !== i) return false;
      dragging = -1;
      const click = dragMoved < 0.15;
      if (click) this.burst(must(pos[i]), Boolean(must(SKY_NODES[i]).drift));
      return click;
    },

    frame(
      t: number,
      dtRaw: number,
      camera: Camera,
      size: { width: number; height: number },
      shared: Shared,
      hover: number,
      groups: Array<Group | null>,
      rings: Array<Mesh | null>,
      rippleMeshes: Array<Mesh | null>,
    ) {
      const dt = Math.min(dtRaw, 0.05);
      const { pointer, scroll } = shared;
      camera.position.z = 6.2 + scroll * 2.6;
      // World point under the cursor on the z=0 plane, for the bend effect.
      const aspect = size.width / size.height;
      const halfH = Math.tan((42 * Math.PI) / 360) * camera.position.z;
      const cx = pointer.x * halfH * aspect;
      const cy = pointer.y * halfH;
      const yaw = t * 0.12 + scroll * 1.6 + pointer.x * 0.35;
      const tilt = -pointer.y * 0.25;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);

      for (let i = 0; i < n; i++) {
        const [hx, hy, hz] = must(SKY_NODES[i]).home;
        const x = (hx * cosY + hz * sinY) * RADIUS;
        const z0 = (-hx * sinY + hz * cosY) * RADIUS;
        const y0 = hy * RADIUS + Math.sin(t * 0.9 + i * 1.7) * 0.08;
        const y = y0 * cosT - z0 * sinT;
        const z = y0 * sinT + z0 * cosT;
        const o = must(offsets[i]);
        if (dragging !== i) o.multiplyScalar(Math.exp(-dt * 5));
        // Nearby nodes lean toward the cursor, strongest when close.
        const dx = cx - x;
        const dy = cy - y;
        const pull = Math.max(0, 1 - Math.hypot(dx, dy) / 2.2) * 0.35;
        const p = must(pos[i]);
        p.set(x + dx * pull + o.x, y + dy * pull + o.y, z + o.z);
        const g = groups[i];
        if (g) {
          g.position.copy(p);
          const target = hover === i || dragging === i ? 1.7 : 1;
          g.scale.setScalar(g.scale.x + (target - g.scale.x) * Math.min(1, dt * 12));
          g.rotation.y = t * 0.8 + i;
        }
        const ring = rings[i];
        if (ring) {
          const ph = (t * 0.6 + i * 0.37) % 1;
          ring.scale.setScalar(1 + ph * 3.2);
          (ring.material as MeshBasicMaterial).opacity = (1 - ph) * 0.9;
          ring.position.copy(p);
          ring.quaternion.copy(camera.quaternion);
        }
      }

      const lp = lineGeo.getAttribute("position") as BufferAttribute;
      const pp = pulseGeo.getAttribute("position") as BufferAttribute;
      SKY_LINKS.forEach(([a, b], i) => {
        const pa = must(pos[a]);
        const pb = must(pos[b]);
        lp.setXYZ(i * 2, pa.x, pa.y, pa.z);
        lp.setXYZ(i * 2 + 1, pb.x, pb.y, pb.z);
        tmp.lerpVectors(pa, pb, (t * 0.35 + i * 0.173) % 1);
        pp.setXYZ(i, tmp.x, tmp.y, tmp.z);
      });
      lp.needsUpdate = true;
      pp.needsUpdate = true;

      const part = partGeo.getAttribute("position") as BufferAttribute;
      for (let i = 0; i < PARTICLES; i++) {
        if (must(life[i]) <= 0) {
          part.setXYZ(i, 0, 0, -50);
          continue;
        }
        life[i] = must(life[i]) - dt * 0.9;
        part.setXYZ(
          i,
          part.getX(i) + must(vel[i * 3]) * dt,
          part.getY(i) + must(vel[i * 3 + 1]) * dt,
          part.getZ(i) + must(vel[i * 3 + 2]) * dt,
        );
        vel[i * 3] = must(vel[i * 3]) * 0.97;
        vel[i * 3 + 1] = must(vel[i * 3 + 1]) * 0.97;
      }
      part.needsUpdate = true;

      ripples.forEach((r, i) => {
        const m = rippleMeshes[i];
        if (!m) return;
        r.t += dt * 1.6;
        m.visible = r.t < 1;
        if (m.visible) {
          m.position.copy(r.at);
          m.quaternion.copy(camera.quaternion);
          m.scale.setScalar(0.2 + r.t * 2.4);
          (m.material as MeshBasicMaterial).opacity = 1 - r.t;
        }
      });
    },
  };
}

interface Props {
  running: boolean;
  onReady?: () => void;
  onOpen: (node: SkyNode) => void;
}

export default function Constellation3D({ running, onOpen, onReady }: Props) {
  const shared = useRef<Shared>({ pointer: { x: 0, y: 0 }, scroll: 0 });

  useEffect(() => {
    const move = (e: PointerEvent) => {
      shared.current.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      shared.current.pointer.y = -((e.clientY / window.innerHeight) * 2 - 1);
    };
    const scroll = () => {
      shared.current.scroll = Math.min(1, window.scrollY / Math.max(1, window.innerHeight));
    };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("scroll", scroll, { passive: true });
    scroll();
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("scroll", scroll);
    };
  }, []);

  return (
    <Canvas
      dpr={[1, 1.5]}
      frameloop={running ? "always" : "never"}
      camera={{ position: [0, 0, 6.2], fov: 42 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      style={{ touchAction: "pan-y" }}
    >
      <Scene shared={shared} onOpen={onOpen} onReady={onReady} />
    </Canvas>
  );
}

function Scene({
  shared,
  onOpen,
  onReady,
}: {
  shared: React.RefObject<Shared>;
  onOpen: (n: SkyNode) => void;
  onReady?: () => void;
}) {
  const [engine] = useState(createEngine);
  const [hover, setHover] = useState(-1);
  const hoverRef = useRef(-1);
  const groups = useRef<Array<Group | null>>([]);
  const rings = useRef<Array<Mesh | null>>([]);
  const rippleMeshes = useRef<Array<Mesh | null>>([]);

  const announced = useRef(false);
  useFrame((state, dt) => {
    if (!announced.current) {
      announced.current = true;
      onReady?.();
    }
    engine.frame(
      state.clock.elapsedTime,
      dt,
      state.camera,
      state.size,
      shared.current,
      hoverRef.current,
      groups.current,
      rings.current,
      rippleMeshes.current,
    );
  });

  function setHovered(i: number) {
    hoverRef.current = i;
    setHover(i);
  }

  return (
    <>
      <mesh position={[0, 0, -3]} visible={false} onPointerDown={(e) => engine.burstAtRay(e.ray)}>
        <planeGeometry args={[40, 40]} />
      </mesh>
      <lineSegments geometry={engine.lineGeo}>
        <lineBasicMaterial color={COLORS.rule} transparent opacity={0.55} />
      </lineSegments>
      <points geometry={engine.pulseGeo}>
        <pointsMaterial size={0.09} vertexColors sizeAttenuation toneMapped={false} />
      </points>
      <points geometry={engine.partGeo}>
        <pointsMaterial
          size={0.07}
          vertexColors
          sizeAttenuation
          transparent
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </points>
      {engine.ripples.map((_, i) => (
        <mesh key={i} ref={(m) => void (rippleMeshes.current[i] = m)} visible={false}>
          <ringGeometry args={[0.92, 1, 40]} />
          <meshBasicMaterial color={COLORS.acid} transparent side={DoubleSide} toneMapped={false} />
        </mesh>
      ))}
      {SKY_NODES.map((node, i) => (
        <group key={node.id}>
          <group ref={(g) => void (groups.current[i] = g)}>
            <mesh
              onPointerOver={(e) => {
                e.stopPropagation();
                setHovered(i);
                document.body.style.cursor = "grab";
              }}
              onPointerOut={() => {
                if (hoverRef.current === i) setHovered(-1);
                document.body.style.cursor = "";
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                engine.pointerDown(i);
                (
                  e.target as Element & { setPointerCapture?: (id: number) => void }
                ).setPointerCapture?.(e.pointerId);
              }}
              onPointerMove={(e) => engine.pointerMove(i, e.ray)}
              onPointerUp={(e) => {
                e.stopPropagation();
                if (engine.pointerUp(i)) onOpen(node);
              }}
            >
              {node.drift ? (
                <octahedronGeometry args={[0.2]} />
              ) : (
                <boxGeometry args={[0.2, 0.2, 0.2]} />
              )}
              <meshBasicMaterial color={sevColor(node)} toneMapped={false} />
            </mesh>
            {hover === i ? (
              <Html center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
                <NodeLabel node={node} />
              </Html>
            ) : null}
          </group>
          {node.drift ? (
            <mesh ref={(m) => void (rings.current[i] = m)}>
              <ringGeometry args={[0.2, 0.215, 32]} />
              <meshBasicMaterial
                color={sevColor(node)}
                transparent
                toneMapped={false}
                side={DoubleSide}
              />
            </mesh>
          ) : null}
        </group>
      ))}
    </>
  );
}

function NodeLabel({ node }: { node: SkyNode }) {
  return (
    <div className={`sky-label${node.drift ? " sky-label--drift" : ""}`}>
      <span className="sky-label-name">{node.label}</span>
      {node.drift ? (
        <>
          <span className="sky-label-sev">{SEVERITY_WORD[node.drift.severity]}</span>
          <span className="sky-label-line">{node.drift.line}</span>
        </>
      ) : (
        <span className="sky-label-line">No drift detected</span>
      )}
    </div>
  );
}
