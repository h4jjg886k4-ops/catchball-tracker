# Scouting mode — plan

Scouting is for analyzing a team that is not mine: who scores, where each player
attacks, and which attacks beat them. Scoring, serve and rotation rules are not
changed, and Coach / Game mode behave exactly as today.

## Data model

- **Match**: `mode: 'scouting'` is saved on the match at setup. Matches without
  `mode` are regular matches, so old matches keep working unchanged.
  - Labels: `sideLabels = { home: 'analyzedTeam', opponent: 'opponentSide' }`.
  - The analyzed team is always the home slot, the side with the roster, as it
    is today.
- **Points for the analyzed team** reuse the existing home-scoring event types:
  - Attack → `attack_win_3rd`
  - Ace → `ace`
  - Block → `block`
  - Opponent error → `opponent_error`, with no player needed
  - The reducer and its score, serve and rotation logic are untouched. An event
    carries `scouting: true` so the log can say "Attack point" rather than
    "Win – 3rd Ball".
- **Points for the opponent** use the existing manual opponent +1
  (`manual_score`, the same path as the ↑ score button).
- **Drawings** are stored in the existing `attackDrawings` array. That reuses the
  image storage, the `eventId` link, undo cleanup, flip normalization and
  Reassign Player. Each scouting drawing also carries:
  - `side`: `'analyzed'` (their attack that scored) or `'opponent'` (an attack
    that beat them)
  - `outcome`: `'point'` or `'lost'`
  - `method`: `'attack' | 'ace' | 'block' | 'error'`
  - `attackerId`: the analyzed team's scorer, on analyzed-side drawings
  - `involvedPlayerId`: optional, on lost-point drawings
- The existing opponent-attack heatmap leaves out `side: 'analyzed'` drawings, so
  the two are never mixed.

## Screens

1. **Setup**: a "Match type" choice: Regular / Scouting (ניתוח יריבה).
   - Scouting hides the opponent roster, names the other side "Opponent / היריבה",
     and skips the "which team is analyzed" question.
2. **Live screen** in a scouting match:
   - The court, rotation, serve indicator, score, undo, log and heatmap stay as
     they are.
   - The Game / Coach switch is replaced by a fixed "Scouting" badge, because the
     mode belongs to the match; switching mid-match would mix data.
   - The action area has two big buttons:
     - **Point for the analyzed team**: tap the scorer on the court (or use the
       button, then tap), then choose Attack / Ace / Block / Opponent error.
       Opponent error needs no player. Attack and Ace open the board with Skip.
     - **Point for the opponent**: adds the point, then opens the board. Below the
       court there are optional chips for how it ended (Attack, Ace, Block, Their
       error) and for the involved player.
   - The board is the existing one (🏐, flip, draw, eraser). In scouting it hides
     the defensive formation and the error tags.
3. **Stats**: a **Scouting** tab, shown first and only for scouting matches.
   - Error and contribution sections are hidden for scouting matches (Overview
     best player / top contributors, Players-tab errors / contribution, the
     Analysis error blocks).
   - The tab contains:
     - **Points table**: players ranked by points (attacks, aces, blocks), with
       attacks logged and share of team points.
     - **Player heatmap**: pick a player to see arrows (repeated directions drawn
       thicker) and landing spots, plus the zone split (Left / Center / Right /
       Front / Back) as "%" with the count and a small-sample note under 5.
     - **How they lose points**: a heatmap, the zone split, and the method
       breakdown (untagged points counted as "Not tagged").
     - **Insight per player**: "#7 scores 62% of her points to the left side
       (8 of 13)", written in neutral wording ("of the points").
   - Everything follows the global set filter. The share view uses the same
     StatsPage, so it gets the tab automatically.
   - Excel gets a Scouting sheet and the PDF gets a Scouting section, both for
     the selected set(s).

## Reused

- The reducer actions `RECORD_EVENT`, `ADJUST_SCORE`, `SAVE_ATTACK_DRAWING` and
  `UNDO_LAST_EVENT`. Only the drawing metadata is new; no scoring code changes.
- `CourtDrawModal` (board, 🏐, flip), `normalizeDrawing`, the court drawing from
  HeatmapModal, `sideLabelsFor`, the set filter, the share path, and the
  translations system (EN + HE).

## Zones

- Zones use the landing spot (🏐, or the line end if no ball was placed),
  normalized to "analyzed team at the bottom".
- Left / Center / Right are thirds of the width, as seen from the analyzed team's
  baseline.
- Front / Back split the half where the ball landed: front is the third nearest
  the net.
