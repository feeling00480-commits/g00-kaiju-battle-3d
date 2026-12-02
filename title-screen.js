/**
 * G -0.0 Animated Storm-Clouds Title Screen Renderer (WebGL2)
 * Extracts the exact white brushstroke "G -0.0" calligraphy from the user's artwork
 * and renders living, drifting, billowing golden-amber & Cherenkov-blue storm clouds behind it!
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.G00TitleScreen = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VS = `#version 300 es
  precision highp float;
  out vec2 vUV;
  void main() {
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    vUV = vec2(p.x, 1.0 - p.y);
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
  }`;

  const FS = `#version 300 es
  precision highp float;
  in vec2 vUV;
  uniform sampler2D uTitleTex;
  uniform float uTime;
  uniform vec2 uRes;
  uniform float uTexReady;
  uniform float uLogoScale;
  uniform float uLogoOffsetY;
  out vec4 outColor;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 6; i++) {
      v += a * noise(p);
      p = rot * p * 2.04 + vec2(17.1, 31.7);
      a *= 0.50;
    }
    return v;
  }

  // Extract pure crisp white brushstroke G -0.0 calligraphy mask from reference artwork!
  float sampleLogoMask(vec2 uv) {
    if (uv.x < 0.13 || uv.x > 0.88 || uv.y < 0.18 || uv.y > 0.84) return 0.0;
    vec3 c = texture(uTitleTex, uv).rgb;
    float minC = min(c.r, min(c.g, c.b));
    float maxC = max(c.r, max(c.g, c.b));
    float chroma = maxC - minC;
    return smoothstep(0.72, 0.90, minC) * (1.0 - smoothstep(0.09, 0.22, chroma));
  }

  void main() {
    float aspect = uRes.x / max(1.0, uRes.y);
    // Aspect-corrected cloud coordinates
    vec2 cp = (vUV - 0.5) * vec2(aspect, 1.0);
    float t = uTime;

    // Multi-layer Domain-Warped Drifting Storm Clouds (matching the exact golden-amber & storm-blue palette!)
    vec2 drift1 = vec2(-t * 0.065, -t * 0.014);
    vec2 drift2 = vec2(-t * 0.115, t * 0.018);
    vec2 warp = vec2(
      fbm(cp * 2.1 + drift1 + vec2(2.4, 1.3)),
      fbm(cp * 2.1 + drift2 + vec2(7.8, 5.1))
    );
    float cloudBase = fbm(cp * 2.6 + drift1 * 1.4 + warp * 1.15);
    float cloudBillow = fbm(cp * 4.8 + drift2 * 1.3 - warp * 0.75);
    float cloudDensity = clamp(cloudBase * 0.68 + cloudBillow * 0.42, 0.0, 1.0);

    // Spatial lighting zones faithfully reproducing the uploaded G -0.0 artwork:
    //  - Upper-left & Lower-center: Warm sunlit golden-ochre storm clouds
    //  - Upper-right: Iconic deep Cherenkov storm-blue rift glow!
    //  - Deep diagonal storm shadows: Dark slate-charcoal thunderheads
    float goldZoneUL = exp(-dot(vUV - vec2(0.18, 0.16), vUV - vec2(0.18, 0.16)) * 3.2);
    float goldZoneMid = exp(-dot(vUV - vec2(0.56, 0.62), vUV - vec2(0.56, 0.62)) * 3.8);
    float blueRiftUR = exp(-dot(vUV - vec2(0.80, 0.24), vUV - vec2(0.80, 0.24)) * 5.2);

    // Subtle slow breathing atmospheric storm pulse in the blue rift & golden clouds
    float bluePulse = 0.86 + 0.18 * sin(t * 0.95 + warp.x * 3.0);
    float goldPulse = 0.92 + 0.10 * sin(t * 0.65 - warp.y * 2.5);

    vec3 darkStorm = vec3(0.055, 0.075, 0.105);
    vec3 midUmber = vec3(0.28, 0.20, 0.12);
    vec3 warmOchre = vec3(0.76, 0.56, 0.27);
    vec3 brightGoldCloud = vec3(0.96, 0.83, 0.54);
    vec3 cherenkovBlue = vec3(0.06, 0.38, 0.74) * bluePulse;
    vec3 brightSkyBlue = vec3(0.22, 0.64, 0.95) * bluePulse;

    vec3 skyCol = mix(darkStorm, midUmber, smoothstep(0.26, 0.62, cloudDensity));
    float goldHighlight = smoothstep(0.42, 0.84, cloudDensity) * clamp(goldZoneUL * 1.25 + goldZoneMid * 0.95 + 0.22, 0.0, 1.25) * goldPulse;
    skyCol = mix(skyCol, warmOchre, clamp(goldHighlight * 0.85, 0.0, 1.0));
    skyCol = mix(skyCol, brightGoldCloud, smoothstep(0.62, 0.96, goldHighlight) * 0.82);

    // Blend the iconic upper-right electric storm-blue cloud break!
    float blueCloudBreak = blueRiftUR * (0.45 + 0.75 * smoothstep(0.30, 0.78, cloudBillow));
    skyCol = mix(skyCol, cherenkovBlue, clamp(blueCloudBreak * 0.95, 0.0, 0.92));
    skyCol += brightSkyBlue * smoothstep(0.55, 0.95, blueCloudBreak) * 0.42;

    // Subtle filmic dark vignette around screen edges & bottom menu readability gradient
    float vig = 1.0 - dot((vUV - 0.5) * vec2(1.15, 1.25), (vUV - 0.5) * vec2(1.15, 1.25)) * 0.55;
    skyCol *= clamp(vig, 0.35, 1.05);
    skyCol *= mix(1.0, 0.58, smoothstep(0.66, 0.98, vUV.y));

    // Composite Pixel-Exact White "G -0.0" Calligraphy Logo with gentle floating breath & passing foreground wisps!
    if (uTexReady > 0.5) {
      float refAspect = 4.0 / 3.0;
      vec2 luv = vUV - vec2(0.5, 0.5 - uLogoOffsetY);
      if (aspect > refAspect) {
        luv.x *= aspect / refAspect;
      } else {
        luv.y *= refAspect / aspect;
      }
      luv = luv / uLogoScale + 0.5;

      // Crisp logo mask + soft dark atmospheric drop-shadow so white brush strokes pop dramatically!
      float logo = sampleLogoMask(luv);
      float shadow = (
        sampleLogoMask(luv + vec2(0.004, -0.005)) +
        sampleLogoMask(luv + vec2(-0.004, -0.005)) +
        sampleLogoMask(luv + vec2(0.0, -0.009))
      ) * 0.33;

      skyCol *= (1.0 - shadow * 0.42 * (1.0 - logo));
      vec3 inkWhite = vec3(0.985, 0.985, 0.99);
      skyCol = mix(skyCol, inkWhite, logo);

      // Subtle translucent foreground mist wisp drifting across the sky & edges of the title
      float frontMist = smoothstep(0.64, 0.92, fbm(cp * 3.4 + vec2(-t * 0.14, t * 0.01) + warp * 0.5));
      skyCol = mix(skyCol, mix(warmOchre, vec3(0.90, 0.86, 0.78), 0.4), frontMist * 0.14);
    }

    outColor = vec4(clamp(skyCol, 0.0, 1.0), 1.0);
  }`;

  function createTitleRenderer(canvas, opts) {
    opts = opts || {};
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
    if (!gl) return { setVisible: () => {} };

    const comp = (t, s) => {
      const sh = gl.createShader(t);
      gl.shaderSource(sh, s);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, comp(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, comp(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    const vao = gl.createVertexArray();

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    let texReady = 0.0;
    const img = new Image();
    img.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      texReady = 1.0;
    };
    if (window.G00_TITLE_DATA_URI) {
      img.src = window.G00_TITLE_DATA_URI;
    }

    let visible = true;
    let rafId = 0;
    let startT = performance.now();

    function draw(now) {
      if (!visible) { rafId = 0; return; }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      const ch = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }

      gl.viewport(0, 0, cw, ch);
      gl.useProgram(prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(gl.getUniformLocation(prog, 'uTitleTex'), 0);
      gl.uniform1f(gl.getUniformLocation(prog, 'uTime'), (now - startT) * 0.001);
      gl.uniform2f(gl.getUniformLocation(prog, 'uRes'), cw, ch);
      gl.uniform1f(gl.getUniformLocation(prog, 'uTexReady'), texReady);
      gl.uniform1f(gl.getUniformLocation(prog, 'uLogoScale'), opts.logoScale || 0.88);
      gl.uniform1f(gl.getUniformLocation(prog, 'uLogoOffsetY'), opts.logoOffsetY !== undefined ? opts.logoOffsetY : 0.07);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      rafId = requestAnimationFrame(draw);
    }

    rafId = requestAnimationFrame(draw);

    return {
      setVisible(v) {
        visible = !!v;
        if (visible && !rafId) {
          rafId = requestAnimationFrame(draw);
        }
      }
    };
  }

  return { createTitleRenderer };
});
