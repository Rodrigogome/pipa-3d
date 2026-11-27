import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLookDelta,
  createInitialPlayerState,
  getCompassInfo,
  JUMP_VELOCITY,
  PLAYER_RADIUS,
  stepPlayer,
} from './physics';
import {
  buildNeighborhoodData,
  climbingRoadCenterX,
  getZoneName,
  SPAWN_POINT,
  surfaceHeightAt,
  terrainHeightAt,
  WALKABLE_LAJES,
  WORLD_BOUNDS,
} from './worldLayout';
import { FAVELA_SHOP_BOUNDS, isNearShopCounter } from './kiteShopWorld';

const EMPTY_INPUT = {
  forward: 0,
  strafe: 0,
  sprint: false,
  jumpPressed: false,
  jumpHeld: false,
};

test('spawn point is clear of colliders and grounded cleanly', () => {
  const world = buildNeighborhoodData();
  const player = createInitialPlayerState();

  assert.equal(player.x, SPAWN_POINT.x);
  assert.equal(player.z, SPAWN_POINT.z);
  assert.equal(player.isGrounded, true);
  assert.ok(player.y >= 0 && player.y <= 0.2);

  // Stepping with zero input must not move player into a collider
  for (let i = 0; i < 30; i++) {
    stepPlayer(player, EMPTY_INPUT, 0.016, world.boxColliders, world.cylinderColliders);
  }
  assert.ok(Math.abs(player.x - SPAWN_POINT.x) < 0.01);
  assert.ok(Math.abs(player.z - SPAWN_POINT.z) < 0.01);
});

test('terrain and surface heights distinguish roads, sidewalks, climbing valley, Favela hillside, and Pedra Grande', () => {
  const roadY = surfaceHeightAt(0, 10); // Rua Principal
  const sidewalkY = surfaceHeightAt(0, 4.2); // North sidewalk of Rua Principal
  const valleyLowY = terrainHeightAt(0, -60);
  const favelaMidY = terrainHeightAt(0, -240);
  const favelaTopY = terrainHeightAt(0, -395);
  const mountainPeakY = terrainHeightAt(0, -490);

  assert.equal(roadY, 0);
  assert.ok(Math.abs(sidewalkY - 0.14) < 0.001);
  assert.ok(valleyLowY > 0.2);
  assert.ok(favelaMidY > 25.0);
  assert.ok(favelaTopY > favelaMidY + 35);
  assert.ok(mountainPeakY > 130, `Expected Pedra Grande peak > 130m, got ${mountainPeakY}`);
});

test('player walks forward in camera direction and jumps/lands cleanly', () => {
  const world = buildNeighborhoodData();
  const player = createInitialPlayerState();
  player.yaw = 0; // Looking straight North (-Z)
  const startZ = player.z;

  // Walk forward for 0.5s
  for (let i = 0; i < 30; i++) {
    stepPlayer(
      player,
      { ...EMPTY_INPUT, forward: 1 },
      1 / 60,
      world.boxColliders,
      world.cylinderColliders,
    );
  }
  assert.ok(player.z < startZ - 1.5, 'Expected player to advance along -Z');
  assert.ok(player.walkDistance > 1.5);

  // Jump
  const jumpRes = stepPlayer(
    player,
    { ...EMPTY_INPUT, jumpPressed: true, jumpHeld: true },
    1 / 60,
    world.boxColliders,
    world.cylinderColliders,
  );
  assert.equal(jumpRes.justJumped, true);
  assert.equal(player.isGrounded, false);
  assert.ok(player.vy > JUMP_VELOCITY * 0.8);

  // Simulate until landing
  let landed = false;
  for (let i = 0; i < 120; i++) {
    const res = stepPlayer(
      player,
      { ...EMPTY_INPUT, jumpHeld: true },
      1 / 60,
      world.boxColliders,
      world.cylinderColliders,
    );
    if (res.justLanded) {
      landed = true;
      break;
    }
  }
  assert.equal(landed, true);
  assert.equal(player.isGrounded, true);
});

test('box and cylinder colliders prevent penetration and allow wall sliding', () => {
  const world = buildNeighborhoodData();
  const player = createInitialPlayerState();
  // Place just east of house-w1 (x: -29.5, depth: 8.5 rotated 90deg -> halfX = 4.25 -> maxX = -25.25)
  const houseW1 = world.boxColliders.find((b) => b.id === 'col-house-w1');
  assert.ok(houseW1);
  player.x = houseW1.maxX + 0.6;
  player.z = -3.5;
  player.y = 0;
  player.yaw = Math.PI / 2; // Facing West (-X)

  // Walk West + slightly North into the wall for 1 second
  for (let i = 0; i < 60; i++) {
    stepPlayer(
      player,
      { ...EMPTY_INPUT, forward: 1, strafe: 0.5 },
      1 / 60,
      world.boxColliders,
      world.cylinderColliders,
    );
  }

  assert.ok(
    player.x >= houseW1.maxX + PLAYER_RADIUS - 0.01,
    `Player penetrated house wall: x=${player.x}, minAllowed=${houseW1.maxX + PLAYER_RADIUS}`,
  );
  assert.ok(player.z < -3.5 - 0.5, 'Player should slide along the wall on Z');

  // Test world bounds clamping
  player.x = WORLD_BOUNDS.maxX + 10;
  stepPlayer(player, EMPTY_INPUT, 1 / 60, world.boxColliders, world.cylinderColliders);
  assert.ok(player.x <= WORLD_BOUNDS.maxX - PLAYER_RADIUS + 0.001);
});

test('look delta wraps yaw 360 degrees and clamps vertical pitch', () => {
  const player = createInitialPlayerState();
  player.yaw = 0;
  player.pitch = 0;

  // Full 360 rotation
  applyLookDelta(player, 4000, 0, 1);
  assert.ok(player.yaw >= 0 && player.yaw < Math.PI * 2);

  // Extreme upward pitch clamps safely below 90 degrees
  applyLookDelta(player, 0, -5000, 1);
  assert.ok(player.pitch <= Math.PI * 0.46 + 0.001);

  // Extreme downward pitch clamps safely above -90 degrees
  applyLookDelta(player, 0, 10000, 1);
  assert.ok(player.pitch >= -Math.PI * 0.46 - 0.001);

  const north = getCompassInfo(0);
  assert.equal(north.label, 'N');
});

test('zone detection identifies expanded Bairro, climbing valley, Favela, shops, walkable lajes, and rocky mountain', () => {
  assert.equal(getZoneName(4, -10), 'Campinho de Terra');
  assert.equal(getZoneName(4, 30), 'Área Aberta · Lajão do Vento');
  assert.equal(getZoneName(0, 10), 'Rua Principal');
  assert.equal(getZoneName(48, 84), 'Campo do Sol');
  assert.equal(getZoneName(-42, 84), 'Praça dos Coqueiros');
  assert.equal(getZoneName(climbingRoadCenterX(-130), -130), 'Estrada da Subida');
  assert.equal(getZoneName(0, -130), 'Escadaria do Vale');
  assert.equal(getZoneName(60, -130), 'Vale Verde · Subida do Morro');
  assert.equal(getZoneName(-19, -251, FAVELA_SHOP_BOUNDS.floorY), 'Loja Pipas da Laje');
  assert.equal(getZoneName(0, -242), 'Largo da Favela');
  assert.equal(getZoneName(0, -450), 'Paredão da Pedra Grande');
});

test('Favela shop counter prompt works inside Favela shop and walkable laje stairs ascend smoothly without snagging', () => {
  const world = buildNeighborhoodData();
  assert.ok(world.houses.length > 180, `Expected > 180 giant-map houses, got ${world.houses.length}`);

  // Favela shop proximity
  assert.equal(
    isNearShopCounter({ x: -19.2, y: FAVELA_SHOP_BOUNDS.floorY, z: -251.0 }),
    true,
  );
  assert.equal(isNearShopCounter({ x: 2.0, y: 26.0, z: -236.0 }), false);

  // Player climbs exterior staircase onto first walkable laje smoothly
  const laje0 = WALKABLE_LAJES[0];
  assert.ok(laje0);
  const climber = createInitialPlayerState();
  climber.x = (laje0.stairMinX + laje0.stairMaxX) / 2;
  climber.z = laje0.stairMaxZ + 1.0;
  climber.y = surfaceHeightAt(climber.x, climber.z);
  climber.yaw = 0; // Face North (-Z) up stair onto rooftop

  for (let i = 0; i < 160; i++) {
    stepPlayer(
      climber,
      { ...EMPTY_INPUT, forward: 1, sprint: true },
      1 / 60,
      world.boxColliders,
      world.cylinderColliders,
    );
  }

  assert.ok(
    climber.z <= laje0.maxZ && climber.z >= laje0.minZ,
    `Climber should step onto walkable laje rooftop (${laje0.minZ}..${laje0.maxZ}), got z=${climber.z}`,
  );
  assert.ok(
    Math.abs(climber.y - laje0.floorY) < 0.25,
    `Climber height ${climber.y} should match laje floorY ${laje0.floorY}`,
  );
  assert.equal(getZoneName(climber.x, climber.z, climber.y), 'Laje da Favela');
});
