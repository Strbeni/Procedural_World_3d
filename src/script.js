import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

// Canvas
const canvas = document.querySelector('canvas.webgl')

// Scene
const scene = new THREE.Scene()

const heightMap = new THREE.TextureLoader().load('/HMap.png')

const sizes = {
    width: window.innerWidth,
    height: window.innerHeight
}

window.addEventListener('resize', () =>
{
    sizes.width = window.innerWidth
    sizes.height = window.innerHeight

    camera.aspect = sizes.width / sizes.height
    camera.updateProjectionMatrix()

    renderer.setSize(sizes.width, sizes.height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
})

const camera = new THREE.PerspectiveCamera(75, sizes.width / sizes.height, 0.1, 1000)
camera.position.x = 8
camera.position.y = 8
camera.position.z = 8
scene.add(camera)

const planeGeometry = new THREE.PlaneGeometry(40, 40, 256, 256) 
const planeMaterial = new THREE.MeshStandardMaterial({
    color: "green",
    side: THREE.DoubleSide,
    wireframe: false,
    roughness: 0.5,
    metalness: 0.3,
}) 

planeMaterial.normalMap = heightMap;
planeMaterial.displacementMap = heightMap;
planeMaterial.displacementScale = 0.5;

/**
 * Lights
 */
const ambientLight = new THREE.AmbientLight(0xffffff, 0.4)
scene.add(ambientLight)

const directionalLight = new THREE.DirectionalLight(0xffffff, 1.2)
directionalLight.position.set(5, 10, 5)
// directionalLight.castShadow = truse
scene.add(directionalLight)


const plane = new THREE.Mesh(planeGeometry, planeMaterial)
plane.rotation.x = - Math.PI * 0.5
plane.receiveShadow = true
plane.castShadow = true
scene.add(plane)

const noise = Math.random();

function proceduralTerrain(planeGeometry){
    for(let i = 0; i < planeGeometry.attributes.position.array.length; i += 3){
        const height = noise * planeGeometry.attributes.position.array[i + 2]
        planeGeometry.attributes.position.array[i + 2] = height
        if (planeGeometry.attributes.position.array[i + 2] > 0.5){
            planeGeometry.attributes.position.array[i + 2] = 0.5
        }
    }
    planeGeometry.attributes.position.needsUpdate = true;
}

// if(plane.position.y > 10){

// }

const controls = new OrbitControls(camera, canvas)
controls.enableDamping = true

const renderer = new THREE.WebGLRenderer({
    canvas: canvas,
    antialias: true
})
renderer.setSize(sizes.width, sizes.height)
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))


const clock = new THREE.Clock()

const tick = () =>
{
    const elapsedTime = clock.getElapsedTime()
    controls.update()

    // proceduralTerrain(planeGeometry)

    renderer.render(scene, camera)

    window.requestAnimationFrame(tick)
}

tick()