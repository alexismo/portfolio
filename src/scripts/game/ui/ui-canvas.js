const FULLSCREEN_MVP = [
  2, 0, 0, 0,
  0, 2, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

const VERT_SRC = /* glsl */ `#version 300 es
  in vec2 aPos;
  out vec2 vUv;
  void main() {
    vUv = vec2(aPos.x + 0.5, 0.5 - aPos.y);
    gl_Position = vec4(aPos * 2.0, 0.0, 1.0);
  }
`;

const FRAG_SRC = /* glsl */ `#version 300 es
  precision mediump float;
  uniform sampler2D uTex;
  uniform vec2 uResolution;
  uniform float uPixelHeight;
  uniform float uPs1Enabled;
  in vec2 vUv;
  out vec4 outColor;

  float bayer4x4(vec2 p) {
    int x = int(mod(p.x, 4.0));
    int y = int(mod(p.y, 4.0));
    int index = y * 4 + x;
    if (index == 0)  return 0.0 / 16.0;
    if (index == 1)  return 8.0 / 16.0;
    if (index == 2)  return 2.0 / 16.0;
    if (index == 3)  return 10.0 / 16.0;
    if (index == 4)  return 12.0 / 16.0;
    if (index == 5)  return 4.0 / 16.0;
    if (index == 6)  return 14.0 / 16.0;
    if (index == 7)  return 6.0 / 16.0;
    if (index == 8)  return 3.0 / 16.0;
    if (index == 9)  return 11.0 / 16.0;
    if (index == 10) return 1.0 / 16.0;
    if (index == 11) return 9.0 / 16.0;
    if (index == 12) return 15.0 / 16.0;
    if (index == 13) return 7.0 / 16.0;
    if (index == 14) return 13.0 / 16.0;
    return 5.0 / 16.0;
  }

  void main() {
    if (uPs1Enabled < 0.5) {
      outColor = texture(uTex, vUv);
      return;
    }

    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 grid = vec2(max(1.0, floor(uPixelHeight * aspect + 0.5)), max(1.0, uPixelHeight));
    vec2 pix = floor(vUv * grid);
    vec2 snappedUv = (pix + 0.5) / grid;

    vec2 cellOffset = 0.25 / grid;
    vec4 texel = (
      texture(uTex, snappedUv + vec2(-cellOffset.x, -cellOffset.y)) +
      texture(uTex, snappedUv + vec2( cellOffset.x, -cellOffset.y)) +
      texture(uTex, snappedUv + vec2(-cellOffset.x,  cellOffset.y)) +
      texture(uTex, snappedUv + vec2( cellOffset.x,  cellOffset.y))
    ) * 0.25;
    if (texel.a < 0.04) {
      outColor = vec4(0.0);
      return;
    }

    // Un-premultiply for accurate RGB555 quantization + 4x4 Bayer ordered dithering
    vec3 color = clamp(texel.rgb / max(texel.a, 0.04), 0.0, 1.0);
    float dither = (bayer4x4(pix) - 0.5) / 31.0 * 1.0;
    color = clamp(color + dither, 0.0, 1.0);
    color = floor(color * 31.0 + 0.5) / 31.0;

    // Subtle 5% PS1 CRT scanline shade across virtual rows
    float scanline = mod(pix.y, 2.0) < 1.0 ? 1.0 : 0.95;
    color *= scanline;

    // Sharpen thin anti-aliased fringe slightly while keeping soft shadows translucent
    float outAlpha = clamp(smoothstep(0.04, 0.85, texel.a), 0.0, 1.0);
    outColor = vec4(color * outAlpha, outAlpha);
  }
`;

export function isHtmlInCanvasSupported() {
  if (typeof HTMLCanvasElement === "undefined") return false;
  const proto = HTMLCanvasElement.prototype;
  return (
    "content" in proto &&
    typeof proto.captureElementImage === "function" &&
    typeof proto.requestPaint === "function" &&
    typeof proto.updateElementGeometry === "function"
  );
}

/**
 * Returns the element's size in canvas grid pixels, or null if no paint record exists yet.
 */
function getElementImageSize(canvas, element, diag) {
  let elementImage;
  try {
    elementImage = canvas.captureElementImage(element);
  } catch (err) {
    if (diag) {
      diag.lastCaptureError = err?.name ? `${err.name}: ${err.message}` : String(err);
    }
    canvas.requestPaint();
    return null;
  }
  const width = Math.ceil(elementImage.width || elementImage.displayWidth || 0);
  const height = Math.ceil(elementImage.height || elementImage.displayHeight || 0);
  if (diag) {
    diag.lastCaptureSize = [width, height];
  }
  elementImage.close?.();
  if (width > 0 && height > 0) {
    if (diag) diag.lastCaptureError = null;
    return { width, height };
  }
  canvas.requestPaint();
  return null;
}

/**
 * Allocate mutable RGBA8 texture storage once on first upload or when size changes.
 */
function allocateElementTexture(gl, texture, state, width, height) {
  gl.bindTexture(gl.TEXTURE_2D, texture);
  if (state.width === width && state.height === height) return;

  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA8,
    width,
    height,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    null
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  state.width = width;
  state.height = height;
}

function uploadElementWebGL(
  gl,
  canvas,
  texture,
  element,
  state,
  diag,
  allowFallbackSize = false
) {
  let size = getElementImageSize(canvas, element, diag);
  if (!size && allowFallbackSize) {
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const fbW = Math.max(
      0,
      Math.round((element.offsetWidth || canvas.clientWidth || 0) * dpr) || canvas.width || 0
    );
    const fbH = Math.max(
      0,
      Math.round((element.offsetHeight || canvas.clientHeight || 0) * dpr) || canvas.height || 0
    );
    if (fbW > 0 && fbH > 0) {
      size = { width: fbW, height: fbH };
    }
  }
  if (!size) return false;
  const { width, height } = size;

  allocateElementTexture(gl, texture, state, width, height);
  gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, element, { width, height });
  return true;
}

/**
 * Map the element's border box (CSS pixels) to the canvas (CSS pixels) for a quad
 * spanning -0.5..0.5 in model space drawn with `mvp`.
 */
export function computeCanvasTransform(canvas, element, mvp = FULLSCREEN_MVP) {
  const width = element.offsetWidth || canvas.clientWidth;
  const height = element.offsetHeight || canvas.clientHeight;
  if (!width || !height || !canvas.clientWidth || !canvas.clientHeight) {
    return new DOMMatrix();
  }

  const toGLModel = new DOMMatrix()
    .scale(1 / width, -1 / height, 1 / height)
    .translate(-width / 2, -height / 2);

  const mvpDOM = new DOMMatrix(Array.from(mvp));

  const clipToCanvasViewport = new DOMMatrix()
    .translate(canvas.clientWidth / 2, canvas.clientHeight / 2)
    .scale(canvas.clientWidth / 2, -canvas.clientHeight / 2, canvas.clientHeight / 2);

  return clipToCanvasViewport.multiply(mvpDOM).multiply(toGLModel);
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error("UI shader compile error:", gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createNoopController(reason = "unsupported") {
  return {
    supported: false,
    canvas: null,
    isSupported: () => false,
    getStatus: () => ({ supported: false, reason, uploadedCount: 0 }),
    requestPaint: () => {},
    markDirty: () => {},
    setPS1Enabled: () => {},
    dispose: () => {},
  };
}

/**
 * Mount `#skate-ui-layer` inside a WebGL2 HTML-in-Canvas overlay (when supported)
 * so menus, HUD, city cards, and text receive the exact PS1 pixelation, 4x4 Bayer
 * ordered dither, and RGB555 treatment while keeping full DOM interactivity and
 * accessibility. Automatically falls back to standard DOM overlays if unsupported
 * or if the first paint/upload fails or stalls.
 */
export function createPS1UiCanvas({
  appEl,
  uiLayerEl,
  pixelHeight = 400,
  ps1Enabled = true,
  watchdogMs = 3000,
} = {}) {
  if (!appEl || !uiLayerEl || !isHtmlInCanvasSupported()) {
    return createNoopController("unsupported");
  }

  const parent = uiLayerEl.parentNode;
  const nextSibling = uiLayerEl.nextSibling;

  const canvas = document.createElement("canvas");
  canvas.id = "skate-ui-canvas";
  canvas.className = "skate-ui-canvas";
  canvas.setAttribute("content", "drawable");

  const syncLayerCssSize = (cssW, cssH) => {
    if (!uiLayerEl.style) return;
    if (cssW > 0 && cssH > 0) {
      uiLayerEl.style.width = `${Math.round(cssW)}px`;
      uiLayerEl.style.height = `${Math.round(cssH)}px`;
    }
  };

  const unwrapCanvasFromDom = () => {
    uiLayerEl.removeAttribute("drawable");
    if (uiLayerEl.style) {
      uiLayerEl.style.width = "";
      uiLayerEl.style.height = "";
    }
    if (parent) {
      parent.insertBefore(uiLayerEl, canvas);
      canvas.remove();
    }
    delete appEl.dataset.htmlInCanvas;
  };

  const initCssW = appEl.clientWidth || (typeof window !== "undefined" ? window.innerWidth : 0);
  const initCssH = appEl.clientHeight || (typeof window !== "undefined" ? window.innerHeight : 0);
  const initDpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  syncLayerCssSize(initCssW, initCssH);
  if (initCssW > 0 && initCssH > 0) {
    canvas.width = Math.round(initCssW * initDpr);
    canvas.height = Math.round(initCssH * initDpr);
  }

  uiLayerEl.setAttribute("drawable", "");
  canvas.appendChild(uiLayerEl);
  parent?.insertBefore(canvas, nextSibling);
  appEl.dataset.htmlInCanvas = "true";

  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
  });
  if (!gl || typeof gl.texElementSubImage2D !== "function") {
    unwrapCanvasFromDom();
    return createNoopController("no-webgl2-tex-element");
  }

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    unwrapCanvasFromDom();
    return createNoopController("shader-compile-failed");
  }

  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error("UI shader link error:", gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    unwrapCanvasFromDom();
    return createNoopController("shader-link-failed");
  }

  const quadBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([
      -0.5, -0.5,
       0.5, -0.5,
      -0.5,  0.5,
       0.5,  0.5,
    ]),
    gl.STATIC_DRAW
  );

  const aPosLoc = gl.getAttribLocation(program, "aPos");
  const uTexLoc = gl.getUniformLocation(program, "uTex");
  const uResolutionLoc = gl.getUniformLocation(program, "uResolution");
  const uPixelHeightLoc = gl.getUniformLocation(program, "uPixelHeight");
  const uPs1EnabledLoc = gl.getUniformLocation(program, "uPs1Enabled");

  const texture = gl.createTexture();
  const textureState = { width: 0, height: 0 };

  let active = true;
  let statusReason = "active";
  const diag = {
    paintCount: 0,
    uploadedCount: 0,
    lastCaptureError: null,
    lastCaptureSize: null,
  };
  let ps1Active = Boolean(ps1Enabled);
  let needsUpload = true;
  let disposed = false;
  let watchdogId = 0;

  const useEventListener = typeof canvas.addEventListener === "function";

  const clearWatchdog = () => {
    if (watchdogId && typeof window !== "undefined" && typeof window.clearTimeout === "function") {
      window.clearTimeout(watchdogId);
    }
    watchdogId = 0;
  };

  const drawFrame = () => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (textureState.width <= 0 || textureState.height <= 0) return;

    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.enableVertexAttribArray(aPosLoc);
    gl.vertexAttribPointer(aPosLoc, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(uTexLoc, 0);
    gl.uniform2f(uResolutionLoc, Math.max(1, canvas.width), Math.max(1, canvas.height));
    gl.uniform1f(uPixelHeightLoc, pixelHeight);
    gl.uniform1f(uPs1EnabledLoc, ps1Active ? 1.0 : 0.0);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const onPaint = (event) => {
    if (disposed) return;
    diag.paintCount += 1;
    const hasChanges =
      event?.changedElements === undefined
        ? true
        : event.changedElements.length > 0;
    if (needsUpload || hasChanges) {
      try {
        const uploaded = uploadElementWebGL(
          gl,
          canvas,
          texture,
          uiLayerEl,
          textureState,
          diag,
          diag.paintCount >= 3
        );
        if (uploaded) {
          needsUpload = false;
          diag.uploadedCount += 1;
          clearWatchdog();
        }
      } catch (err) {
        fallbackToDom("upload-error", err);
        return;
      }
    }

    drawFrame();

    try {
      canvas.updateElementGeometry(uiLayerEl, {
        canvasTransform: computeCanvasTransform(canvas, uiLayerEl, FULLSCREEN_MVP),
      });
    } catch {
      // Ignore transient layout errors before first paint
    }
  };

  const teardownToDom = (nextReason) => {
    if (disposed) return;
    disposed = true;
    active = false;
    statusReason = nextReason;
    clearWatchdog();
    resizeObserver.disconnect();
    if (useEventListener) {
      canvas.removeEventListener?.("paint", onPaint);
    } else {
      canvas.onpaint = null;
    }
    try {
      canvas.clearElementGeometry?.(uiLayerEl);
    } catch {
      // Ignore teardown errors
    }
    gl.deleteTexture(texture);
    gl.deleteBuffer(quadBuffer);
    gl.deleteProgram(program);

    unwrapCanvasFromDom();
  };

  const fallbackToDom = (reason, err) => {
    if (disposed) return;
    const snapshot = {
      ...diag,
      canvasContent: canvas.content,
      hasOnpaint: "onpaint" in canvas,
      canvasSize: [canvas.width, canvas.height],
      layerSize: [uiLayerEl.offsetWidth, uiLayerEl.offsetHeight],
    };
    if (err) console.warn(`[ui-canvas] Falling back to DOM overlay (${reason}):`, snapshot, err);
    else console.warn(`[ui-canvas] Falling back to DOM overlay (${reason}):`, snapshot);
    teardownToDom(reason);
  };

  if (useEventListener) {
    canvas.addEventListener("paint", onPaint);
  } else {
    canvas.onpaint = onPaint;
  }

  const supportsDevicePixelContentBox =
    typeof ResizeObserverEntry !== "undefined" &&
    "devicePixelContentBoxSize" in ResizeObserverEntry.prototype;

  const resizeObserver = new ResizeObserver(([entry]) => {
    if (disposed || !entry) return;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const cssW = entry.contentRect?.width || appEl.clientWidth || 0;
    const cssH = entry.contentRect?.height || appEl.clientHeight || 0;
    syncLayerCssSize(cssW, cssH);

    const dpc = entry.devicePixelContentBoxSize;
    const nextW = dpc ? dpc[0].inlineSize : Math.round(cssW * dpr);
    const nextH = dpc ? dpc[0].blockSize : Math.round(cssH * dpr);
    if (nextW > 0 && nextH > 0) {
      canvas.width = nextW;
      canvas.height = nextH;
      needsUpload = true;
      canvas.requestPaint();
    }
  });
  resizeObserver.observe(
    canvas,
    supportsDevicePixelContentBox ? { box: "device-pixel-content-box" } : {}
  );

  // Fail-safe watchdog: if the browser advertises HTML-in-Canvas but never completes
  // a single element upload while visible, revert cleanly to normal DOM rendering.
  if (
    watchdogMs > 0 &&
    typeof window !== "undefined" &&
    typeof window.setTimeout === "function"
  ) {
    watchdogId = window.setTimeout(() => {
      if (disposed || diag.uploadedCount > 0) return;
      if (typeof document !== "undefined" && document.hidden) return;
      fallbackToDom("paint-timeout");
    }, watchdogMs);
  }

  canvas.requestPaint();

  const requestPaint = () => {
    if (disposed) return;
    canvas.requestPaint();
  };

  const markDirty = () => {
    if (disposed) return;
    needsUpload = true;
    canvas.requestPaint();
  };

  const setPS1Enabled = (enabled) => {
    if (disposed) return;
    ps1Active = Boolean(enabled);
    canvas.requestPaint();
  };

  const dispose = () => teardownToDom("disposed");

  const controller = {
    get supported() {
      return active;
    },
    canvas,
    isSupported: () => active,
    getStatus: () => ({ supported: active, reason: statusReason, ...diag }),
    requestPaint,
    markDirty,
    setPS1Enabled,
    dispose,
  };

  return controller;
}
