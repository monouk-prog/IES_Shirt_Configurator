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
  private envTexture: THREE.Texture;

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

    // Clean light studio scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf1f5f9);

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

    // Soft three-point studio lighting
    const hemi = new THREE.HemisphereLight(0xffffff, 0xe2e8f0, 0.75);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.8);
    keyLight.position.set(2.5, 4.0, 3.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 15;
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xeef2ff, 0.85);
    fillLight.position.set(-3.0, 2.0, 2.0);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffffff, 1.0);
    rimLight.position.set(0.0, 3.0, -3.5);
    this.scene.add(rimLight);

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

    this.renderer.setAnimationLoop(() => {
      this.timer.update();
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    });

    // Resize handling
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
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
    this.renderer.setAnimationLoop(null);
    this.timer.dispose();
    this.controls.dispose();
    this.envTexture.dispose();
    this.renderer.dispose();
  }
}
