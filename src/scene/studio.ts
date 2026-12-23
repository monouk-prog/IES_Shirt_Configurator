import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

export type CameraPreset = "front" | "back" | "left" | "right";

export const CAMERA_PRESETS: Record<
  CameraPreset,
  { position: [number, number, number]; target: [number, number, number]; label: string }
> = {
  front: { position: [0, 0.15, 3.1], target: [0, 0.05, 0], label: "Front" },
  back: { position: [0, 0.15, -3.1], target: [0, 0.05, 0], label: "Back" },
  left: { position: [3.0, 0.25, 0.2], target: [0, 0.1, 0], label: "Left Sleeve" },
  right: { position: [-3.0, 0.25, 0.2], target: [0, 0.1, 0], label: "Right Sleeve" },
};

export class StudioScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  private readonly container: HTMLElement;
  private readonly timer: THREE.Timer;
  private readonly resizeObserver: ResizeObserver;
  private readonly onContextLost: (e: Event) => void;
  private readonly onContextRestored: () => void;
  private readonly onVisibilityOrPageShow: () => void;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly lightRadius: number;
  private readonly lightElevation: number;
  private envTexture: THREE.Texture;
  onRecovered?: () => void;

  constructor(container: HTMLElement) {
    this.container = container;

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    // Clean warm gallery studio scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xd7dae0);

    // Soft studio PBR environment using RoomEnvironment
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.envTexture = pmremGenerator.fromScene(room, 0.04).texture;
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = 0.5;
    room.dispose();
    pmremGenerator.dispose();

    // Camera
    this.camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 100);
    this.camera.position.set(...CAMERA_PRESETS.front.position);

    // OrbitControls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 1.2;
    this.controls.maxDistance = 6.5;
    this.controls.target.set(...CAMERA_PRESETS.front.target);
    this.controls.update();

    // Soft ambient + directional three-point studio lighting
    this.hemiLight = new THREE.HemisphereLight(0xffffff, 0xe2e8f0, 0.55);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    this.keyLight.position.set(2.5, 2.2, 3.5);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 15;
    this.keyLight.shadow.bias = -0.0005;
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight(0xeef2ff, 0.45);
    this.fillLight.position.set(-3.0, 1.5, 2.0);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(0xffffff, 0.5);
    this.rimLight.position.set(0.0, 2.5, -3.5);
    this.scene.add(this.rimLight);

    this.lightRadius = Math.hypot(2.5, 3.5);
    this.lightElevation = 2.2;

    // Subtle ground shadow plane
    const shadowFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.ShadowMaterial({ opacity: 0.1 }),
    );
    shadowFloor.rotation.x = -Math.PI / 2;
    shadowFloor.position.y = -1.15;
    shadowFloor.receiveShadow = true;
    this.scene.add(shadowFloor);

    // Animation loop using THREE.Timer (r186+)
    this.timer = new THREE.Timer();
    this.timer.connect(document);

    this.startLoop();

    this.onContextLost = (e: Event) => {
      e.preventDefault();
    };
    this.onContextRestored = () => {
      this.resume(true);
    };
    this.onVisibilityOrPageShow = () => {
      if (!document.hidden) this.resume(false);
    };
    this.renderer.domElement.addEventListener("webglcontextlost", this.onContextLost);
    this.renderer.domElement.addEventListener("webglcontextrestored", this.onContextRestored);
    window.addEventListener("pageshow", this.onVisibilityOrPageShow);
    document.addEventListener("visibilitychange", this.onVisibilityOrPageShow);

    // Resize handling
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
  }

  private startLoop(): void {
    this.renderer.setAnimationLoop(() => {
      this.timer.update();
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    });
  }

  /**
   * Restarts the render loop, re-syncs viewport size, and renders a fresh frame.
   * Recovers cleanly after a canceled `beforeunload` dialog, bfcache restore, or tab wake.
   */
  private rebuildEnvironment(): void {
    const oldEnv = this.envTexture;
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.envTexture = pmremGenerator.fromScene(room, 0.04).texture;
    this.scene.environment = this.envTexture;
    room.dispose();
    pmremGenerator.dispose();
    oldEnv.dispose();
  }

  /**
   * Restarts the render loop, re-syncs viewport size, resets OrbitControls pointer state,
   * refreshes lighting/shadow maps, and invokes `onRecovered` so decals/textures re-upload.
   */
  resume(fullRefresh = true): void {
    this.renderer.setAnimationLoop(null);
    this.timer.reset();
    this.handleResize();
    if (fullRefresh) {
      // Reset OrbitControls state & clear any orphaned pointer IDs left by a native dialog.
      this.controls.disconnect();
      this.controls.connect(this.renderer.domElement);
      this.rebuildEnvironment();
      this.renderer.shadowMap.needsUpdate = true;
      this.onRecovered?.();
    }
    this.controls.enabled = true;
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.startLoop();
  }

  handleResize(): void {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === 0 || height === 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  setCameraPreset(preset: CameraPreset): void {
    const spec = CAMERA_PRESETS[preset];
    this.camera.position.set(...spec.position);
    this.controls.target.set(...spec.target);
    this.controls.update();
  }

  setBackgroundColor(hex: string): void {
    this.scene.background = new THREE.Color(hex);
  }

  setLightIntensity(intensity: number): void {
    const clamped = Math.max(0.2, Math.min(2.0, intensity));
    // Primarily drive the directional key light so contrast and shadows stay readable.
    this.keyLight.intensity = 2.2 * clamped;
    const ambientScale = 0.65 + 0.35 * clamped;
    this.hemiLight.intensity = 0.55 * ambientScale;
    this.scene.environmentIntensity = 0.35 * ambientScale;
  }

  setLightAngle(degrees: number): void {
    // Orbit only the key light around the shirt so highlights and shadows visibly sweep across it.
    // Default key light sits at ~35.5° (atan2(2.5, 3.5)). Offset so slider 0° matches default.
    const defaultAngle = Math.atan2(2.5, 3.5);
    const radians = defaultAngle + (degrees * Math.PI) / 180;
    const x = Math.sin(radians) * this.lightRadius;
    const z = Math.cos(radians) * this.lightRadius;
    this.keyLight.position.set(x, this.lightElevation, z);
  }

  renderSnapshot(preset: CameraPreset): string {
    const prevPos = this.camera.position.clone();
    const prevTarget = this.controls.target.clone();
    const prevAspect = this.camera.aspect;

    const spec = CAMERA_PRESETS[preset];
    this.camera.position.set(...spec.position);
    this.camera.aspect = prevAspect;
    this.camera.updateProjectionMatrix();
    this.controls.target.set(...spec.target);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    const dataUrl = this.renderer.domElement.toDataURL("image/png");

    // Restore camera
    this.camera.position.copy(prevPos);
    this.controls.target.copy(prevTarget);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    return dataUrl;
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener("webglcontextlost", this.onContextLost);
    this.renderer.domElement.removeEventListener("webglcontextrestored", this.onContextRestored);
    window.removeEventListener("pageshow", this.onVisibilityOrPageShow);
    document.removeEventListener("visibilitychange", this.onVisibilityOrPageShow);
    this.renderer.setAnimationLoop(null);
    this.timer.dispose();
    this.controls.dispose();
    this.envTexture.dispose();
    this.renderer.dispose();
  }
}
