// Solstice Wings — mission director managing 3 distinct sorties, glowing aerial target rings,
// combo streaks, fuel bonuses, carrier/runway landing completion, and sortie debrief scoring.

import { CARRIER, ISLAND_RUNWAY, MISSION_DEFS } from './config.js';
import { vec3Dist } from './math.js';
import { carrierLocalToWorld } from './terrain.js';

export function createMissionDirector(missionIndex = 0) {
  let index = missionIndex % MISSION_DEFS.length;

  function buildState(idx) {
    const def = MISSION_DEFS[idx];
    return {
      index: idx,
      def,
      rings: def.rings.map((r, i) => ({
        index: i,
        pos: [...r.pos],
        heading: r.heading,
        label: r.label,
        bonusFuel: r.bonusFuel,
        radius: def.ringRadius,
        cleared: false,
        clearedAt: -1,
      })),
      nextRingIdx: 0,
      ringsCleared: 0,
      totalRings: def.rings.length,
      combo: 0,
      maxCombo: 0,
      comboTimer: 0,
      score: 0,
      elapsed: 0,
      completed: false,
      completionSummary: null,
      phaseText: 'FLY THROUGH TARGET RINGS',
      banner: null, // { title, subtitle, color, timer }
      ringFlash: 0,
    };
  }

  let state = buildState(index);

  function selectMission(idx) {
    index = ((idx % MISSION_DEFS.length) + MISSION_DEFS.length) % MISSION_DEFS.length;
    state = buildState(index);
    return state;
  }

  function reset() {
    state = buildState(index);
    return state;
  }

  function showBanner(title, subtitle, color = '#66f7ff', duration = 3.2) {
    state.banner = { title, subtitle, color, timer: duration, maxTimer: duration };
  }

  function getActiveWaypoint() {
    if (state.nextRingIdx < state.rings.length) {
      const r = state.rings[state.nextRingIdx];
      return {
        kind: 'ring',
        pos: r.pos,
        label: `RING ${r.index + 1}/${state.totalRings} · ${r.label}`,
        heading: r.heading,
        radius: r.radius,
      };
    }
    // All rings cleared -> guide pilot cleanly onto Carrier CVN-14 landing strip centerline (port of tower)
    if (state.def.requireLanding === 'carrier' || state.def.requireLanding === 'carrier-or-runway') {
      return {
        kind: 'carrier',
        pos: carrierLocalToWorld(-5.5, CARRIER.deckY + 4, 18),
        label: `LAND ON ${CARRIER.name}`,
        heading: CARRIER.headingRad,
        radius: 36,
      };
    }
    return {
      kind: 'runway',
      pos: [ISLAND_RUNWAY.cx, ISLAND_RUNWAY.elevation + 6, ISLAND_RUNWAY.cz],
      label: `LAND ON ${ISLAND_RUNWAY.name}`,
      heading: ISLAND_RUNWAY.headingRad,
      radius: 36,
    };
  }

  function update(ac, physicsEvents, dt) {
    const missionEvents = {
      ringPassed: false,
      missionComplete: false,
    };

    if (!ac.crashed && !state.completed) {
      state.elapsed += dt;
    }

    state.ringFlash = Math.max(0, state.ringFlash - dt * 2.4);
    if (state.banner) {
      state.banner.timer -= dt;
      if (state.banner.timer <= 0) state.banner = null;
    }

    if (state.comboTimer > 0) {
      state.comboTimer -= dt;
      if (state.comboTimer <= 0) {
        state.combo = 0;
        state.comboTimer = 0;
      }
    }

    // Check active target ring passage (with generous capture radius for crisp high-speed flying)
    if (!ac.crashed && state.nextRingIdx < state.rings.length) {
      const ring = state.rings[state.nextRingIdx];
      const dist = vec3Dist(ac.pos, ring.pos);
      if (dist <= ring.radius * 1.18) {
        ring.cleared = true;
        ring.clearedAt = state.elapsed;
        state.ringsCleared += 1;
        state.nextRingIdx += 1;
        state.combo += 1;
        state.maxCombo = Math.max(state.maxCombo, state.combo);
        state.comboTimer = 18.0;
        state.ringFlash = 1.0;

        const speedBonus = Math.round(ac.iasKnots * 1.4);
        const pts = (250 + speedBonus) * state.combo;
        state.score += pts;
        ac.fuel = Math.min(100, ac.fuel + ring.bonusFuel);

        const nextNote = state.nextRingIdx < state.rings.length
          ? `NEXT: ${state.rings[state.nextRingIdx].label} · +${ring.bonusFuel}% FUEL`
          : `ALL GATES CLEAR — DEPLOY GEAR [G] & LAND ON ${state.def.requireLanding === 'any' ? 'RUNWAY / CARRIER' : 'CVN-14'}`;

        showBanner(
          `GATE ${ring.index + 1}/${state.totalRings} CLEARED  +${pts}  (x${state.combo} COMBO)`,
          nextNote,
          '#5ef7d4',
          3.0,
        );
        missionEvents.ringPassed = true;
      }
    }

    // Update phase instruction
    if (state.completed) {
      state.phaseText = 'SORTIE COMPLETE — PRESS [R] TO REFLY OR [M] FOR MISSIONS';
    } else if (state.nextRingIdx < state.rings.length) {
      state.phaseText = `GATE ${state.nextRingIdx + 1}/${state.totalRings}: ${state.rings[state.nextRingIdx].label}`;
    } else {
      state.phaseText = `FINAL APPROACH: DEPLOY GEAR [G] & LAND ON ${CARRIER.name}`;
    }

    // Touchdown scoring & sortie completion
    if (physicsEvents.touchdown) {
      const td = physicsEvents.touchdown;
      state.score += td.bonus;
      const wireNote = td.wire > 0 ? ` · WIRE #${td.wire} CAUGHT!` : '';
      showBanner(
        `${td.grade} TOUCHDOWN  -${td.sinkFpm} FPM${wireNote}`,
        `${td.surface} · +${td.bonus} PTS · REFUELING & REPAIR ACTIVE`,
        td.grade === 'HARD' ? '#ffb84d' : '#6bff9c',
        4.2,
      );

      // Complete mission if all gates cleared (or carrier/runway landing on valid deck)
      const validLanding =
        state.def.requireLanding === 'any' ||
        (state.def.requireLanding === 'carrier' && td.surfaceKind === 'carrier') ||
        (state.def.requireLanding === 'carrier-or-runway' && (td.surfaceKind === 'carrier' || td.surfaceKind === 'runway'));

      if (state.ringsCleared >= state.totalRings && validLanding && !state.completed) {
        const fuelBonus = Math.round(ac.fuel * 12);
        const hullBonus = Math.round(ac.hull * 8);
        state.score += fuelBonus + hullBonus;
        state.completed = true;
        state.completionSummary = {
          missionTitle: state.def.title,
          ringsCleared: state.ringsCleared,
          totalRings: state.totalRings,
          maxCombo: state.maxCombo,
          elapsed: state.elapsed,
          landingGrade: td.grade,
          sinkFpm: td.sinkFpm,
          wire: td.wire,
          surface: td.surface,
          fuelRemaining: Math.round(ac.fuel),
          hullRemaining: Math.round(ac.hull),
          score: state.score,
        };
        missionEvents.missionComplete = true;
      }
    }

    if (physicsEvents.crashed) {
      showBanner('AIRCRAFT LOST', physicsEvents.crashed, '#ff5c5c', 5.0);
    }

    return missionEvents;
  }

  return {
    get state() { return state; },
    selectMission,
    reset,
    getActiveWaypoint,
    showBanner,
    update,
  };
}
