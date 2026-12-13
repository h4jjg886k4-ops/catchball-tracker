import React, { createContext, useContext, useReducer, useEffect, useRef, useCallback, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { HOME_SCORE_EVENTS, OPPONENT_SCORE_EVENTS, COURT_DRAW_EVENTS, VIEWS, EVENT_TYPES as T, STATS_VERSION } from '../utils/constants';
import { useAuth } from './AuthContext';
import {
  saveCurrentMatchFS, loadCurrentMatchFS, clearCurrentMatchFS,
  saveMatchFS, loadMatchesFS, deleteMatchFS,
  saveTeamFS, loadTeamsFS, deleteTeamFS,
  saveSettingsFS, loadSettingsFS,
  saveDrawingFS, deleteDrawingFS,
} from '../utils/firestore';
import { isPlayerReferenced, isPlayerOnCourt } from '../utils/roster';

const MatchContext = createContext(null);

// ── Set / match factories ─────────────────────────────────────────────────────
function createEmptySet(setNumber, startServingTeam = 'home') {
  return {
    id: setNumber,
    homeScore: 0,
    opponentScore: 0,
    events: [],
    rotation: ['', '', '', '', '', ''],
    startingRotation: ['', '', '', '', '', ''],
    startServingTeam,
    serveConfirmed: false,
    substitutions: [],
    attackDrawings: [],
    blockingDrawings: [],
    status: 'active',
    winner: null,
    startTime: Date.now(),
    endTime: null,
  };
}

function createEmptyMatch(homeTeam, opponentTeam) {
  return {
    id: uuidv4(),
    date: Date.now(),
    homeTeam,
    opponentTeam,
    sets: [createEmptySet(1, 'home')],
    currentSetIndex: 0,
    status: 'active',
    servingTeam: 'home',
    currentRotationIndex: 0,
    rotationVersion: 0,
    rotationHistory: [],
    aiInsightsBySet: {},     // { "all": [...], "0": [...], "1": [...] }
    aiInsightsGeneratedAt: {}, // { "all": ts, "0": ts, "1": ts }
    courtOrientation: 'normal', // court draw view: 'normal' (my team bottom) | 'flipped' (my team top)
  };
}

function applyRotation(rotation) {
  return [...rotation.slice(1), rotation[0]];
}

// Upsert match into the matches array (no localStorage)
function upsertMatch(match, matches) {
  const idx = matches.findIndex(m => m.id === match.id);
  if (idx >= 0) {
    const updated = [...matches];
    updated[idx] = match;
    return updated;
  }
  return [match, ...matches];
}

// ── Initial state ─────────────────────────────────────────────────────────────
const initialState = {
  view: VIEWS.HOME,
  matches: [],
  currentMatch: null,
  savedTeams: [],
  appMode: 'game',
  myTeamId: null,           // saved team the coach starred as "my team" (per user)
  selectedPlayerId: null,
  showCourtDraw: false,
  showHeatmap: false,
  showSubstitution: false,
  needsRotationSetup: false,
  needsServeSetup: false,
  lastScoreTeam: null,
  pendingCourtDraw: null,
  lastUndoneEvent: null,
};

// ── Reducer (pure — no storage side-effects) ──────────────────────────────────
function reducer(state, action) {
  switch (action.type) {

    case 'HYDRATE':
      return {
        ...state,
        currentMatch:    action.currentMatch ?? null,
        matches:         action.matches      ?? [],
        savedTeams:      action.savedTeams   ?? [],
        appMode:         action.settings?.appMode ?? 'game',
        myTeamId:        action.settings?.myTeamId ?? null,
        needsServeSetup: action.needsServeSetup ?? false,
      };

    case 'RESET':
      return { ...initialState };

    case 'SET_VIEW':
      return { ...state, view: action.payload };

    case 'SET_APP_MODE':
      return { ...state, appMode: action.mode };

    // ── Saved teams ────────────────────────────────────────────────────────
    case 'UPSERT_TEAM': {
      const { team } = action;
      const idx = state.savedTeams.findIndex(
        t => t.type === team.type && t.name.toLowerCase() === team.name.toLowerCase()
      );
      const existingId = idx >= 0 ? state.savedTeams[idx].id : team.id;
      const entry = { ...team, id: existingId, savedAt: Date.now() };
      const savedTeams = idx >= 0
        ? state.savedTeams.map((t, i) => (i === idx ? entry : t))
        : [entry, ...state.savedTeams];
      return { ...state, savedTeams };
    }

    case 'DELETE_TEAM_FROM_STATE':
      return {
        ...state,
        savedTeams: state.savedTeams.filter(t => t.id !== action.teamId),
        myTeamId: state.myTeamId === action.teamId ? null : state.myTeamId,
      };

    // ── Match setup ────────────────────────────────────────────────────────
    case 'START_NEW_MATCH_SETUP':
      return { ...state, view: VIEWS.SETUP, currentMatch: null, selectedPlayerId: null };

    case 'SET_MY_TEAM':
      return { ...state, myTeamId: action.teamId ?? null };

    case 'SETUP_COMPLETE': {
      const match = {
        ...createEmptyMatch(action.homeTeam, action.opponentTeam),
        // { home, opponent } label keys — see utils/teamLabels.js
        ...(action.sideLabels ? { sideLabels: action.sideLabels } : {}),
        // 'scouting' = analyzing a team that is not mine; absent on regular matches
        ...(action.mode ? { mode: action.mode } : {}),
      };
      return { ...state, currentMatch: match, view: VIEWS.LIVE, needsServeSetup: true };
    }

    case 'LOAD_MATCH':
      return { ...state, currentMatch: action.match, view: VIEWS.LIVE, selectedPlayerId: null };

    // ── Player selection ───────────────────────────────────────────────────
    case 'SELECT_PLAYER':
      return { ...state, selectedPlayerId: action.playerId };

    case 'DESELECT_PLAYER':
      return { ...state, selectedPlayerId: null };

    // ── Record event ───────────────────────────────────────────────────────
    case 'RECORD_EVENT': {
      const { event } = action;
      const match = state.currentMatch;
      const setIndex = match.currentSetIndex;
      const currentSet = match.sets[setIndex];

      const isHomeScore     = HOME_SCORE_EVENTS.has(event.type);
      const isOpponentScore = OPPONENT_SCORE_EVENTS.has(event.type);

      let newHomeScore     = currentSet.homeScore;
      let newOpponentScore = currentSet.opponentScore;
      let newServingTeam   = match.servingTeam;
      let newRotationIndex = match.currentRotationIndex;
      let newRotation      = currentSet.rotation;
      let newRotationVersion = match.rotationVersion || 0;
      let newRotationHistory = [...(match.rotationHistory || [])];

      if (isHomeScore) {
        newHomeScore++;
        newServingTeam = 'home';
        if (match.servingTeam === 'opponent') {
          newRotationHistory = [...newRotationHistory, { rotation: currentSet.rotation, rotationIndex: match.currentRotationIndex }];
          newRotationIndex = (newRotationIndex + 1) % 6;
          newRotation = applyRotation(currentSet.rotation);
          newRotationVersion++;
        }
      } else if (isOpponentScore) {
        newOpponentScore++;
        newServingTeam = 'opponent';
      }

      const fullEvent = {
        ...event,
        homeScore: newHomeScore,
        opponentScore: newOpponentScore,
        rotationIndex: match.currentRotationIndex,
        servingTeam: match.servingTeam,
        rotationSnapshot: currentSet.rotation,
      };

      const updatedSet = {
        ...currentSet,
        homeScore: newHomeScore,
        opponentScore: newOpponentScore,
        events: [...currentSet.events, fullEvent],
        rotation: newRotation,
      };
      const updatedSets = [...match.sets];
      updatedSets[setIndex] = updatedSet;
      const updatedMatch = {
        ...match,
        sets: updatedSets,
        servingTeam: newServingTeam,
        currentRotationIndex: newRotationIndex,
        rotationVersion: newRotationVersion,
        rotationHistory: newRotationHistory,
      };

      // Scouting attack / ace: the board opens as an annotation of this point
      const showCourtDraw = COURT_DRAW_EVENTS.has(event.type) || !!action.scoutDraw;
      return {
        ...state,
        currentMatch: updatedMatch,
        // Excellent defence keeps the player selected so several can be logged in a row
        selectedPlayerId: action.keepSelection ? state.selectedPlayerId : null,
        showCourtDraw,
        lastScoreTeam: isHomeScore ? 'home' : isOpponentScore ? 'opponent' : null,
        pendingCourtDraw: showCourtDraw
          ? {
            setIndex, score: { home: newHomeScore, opponent: newOpponentScore }, timestamp: event.timestamp, eventType: event.type, eventId: event.id,
            // ⛔ opens the +1 board with the error already tagged on the player
            ...(event.type === T.DEFENSE_ERROR && event.playerId ? { preTag: { playerId: event.playerId, errorType: T.DEFENSE_ERROR } } : {}),
            ...(action.scoutDraw ? { scout: action.scoutDraw } : {}),
          }
          : null,
        lastUndoneEvent: null,
      };
    }

    // Zone picked after logging an excellent defence — annotation on that one event
    case 'SET_EVENT_ZONE': {
      const match = state.currentMatch;
      if (!match) return state;
      const sets = match.sets.map(set => (set.events.some(e => e.id === action.eventId)
        ? { ...set, events: set.events.map(e => (e.id === action.eventId ? { ...e, zone: action.zone } : e)) }
        : set));
      return { ...state, currentMatch: { ...match, sets } };
    }

    // ── Rotation ───────────────────────────────────────────────────────────
    case 'SET_ROTATION': {
      const match = state.currentMatch;
      const setIndex = match.currentSetIndex;
      const currentSet = match.sets[setIndex];
      const updatedSet = {
        ...currentSet,
        rotation: action.rotation,
        startingRotation: currentSet.startingRotation[0] === '' ? action.rotation : currentSet.startingRotation,
      };
      const updatedSets = [...match.sets];
      updatedSets[setIndex] = updatedSet;
      return { ...state, currentMatch: { ...match, sets: updatedSets }, needsRotationSetup: false };
    }

    case 'MANUAL_ROTATE': {
      const match = state.currentMatch;
      const setIndex = match.currentSetIndex;
      const currentSet = match.sets[setIndex];
      const newRotationHistory = [...(match.rotationHistory || []), { rotation: currentSet.rotation, rotationIndex: match.currentRotationIndex }];
      const newRotIdx = (match.currentRotationIndex + 1) % 6;
      const newRotation = applyRotation(currentSet.rotation);
      const updatedSet = { ...currentSet, rotation: newRotation };
      const updatedSets = [...match.sets];
      updatedSets[setIndex] = updatedSet;
      return {
        ...state,
        currentMatch: {
          ...match,
          sets: updatedSets,
          currentRotationIndex: newRotIdx,
          rotationVersion: (match.rotationVersion || 0) + 1,
          rotationHistory: newRotationHistory,
        },
      };
    }

    // ── Substitution ───────────────────────────────────────────────────────
    case 'ADD_SUBSTITUTION': {
      const { outPlayerId, inPlayerId } = action;
      const match = state.currentMatch;
      const setIndex = match.currentSetIndex;
      const currentSet = match.sets[setIndex];
      const now = Date.now();
      const sub = {
        id: uuidv4(), timestamp: now, outPlayerId, inPlayerId,
        homeScore: currentSet.homeScore, opponentScore: currentSet.opponentScore,
      };
      // Log a meta event into events[] so the event log shows the substitution
      const subEvent = {
        id: uuidv4(),
        type: 'substitution',
        isSubstitution: true,  // flag so UNDO_LAST_EVENT skips it
        playerId: inPlayerId,
        outPlayerId,
        inPlayerId,
        timestamp: now,
        homeScore: currentSet.homeScore,
        opponentScore: currentSet.opponentScore,
      };
      // Also update rotation so the court grid immediately shows the incoming player
      const newRotation = currentSet.rotation.map(id => id === outPlayerId ? inPlayerId : id);
      const updatedSet = {
        ...currentSet,
        substitutions: [...currentSet.substitutions, sub],
        events: [...currentSet.events, subEvent],
        rotation: newRotation,
      };
      const updatedSets = [...match.sets];
      updatedSets[setIndex] = updatedSet;
      return { ...state, currentMatch: { ...match, sets: updatedSets }, showSubstitution: false };
    }

    // ── Court drawings ─────────────────────────────────────────────────────
    case 'SAVE_ATTACK_DRAWING': {
      const match = state.currentMatch;
      const { pendingCourtDraw } = state;
      if (!pendingCourtDraw) return { ...state, showCourtDraw: false };
      const setIndex = pendingCourtDraw.setIndex;
      const currentSet = match.sets[setIndex];
      const drawing = {
        id: action.id || uuidv4(), // prefer action.id so syncDispatch can reference same ID
        timestamp: pendingCourtDraw.timestamp,
        score: pendingCourtDraw.score,
        paths: action.paths,
        startPoint: action.startPoint ?? null,
        endPoint: action.endPoint,
        flipped: !!action.flipped, // raw canvas coords; normalizeDrawing() turns them back for display
        // how the flipped board was turned: 'rotate180' (new) — absent on older, mirrored drawings
        ...(action.flipMode ? { flipMode: action.flipMode } : {}),
        // 'hit' | 'tip' (tip over the block); older drawings have none and count as hits
        ...(action.attackType ? { attackType: action.attackType } : {}),
        eventId: pendingCourtDraw.eventId ?? null,
        imageData: action.imageData,
        // Manual +1 annotations (optional) — never affect score or stats
        ...(action.playerPositions?.length ? { playerPositions: action.playerPositions } : {}),
        ...(action.playerErrors?.length ? { playerErrors: action.playerErrors } : {}),
        ...(action.ballLanding ? { ballLanding: action.ballLanding } : {}),
        ...(action.playerPositive?.length ? { playerPositive: action.playerPositive } : {}),
        // Scouting: side / outcome / attackerId from the opening action, method / involved player from the board
        ...(pendingCourtDraw.scout ? { ...pendingCourtDraw.scout, ...(action.scoutTags || {}) } : {}),
      };
      const isBlockingMistake = pendingCourtDraw.eventType === 'block_mistake';
      // ⛔ board: the rally's cause follows the error type the coach settled on for the
      // pre-tagged player (defence / block position / location) — still one error, one point
      const pre = pendingCourtDraw.preTag;
      const chosen = pre ? (action.playerErrors || []).filter(e => e.playerId === pre.playerId).map(e => e.errorType) : [];
      const cause = pre && pendingCourtDraw.eventId ? currentSet.events.find(e => e.id === pendingCourtDraw.eventId) : null;
      const causeEvents = cause && chosen.length && !chosen.includes(cause.type)
        ? currentSet.events.map(e => (e.id === cause.id ? { ...e, type: chosen[0] } : e))
        : currentSet.events;
      const updatedSet = isBlockingMistake
        ? { ...currentSet, events: causeEvents, blockingDrawings: [...(currentSet.blockingDrawings || []), drawing] }
        : { ...currentSet, events: causeEvents, attackDrawings: [...currentSet.attackDrawings, drawing] };
      const updatedSets = [...match.sets];
      updatedSets[setIndex] = updatedSet;
      return { ...state, currentMatch: { ...match, sets: updatedSets }, showCourtDraw: false, pendingCourtDraw: null };
    }

    case 'SET_COURT_ORIENTATION': {
      const match = state.currentMatch;
      if (!match) return state;
      return { ...state, currentMatch: { ...match, courtOrientation: action.orientation } };
    }

    case 'SKIP_ATTACK_DRAWING':
      return { ...state, showCourtDraw: false, pendingCourtDraw: null };

    // ── AI insights cache ──────────────────────────────────────────────────
    case 'SAVE_AI_INSIGHTS': {
      const { setKey, insights, generatedAt } = action;
      const match = state.currentMatch;
      if (!match) return state;
      const updated = {
        ...match,
        aiInsightsBySet:      { ...(match.aiInsightsBySet      || {}), [setKey]: insights },
        aiInsightsGeneratedAt:{ ...(match.aiInsightsGeneratedAt|| {}), [setKey]: generatedAt },
        // the stats rules these insights were generated with (see STATS_VERSION)
        aiInsightsStatsVersion: { ...(match.aiInsightsStatsVersion || {}), [setKey]: STATS_VERSION },
      };
      return {
        ...state,
        currentMatch: updated,
        matches: upsertMatch(updated, state.matches),
      };
    }

    // ── Score adjustment ───────────────────────────────────────────────────
    case 'ADJUST_SCORE': {
      const { team, delta } = action;
      const match = state.currentMatch;
      const setIndex = match.currentSetIndex;
      const currentSet = match.sets[setIndex];

      const newHomeScore     = team === 'home'     ? Math.max(0, currentSet.homeScore     + delta) : currentSet.homeScore;
      const newOpponentScore = team === 'opponent' ? Math.max(0, currentSet.opponentScore + delta) : currentSet.opponentScore;

      let newServingTeam     = match.servingTeam;
      let newRotationIndex   = match.currentRotationIndex;
      let newRotation        = currentSet.rotation;
      let newRotationVersion = match.rotationVersion || 0;
      let newRotationHistory = [...(match.rotationHistory || [])];
      let newEvents          = currentSet.events;
      let manualEventId      = null;

      if (delta > 0) {
        // Snapshot pre-event state so we can store it on the synthetic event for undo
        const preRotationIndex = match.currentRotationIndex;
        const preServingTeam   = match.servingTeam;
        const preRotation      = currentSet.rotation;

        if (team === 'home') {
          newServingTeam = 'home';
          if (match.servingTeam === 'opponent') {
            // Side-out: home wins serve back + rotation
            newRotationHistory = [...newRotationHistory, { rotation: preRotation, rotationIndex: preRotationIndex }];
            newRotationIndex   = (newRotationIndex + 1) % 6;
            newRotation        = applyRotation(preRotation);
            newRotationVersion++;
          }
        } else {
          newServingTeam = 'opponent';
        }

        // Synthetic event so this score adjustment appears in the log and is undoable
        manualEventId = uuidv4();
        newEvents = [...currentSet.events, {
          id: manualEventId,
          // Why my team got the point (manual +1 menu) — annotation only
          ...(team === 'home' && action.opponentErrorType ? { opponentErrorType: action.opponentErrorType } : {}),
          type: 'manual_score',
          scoringTeam: team,
          playerId: null,
          timestamp: Date.now(),
          homeScore: newHomeScore,
          opponentScore: newOpponentScore,
          rotationIndex: preRotationIndex,
          servingTeam: preServingTeam,
          rotationSnapshot: preRotation,
        }];
      }

      const updatedSet = {
        ...currentSet,
        homeScore: newHomeScore,
        opponentScore: newOpponentScore,
        rotation: newRotation,
        events: newEvents,
      };
      const updatedSets = [...match.sets];
      updatedSets[setIndex] = updatedSet;
      const updatedMatch = {
        ...match,
        sets: updatedSets,
        servingTeam: newServingTeam,
        currentRotationIndex: newRotationIndex,
        rotationVersion: newRotationVersion,
        rotationHistory: newRotationHistory,
      };
      const showCourtDraw = team === 'opponent' && delta > 0;
      return {
        ...state,
        currentMatch: updatedMatch,
        showCourtDraw,
        lastUndoneEvent: null,
        pendingCourtDraw: showCourtDraw
          ? {
            setIndex, score: { home: newHomeScore, opponent: newOpponentScore }, timestamp: Date.now(), eventType: 'manual', eventId: manualEventId,
            // Scouting: the board records the attack that beat the analyzed team
            ...(match.mode === 'scouting' ? { scout: { side: 'opponent', outcome: 'lost' } } : {}),
          }
          : state.pendingCourtDraw,
      };
    }

    // ── Set management ─────────────────────────────────────────────────────
    case 'END_SET': {
      const match = state.currentMatch;
      const setIndex = match.currentSetIndex;
      const currentSet = match.sets[setIndex];
      const winner = currentSet.homeScore > currentSet.opponentScore ? 'home' : 'opponent';
      const updatedSet = { ...currentSet, status: 'completed', winner, endTime: Date.now() };
      const updatedSets = [...match.sets];
      updatedSets[setIndex] = updatedSet;
      const matchWithEndedSet = { ...match, sets: updatedSets };
      return {
        ...state,
        currentMatch: matchWithEndedSet,
        matches: upsertMatch(matchWithEndedSet, state.matches),
        showHeatmap: true,
      };
    }

    case 'START_NEW_SET': {
      const match = state.currentMatch;
      const newSetIndex = match.currentSetIndex + 1;
      const prevSet = match.sets[match.currentSetIndex];
      const startServingTeam = prevSet.winner === 'home' ? 'opponent' : 'home';
      const newSet = createEmptySet(newSetIndex + 1, startServingTeam);
      const updatedSets = [...match.sets, newSet];
      const updatedMatch = {
        ...match,
        sets: updatedSets,
        currentSetIndex: newSetIndex,
        servingTeam: startServingTeam,
        currentRotationIndex: 0,
        rotationHistory: [],
      };
      return { ...state, currentMatch: updatedMatch, showHeatmap: false, needsRotationSetup: true, needsServeSetup: true };
    }

    case 'SET_SERVE_TEAM': {
      const { servingTeam } = action;
      const match = state.currentMatch;
      const setIdx = match.currentSetIndex;
      const updatedSet = { ...match.sets[setIdx], startServingTeam: servingTeam, serveConfirmed: true };
      const updatedSets = [...match.sets];
      updatedSets[setIdx] = updatedSet;
      return {
        ...state,
        currentMatch: { ...match, sets: updatedSets, servingTeam },
        needsServeSetup: false,
      };
    }

    case 'END_MATCH': {
      // Auto-finalise the current set if it hasn't been ended yet
      const setIdx = state.currentMatch.currentSetIndex;
      const curSet = state.currentMatch.sets[setIdx];
      const autoWinner = curSet.homeScore > curSet.opponentScore ? 'home'
                       : curSet.opponentScore > curSet.homeScore ? 'opponent'
                       : null;
      const finalSet = curSet.winner
        ? curSet
        : { ...curSet, status: 'completed', winner: autoWinner, endTime: Date.now() };
      const setsWithFinal = [...state.currentMatch.sets];
      setsWithFinal[setIdx] = finalSet;
      const match = { ...state.currentMatch, sets: setsWithFinal, status: 'completed', endDate: Date.now() };
      return {
        ...state,
        currentMatch: match,
        matches: upsertMatch(match, state.matches),
        view: VIEWS.STATS,
        showHeatmap: false,
      };
    }

    case 'REOPEN_MATCH': {
      const base = action.match ?? state.currentMatch;
      const match = { ...base, status: 'active', endDate: null };
      return {
        ...state,
        currentMatch: match,
        matches: upsertMatch(match, state.matches),
        view: VIEWS.LIVE,
        needsServeSetup: false,
      };
    }

    // ── Undo ───────────────────────────────────────────────────────────────
    case 'UNDO_LAST_EVENT': {
      const match = state.currentMatch;
      const setIndex = match.currentSetIndex;
      const currentSet = match.sets[setIndex];
      if (!currentSet.events.length) return state;
      // Skip substitution meta-events — they cannot be undone (rotation already applied)
      const lastUndoable = [...currentSet.events].reverse().find(e => !e.isSubstitution);
      if (!lastUndoable) return state;
      const removedEvent = lastUndoable;
      const events = currentSet.events.filter(e => e.id !== lastUndoable.id);
      const prevEvent = events[events.length - 1];
      const newHomeScore     = prevEvent ? prevEvent.homeScore     : 0;
      const newOpponentScore = prevEvent ? prevEvent.opponentScore : 0;

      // Detect whether this event caused a side-out rotation so we can pop rotationHistory
      const isHomeScoringEvent = HOME_SCORE_EVENTS.has(removedEvent.type) ||
        (removedEvent.type === 'manual_score' && removedEvent.scoringTeam === 'home');
      const causedRotation = isHomeScoringEvent && removedEvent.servingTeam === 'opponent';

      const rotationHistory    = match.rotationHistory || [];
      const newRotationHistory = causedRotation && rotationHistory.length > 0
        ? rotationHistory.slice(0, -1) : rotationHistory;

      // The undone event's drawing (and its tags) goes with it — matched by eventId only,
      // so older drawings without an eventId are never touched
      const keepDrawing = d => !d.eventId || d.eventId !== removedEvent.id;
      const updatedSet = {
        ...currentSet,
        events,
        homeScore: newHomeScore,
        opponentScore: newOpponentScore,
        rotation: removedEvent.rotationSnapshot ?? currentSet.rotation,
        attackDrawings:   (currentSet.attackDrawings   || []).filter(keepDrawing),
        blockingDrawings: (currentSet.blockingDrawings || []).filter(keepDrawing),
      };
      const updatedSets = [...match.sets];
      updatedSets[setIndex] = updatedSet;
      return {
        ...state,
        currentMatch: {
          ...match,
          sets: updatedSets,
          servingTeam: removedEvent.servingTeam,
          currentRotationIndex: removedEvent.rotationIndex,
          rotationVersion: (match.rotationVersion || 0) + 1,
          rotationHistory: newRotationHistory,
        },
        lastUndoneEvent: removedEvent,
      };
    }

    case 'UNDO_ROTATION': {
      const match = state.currentMatch;
      const rotationHistory = match.rotationHistory || [];
      if (!rotationHistory.length) return state;
      const prev = rotationHistory[rotationHistory.length - 1];
      const setIndex = match.currentSetIndex;
      const currentSet = match.sets[setIndex];
      const updatedSet = { ...currentSet, rotation: prev.rotation };
      const updatedSets = [...match.sets];
      updatedSets[setIndex] = updatedSet;
      return {
        ...state,
        currentMatch: {
          ...match,
          sets: updatedSets,
          currentRotationIndex: prev.rotationIndex,
          rotationHistory: rotationHistory.slice(0, -1),
          rotationVersion: (match.rotationVersion || 0) + 1,
        },
      };
    }

    // ── Delete match ───────────────────────────────────────────────────────
    case 'DELETE_MATCH': {
      const clearedCurrent = state.currentMatch?.id === action.matchId;
      return {
        ...state,
        matches: state.matches.filter(m => m.id !== action.matchId),
        currentMatch: clearedCurrent ? null : state.currentMatch,
      };
    }

    // ── Add player to live match ───────────────────────────────────────────
    case 'ADD_PLAYER_TO_MATCH': {
      const match = state.currentMatch;
      const updatedMatch = {
        ...match,
        homeTeam: { ...match.homeTeam, players: [...match.homeTeam.players, action.player] },
      };
      return { ...state, currentMatch: updatedMatch };
    }

    // ── Live roster editing (home team only) ───────────────────────────────
    // These only touch homeTeam.players — never score, rotation, events or history.
    case 'UPDATE_MATCH_PLAYER': {
      const match = state.currentMatch;
      if (!match) return state;
      const allowed = ['name', 'number', 'position', 'teamPlayerId'];
      const changes = Object.fromEntries(
        Object.entries(action.changes || {}).filter(([k]) => allowed.includes(k))
      );
      const players = match.homeTeam.players.map(p =>
        p.id === action.playerId ? { ...p, ...changes } : p
      );
      return { ...state, currentMatch: { ...match, homeTeam: { ...match.homeTeam, players } } };
    }

    case 'SET_MATCH_PLAYER_ACTIVE': {
      const match = state.currentMatch;
      if (!match) return state;
      // Can't deactivate someone who is on court — sub them out first
      if (!action.active && isPlayerOnCourt(match, action.playerId)) return state;
      const players = match.homeTeam.players.map(p => {
        if (p.id !== action.playerId) return p;
        if (action.active) {
          const reactivated = { ...p };
          delete reactivated.inactive;
          return reactivated;
        }
        return { ...p, inactive: true };
      });
      return { ...state, currentMatch: { ...match, homeTeam: { ...match.homeTeam, players } } };
    }

    case 'REMOVE_MATCH_PLAYER': {
      const match = state.currentMatch;
      if (!match) return state;
      // Players with any recorded history can only be deactivated
      if (isPlayerReferenced(match, action.playerId)) return state;
      const players = match.homeTeam.players.filter(p => p.id !== action.playerId);
      return {
        ...state,
        currentMatch: { ...match, homeTeam: { ...match.homeTeam, players } },
        selectedPlayerId: state.selectedPlayerId === action.playerId ? null : state.selectedPlayerId,
      };
    }

    // ── Reassign stats (Stats screen "Reassign Player") ────────────────────
    // Moves every logged action from one player to another. Score, serve and the
    // players array are untouched. Rotation arrays (event snapshots, rotation
    // history, current/starting rotation) swap the ID only where the target isn't
    // already present, so no lineup ever lists the same player twice.
    case 'REASSIGN_PLAYER_STATS': {
      const match = state.currentMatch;
      const { fromId, toId } = action;
      if (!match || !fromId || !toId || fromId === toId) return state;
      const swapIn = rot => (Array.isArray(rot) && rot.includes(fromId) && !rot.includes(toId)
        ? rot.map(id => (id === fromId ? toId : id))
        : rot);
      const swapTags = list => list?.map(e => (e.playerId === fromId ? { ...e, playerId: toId } : e));
      const swapErrors = d => (
        d.playerErrors?.some(e => e.playerId === fromId) || d.playerPositive?.some(e => e.playerId === fromId)
        || d.attackerId === fromId || d.involvedPlayerId === fromId
          ? {
            ...d,
            ...(d.playerErrors ? { playerErrors: swapTags(d.playerErrors) } : {}),
            ...(d.playerPositive ? { playerPositive: swapTags(d.playerPositive) } : {}),
            ...(d.attackerId === fromId ? { attackerId: toId } : {}),
            ...(d.involvedPlayerId === fromId ? { involvedPlayerId: toId } : {}),
          }
          : d);
      const sets = match.sets.map(set => ({
        ...set,
        rotation: swapIn(set.rotation),
        startingRotation: swapIn(set.startingRotation),
        events: set.events.map(ev => {
          if (ev.isSubstitution) return ev; // lineup record, not a stat
          const reassigned = ev.playerId === fromId ? { ...ev, playerId: toId } : ev;
          return reassigned.rotationSnapshot
            ? { ...reassigned, rotationSnapshot: swapIn(reassigned.rotationSnapshot) }
            : reassigned;
        }),
        attackDrawings: (set.attackDrawings || []).map(swapErrors),
        blockingDrawings: (set.blockingDrawings || []).map(swapErrors),
      }));
      const rotationHistory = (match.rotationHistory || []).map(h => ({ ...h, rotation: swapIn(h.rotation) }));
      const updated = { ...match, sets, rotationHistory };
      const inHistory = state.matches.some(m => m.id === updated.id);
      return {
        ...state,
        currentMatch: updated,
        matches: inHistory ? upsertMatch(updated, state.matches) : state.matches,
      };
    }

    // ── Read-only share link ───────────────────────────────────────────────
    // Keeps shareToken/shareEnabled in state so later full-document saves of
    // the match don't wipe them. The Firestore writes happen in SharePanel.
    case 'SET_MATCH_SHARE': {
      const { matchId, shareToken, shareEnabled } = action;
      const apply = m => (m?.id === matchId ? { ...m, shareToken, shareEnabled } : m);
      return {
        ...state,
        currentMatch: apply(state.currentMatch),
        matches: state.matches.map(apply),
      };
    }

    // ── Rotation setup modal ───────────────────────────────────────────────
    case 'DISMISS_ROTATION_SETUP':
      return { ...state, needsRotationSetup: false };

    // ── UI toggles ─────────────────────────────────────────────────────────
    case 'SHOW_HEATMAP':      return { ...state, showHeatmap: true };
    case 'HIDE_HEATMAP':      return { ...state, showHeatmap: false };
    case 'SHOW_SUBSTITUTION': return { ...state, showSubstitution: true };
    case 'HIDE_SUBSTITUTION': return { ...state, showSubstitution: false };

    default:
      return state;
  }
}

// ── Provider ──────────────────────────────────────────────────────────────────
export function MatchProvider({ children }) {
  const { user } = useAuth();
  const [state, dispatch] = useReducer(reducer, initialState);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError,   setDataError]   = useState(null);
  const [saveStatus,  setSaveStatus]  = useState({ lastSavedAt: null, error: null, saving: false });

  const isHydratingRef    = useRef(false);
  const prevUserRef       = useRef(null);
  const syncMatchTimerRef = useRef(null);
  const prevMatchesRef    = useRef([]);
  const prevTeamsRef      = useRef([]);

  // ── Load from Firestore when user changes ──────────────────────────────────
  useEffect(() => {
    if (!user) {
      if (prevUserRef.current) dispatch({ type: 'RESET' });
      prevUserRef.current = null;
      return;
    }
    if (user.uid === prevUserRef.current) return;
    prevUserRef.current = user.uid;

    isHydratingRef.current = true;
    setDataLoading(true);
    setDataError(null);

    Promise.all([
      loadCurrentMatchFS(user.uid),
      loadMatchesFS(user.uid),
      loadTeamsFS(user.uid),
      loadSettingsFS(user.uid),
    ]).then(([currentMatch, matches, savedTeams, settings]) => {
      prevMatchesRef.current = matches;
      prevTeamsRef.current   = savedTeams;
      const setIdx = currentMatch?.currentSetIndex ?? 0;
      const currentSetEvents = currentMatch?.sets?.[setIdx]?.events ?? [];
      const serveAlreadyConfirmed = currentMatch?.sets?.[setIdx]?.serveConfirmed === true;
      const needsServeSetup = currentMatch?.status === 'active'
        && currentSetEvents.length === 0
        && !serveAlreadyConfirmed;
      dispatch({ type: 'HYDRATE', currentMatch, matches, savedTeams, settings, needsServeSetup });
      if (currentMatch?.status === 'completed') {
        dispatch({ type: 'SET_VIEW', payload: VIEWS.STATS });
      }
      // Set dataLoading=false BEFORE clearing isHydrating so the sync effects
      // see isHydrating=true during the render triggered by setDataLoading and
      // skip their write — preventing the just-loaded state from being saved
      // straight back to Firestore (and racing with any in-flight writes).
      setDataLoading(false);
      setTimeout(() => { isHydratingRef.current = false; }, 0);
    }).catch(err => {
      console.error('Firestore load error:', err);
      setDataError(err.message);
      isHydratingRef.current = false;
      setDataLoading(false);
    });
  }, [user]);

  // ── Sync currentMatch ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!user || dataLoading || isHydratingRef.current) return;
    const match = state.currentMatch;
    if (!match) return;

    clearTimeout(syncMatchTimerRef.current);

    if (match.status === 'completed') {
      // Completed match: persist to history and evict the active slot immediately.
      // This runs synchronously after END_MATCH renders, so post-reducer state is correct.
      saveMatchFS(user.uid, match).catch(console.error);
      clearCurrentMatchFS(user.uid).catch(console.error);
      return;
    }

    // Active match: debounce writes to avoid excessive Firestore traffic.
    // The closure captures the current match; a safety status check inside the
    // timer prevents a race where the match completes before the 500 ms fires.
    syncMatchTimerRef.current = setTimeout(async () => {
      if (state.currentMatch && state.currentMatch.status !== 'completed') {
        try {
          await saveCurrentMatchFS(user.uid, state.currentMatch);
          setSaveStatus({ lastSavedAt: Date.now(), error: null, saving: false });
        } catch (err) {
          setSaveStatus(s => ({ ...s, error: err.message || 'Save failed', saving: false }));
        }
      }
    }, 500);

    return () => clearTimeout(syncMatchTimerRef.current);
  }, [state.currentMatch, user, dataLoading]);

  // ── Sync match history when it changes ────────────────────────────────────
  useEffect(() => {
    if (!user || dataLoading || isHydratingRef.current) return;
    const prev = prevMatchesRef.current;
    state.matches.forEach(match => {
      const p = prev.find(m => m.id === match.id);
      if (!p || p !== match) saveMatchFS(user.uid, match).catch(console.error);
    });
    prevMatchesRef.current = state.matches;
  }, [state.matches, user, dataLoading]);

  // ── Sync saved teams when they change ─────────────────────────────────────
  useEffect(() => {
    if (!user || dataLoading || isHydratingRef.current) return;
    const prev = prevTeamsRef.current;
    state.savedTeams.forEach(team => {
      const p = prev.find(t => t.id === team.id);
      if (!p || p !== team) saveTeamFS(user.uid, team).catch(console.error);
    });
    prevTeamsRef.current = state.savedTeams;
  }, [state.savedTeams, user, dataLoading]);

  // ── Sync appMode setting ───────────────────────────────────────────────────
  const prevAppModeRef = useRef(state.appMode);
  useEffect(() => {
    if (!user || dataLoading || isHydratingRef.current) return;
    if (state.appMode !== prevAppModeRef.current) {
      saveSettingsFS(user.uid, { appMode: state.appMode }).catch(console.error);
      prevAppModeRef.current = state.appMode;
    }
  }, [state.appMode, user, dataLoading]);

  // ── Dispatch wrapper handles Firestore deletes + immediate END_MATCH save ──
  const syncDispatch = useCallback((action) => {
    if (user) {
      // Undo also deletes the separately stored image of the undone event's drawing
      if (action.type === 'UNDO_LAST_EVENT' && state.currentMatch) {
        const m = state.currentMatch;
        const set = m.sets[m.currentSetIndex];
        const undone = [...(set?.events || [])].reverse().find(e => !e.isSubstitution);
        if (undone) {
          [...(set.attackDrawings || []), ...(set.blockingDrawings || [])]
            .filter(d => d.eventId && d.eventId === undone.id)
            .forEach(d => deleteDrawingFS(user.uid, m.id, m.currentSetIndex, d.id).catch(console.error));
        }
      }
      if (action.type === 'DELETE_MATCH') {
        const shareToken = state.matches.find(m => m.id === action.matchId)?.shareToken
          ?? (state.currentMatch?.id === action.matchId ? state.currentMatch.shareToken : null);
        deleteMatchFS(user.uid, action.matchId, shareToken).catch(console.error);
        if (state.currentMatch?.id === action.matchId) {
          clearCurrentMatchFS(user.uid).catch(console.error);
        }
      }
      if (action.type === 'SET_MY_TEAM' ||
          (action.type === 'DELETE_TEAM_FROM_STATE' && action.teamId === state.myTeamId)) {
        const myTeamId = action.type === 'SET_MY_TEAM' ? (action.teamId ?? null) : null;
        saveSettingsFS(user.uid, { myTeamId }).catch(console.error);
      }
      if (action.type === 'DELETE_TEAM_FROM_STATE') {
        deleteTeamFS(user.uid, action.teamId).catch(console.error);
      }
      // On END_MATCH: immediately evict the active slot so no stale write can
      // resurrect old state.  Also write a preliminary history entry so the
      // match survives a crash in the ~16 ms before the post-render effect fires
      // with the fully-correct post-reducer state (which will overwrite this).
      if (action.type === 'END_MATCH' && state.currentMatch) {
        clearCurrentMatchFS(user.uid).catch(console.error);
        const partialFinal = { ...state.currentMatch, status: 'completed', endDate: Date.now() };
        saveMatchFS(user.uid, partialFinal).catch(console.error);
      }
      // Persist drawing imageData to its own document so the main match doc
      // stays small.  action.id is generated in CourtDrawModal before dispatch
      // so both this handler and the reducer reference the same drawing ID.
      if (action.type === 'SAVE_ATTACK_DRAWING' && state.currentMatch && action.id && action.imageData) {
        const pendingDraw = state.pendingCourtDraw;
        if (pendingDraw) {
          saveDrawingFS(user.uid, state.currentMatch.id, pendingDraw.setIndex, action.id, action.imageData)
            .catch(console.error);
        }
      }
      // Save immediately on reopen so state is consistent across refreshes
      if (action.type === 'REOPEN_MATCH') {
        const base = action.match ?? state.currentMatch;
        if (base) {
          const reopened = { ...base, status: 'active', endDate: null };
          saveCurrentMatchFS(user.uid, reopened).catch(console.error);
          saveMatchFS(user.uid, reopened).catch(console.error);
        }
      }
    }
    dispatch(action);
  }, [user, state.currentMatch, state.matches, state.myTeamId]);

  const forceSave = useCallback(async () => {
    const match = state.currentMatch;
    if (!user || !match || match.status === 'completed') return;
    setSaveStatus(s => ({ ...s, saving: true, error: null }));
    try {
      await saveCurrentMatchFS(user.uid, match);
      setSaveStatus({ lastSavedAt: Date.now(), error: null, saving: false });
    } catch (err) {
      const msg = err.message || 'Save failed';
      setSaveStatus(s => ({ ...s, saving: false, error: msg }));
      throw err;
    }
  }, [user, state.currentMatch]);

  const navigate = useCallback((view) => dispatch({ type: 'SET_VIEW', payload: view }), []);

  return (
    <MatchContext.Provider value={{ state, dispatch: syncDispatch, navigate, dataLoading, dataError, setDataError, saveStatus, forceSave }}>
      {children}
    </MatchContext.Provider>
  );
}

// For views that also render outside MatchProvider (the public /share page)
export function useOptionalMatch() {
  return useContext(MatchContext);
}

export function useMatch() {
  const ctx = useContext(MatchContext);
  if (!ctx) throw new Error('useMatch must be used within MatchProvider');
  return ctx;
}
