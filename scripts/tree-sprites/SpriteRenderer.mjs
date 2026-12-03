/* global window, document */
// 숨김 BrowserWindow 안에서 실행되는 렌더링 모듈.
// glTF 나무 모델을 직교 카메라로 여러 방위에서 렌더링해 straight alpha RGBA 아틀라스를 만든다.
import {
  Box3,
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  NoToneMapping,
  OrthographicCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const BASE_BAND_RATIO = 0.02; // 밑동 위치 추정에 쓰는 최하단 높이 비율
const DILATE_PASSES = 4; // 투명 영역으로 가장자리 색을 번지게 하는 픽셀 수
const ALPHA_CUTOFF = 0.5; // BLEND 재질을 cutout 으로 바꿀 때의 기준값
const CAMERA_DISTANCE = 100;
const LEAF_ALPHA_MIN = 0.9;
const LUMA_KEY_THRESHOLD = 0.02; // 선형 RGB 최대 채널 기준(sRGB 약 38/255)

const SRGB_TO_LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;

  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

const linearToSrgbByte = (value) => {
  const c = Math.min(Math.max(value, 0), 1);
  const encoded = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;

  return Math.round(encoded * 255);
};

// 루트 아래 최상위 노드가 여러 개면(변형 a/b/c 가 나란히 놓인 파일) 하나만 고른다.
const pickVariant = (root, variantName) => {
  const candidates = root.children.filter((child) => {
    let hasMesh = false;

    child.traverse((node) => {
      if (node.isMesh) {
        hasMesh = true;
      }
    });

    return hasMesh;
  });

  if (variantName) {
    const found = candidates.find((child) => child.name === variantName);

    if (!found) {
      throw new Error(
        `변형 노드 "${variantName}" 를 찾을 수 없습니다. 후보: ${candidates.map((c) => c.name).join(', ')}`,
      );
    }

    return { picked: found, candidates };
  }

  // 지정이 없으면 가장 키가 큰 변형을 고른다.
  const measured = candidates.map((child) => {
    const box = new Box3().setFromObject(child);

    return { child, height: box.max.y - box.min.y };
  });

  measured.sort((a, b) => b.height - a.height);

  return { picked: measured[0].child, candidates };
};

const collectWorldVertices = (object) => {
  const chunks = [];
  let total = 0;
  const point = new Vector3();

  object.updateWorldMatrix(true, true);
  object.traverse((node) => {
    if (!node.isMesh) {
      return;
    }

    const position = node.geometry.getAttribute('position');
    const chunk = new Float32Array(position.count * 3);

    for (let i = 0; i < position.count; i += 1) {
      point.fromBufferAttribute(position, i).applyMatrix4(node.matrixWorld);
      chunk[i * 3] = point.x;
      chunk[i * 3 + 1] = point.y;
      chunk[i * 3 + 2] = point.z;
    }
    chunks.push(chunk);
    total += position.count;
  });

  const vertices = new Float32Array(total * 3);
  let offset = 0;

  for (const chunk of chunks) {
    vertices.set(chunk, offset);
    offset += chunk.length;
  }

  return vertices;
};

// 최하단 띠에 있는 정점의 xz 평균을 밑동 위치로 본다.
const estimateTrunkBase = (vertices) => {
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 1; i < vertices.length; i += 3) {
    minY = Math.min(minY, vertices[i]);
    maxY = Math.max(maxY, vertices[i]);
  }

  const bandTop = minY + (maxY - minY) * BASE_BAND_RATIO;
  let sumX = 0;
  let sumZ = 0;
  let count = 0;

  for (let i = 0; i < vertices.length; i += 3) {
    if (vertices[i + 1] <= bandTop) {
      sumX += vertices[i];
      sumZ += vertices[i + 2];
      count += 1;
    }
  }

  return { x: sumX / count, y: minY, z: sumZ / count, height: maxY - minY };
};

// glTF 원본에서 재질 이름 → (alphaMode, baseColor 이미지 정보) 를 찾는다.
const describeSourceMaterials = (json) => {
  const result = new Map();

  for (const definition of json.materials ?? []) {
    const textureIndex = definition.pbrMetallicRoughness?.baseColorTexture?.index;
    const image = textureIndex === undefined ? null : json.images?.[json.textures?.[textureIndex]?.source];

    result.set(definition.name, {
      alphaMode: definition.alphaMode ?? 'OPAQUE',
      imageName: image?.name ?? '',
      imageMime: image?.mimeType ?? (image?.uri?.match(/\.jpe?g$/i) ? 'image/jpeg' : ''),
    });
  }

  return result;
};

// 알파가 빠진 JPEG(검은 배경) 잎 텍스처용: 밝기가 기준 미만인 텍셀을 알파 0 으로 본다.
const applyLumaKey = (material) => {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      [
        '#include <map_fragment>',
        '#ifdef USE_MAP',
        '  float lumaKeyPeak = max( max( sampledDiffuseColor.r, sampledDiffuseColor.g ), sampledDiffuseColor.b );',
        `  diffuseColor.a *= step( ${LUMA_KEY_THRESHOLD.toFixed(4)}, lumaKeyPeak );`,
        '#endif',
      ].join('\n'),
    );
  };
  material.customProgramCacheKey = () => 'luma-key';
};

const shouldLumaKey = (mode, source) => {
  if (mode === 'on') {
    return Boolean(source) && source.alphaMode !== 'OPAQUE';
  }

  if (mode === 'off' || !source) {
    return false;
  }

  return (
    source.alphaMode !== 'OPAQUE' && source.imageMime === 'image/jpeg' && /alpha/i.test(source.imageName)
  );
};

// 재질을 점검·보정한다. 반환값은 보고용 요약.
const prepareMaterials = (object, anisotropy, sourceMaterials, lumaKeyMode) => {
  const summary = new Map();

  object.traverse((node) => {
    if (!node.isMesh) {
      return;
    }

    const materials = Array.isArray(node.material) ? node.material : [node.material];

    for (const material of materials) {
      if (summary.has(material.uuid)) {
        continue;
      }

      const before = {
        name: material.name,
        transparent: material.transparent,
        alphaTest: material.alphaTest,
        doubleSided: material.side === DoubleSide,
        hasMap: Boolean(material.map),
      };

      // BLEND 는 정렬 문제로 잎이 뒤섞이므로 cutout 으로 바꾼다. 텍스처에 알파가 없으면 결과적으로 불투명.
      if (material.transparent) {
        material.transparent = false;
        material.depthWrite = true;
        material.alphaTest = ALPHA_CUTOFF;
      }

      material.opacity = 1;
      material.side = DoubleSide;

      const source = sourceMaterials.get(material.name);
      const lumaKey = shouldLumaKey(lumaKeyMode, source);

      if (lumaKey) {
        material.alphaTest = ALPHA_CUTOFF;
        applyLumaKey(material);
      }

      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
        if (material[key]) {
          material[key].anisotropy = anisotropy;
          material[key].needsUpdate = true;
        }
      }
      material.needsUpdate = true;
      summary.set(material.uuid, { ...before, source, lumaKey, finalAlphaTest: material.alphaTest });
    }
  });

  return [...summary.values()];
};

const getViewBasis = (azimuth, pitch) => {
  const toCamera = new Vector3(
    Math.sin(azimuth) * Math.cos(pitch),
    Math.sin(pitch),
    Math.cos(azimuth) * Math.cos(pitch),
  );
  const right = new Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth));
  const up = new Vector3().crossVectors(toCamera, right);

  return { toCamera, right, up };
};

const measureViewExtents = (vertices, basis) => {
  const { right, up } = basis;
  let maxAbsX = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < vertices.length; i += 3) {
    const x = vertices[i] * right.x + vertices[i + 2] * right.z;
    const y = vertices[i] * up.x + vertices[i + 1] * up.y + vertices[i + 2] * up.z;

    maxAbsX = Math.max(maxAbsX, Math.abs(x));
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }

  return { maxAbsX, minX, maxX, minY, maxY };
};

// 모든 방위에서 공통인 프레임(같은 스케일·같은 기준선)을 계산한다. 밑동(원점)은 가로 중앙.
const computeSharedFrame = (extentsList, cellAspect, padding) => {
  const halfWidthRaw = Math.max(...extentsList.map((e) => e.maxAbsX));
  const bottomRaw = Math.min(...extentsList.map((e) => e.minY));
  const topRaw = Math.max(...extentsList.map((e) => e.maxY));
  const heightRaw = topRaw - bottomRaw;
  let halfWidth = halfWidthRaw + heightRaw * padding;
  let bottom = bottomRaw - heightRaw * padding;
  let top = topRaw + heightRaw * padding;
  const frameAspect = (halfWidth * 2) / (top - bottom);

  if (frameAspect < cellAspect) {
    halfWidth = ((top - bottom) * cellAspect) / 2;
  } else {
    // 너무 넓으면 위쪽만 늘려 밑동 기준선을 유지한다.
    top = bottom + (halfWidth * 2) / cellAspect;
  }

  return { halfWidth, bottom, top };
};

const createRenderer = (width, height) => {
  const canvas = document.createElement('canvas');
  const renderer = new WebGLRenderer({
    canvas,
    antialias: false,
    alpha: true,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
  });

  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.setClearColor(new Color(0, 0, 0), 0);

  return renderer;
};

// 고해상도 렌더를 ss×ss 상자 필터로 축소한다. 선형 공간에서 알파 가중 평균 → straight alpha.
const downsampleInto = (params) => {
  const { source, sourceWidth, sourceHeight, supersample, atlas, atlasWidth, offsetX, coverage } = params;
  const cellWidth = sourceWidth / supersample;
  const cellHeight = sourceHeight / supersample;
  const sampleCount = supersample * supersample;

  for (let y = 0; y < cellHeight; y += 1) {
    for (let x = 0; x < cellWidth; x += 1) {
      let sumA = 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;

      for (let sy = 0; sy < supersample; sy += 1) {
        // readPixels 는 아래→위 순서이므로 뒤집는다.
        const srcY = sourceHeight - 1 - (y * supersample + sy);

        for (let sx = 0; sx < supersample; sx += 1) {
          const index = (srcY * sourceWidth + x * supersample + sx) * 4;
          const alpha = source[index + 3] / 255;

          if (alpha === 0) {
            continue;
          }

          sumA += alpha;
          sumR += SRGB_TO_LINEAR[source[index]] * alpha;
          sumG += SRGB_TO_LINEAR[source[index + 1]] * alpha;
          sumB += SRGB_TO_LINEAR[source[index + 2]] * alpha;
        }
      }

      const outIndex = (y * atlasWidth + offsetX + x) * 4;

      if (sumA === 0) {
        atlas[outIndex + 3] = 0;
        continue;
      }

      atlas[outIndex] = linearToSrgbByte(sumR / sumA);
      atlas[outIndex + 1] = linearToSrgbByte(sumG / sumA);
      atlas[outIndex + 2] = linearToSrgbByte(sumB / sumA);
      atlas[outIndex + 3] = Math.round((sumA / sampleCount) * 255);
      coverage[y * atlasWidth + offsetX + x] = 1;
    }
  }
};

// 거의 불투명하고 초록 계열인 픽셀의 선형 평균을 잎 색으로 본다. 없으면 전체 평균.
const measureLeafColor = (atlas) => {
  const accumulate = (predicate) => {
    let r = 0;
    let g = 0;
    let b = 0;
    let count = 0;

    for (let i = 0; i < atlas.length; i += 4) {
      if (atlas[i + 3] / 255 < LEAF_ALPHA_MIN || !predicate(atlas[i], atlas[i + 1], atlas[i + 2])) {
        continue;
      }

      r += SRGB_TO_LINEAR[atlas[i]];
      g += SRGB_TO_LINEAR[atlas[i + 1]];
      b += SRGB_TO_LINEAR[atlas[i + 2]];
      count += 1;
    }

    return { r, g, b, count };
  };

  let result = accumulate((r, g, b) => g >= r && g >= b);

  if (result.count === 0) {
    result = accumulate(() => true);
  }

  return {
    r: linearToSrgbByte(result.r / result.count),
    g: linearToSrgbByte(result.g / result.count),
    b: linearToSrgbByte(result.b / result.count),
  };
};

// 투명 픽셀의 RGB 를 이웃 색으로 몇 픽셀 번지게 하고, 나머지는 잎 평균색으로 채운다(알파는 0 유지).
const fillTransparentColor = (params) => {
  const { atlas, coverage, atlasWidth, atlasHeight, cellWidth, leafColor } = params;
  let current = coverage;

  for (let pass = 0; pass < DILATE_PASSES; pass += 1) {
    const next = current.slice();

    for (let y = 0; y < atlasHeight; y += 1) {
      for (let x = 0; x < atlasWidth; x += 1) {
        const index = y * atlasWidth + x;

        if (current[index]) {
          continue;
        }

        const cellStart = Math.floor(x / cellWidth) * cellWidth;
        let r = 0;
        let g = 0;
        let b = 0;
        let count = 0;
        const neighbors = [
          [x - 1, y],
          [x + 1, y],
          [x, y - 1],
          [x, y + 1],
        ];

        for (const [nx, ny] of neighbors) {
          if (nx < cellStart || nx >= cellStart + cellWidth || ny < 0 || ny >= atlasHeight) {
            continue;
          }

          const neighborIndex = ny * atlasWidth + nx;

          if (!current[neighborIndex]) {
            continue;
          }

          r += atlas[neighborIndex * 4];
          g += atlas[neighborIndex * 4 + 1];
          b += atlas[neighborIndex * 4 + 2];
          count += 1;
        }

        if (count > 0) {
          atlas[index * 4] = Math.round(r / count);
          atlas[index * 4 + 1] = Math.round(g / count);
          atlas[index * 4 + 2] = Math.round(b / count);
          next[index] = 1;
        }
      }
    }
    current = next;
  }

  for (let index = 0; index < current.length; index += 1) {
    if (!current[index]) {
      atlas[index * 4] = leafColor.r;
      atlas[index * 4 + 1] = leafColor.g;
      atlas[index * 4 + 2] = leafColor.b;
    }
  }
};

const renderTreeSprites = async (options) => {
  const { modelUrl, variant, cellWidth, cellHeight, cellCount, pitchDeg, supersample, padding, lumaKeyMode } =
    options;

  if (!Number.isInteger(cellCount) || cellCount < 1) {
    throw new Error(`--cells 는 1 이상의 정수여야 합니다 (받은 값: ${cellCount}).`);
  }

  const pitch = (pitchDeg * Math.PI) / 180;
  const sourceWidth = cellWidth * supersample;
  const sourceHeight = cellHeight * supersample;
  const renderer = createRenderer(sourceWidth, sourceHeight);
  const gltf = await new GLTFLoader().loadAsync(modelUrl);
  const { picked, candidates } = pickVariant(gltf.scene, variant);
  const materials = prepareMaterials(
    picked,
    renderer.capabilities.getMaxAnisotropy(),
    describeSourceMaterials(gltf.parser.json),
    lumaKeyMode ?? 'auto',
  );
  const pivot = new Group();
  const scene = new Scene();

  scene.add(pivot);
  pivot.add(picked);

  const rawVertices = collectWorldVertices(picked);
  const base = estimateTrunkBase(rawVertices);

  // 밑동이 원점에 오도록 옮긴다.
  pivot.position.set(-base.x, -base.y, -base.z);

  const vertices = collectWorldVertices(picked);

  // 방위는 도 단위로 반올림 없이 계산·저장한다. 앱은 360 / cellCount 등간격을 1e-6° 오차로 검사하므로
  // 정수로 반올림하면 360 의 약수가 아닌 셀 수(예: 7)에서 카탈로그가 무효가 된다.
  const azimuthsDeg = Array.from({ length: cellCount }, (_, i) => (i * 360) / cellCount);
  const azimuths = azimuthsDeg.map((degrees) => (degrees * Math.PI) / 180);
  const bases = azimuths.map((azimuth) => getViewBasis(azimuth, pitch));
  const extentsList = bases.map((basis) => measureViewExtents(vertices, basis));
  const frame = computeSharedFrame(extentsList, cellWidth / cellHeight, padding);
  const camera = new OrthographicCamera(
    -frame.halfWidth,
    frame.halfWidth,
    frame.top,
    frame.bottom,
    0.1,
    CAMERA_DISTANCE * 2,
  );
  const hemisphere = new HemisphereLight(0xe6edf5, 0x5c5444, 2.2);
  const sun = new DirectionalLight(0xfffaf2, 1.4);
  const atlasWidth = cellWidth * cellCount;
  const atlas = new Uint8Array(atlasWidth * cellHeight * 4);
  const coverage = new Uint8Array(atlasWidth * cellHeight);
  const source = new Uint8Array(sourceWidth * sourceHeight * 4);
  const gl = renderer.getContext();

  scene.add(hemisphere);
  scene.add(sun);
  scene.add(sun.target);

  for (let i = 0; i < cellCount; i += 1) {
    const { toCamera, right } = bases[i];

    camera.position.copy(toCamera).multiplyScalar(CAMERA_DISTANCE);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();

    // 방향광은 카메라 기준으로 고정(좌상단 앞쪽)해 모든 방위가 같은 조명을 받게 한다.
    sun.position
      .copy(toCamera)
      .multiplyScalar(0.7)
      .addScaledVector(right, -0.6)
      .add(new Vector3(0, 1, 0))
      .multiplyScalar(10);

    renderer.render(scene, camera);
    gl.readPixels(0, 0, sourceWidth, sourceHeight, gl.RGBA, gl.UNSIGNED_BYTE, source);
    downsampleInto({
      source,
      sourceWidth,
      sourceHeight,
      supersample,
      atlas,
      atlasWidth,
      offsetX: i * cellWidth,
      coverage,
    });
  }

  const leafColor = measureLeafColor(atlas);

  fillTransparentColor({ atlas, coverage, atlasWidth, atlasHeight: cellHeight, cellWidth, leafColor });

  const treeWidth = Math.max(...extentsList.map((e) => e.maxX - e.minX));
  const frameWidth = frame.halfWidth * 2;
  const frameHeight = frame.top - frame.bottom;

  renderer.dispose();

  return {
    rgba: atlas,
    meta: {
      variant: picked.name,
      variantCandidates: candidates.map((c) => c.name),
      vertexCount: vertices.length / 3,
      materials,
      atlasWidth,
      atlasHeight: cellHeight,
      cellCount,
      cellWidth,
      cellHeight,
      pitchDeg,
      azimuthsDeg,
      treeHeight: base.height,
      treeWidth,
      treeAspect: treeWidth / base.height,
      cellWorldWidth: frameWidth,
      cellWorldHeight: frameHeight,
      anchor: { u: 0.5, v: frame.top / frameHeight },
      leafColor,
    },
  };
};

window.renderTreeSprites = renderTreeSprites;
window.spriteRendererReady = true;
