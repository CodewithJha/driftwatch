import { useEffect, useRef } from "react";
import { drawDocPage } from "./drawDocPage";
import { CRACK_Y } from "./pageLayout";
import { FRAG, VERT } from "./tornPage.glsl";

interface Props {
  /** False while offscreen or the tab is hidden; the loop stops. */
  running: boolean;
  onReady: () => void;
  onFail: () => void;
}

const IDLE_AFTER_MS = 2000;
const AUTO_HIT_EVERY_S = 6;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error("shader");
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error("shader compile");
  return sh;
}

/**
 * Live "torn page": a docs page drawn to a texture and warped by a fragment
 * shader. A raw WebGL quad, no libraries. Original code, no borrowed source.
 */
export default function TornPage({ running, onReady, onFail }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runningRef = useRef(running);
  const kick = useRef<() => void>(() => {});
  const cbs = useRef({ onReady, onFail });

  useEffect(() => {
    cbs.current = { onReady, onFail };
  });

  useEffect(() => {
    runningRef.current = running;
    if (running) kick.current();
  }, [running]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;
    const gl = canvas.getContext("webgl", {
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
    });
    if (!gl) {
      cbs.current.onFail();
      return;
    }

    let program: WebGLProgram;
    try {
      program = gl.createProgram();
      gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT));
      gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("link");
    } catch {
      cbs.current.onFail();
      return;
    }
    gl.useProgram(program);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const u = (n: string) => gl.getUniformLocation(program, n);
    const uRes = u("u_res");
    const uPointer = u("u_pointer");
    const uClick = u("u_click");
    const uTime = u("u_time");
    const uTear = u("u_tear");
    const uHit = u("u_hit");
    const uCrack = u("u_crackY");
    gl.uniform1f(uCrack, CRACK_Y);

    const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const dprCap = coarse ? 1.25 : 1.5;
    const pageCanvas = document.createElement("canvas");

    const s = {
      t: 0,
      last: 0,
      raf: 0,
      lost: false,
      ready: false,
      sized: false,
      px: 0.5,
      py: CRACK_Y,
      tx: 0.5,
      ty: CRACK_Y,
      cx: 0.5,
      cy: CRACK_Y,
      tear: 0,
      tearTarget: 0,
      hit: 0,
      lastInput: -1e9,
      nextAuto: 2.5,
      autos: 0,
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
      const w = Math.max(2, Math.round(host.clientWidth * dpr));
      const h = Math.max(2, Math.round(host.clientHeight * dpr));
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
      gl.uniform2f(uRes, w, h);
      drawDocPage(pageCanvas, w, h);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pageCanvas);
      s.sized = true;
    };

    const draw = () => {
      if (!s.sized || s.lost) return;
      gl.uniform2f(uPointer, s.px, s.py);
      gl.uniform2f(uClick, s.cx, s.cy);
      gl.uniform1f(uTime, s.t);
      gl.uniform1f(uTear, s.tear);
      gl.uniform1f(uHit, s.hit);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (!s.ready) {
        s.ready = true;
        cbs.current.onReady();
      }
    };

    const frame = (now: number) => {
      s.raf = 0;
      if (!runningRef.current || s.lost) return;
      s.raf = requestAnimationFrame(frame);
      const idle = now - s.lastInput > IDLE_AFTER_MS && s.hit < 0.01;
      // The idle sway reads the same at half rate.
      if (idle && now - s.last < 30) return;
      const dt = s.last ? Math.min((now - s.last) / 1000, 0.1) : 0.016;
      s.last = now;
      s.t += dt;

      const k = 1 - Math.exp(-dt * 10);
      s.px += (s.tx - s.px) * k;
      s.py += (s.ty - s.py) * k;
      s.tear += (s.tearTarget - s.tear) * (1 - Math.exp(-dt * 6));
      s.hit = s.hit < 0.01 ? 0 : s.hit * Math.exp(-dt * 4.5);

      // Nobody touching it: tear the page now and then so it never sits still.
      // Touch devices stop after three so a parked phone does not keep working.
      if (s.t > s.nextAuto && idle && (!coarse || s.autos < 3)) {
        s.nextAuto = s.t + AUTO_HIT_EVERY_S;
        s.autos += 1;
        s.cx = 0.2 + Math.random() * 0.6;
        s.cy = CRACK_Y;
        s.hit = 1;
      }
      draw();
    };

    kick.current = () => {
      s.last = 0;
      if (!s.raf && !s.lost) s.raf = requestAnimationFrame(frame);
    };

    const place = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      s.tx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      s.ty = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      s.lastInput = performance.now();
      s.nextAuto = s.t + AUTO_HIT_EVERY_S;
    };
    const onMove = (e: PointerEvent) => {
      place(e);
      s.tearTarget = 1;
      kick.current();
    };
    const onDown = (e: PointerEvent) => {
      place(e);
      s.tearTarget = 1;
      s.cx = s.tx;
      s.cy = s.ty;
      s.hit = 1;
      kick.current();
    };
    const onLeave = () => {
      s.tearTarget = 0;
    };
    const onLost = (e: Event) => {
      e.preventDefault();
      s.lost = true;
      cbs.current.onFail();
    };

    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointerup", (e) => {
      if (e.pointerType !== "mouse") onLeave();
    });
    canvas.addEventListener("pointercancel", onLeave);
    canvas.addEventListener("webglcontextlost", onLost);

    let resizeRaf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        if (!s.sized) return;
        resize();
        draw();
      });
    });

    let disposed = false;
    const start = () => {
      if (disposed) return;
      resize();
      draw();
      ro.observe(host);
      if (runningRef.current) kick.current();
    };
    // Draw the texture only once the page fonts are in, or it would bake in fallbacks.
    const fonts = document.fonts?.ready ?? Promise.resolve();
    void fonts.then(start, start);

    return () => {
      disposed = true;
      cancelAnimationFrame(s.raf);
      cancelAnimationFrame(resizeRaf);
      ro.disconnect();
      kick.current = () => {};
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointercancel", onLeave);
      canvas.removeEventListener("webglcontextlost", onLost);
    };
  }, []);

  return <canvas ref={canvasRef} className="sky-canvas" aria-hidden="true" />;
}
