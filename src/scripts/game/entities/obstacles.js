import * as THREE from "three";
import { createPS1Material } from "../../ps1/ps1-material.js";

export function aabbIntersects(a, b) {
  return (
    a.minX <= b.maxX &&
    a.maxX >= b.minX &&
    a.minY <= b.maxY &&
    a.maxY >= b.minY &&
    a.minZ <= b.maxZ &&
    a.maxZ >= b.minZ
  );
}

/**
 * Shared low-poly graybox obstacle materials & geometry pool so chunks keep
 * draw calls and GPU memory minimal during Phase 1.
 */
export function createGrayboxObstacleFactory(worldUniforms) {
  const mats = {
    low: createPS1Material(null, worldUniforms, { color: 0xf27d32 }),
    lowStripe: createPS1Material(null, worldUniforms, { color: 0xf4f4f6 }),
    high: createPS1Material(null, worldUniforms, { color: 0xe64d4d }),
    highLeg: createPS1Material(null, worldUniforms, { color: 0x4b515d }),
    full: createPS1Material(null, worldUniforms, { color: 0x3f6ea6 }),
    fullWindow: createPS1Material(null, worldUniforms, { color: 0xffe4a0 }),
    moving: createPS1Material(null, worldUniforms, { color: 0xf0c94d }),
    kicker: createPS1Material(null, worldUniforms, { color: 0x45c4b0 }),
    kickerEdge: createPS1Material(null, worldUniforms, { color: 0xffffff }),
  };

  const geos = {
    lowBox: new THREE.BoxGeometry(1.45, 0.58, 0.5),
    lowStripe: new THREE.BoxGeometry(1.47, 0.14, 0.52),
    highBeam: new THREE.BoxGeometry(1.85, 0.52, 0.45),
    highLeg: new THREE.BoxGeometry(0.14, 1.85, 0.14),
    fullBody: new THREE.BoxGeometry(1.72, 2.35, 3.8),
    fullGlass: new THREE.BoxGeometry(1.52, 0.62, 0.08),
    movingBody: new THREE.BoxGeometry(1.62, 2.0, 3.0),
  };

  // Wedge geometry for sloped kicker ramp (facing +Z approach, lip at -Z)
  const rampShape = new THREE.Shape();
  rampShape.moveTo(0, 0);
  rampShape.lineTo(3.4, 0);
  rampShape.lineTo(3.4, 0.92);
  rampShape.closePath();
  const rampGeo = new THREE.ExtrudeGeometry(rampShape, {
    depth: 1.75,
    bevelEnabled: false,
  });
  // Align so ramp climbs as skater travels toward -Z
  rampGeo.translate(-1.7, 0, -0.875);
  rampGeo.rotateY(Math.PI / 2);
  geos.kicker = rampGeo;

  const lipGeo = new THREE.BoxGeometry(1.78, 0.08, 0.22);
  geos.kickerLip = lipGeo;

  const buildMesh = (kind) => {
    const group = new THREE.Group();
    if (kind === "low") {
      const body = new THREE.Mesh(geos.lowBox, mats.low);
      body.position.y = 0.29;
      const stripe = new THREE.Mesh(geos.lowStripe, mats.lowStripe);
      stripe.position.y = 0.4;
      group.add(body, stripe);
    } else if (kind === "high") {
      const beam = new THREE.Mesh(geos.highBeam, mats.high);
      beam.position.y = 1.62;
      const legL = new THREE.Mesh(geos.highLeg, mats.highLeg);
      legL.position.set(-0.84, 0.92, 0);
      const legR = new THREE.Mesh(geos.highLeg, mats.highLeg);
      legR.position.set(0.84, 0.92, 0);
      group.add(beam, legL, legR);
    } else if (kind === "full") {
      const body = new THREE.Mesh(geos.fullBody, mats.full);
      body.position.y = 1.175;
      const win = new THREE.Mesh(geos.fullGlass, mats.fullWindow);
      win.position.set(0, 1.55, 1.9);
      group.add(body, win);
    } else if (kind === "moving") {
      const body = new THREE.Mesh(geos.movingBody, mats.moving);
      body.position.y = 1.0;
      const win = new THREE.Mesh(geos.fullGlass, mats.fullWindow);
      win.position.set(0, 1.35, 1.5);
      group.add(body, win);
    } else if (kind === "kicker") {
      const ramp = new THREE.Mesh(geos.kicker, mats.kicker);
      const lip = new THREE.Mesh(geos.kickerLip, mats.kickerEdge);
      lip.position.set(0, 0.9, -1.66);
      group.add(ramp, lip);
    }
    return group;
  };

  const getColliderBounds = (spec, worldZ, groundY) => {
    const cx = spec.x;
    if (spec.kind === "low") {
      return {
        minX: cx - 0.72,
        maxX: cx + 0.72,
        minY: groundY,
        maxY: groundY + 0.62,
        minZ: worldZ - 0.3,
        maxZ: worldZ + 0.3,
      };
    }
    if (spec.kind === "high") {
      return {
        minX: cx - 0.88,
        maxX: cx + 0.88,
        minY: groundY + 1.26,
        maxY: groundY + 2.0,
        minZ: worldZ - 0.28,
        maxZ: worldZ + 0.28,
      };
    }
    if (spec.kind === "full") {
      return {
        minX: cx - 0.84,
        maxX: cx + 0.84,
        minY: groundY,
        maxY: groundY + 2.38,
        minZ: worldZ - 1.85,
        maxZ: worldZ + 1.85,
      };
    }
    if (spec.kind === "moving") {
      return {
        minX: cx - 0.8,
        maxX: cx + 0.8,
        minY: groundY,
        maxY: groundY + 2.05,
        minZ: worldZ - 1.48,
        maxZ: worldZ + 1.48,
      };
    }
    return null;
  };

  const dispose = () => {
    for (const g of Object.values(geos)) g.dispose();
    for (const m of Object.values(mats)) m.dispose();
  };

  return { buildMesh, getColliderBounds, dispose };
}
