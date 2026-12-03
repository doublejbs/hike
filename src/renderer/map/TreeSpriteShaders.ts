/*
 * 실사 나무 스프라이트 셰이더 (GLSL ES 3.00, three RawShaderMaterial — three가 색공간 변환 코드를 넣지 않는다).
 * 셀 선택·쿼드 배치 식은 util/TreeSpriteMath(selectSpriteCell·computeSpriteQuad·computeBillboardRight·compensateMipAlpha)와 같다.
 *
 * 좌표: 로컬 미터 (x 동, y 북, z 위). uMatrix = MapLibre mainMatrix × (원점 이동 · 미터→메르카토르 축척).
 * 색: 아틀라스와 MapLibre 프레임버퍼 모두 sRGB로 인코딩된 값을 그대로 다룬다(디코드·인코드 없음).
 */

export const TREE_SPRITE_VERTEX_SHADER = /* glsl */ `
precision highp float;
precision highp int;

uniform mat4 uMatrix;
/** 카메라 위치 (로컬 미터, xy) */
uniform vec2 uCamera;
/** 지형 과장 배율 (지형을 끄면 0) */
uniform float uExaggeration;
/** 밑동을 지면 아래로 묻는 깊이 (m) */
uniform float uSink;
/** x: 높이 1 m당 쿼드 폭, y: 높이 1 m당 쿼드 높이, z: 앵커 u, w: 앵커 v(위→아래) */
uniform vec4 uQuad;
uniform float uCellCount;
/** 셀 0의 방위 (라디안) */
uniform float uAzimuthStart;

/** 쿼드 모서리 (0–1, 왼쪽 아래 → 오른쪽 위) */
in vec2 position;
/** 동(m), 북(m), 원 고도(m), 나무 높이(m) */
in vec4 aPlacement;
/** 틴트 rgb, 회전 오프셋(라디안) */
in vec4 aAppearance;

out vec2 vUv;
out vec3 vTint;

const float TWO_PI = 6.283185307179586;

void main() {
  vec3 base = vec3(aPlacement.xy, aPlacement.z * uExaggeration - uSink);
  vec2 toCamera = uCamera - base.xy;
  float distanceToCamera = length(toCamera);
  vec2 direction = distanceToCamera > 1e-3 ? toCamera / distanceToCamera : vec2(0.0, -1.0);
  // 수직축 원통형 빌보드: 카메라를 향해 z축으로만 돈다. 오른쪽 = 시선 방향 × 위
  vec2 right = vec2(-direction.y, direction.x);
  // 스프라이트 방위 규약: 남쪽(모델 +Z) 0, 동쪽(모델 +X) 90°
  float viewAzimuth = atan(direction.x, -direction.y);
  float cellStep = TWO_PI / uCellCount;
  float cell = mod(floor((viewAzimuth - aAppearance.w - uAzimuthStart) / cellStep + 0.5), uCellCount);

  cell = min(cell, uCellCount - 1.0);

  float width = aPlacement.w * uQuad.x;
  float height = aPlacement.w * uQuad.y;
  vec2 horizontal = right * (position.x - uQuad.z) * width;
  float vertical = (position.y - (1.0 - uQuad.w)) * height;

  vUv = vec2((cell + position.x) / uCellCount, position.y);
  vTint = aAppearance.rgb;
  gl_Position = uMatrix * vec4(base.xy + horizontal, base.z + vertical, 1.0);
}
`;

export const TREE_SPRITE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
precision highp int;

uniform sampler2D uMap;
/** 아틀라스 픽셀 크기 */
uniform vec2 uTextureSize;
/** 이웃 셀 번짐을 막는 최대 밉 단계 */
uniform float uMaxLod;
uniform float uAlphaCutoff;
uniform float uAlphaMipScale;
/** 시간대 밝기 계수 */
uniform float uShade;
/** 골든아워 지평선 색조 */
uniform vec3 uLightTint;

in vec2 vUv;
in vec3 vTint;

out vec4 fragColor;

void main() {
  vec2 uvDx = dFdx(vUv);
  vec2 uvDy = dFdy(vUv);
  vec2 texelDx = uvDx * uTextureSize;
  vec2 texelDy = uvDy * uTextureSize;
  float lod = 0.5 * log2(max(max(dot(texelDx, texelDx), dot(texelDy, texelDy)), 1e-8));
  // 최대 밉을 넘으면 기울기를 줄여 그 단계에서 샘플링한다 (textureGrad라 이방성 필터는 유지)
  float gradientScale = exp2(min(uMaxLod - lod, 0.0));
  vec4 texel = textureGrad(uMap, vUv, uvDx * gradientScale, uvDy * gradientScale);
  // 축소된 밉일수록 알파를 키워 멀리서 잎이 얇아져 사라지지 않게 한다
  float alpha = texel.a * (1.0 + clamp(lod, 0.0, uMaxLod) * uAlphaMipScale);

  if (alpha < uAlphaCutoff) {
    discard;
  }

  // 알파 컷아웃 후 불투명으로 쓴다 (프리멀티플라이 캔버스에 알파 1, 블렌딩 없음 → 정렬 불필요)
  fragColor = vec4(texel.rgb * vTint * uLightTint * uShade, 1.0);
}
`;
