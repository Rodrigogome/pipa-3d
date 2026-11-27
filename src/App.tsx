import { useCallback, useEffect, useRef, useState } from 'react';
import { BikeShopModal } from './components/BikeShopModal';
import { HudOverlay } from './components/HudOverlay';
import { InventoryModal } from './components/InventoryModal';
import { MobileControls } from './components/MobileControls';
import { PauseModal } from './components/PauseModal';
import { ShopModal } from './components/ShopModal';
import { TitleScreen } from './components/TitleScreen';
import {
  createInitialInventoryState,
  type InventoryState,
} from './game/kiteInventory';
import { ThreeEngine } from './game/ThreeEngine';
import type { GamePhase, GameSettings, HudSnapshot } from './game/types';

const INITIAL_HUD: HudSnapshot = {
  zone: 'Área Aberta · Lajão do Vento',
  compassDeg: 355,
  compassLabel: 'N',
  altitude: 0,
  isGrounded: true,
  isSprinting: false,
  pointerLocked: false,
  kiteMode: 'stowed',
  lineLength: 15.5,
  tensionPct: 38,
  windSpeedKmh: 26,
  kiteAltitude: 0,
  canCollect: false,
  kiteHint: null,
  isPulling: false,
  isSpinning: false,
  desbiqueActive: false,
  bicoAngleDeg: 5,
  lineSlackM: 0,
  nearShopCounter: false,
  isZooming: false,
  rigPalmRollDeg: -6,
  rigCupped: 0,
  rigZoomDropY: 0,
  rigReelBlend: 0,
  equippedKiteName: null,
  equippedKiteModelId: null,
  equippedHasRabiola: false,
  equippedRabiolaMeters: 0,
  coins: 150,
  cruzoActive: false,
  cruzoProgressPct: 0,
  cruzoBotName: null,
  rabiolaSnagActive: false,
  rabiolaSnagMode: null,
  rabiolaSnagTargetName: null,
  rabiolaSnagProgressPct: 0,
  rabiolaSnagRemainingSec: 0,
  nearbyCutKiteName: null,
  nearbyGrabbableLineKiteName: null,
  isHoldingRecoveredLine: false,
  maxLineLength: 55,
  botsFlyingCount: 0,
  cutKitesCount: 0,
  nearBikeShopCounter: false,
  ownedBikesCount: 0,
  equippedBikeName: null,
  isRidingBike: false,
  bikeSpeedKmh: 0,
  activeBairroHunters: 0,
  activeFavelaHunters: 0,
  botMaxLineMin: 300,
  botMaxLineMax: 500,
};

function checkAutostart(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1';
}

function detectTouchLayout(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return coarse || window.innerWidth < 900;
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<ThreeEngine | null>(null);

  const [phase, setPhase] = useState<GamePhase>(() =>
    checkAutostart() ? 'playing' : 'title',
  );
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [inventory, setInventory] = useState<InventoryState>(() =>
    createInitialInventoryState(),
  );
  const [settings, setSettings] = useState<GameSettings>({
    sensitivity: 1.0,
    muted: false,
    showHelp: false,
  });
  const [isTouchLayout, setIsTouchLayout] = useState<boolean>(detectTouchLayout);

  const phaseRef = useRef<GamePhase>(phase);
  phaseRef.current = phase;

  // Keep body data-state synchronized with GamePhase
  useEffect(() => {
    document.body.dataset.state = phase;
    engineRef.current?.setPhase(phase);
  }, [phase]);

  // Keep engine settings synchronized
  useEffect(() => {
    engineRef.current?.updateSettings(settings);
  }, [settings]);

  // Track responsive touch layout on resize
  useEffect(() => {
    const onResize = () => setIsTouchLayout(detectTouchLayout());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleToggleMute = useCallback(() => {
    setSettings((prev) => ({ ...prev, muted: !prev.muted }));
  }, []);

  const handlePauseRequested = useCallback(() => {
    setPhase((prev) => (prev === 'playing' ? 'paused' : prev));
  }, []);

  const handleOpenShop = useCallback(() => {
    if (engineRef.current) {
      setInventory(engineRef.current.getInventoryState());
    }
    setPhase((prev) => (prev === 'playing' ? 'shop' : prev));
  }, []);

  const handleOpenBikeShop = useCallback(() => {
    if (engineRef.current) {
      setInventory(engineRef.current.getInventoryState());
    }
    setPhase((prev) => (prev === 'playing' ? 'bike_shop' : prev));
  }, []);

  const handleOpenInventory = useCallback(() => {
    if (engineRef.current) {
      setInventory(engineRef.current.getInventoryState());
    }
    setPhase((prev) => (prev === 'playing' ? 'inventory' : prev));
  }, []);

  // Mount Three.js engine once in isolated sibling ref container
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const engine = new ThreeEngine(mountEl, {
      onHudUpdate: (snapshot) => setHud(snapshot),
      onPauseRequested: () => handlePauseRequested(),
      onToggleMute: () => handleToggleMute(),
      onOpenShop: () => handleOpenShop(),
      onOpenBikeShop: () => handleOpenBikeShop(),
      onOpenInventory: () => handleOpenInventory(),
      onInventoryChanged: (nextInv) => setInventory(nextInv),
    });
    engineRef.current = engine;
    setInventory(engine.getInventoryState());
    engine.setPhase(phaseRef.current);

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [handleOpenBikeShop, handleOpenInventory, handleOpenShop, handlePauseRequested, handleToggleMute]);

  const handleStart = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    document.body.dataset.state = 'playing';
    setPhase('playing');
  }, []);

  const handleResume = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    document.body.dataset.state = 'playing';
    setPhase('playing');
  }, []);

  const handleResetPosition = useCallback(() => {
    engineRef.current?.resetPlayerPosition();
    document.body.dataset.state = 'playing';
    setPhase('playing');
  }, []);

  const handleReturnTitle = useCallback(() => {
    engineRef.current?.resetPlayerPosition();
    document.body.dataset.state = 'title';
    setPhase('title');
  }, []);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#162436]">
      {/* Isolated WebGL Canvas Mount */}
      <div ref={canvasMountRef} className="fixed inset-0 z-0" />

      {/* Game Shell Overlays */}
      {phase === 'title' && <TitleScreen onStart={handleStart} />}

      {phase === 'playing' && (
        <>
          <HudOverlay
            hud={hud}
            settings={settings}
            isTouchLayout={isTouchLayout}
            onToggleMute={handleToggleMute}
            onToggleHelp={() =>
              setSettings((prev) => ({ ...prev, showHelp: !prev.showHelp }))
            }
            onPause={handlePauseRequested}
            onOpenInventory={() => engineRef.current?.triggerTouchInventory()}
          />
          {isTouchLayout && (
            <MobileControls
              kiteMode={hud.kiteMode}
              canCollect={hud.canCollect}
              nearShopCounter={hud.nearShopCounter}
              nearBikeShopCounter={hud.nearBikeShopCounter}
              hasOwnedBike={hud.ownedBikesCount > 0}
              isRidingBike={hud.isRidingBike}
              isSpinning={hud.isSpinning}
              nearbyCutKiteName={hud.nearbyCutKiteName}
              nearbyGrabbableLineKiteName={hud.nearbyGrabbableLineKiteName}
              onMove={(x, y) => engineRef.current?.setTouchMove(x, y)}
              onLook={(dx, dy) => engineRef.current?.applyTouchLook(dx, dy)}
              onJumpChange={(held) => engineRef.current?.triggerTouchJump(held)}
              onPullChange={(held) => engineRef.current?.setTouchPull(held)}
              onReelIn={() => engineRef.current?.triggerTouchReelIn()}
              onCollectOrLaunch={() => engineRef.current?.triggerTouchCollectOrLaunch()}
              onGrabTrailingLine={() => engineRef.current?.triggerTouchGrabLine()}
              onOpenShop={() => engineRef.current?.triggerTouchShopInteract()}
              onToggleBikeMount={() => engineRef.current?.toggleBikeMount()}
              onOpenInventory={() => engineRef.current?.triggerTouchInventory()}
              onToggleSpin={() => engineRef.current?.triggerTouchSpinToggle()}
            />
          )}
        </>
      )}

      {phase === 'paused' && (
        <PauseModal
          settings={settings}
          onResume={handleResume}
          onResetPosition={handleResetPosition}
          onReturnTitle={handleReturnTitle}
          onChangeSensitivity={(sensitivity) =>
            setSettings((prev) => ({ ...prev, sensitivity }))
          }
          onToggleMute={handleToggleMute}
        />
      )}

      {phase === 'inventory' && (
        <InventoryModal
          inventory={inventory}
          onEquipKite={(instanceId) => engineRef.current?.equipKiteById(instanceId)}
          onUnequipKite={() => engineRef.current?.unequipCurrentKite()}
          onEquipGear={(gearId) => engineRef.current?.equipGearById(gearId)}
          onAddRabiolaMeter={(instanceId) =>
            engineRef.current?.addRabiolaMeterToItem(instanceId)
          }
          onClose={handleResume}
        />
      )}

      {phase === 'shop' && (
        <ShopModal
          inventory={inventory}
          onBuyKite={(modelId) => {
            if (!engineRef.current) {
              return {
                state: inventory,
                boughtItem: null,
                error: 'Jogo ainda inicializando.',
              };
            }
            return engineRef.current.buyKite(modelId);
          }}
          onSaveAndApply={(nextCfg, instanceId) =>
            engineRef.current?.applyKiteCustomization(nextCfg, instanceId)
          }
          onClose={handleResume}
        />
      )}

      {phase === 'bike_shop' && (
        <BikeShopModal
          inventory={inventory}
          onBuyBike={(bikeId) => {
            if (!engineRef.current) {
              return {
                state: inventory,
                boughtBikeId: null,
                error: 'Jogo ainda inicializando.',
              };
            }
            return engineRef.current.buyBike(bikeId);
          }}
          onEquipBike={(bikeId) => engineRef.current?.equipBikeById(bikeId)}
          onClose={handleResume}
        />
      )}
    </main>
  );
}
