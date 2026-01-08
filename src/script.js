import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { noise } from './perlin.js'
import GUI from 'lil-gui'

// Canvas
const canvas = document.querySelector('canvas.webgl')

// Scene
const scene = new THREE.Scene()
scene.background = new THREE.Color('#87CEEB') // Sky blue

/**
 * Debug
 */
const gui = new GUI()

const terrainParams = {
    heightScale: 15,
    continentalness: 0.5,
    erosion: 0.5,
    pv: 0.5, // Peaks and Valleys
    scale: 0.01,
    textureScale: 1.0,
    seed: Math.random(),
    regenerate: () => {
        terrainParams.seed = Math.random()
        noise.seed(terrainParams.seed)
        quadTreeManager.reset()
    }
}

// Initial seed
noise.seed(terrainParams.seed)

const refreshWorld = () => quadTreeManager.reset()

gui.add(terrainParams, 'heightScale', 1, 100, 1).name('Vertical Scale').onChange(refreshWorld)
gui.add(terrainParams, 'continentalness', 0, 1, 0.01).name('Continentalness').onChange(refreshWorld)
gui.add(terrainParams, 'erosion', 0, 1, 0.01).name('Erosion').onChange(refreshWorld)
gui.add(terrainParams, 'pv', 0, 1, 0.01).name('Peaks & Valleys').onChange(refreshWorld)
gui.add(terrainParams, 'scale', 0.001, 0.05, 0.001).name('Global Scale').onChange(refreshWorld)
gui.add(terrainParams, 'textureScale', 0.1, 10, 0.1).name('Texture Tiling').onChange(() => {
    // Update uniforms directly for efficiency
    quadTreeManager.activeNodes.forEach(node => {
        if (node.mesh && node.mesh.material.uniforms) {
            node.mesh.material.uniforms.uTextureScale.value = terrainParams.textureScale;
        }
    });
})
gui.add(terrainParams, 'regenerate').name('New Seed 🎲')

/**
 * Lights
 */
const ambientLight = new THREE.AmbientLight(0xffffff, 0.8)
scene.add(ambientLight)

const directionalLight = new THREE.DirectionalLight(0xffffff, 2.5)
directionalLight.position.set(100, 200, 100)
directionalLight.castShadow = true
scene.add(directionalLight)

const sizes = {
    width: window.innerWidth,
    height: window.innerHeight
}

window.addEventListener('resize', () => {
    sizes.width = window.innerWidth
    sizes.height = window.innerHeight
    camera.aspect = sizes.width / sizes.height
    camera.updateProjectionMatrix()
    renderer.setSize(sizes.width, sizes.height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
})

const camera = new THREE.PerspectiveCamera(75, sizes.width / sizes.height, 0.1, 5000)
camera.position.set(100, 100, 100)
scene.add(camera)

/**
 * Textures
 */
const textureLoader = new THREE.TextureLoader()
const grassTexture = textureLoader.load('/textures/grass.png')
const sandTexture = textureLoader.load('/textures/sand.png')
const rockTexture = textureLoader.load('/textures/rock.png')
const snowTexture = textureLoader.load('/textures/snow.png')

const textures = [grassTexture, sandTexture, rockTexture, snowTexture]
textures.forEach(t => {
    t.wrapS = THREE.RepeatWrapping
    t.wrapT = THREE.RepeatWrapping
})

const terrainShader = {
    uniforms: {
        uGrassTexture: { value: grassTexture },
        uSandTexture: { value: sandTexture },
        uRockTexture: { value: rockTexture },
        uSnowTexture: { value: snowTexture },
        uTextureScale: { value: terrainParams.textureScale },
        uLightPos: { value: directionalLight.position }
    },
    vertexShader: `
        varying vec2 vUv;
        varying float vHeight;
        varying vec3 vNormal;
        varying vec3 vWorldPos;

        void main() {
            vUv = uv;
            vHeight = position.z;
            vNormal = normal;
            vec4 worldPos = modelMatrix * vec4(position, 1.0);
            vWorldPos = worldPos.xyz;
            gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
    `,
    fragmentShader: `
        uniform sampler2D uGrassTexture;
        uniform sampler2D uSandTexture;
        uniform sampler2D uRockTexture;
        uniform sampler2D uSnowTexture;
        uniform float uTextureScale;
        uniform vec3 uLightPos;

        varying vec2 vUv;
        varying float vHeight;
        varying vec3 vNormal;
        varying vec3 vWorldPos;

        void main() {
            // Calculate texture coordinates based on world position for seamless tiling
            vec2 worldUv = vWorldPos.xz * 0.05 * uTextureScale;

            vec4 sand = texture2D(uSandTexture, worldUv);
            vec4 grass = texture2D(uGrassTexture, worldUv);
            vec4 rock = texture2D(uRockTexture, worldUv);
            vec4 snow = texture2D(uSnowTexture, worldUv);

            // Blending based on height
            vec4 finalColor;
            if (vHeight < 0.0) {
                finalColor = mix(vec4(0.1, 0.3, 0.7, 1.0), sand, smoothstep(-2.0, 0.0, vHeight));
            } else if (vHeight < 1.5) {
                finalColor = sand;
            } else if (vHeight < 15.0) {
                float mask = smoothstep(1.5, 3.0, vHeight);
                finalColor = mix(sand, grass, mask);
            } else if (vHeight < 30.0) {
                float mask = smoothstep(15.0, 20.0, vHeight);
                finalColor = mix(grass, rock, mask);
            } else {
                float mask = smoothstep(30.0, 40.0, vHeight);
                finalColor = mix(rock, snow, mask);
            }

            // Simple lighting
            vec3 lightDir = normalize(uLightPos);
            float diff = max(dot(vNormal, lightDir), 0.3);
            
            gl_FragColor = vec4(finalColor.rgb * diff, 1.0);
        }
    `
}

const renderer = new THREE.WebGLRenderer({
    canvas: canvas,
    antialias: true
})
renderer.setSize(sizes.width, sizes.height)
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftS
function getTerrainHeight(x, z) {
    const s = terrainParams.scale;
    const cont = noise.perlin2(x * s * 0.2, z * s * 0.2);
    const contImpact = terrainParams.continentalness * 2.0 - 1.0;
    const baseHeight = (cont + contImpact) * 20.0;

    const erosNoise = (noise.perlin2(x * s * 0.4, z * s * 0.4) + 1) * 0.5;
    const currentErosion = Math.max(0, erosNoise + (terrainParams.erosion - 0.5));

    let pvNoise = 0;
    let amp = 1;
    let freq = s * 1.5;
    for(let i = 0; i < 4; i++) {
        pvNoise += Math.abs(noise.perlin2(x * freq, z * freq)) * amp;
        amp *= 0.5;
        freq *= 2.0;
    }
    pvNoise = 1.0 - pvNoise; // Invert to get sharp ridges
    const pvImpact = terrainParams.pv * 2.0;
    const detailHeight = pvNoise * (1.0 - currentErosion) * 30.0 * pvImpact;
    let finalH = baseHeight + detailHeight;
    
    const micro = noise.perlin2(x * 0.5, z * 0.5) * 0.5;
    finalH += micro;

    return finalH * (terrainParams.heightScale / 10.0);
}

function createProceduralWorld(geometry, worldX, worldZ) {
    const coords = geometry.attributes.position.array;
    const colors = geometry.attributes.color.array;
    const normals = geometry.attributes.normal.array;

    for (let i = 0; i < coords.length; i += 3) {
        const absX = coords[i] + worldX;
        const absZ = worldZ - coords[i + 1];

        const h = getTerrainHeight(absX, absZ);
        coords[i + 2] = h;

        const eps = 0.5;
        const hR = getTerrainHeight(absX + eps, absZ);
        const hL = getTerrainHeight(absX - eps, absZ);
        const hF = getTerrainHeight(absX, absZ + eps);
        const hB = getTerrainHeight(absX, absZ - eps);
        const normal = new THREE.Vector3(hL - hR, hB - hF, 2.0 * eps).normalize();
        normals[i] = normal.x;
        normals[i+1] = normal.y;
        normals[i+2] = normal.z;

        if (h < -8) {
            colors[i] = 0.05; colors[i+1] = 0.1; colors[i+2] = 0.4; // Deep Water
        } else if (h < 0) {
            colors[i] = 0.1; colors[i+1] = 0.3; colors[i+2] = 0.7; // Water
        } else if (h < 1.5) {
            colors[i] = 0.9; colors[i+1] = 0.8; colors[i+2] = 0.5; // Sand
        } else if (h < 15.0) {
            const variant = noise.perlin2(absX * 0.1, absZ * 0.1);
            if(variant > 0.2) {
                colors[i] = 0.2; colors[i+1] = 0.5; colors[i+2] = 0.1; // Lush Grass
            } else {
                colors[i] = 0.3; colors[i+1] = 0.4; colors[i+2] = 0.1; // Dry Hill
            }
        } else if (h < 30.0) {
            colors[i] = 0.4; colors[i+1] = 0.4; colors[i+2] = 0.4; // Stone
        } else {
            colors[i] = 1.0; colors[i+1] = 1.0; colors[i+2] = 1.0; // Snow
        }
    }

    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
    geometry.attributes.normal.needsUpdate = true;
}

class QuadNode {
    constructor(x, z, size, depth, parent = null) {
        this.x = x;
        this.z = z;
        this.size = size;
        this.depth = depth;
        this.parent = parent;
        this.children = [];
        this.mesh = null;
        this.isLeaf = true;
    }

    subdivide(manager) {
        if (this.depth >= manager.maxDepth) return;
        this.isLeaf = false;
        const s = this.size / 2;
        const d = this.depth + 1;
        this.children = [
            new QuadNode(this.x - s / 2, this.z - s / 2, s, d, this),
            new QuadNode(this.x + s / 2, this.z - s / 2, s, d, this),
            new QuadNode(this.x - s / 2, this.z + s / 2, s, d, this),
            new QuadNode(this.x + s / 2, this.z + s / 2, s, d, this)
        ];
    }

    clearMesh(manager) {
        if (this.mesh) {
            scene.remove(this.mesh);
            manager.pool.push(this.mesh);
            this.mesh = null;
        }
        for (const child of this.children) child.clearMesh(manager);
    }
}

class QuadTreeManager {
    constructor() {
        this.rootSize = 2560; // Total world view bounds
        this.maxDepth = 6;    // Resulting in 2560 / 2^6 = 40 unit chunks
        this.minChunkSize = this.rootSize / Math.pow(2, this.maxDepth);
        this.pool = [];
        this.activeNodes = [];
        this.root = new QuadNode(0, 0, this.rootSize, 0);
    }

    update(camera) {
        const newActiveNodes = [];
        this.processNode(this.root, camera, newActiveNodes);
        
        // Remove meshes from nodes no longer active
        for (const node of this.activeNodes) {
            if (!newActiveNodes.includes(node)) {
                if (node.mesh) {
                    scene.remove(node.mesh);
                    this.pool.push(node.mesh);
                    node.mesh = null;
                }
            }
        }
        this.activeNodes = newActiveNodes;

        // Generate missing meshes
        for (const node of this.activeNodes) {
            if (!node.mesh) {
                this.createMeshForNode(node);
            }
        }
    }

    processNode(node, camera, activeList) {
        const dx = camera.position.x - node.x;
        const dz = camera.position.z - node.z;
        const dist = Math.sqrt(dx * dx + dz * dz);

        // Subdivision threshold
        const threshold = node.size * 1.5;

        if (dist < threshold && node.depth < this.maxDepth) {
            if (node.isLeaf) node.subdivide(this);
            for (const child of node.children) {
                this.processNode(child, camera, activeList);
            }
        } else {
            activeList.push(node);
            node.isLeaf = true;
            // Clear children if they existed
            for (const child of node.children) child.clearMesh(this);
            node.children = [];
        }
    }

    createMeshForNode(node) {
        let mesh = this.pool.pop();
        const res = 32; 

        if (!mesh) {
            const geo = new THREE.PlaneGeometry(1, 1, res, res);
            const mat = new THREE.ShaderMaterial({
                uniforms: THREE.UniformsUtils.clone(terrainShader.uniforms),
                vertexShader: terrainShader.vertexShader,
                fragmentShader: terrainShader.fragmentShader,
                side: THREE.DoubleSide
            });
            mesh = new THREE.Mesh(geo, mat);
            mesh.rotation.x = -Math.PI * 0.5;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
        }

        mesh.scale.set(node.size, node.size, 1);
        mesh.position.set(node.x, 0, node.z);
        mesh.material.uniforms.uTextureScale.value = terrainParams.textureScale;
        
        this.generateNodeTerrain(node, mesh);
        
        scene.add(mesh);
        node.mesh = mesh;
    }

    generateNodeTerrain(node, mesh) {
        const geo = mesh.geometry;
        const coords = geo.attributes.position.array;
        const normals = geo.attributes.normal.array;

        for (let i = 0; i < coords.length; i += 3) {
            const absX = coords[i] * node.size + node.x;
            const absZ = node.z - coords[i + 1] * node.size;

            const h = getTerrainHeight(absX, absZ);
            coords[i + 2] = h;

            const eps = node.size / 32;
            const hR = getTerrainHeight(absX + eps, absZ);
            const hL = getTerrainHeight(absX - eps, absZ);
            const hF = getTerrainHeight(absX, absZ + eps);
            const hB = getTerrainHeight(absX, absZ - eps);
            const normal = new THREE.Vector3(hL - hR, hB - hF, 2.0 * eps).normalize();
            normals[i] = normal.x;
            normals[i+1] = normal.y;
            normals[i+2] = normal.z;
        }
        geo.attributes.position.needsUpdate = true;
        geo.attributes.normal.needsUpdate = true;
    }

    reset() {
        this.root.clearMesh(this);
        this.root = new QuadNode(0, 0, this.rootSize, 0);
        this.activeNodes = [];
        this.pool.forEach(m => m.geometry.dispose());
        this.pool = [];
    }
}

const quadTreeManager = new QuadTreeManager()
const controls = new OrbitControls(camera, canvas)
controls.enableDamping = true

const tick = () => {
    controls.update()
    quadTreeManager.update(camera)
    renderer.render(scene, camera)
    window.requestAnimationFrame(tick)
}

tick();