// @ts-nocheck — kept from the previous version; typed checks are relaxed for these screens.
// src/components/CircuitExportDialog.tsx
import { tourRegion } from '../lib/regions';
import React, { useState, useEffect, useRef } from 'react';
import { colors, spacing, borderRadius, fontSize } from './styles';
import { IconTrophy, IconX } from '@tabler/icons-react';

interface ExportPlayer {
  discriminator: string;
  gamertag: string;
  prefix: string;
  country: string;
  region: string;
  totalPoints: number;
  autoQualified: boolean;
  rank: number;
  displayRank?: string;
  character: string;
  characterImagePath: string;
  sponsor: string;
  originalGamertag: string;
  originalPrefix: string;
  gameId?: number;
}

interface CircuitExportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  circuitId: number;
  circuitName: string;
  leaderboardData: any[];
  gameId?: number;
  gameName?: string;
  onExport: (data: ExportPlayer[]) => void;
  /** One-row-per-graphic export for Affinity Data Merge. */
  onExportGraphic?: (data: { autoQualifiers: ExportPlayer[]; standings: ExportPlayer[]; gameName: string; qualifiedPlate: string; normalPlate: string }) => void;
  /** Default for listing auto-qualifiers in their own block (the circuit's setting). */
  separateAutoQualified?: boolean;
}

const CHARACTERS: { [key: string]: string[] } = {
  'Granblue Fantasy Versus: Rising': [
    'Gran', 'Djeeta', 'Katalina', 'Charlotta', 'Lancelot', 'Percival', 
    'Ferry', 'Lowain', 'Metera', 'Zeta', 'Vaseraga', 'Beelzebub', 
    'Narmaya', 'Soriz', 'Zooey', 'Cagliostro', 'Yuel', 'Anre', 
    'Eustace', 'Seox', 'Vira', 'Siegfried', 'Grimnir', 'Nier', 
    'Lucilius', 'Sandalphon', 'Belial', 'Wilnas', 'Ladiva', 
    'Ilsa', 'Versusia', 'Vikala', 'Ragazzo', 'Nick'
  ],
  'Guilty Gear Strive': [
    'Sol', 'Ky', 'May', 'Axl', 'Chipp', 'Potemkin', 'Faust', 
    'Millia', 'Zato', 'Ramlethal', 'Leo', 'Nagoriyuki', 'Giovanna', 
    'Anji', 'I-No', 'Goldlewis', 'Jack-O', 'Happy Chaos', 'Baiken', 
    'Testament', 'Bridget', 'Sin', 'Bedman?', 'Asuka', 'Johnny', 
    'Elphelt', 'A.B.A', 'Slayer', 'Dizzy', 'Venom', 'Lucy'
  ],
  'BlazBlue: Central Fiction': [
    'Ragna', 'Jin', 'Noel', 'Rachel', 'Taokaka', 'Tager', 'Litchi', 
    'Arakune', 'Bang', 'Carl', 'Hakumen', 'Tsubaki', 'Hazama', 
    'Makoto', 'Valkenhayn', 'Platinum', 'Relius', 'Izayoi', 'Amane', 
    'Bullet', 'Azrael', 'Kagura', 'Kokonoe', 'Terumi', 'Celica', 
    'Lambda', 'Mu', 'Nine', 'Naoto', 'Mai', 'Jubei', 'Es', 'Susanoo'
  ],
  'Under Night In-Birth II Sys:Celes': [
    'Hyde', 'Linne', 'Waldstein', 'Carmine', 'Orie', 'Gordeau', 
    'Merkava', 'Vatista', 'Seth', 'Yuzuriha', 'Hilda', 'Chaos', 
    'Nanase', 'Byakuya', 'Phonon', 'Mika', 'Wagner', 'Enkidu', 
    'Londrekia', 'Tsukuyomi', 'Kuon', 'Uzuki', 'Ogre', 'Kaguya',
    'Izumi', 'Kureha'
  ],
  'Melty Blood: Type Lumina': [
    'Shiki', 'Arc', 'Ciel', 'Akiha', 'Hisui', 'Kohaku', 'Miyako', 
    'Neco-Arc', 'Saber', 'Vlov', 'Red Arcueid', 'Noel', 'Mario', 
    'Aoko', 'Dead Apostle Noel', 'Powered Ciel', 'Ushi', 'Kouma',
    'Miyako', 'Sion', 'Dust of Osiris', 'Tohno'
  ],
  'Dragon Ball FighterZ': [
    'Goku', 'Vegeta', 'Gohan', 'Piccolo', 'Krillin', 'Yamcha', 
    'Tien', 'Trunks', 'Android 16', 'Android 17', 'Android 18', 
    'Cell', 'Frieza', 'Ginyu', 'Nappa', 'Captain Ginyu', 'Broly', 
    'Cooler', 'Jiren', 'Videl', 'Gogeta', 'Vegito', 'Zamasu', 
    'Kefla', 'UI Goku', 'GT Goku', 'Baby', 'Super Baby 2', 
    'Android 21', 'Lab Coat 21', 'Gamma 1', 'Gamma 2', 'Cell Max'
  ],
};

const DEFAULT_CHARACTERS = ['Select a character…'];

export function CircuitExportDialog({
  isOpen,
  onClose,
  circuitId,
  circuitName,
  leaderboardData,
  gameId,
  gameName: propGameName,
  onExport,
  onExportGraphic,
  separateAutoQualified = false,
}: CircuitExportDialogProps) {
  const pref = (k: string, d: string) => {
    try { return localStorage.getItem(`export_${k}_${circuitId}`) ?? d; } catch { return d; }
  };
  const setPref = (k: string, v: string) => {
    try { localStorage.setItem(`export_${k}_${circuitId}`, v); } catch { /* ignore */ }
  };
  const [format, setFormat] = useState<'graphic' | 'rows'>('graphic');
  const [aqSeparate, setAqSeparate] = useState<boolean>(separateAutoQualified);
  const [qualifiedPlate, setQualifiedPlate] = useState('');
  const [normalPlate, setNormalPlate] = useState('');
  useEffect(() => {
    if (!isOpen) return;
    setFormat(pref('format', 'graphic') === 'rows' ? 'rows' : 'graphic');
    setAqSeparate(pref('aqSeparate', separateAutoQualified ? '1' : '0') === '1');
    // Blank uses the plates in Pictures\AFGC 2026 v2\Assets\plates.
    setQualifiedPlate(pref('qualifiedPlate', ''));
    setNormalPlate(pref('normalPlate', ''));
  }, [isOpen, circuitId]);
  const [players, setPlayers] = useState<ExportPlayer[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ type: 'idle', message: '' });
  const [searchQuery, setSearchQuery] = useState('');
  const [gameName, setGameName] = useState<string>(propGameName || 'Granblue Fantasy Versus: Rising');
  const [availableCharacters, setAvailableCharacters] = useState<string[]>(DEFAULT_CHARACTERS);
  const [exportLimit, setExportLimit] = useState<number>(50);
  const [savedCharacters, setSavedCharacters] = useState<{ [key: string]: string }>({});
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // ── Load saved export limit ──
  useEffect(() => {
    if (isOpen) {
      const savedLimit = localStorage.getItem(`export_limit_${circuitId}`);
      if (savedLimit) {
        const limit = parseInt(savedLimit);
        if (!isNaN(limit) && limit > 0) {
          setExportLimit(limit);
        }
      }
    }
  }, [isOpen, circuitId]);

  // ── Load saved characters when dialog opens ──
  useEffect(() => {
    if (isOpen && leaderboardData.length > 0 && gameId) {
      loadPlayers();
      detectGame();
      loadSavedCharacters();
    }
  }, [isOpen, leaderboardData, gameId]);

  const detectGame = () => {
    if (propGameName) {
      setGameName(propGameName);
      const base = CHARACTERS[propGameName] || [];
      setAvailableCharacters(base.length ? base : DEFAULT_CHARACTERS);
      // Add anyone who has art in the graphics assets but is missing from the built-in list.
      // @ts-ignore
      window.electronAPI.circuit.characterNames(propGameName).then((names: string[]) => {
        const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
        const known = base.map(norm);
        const extra = (names || []).filter((n) => !known.some((k) => k === norm(n) || k.startsWith(norm(n)) || norm(n).startsWith(k)));
        if (extra.length || base.length) setAvailableCharacters([...base, ...extra].sort((a, b) => a.localeCompare(b)));
      }).catch(() => undefined);
      return;
    }
    setGameName('Granblue Fantasy Versus: Rising');
    setAvailableCharacters(CHARACTERS['Granblue Fantasy Versus: Rising'] || DEFAULT_CHARACTERS);
  };

  const loadSavedCharacters = async () => {
    if (!gameId) return;
    
    const charMap: { [key: string]: string } = {};
    for (const player of leaderboardData) {
      try {
        // @ts-ignore
        const char = await window.electronAPI.player.getCharacter(player.discriminator, gameId);
        if (char) {
          charMap[player.discriminator] = char;
        }
      } catch (err) {
        // Ignore errors
      }
    }
    setSavedCharacters(charMap);
    // The player list is usually built before these finish loading; fill them in.
    setPlayers((prev) => prev.map((p) => (charMap[p.discriminator] && !p.character
      ? { ...p, character: charMap[p.discriminator], characterImagePath: generateImagePath(charMap[p.discriminator]) }
      : p)));
  };

  const loadPlayers = () => {
    const exportedPlayers: ExportPlayer[] = leaderboardData.map((player, index) => {
      const savedChar = savedCharacters[player.discriminator] || '';
      
      return {
        discriminator: player.discriminator,
        gamertag: player.gamertag || player.discriminator,
        prefix: player.prefix || '',
        country: player.country || '',
        region: tourRegion(player.mainRegion || player.region || ''), // their tour region (`region` is just where they first scored), as the tour names it
        totalPoints: player.totalPoints || 0,
        autoQualified: player.autoQualified || false,
        rank: player.rank || index + 1,
        displayRank: player.displayRank || '',
        character: savedChar,
        characterImagePath: savedChar ? generateImagePath(savedChar) : '',
        sponsor: player.prefix || '',
        originalGamertag: player.gamertag || player.discriminator,
        originalPrefix: player.prefix || '',
        gameId: gameId,
        regionalLeader: !!player.regionalLeader,
        ...(() => {
          const aq = (player.events || []).filter((e: any) => e.auto_qualified).sort((a: any, b: any) => (a.start_at || 0) - (b.start_at || 0))[0];
          return { qualifiedAt: aq?.tournament_name || '', qualifiedAtDate: aq?.start_at || 0 };
        })(),
      };
    });

    setPlayers(exportedPlayers);
  };

  const generateImagePath = (charName: string): string => {
    if (!charName) return '';
    const gameFolder = gameName.toLowerCase().replace(/[:\s]+/g, '_');
    return `Assets/character images/${gameFolder}/full_${charName}_0.png`;
  };

  const updatePlayer = async (index: number, field: string, value: any) => {
    const updated = [...players];
    updated[index] = { ...updated[index], [field]: value };
    
    if (field === 'character') {
      const charName = value;
      if (charName) {
        updated[index].characterImagePath = generateImagePath(charName);
        
        if (gameId && updated[index].discriminator) {
          try {
            // @ts-ignore
            await window.electronAPI.player.saveCharacter(
              updated[index].discriminator,
              gameId,
              charName
            );
            setSavedCharacters(prev => ({
              ...prev,
              [updated[index].discriminator]: charName
            }));
          } catch (err) {
            console.error('Failed to save character:', err);
          }
        }
      } else {
        updated[index].characterImagePath = '';
      }
    }
    
    if (field === 'sponsor' || field === 'gamertag') {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
      
      saveTimeoutRef.current = setTimeout(async () => {
        const playerData = updated[index];
        try {
          const updateData: any = {};
          if (field === 'sponsor') {
            updateData.prefix = value;
          }
          if (field === 'gamertag') {
            updateData.gamertag = value;
            updateData.custom_gamertag = value;
          }
          
          // @ts-ignore
          await window.electronAPI.player.update(playerData.discriminator, updateData);
          setStatus({ type: 'success', message: `Updated ${playerData.gamertag}` });
          setTimeout(() => setStatus({ type: 'idle', message: '' }), 2000);
        } catch (err) {
          console.error('Failed to save player update:', err);
        }
      }, 1000);
    }
    
    setPlayers(updated);
  };

  // Applies to this export only. (It used to save the text as every player's
  // sponsor on each keystroke, overwriting their real sponsors.)
  const updateAllSponsors = (sponsor: string) => {
    setPlayers((current) => current.map((p) => ({ ...p, sponsor })));
  };

  const handleExportLimitChange = (value: number) => {
    const newLimit = Math.max(1, Math.min(value, visiblePlayers.length));
    setExportLimit(newLimit);
    localStorage.setItem(`export_limit_${circuitId}`, String(newLimit));
  };

  const handleExport = () => {
    if (format === 'graphic' && onExportGraphic) {
      const eligible = players.filter(p => p.totalPoints > 0 || p.autoQualified);
      const autoQualifiers = aqSeparate
        ? eligible.filter(p => p.autoQualified).sort((a, b) => (a.qualifiedAtDate || 0) - (b.qualifiedAtDate || 0))
        : [];
      const standings = eligible.filter(p => !aqSeparate || !p.autoQualified).slice(0, exportLimit);
      onExportGraphic({ autoQualifiers, standings, gameName, qualifiedPlate, normalPlate });
      setStatus({ type: 'success', message: `Exported 1 graphic: ${autoQualifiers.length} auto-qualifiers, ${standings.length} standings` });
      setTimeout(() => onClose(), 1500);
      return;
    }
    const exportData = players
      .filter(p => p.totalPoints > 0 || p.autoQualified)
      .slice(0, exportLimit);
    onExport(exportData);
    setStatus({ type: 'success', message: `Exported ${exportData.length} players` });
    setTimeout(() => {
      onClose();
    }, 1500);
  };

  const filteredPlayers = players.filter(player => {
    if (!searchQuery) return true;
    const query = searchQuery.toLowerCase();
    return (
      player.gamertag.toLowerCase().includes(query) ||
      player.originalGamertag.toLowerCase().includes(query) ||
      player.sponsor.toLowerCase().includes(query) ||
      player.character.toLowerCase().includes(query)
    );
  });

  const visiblePlayers = filteredPlayers.filter(p => p.totalPoints > 0 || p.autoQualified);
  const exportCount = Math.min(exportLimit, visiblePlayers.length);

  if (!isOpen) return null;

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: colors.overlay, backdropFilter: 'blur(2px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 181,
      padding: spacing.lg,
    }}>
      <div style={{
        backgroundColor: colors.surface,
        borderRadius: borderRadius.lg,
        maxWidth: '1200px',
        width: '100%',
        maxHeight: '90vh',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        border: `1px solid ${colors.border}`,
        boxShadow: '0 24px 64px rgba(0, 0, 0, 0.5)',
      }}>
        {/* Header */}
        <div style={{
          padding: spacing.lg,
          borderBottom: `1px solid ${colors.borderLight}`,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <div>
            <h2 style={{ fontSize: fontSize.xl, color: colors.text, margin: 0 }}>
              Export leaderboard
            </h2>
            <p style={{ color: colors.textDim, fontSize: fontSize.sm, margin: '4px 0 0 0' }}>
              {circuitName}, {visiblePlayers.length} players with points
            </p>
          </div>
          <button className="legacy-icon-btn" aria-label="Close"
            style={{
              background: 'none',
              border: 'none',
              color: colors.textDim,
              fontSize: fontSize.xl,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '4px',
              borderRadius: borderRadius.sm,
            }}
            onClick={onClose}
          >
            <IconX size={18} stroke={1.8} />
          </button>
        </div>

        {/* Body */}
        <div style={{
          padding: spacing.lg,
          overflowY: 'auto',
          flex: 1,
        }}>
          {status.message && (
            <div style={{
              padding: spacing.sm,
              borderRadius: borderRadius.md,
              marginBottom: spacing.md,
              backgroundColor: status.type === 'error' ? colors.dangerSoft : 
                             status.type === 'success' ? colors.mintSoft : colors.azureSoft,
              color: status.type === 'error' ? colors.error : 
                     status.type === 'success' ? colors.mint : colors.azureText,
              border: `1px solid ${status.type === 'error' ? colors.dangerLine : 
                                   status.type === 'success' ? colors.mintLine : colors.azureLine}`,
            }}>
              {status.message}
            </div>
          )}

          {/* Controls */}
          <div style={{ display: 'flex', gap: spacing.md, marginBottom: spacing.md, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              style={{
                flex: 1,
                padding: '10px 12px',
                backgroundColor: colors.background,
                color: colors.text,
                border: `1px solid ${colors.border}`,
                borderRadius: borderRadius.md,
                fontSize: fontSize.sm,
                outline: 'none',
                minWidth: '150px',
              }}
              type="text"
              placeholder="Search players"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            
            {/* ── Export Limit Control ── */}
            <div style={{ display: 'flex', gap: spacing.sm, alignItems: 'center' }}>
              <label style={{ color: colors.textDim, fontSize: fontSize.xs, whiteSpace: 'nowrap' }}>
                Export top
              </label>
              <input
                type="number"
                min="1"
                max={visiblePlayers.length}
                value={exportLimit}
                onChange={(e) => {
                  const val = parseInt(e.target.value) || 1;
                  handleExportLimitChange(val);
                }}
                style={{
                  width: '60px',
                  padding: '6px 8px',
                  backgroundColor: colors.background,
                  color: colors.text,
                  border: `1px solid ${colors.border}`,
                  borderRadius: borderRadius.sm,
                  fontSize: fontSize.xs,
                  outline: 'none',
                  textAlign: 'center',
                }}
              />
              <span style={{ color: colors.textDim, fontSize: fontSize.xs }}>
                of {visiblePlayers.length}
              </span>
            </div>

            <div style={{ display: 'flex', gap: spacing.sm, alignItems: 'center' }}>
              <label style={{ color: colors.textDim, fontSize: fontSize.xs }} title="Changes this export only; players' saved sponsors stay as they are">
                Sponsor for all (this export)
              </label>
              <input
                style={{
                  padding: '8px 12px',
                  backgroundColor: colors.background,
                  color: colors.text,
                  border: `1px solid ${colors.border}`,
                  borderRadius: borderRadius.md,
                  fontSize: fontSize.sm,
                  outline: 'none',
                  width: '120px',
                }}
                type="text"
                placeholder="Sponsor"
                onChange={(e) => updateAllSponsors(e.target.value)}
              />
            </div>
            <button
              style={{
                padding: '8px 20px',
                backgroundColor: colors.surfaceLight,
                color: colors.text,
                border: `1px solid ${colors.border}`,
                borderRadius: borderRadius.md,
                cursor: 'pointer',
                fontSize: fontSize.sm,
                fontWeight: '500',
              }}
              onClick={handleExport}
            >
              {format === 'graphic' ? 'Export graphic CSV' : `Export CSV (${exportCount})`}
            </button>
          </div>


          {/* ── Export format ── */}
          <div style={{ display: 'flex', gap: spacing.md, marginBottom: spacing.md, flexWrap: 'wrap', alignItems: 'center', padding: '10px 12px', backgroundColor: colors.background, border: `1px solid ${colors.borderLight}`, borderRadius: borderRadius.md, fontSize: fontSize.xs, color: colors.textDim }}>
            <span style={{ color: colors.textFaint }}>Format</span>
            {[
              { v: 'graphic', label: 'One row per graphic (Affinity Data Merge)' },
              { v: 'rows', label: 'One row per player' },
            ].map((o) => (
              <label key={o.v} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', color: format === o.v ? colors.text : colors.textDim }}>
                <input type="radio" name="export-format" checked={format === o.v} onChange={() => { setFormat(o.v as any); setPref('format', o.v); }} style={{ accentColor: colors.primary }} />
                {o.label}
              </label>
            ))}
            {format === 'graphic' && (
              <>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }} title="Auto-qualifiers get their own AQ1, AQ2… fields (with the event they qualified at) and are left out of the standings.">
                  <input type="checkbox" checked={aqSeparate} onChange={(e) => { setAqSeparate(e.target.checked); setPref('aqSeparate', e.target.checked ? '1' : '0'); }} style={{ accentColor: colors.primary }} />
                  Auto-qualifiers in their own block
                </label>
                <div style={{ flexBasis: '100%', display: 'flex', gap: spacing.md, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ color: colors.textFaint }} title="Optional. Each standings slot gets a Pnn_Plate field with one of these image paths, so qualified players can get a different (e.g. gold) row background.">Row plate images</span>
                  <input placeholder="Qualified plate (blank: Assets\plates\qualified.png)" value={qualifiedPlate} onChange={(e) => { setQualifiedPlate(e.target.value); setPref('qualifiedPlate', e.target.value); }} style={{ flex: 1, minWidth: '220px', padding: '6px 8px', backgroundColor: colors.surface, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.xs, outline: 'none' }} />
                  <input placeholder="Normal plate (blank: Assets\plates\normal.png)" value={normalPlate} onChange={(e) => { setNormalPlate(e.target.value); setPref('normalPlate', e.target.value); }} style={{ flex: 1, minWidth: '160px', padding: '6px 8px', backgroundColor: colors.surface, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: borderRadius.sm, fontSize: fontSize.xs, outline: 'none' }} />
                </div>
                <div style={{ flexBasis: '100%', color: colors.textFaint, lineHeight: 1.5 }}>
                  Fields: AQ1_Name, AQ1_FullName, AQ1_CharacterImage, AQ1_Event, AQ1_EventLogo… then P01_Rank, P01_Name, P01_Points / P01_PointsText, P01_CharacterImage, P01_Flag, P01_Status, P01_Plate… for the top {exportLimit}. In Affinity: Use "All records", no range.
                </div>
              </>
            )}
          </div>
          {/* Player Table */}
          <div style={{ overflow: 'auto', maxHeight: '500px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', padding: '6px 10px', borderBottom: `1px solid ${colors.border}`, color: colors.textFaint, fontSize: '11px', fontWeight: '600' }}>Rank</th>
                  <th style={{ textAlign: 'left', padding: '6px 10px', borderBottom: `1px solid ${colors.border}`, color: colors.textFaint, fontSize: '11px', fontWeight: '600' }}>Sponsor</th>
                  <th style={{ textAlign: 'left', padding: '6px 10px', borderBottom: `1px solid ${colors.border}`, color: colors.textFaint, fontSize: '11px', fontWeight: '600' }}>Player</th>
                  <th style={{ textAlign: 'left', padding: '6px 10px', borderBottom: `1px solid ${colors.border}`, color: colors.textFaint, fontSize: '11px', fontWeight: '600' }}>Character</th>
                  <th style={{ textAlign: 'left', padding: '6px 10px', borderBottom: `1px solid ${colors.border}`, color: colors.textFaint, fontSize: '11px', fontWeight: '600' }}>Points</th>
                  <th style={{ textAlign: 'left', padding: '6px 10px', borderBottom: `1px solid ${colors.border}`, color: colors.textFaint, fontSize: '11px', fontWeight: '600' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredPlayers.slice(0, exportLimit).map((player, index) => {
                  const showPlayer = player.totalPoints > 0 || player.autoQualified;
                  if (!showPlayer) return null;
                  
                  return (
                    <tr
                      key={player.discriminator}
                      style={{
                        backgroundColor: player.autoQualified ? 'rgba(74, 168, 255, 0.06)' : 'transparent',
                      }}
                    >
                      <td style={{ padding: '6px 10px', borderBottom: `1px solid ${colors.borderLight}`, color: colors.text }}>
                        {player.autoQualified ? <IconTrophy size={16} color={colors.gold} /> : (player.displayRank || `#${player.rank}`)}
                      </td>
                      <td style={{ padding: '6px 10px', borderBottom: `1px solid ${colors.borderLight}` }}>
                        <input
                          style={{
                            width: '100%',
                            padding: '4px 8px',
                            backgroundColor: colors.background,
                            color: colors.text,
                            border: `1px solid ${colors.border}`,
                            borderRadius: borderRadius.sm,
                            fontSize: fontSize.xs,
                            outline: 'none',
                          }}
                          type="text"
                          value={player.sponsor}
                          onChange={(e) => updatePlayer(index, 'sponsor', e.target.value)}
                          placeholder="Sponsor"
                        />
                      </td>
                      <td style={{ padding: '6px 10px', borderBottom: `1px solid ${colors.borderLight}` }}>
                        <input
                          style={{
                            width: '100%',
                            padding: '4px 8px',
                            backgroundColor: colors.background,
                            color: colors.text,
                            border: `1px solid ${colors.border}`,
                            borderRadius: borderRadius.sm,
                            fontSize: fontSize.xs,
                            outline: 'none',
                          }}
                          type="text"
                          value={player.gamertag}
                          onChange={(e) => updatePlayer(index, 'gamertag', e.target.value)}
                          placeholder="Player name"
                        />
                        <div style={{ fontSize: fontSize.xs, color: colors.textDim }}>
                          Original: {player.originalGamertag}
                        </div>
                      </td>
                      <td style={{ padding: '6px 10px', borderBottom: `1px solid ${colors.borderLight}` }}>
                        <select
                          style={{
                            width: '100%',
                            padding: '4px 8px',
                            backgroundColor: colors.background,
                            color: colors.text,
                            border: `1px solid ${colors.border}`,
                            borderRadius: borderRadius.sm,
                            fontSize: fontSize.xs,
                            outline: 'none',
                          }}
                          value={player.character}
                          onChange={(e) => updatePlayer(index, 'character', e.target.value)}
                        >
                          <option value="">Select...</option>
                          {availableCharacters.map(char => (
                            <option key={char} value={char}>{char}</option>
                          ))}
                        </select>
                        {player.characterImagePath && (
                          <div style={{ fontSize: fontSize.xs, color: colors.textDim }}>
                            Path: {player.characterImagePath}
                          </div>
                        )}
                        {savedCharacters[player.discriminator] && (
                          <div style={{ fontSize: fontSize.xs, color: colors.azureText }}>
                            Saved: {savedCharacters[player.discriminator]}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '6px 10px', borderBottom: `1px solid ${colors.borderLight}`, color: colors.azureText, fontWeight: 'bold' }}>
                        {player.totalPoints} pts
                      </td>
                      <td style={{ padding: '6px 10px', borderBottom: `1px solid ${colors.borderLight}`, color: player.autoQualified ? colors.azureText : colors.textDim, fontSize: fontSize.xs }}>
                        {player.autoQualified ? 'Auto-qualified' : 'On points'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Summary */}
          <div style={{
            marginTop: spacing.md,
            padding: spacing.sm,
            backgroundColor: colors.background,
            borderRadius: borderRadius.md,
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: spacing.sm,
          }}>
            <span style={{ color: colors.textDim, fontSize: fontSize.xs }}>
              {visiblePlayers.length} players, {visiblePlayers.filter(p => p.autoQualified).length} auto-qualified, exporting {exportCount}
            </span>
            <span style={{ color: colors.textDim, fontSize: fontSize.xs }}>
              {gameName}, {availableCharacters.length} characters
            </span>
          </div>
        </div>

        {/* Footer */}
        <div style={{
          padding: spacing.lg,
          borderTop: `1px solid ${colors.borderLight}`,
          display: 'flex',
          justifyContent: 'flex-end',
          gap: spacing.md,
        }}>
          <button
            style={{
              padding: '10px 24px',
              backgroundColor: colors.surfaceLight,
              color: colors.text,
              border: `1px solid ${colors.border}`,
              borderRadius: borderRadius.md,
              cursor: 'pointer',
              fontSize: fontSize.sm,
            }}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            style={{
              padding: '10px 24px',
              backgroundColor: colors.primary,
              color: colors.textBright,
              border: 'none',
              borderRadius: borderRadius.md,
              cursor: 'pointer',
              fontSize: fontSize.sm,
              fontWeight: 600,
            }}
            onClick={handleExport}
          >
            {format === 'graphic' ? 'Export graphic CSV' : `Export CSV (${exportCount})`}
          </button>
        </div>
      </div>
    </div>
  );
}