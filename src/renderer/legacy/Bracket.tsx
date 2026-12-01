// @ts-nocheck — kept from the previous version; typed checks are relaxed for these screens.
// src/components/Bracket.tsx
import React, { useState, useEffect, useRef } from 'react';
import { colors, spacing, borderRadius, fontSize, display } from './styles';
import { countryCode } from '../lib/countries';
import { IconX } from '@tabler/icons-react';

export interface BracketSlotData {
  playerId: string | null;
  playerName: string;
  characterId: number | null;
  characterName: string;
  country: string;
  points?: number;
}

export interface Character {
  id: number;
  name: string;
  image_url?: string;
  full_image_path?: string;
}

// ─────────────────────────────────────────────────────────────
// Geometry
// ─────────────────────────────────────────────────────────────

const SLOT_W = 192;
const SLOT_H = 36;
const SLOT_GAP = 10;
const MATCH_H = SLOT_H * 2 + SLOT_GAP;

// Sized so the whole bracket fits the default window without scrolling.
const COL_X = [4, 228, 452, 676, 900];
const CONTAINER_W = 1100;
const CONTAINER_H = 520;

const MATCH_POS: { [id: string]: { x: number; y: number } } = {
  // Winners
  wsf1: { x: COL_X[0], y: 20 },
  wsf2: { x: COL_X[0], y: 135 },
  wbf: { x: COL_X[1], y: 77 },
  gf: { x: COL_X[2], y: 77 },
  reset: { x: COL_X[3], y: 77 },
  champion: { x: COL_X[4], y: 97 },

  // Losers
  lbr1a: { x: COL_X[0], y: 310 },
  lbr1b: { x: COL_X[0], y: 425 },
  lbq1: { x: COL_X[1], y: 310 },
  lbq2: { x: COL_X[1], y: 425 },
  lbs: { x: COL_X[2], y: 367 },
  lbf: { x: COL_X[3], y: 367 },
};

const SLOT_PLACEMENTS_LB_R1 = ['5th', '7th', '5th', '7th'];

// ─────────────────────────────────────────────────────────────
// Character picker
// ─────────────────────────────────────────────────────────────

export interface CharacterPickerProps {
  characters: Character[];
  selectedId: number | null;
  onSelect: (character: Character | null) => void;
  disabled?: boolean;
}

export function CharacterPicker({ characters, selectedId, onSelect, disabled }: CharacterPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = characters.find(c => c.id === selectedId) || null;

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (open && inputRef.current) inputRef.current.focus();
  }, [open]);

  const filtered = query.trim()
    ? characters.filter(c => c.name.toLowerCase().includes(query.toLowerCase()))
    : characters;

  return (
    <div ref={wrapperRef} style={{ position: 'relative', flexShrink: 0 }}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(o => !o)}
        title={selected ? selected.name : 'Select character'}
        style={{
          width: '30px',
          height: '30px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.background,
          color: selected ? colors.text : colors.textDim,
          border: `1px solid ${colors.border}`,
          borderRadius: borderRadius.sm,
          cursor: disabled ? 'default' : 'pointer',
          padding: 0,
          overflow: 'hidden',
          opacity: disabled ? 0.5 : 1,
        }}
      >
        {selected?.image_url ? (
          <img
            src={selected.image_url}
            alt=""
            style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
          />
        ) : selected ? (
          <span style={{ fontSize: '11px', fontWeight: '600' }}>
            {selected.name.charAt(0).toUpperCase()}
          </span>
        ) : (
          <span style={{ fontSize: '14px' }}>+</span>
        )}
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            right: 0,
            marginTop: '4px',
            width: '260px',
            backgroundColor: colors.surface,
            border: `1px solid ${colors.border}`,
            borderRadius: borderRadius.sm,
            maxHeight: '280px',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            zIndex: 100,
            boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
          }}
        >
          <input
            ref={inputRef}
            type="text"
            placeholder="Search…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{
              padding: '6px 10px',
              backgroundColor: colors.background,
              color: colors.text,
              border: 'none',
              borderBottom: `1px solid ${colors.border}`,
              fontSize: fontSize.xs,
              outline: 'none',
            }}
          />
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(5, 1fr)',
              gap: '3px',
              padding: '6px',
              overflowY: 'auto',
            }}
          >
            {filtered.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  onSelect(c);
                  setOpen(false);
                  setQuery('');
                }}
                title={c.name}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '1px',
                  padding: '2px',
                  backgroundColor: c.id === selectedId ? colors.primary + '30' : 'transparent',
                  border: `1px solid ${c.id === selectedId ? colors.primary : 'transparent'}`,
                  borderRadius: borderRadius.sm,
                  cursor: 'pointer',
                }}
              >
                {c.image_url ? (
                  <img
                    src={c.image_url}
                    alt=""
                    style={{ width: '32px', height: '32px', objectFit: 'contain' }}
                    onError={(e) => { (e.target as HTMLImageElement).style.visibility = 'hidden'; }}
                  />
                ) : (
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      backgroundColor: colors.background,
                      borderRadius: borderRadius.sm,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '14px',
                      color: colors.textDim,
                    }}
                  >
                    {c.name.charAt(0).toUpperCase()}
                  </div>
                )}
              </button>
            ))}
          </div>
          {selected && (
            <button
              type="button"
              onClick={() => {
                onSelect(null);
                setOpen(false);
                setQuery('');
              }}
              style={{
                padding: '6px 10px',
                backgroundColor: colors.background,
                color: colors.textDim,
                border: 'none',
                borderTop: `1px solid ${colors.border}`,
                cursor: 'pointer',
                fontSize: fontSize.xs,
                textAlign: 'left',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                width: '100%',
              }}
            >
              <IconX size={14} stroke={1.8} /> Clear
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Slot
// ─────────────────────────────────────────────────────────────

interface SlotProps {
  slot: BracketSlotData | null;
  placement?: string;
  placeholder?: string;
  isPlayerSlot: boolean;
  isChampion?: boolean;
  editable: boolean;
  players?: { discriminator: string; gamertag: string }[];
  characters?: Character[];
  onPlayerChange?: (playerId: string) => void;
  onCharacterChange?: (character: Character | null) => void;
  showPoints?: boolean;
}

function Slot({
  slot, placement, placeholder, isPlayerSlot, isChampion,
  editable, players, characters, onPlayerChange, onCharacterChange, showPoints,
}: SlotProps) {
  const hasPlayer = !!slot?.playerId;

  return (
    <div
      style={{
        width: SLOT_W,
        height: SLOT_H,
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        padding: '0 6px',
        backgroundColor: isChampion
          ? colors.goldSoft
          : hasPlayer
            ? colors.background
            : colors.surface,
        border: `1px solid ${isChampion ? colors.goldLine : colors.borderLight}`,
        borderRadius: borderRadius.sm,
        boxSizing: 'border-box',
      }}
    >
      {placement && (
        <span
          style={{
            ...display,
            color: placement === '1st' ? colors.gold : colors.textDim,
            fontSize: '12px',
            fontWeight: 700,
            minWidth: '26px',
            flexShrink: 0,
          }}
        >
          {placement}
        </span>
      )}

      {isPlayerSlot && editable ? (
        <select
          style={{
            flex: 1,
            minWidth: 0,
            padding: '4px 6px',
            backgroundColor: colors.surface,
            color: colors.text,
            border: `1px solid ${colors.border}`,
            borderRadius: borderRadius.sm,
            fontSize: '11px',
            outline: 'none',
            cursor: 'pointer',
          }}
          value={slot?.playerId || ''}
          onChange={(e) => onPlayerChange?.(e.target.value)}
        >
          <option value="">Empty</option>
          {(players || []).map(p => (
            <option key={p.discriminator} value={p.discriminator}>{p.gamertag}</option>
          ))}
        </select>
      ) : (
        <span
          style={{
            flex: 1,
            minWidth: 0,
            color: hasPlayer ? colors.text : colors.textDim,
            fontSize: '11px',
            fontWeight: hasPlayer ? '600' : '400',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          title={hasPlayer ? slot!.playerName : placeholder}
        >
          {hasPlayer ? (
            <>
              {countryCode(slot!.country) && <span className="country-chip" style={{ marginRight: '6px', minWidth: '24px', height: '16px', fontSize: '10px' }}>{countryCode(slot!.country)}</span>}
              {slot!.playerName}
            </>
          ) : (
            placeholder || '—'
          )}
        </span>
      )}

      {showPoints && hasPlayer && slot?.points !== undefined && slot.points > 0 && (
        <span style={{ color: colors.azureText, fontSize: '10px', fontWeight: '600', flexShrink: 0 }}>
          {slot.points}
        </span>
      )}

      {isPlayerSlot && editable ? (
        <CharacterPicker
          characters={characters || []}
          selectedId={slot?.characterId ?? null}
          onSelect={(c) => onCharacterChange?.(c)}
        />
      ) : hasPlayer && slot?.characterName ? (
        slot?.characterId !== null && characters ? (
          (() => {
            const c = characters.find(ch => ch.id === slot.characterId);
            if (c?.image_url) {
              return (
                <img
                  src={c.image_url}
                  alt=""
                  title={c.name}
                  style={{ width: '24px', height: '24px', objectFit: 'contain', flexShrink: 0 }}
                  onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                />
              );
            }
            return (
              <span style={{ color: colors.textDim, fontSize: '10px', flexShrink: 0 }}>
                {slot.characterName}
              </span>
            );
          })()
        ) : (
          <span style={{ color: colors.textDim, fontSize: '10px', flexShrink: 0 }}>
            {slot.characterName}
          </span>
        )
      ) : (
        <div style={{ width: '24px', flexShrink: 0 }} />
      )}
    </div>
  );
}

function MatchLabel({ label, x, y }: { label: string; x: number; y: number }) {
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y - 18,
        ...display,
        color: colors.textDim,
        fontSize: '12px',
        fontWeight: 600,
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Connectors
// ─────────────────────────────────────────────────────────────

interface Connector {
  d: string;
}

function buildConnectors(): Connector[] {
  const slotMid = (matchId: string, which: 'top' | 'bottom'): { x: number; y: number } => {
    const pos = MATCH_POS[matchId];
    const yOffset = which === 'top' ? SLOT_H / 2 : SLOT_H + SLOT_GAP + SLOT_H / 2;
    return { x: pos.x + SLOT_W, y: pos.y + yOffset };
  };

  const slotLeftMid = (matchId: string, which: 'top' | 'bottom' | 'single'): { x: number; y: number } => {
    const pos = MATCH_POS[matchId];
    const yOffset = which === 'top'
      ? SLOT_H / 2
      : which === 'bottom'
        ? SLOT_H + SLOT_GAP + SLOT_H / 2
        : SLOT_H / 2;
    return { x: pos.x, y: pos.y + yOffset };
  };

  const rightEdgeMid = (matchId: string, single = false): { x: number; y: number } => {
    const pos = MATCH_POS[matchId];
    const yOffset = single ? SLOT_H / 2 : MATCH_H / 2;
    return { x: pos.x + SLOT_W, y: pos.y + yOffset };
  };

  const elbow = (
    from: { x: number; y: number },
    to: { x: number; y: number },
    midlineFrac: number = 0.5
  ): string => {
    const midX = from.x + (to.x - from.x) * midlineFrac;
    if (Math.abs(from.y - to.y) < 2) return `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
    return `M ${from.x} ${from.y} L ${midX} ${from.y} L ${midX} ${to.y} L ${to.x} ${to.y}`;
  };

  return [
    // Winners
    { d: elbow(slotMid('wsf1', 'top'), slotLeftMid('wbf', 'top')) },
    { d: elbow(slotMid('wsf2', 'top'), slotLeftMid('wbf', 'bottom')) },
    { d: elbow(slotMid('wbf', 'top'), slotLeftMid('gf', 'top')) },
    
    // GF -> Reset
    { d: elbow(slotMid('gf', 'top'), slotLeftMid('reset', 'top')) },
    // Reset -> Champion
    { d: elbow(slotMid('reset', 'top'), slotLeftMid('champion', 'single')) },

    // Losers
    { d: elbow(slotMid('lbr1a', 'top'), slotLeftMid('lbq1', 'top')) },
    { d: elbow(slotMid('lbr1b', 'top'), slotLeftMid('lbq2', 'top')) },
    { d: elbow(slotMid('lbq1', 'top'), slotLeftMid('lbs', 'top')) },
    { d: elbow(slotMid('lbq2', 'top'), slotLeftMid('lbs', 'bottom')) },
    { d: elbow(slotMid('lbs', 'top'), slotLeftMid('lbf', 'bottom')) },

    // LBF -> GF bottom
    {
      d: (() => {
        const from = rightEdgeMid('lbf');
        const to = slotLeftMid('gf', 'bottom');
        // Run the line through the middle of the gap before the champion column.
        const routeX = COL_X[3] + SLOT_W + (COL_X[4] - COL_X[3] - SLOT_W) / 2;
        return `M ${from.x} ${from.y} L ${routeX} ${from.y} L ${routeX} ${to.y} L ${to.x} ${to.y}`;
      })(),
    },
  ];
}

// ─────────────────────────────────────────────────────────────
// Bracket
// ─────────────────────────────────────────────────────────────

export interface BracketProps {
  inputs: BracketSlotData[];
  characters: Character[];
  players?: { discriminator: string; gamertag: string }[];
  editable: boolean;
  onPlayerChange?: (idx: number, playerId: string) => void;
  onCharacterChange?: (idx: number, character: Character | null) => void;
  showPoints?: boolean;
}

export default function Bracket({
  inputs,
  characters,
  players,
  editable,
  onPlayerChange,
  onCharacterChange,
  showPoints,
}: BracketProps) {
  const s = (i: number): BracketSlotData | null => inputs[i] || null;

  const w = (match: string): string => `Winner of ${match}`;
  const l = (match: string): string => `Loser of ${match}`;

  const connectors = buildConnectors();

  return (
    <div
      style={{
        position: 'relative',
        width: CONTAINER_W,
        height: CONTAINER_H,
        margin: '0 auto',
        paddingTop: '24px',
      }}
    >
      <svg
        width={CONTAINER_W}
        height={CONTAINER_H}
        style={{ position: 'absolute', top: 0, left: 0, pointerEvents: 'none' }}
      >
        {connectors.map((c, i) => (
          <path key={i} d={c.d} fill="none" stroke={colors.border} strokeWidth="2" />
        ))}
      </svg>

      {/* ── Winners ── */}
      <MatchLabel label="Winners Semi-Final 1" x={MATCH_POS.wsf1.x} y={MATCH_POS.wsf1.y} />
      <div style={{ position: 'absolute', left: MATCH_POS.wsf1.x, top: MATCH_POS.wsf1.y }}>
        <Slot slot={s(0)} placement="1st" placeholder="1st place" isPlayerSlot editable={editable} players={players} characters={characters} onPlayerChange={(pid) => onPlayerChange?.(0, pid)} onCharacterChange={(c) => onCharacterChange?.(0, c)} showPoints={showPoints} />
        <div style={{ height: SLOT_GAP }} />
        <Slot slot={s(1)} placement="4th" placeholder="4th place" isPlayerSlot editable={editable} players={players} characters={characters} onPlayerChange={(pid) => onPlayerChange?.(1, pid)} onCharacterChange={(c) => onCharacterChange?.(1, c)} showPoints={showPoints} />
      </div>

      <MatchLabel label="Winners Semi-Final 2" x={MATCH_POS.wsf2.x} y={MATCH_POS.wsf2.y} />
      <div style={{ position: 'absolute', left: MATCH_POS.wsf2.x, top: MATCH_POS.wsf2.y }}>
        <Slot slot={s(2)} placement="2nd" placeholder="2nd place" isPlayerSlot editable={editable} players={players} characters={characters} onPlayerChange={(pid) => onPlayerChange?.(2, pid)} onCharacterChange={(c) => onCharacterChange?.(2, c)} showPoints={showPoints} />
        <div style={{ height: SLOT_GAP }} />
        <Slot slot={s(3)} placement="3rd" placeholder="3rd place" isPlayerSlot editable={editable} players={players} characters={characters} onPlayerChange={(pid) => onPlayerChange?.(3, pid)} onCharacterChange={(c) => onCharacterChange?.(3, c)} showPoints={showPoints} />
      </div>

      <MatchLabel label="Winners Final" x={MATCH_POS.wbf.x} y={MATCH_POS.wbf.y} />
      <div style={{ position: 'absolute', left: MATCH_POS.wbf.x, top: MATCH_POS.wbf.y }}>
        <Slot slot={null} placeholder={w('WSF1')} isPlayerSlot={false} editable={false} />
        <div style={{ height: SLOT_GAP }} />
        <Slot slot={null} placeholder={w('WSF2')} isPlayerSlot={false} editable={false} />
      </div>

      <MatchLabel label="Grand Final" x={MATCH_POS.gf.x} y={MATCH_POS.gf.y} />
      <div style={{ position: 'absolute', left: MATCH_POS.gf.x, top: MATCH_POS.gf.y }}>
        <Slot slot={null} placeholder={w('WBF')} isPlayerSlot={false} editable={false} />
        <div style={{ height: SLOT_GAP }} />
        <Slot slot={null} placeholder={w('LBF')} isPlayerSlot={false} editable={false} />
      </div>

      <MatchLabel label="Grand Final Reset" x={MATCH_POS.reset.x} y={MATCH_POS.reset.y} />
      <div style={{ position: 'absolute', left: MATCH_POS.reset.x, top: MATCH_POS.reset.y }}>
        <Slot slot={null} placeholder="If needed" isPlayerSlot={false} editable={false} />
        <div style={{ height: SLOT_GAP }} />
        <Slot slot={null} placeholder="If needed" isPlayerSlot={false} editable={false} />
      </div>

      <MatchLabel label="Champion" x={MATCH_POS.champion.x} y={MATCH_POS.champion.y} />
      <div style={{ position: 'absolute', left: MATCH_POS.champion.x, top: MATCH_POS.champion.y }}>
        <Slot slot={null} placeholder={w('Reset')} isPlayerSlot={false} editable={false} isChampion />
      </div>

      {/* ── Losers ── */}
      <MatchLabel label="Losers R1 - Match A" x={MATCH_POS.lbr1a.x} y={MATCH_POS.lbr1a.y} />
      <div style={{ position: 'absolute', left: MATCH_POS.lbr1a.x, top: MATCH_POS.lbr1a.y }}>
        <Slot slot={s(4)} placement={SLOT_PLACEMENTS_LB_R1[0]} placeholder="5th place" isPlayerSlot editable={editable} players={players} characters={characters} onPlayerChange={(pid) => onPlayerChange?.(4, pid)} onCharacterChange={(c) => onCharacterChange?.(4, c)} showPoints={showPoints} />
        <div style={{ height: SLOT_GAP }} />
        <Slot slot={s(5)} placement={SLOT_PLACEMENTS_LB_R1[1]} placeholder="7th place" isPlayerSlot editable={editable} players={players} characters={characters} onPlayerChange={(pid) => onPlayerChange?.(5, pid)} onCharacterChange={(c) => onCharacterChange?.(5, c)} showPoints={showPoints} />
      </div>

      <MatchLabel label="Losers R1 - Match B" x={MATCH_POS.lbr1b.x} y={MATCH_POS.lbr1b.y} />
      <div style={{ position: 'absolute', left: MATCH_POS.lbr1b.x, top: MATCH_POS.lbr1b.y }}>
        <Slot slot={s(6)} placement={SLOT_PLACEMENTS_LB_R1[2]} placeholder="5th place" isPlayerSlot editable={editable} players={players} characters={characters} onPlayerChange={(pid) => onPlayerChange?.(6, pid)} onCharacterChange={(c) => onCharacterChange?.(6, c)} showPoints={showPoints} />
        <div style={{ height: SLOT_GAP }} />
        <Slot slot={s(7)} placement={SLOT_PLACEMENTS_LB_R1[3]} placeholder="7th place" isPlayerSlot editable={editable} players={players} characters={characters} onPlayerChange={(pid) => onPlayerChange?.(7, pid)} onCharacterChange={(c) => onCharacterChange?.(7, c)} showPoints={showPoints} />
      </div>

      <MatchLabel label="Losers Quarter-Final 1" x={MATCH_POS.lbq1.x} y={MATCH_POS.lbq1.y} />
      <div style={{ position: 'absolute', left: MATCH_POS.lbq1.x, top: MATCH_POS.lbq1.y }}>
        <Slot slot={null} placeholder={l('WSF1')} isPlayerSlot={false} editable={false} />
        <div style={{ height: SLOT_GAP }} />
        <Slot slot={null} placeholder={w('LBR1A')} isPlayerSlot={false} editable={false} />
      </div>

      <MatchLabel label="Losers Quarter-Final 2" x={MATCH_POS.lbq2.x} y={MATCH_POS.lbq2.y} />
      <div style={{ position: 'absolute', left: MATCH_POS.lbq2.x, top: MATCH_POS.lbq2.y }}>
        <Slot slot={null} placeholder={l('WSF2')} isPlayerSlot={false} editable={false} />
        <div style={{ height: SLOT_GAP }} />
        <Slot slot={null} placeholder={w('LBR1B')} isPlayerSlot={false} editable={false} />
      </div>

      <MatchLabel label="Losers Semi-Final" x={MATCH_POS.lbs.x} y={MATCH_POS.lbs.y} />
      <div style={{ position: 'absolute', left: MATCH_POS.lbs.x, top: MATCH_POS.lbs.y }}>
        <Slot slot={null} placeholder={w('LBQ1')} isPlayerSlot={false} editable={false} />
        <div style={{ height: SLOT_GAP }} />
        <Slot slot={null} placeholder={w('LBQ2')} isPlayerSlot={false} editable={false} />
      </div>

      <MatchLabel label="Losers Final" x={MATCH_POS.lbf.x} y={MATCH_POS.lbf.y} />
      <div style={{ position: 'absolute', left: MATCH_POS.lbf.x, top: MATCH_POS.lbf.y }}>
        <Slot slot={null} placeholder={l('WBF')} isPlayerSlot={false} editable={false} />
        <div style={{ height: SLOT_GAP }} />
        <Slot slot={null} placeholder={w('LBS')} isPlayerSlot={false} editable={false} />
      </div>
    </div>
  );
}