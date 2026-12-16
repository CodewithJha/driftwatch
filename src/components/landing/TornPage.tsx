import { useEffect, useRef } from "react";
import { drawDocPage } from "./drawDocPage";
import { CRACK_Y } from "./pageLayout";
import { PAGE_W, PIVOT_Y, VERT, makeFrag } from "./tornPage.glsl";

interface Props {
  /** False while offscreen or the tab is hidden; the loop stops. */
  running: boolean;
  onReady: () => void;
  onFail: () => void;
}

const IDLE_AFTER_MS = 2000;
const AUTO_HIT_EVERY_S = 7;
const COMPLETION_STATUS_KHR = 0x91b1;
/** The page starts as a hairline tear and opens to its rest pose after the reveal. */
const INTRO_OPEN = 0.05;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error("shader");
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  // Status is read from the link result: asking for it here would block the parallel compile.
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

    const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const parallel = gl.getExtension("KHR_parallel_shader_compile");
    let program: WebGLProgram;
    try {
      program = gl.createProgram();
      gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT));
      gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, makeFrag(coarse ? 12 : 22)));
      gl.linkProgram(program);
    } catch {
      cbs.current.onFail();
      return;
    }

    let disposed = false;
    let teardown = () => {};
    let linkRaf = 0;
    // Compile and link run off the main thread where supported; setup starts once they finish.
    const awaitLink = () => {
      if (disposed) return;
      if (parallel && !gl.getProgramParameter(program, COMPLETION_STATUS_KHR)) {
        linkRaf = requestAnimationFrame(awaitLink);
        return;
      }
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        cbs.current.onFail();
        return;
      }
      teardown = init();
    };
    const init = (): (() => void) => {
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
      const uni = {
        res: u("u_res"),
        time: u("u_time"),
        hit: u("u_hit"),
        open: u("u_open"),
        tear: u("u_tear"),
        gap: u("u_gap"),
        ang: u("u_ang"),
        rot: u("u_rot"),
        c: u("u_c"),
        ptr: u("u_ptr"),
        click: u("u_click"),
        shake: u("u_shake"),
        gapA: u("u_gapA"),
        gapB: u("u_gapB"),
      };

      const dprCap = coarse ? 1.25 : 1.5;
      const pageCanvas = document.createElement("canvas");

      const REST_OPEN = 0.5;
      const s = {
        t: 0,
        last: 0,
        raf: 0,
        lost: false,
        ready: false,
        sized: false,
        w: 2,
        h: 2,
        // Pointer in stage fractions (y down), smoothed.
        px: 0.5,
        py: CRACK_Y,
        tx: 0.5,
        ty: CRACK_Y,
        cx: 0.5,
        cy: CRACK_Y,
        tear: 0,
        tearTarget: 0,
        hit: 0,
        open: INTRO_OPEN,
        openTarget: REST_OPEN,
        openRate: 2.6,
        healAt: 0,
        reopenAt: 0,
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
        s.w = w;
        s.h = h;
        gl.viewport(0, 0, w, h);
        gl.uniform2f(uni.res, w, h);
        drawDocPage(pageCanvas, Math.max(2, Math.round(Math.min(w, h) * 0.9)));
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pageCanvas);
        s.sized = true;
      };

      /** Stage fractions to shader screen space (y up, units of the short side). */
      const toScreen = (fx: number, fy: number): [number, number] => {
        const m = Math.min(s.w, s.h);
        return [((2 * fx - 1) * s.w) / m, (-(2 * fy - 1) * s.h) / m];
      };

      const draw = () => {
        if (!s.sized || s.lost) return;
        const tearS = s.tear;
        const ay = 0.2 + 0.08 * Math.sin(s.t * 0.37) - (s.px - 0.5) * 0.4 * tearS;
        const ax = -0.2 + 0.04 * Math.sin(s.t * 0.5 + 1) - (s.py - 0.5) * 0.25 * tearS;
        const cx = Math.cos(ax);
        const sx = Math.sin(ax);
        const cy = Math.cos(ay);
        const sy = Math.sin(ay);
        // World = Ry * Rx * page, stored column-major.
        const M = [
          [cy, sy * sx, sy * cx],
          [0, cx, -sx],
          [-sy, cy * sx, cy * cx],
        ] as const;
        const c = [
          0.02 * Math.sin(s.t * 0.6),
          0.03 * Math.sin(s.t * 0.8),
          0.05 * Math.sin(s.t * 0.5),
        ];
        const project = (x: number, y: number): [number, number] => {
          const wx = M[0][0] * x + M[0][1] * y + c[0]!;
          const wy = M[1][0] * x + M[1][1] * y + c[1]!;
          const wz = M[2][0] * x + M[2][1] * y + c[2]!;
          const k = 3 / (3 - wz);
          return [wx * k, wy * k];
        };
        const half = PAGE_W * 0.47;
        const [ax0, ay0] = project(-half, PIVOT_Y);
        const [bx0, by0] = project(half, PIVOT_Y);
        const amp = s.hit * s.hit * 0.025;
        const [px, py] = toScreen(s.px, s.py);
        const [kx, ky] = toScreen(s.cx, s.cy);

        gl.uniformMatrix3fv(uni.rot, false, [
          M[0][0],
          M[1][0],
          M[2][0],
          M[0][1],
          M[1][1],
          M[2][1],
          M[0][2],
          M[1][2],
          M[2][2],
        ]);
        gl.uniform3f(uni.c, c[0]!, c[1]!, c[2]!);
        gl.uniform2f(uni.ptr, px, py);
        gl.uniform2f(uni.click, kx, ky);
        gl.uniform2f(uni.shake, Math.sin(s.t * 83) * amp, Math.cos(s.t * 71) * amp * 0.7);
        gl.uniform2f(uni.gapA, ax0, ay0);
        gl.uniform2f(uni.gapB, bx0, by0);
        gl.uniform1f(uni.time, s.t);
        gl.uniform1f(uni.tear, s.tear);
        gl.uniform1f(uni.hit, s.hit);
        gl.uniform1f(uni.open, s.open);
        gl.uniform1f(uni.gap, PAGE_W * (0.008 + 0.052 * s.open));
        gl.uniform1f(uni.ang, 0.04 + 0.16 * s.open);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };

      /** The page breaks further, then heals to a hairline, then tears open again. */
      const breakPage = () => {
        s.hit = 1;
        s.openTarget = 1;
        s.openRate = 18;
        s.healAt = s.t + 0.9;
        s.reopenAt = s.t + 3.4;
      };

      const frame = (now: number) => {
        s.raf = 0;
        if (!runningRef.current || s.lost) return;
        s.raf = requestAnimationFrame(frame);
        const idle = now - s.lastInput > IDLE_AFTER_MS && s.hit < 0.01;
        // Phones run the idle motion at half rate.
        if (coarse && idle && now - s.last < 30) return;
        const dt = s.last ? Math.min((now - s.last) / 1000, 0.1) : 0.016;
        s.last = now;
        s.t += dt;

        const k = 1 - Math.exp(-dt * 10);
        s.px += (s.tx - s.px) * k;
        s.py += (s.ty - s.py) * k;
        s.tear += (s.tearTarget - s.tear) * (1 - Math.exp(-dt * 6));
        s.hit = s.hit < 0.01 ? 0 : s.hit * Math.exp(-dt * 3.2);
        if (s.healAt && s.t > s.healAt) {
          s.healAt = 0;
          s.openTarget = 0.05;
          s.openRate = 2.4;
        }
        if (s.reopenAt && s.t > s.reopenAt) {
          s.reopenAt = 0;
          s.openTarget = REST_OPEN;
          s.openRate = 6;
          s.hit = Math.max(s.hit, 0.5);
        }
        s.open += (s.openTarget - s.open) * (1 - Math.exp(-dt * s.openRate));

        // Nobody touching it: break the page now and then so it never sits still.
        // Touch devices stop after three so a parked phone does not keep working.
        if (s.t > s.nextAuto && idle && (!coarse || s.autos < 3)) {
          s.nextAuto = s.t + AUTO_HIT_EVERY_S;
          s.autos += 1;
          s.cx = 0.25 + Math.random() * 0.5;
          s.cy = CRACK_Y;
          breakPage();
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
        breakPage();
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
          const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
          if (
            Math.round(host.clientWidth * dpr) === s.w &&
            Math.round(host.clientHeight * dpr) === s.h
          ) {
            return;
          }
          resize();
          draw();
        });
      });

      // Wait for a real, settled layout size, upload the texture and draw once; only
      // then tell the parent to fade the canvas in. Until then it stays transparent,
      // so a default-sized or stretched buffer is never visible.
      let settleFrames = 0;
      let lastW = 0;
      let lastH = 0;
      const start = () => {
        if (disposed) return;
        const w = host.clientWidth;
        const h = host.clientHeight;
        const stable = w >= 2 && h >= 2 && w === lastW && h === lastH;
        lastW = w;
        lastH = h;
        if (!stable && settleFrames++ < 90) {
          s.raf = requestAnimationFrame(start);
          return;
        }
        s.raf = 0;
        resize();
        draw();
        if (s.lost || gl.isContextLost() || gl.getError() !== gl.NO_ERROR) {
          cbs.current.onFail();
          return;
        }
        ro.observe(host);
        if (runningRef.current) kick.current();
        // Let the first frame reach the compositor before revealing it.
        requestAnimationFrame(() => {
          if (disposed || s.lost || s.ready) return;
          s.ready = true;
          cbs.current.onReady();
        });
      };
      // Draw the texture only once the page fonts are in, or it would bake in fallbacks.
      const fonts = document.fonts?.ready ?? Promise.resolve();
      void fonts.then(
        () => start(),
        () => start(),
      );

      return () => {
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
    };
    awaitLink();

    return () => {
      disposed = true;
      cancelAnimationFrame(linkRaf);
      teardown();
    };
  }, []);

  return <canvas ref={canvasRef} className="sky-canvas" aria-hidden="true" />;
}
