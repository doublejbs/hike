import type { CustomLayerInterface, CustomRenderMethodInput, Map as MaplibreMap } from 'maplibre-gl';
import {
  BufferAttribute,
  Camera,
  ClampToEdgeWrapping,
  DoubleSide,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  NoColorSpace,
  RawShaderMaterial,
  Scene,
  Texture,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
} from 'three';
import type { IUniform } from 'three';
import { TreeSpecies } from '@renderer/model/TreeSpecies';
import type { TreeSpriteImages } from '@renderer/service/TreeSpriteAtlas';
import type { TreeSpriteBatch, TreeSpriteSpeciesBuffer } from '@renderer/util/TreeSpriteBatch';
import {
  APPEARANCE_STRIDE,
  PLACEMENT_STRIDE,
  computeMercatorUnitsPerMeter,
} from '@renderer/util/TreeSpriteBatch';
import type { TreeSpriteCatalog } from '@renderer/util/TreeSpriteCatalog';
import { TREE_SPECIES_LIST } from '@renderer/util/TreeSpriteCatalog';
import type { TreeSpriteLighting } from '@renderer/util/TreeSpriteLighting';
import { NEUTRAL_SPRITE_LIGHTING } from '@renderer/util/TreeSpriteLighting';
import {
  ALPHA_CUTOFF,
  ALPHA_MIP_SCALE,
  DEGREES_PER_RADIAN,
  computeMaxSpriteLod,
  computeSpriteQuad,
} from '@renderer/util/TreeSpriteMath';
import { MapLayerId } from './MapLayerId';
import { TREE_SPRITE_FRAGMENT_SHADER, TREE_SPRITE_VERTEX_SHADER } from './TreeSpriteShaders';

/** 밑동을 지면 아래로 묻는 깊이 (m) — DEM 샘플과 지형 메시의 작은 차이로 뜨는 것을 가린다 */
const TRUNK_SINK_METERS = 0.4;
/** 이방성 필터 상한 */
const MAX_ANISOTROPY = 8;
/** 쿼드 모서리 (왼쪽 아래 → 오른쪽 아래 → 오른쪽 위 → 왼쪽 위) */
const QUAD_CORNERS = [0, 0, 1, 0, 1, 1, 0, 1];
const QUAD_INDICES = [0, 1, 2, 0, 2, 3];
/** 동차 좌표 w가 이보다 작으면 카메라 위치를 갱신하지 않는다 */
const MIN_HOMOGENEOUS_W = 1e-12;

/** 모든 수종 재질이 함께 쓰는 프레임 uniform (값 객체를 공유해 한 번만 갱신한다) */
interface FrameUniforms {
  uMatrix: IUniform<Matrix4>;
  uCamera: IUniform<Vector2>;
  uExaggeration: IUniform<number>;
  uSink: IUniform<number>;
  uShade: IUniform<number>;
  uLightTint: IUniform<Vector3>;
  uAlphaCutoff: IUniform<number>;
  uAlphaMipScale: IUniform<number>;
}

interface SpeciesResources {
  mesh: Mesh<InstancedBufferGeometry, RawShaderMaterial>;
  texture: Texture;
}

interface SpriteResources {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: Camera;
  species: Record<TreeSpecies, SpeciesResources>;
}

export interface TreeSpriteLayerOptions {
  catalog: TreeSpriteCatalog;
  images: TreeSpriteImages;
  /** three 초기화·셰이더 컴파일·렌더 실패. 이후 이 레이어는 아무것도 그리지 않는다 */
  onFailure: (reason: string) => void;
  /** 지도가 레이어를 뗐다 (removeLayer·맵 제거·컨텍스트 손실로 스타일이 파괴됨) */
  onRemoved: (layer: TreeSpriteLayer) => void;
}

const createFrameUniforms = (): FrameUniforms => ({
  uMatrix: { value: new Matrix4() },
  uCamera: { value: new Vector2() },
  uExaggeration: { value: 1 },
  uSink: { value: TRUNK_SINK_METERS },
  uShade: { value: NEUTRAL_SPRITE_LIGHTING.shade },
  uLightTint: { value: new Vector3(1, 1, 1) },
  uAlphaCutoff: { value: ALPHA_CUTOFF },
  uAlphaMipScale: { value: ALPHA_MIP_SCALE },
});

const createGeometry = (buffer: TreeSpriteSpeciesBuffer | null): InstancedBufferGeometry => {
  const geometry = new InstancedBufferGeometry();

  geometry.setAttribute('position', new BufferAttribute(new Float32Array(QUAD_CORNERS), 2));
  geometry.setIndex(QUAD_INDICES);
  geometry.setAttribute(
    'aPlacement',
    new InstancedBufferAttribute(buffer?.placement ?? new Float32Array(PLACEMENT_STRIDE), PLACEMENT_STRIDE),
  );
  geometry.setAttribute(
    'aAppearance',
    new InstancedBufferAttribute(
      buffer?.appearance ?? new Float32Array(APPEARANCE_STRIDE),
      APPEARANCE_STRIDE,
    ),
  );
  geometry.instanceCount = buffer?.count ?? 0;

  return geometry;
};

/**
 * 실사 나무 스프라이트 빌보드를 그리는 MapLibre 커스텀 레이어 (three.js, 지도와 같은 GL 컨텍스트).
 *
 * - renderingMode '3d': MapLibre가 지형과 같은 깊이 모드(LEQUAL, 쓰기, 3D 깊이 범위)를 설정한 뒤 render를 부르므로
 *   지형이 먼저 쓴 깊이로 능선 뒤 나무가 가려진다.
 * - three 자원은 첫 render에서 만든다: render 뒤 MapLibre가 자기 GL 상태 캐시를 무효화(setDirty)하므로
 *   onAdd에서 three가 바꾼 GL 상태가 지도 상태 캐시와 어긋나는 일을 피한다.
 * - 인스턴스 버퍼는 묶음이 바뀔 때만 다시 만든다. 프레임마다 uniform 값만 갱신한다.
 */
export class TreeSpriteLayer implements CustomLayerInterface {
  readonly id = MapLayerId.TREE_SPRITE;

  readonly type = 'custom' as const;

  readonly renderingMode = '3d' as const;

  private map: MaplibreMap | null = null;

  private resources: SpriteResources | null = null;

  private readonly frameUniforms = createFrameUniforms();

  private readonly inverseMatrix = new Matrix4();

  private readonly mainMatrix = new Matrix4();

  private readonly localMatrix = new Matrix4();

  private batch: TreeSpriteBatch | null = null;

  private isBatchDirty = false;

  private isVisible = false;

  private isBroken = false;

  /** 셰이더 오류는 three 렌더 도중에 알려 오므로 렌더가 끝난 뒤 처리한다 */
  private hasShaderError = false;

  constructor(private readonly options: TreeSpriteLayerOptions) {}

  onAdd(map: MaplibreMap): void {
    this.map = map;
  }

  onRemove(): void {
    this.disposeResources();
    this.map = null;
    this.options.onRemoved(this);
  }

  /** 새 나무 묶음 (null이면 그리지 않음). GPU 버퍼는 다음 render에서 바꾼다 */
  setBatch(batch: TreeSpriteBatch | null): void {
    if (this.batch === batch) {
      return;
    }

    this.batch = batch;
    this.isBatchDirty = true;
    this.map?.triggerRepaint();
  }

  setVisible(isVisible: boolean): void {
    if (this.isVisible === isVisible) {
      return;
    }

    this.isVisible = isVisible;
    this.map?.triggerRepaint();
  }

  setLighting(lighting: TreeSpriteLighting): void {
    this.frameUniforms.uShade.value = lighting.shade;
    this.frameUniforms.uLightTint.value.set(lighting.tint[0], lighting.tint[1], lighting.tint[2]);
    this.map?.triggerRepaint();
  }

  render(gl: WebGL2RenderingContext, args: CustomRenderMethodInput): void {
    const map = this.map;

    if (!map || this.isBroken || !this.isVisible || !this.batch || this.batch.treeCount === 0) {
      return;
    }

    try {
      const resources = this.resources ?? this.createResources(map, gl);

      this.resources = resources;

      if (this.isBatchDirty) {
        this.applyBatch(resources, this.batch);
      }

      this.updateFrameUniforms(map, args, this.batch);
      resources.renderer.resetState();
      resources.renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      resources.renderer.render(resources.scene, resources.camera);
      resources.renderer.resetState();

      if (this.hasShaderError) {
        this.fail('나무 스프라이트 셰이더를 컴파일하지 못했습니다.');
      }
    } catch (error) {
      this.fail(error instanceof Error ? error.message : String(error));
    }
  }

  private fail(reason: string): void {
    if (this.isBroken) {
      return;
    }

    this.isBroken = true;
    this.disposeResources();
    this.options.onFailure(reason);
  }

  private createResources(map: MaplibreMap, gl: WebGL2RenderingContext): SpriteResources {
    const renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl });

    renderer.autoClear = false;
    renderer.sortObjects = false;
    renderer.debug.onShaderError = () => {
      this.hasShaderError = true;
    };

    const scene = new Scene();
    const camera = new Camera();
    const anisotropy = Math.min(MAX_ANISOTROPY, renderer.capabilities.getMaxAnisotropy());
    const createSpecies = (species: TreeSpecies): SpeciesResources => {
      const sheet = this.options.catalog[species];
      const texture = new Texture(this.options.images[species]);

      // 아틀라스는 sRGB 값 그대로 샘플링한다 (MapLibre도 색을 디코드 없이 프레임버퍼에 쓴다)
      texture.colorSpace = NoColorSpace;
      texture.premultiplyAlpha = false;
      texture.generateMipmaps = true;
      texture.minFilter = LinearMipmapLinearFilter;
      texture.magFilter = LinearFilter;
      texture.wrapS = ClampToEdgeWrapping;
      texture.wrapT = ClampToEdgeWrapping;
      texture.anisotropy = anisotropy;
      texture.needsUpdate = true;

      const quad = computeSpriteQuad(sheet, 1);
      const material = new RawShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: TREE_SPRITE_VERTEX_SHADER,
        fragmentShader: TREE_SPRITE_FRAGMENT_SHADER,
        uniforms: {
          ...this.frameUniforms,
          uMap: { value: texture },
          uTextureSize: { value: new Vector2(sheet.atlasWidth, sheet.atlasHeight) },
          uMaxLod: { value: computeMaxSpriteLod(sheet.cellWidth, sheet.cellHeight) },
          uQuad: { value: new Vector4(quad.width, quad.height, sheet.anchor.u, sheet.anchor.v) },
          uCellCount: { value: sheet.cellCount },
          uAzimuthStart: { value: (sheet.azimuthsDeg[0] ?? 0) / DEGREES_PER_RADIAN },
        },
        side: DoubleSide,
        transparent: false,
        depthTest: true,
        depthWrite: true,
      });
      const mesh = new Mesh(createGeometry(null), material);

      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      scene.add(mesh);

      return { mesh, texture };
    };

    this.isBatchDirty = true;

    return {
      renderer,
      scene,
      camera,
      species: {
        [TreeSpecies.BROADLEAF]: createSpecies(TreeSpecies.BROADLEAF),
        [TreeSpecies.FIR]: createSpecies(TreeSpecies.FIR),
        [TreeSpecies.PINE]: createSpecies(TreeSpecies.PINE),
      },
    };
  }

  /** 수종별 인스턴스 버퍼를 새 묶음으로 바꾼다 (이전 지오메트리는 해제) */
  private applyBatch(resources: SpriteResources, batch: TreeSpriteBatch): void {
    TREE_SPECIES_LIST.forEach((species) => {
      const { mesh } = resources.species[species];
      const buffer = batch.buffers[species];

      mesh.geometry.dispose();
      mesh.geometry = createGeometry(buffer.count > 0 ? buffer : null);
      mesh.visible = buffer.count > 0;
    });
    this.isBatchDirty = false;
  }

  /**
   * 로컬 미터 → 클립 행렬과 카메라 위치.
   * mainMatrix는 메르카토르 xy(0–1)와 지도 중심 위도 기준 메르카토르 z를 받으므로(MapLibre mercator_transform:
   * scale [EXTENT, EXTENT, worldSize / pixelsPerMeter]) z는 미터 × 중심 위도의 1 m 메르카토르 단위로 줄인다.
   * 계산은 float64(JS 숫자)로 하고 결과만 float32 uniform으로 올려 원점 이동 오차를 피한다.
   */
  private updateFrameUniforms(map: MaplibreMap, args: CustomRenderMethodInput, batch: TreeSpriteBatch): void {
    const { origin } = batch;
    const zUnitsPerMeter = computeMercatorUnitsPerMeter(map.getCenter().lat);
    const terrain = map.getTerrain();
    const matrix = this.frameUniforms.uMatrix.value;

    this.mainMatrix.fromArray(args.defaultProjectionData.mainMatrix);
    // three Matrix4.set은 행 우선 인자: x는 동(m), y는 북(m, 메르카토르 y는 남쪽으로 증가), z는 위(m)
    // prettier-ignore
    this.localMatrix.set(
      origin.unitsPerMeter, 0, 0, origin.mercatorX,
      0, -origin.unitsPerMeter, 0, origin.mercatorY,
      0, 0, zUnitsPerMeter, 0,
      0, 0, 0, 1,
    );
    matrix.multiplyMatrices(this.mainMatrix, this.localMatrix);
    this.frameUniforms.uExaggeration.value = terrain ? (terrain.exaggeration ?? 1) : 0;

    // 원근 투영에서 눈 위치는 클립 좌표 (0, 0, 1, 0)의 역상 (뷰 공간 원점은 w = 0으로 투영된다)
    const elements = this.inverseMatrix.copy(matrix).invert().elements;
    const w = elements[11] ?? 0;

    if (Math.abs(w) > MIN_HOMOGENEOUS_W) {
      this.frameUniforms.uCamera.value.set((elements[8] ?? 0) / w, (elements[9] ?? 0) / w);
    }
  }

  private disposeResources(): void {
    const resources = this.resources;

    if (!resources) {
      return;
    }

    this.resources = null;
    TREE_SPECIES_LIST.forEach((species) => {
      const { mesh, texture } = resources.species[species];

      mesh.geometry.dispose();
      mesh.material.dispose();
      texture.dispose();
    });
    resources.scene.clear();
    resources.renderer.dispose();
    this.isBatchDirty = true;
  }
}
