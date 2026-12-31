const FULLSCREEN_MVP = [
  2, 0, 0, 0,
  0, 2, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

const WGSL_UI_SHADER = /* wgsl */ `
struct Uniforms {
  resolution: vec2f,
  pixelHeight: f32,
  ps1Enabled: f32,
};

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var uSampler: sampler;
@group(0) @binding(2) var uTex: texture_2d<f32>;

struct VertexOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
};

@vertex
fn vs_main(@builtin(vertex_index) idx: u32) -> VertexOut {
  var positions = array<vec2f, 4>(
    vec2f(-1.0, -1.0),
    vec2f( 1.0, -1.0),
    vec2f(-1.0,  1.0),
    vec2f( 1.0,  1.0)
  );
  let p = positions[idx];
  var out: VertexOut;
  out.pos = vec4f(p, 0.0, 1.0);
  out.uv = vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  return out;
}

fn bayer2(p: vec2f) -> f32 {
  let x = floor(p.x) - floor(p.x * 0.5) * 2.0;
  let y = floor(p.y) - floor(p.y * 0.5) * 2.0;
  let v = x * 2.0 + y * 3.0;
  return v - floor(v * 0.25) * 4.0;
}

fn bayer4x4(p: vec2f) -> f32 {
  let p4 = vec2f(
    p.x - floor(p.x * 0.25) * 4.0,
    p.y - floor(p.y * 0.25) * 4.0
  );
  return (bayer2(p4 * 0.5) + 4.0 * bayer2(p4)) / 16.0;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  if (u.ps1Enabled < 0.5) {
    return textureSampleLevel(uTex, uSampler, in.uv, 0.0);
  }

  let aspect = u.resolution.x / max(u.resolution.y, 1.0);
  let grid = vec2f(max(1.0, floor(u.pixelHeight * aspect + 0.5)), max(1.0, u.pixelHeight));
  let pix = floor(in.uv * grid);
  let snappedUv = (pix + vec2f(0.5)) / grid;

  let cellOffset = vec2f(0.25) / grid;
  let texel = (
    textureSampleLevel(uTex, uSampler, snappedUv + vec2f(-cellOffset.x, -cellOffset.y), 0.0) +
    textureSampleLevel(uTex, uSampler, snappedUv + vec2f( cellOffset.x, -cellOffset.y), 0.0) +
    textureSampleLevel(uTex, uSampler, snappedUv + vec2f(-cellOffset.x,  cellOffset.y), 0.0) +
    textureSampleLevel(uTex, uSampler, snappedUv + vec2f( cellOffset.x,  cellOffset.y), 0.0)
  ) * 0.25;

  if (texel.a < 0.04) {
    return vec4f(0.0, 0.0, 0.0, 0.0);
  }

  var color = clamp(texel.rgb / vec3f(max(texel.a, 0.04)), vec3f(0.0), vec3f(1.0));
  let dither = (bayer4x4(pix) - 0.5) / 31.0;
  color = clamp(color + vec3f(dither), vec3f(0.0), vec3f(1.0));
  color = floor(color * 31.0 + vec3f(0.5)) / 31.0;

  let rowMod = pix.y - floor(pix.y * 0.5) * 2.0;
  let scanline = select(0.95, 1.0, rowMod < 1.0);
  color = color * scanline;

  let outAlpha = clamp(smoothstep(0.04, 0.85, texel.a), 0.0, 1.0);
  return vec4f(color * outAlpha, outAlpha);
}
`;

const VERT_SRC = /* glsl */ `#version 300 es
  in vec2 aPos;
  out vec2 vUv;
  void main() {
    vUv = vec2(aPos.x + 0.5, 0.5 - aPos.y);
    gl_Position = vec4(aPos * 2.0, 0.0, 1.0);
  }
`;

const FRAG_SRC = /* glsl */ `#version 300 es
  precision highp float;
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

    vec3 color = clamp(texel.rgb / max(texel.a, 0.04), 0.0, 1.0);
    float dither = (bayer4x4(pix) - 0.5) / 31.0 * 1.0;
    color = clamp(color + dither, 0.0, 1.0);
    color = floor(color * 31.0 + 0.5) / 31.0;

    float scanline = mod(pix.y, 2.0) < 1.0 ? 1.0 : 0.95;
    color *= scanline;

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

function getFallbackBackingSize(canvas, element) {
  const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  const fbW = Math.max(
    0,
    Math.round((element.offsetWidth || canvas.clientWidth || 0) * dpr) || canvas.width || 0
  );
  const fbH = Math.max(
    0,
    Math.round((element.offsetHeight || canvas.clientHeight || 0) * dpr) || canvas.height || 0
  );
  return fbW > 0 && fbH > 0 ? { width: fbW, height: fbH } : null;
}

/**
 * Allocate mutable RGBA8 texture storage once on first upload or when size changes.
 */
function allocateElementTextureWebGL(gl, texture, state, width, height) {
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

function clampTextureSize(size, maxDim) {
  if (!size) return null;
  const limit = Math.max(1, maxDim || 4096);
  let { width, height } = size;
  if (width <= 0 || height <= 0) return null;
  if (width > limit || height > limit) {
    const scale = limit / Math.max(width, height);
    width = Math.max(1, Math.floor(width * scale));
    height = Math.max(1, Math.floor(height * scale));
  }
  return { width, height };
}

function uploadElementWebGL(
  gl,
  canvas,
  texture,
  element,
  state,
  diag,
  allowFallbackSize = false,
  maxTexSize = 4096
) {
  let size = getElementImageSize(canvas, element, diag);
  if (!size && allowFallbackSize) size = getFallbackBackingSize(canvas, element);
  size = clampTextureSize(size, maxTexSize);
  if (!size) return false;
  const { width, height } = size;

  allocateElementTextureWebGL(gl, texture, state, width, height);
  gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, element, { width, height });
  return true;
}

/**
 * Recreate immutable WebGPU texture only when dimensions change.
 */
function ensureElementTextureWebGPU(device, state, width, height) {
  if (state.texture?.width === width && state.texture?.height === height) {
    return state.texture;
  }
  state.texture?.destroy?.();
  const usageFlags =
    typeof GPUTextureUsage !== "undefined"
      ? GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT
      : 0x04 | 0x02 | 0x10;
  state.texture = device.createTexture({
    size: { width, height },
    format: "rgba8unorm",
    usage: usageFlags,
  });
  return state.texture;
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
    getStatus: () => ({ supported: false, backend: "dom", reason, uploadedCount: 0 }),
    requestPaint: () => {},
    markDirty: () => {},
    setPS1Enabled: () => {},
    dispose: () => {},
  };
}

function createCanvasShell(appEl, uiLayerEl) {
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

  return { canvas, syncLayerCssSize, unwrapCanvasFromDom };
}

function wireLifecycle({
  appEl,
  uiLayerEl,
  canvas,
  syncLayerCssSize,
  unwrapCanvasFromDom,
  backend,
  watchdogMs,
  onUpload,
  onDraw,
  onDisposeGpu,
  onPs1Change,
  onBindFallback,
  onBeforeFirstFrame,
  onAfterFirstFrame,
  onFallback,
}) {
  let active = true;
  let statusReason = "active";
  const diag = {
    paintCount: 0,
    uploadedCount: 0,
    lastCaptureError: null,
    lastCaptureSize: null,
  };
  let needsUpload = true;
  let disposed = false;
  let firstFrameChecked = false;
  let watchdogId = 0;

  const useEventListener = typeof canvas.addEventListener === "function";

  const clearWatchdog = () => {
    if (watchdogId && typeof window !== "undefined" && typeof window.clearTimeout === "function") {
      window.clearTimeout(watchdogId);
    }
    watchdogId = 0;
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
    onDisposeGpu?.();
    unwrapCanvasFromDom();
  };

  const fallbackToDom = (reason, err) => {
    if (disposed) return;
    const snapshot = {
      backend,
      ...diag,
      canvasContent: canvas.content,
      hasOnpaint: "onpaint" in canvas,
      canvasSize: [canvas.width, canvas.height],
      layerSize: [uiLayerEl.offsetWidth, uiLayerEl.offsetHeight],
    };
    if (err) console.warn(`[ui-canvas] Falling back to DOM overlay (${reason}):`, snapshot, err);
    else console.warn(`[ui-canvas] Falling back to DOM overlay (${reason}):`, snapshot);
    teardownToDom(reason);
    onFallback?.(reason, err);
  };

  onBindFallback?.(fallbackToDom);

  const onPaint = (event) => {
    if (disposed) return;
    diag.paintCount += 1;
    const hasChanges =
      event?.changedElements === undefined ? true : event.changedElements.length > 0;
    const willUpload = needsUpload || hasChanges;
    const checkFirstFrame = !firstFrameChecked && (willUpload || diag.uploadedCount > 0);
    let openedScopes = false;

    if (checkFirstFrame && onBeforeFirstFrame) {
      openedScopes = Boolean(onBeforeFirstFrame());
    }

    let uploadedThisPaint = false;
    if (willUpload) {
      try {
        const uploaded = onUpload(diag, diag.paintCount >= 3);
        if (uploaded) {
          needsUpload = false;
          uploadedThisPaint = true;
          diag.uploadedCount += 1;
          clearWatchdog();
        }
      } catch (err) {
        if (openedScopes) onAfterFirstFrame?.({ didRender: false, aborted: true });
        fallbackToDom("upload-error", err);
        return;
      }
    }

    try {
      onDraw();
    } catch (err) {
      if (openedScopes) onAfterFirstFrame?.({ didRender: false, aborted: true });
      fallbackToDom("draw-error", err);
      return;
    }

    if (checkFirstFrame) {
      const didRender = uploadedThisPaint || diag.uploadedCount > 0;
      if (didRender) firstFrameChecked = true;
      if (openedScopes || didRender) {
        onAfterFirstFrame?.({ didRender, aborted: false });
      }
    }

    try {
      canvas.updateElementGeometry(uiLayerEl, {
        canvasTransform: computeCanvasTransform(canvas, uiLayerEl, FULLSCREEN_MVP),
      });
    } catch {
      // Ignore transient layout errors before first paint
    }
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

  return {
    get supported() {
      return active;
    },
    canvas,
    isSupported: () => active,
    getStatus: () => ({
      supported: active,
      backend: active ? backend : "dom",
      reason: statusReason,
      ...diag,
    }),
    requestPaint: () => {
      if (!disposed) canvas.requestPaint();
    },
    markDirty: () => {
      if (disposed) return;
      needsUpload = true;
      canvas.requestPaint();
    },
    setPS1Enabled: (enabled) => {
      if (disposed) return;
      onPs1Change(Boolean(enabled));
      canvas.requestPaint();
    },
    dispose: () => teardownToDom("disposed"),
  };
}

async function tryInitWebGPUUiCanvas({
  appEl,
  uiLayerEl,
  pixelHeight,
  ps1Enabled,
  watchdogMs,
  onFallback,
}) {
  if (typeof navigator === "undefined" || !navigator.gpu) return null;

  const shell = createCanvasShell(appEl, uiLayerEl);
  let device = null;
  let uniformBuffer = null;
  const textureState = { texture: null };
  let triggerFallback = null;
  let onUncapturedError = null;
  let isCleanedUp = false;

  const cleanupDevice = () => {
    if (isCleanedUp) return;
    isCleanedUp = true;
    if (onUncapturedError && device?.removeEventListener) {
      device.removeEventListener("uncapturederror", onUncapturedError);
    }
    textureState.texture?.destroy?.();
    textureState.texture = null;
    uniformBuffer?.destroy?.();
    uniformBuffer = null;
    device?.destroy?.();
  };

  try {
    const context = shell.canvas.getContext("webgpu");
    if (!context) {
      shell.unwrapCanvasFromDom();
      return null;
    }

    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      shell.unwrapCanvasFromDom();
      return null;
    }

    device = await adapter.requestDevice();
    if (!device?.queue || typeof device.queue.drawElementImageToTexture !== "function") {
      cleanupDevice();
      shell.unwrapCanvasFromDom();
      return null;
    }

    const format =
      typeof navigator.gpu.getPreferredCanvasFormat === "function"
        ? navigator.gpu.getPreferredCanvasFormat()
        : "bgra8unorm";

    context.configure({ device, format, alphaMode: "premultiplied" });

    const shaderModule = device.createShaderModule({ code: WGSL_UI_SHADER });
    if (typeof shaderModule?.getCompilationInfo === "function") {
      const info = await shaderModule.getCompilationInfo();
      const errors = (info?.messages || []).filter((m) => m.type === "error");
      if (errors.length > 0) {
        console.warn("[ui-canvas] WGSL shader compilation error; trying WebGL2:", errors);
        cleanupDevice();
        shell.unwrapCanvasFromDom();
        return null;
      }
    }

    const pipelineDesc = {
      layout: "auto",
      vertex: { module: shaderModule, entryPoint: "vs_main" },
      fragment: {
        module: shaderModule,
        entryPoint: "fs_main",
        targets: [
          {
            format,
            blend: {
              color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
            },
          },
        ],
      },
      primitive: { topology: "triangle-strip" },
    };

    const pipeline =
      typeof device.createRenderPipelineAsync === "function"
        ? await device.createRenderPipelineAsync(pipelineDesc)
        : device.createRenderPipeline(pipelineDesc);

    const uniformData = new Float32Array(4);
    const uniformUsage =
      typeof GPUBufferUsage !== "undefined"
        ? GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        : 0x40 | 0x08;
    uniformBuffer = device.createBuffer({ size: 16, usage: uniformUsage });

    const sampler = device.createSampler({
      magFilter: "nearest",
      minFilter: "linear",
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
    });

    const maxDim = device.limits?.maxTextureDimension2D || 4096;
    let bindGroup = null;
    let ps1Active = Boolean(ps1Enabled);
    let uploadMode = null; // null | "dict" | "positional"

    onUncapturedError = (event) => {
      const err = event?.error || event;
      triggerFallback?.("webgpu-uncaptured-error", err);
    };
    device.addEventListener?.("uncapturederror", onUncapturedError);

    if (device.lost && typeof device.lost.then === "function") {
      device.lost.then((info) => {
        if (isCleanedUp || info?.reason === "destroyed") return;
        triggerFallback?.("webgpu-device-lost", info);
      });
    }

    const rebuildBindGroup = (tex) => {
      bindGroup = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: uniformBuffer } },
          { binding: 1, resource: sampler },
          { binding: 2, resource: tex.createView() },
        ],
      });
    };

    const drawElementToTex = (tex, width, height) => {
      if (uploadMode === "positional") {
        device.queue.drawElementImageToTexture(
          uiLayerEl,
          { texture: tex },
          { width, height }
        );
        return;
      }
      try {
        device.queue.drawElementImageToTexture(
          { source: uiLayerEl },
          { texture: tex, size: { width, height } }
        );
        uploadMode = "dict";
      } catch (err) {
        if (uploadMode === null && err instanceof TypeError) {
          device.queue.drawElementImageToTexture(
            uiLayerEl,
            { texture: tex },
            { width, height }
          );
          uploadMode = "positional";
          return;
        }
        throw err;
      }
    };

    const canUseScopes =
      typeof device.pushErrorScope === "function" &&
      typeof device.popErrorScope === "function";

    return wireLifecycle({
      appEl,
      uiLayerEl,
      canvas: shell.canvas,
      syncLayerCssSize: shell.syncLayerCssSize,
      unwrapCanvasFromDom: shell.unwrapCanvasFromDom,
      backend: "webgpu",
      watchdogMs,
      onBindFallback: (fn) => {
        triggerFallback = fn;
      },
      onFallback,
      onBeforeFirstFrame: () => {
        if (!canUseScopes) return false;
        device.pushErrorScope("validation");
        device.pushErrorScope("out-of-memory");
        return true;
      },
      onAfterFirstFrame: ({ didRender, aborted }) => {
        if (!canUseScopes) return;
        const oomPromise = device.popErrorScope();
        const valPromise = device.popErrorScope();
        if (aborted || !didRender) {
          oomPromise?.catch?.(() => {});
          valPromise?.catch?.(() => {});
          return;
        }
        Promise.all([valPromise, oomPromise])
          .then(([valErr, oomErr]) => {
            if (isCleanedUp) return;
            const gpuErr = valErr || oomErr;
            if (gpuErr) {
              triggerFallback?.("webgpu-validation-error", gpuErr);
            }
          })
          .catch(() => {});
      },
      onUpload: (diag, allowFallbackSize) => {
        let size = getElementImageSize(shell.canvas, uiLayerEl, diag);
        if (!size && allowFallbackSize) size = getFallbackBackingSize(shell.canvas, uiLayerEl);
        size = clampTextureSize(size, maxDim);
        if (!size) return false;
        const prevTex = textureState.texture;
        const tex = ensureElementTextureWebGPU(device, textureState, size.width, size.height);
        if (tex !== prevTex || !bindGroup) rebuildBindGroup(tex);
        drawElementToTex(tex, size.width, size.height);
        return true;
      },
      onDraw: () => {
        if (!bindGroup || !textureState.texture) return;
        uniformData[0] = Math.max(1, shell.canvas.width);
        uniformData[1] = Math.max(1, shell.canvas.height);
        uniformData[2] = pixelHeight;
        uniformData[3] = ps1Active ? 1.0 : 0.0;
        device.queue.writeBuffer(uniformBuffer, 0, uniformData);

        const encoder = device.createCommandEncoder();
        const view = context.getCurrentTexture().createView();
        const passEncoder = encoder.beginRenderPass({
          colorAttachments: [
            {
              view,
              clearValue: { r: 0, g: 0, b: 0, a: 0 },
              loadOp: "clear",
              storeOp: "store",
            },
          ],
        });
        passEncoder.setPipeline(pipeline);
        passEncoder.setBindGroup(0, bindGroup);
        passEncoder.draw(4);
        passEncoder.end();
        device.queue.submit([encoder.finish()]);
      },
      onDisposeGpu: cleanupDevice,
      onPs1Change: (enabled) => {
        ps1Active = enabled;
      },
    });
  } catch (err) {
    console.warn("[ui-canvas] WebGPU HTML-in-Canvas init failed; trying WebGL2:", err);
    cleanupDevice();
    shell.unwrapCanvasFromDom();
    return null;
  }
}

function tryInitWebGL2UiCanvas({ appEl, uiLayerEl, pixelHeight, ps1Enabled, watchdogMs }) {
  const shell = createCanvasShell(appEl, uiLayerEl);
  const gl = shell.canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
  });
  if (!gl || typeof gl.texElementSubImage2D !== "function") {
    shell.unwrapCanvasFromDom();
    return createNoopController("no-webgl2-tex-element");
  }

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    shell.unwrapCanvasFromDom();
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
    shell.unwrapCanvasFromDom();
    return createNoopController("shader-link-failed");
  }

  const quadBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]),
    gl.STATIC_DRAW
  );

  const aPosLoc = gl.getAttribLocation(program, "aPos");
  const uTexLoc = gl.getUniformLocation(program, "uTex");
  const uResolutionLoc = gl.getUniformLocation(program, "uResolution");
  const uPixelHeightLoc = gl.getUniformLocation(program, "uPixelHeight");
  const uPs1EnabledLoc = gl.getUniformLocation(program, "uPs1Enabled");

  const texture = gl.createTexture();
  const textureState = { width: 0, height: 0 };
  const maxTexSize =
    (typeof gl.getParameter === "function" && gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
  const noError = gl.NO_ERROR ?? 0;
  let ps1Active = Boolean(ps1Enabled);
  let triggerFallback = null;

  const onContextLost = (e) => {
    e?.preventDefault?.();
    triggerFallback?.("webgl-context-lost");
  };
  shell.canvas.addEventListener?.("webglcontextlost", onContextLost);

  return wireLifecycle({
    appEl,
    uiLayerEl,
    canvas: shell.canvas,
    syncLayerCssSize: shell.syncLayerCssSize,
    unwrapCanvasFromDom: shell.unwrapCanvasFromDom,
    backend: "webgl2",
    watchdogMs,
    onBindFallback: (fn) => {
      triggerFallback = fn;
    },
    onBeforeFirstFrame: () => {
      if (typeof gl.getError !== "function") return false;
      for (let i = 0; i < 8; i += 1) {
        if (gl.getError() === noError) break;
      }
      return true;
    },
    onAfterFirstFrame: ({ didRender, aborted }) => {
      if (aborted || !didRender || typeof gl.getError !== "function") return;
      const err = gl.getError();
      if (err && err !== noError) {
        triggerFallback?.(`webgl-gl-error-${err}`);
      }
    },
    onUpload: (diag, allowFallbackSize) =>
      uploadElementWebGL(
        gl,
        shell.canvas,
        texture,
        uiLayerEl,
        textureState,
        diag,
        allowFallbackSize,
        maxTexSize
      ),
    onDraw: () => {
      gl.viewport(0, 0, shell.canvas.width, shell.canvas.height);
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
      gl.uniform2f(uResolutionLoc, Math.max(1, shell.canvas.width), Math.max(1, shell.canvas.height));
      gl.uniform1f(uPixelHeightLoc, pixelHeight);
      gl.uniform1f(uPs1EnabledLoc, ps1Active ? 1.0 : 0.0);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    onDisposeGpu: () => {
      shell.canvas.removeEventListener?.("webglcontextlost", onContextLost);
      gl.deleteTexture(texture);
      gl.deleteBuffer(quadBuffer);
      gl.deleteProgram(program);
    },
    onPs1Change: (enabled) => {
      ps1Active = enabled;
    },
  });
}

/**
 * Mount `#skate-ui-layer` inside a WebGPU-first HTML-in-Canvas overlay (falling
 * back automatically to WebGL2 HTML-in-Canvas, then standard DOM overlays) so
 * every UI screen receives the PS1 pixelation, 4x4 Bayer ordered dither, RGB555
 * quantization, and subtle CRT scanlines with full DOM interactivity & a11y.
 */
export async function createPS1UiCanvas({
  appEl,
  uiLayerEl,
  pixelHeight = 400,
  ps1Enabled = true,
  watchdogMs = 3000,
} = {}) {
  if (!appEl || !uiLayerEl || !isHtmlInCanvasSupported()) {
    return createNoopController("unsupported");
  }

  let externallyDisposed = false;
  let lastPs1Enabled = Boolean(ps1Enabled);
  let activeCtrl = createNoopController("initializing");

  const startWebGL2Fallback = () => {
    if (externallyDisposed) return;
    activeCtrl = tryInitWebGL2UiCanvas({
      appEl,
      uiLayerEl,
      pixelHeight,
      ps1Enabled: lastPs1Enabled,
      watchdogMs,
    });
  };

  const gpuCtrl = await tryInitWebGPUUiCanvas({
    appEl,
    uiLayerEl,
    pixelHeight,
    ps1Enabled: lastPs1Enabled,
    watchdogMs,
    onFallback: startWebGL2Fallback,
  });

  if (gpuCtrl) {
    activeCtrl = gpuCtrl;
  } else {
    startWebGL2Fallback();
  }

  return {
    get supported() {
      return activeCtrl.supported;
    },
    get canvas() {
      return activeCtrl.canvas;
    },
    isSupported: () => activeCtrl.isSupported(),
    getStatus: () => activeCtrl.getStatus(),
    requestPaint: () => activeCtrl.requestPaint(),
    markDirty: () => activeCtrl.markDirty(),
    setPS1Enabled: (enabled) => {
      lastPs1Enabled = Boolean(enabled);
      activeCtrl.setPS1Enabled(lastPs1Enabled);
    },
    dispose: () => {
      externallyDisposed = true;
      activeCtrl.dispose();
    },
  };
}
