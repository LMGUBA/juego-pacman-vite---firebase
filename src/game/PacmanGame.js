import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const MAZE_BLUEPRINT = [
  '###############',
  '#.....#.......#',
  '#.###.#.###.#.#',
  '#o###.#.###.#o#',
  '#.............#',
  '#.###.#####.###',
  '#.....#.#.....#',
  '###.#.###.#.###',
  '#...#..G..#...#',
  '#.#####.#####.#',
  '#.............#',
  '#.###.#.#.###.#',
  '#o...#...#...o#',
  '###.#.###.#.###',
  '#...#..G..#...#',
  '#.###.#####.###',
  '#.....P.......#',
  '###############',
];

const FLAT_DIRECTIONS = [
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(-1, 0, 0),
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, 0, -1),
];

const COLORS = {
  wall: 0x123251,
  wallAccent: 0x1f6feb,
  floor: 0x020205,
  pellet: 0xfff6a0,
  powerPellet: 0xf76ef1,
  pacman: 0xffd700,
  ghostBodies: [0xff4d6d, 0x5ae2f2, 0x71f79f, 0xffa69e],
};

const TOON_GRADIENT = (() => {
  const size = 4;
  const data = new Uint8Array(size);
  for (let i = 0; i < size; i++) data[i] = Math.round((i / (size - 1)) * 255);
  const tex = new THREE.DataTexture(data, size, 1, THREE.LuminanceFormat);
  tex.needsUpdate = true;
  return tex;
})();

export class PacmanGame {
  constructor({ canvas, ui, onGameOver }) {
    this.canvas = canvas;
    this.ui = ui;
    this.onGameOver = onGameOver;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x04050b);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 500);
    this.camera.position.set(0, 55, 45);
    this.camera.lookAt(0, 0, 0);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.05;
    this.controls.minDistance = 20;
    this.controls.maxDistance = 100;
    this.controls.maxPolarAngle = Math.PI / 2;

    this.clock = new THREE.Clock();
    this.cellSize = 3;
    this.grid = MAZE_BLUEPRINT.map((row) => row.split(''));
    this.rows = this.grid.length;
    this.cols = this.grid[0].length;
    this.halfWidth = (this.cols * this.cellSize) / 2;
    this.halfHeight = (this.rows * this.cellSize) / 2;

    // Radios de colisión más precisos
    this.pacmanRadius = 1.0; // Radio efectivo de Pacman (un poco menos que el visual de 1.4)
    this.collisionBuffer = 0.2; // Margen de seguridad adicional
    this.collisionStep = 0.25;

    this.score = 0;
    this.level = 1;
    this.lives = 3;
    this.pointsForNextLevel = 1330;
    this.isPowerMode = false;
    this.powerTimeout = 0;

    this.pellets = new Map();
    this.ghosts = [];
    this.wallGroup = new THREE.Group();

    this.pacman = {
      mesh: null,
      body: null,
      direction: new THREE.Vector3(),
      desiredDirection: new THREE.Vector3(),
      speed: 8,
      spawn: new THREE.Vector3(),
      mouthAngle: Math.PI / 4,
      mouthMin: Math.PI / 12,
      mouthMax: Math.PI / 3,
      mouthTimer: 0,
    };

    this.messageTimer = null;
    this.running = false;

    this.animate = this.animate.bind(this);
    this.handleKeyDown = this.handleKeyDown.bind(this);

    this.setupRenderer();
    this.buildScene();
    this.bindInput();
  }

  setupRenderer() {
    const { clientWidth, clientHeight } = this.canvas;
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.setSize(clientWidth || window.innerWidth, clientHeight || window.innerHeight);
    this.camera.aspect = (clientWidth || window.innerWidth) / (clientHeight || window.innerHeight);
    this.camera.updateProjectionMatrix();
  }

  buildScene() {
    const ambient = new THREE.AmbientLight(0x8090ff, 0.6);
    const dir = new THREE.DirectionalLight(0xffffff, 1.1);
    dir.position.set(30, 60, 20);
    dir.castShadow = true;
    dir.shadow.mapSize.set(2048, 2048);
    dir.shadow.camera.near = 10;
    dir.shadow.camera.far = 150;

    const hemi = new THREE.HemisphereLight(0x3344ff, 0x090909, 0.3);

    // Efectos de partículas
    this.addParticleEffects();

    this.scene.add(ambient, dir, hemi);

    const floorGeom = new THREE.PlaneGeometry(this.cols * this.cellSize + 6, this.rows * this.cellSize + 6);
    const floorMat = new THREE.MeshStandardMaterial({
      color: COLORS.floor,
      metalness: 0.1,
      roughness: 0.8,
    });
    const floor = new THREE.Mesh(floorGeom, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    this.buildMaze();
    this.spawnPacman();
    this.spawnGhosts();
    this.updateUI();
  }

  addParticleEffects() {
    const count = 320;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const ix = i * 3;
      positions[ix] = (Math.random() - 0.5) * 120;
      positions[ix + 1] = Math.random() * 60;
      positions[ix + 2] = (Math.random() - 0.5) * 120;
      const c = new THREE.Color().setHSL(0.15 + Math.random() * 0.1, 0.7, 0.6);
      colors[ix] = c.r;
      colors[ix + 1] = c.g;
      colors[ix + 2] = c.b;
      velocities[ix] = (Math.random() - 0.5) * 0.02;
      velocities[ix + 1] = (Math.random() - 0.5) * 0.02;
      velocities[ix + 2] = (Math.random() - 0.5) * 0.02;
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const spriteSize = 64;
    const canvas = document.createElement('canvas');
    canvas.width = spriteSize;
    canvas.height = spriteSize;
    const ctx = canvas.getContext('2d');
    const r = spriteSize / 2;
    const grd = ctx.createRadialGradient(r, r, r * 0.2, r, r, r);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.5, 'rgba(255,255,255,0.6)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(r, r, r, 0, Math.PI * 2);
    ctx.fill();
    const texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;
    const material = new THREE.PointsMaterial({ map: texture, size: 0.25, transparent: true, opacity: 0.85, vertexColors: true, blending: THREE.AdditiveBlending, sizeAttenuation: true, depthWrite: false, alphaTest: 0.3 });
    this.particles = new THREE.Points(geometry, material);
    this.particlesVel = velocities;
    this.particlesBounds = { x: 130, y: 70, z: 130 };
    this.scene.add(this.particles);
  }

  buildMaze() {
    const wallGeometry = new THREE.BoxGeometry(this.cellSize, 3, this.cellSize);
    const wallMaterial = new THREE.MeshStandardMaterial({
      color: COLORS.wall,
      emissive: COLORS.wallAccent,
      emissiveIntensity: 0.12,
      roughness: 0.35,
      metalness: 0.2,
    });

    const pelletGeometry = new THREE.SphereGeometry(0.35, 12, 12);
    const pelletMaterial = new THREE.MeshStandardMaterial({
      color: COLORS.pellet,
      emissive: COLORS.pellet,
      emissiveIntensity: 0.5,
    });

    const powerGeometry = new THREE.SphereGeometry(0.6, 18, 18);
    const powerMaterial = new THREE.MeshStandardMaterial({
      color: COLORS.powerPellet,
      emissive: COLORS.powerPellet,
      emissiveIntensity: 0.8,
    });

    const ghostSpawns = [];

    this.grid.forEach((row, rowIndex) => {
      row.forEach((cell, colIndex) => {
        const { x, z } = this.gridToWorld(colIndex, rowIndex);
        if (cell === '#') {
          const wall = new THREE.Mesh(wallGeometry, wallMaterial);
          wall.position.set(x, 1.5, z);
          wall.castShadow = true;
          wall.receiveShadow = true;
          this.wallGroup.add(wall);
        } else if ((cell === '.' || cell === 'o') && this.isAccessible(rowIndex, colIndex)) {
          const isPower = cell === 'o';
          const geometry = isPower ? powerGeometry : pelletGeometry;
          const material = isPower ? powerMaterial : pelletMaterial;
          const pellet = new THREE.Mesh(geometry, material);
          pellet.position.set(x, isPower ? 1.2 : 1, z);
          pellet.castShadow = true;
          pellet.receiveShadow = false;
          this.scene.add(pellet);
          this.pellets.set(this.keyFromCell(rowIndex, colIndex), {
            mesh: pellet,
            isPower,
          });
        } else if (cell === 'P') {
          this.pacman.spawn = new THREE.Vector3(x, 1.2, z);
        } else if (cell === 'G') {
          ghostSpawns.push(new THREE.Vector3(x, 1.2, z));
        }
      });
    });

    this.scene.add(this.wallGroup);
    this.ghostSpawns = ghostSpawns;
  }

  spawnPacman() {
    const mouthAngle = this.pacman.mouthAngle;
    // Geometría mejorada con más segmentos para suavidad
    const bodyGeometry = new THREE.SphereGeometry(1.4, 64, 64, -mouthAngle / 2, Math.PI * 2 - mouthAngle, 0, Math.PI);

    // Material premium con brillo metálico y emisión dinámica
    const bodyMaterial = new THREE.MeshToonMaterial({ color: COLORS.pacman, gradientMap: TOON_GRADIENT, emissive: COLORS.pacman });

    const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
    body.castShadow = true;
    body.receiveShadow = true;
    // Sin rotación en el body - la boca apunta naturalmente hacia +Z

    // Capa de brillo adicional
    const glowGeometry = new THREE.SphereGeometry(1.5, 32, 32);
    const glowMaterial = new THREE.MeshBasicMaterial({
      color: 0xffd700,
      transparent: true,
      opacity: 0.15,
      side: THREE.BackSide
    });
    const glow = new THREE.Mesh(glowGeometry, glowMaterial);

    // Ojos mejorados con más detalle - posicionados en Y para que miren hacia arriba
    const eyeGeom = new THREE.SphereGeometry(0.2, 16, 16);
    const eyeWhite = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: TOON_GRADIENT });
    const eyeBlack = new THREE.MeshToonMaterial({ color: 0x0a0a0a, gradientMap: TOON_GRADIENT });

    const leftEye = new THREE.Mesh(eyeGeom, eyeWhite);
    const rightEye = new THREE.Mesh(eyeGeom, eyeWhite);
    // Ojos en eje Y (arriba) - se ajustarán cuando rotemos el grupo
    leftEye.position.set(-0.4, 1.05, 0.4);
    rightEye.position.set(0.4, 1.05, 0.4);
    leftEye.castShadow = true;
    rightEye.castShadow = true;

    // Pupilas más grandes y detalladas
    const pupilGeom = new THREE.SphereGeometry(0.09, 12, 12);
    const leftPupil = new THREE.Mesh(pupilGeom, eyeBlack);
    const rightPupil = new THREE.Mesh(pupilGeom, eyeBlack);
    leftPupil.position.set(-0.4, 1.22, 0.4);
    rightPupil.position.set(0.4, 1.22, 0.4);

    // Brillo en los ojos para más vida
    const highlightGeom = new THREE.SphereGeometry(0.05, 8, 8);
    const highlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const leftHighlight = new THREE.Mesh(highlightGeom, highlightMat);
    const rightHighlight = new THREE.Mesh(highlightGeom, highlightMat);
    leftHighlight.position.set(-0.32, 1.25, 0.48);
    rightHighlight.position.set(0.48, 1.25, 0.48);

    const group = new THREE.Group();
    group.add(body, glow, leftEye, rightEye, leftPupil, rightPupil, leftHighlight, rightHighlight);

    // Rotar el grupo completo para que la boca mire de frente (hacia +Z)
    group.rotation.x = -Math.PI / 2;

    group.position.copy(this.pacman.spawn);
    this.scene.add(group);

    this.pacman.mesh = group;
    this.pacman.body = body;
    this.pacman.glow = glow;
    this.pacman.pupils = [leftPupil, rightPupil];
    this.pacman.direction.set(0, 0, 0);
    this.pacman.desiredDirection.set(0, 0, 0);

    // Luz puntual que sigue a Pac-Man
    const pacmanLight = new THREE.PointLight(0xffd700, 2.0, 8);
    pacmanLight.position.set(0, 0, 0);
    pacmanLight.castShadow = true;
    group.add(pacmanLight);
    this.pacman.light = pacmanLight;
  }

  spawnGhosts() {
    this.ghosts.forEach((ghost) => {
      this.scene.remove(ghost.mesh);
    });
    this.ghosts = this.ghostSpawns.map((spawn, index) => {
      const mesh = this.createGhostMesh(COLORS.ghostBodies[index % COLORS.ghostBodies.length]);
      mesh.position.copy(spawn);
      this.scene.add(mesh);
      return {
        mesh,
        spawn: spawn.clone(),
        direction: this.randomDirection(),
        speed: 4.1 + Math.random() * 1.2,
        frightened: false,
      };
    });
  }

  createGhostMesh(color) {
    const group = new THREE.Group();

    // Cuerpo principal con geometría más suave
    const bodyGeom = new THREE.SphereGeometry(1.2, 48, 48, 0, Math.PI * 2, 0, Math.PI / 1.25);
    const bodyMat = new THREE.MeshToonMaterial({ color, gradientMap: TOON_GRADIENT, transparent: true, opacity: 0.95 });
    const body = new THREE.Mesh(bodyGeom, bodyMat);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Capa de brillo adicional
    const glowGeom = new THREE.SphereGeometry(1.35, 32, 32, 0, Math.PI * 2, 0, Math.PI / 1.2);
    const glowMat = new THREE.MeshBasicMaterial({
      color: color,
      transparent: true,
      opacity: 0.15,
      side: THREE.BackSide
    });
    const glow = new THREE.Mesh(glowGeom, glowMat);
    group.add(glow);

    // Falda ondulada con forma personalizada
    const skirtShape = new THREE.Shape();
    const skirtRadius = 1.15;
    const numWaves = 5;
    const waveHeight = 0.25;

    for (let i = 0; i <= numWaves * 2; i++) {
      const angle = (i / (numWaves * 2)) * Math.PI * 2;
      const wave = i % 2 === 0 ? 0 : waveHeight;
      const x = Math.cos(angle) * (skirtRadius + wave);
      const y = Math.sin(angle) * (skirtRadius + wave);
      if (i === 0) {
        skirtShape.moveTo(x, y);
      } else {
        skirtShape.lineTo(x, y);
      }
    }
    skirtShape.closePath();

    const extrudeSettings = {
      steps: 1,
      depth: 0.8,
      bevelEnabled: false
    };

    const skirtGeom = new THREE.ExtrudeGeometry(skirtShape, extrudeSettings);
    const skirt = new THREE.Mesh(skirtGeom, bodyMat);
    skirt.rotation.x = Math.PI / 2;
    skirt.position.y = -0.6;
    skirt.castShadow = true;
    group.add(skirt);

    // Ojos grandes y expresivos
    const eyeGeom = new THREE.SphereGeometry(0.25, 16, 16);
    const eyeMat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: TOON_GRADIENT });
    const pupilMat = new THREE.MeshToonMaterial({ color: 0x0a0a0a, gradientMap: TOON_GRADIENT });

    const leftEye = new THREE.Mesh(eyeGeom, eyeMat);
    leftEye.position.set(-0.42, 0.45, 0.95);
    leftEye.castShadow = true;
    const rightEye = leftEye.clone();
    rightEye.position.x = 0.42;

    // Pupilas más grandes
    const pupilGeom = new THREE.SphereGeometry(0.11, 12, 12);
    const leftPupil = new THREE.Mesh(pupilGeom, pupilMat);
    leftPupil.position.set(-0.42, 0.45, 1.15);
    const rightPupil = leftPupil.clone();
    rightPupil.position.x = 0.42;

    // Brillo en los ojos
    const highlightGeom = new THREE.SphereGeometry(0.06, 8, 8);
    const highlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const leftHighlight = new THREE.Mesh(highlightGeom, highlightMat);
    const rightHighlight = new THREE.Mesh(highlightGeom, highlightMat);
    leftHighlight.position.set(-0.34, 0.53, 1.2);
    rightHighlight.position.set(0.5, 0.53, 1.2);

    group.add(leftEye, rightEye, leftPupil, rightPupil, leftHighlight, rightHighlight);

    // Luz puntual del color del fantasma
    const ghostLight = new THREE.PointLight(color, 0.8, 6);
    ghostLight.position.set(0, 0, 0);
    group.add(ghostLight);

    // Guardar referencias para animaciones
    group.userData = {
      body,
      glow,
      skirt,
      eyes: [leftEye, rightEye],
      pupils: [leftPupil, rightPupil],
      light: ghostLight,
      bodyMat,
      glowMat,
      originalColor: color
    };

    return group;
  }

  bindInput() {
    window.addEventListener('keydown', this.handleKeyDown);
  }

  handleKeyDown(event) {
    if (event.code === 'KeyR') {
      this.resetGame();
      event.preventDefault();
      return;
    }

    const map = {
      ArrowUp: new THREE.Vector3(0, 0, -1),
      KeyW: new THREE.Vector3(0, 0, -1),
      ArrowDown: new THREE.Vector3(0, 0, 1),
      KeyS: new THREE.Vector3(0, 0, 1),
      ArrowLeft: new THREE.Vector3(-1, 0, 0),
      KeyA: new THREE.Vector3(-1, 0, 0),
      ArrowRight: new THREE.Vector3(1, 0, 0),
      KeyD: new THREE.Vector3(1, 0, 0),
    };
    const dir = map[event.code];
    if (!dir) return;
    this.pacman.desiredDirection.copy(dir);
    event.preventDefault();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.clock.start();
    this.animate();
  }

  animate() {
    if (!this.running) return;
    requestAnimationFrame(this.animate);
    const delta = this.clock.getDelta();
    this.update(delta);
    this.renderer.render(this.scene, this.camera);
    this.controls.update();
  }

  update(delta) {
    this.handlePacman(delta);
    this.handleGhosts(delta);
    this.updatePowerMode(delta);
    this.updateParticles(delta);
    this.updatePacmanMouth(delta);
    this.updateGhostAnimations(delta);
    this.updateEyes(delta);
    this.updateUI();
    this.checkWinCondition();
  }

  updateParticles(delta) {
    if (!this.particles) return;
    const pos = this.particles.geometry.attributes.position.array;
    const vel = this.particlesVel;
    const b = this.particlesBounds;
    const t = performance.now() * 0.001;
    for (let i = 0; i < pos.length; i += 3) {
      pos[i] += vel[i] * (1 + Math.sin(t + i) * 0.05);
      pos[i + 1] += vel[i + 1] * (1 + Math.cos(t * 0.8 + i) * 0.05);
      pos[i + 2] += vel[i + 2] * (1 + Math.sin(t * 1.2 + i) * 0.05);
      if (pos[i] > b.x) pos[i] = -b.x; else if (pos[i] < -b.x) pos[i] = b.x;
      if (pos[i + 1] > b.y) pos[i + 1] = 0; else if (pos[i + 1] < 0) pos[i + 1] = b.y;
      if (pos[i + 2] > b.z) pos[i + 2] = -b.z; else if (pos[i + 2] < -b.z) pos[i + 2] = b.z;
    }
    this.particles.material.opacity = 0.7 + Math.sin(t * 0.9) * 0.08;
    this.particles.geometry.attributes.position.needsUpdate = true;
  }

  updatePacmanMouth(delta) {
    if (!this.pacman.body) return;
    const moving = this.pacman.direction.lengthSq() > 0;
    this.pacman.mouthTimer += delta * (moving ? 8 : 2);
    const phase = (Math.sin(this.pacman.mouthTimer) + 1) / 2;
    const target = moving ? this.pacman.mouthMin + (this.pacman.mouthMax - this.pacman.mouthMin) * phase : this.pacman.mouthMin;
    if (Math.abs(target - this.pacman.mouthAngle) > 0.02) {
      this.pacman.mouthAngle = target;
      const geom = new THREE.SphereGeometry(1.4, 64, 64, -target / 2, Math.PI * 2 - target, 0, Math.PI);
      this.pacman.body.geometry = geom;

      // Animar el brillo del glow
      if (this.pacman.glow) {
        this.pacman.glow.material.opacity = 0.15 + (moving ? 0.1 * phase : 0);
      }
    }
  }

  updateEyes(delta) {
    if (this.pacman && this.pacman.pupils) {
      const dir = this.pacman.direction.lengthSq() > 0 ? this.pacman.direction.clone().normalize() : new THREE.Vector3(0, 0, 1);
      const o = 0.06;
      const lp = this.pacman.pupils[0];
      const rp = this.pacman.pupils[1];
      lp.position.x = -0.4 + dir.x * o;
      lp.position.z = 0.4 + dir.z * o + 0.78;
      rp.position.x = 0.4 + dir.x * o;
      rp.position.z = 0.4 + dir.z * o + 0.78;
    }
    this.ghosts.forEach((ghost) => {
      const pupils = ghost.mesh && ghost.mesh.userData ? ghost.mesh.userData.pupils : null;
      if (!pupils) return;
      const v = this.pacman.mesh.position.clone().sub(ghost.mesh.position).normalize();
      const o = 0.05;
      pupils[0].position.x = -0.42 + v.x * o;
      pupils[0].position.z = 1.15 + v.z * o;
      pupils[1].position.x = 0.42 + v.x * o;
      pupils[1].position.z = 1.15 + v.z * o;
    });
  }

  updateGhostAnimations(delta) {
    const time = performance.now() * 0.001;

    this.ghosts.forEach((ghost, index) => {
      if (!ghost.mesh || !ghost.mesh.userData) return;

      const userData = ghost.mesh.userData;
      const baseY = ghost.mesh.position.y;

      // Efecto de flotación sutil
      const floatOffset = Math.sin(time * 2 + index) * 0.15;
      ghost.mesh.position.y = 1.2 + floatOffset;

      // Animar brillo del glow
      if (userData.glowMat) {
        userData.glowMat.opacity = 0.15 + Math.sin(time * 3 + index) * 0.05;
      }

      // Rotar la falda para efecto de ondulación
      if (userData.skirt) {
        userData.skirt.rotation.z = Math.sin(time * 1.5 + index) * 0.1;
      }

      // Modo asustado - cambiar apariencia
      if (this.isPowerMode && ghost.frightened) {
        // Cambiar a color azul oscuro asustado
        if (userData.bodyMat) {
          userData.bodyMat.color.setHex(0x2222ff);
          userData.bodyMat.emissive.setHex(0x1111aa);
          userData.bodyMat.opacity = 0.75;
        }

        if (userData.glowMat) {
          userData.glowMat.color.setHex(0x2222ff);
        }

        if (userData.light) {
          userData.light.color.setHex(0x2222ff);
          userData.light.intensity = 0.5;
        }

        // Efecto de temblor
        ghost.mesh.rotation.y = Math.sin(time * 20) * 0.1;

      } else {
        // Restaurar color original
        if (userData.bodyMat && userData.originalColor !== undefined) {
          userData.bodyMat.color.setHex(userData.originalColor);
          userData.bodyMat.emissive.setHex(userData.originalColor);
          userData.bodyMat.opacity = 0.92;
        }

        if (userData.glowMat && userData.originalColor !== undefined) {
          userData.glowMat.color.setHex(userData.originalColor);
        }

        if (userData.light && userData.originalColor !== undefined) {
          userData.light.color.setHex(userData.originalColor);
          userData.light.intensity = 0.8;
        }

        ghost.mesh.rotation.y = 0;
      }
    });
  }


  handlePacman(delta) {
    const { mesh, speed } = this.pacman;
    if (!mesh) return;

    this.tryApplyDesiredDirection();
    if (this.pacman.direction.lengthSq() === 0) return;

    const moveDistance = speed * delta;

    // Movimiento con detección de colisiones mejorada
    const newPosition = this.calculateSafeMovement(mesh.position, this.pacman.direction, moveDistance);

    if (newPosition) {
      mesh.position.copy(newPosition);

      // Rotar para que la boca apunte en la dirección del movimiento
      // Como el grupo ya tiene rotation.x = -PI/2, usamos rotation.z para rotar en el plano horizontal
      const angle = Math.atan2(this.pacman.direction.x, this.pacman.direction.z);
      mesh.rotation.z = -angle;  // Rotación en Z para movimiento horizontal

      // Efecto visual cuando está cerca de una pared
      const nearWall = this.isNearWall(mesh.position, this.pacman.direction, 0.8);
      const baseScale = nearWall ? 0.85 : 0.9; // Un poco más pequeño cuando está cerca de pared
      mesh.scale.y = baseScale + Math.sin(performance.now() * 0.02) * 0.05;

      // Snap a la grid para movimientos más precisos
      this.snapToGrid(mesh.position);
    } else {
      this.pacman.direction.set(0, 0, 0);
      // Efecto de "rebote" visual cuando choca contra pared
      mesh.scale.y = 0.8 + Math.sin(performance.now() * 0.05) * 0.02;
    }

    this.checkPelletCollisions();
  }

  tryApplyDesiredDirection() {
    if (this.pacman.desiredDirection.lengthSq() === 0) return;

    const aligned = this.isAlignedWithGrid(this.pacman.mesh.position);
    const isMoving = this.pacman.direction.lengthSq() > 0;

    // Permitir cambio de dirección si estamos alineados, o si no nos estamos moviendo
    if ((aligned || !isMoving) && this.canMove(this.pacman.mesh.position, this.pacman.desiredDirection, 0.4)) {
      this.pacman.direction.copy(this.pacman.desiredDirection);
      if (!isMoving) {
        this.snapToGrid(this.pacman.mesh.position, true);
      }
    }
  }

  handleGhosts(delta) {
    this.ghosts.forEach((ghost) => {
      const speed = ghost.speed * (this.isPowerMode && ghost.frightened ? 0.6 : 1);
      const moveDistance = speed * delta;

      if (!this.canMove(ghost.mesh.position, ghost.direction, moveDistance)) {
        ghost.direction = this.chooseNewDirection(ghost);
      }

      // Movimiento seguro para fantasmas también
      const newPosition = this.calculateSafeMovement(ghost.mesh.position, ghost.direction, moveDistance);

      if (newPosition) {
        ghost.mesh.position.copy(newPosition);
        // Snap fantasmas a la grid también para consistencia
        this.snapToGrid(ghost.mesh.position);
      }

      if (this.distance(ghost.mesh.position, this.pacman.mesh.position) < 1.5) {
        if (this.isPowerMode && !ghost.frightened) {
          ghost.frightened = true;
          this.score += 200;
          this.checkLevelUp();
          this.resetGhost(ghost);
        } else if (!this.isPowerMode) {
          this.hitByGhost();
        }
      }
    });
  }

  resetGhost(ghost) {
    ghost.mesh.position.copy(ghost.spawn);
    ghost.direction = this.randomDirection();
  }

  hitByGhost() {
    this.lives -= 1;
    this.updateUI();
    if (this.lives <= 0) {
      this.endGame('Juego terminado. Pulsa R para reiniciar.');
      if (this.onGameOver) this.onGameOver(this.score);
      this.awaitRestart();
      return;
    }
    this.resetPositions();
  }

  awaitRestart() {
    const restartHandler = (event) => {
      if (event.code === 'KeyR') {
        window.removeEventListener('keydown', restartHandler);
        if (this.ui.messageEl) this.ui.messageEl.classList.add('hidden');
        this.resetGame();
      }
    };
    window.addEventListener('keydown', restartHandler);
  }

  resetPositions() {
    this.pacman.mesh.position.copy(this.pacman.spawn);
    this.pacman.direction.set(0, 0, 0);
    this.pacman.desiredDirection.set(0, 0, 0);
    this.snapToGrid(this.pacman.mesh.position, true);
    this.ghosts.forEach((ghost) => {
      ghost.mesh.position.copy(ghost.spawn);
      ghost.direction = this.randomDirection();
      ghost.frightened = false;
      this.snapToGrid(ghost.mesh.position, true);
    });
  }

  updatePowerMode(delta) {
    if (!this.isPowerMode) return;
    this.powerTimeout -= delta;
    if (this.powerTimeout <= 0) {
      this.isPowerMode = false;
      this.ghosts.forEach((ghost) => (ghost.frightened = false));
    }
  }

  checkPelletCollisions() {
    this.pellets.forEach((pellet, key) => {
      if (this.distance(pellet.mesh.position, this.pacman.mesh.position) < 5.0) {
        this.scene.remove(pellet.mesh);
        this.pellets.delete(key);
        if (pellet.isPower) {
          this.activatePowerMode();
          this.score += 50;
        } else {
          this.score += 10;
        }
        this.checkLevelUp();
      }
    });
  }

  activatePowerMode() {
    this.isPowerMode = true;
    this.powerTimeout = 7;
    this.ghosts.forEach((ghost) => {
      ghost.frightened = false;
    });
  }

  checkLevelUp() {
    if (this.score >= this.pointsForNextLevel) {
      this.level += 1;
      this.pointsForNextLevel += 1330;
      this.pacman.speed += 0.3;
      this.ghosts.forEach((ghost) => (ghost.speed += 0.2));

      this.showMessage(`¡Nivel ${this.level}!`, 2000);
    }
  }

  checkWinCondition() {
    // Contar pellets iniciales para calcular porcentaje
    if (!this.initialPelletCount) {
      this.initialPelletCount = this.pellets.size;
    }

    const pelletsEaten = this.initialPelletCount - this.pellets.size;
    const percentageEaten = (pelletsEaten / this.initialPelletCount) * 100;

    // Ganar cuando se come el 95% de los pellets o todos
    if (this.pellets.size === 0 || percentageEaten >= 95) {
      // Bonus por limpiar el mapa
      this.score += 500;
      this.checkLevelUp();

      this.showMessage(`¡Mapa limpio! Bonus: 500`, 2000);
      this.resetLevel();
    }
  }

  showMessage(text, duration = 2000) {
    if (this.ui.messageEl) {
      this.ui.messageEl.textContent = text;
      this.ui.messageEl.classList.remove('hidden');
      setTimeout(() => {
        this.ui.messageEl.classList.add('hidden');
      }, duration);
    }
  }

  isAccessible(row, col) {
    // Verificar si hay al menos un camino libre adyacente
    const directions = [
      [-1, 0], [1, 0], [0, -1], [0, 1] // arriba, abajo, izquierda, derecha
    ];

    for (const [dr, dc] of directions) {
      const newRow = row + dr;
      const newCol = col + dc;
      if (newRow >= 0 && newRow < this.rows && newCol >= 0 && newCol < this.cols) {
        if (!this.isWall(newRow, newCol)) {
          return true;
        }
      }
    }
    return false;
  }

  resetLevel() {
    this.pellets.forEach((pellet) => this.scene.remove(pellet.mesh));
    this.pellets.clear();
    this.initialPelletCount = 0; // Reset contador
    this.grid.forEach((row, rowIndex) => {
      row.forEach((cell, colIndex) => {
        if ((cell === '.' || cell === 'o') && this.isAccessible(rowIndex, colIndex)) {
          const { x, z } = this.gridToWorld(colIndex, rowIndex);
          const isPower = cell === 'o';
          const geometry = new THREE.SphereGeometry(isPower ? 0.6 : 0.35, isPower ? 18 : 12, isPower ? 18 : 12);
          const material = new THREE.MeshStandardMaterial({
            color: isPower ? COLORS.powerPellet : COLORS.pellet,
            emissive: isPower ? COLORS.powerPellet : COLORS.pellet,
            emissiveIntensity: isPower ? 0.8 : 0.5,
          });
          const pellet = new THREE.Mesh(geometry, material);
          pellet.position.set(x, isPower ? 1.2 : 1, z);
          pellet.castShadow = true;
          this.scene.add(pellet);
          this.pellets.set(this.keyFromCell(rowIndex, colIndex), {
            mesh: pellet,
            isPower,
          });
        }
      });
    });
    // Solo resetear posiciones, no detener el movimiento
    this.pacman.mesh.position.copy(this.pacman.spawn);
    this.snapToGrid(this.pacman.mesh.position, true);
    this.ghosts.forEach((ghost) => {
      ghost.mesh.position.copy(ghost.spawn);
      ghost.direction = this.randomDirection();
      ghost.frightened = false;
      this.snapToGrid(ghost.mesh.position, true);
    });
  }

  endGame(message) {
    this.running = false;
    if (this.ui.messageEl) {
      this.ui.messageEl.textContent = message;
      this.ui.messageEl.classList.remove('hidden');
    }
  }

  updateUI() {
    if (this.ui.scoreEl) this.ui.scoreEl.textContent = this.score.toString();
    if (this.ui.livesEl) this.ui.livesEl.textContent = this.lives.toString();
    if (this.ui.levelEl) this.ui.levelEl.textContent = this.level.toString();
  }

  gridToWorld(col, row) {
    const x = -this.halfWidth + this.cellSize / 2 + col * this.cellSize;
    const z = -this.halfHeight + this.cellSize / 2 + row * this.cellSize;
    return { x, z };
  }

  worldToGrid(x, z) {
    const col = Math.floor((x + this.halfWidth) / this.cellSize);
    const row = Math.floor((z + this.halfHeight) / this.cellSize);
    return { row: THREE.MathUtils.clamp(row, 0, this.rows - 1), col: THREE.MathUtils.clamp(col, 0, this.cols - 1) };
  }

  keyFromCell(row, col) {
    return `${row}-${col}`;
  }

  isWall(row, col) {
    return this.grid[row]?.[col] === '#';
  }

  canMove(position, direction, distance) {
    if (direction.lengthSq() === 0) return true;

    const steps = Math.max(1, Math.ceil(distance / this.collisionStep));
    for (let step = 1; step <= steps; step++) {
      const amount = Math.min(step * this.collisionStep, distance);
      const testPosition = position.clone().addScaledVector(direction, amount);
      if (this.hasCollisionAt(testPosition)) {
        return false;
      }
    }
    return true;
  }

  calculateSafeMovement(position, direction, distance) {
    if (direction.lengthSq() === 0) return null;

    // Intentar movimiento completo primero
    if (this.canMove(position, direction, distance)) {
      return position.clone().addScaledVector(direction, distance);
    }

    // Búsqueda binaria para encontrar la distancia máxima segura
    let low = 0;
    let high = distance;
    for (let i = 0; i < 6; i++) {
      const mid = (low + high) / 2;
      if (this.canMove(position, direction, mid)) {
        low = mid;
      } else {
        high = mid;
      }
    }

    if (low > 0.01) {
      return position.clone().addScaledVector(direction, low);
    }
    return null;
  }

  // Método para detectar si estamos cerca de una pared (para efectos visuales)
  isNearWall(position, direction, distance = 1.0) {
    const checkPosition = position.clone().addScaledVector(direction, this.pacmanRadius + distance);
    const { row, col } = this.worldToGrid(checkPosition.x, checkPosition.z);
    return this.isWall(row, col);
  }

  snapToGrid(position, force = false) {
    // Solo hacer snap si estamos muy cerca de una celda (para movimientos suaves)
    const { row, col } = this.worldToGrid(position.x, position.z);
    const { x, z } = this.gridToWorld(col, row);

    const snapThreshold = force ? 1 : 0.3;
    if (Math.abs(position.x - x) < snapThreshold && Math.abs(position.z - z) < snapThreshold) {
      const factor = force ? 1 : 0.2;
      position.x = THREE.MathUtils.lerp(position.x, x, factor);
      position.z = THREE.MathUtils.lerp(position.z, z, factor);
    }
  }

  isAlignedWithGrid(position, tolerance = 0.25) {
    const { row, col } = this.worldToGrid(position.x, position.z);
    const { x, z } = this.gridToWorld(col, row);
    return Math.abs(position.x - x) < tolerance && Math.abs(position.z - z) < tolerance;
  }

  hasCollisionAt(position, radius = this.pacmanRadius) {
    const offsets = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(radius, 0, 0),
      new THREE.Vector3(-radius, 0, 0),
      new THREE.Vector3(0, 0, radius),
      new THREE.Vector3(0, 0, -radius),
      new THREE.Vector3(radius * 0.7, 0, radius * 0.7),
      new THREE.Vector3(-radius * 0.7, 0, radius * 0.7),
      new THREE.Vector3(radius * 0.7, 0, -radius * 0.7),
      new THREE.Vector3(-radius * 0.7, 0, -radius * 0.7),
    ];

    for (const offset of offsets) {
      const checkPoint = position.clone().add(offset);
      const { row, col } = this.worldToGrid(checkPoint.x, checkPoint.z);
      if (this.isWall(row, col)) {
        return true;
      }
    }
    return false;
  }

  chooseNewDirection(ghost) {
    const current = ghost.direction.clone().multiplyScalar(-1);
    const options = FLAT_DIRECTIONS.filter((dir) => {
      if (dir.equals(current)) return false;
      return this.canMove(ghost.mesh.position, dir, 0.5);
    });
    if (options.length === 0) {
      return current;
    }
    return options[Math.floor(Math.random() * options.length)];
  }

  randomDirection() {
    return FLAT_DIRECTIONS[Math.floor(Math.random() * FLAT_DIRECTIONS.length)].clone();
  }

  distance(a, b) {
    return a.distanceTo(b);
  }

  resetGame() {
    this.score = 0;
    this.level = 1;
    this.lives = 3;
    this.pointsForNextLevel = 1330;
    this.isPowerMode = false;
    this.powerTimeout = 0;
    this.resetLevel();
    this.running = true;
    if (this.ui.messageEl) this.ui.messageEl.classList.add('hidden');
    this.clock.start();
  }

  handleResize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}
