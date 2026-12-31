import * as THREE from "three/webgpu";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js?skate-webgpu";
import { createPS1Material } from "../../ps1/ps1-webgpu.js";
import { TRICK_BY_ID } from "../tricks/trick-registry.js";
import { GRIND_TRICK_BY_ID } from "../tricks/grind-registry.js";
import { LANE_X } from "../constants.js";

export { LANE_X };
const LANE_SPRING_K = 280;
const LANE_SPRING_C = 28;

const HOP_VEL = 7.8;
const FAST_FALL_VEL = -18.0;
const GRAVITY = -24.0;
const DUCK_DURATION = 0.55;
const HOP_BUFFER_SEC = 0.12;

const BASE_SPEED_START = 14.0;
const BASE_SPEED_END = 21.0;

const STUMBLE_DURATION = 0.75;
const INVULN_DURATION = 1.2;
const SIDE_CLIP_DIP_DURATION = 0.28;

const BOARD_HEIGHT = 0.092;
const DECK_LENGTH = 0.84;
const DECK_WIDTH = 0.22;

// Regular stance along -Z: left foot (+X in glTF) rotates forward to -Z, chest faces +X
const REGULAR_STANCE_YAW = Math.PI * 0.5;

function createBoardTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#181a1f";
  ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = "#262a32";
  for (let i = 0; i < 180; i += 1) {
    ctx.fillRect((i * 29) % 64, (i * 47) % 128, 1, 1);
  }
  ctx.fillStyle = "#e8e8ec";
  ctx.fillRect(6, 18, 52, 4);

  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildGrayboxSkateboard(heroUniforms) {
  const boardPivot = new THREE.Group();
  boardPivot.name = "BoardPivot";

  const deckTex = createBoardTexture();
  const deckMat = createPS1Material(null, heroUniforms, { map: deckTex, color: 0xffffff });
  const woodMat = createPS1Material(null, heroUniforms, { color: 0xb99163 });
  const truckMat = createPS1Material(null, heroUniforms, { color: 0xb8bec8 });
  const wheelMat = createPS1Material(null, heroUniforms, { color: 0xf2e9d8 });

  const centerGeo = new THREE.BoxGeometry(DECK_WIDTH, 0.018, 0.56);
  const centerDeck = new THREE.Mesh(centerGeo, deckMat);
  centerDeck.position.y = BOARD_HEIGHT - 0.009;
  boardPivot.add(centerDeck);

  const underGeo = new THREE.BoxGeometry(DECK_WIDTH * 0.96, 0.008, 0.55);
  const underDeck = new THREE.Mesh(underGeo, woodMat);
  underDeck.position.y = BOARD_HEIGHT - 0.019;
  boardPivot.add(underDeck);

  const kickGeo = new THREE.BoxGeometry(DECK_WIDTH * 0.9, 0.016, 0.16);
  const nose = new THREE.Mesh(kickGeo, deckMat);
  nose.position.set(0, BOARD_HEIGHT + 0.014, -0.34);
  nose.rotation.x = 0.28;
  boardPivot.add(nose);

  const tail = new THREE.Mesh(kickGeo, deckMat);
  tail.position.set(0, BOARD_HEIGHT + 0.014, 0.34);
  tail.rotation.x = -0.28;
  boardPivot.add(tail);

  const truckGeo = new THREE.BoxGeometry(DECK_WIDTH + 0.03, 0.022, 0.028);
  const wheelGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.028, 8);
  wheelGeo.rotateZ(Math.PI / 2);

  const wheels = [];
  for (const tz of [-0.21, 0.21]) {
    const truck = new THREE.Mesh(truckGeo, truckMat);
    truck.position.set(0, 0.044, tz);
    boardPivot.add(truck);
    for (const tx of [-DECK_WIDTH * 0.52, DECK_WIDTH * 0.52]) {
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.position.set(tx, 0.028, tz);
      boardPivot.add(wheel);
      wheels.push(wheel);
    }
  }

  return {
    boardPivot,
    wheels,
    dispose: () => {
      centerGeo.dispose();
      underGeo.dispose();
      kickGeo.dispose();
      truckGeo.dispose();
      wheelGeo.dispose();
      deckTex.dispose();
      deckMat.dispose();
      woodMat.dispose();
      truckMat.dispose();
      wheelMat.dispose();
    },
  };
}

function buildGLBSkateboard(skateboardGltf, heroUniforms) {
  const boardPivot = new THREE.Group();
  boardPivot.name = "BoardPivot";

  const cloned = skateboardGltf.scene.clone(true);
  const wheels = [];
  const geos = new Set();
  const mats = [];
  const maps = new Set();

  cloned.traverse((obj) => {
    if (!obj.isMesh) return;
    const srcMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const ps1Mat = createPS1Material(srcMat, heroUniforms);
    obj.material = ps1Mat;
    mats.push(ps1Mat);
    if (ps1Mat.map) maps.add(ps1Mat.map);
    if (obj.geometry) geos.add(obj.geometry);
    if (obj.name.startsWith("Wheel_")) {
      wheels.push(obj);
    }
  });

  boardPivot.add(cloned);

  return {
    boardPivot,
    wheels,
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const t of maps) t.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

function createBlobShadow() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, "rgba(0, 0, 0, 0.56)");
  g.addColorStop(0.65, "rgba(0, 0, 0, 0.24)");
  g.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;

  const geo = new THREE.PlaneGeometry(1.15, 1.35);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.025;
  return {
    mesh,
    dispose: () => {
      geo.dispose();
      tex.dispose();
      mat.dispose();
    },
  };
}

const ONE_SHOT_CLIPS = new Set([
  "SkateThrowDown",
  "SkatePush",
  "SkateCarveL",
  "SkateCarveR",
  "SkateCrouch",
  "TrickOllie",
  "TrickFlip",
  "TrickGrab",
  "TrickSpin",
  "TrickSpecial",
  "SkateLand",
  "SkateBail",
  "SkatePowerslide",
]);

const INTRO_START_Z = 11.5;
const INTRO_DURATION = 1.65;
const INTRO_RELEASE_U = 0.45;
const INTRO_LAND_U = 0.66;

const FINISH_DURATION = 2.2;
const FINISH_VICTORY_HOLD = 0.45;

/**
 * Skater entity owning the Winter/Summer PS1 character model, regular-stance
 * animation pack, independent BoardPivot skateboard rig, 3-lane spring carving,
 * hop/duck physics, two-stage air trick kinematics, and non-fatal stumbles.
 */
export function createSkater({
  scene,
  heroUniforms,
  initialSkinId,
  skinGltf,
  skateboardGltf = null,
  skateAnimsGltf = null,
  onPush,
  onCarve,
  onHop,
  onDuck,
  onLand,
  onBoardDrop,
  onPowerslide,
  onFinishPop,
  onFinishCatch,
  onFinishComplete,
}) {
  const root = new THREE.Group();
  root.name = "SkaterRoot";
  scene.add(root);

  const bodyTilt = new THREE.Group();
  bodyTilt.name = "SkaterBodyTilt";
  root.add(bodyTilt);

  const board = skateboardGltf
    ? buildGLBSkateboard(skateboardGltf, heroUniforms)
    : buildGrayboxSkateboard(heroUniforms);
  bodyTilt.add(board.boardPivot);

  const shadow = createBlobShadow();
  scene.add(shadow.mesh);

  const modelRoot = cloneSkinned(skinGltf.scene);
  const skinEntries = new Map();
  const liveBonesByName = new Map();
  const liveBonesSanitized = new Map();

  let meshParent = modelRoot;
  const primaryEntry = {
    meshes: [],
    materials: [],
    geometries: new Set(),
  };

  modelRoot.traverse((obj) => {
    if (obj.isBone) {
      liveBonesByName.set(obj.name, obj);
      liveBonesSanitized.set(obj.name.replace(/\./g, ""), obj);
    }
    if (!obj.isMesh) return;
    obj.frustumCulled = false;
    if (obj.isSkinnedMesh && meshParent === modelRoot && obj.parent) {
      meshParent = obj.parent;
    }
    const srcMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const ps1Mat = createPS1Material(srcMat, heroUniforms);
    obj.material = ps1Mat;
    primaryEntry.meshes.push(obj);
    primaryEntry.materials.push(ps1Mat);
    if (obj.geometry) primaryEntry.geometries.add(obj.geometry);
  });

  // Regular stance default (overridden by applyHoldBoardPose() while in start-screen preview)
  modelRoot.position.set(0, BOARD_HEIGHT - 0.012, 0);
  modelRoot.rotation.y = REGULAR_STANCE_YAW;
  bodyTilt.add(modelRoot);
  modelRoot.updateMatrixWorld(true);

  skinEntries.set(initialSkinId, primaryEntry);
  let currentSkinId = initialSkinId;

  const resolveLiveBone = (name) =>
    liveBonesByName.get(name) || liveBonesSanitized.get(name.replace(/\./g, "")) || null;
  const rightHandBone = resolveLiveBone("Hand.R");
  const leftHandBone = resolveLiveBone("Hand.L");
  const _handPos = new THREE.Vector3();
  const _truckOffset = new THREE.Vector3();
  const _noseOffset = new THREE.Vector3();
  const _introHoldQuat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(1.28, 0.14, -0.18)
  );
  const _introMidQuat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(0.5, 0.0, 0.0)
  );
  const _introFlatQuat = new THREE.Quaternion();
  const _introReleasePos = new THREE.Vector3();
  const _introReleaseQuat = new THREE.Quaternion();
  const _introTargetPos = new THREE.Vector3(0, 0, 0);
  const _introMidPos = new THREE.Vector3(0.08, 0.24, -0.18);
  const _finishHoldQuat = new THREE.Quaternion()
    .setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(
        new THREE.Vector3(0, 0, 1),   // deck width (+X) -> +Z (away from center, Hand.L side)
        new THREE.Vector3(-1, 0, 0),  // deck grip (+Y) -> -X (so underside/trucks face +X = camera!)
        new THREE.Vector3(0, -1, 0)   // deck tail (+Z) -> -Y (nose held up at Hand.L)
      )
    )
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.08, 0.0, 0.12)));
  const _finishFlatQuat = new THREE.Quaternion();
  const _finishHoldPos = new THREE.Vector3();
  const _finishOriginPos = new THREE.Vector3(0, 0, 0);

  const applyVictoryBoardInHand = () => {
    root.updateMatrixWorld(true);
    if (leftHandBone) {
      _handPos.set(0, 0.08, 0.01);
      leftHandBone.localToWorld(_handPos);
      bodyTilt.worldToLocal(_handPos);
      _handPos.x += 0.018;
      _handPos.z += 0.01;
    } else {
      _handPos.set(0.06, 0.78, -0.34);
    }

    board.boardPivot.quaternion.copy(_finishHoldQuat);
    _truckOffset.set(0, 0.036, -0.215).applyQuaternion(_finishHoldQuat);
    board.boardPivot.position.copy(_handPos).sub(_truckOffset);
    _finishHoldPos.copy(board.boardPivot.position);
  };

  const applyHoldBoardPose = () => {
    // Face the camera directly with a relaxed slight turn
    modelRoot.position.set(0, 0, 0);
    modelRoot.rotation.y = -0.1;
    bodyTilt.rotation.set(0, 0, 0);
    bodyTilt.scale.set(1, 1, 1);
    root.updateMatrixWorld(true);

    if (rightHandBone) {
      _handPos.set(0, 0.085, 0.015);
      rightHandBone.localToWorld(_handPos);
      bodyTilt.worldToLocal(_handPos);
      _handPos.x -= 0.025;
      _handPos.z += 0.025;
    } else {
      _handPos.set(-0.42, 0.78, 0.14);
    }

    // Underside graphic + silver trucks + wheels facing +Z toward the user, top truck at hand
    board.boardPivot.rotation.set(-Math.PI / 2, -0.22, -0.09);
    _truckOffset.set(0, 0.036, 0.215).applyQuaternion(board.boardPivot.quaternion);
    board.boardPivot.position.copy(_handPos).sub(_truckOffset);
  };

  const applyRideBoardPose = () => {
    modelRoot.position.set(0, BOARD_HEIGHT - 0.012, 0);
    modelRoot.rotation.y = REGULAR_STANCE_YAW;
  };

  // Register all clips (fallback Idle + all 14 regular-stance skate clips)
  const mixer = new THREE.AnimationMixer(modelRoot);
  const actions = new Map();
  let currentAction = null;
  let currentAnimName = null;

  const registerClip = (clip) => {
    const action = mixer.clipAction(clip);
    if (ONE_SHOT_CLIPS.has(clip.name)) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    } else {
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.clampWhenFinished = false;
    }
    actions.set(clip.name, action);
  };

  for (const clip of skinGltf.animations || []) registerClip(clip);
  for (const clip of skateAnimsGltf?.animations || []) registerClip(clip);

  const playAnim = (name, fadeSec = 0.14, forceRestart = false) => {
    const targetName = actions.has(name)
      ? name
      : actions.has("SkateCruise")
        ? "SkateCruise"
        : actions.has("Idle")
          ? "Idle"
          : actions.keys().next().value;
    if (!targetName) return;
    if (currentAnimName === targetName && !forceRestart) return;

    const next = actions.get(targetName);
    if (!next) return;
    next.reset();
    next.setEffectiveWeight(1);
    next.setEffectiveTimeScale(1);
    next.play();
    if (currentAction && currentAction !== next) {
      currentAction.crossFadeTo(next, fadeSec, false);
    }
    currentAction = next;
    currentAnimName = targetName;
  };

  playAnim("StartIdle", 0);
  mixer.update(0.016);
  applyHoldBoardPose();

  // Gameplay physics state
  let laneIndex = 1;
  let prevLaneIndex = 1;
  let x = LANE_X[1];
  let vx = 0;
  let y = 0;
  let vy = 0;
  let z = 0;
  let speed = BASE_SPEED_START;
  let targetSpeed = BASE_SPEED_START;
  let grounded = true;
  let duckTimer = 0;
  let hopBuffer = 0;
  let stumbleTimer = 0;
  let invulnTimer = 0;
  let sideClipDipTimer = 0;
  let blinkPhase = 0;
  let speedBoostTimer = 0;
  let isKickerAir = false;
  let kickerPreload = false;
  let previewMode = true;
  let victoryMode = false;
  let introMode = false;
  let introElapsed = 0;
  let introReleased = false;
  let introBoardDropped = false;
  let pendingIntroPushes = 0;
  let straightRunTimer = 0;
  let finishMode = false;
  let finishElapsed = 0;
  let finishStartSpeed = 12;
  let finishPopped = false;
  let finishCaught = false;
  let finishVictoryTriggered = false;
  let finishCompleteNotified = false;

  // Periodic push timer while cruising
  let pushCooldown = 4.2;
  let carveAnimTimer = 0;
  let landAnimTimer = 0;

  // Active air trick kinematic state
  let activeAirTrick = null;
  let airTrickElapsed = 0;
  let airTrickDuration = 0.85;
  let airTrickBoost = 1;
  let currentLaunchVy = 12.2;

  // Active grind rail state, pre-grind animation priming, & pooled PS1 sparks
  let grinding = false;
  let activeRail = null;
  let activeGrindTrick = null;
  let primedGrindTrick = null;
  let grindPrimeBlend = 0;
  let grindApproachClipActive = false;
  let grindBalance = 0;
  let grindCooldown = 0;
  let grindSparkTimer = 0;
  const primedClipNames = new Set();
  const sparkGeo = new THREE.BoxGeometry(0.055, 0.055, 0.14);
  const sparkMatGold = new THREE.MeshBasicMaterial({ color: 0xffd43b });
  const sparkMatWhite = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
  const sparkMatOrange = new THREE.MeshBasicMaterial({ color: 0xff6b21 });
  const SPARK_COUNT = 16;
  const sparkPool = [];
  for (let i = 0; i < SPARK_COUNT; i += 1) {
    const sm = new THREE.Mesh(
      sparkGeo,
      i % 3 === 0 ? sparkMatWhite : i % 3 === 1 ? sparkMatGold : sparkMatOrange
    );
    sm.visible = false;
    scene.add(sm);
    sparkPool.push({ mesh: sm, life: 0, maxLife: 0.25, vx: 0, vy: 0, vz: 0 });
  }
  const emitSpark = (wx, wy, wz, zOffset = 0.18, isSlide = false) => {
    const slot = sparkPool.find((sp) => sp.life <= 0);
    if (!slot) return;
    slot.life = (isSlide ? 0.13 : 0.16) + Math.random() * 0.14;
    slot.maxLife = slot.life;
    slot.mesh.position.set(
      wx + (Math.random() - 0.5) * (isSlide ? 0.24 : 0.16),
      wy + 0.032,
      wz + zOffset
    );
    slot.vx = (Math.random() - 0.5) * (isSlide ? 2.8 : 2.2) - grindBalance * 1.4;
    slot.vy = (isSlide ? 1.0 : 1.4) + Math.random() * 2.2;
    slot.vz = 2.6 + Math.random() * 3.8;
    slot.mesh.scale.setScalar((isSlide ? 0.7 : 0.85) + Math.random() * 0.65);
    slot.mesh.visible = true;
  };
  const clearSparks = () => {
    for (const sp of sparkPool) {
      sp.life = 0;
      sp.mesh.visible = false;
    }
  };

  const setSkin = (skinId, gltf) => {
    if (!skinId || !gltf) return false;
    if (skinId === currentSkinId && skinEntries.has(skinId)) return true;

    if (!skinEntries.has(skinId)) {
      const entry = { meshes: [], materials: [], geometries: new Set() };
      const cloned = cloneSkinned(gltf.scene);
      const skinned = [];
      cloned.traverse((obj) => {
        if (obj.isSkinnedMesh) skinned.push(obj);
      });

      for (const obj of skinned) {
        const srcMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
        const ps1Mat = createPS1Material(srcMat, heroUniforms);
        obj.material = ps1Mat;
        obj.frustumCulled = false;

        const remappedBones = obj.skeleton.bones.map(
          (b) => resolveLiveBone(b.name) || b
        );
        const remappedSkeleton = new THREE.Skeleton(
          remappedBones,
          obj.skeleton.boneInverses.map((inv) => inv.clone())
        );

        meshParent.add(obj);
        obj.bind(remappedSkeleton, obj.bindMatrix.clone());
        obj.visible = false;

        entry.meshes.push(obj);
        entry.materials.push(ps1Mat);
        if (obj.geometry) entry.geometries.add(obj.geometry);
      }

      skinEntries.set(skinId, entry);
    }

    for (const [id, entry] of skinEntries.entries()) {
      const active = id === skinId;
      for (const m of entry.meshes) m.visible = active;
    }
    currentSkinId = skinId;
    return true;
  };

  const applyIntroBoardInHand = () => {
    root.updateMatrixWorld(true);
    if (leftHandBone) {
      _handPos.set(0, 0.08, 0.01);
      leftHandBone.localToWorld(_handPos);
      bodyTilt.worldToLocal(_handPos);
      _handPos.x += 0.02;
      _handPos.z -= 0.01;
    } else {
      _handPos.set(-0.28, 0.78, -0.06);
    }

    board.boardPivot.quaternion.copy(_introHoldQuat);
    _noseOffset.set(0, 0.09, -0.36).applyQuaternion(_introHoldQuat);
    board.boardPivot.position.copy(_handPos).sub(_noseOffset);
    _introReleasePos.copy(board.boardPivot.position);
    _introReleaseQuat.copy(board.boardPivot.quaternion);
  };

  const smooth01 = (v) => {
    const c = Math.max(0, Math.min(1, v));
    return c * c * (3 - 2 * c);
  };

  const reset = ({ trackPreview = false, victory = false, groundY = 0 } = {}) => {
    laneIndex = 1;
    prevLaneIndex = 1;
    x = LANE_X[1];
    vx = 0;
    y = groundY;
    vy = 0;
    z = 0;
    speed = BASE_SPEED_START;
    targetSpeed = BASE_SPEED_START;
    grounded = true;
    duckTimer = 0;
    hopBuffer = 0;
    stumbleTimer = 0;
    invulnTimer = 0;
    sideClipDipTimer = 0;
    blinkPhase = 0;
    speedBoostTimer = 0;
    isKickerAir = false;
    kickerPreload = false;
    previewMode = trackPreview;
    victoryMode = victory;
    introMode = false;
    introElapsed = 0;
    introReleased = false;
    introBoardDropped = false;
    pendingIntroPushes = 0;
    straightRunTimer = 0;
    finishMode = false;
    finishElapsed = 0;
    finishPopped = false;
    finishCaught = false;
    finishVictoryTriggered = false;
    finishCompleteNotified = false;
    pushCooldown = 4.2;
    carveAnimTimer = 0;
    landAnimTimer = 0;
    activeAirTrick = null;
    airTrickElapsed = 0;
    grinding = false;
    activeRail = null;
    activeGrindTrick = null;
    grindPrimeBlend = 0;
    grindApproachClipActive = false;
    grindBalance = 0;
    grindCooldown = 0;
    grindSparkTimer = 0;
    clearSparks();

    root.position.set(x, y, z);
    bodyTilt.rotation.set(0, 0, 0);
    bodyTilt.scale.set(1, 1, 1);
    bodyTilt.visible = true;
    board.boardPivot.rotation.order = "XYZ";
    shadow.mesh.position.set(x, groundY + 0.025, z);
    shadow.mesh.scale.setScalar(1);

    if (victory) {
      modelRoot.position.set(0, 0, 0);
      modelRoot.rotation.y = REGULAR_STANCE_YAW;
      bodyTilt.rotation.set(0, -Math.PI * 0.5, 0);
      playAnim("SkateVictory", 0.2, true);
      mixer.update(0.001);
      applyVictoryBoardInHand();
    } else if (trackPreview) {
      playAnim("StartIdle", 0.15, true);
      mixer.update(0.001);
      applyHoldBoardPose();
    } else {
      applyRideBoardPose();
      board.boardPivot.position.set(0, 0, 0);
      board.boardPivot.rotation.set(0, 0, 0);
      playAnim("SkateCruise", 0.12, true);
    }
  };

  const startIntro = ({ groundY = 0 } = {}) => {
    reset({ trackPreview: false, victory: false, groundY });
    z = INTRO_START_Z;
    speed = 5.8;
    targetSpeed = 5.8;
    introMode = true;
    introElapsed = 0;
    introReleased = false;
    introBoardDropped = false;
    pendingIntroPushes = 0;
    straightRunTimer = 0;
    root.position.set(x, y, z);
    shadow.mesh.position.set(x, groundY + 0.025, z);
    modelRoot.position.set(0, 0, 0);
    modelRoot.rotation.y = Math.PI;
    playAnim("SkateThrowDown", 0, true);
    mixer.update(0.001);
    applyIntroBoardInHand();
  };

  const finishIntroAndPush = (count = 2) => {
    introMode = false;
    introBoardDropped = true;
    z = Math.min(z, 0);
    speed = Math.max(speed, 10.6);
    applyRideBoardPose();
    board.boardPivot.position.set(0, 0, 0);
    board.boardPivot.rotation.set(0, 0, 0);
    pendingIntroPushes = Math.max(0, count);
    straightRunTimer = 0;
    if (pendingIntroPushes > 0) {
      pendingIntroPushes -= 1;
      speed += 1.35;
      playAnim("SkatePush", 0.08, true);
      onPush?.();
      pushCooldown = 4.2 + Math.random() * 2.2;
    } else {
      playAnim("SkateCruise", 0.12, true);
    }
  };

  const changeLane = (dir) => {
    const next = Math.max(0, Math.min(2, laneIndex + dir));
    if (next === laneIndex) return false;
    prevLaneIndex = laneIndex;
    laneIndex = next;
    pendingIntroPushes = 0;
    straightRunTimer = 0;
    if (grounded && stumbleTimer <= 0 && duckTimer <= 0 && !kickerPreload) {
      carveAnimTimer = 0.28;
      playAnim(dir < 0 ? "SkateCarveL" : "SkateCarveR", 0.08, true);
    }
    onCarve?.();
    return true;
  };

  const startOllieFlight = (
    launchVy,
    { isKicker = false, boostSec = 0, trickDef = TRICK_BY_ID.ollie } = {}
  ) => {
    grounded = false;
    duckTimer = 0;
    kickerPreload = false;
    pendingIntroPushes = 0;
    straightRunTimer = 0;
    if (isKicker) stumbleTimer = 0;
    vy = launchVy;
    currentLaunchVy = launchVy;
    isKickerAir = isKicker;
    if (boostSec > 0) speedBoostTimer = Math.max(speedBoostTimer, boostSec);
    activeAirTrick = trickDef || null;
    airTrickElapsed = 0;
    airTrickDuration = Math.max(0.45, (2 * launchVy) / Math.abs(GRAVITY));
    airTrickBoost = 1;
    const clipName = trickDef?.clip || "TrickOllie";
    playAnim(clipName, 0.05, true);
    if (clipName === "TrickOllie" && currentAction?.getClip) {
      const clipDur = currentAction.getClip().duration || 0.87;
      currentAction.setEffectiveTimeScale(clipDur / airTrickDuration);
    }
  };

  const hop = () => {
    if (stumbleTimer > 0) return false;
    pendingIntroPushes = 0;
    straightRunTimer = 0;
    if (grounded) {
      startOllieFlight(HOP_VEL, { isKicker: false, trickDef: TRICK_BY_ID.ollie });
      onHop?.();
      return true;
    }
    hopBuffer = HOP_BUFFER_SEC;
    return false;
  };

  const duck = () => {
    if (stumbleTimer > 0) return false;
    pendingIntroPushes = 0;
    straightRunTimer = 0;
    if (!grounded) {
      vy = Math.min(vy, FAST_FALL_VEL);
      duckTimer = 0.25;
      onDuck?.();
      return true;
    }
    duckTimer = DUCK_DURATION;
    playAnim("SkateCrouch", 0.07, currentAnimName !== "SkateCrouch");
    onDuck?.();
    return true;
  };

  const setKickerPreload = (enabled) => {
    kickerPreload = Boolean(enabled);
    if (kickerPreload) {
      pendingIntroPushes = 0;
      straightRunTimer = 0;
      if (grounded) {
        playAnim("SkateCrouch", 0.08, currentAnimName !== "SkateCrouch");
      }
    }
  };

  const launchFromKicker = (launchVy = 12.2, boostSec = 0.9, trickDef = null) => {
    startOllieFlight(launchVy, {
      isKicker: true,
      boostSec,
      trickDef: trickDef || TRICK_BY_ID.ollie,
    });
  };

  const startAirTrick = (trickDef, heightBoost = 1) => {
    if (!trickDef) return;
    activeAirTrick = trickDef;
    airTrickElapsed = 0;
    airTrickBoost = heightBoost;
    // Estimate remaining airtime until touchdown
    const estRemaining = Math.max(
      0.52,
      (vy + Math.sqrt(Math.max(0, vy * vy + 2 * Math.abs(GRAVITY) * Math.max(0, y)))) /
        Math.abs(GRAVITY)
    );
    airTrickDuration = estRemaining * 0.94;
    speedBoostTimer = Math.max(speedBoostTimer, 1.2);
    const clipName = trickDef.clip || "TrickFlip";
    playAnim(clipName, 0.06, true);
    if (clipName === "TrickGrab" && currentAction?.getClip) {
      const clipDur = currentAction.getClip().duration || 0.93;
      currentAction.setEffectiveTimeScale(clipDur / airTrickDuration);
    }
  };

  const resetBoardTransform = () => {
    board.boardPivot.rotation.order = "XYZ";
    board.boardPivot.position.set(0, 0, 0);
    board.boardPivot.rotation.set(0, 0, 0);
    applyRideBoardPose();
  };

  const triggerStumble = (isSideClip = false) => {
    if (invulnTimer > 0) return false;
    activeAirTrick = null;
    activeGrindTrick = null;
    grindPrimeBlend = 0;
    grindApproachClipActive = false;
    kickerPreload = false;
    pendingIntroPushes = 0;
    straightRunTimer = 0;
    resetBoardTransform();
    if (isSideClip) {
      laneIndex = prevLaneIndex;
      sideClipDipTimer = SIDE_CLIP_DIP_DURATION;
      invulnTimer = 0.45;
      playAnim("SkateCarveL", 0.05, true);
      return true;
    }
    stumbleTimer = STUMBLE_DURATION;
    invulnTimer = STUMBLE_DURATION + INVULN_DURATION;
    speed = Math.max(BASE_SPEED_START * 0.55, speed * 0.55);
    duckTimer = 0;
    playAnim("SkateBail", 0.06, true);
    return true;
  };

  /**
   * Pre-select and warm up the AnimationAction for the upcoming rail trick
   * (drawn/peeked from the bag of marbles) before the skater reaches the rail.
   */
  const primeGrind = (trickOrId) => {
    const trick =
      typeof trickOrId === "string"
        ? GRIND_TRICK_BY_ID[trickOrId] || null
        : trickOrId || null;
    if (!trick) return false;
    primedGrindTrick = trick;

    const clipName = trick.clip;
    const action = actions.get(clipName);
    if (action && !primedClipNames.has(clipName)) {
      primedClipNames.add(clipName);
      // Warm Three.js PropertyBindings & keyframe interpolants at zero weight
      // so locking onto the rail triggers zero first-frame binding hitch.
      if (action !== currentAction) {
        action.reset();
        action.setEffectiveWeight(0);
        action.play();
        mixer.update(0);
        action.stop();
      }
    }
    return true;
  };

  /**
   * Drive pre-grind anticipation while airborne approaching a rail so the
   * skater primes the animation and pre-rotates toward the rail trick before contact.
   */
  const setGrindApproach = (blend = 0) => {
    const clamped = THREE.MathUtils.clamp(blend, 0, 1);
    grindPrimeBlend = clamped;
    if (
      clamped >= 0.35 &&
      primedGrindTrick &&
      !grinding &&
      !grounded &&
      !isKickerAir &&
      stumbleTimer <= 0
    ) {
      if (!grindApproachClipActive || currentAnimName !== primedGrindTrick.clip) {
        grindApproachClipActive = true;
        playAnim(primedGrindTrick.clip, 0.09, false);
      }
    } else if (clamped <= 0.02) {
      grindApproachClipActive = false;
    }
  };

  const startGrind = (rail, groundY = 0, trickOrId = null) => {
    if (!rail) return false;
    const resolved =
      typeof trickOrId === "string"
        ? GRIND_TRICK_BY_ID[trickOrId]
        : trickOrId || primedGrindTrick || GRIND_TRICK_BY_ID["50-50"];
    grinding = true;
    activeRail = rail;
    activeGrindTrick = resolved || GRIND_TRICK_BY_ID["50-50"];
    grindPrimeBlend = 0;
    grindApproachClipActive = false;
    grindBalance = 0;
    grindSparkTimer = 0;
    activeAirTrick = null;
    kickerPreload = false;
    duckTimer = 0;
    stumbleTimer = 0;
    pendingIntroPushes = 0;
    straightRunTimer = 0;
    grounded = false;
    isKickerAir = false;
    vy = 0;
    vx = 0;
    laneIndex = rail.lane ?? laneIndex;
    prevLaneIndex = laneIndex;
    x = rail.x;
    y = groundY + (rail.height || 0.74);
    const clipName = activeGrindTrick.clip || "Grind5050";
    // If pre-grind approach already crossfaded into this clip, continue seamlessly
    playAnim(clipName, 0.06, currentAnimName !== clipName);
    return true;
  };

  const setGrindBalance = (val) => {
    grindBalance = THREE.MathUtils.clamp(val, -1, 1);
  };

  const finishGrind = () => {
    if (!grinding) return;
    grinding = false;
    activeRail = null;
    activeGrindTrick = null;
    grindPrimeBlend = 0;
    grindApproachClipActive = false;
    grindBalance = 0;
    grindCooldown = 0.35;
    speedBoostTimer = Math.max(speedBoostTimer, 0.65);
    grounded = false;
    vy = 4.2;
    resetBoardTransform();
    playAnim("TrickOllie", 0.05, true);
  };

  const ollieOffGrind = () => {
    if (!grinding) return false;
    grinding = false;
    activeRail = null;
    activeGrindTrick = null;
    grindPrimeBlend = 0;
    grindApproachClipActive = false;
    grindBalance = 0;
    grindCooldown = 0.4;
    grounded = false;
    vy = HOP_VEL * 1.05;
    activeAirTrick = TRICK_BY_ID.ollie;
    airTrickElapsed = 0;
    airTrickDuration = Math.max(0.45, (2 * vy) / Math.abs(GRAVITY));
    resetBoardTransform();
    playAnim("TrickOllie", 0.05, true);
    onHop?.();
    return true;
  };

  const bailFromGrind = (side = 1) => {
    grinding = false;
    activeRail = null;
    activeGrindTrick = null;
    grindPrimeBlend = 0;
    grindApproachClipActive = false;
    grindBalance = 0;
    grindCooldown = 0.65;
    grounded = false;
    vy = 2.6;
    vx = (side >= 0 ? 1 : -1) * 3.5;
    resetBoardTransform();
    triggerStumble(false);
  };

  const startFinishSequence = ({ groundY = 0 } = {}) => {
    activeAirTrick = null;
    activeGrindTrick = null;
    grindPrimeBlend = 0;
    grindApproachClipActive = false;
    kickerPreload = false;
    duckTimer = 0;
    stumbleTimer = 0;
    pendingIntroPushes = 0;
    straightRunTimer = 0;
    grinding = false;
    activeRail = null;
    grindBalance = 0;
    clearSparks();
    introMode = false;
    previewMode = false;
    victoryMode = false;
    grounded = true;
    vy = 0;
    y = groundY;
    vx = 0;
    finishMode = true;
    finishElapsed = 0;
    finishStartSpeed = Math.min(14.5, Math.max(10.5, speed));
    finishPopped = false;
    finishCaught = false;
    finishVictoryTriggered = false;
    finishCompleteNotified = false;
    resetBoardTransform();
    bodyTilt.rotation.set(0, 0, 0);
    bodyTilt.scale.set(1, 1, 1);
    bodyTilt.visible = true;
    playAnim("SkatePowerslide", 0.08, true);
    onPowerslide?.();
  };

  const setVictoryMode = (enabled) => {
    victoryMode = Boolean(enabled);
    previewMode = victoryMode;
    finishMode = false;
    activeAirTrick = null;
    activeGrindTrick = null;
    grindPrimeBlend = 0;
    grindApproachClipActive = false;
    grinding = false;
    activeRail = null;
    grindBalance = 0;
    clearSparks();
    bodyTilt.scale.set(1, 1, 1);
    bodyTilt.visible = true;
    board.boardPivot.rotation.order = "XYZ";
    if (victoryMode) {
      modelRoot.position.set(0, 0, 0);
      modelRoot.rotation.y = REGULAR_STANCE_YAW;
      bodyTilt.rotation.set(0, -Math.PI * 0.5, 0);
      playAnim("SkateVictory", 0.16, true);
      applyVictoryBoardInHand();
    } else {
      board.boardPivot.position.set(0, 0, 0);
      board.boardPivot.rotation.set(0, 0, 0);
      bodyTilt.rotation.set(0, 0, 0);
    }
  };

  const update = ({
    simDt,
    realDt,
    groundY = 0,
    trackLength = 1200,
    running = false,
    intro = false,
    finish = false,
    groundSlope = 0,
  }) => {
    if (finishMode && finish) {
      finishElapsed += realDt;
      const u = Math.min(1, finishElapsed / FINISH_DURATION);
      const brakeK = smooth01(u / 0.44);
      speed = finishStartSpeed * (1 - brakeK);
      z -= speed * realDt;
      x += (0 - x) * (1 - Math.exp(-3.5 * realDt));
      y = groundY;
      root.position.set(x, y, z);

      const turnK = smooth01(u / 0.24);
      bodyTilt.rotation.set(0, -Math.PI * 0.5 * turnK, 0);
      bodyTilt.scale.set(1, 1, 1);
      bodyTilt.visible = true;

      const modelY = (BOARD_HEIGHT - 0.012) * (1 - smooth01((u - 0.42) / 0.26));
      modelRoot.position.set(0, modelY, 0);
      modelRoot.rotation.y = REGULAR_STANCE_YAW;

      if (finishElapsed >= FINISH_DURATION && !finishVictoryTriggered) {
        finishVictoryTriggered = true;
        playAnim("SkateVictory", 0.14, true);
      }

      mixer.update(realDt);

      if (u < 0.55) {
        board.boardPivot.position.set(0, 0, 0);
        board.boardPivot.rotation.set(0, 0, 0);
        const dAngle = -(speed * realDt) / 0.028;
        for (const w of board.wheels) w.rotation.x += dAngle;
      } else if (u < 0.72) {
        if (!finishPopped) {
          finishPopped = true;
          onFinishPop?.();
        }
        applyVictoryBoardInHand();
        const k = smooth01((u - 0.55) / 0.17);
        board.boardPivot.position.lerpVectors(_finishOriginPos, _finishHoldPos, k);
        board.boardPivot.quaternion.slerpQuaternions(_finishFlatQuat, _finishHoldQuat, k);
      } else {
        if (!finishCaught) {
          finishCaught = true;
          onFinishCatch?.();
        }
        applyVictoryBoardInHand();
      }

      shadow.mesh.position.set(x, groundY + 0.025, z);
      shadow.mesh.scale.setScalar(1);

      if (finishElapsed >= FINISH_DURATION + FINISH_VICTORY_HOLD && !finishCompleteNotified) {
        finishCompleteNotified = true;
        onFinishComplete?.();
      }
      return;
    }
    if (introMode && intro) {
      introElapsed += realDt;
      const u = Math.min(1, introElapsed / INTRO_DURATION);
      speed = u < INTRO_RELEASE_U
        ? THREE.MathUtils.lerp(5.8, 7.6, u / INTRO_RELEASE_U)
        : THREE.MathUtils.lerp(7.6, 10.4, (u - INTRO_RELEASE_U) / (1 - INTRO_RELEASE_U));
      z = Math.max(0, z - speed * realDt);
      y = groundY;
      root.position.set(x, y, z);
      bodyTilt.rotation.set(0, 0, 0);
      bodyTilt.scale.set(1, 1, 1);
      bodyTilt.visible = true;

      mixer.update(realDt);

      if (u < INTRO_LAND_U) {
        modelRoot.position.set(0, 0, 0);
        modelRoot.rotation.y = Math.PI;
      } else {
        const mountK = smooth01((u - INTRO_LAND_U) / 0.14);
        const turnK = smooth01((u - 0.68) / 0.26);
        modelRoot.position.set(0, (BOARD_HEIGHT - 0.012) * mountK, 0);
        modelRoot.rotation.y = THREE.MathUtils.lerp(Math.PI, REGULAR_STANCE_YAW, turnK);
      }

      if (u < INTRO_RELEASE_U) {
        applyIntroBoardInHand();
      } else if (u < INTRO_LAND_U) {
        introReleased = true;
        const k = (u - INTRO_RELEASE_U) / (INTRO_LAND_U - INTRO_RELEASE_U);
        if (k < 0.55) {
          const d = smooth01(k / 0.55);
          board.boardPivot.position.lerpVectors(_introReleasePos, _introMidPos, d);
          board.boardPivot.quaternion.slerpQuaternions(_introReleaseQuat, _introMidQuat, d);
        } else {
          const d = smooth01((k - 0.55) / 0.45);
          board.boardPivot.position.lerpVectors(_introMidPos, _introTargetPos, d);
          board.boardPivot.quaternion.slerpQuaternions(_introMidQuat, _introFlatQuat, d);
        }
        if (k >= 0.88 && !introBoardDropped) {
          introBoardDropped = true;
          onBoardDrop?.();
        }
        if (k >= 0.6) {
          const dAngle = -(speed * realDt) / 0.028;
          for (const w of board.wheels) w.rotation.x += dAngle;
        }
      } else {
        if (!introBoardDropped) {
          introBoardDropped = true;
          onBoardDrop?.();
        }
        board.boardPivot.position.set(0, 0, 0);
        board.boardPivot.rotation.set(0, 0, 0);
        const dAngle = -(speed * realDt) / 0.028;
        for (const w of board.wheels) w.rotation.x += dAngle;
      }

      shadow.mesh.position.set(x, groundY + 0.025, z);
      shadow.mesh.scale.setScalar(1);
      return;
    }

    if (!previewMode && running) {
      if (grindCooldown > 0) grindCooldown = Math.max(0, grindCooldown - realDt);
      const progress = THREE.MathUtils.clamp(-z / Math.max(trackLength, 1), 0, 1);
      targetSpeed = THREE.MathUtils.lerp(BASE_SPEED_START, BASE_SPEED_END, progress);
      if (grinding) {
        targetSpeed *= 1.08;
      } else if (speedBoostTimer > 0) {
        speedBoostTimer = Math.max(0, speedBoostTimer - simDt);
        targetSpeed *= 1.18;
      }
      if (sideClipDipTimer > 0) {
        sideClipDipTimer = Math.max(0, sideClipDipTimer - simDt);
        targetSpeed *= 0.78;
      }

      const speedRate = stumbleTimer > 0 ? 1.5 : 3.2;
      speed += (targetSpeed - speed) * (1 - Math.exp(-speedRate * simDt));
      z -= speed * simDt;

      if (grinding && activeRail) {
        x += (activeRail.x - x) * (1 - Math.exp(-26 * simDt));
        vx = 0;
        y = groundY + (activeRail.height || 0.74);
        vy = 0;
        grindSparkTimer -= realDt;
        if (grindSparkTimer <= 0) {
          const isSlide = Boolean(activeGrindTrick?.isSlide);
          const offsets = activeGrindTrick?.sparkOffsetsZ || [0.18];
          grindSparkTimer = isSlide ? 0.036 : 0.024;
          const zOff0 = offsets[Math.floor(Math.random() * offsets.length)];
          emitSpark(x, y, z, zOff0, isSlide);
          if (!isSlide && Math.random() < 0.65) {
            const zOff1 = offsets[Math.floor(Math.random() * offsets.length)];
            emitSpark(x, y, z, zOff1, false);
          }
        }
      } else {
        // Lane spring carving
        const laneTargetX = LANE_X[laneIndex];
        const ax = (laneTargetX - x) * LANE_SPRING_K - vx * LANE_SPRING_C;
        vx += ax * simDt;
        x += vx * simDt;
      }

      if (carveAnimTimer > 0) carveAnimTimer = Math.max(0, carveAnimTimer - simDt);
      if (landAnimTimer > 0) landAnimTimer = Math.max(0, landAnimTimer - simDt);

      // Vertical physics
      if (hopBuffer > 0) hopBuffer = Math.max(0, hopBuffer - realDt);
      if (grinding) {
        // Vertical position locked to active rail above
      } else if (!grounded) {
        vy += GRAVITY * simDt;
        y += vy * simDt;
        if (y <= groundY) {
          const hadKickerAir = isKickerAir;
          y = groundY;
          vy = 0;
          grounded = true;
          isKickerAir = false;
          activeAirTrick = null;
          grindPrimeBlend = 0;
          grindApproachClipActive = false;
          resetBoardTransform();
          if (hopBuffer > 0 && stumbleTimer <= 0) {
            hopBuffer = 0;
            startOllieFlight(HOP_VEL, { isKicker: false, trickDef: TRICK_BY_ID.ollie });
            onHop?.();
          } else if (stumbleTimer <= 0) {
            landAnimTimer = hadKickerAir ? 0.26 : 0.18;
            playAnim("SkateLand", 0.05, true);
          }
          onLand?.(hadKickerAir);
        }
      } else {
        y = groundY;
        grindPrimeBlend = 0;
        grindApproachClipActive = false;
        if (Math.abs(vx) < 0.35) straightRunTimer += simDt;
        else straightRunTimer = 0;

        // Opening 2 pushes + periodic straight-segment cruise pushes when unobstructed
        if (
          stumbleTimer <= 0 &&
          duckTimer <= 0 &&
          !kickerPreload &&
          carveAnimTimer <= 0 &&
          landAnimTimer <= 0
        ) {
          const pushFinished =
            currentAnimName === "SkatePush" &&
            currentAction &&
            !currentAction.isRunning();

          if (pendingIntroPushes > 0) {
            if (currentAnimName !== "SkatePush" || pushFinished) {
              pendingIntroPushes -= 1;
              speed += 1.35;
              playAnim("SkatePush", 0.06, true);
              onPush?.();
              pushCooldown = 4.2 + Math.random() * 2.2;
            }
          } else if (pushFinished) {
            playAnim("SkateCruise", 0.14);
          } else if (currentAnimName !== "SkatePush" && currentAnimName !== "SkateCruise") {
            playAnim("SkateCruise", 0.14);
          } else if (currentAnimName === "SkateCruise") {
            if (straightRunTimer >= 0.85 && groundSlope >= -0.25) {
              pushCooldown -= simDt;
              if (pushCooldown <= 0) {
                pushCooldown = 4.2 + Math.random() * 2.4;
                playAnim("SkatePush", 0.12, true);
                onPush?.();
              }
            }
          }
        }
      }

      if (duckTimer > 0) {
        duckTimer = Math.max(0, duckTimer - simDt);
        if (duckTimer === 0 && grounded && !kickerPreload && stumbleTimer <= 0) {
          playAnim("SkateCruise", 0.14);
        }
      }
      if (!grinding && stumbleTimer > 0) {
        stumbleTimer = Math.max(0, stumbleTimer - realDt);
        if (stumbleTimer === 0 && grounded) {
          playAnim("SkateCruise", 0.16);
        }
      }
      if (invulnTimer > 0) invulnTimer = Math.max(0, invulnTimer - realDt);

      // Spin wheels proportional to forward speed when grounded
      if (grounded) {
        const dAngle = -(speed * simDt) / 0.028;
        for (const w of board.wheels) w.rotation.x += dAngle;
      }
    } else {
      y = groundY;
      x += (LANE_X[laneIndex] - x) * (1 - Math.exp(-8 * realDt));
      vx = 0;
      bodyTilt.visible = true;
      if (victoryMode && currentAnimName !== "SkateVictory") playAnim("SkateVictory", 0.18);
      else if (!victoryMode && currentAnimName !== "StartIdle") playAnim("StartIdle", 0.18);
    }

    root.position.set(x, y, z);

    // Visual banking, crouch compression (subtle since SkateCrouch anim exists), board trick kinematics
    if (previewMode && !victoryMode) {
      mixer.update(simDt);
      applyHoldBoardPose();
    } else if (victoryMode) {
      modelRoot.position.set(0, 0, 0);
      modelRoot.rotation.y = REGULAR_STANCE_YAW;
      bodyTilt.rotation.set(0, -Math.PI * 0.5, 0);
      mixer.update(simDt);
      applyVictoryBoardInHand();
    } else {
      applyRideBoardPose();
      const bankZ = THREE.MathUtils.clamp(-vx * 0.042, -0.32, 0.32);
      const hasRealAnims = actions.has("SkateCrouch");
      const targetScaleY = !hasRealAnims && (duckTimer > 0 || kickerPreload) ? 0.65 : 1.0;
      bodyTilt.scale.y += (targetScaleY - bodyTilt.scale.y) * Math.min(1, realDt * 18);

      if (grinding) {
        const trick = activeGrindTrick || GRIND_TRICK_BY_ID["50-50"];
        const pose = trick.sampleGrindPose(grindBalance);
        bodyTilt.rotation.set(0.04, 0, -grindBalance * 0.42);
        board.boardPivot.rotation.order = "YXZ";
        board.boardPivot.rotation.set(pose.pitchX, pose.yawY, pose.rollZ);
        board.boardPivot.position.set(pose.boardX, pose.boardY, pose.boardZ);
        modelRoot.position.set(pose.boardX, pose.boardY + BOARD_HEIGHT - 0.012, pose.boardZ);
        modelRoot.rotation.y = REGULAR_STANCE_YAW + pose.bodyYawY;
      } else if (stumbleTimer > 0) {
        board.boardPivot.rotation.order = "XYZ";
        bodyTilt.rotation.set(
          Math.sin(stumbleTimer * 18) * 0.14,
          0,
          Math.sin(stumbleTimer * 26) * 0.22
        );
        board.boardPivot.rotation.set(0, 0, Math.sin(stumbleTimer * 22) * 0.35);
        board.boardPivot.position.set(0, 0, 0);
      } else if (!grounded && activeAirTrick) {
        airTrickElapsed += simDt;
        const u = Math.min(1, airTrickElapsed / Math.max(airTrickDuration, 0.2));
        const pose = activeAirTrick.sampleBoardPose(u, airTrickBoost);
        const lead =
          !isKickerAir && grindPrimeBlend > 0.02 && primedGrindTrick
            ? primedGrindTrick.primeLeadPose
            : null;
        if (lead) {
          const k = smooth01(grindPrimeBlend);
          board.boardPivot.rotation.order = "YXZ";
          board.boardPivot.rotation.set(
            THREE.MathUtils.lerp(pose.pitchX, lead.pitchX, k),
            THREE.MathUtils.lerp(pose.yawY, lead.yawY, k),
            THREE.MathUtils.lerp(pose.rollZ, lead.rollZ, k)
          );
          board.boardPivot.position.set(0, pose.liftY * (1 - k * 0.65), 0);
          modelRoot.rotation.y = REGULAR_STANCE_YAW + lead.yawY * k;
          bodyTilt.rotation.set(
            THREE.MathUtils.clamp(vy * 0.008, -0.06, 0.08),
            pose.bodyYawY,
            bankZ * 0.35
          );
        } else {
          board.boardPivot.rotation.order = "XYZ";
          board.boardPivot.rotation.set(pose.pitchX, pose.yawY, pose.rollZ);
          board.boardPivot.position.set(0, pose.liftY, 0);
          const bodyPitchX =
            activeAirTrick.id === "ollie"
              ? THREE.MathUtils.clamp(vy * 0.008, -0.06, 0.08)
              : activeAirTrick.id === "indy-grab"
                ? THREE.MathUtils.clamp(vy * 0.01, -0.08, 0.1)
                : THREE.MathUtils.clamp(vy * 0.025, -0.2, 0.25);
          bodyTilt.rotation.set(bodyPitchX, pose.bodyYawY, bankZ * 0.4);
        }
      } else if (!grounded) {
        const lead =
          !isKickerAir && grindPrimeBlend > 0.02 && primedGrindTrick
            ? primedGrindTrick.primeLeadPose
            : null;
        if (lead) {
          const k = smooth01(grindPrimeBlend);
          board.boardPivot.rotation.order = "YXZ";
          board.boardPivot.rotation.set(lead.pitchX * k, lead.yawY * k, lead.rollZ * k);
          board.boardPivot.position.set(0, 0, 0);
          modelRoot.rotation.y = REGULAR_STANCE_YAW + lead.yawY * k;
          bodyTilt.rotation.set(0, 0, bankZ * 0.35);
        } else {
          board.boardPivot.rotation.order = "XYZ";
          bodyTilt.rotation.set(
            isKickerAir ? THREE.MathUtils.clamp(vy * 0.028, -0.22, 0.3) : 0,
            0,
            bankZ * 0.45
          );
          board.boardPivot.rotation.set(
            THREE.MathUtils.clamp(vy * 0.022, -0.18, 0.28),
            0,
            0
          );
          board.boardPivot.position.set(0, 0, 0);
        }
      } else {
        board.boardPivot.rotation.order = "XYZ";
        bodyTilt.rotation.set(0, 0, bankZ);
        board.boardPivot.rotation.set(0, 0, 0);
        board.boardPivot.position.set(0, 0, 0);
      }
      mixer.update(simDt);
    }

    if (invulnTimer > 0 && running) {
      blinkPhase += realDt * 12;
      bodyTilt.visible = Math.floor(blinkPhase) % 2 === 0;
    } else {
      bodyTilt.visible = true;
    }

    const heightAboveGround = Math.max(0, y - groundY);
    const shadowScale = THREE.MathUtils.clamp(1 - heightAboveGround * 0.16, 0.34, 1.0);
    shadow.mesh.position.set(x, groundY + 0.025, z);
    shadow.mesh.scale.setScalar(shadowScale);

    // Update trailing PS1 grind sparks
    for (const sp of sparkPool) {
      if (sp.life <= 0) continue;
      sp.life -= realDt;
      if (sp.life <= 0) {
        sp.mesh.visible = false;
        continue;
      }
      sp.vy -= 12 * realDt;
      sp.mesh.position.x += sp.vx * realDt;
      sp.mesh.position.y += sp.vy * realDt;
      sp.mesh.position.z += sp.vz * realDt;
      sp.mesh.scale.setScalar(Math.max(0.15, sp.life / sp.maxLife));
    }
  };

  const getAABB = () => {
    const height = duckTimer > 0 ? 0.95 : 1.72;
    return {
      minX: x - 0.34,
      maxX: x + 0.34,
      minY: y,
      maxY: y + height,
      minZ: z - 0.36,
      maxZ: z + 0.36,
    };
  };

  const dispose = () => {
    mixer.stopAllAction();
    board.dispose();
    shadow.dispose();
    for (const sp of sparkPool) scene.remove(sp.mesh);
    sparkGeo.dispose();
    sparkMatGold.dispose();
    sparkMatWhite.dispose();
    sparkMatOrange.dispose();
    const geos = new Set();
    const mats = new Set();
    const maps = new Set();
    for (const entry of skinEntries.values()) {
      for (const g of entry.geometries) geos.add(g);
      for (const m of entry.materials) {
        mats.add(m);
        if (m.map) maps.add(m.map);
      }
    }
    for (const g of geos) g.dispose();
    for (const t of maps) t.dispose();
    for (const m of mats) m.dispose();
    scene.remove(root);
    scene.remove(shadow.mesh);
  };

  return {
    root,
    modelRoot,
    boardPivot: board.boardPivot,
    setSkin,
    getSkin: () => currentSkinId,
    reset,
    startIntro,
    finishIntroAndPush,
    startFinishSequence,
    isBoardOnGround: () => !introMode || introBoardDropped,
    changeLane,
    hop,
    duck,
    setKickerPreload,
    launchFromKicker,
    startAirTrick,
    primeGrind,
    setGrindApproach,
    startGrind,
    setGrindBalance,
    finishGrind,
    ollieOffGrind,
    bailFromGrind,
    triggerStumble,
    setVictoryMode,
    update,
    getAABB,
    setPreviewMode: (v) => {
      previewMode = Boolean(v);
    },
    getState: () => ({
      x,
      y,
      z,
      vx,
      vy,
      laneIndex,
      prevLaneIndex,
      speed,
      grounded,
      ducking: duckTimer > 0,
      stumbling: stumbleTimer > 0,
      invulnerable: invulnTimer > 0,
      isKickerAir,
      grinding,
      grindCooldown,
      grindRailId: activeRail?.id || null,
      activeGrindTrick: activeGrindTrick?.id || null,
      primedGrindTrick: primedGrindTrick?.id || null,
      grindPrimeBlend,
      boardOnGround: !introMode || introBoardDropped,
      currentAnim: currentAnimName,
      activeTrick: activeAirTrick?.id || null,
      launchVy: currentLaunchVy,
    }),
    dispose,
  };
}
