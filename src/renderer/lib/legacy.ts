// src/renderer/lib/legacy.ts
//
// Rebuilds the old `window.electronAPI` object for the Circuits and Top 8
// screens, on top of the new bridge. Same method names and arguments.

const inv =
  (channel: string) =>
  (...args: unknown[]) =>
    window.afgc.invoke(channel, ...args);

export function installLegacyApi() {
  window.electronAPI = {
    circuit: {
      getCircuits: inv('circuit:getAll'),
      getCircuit: inv('circuit:get'),
      getCircuitGames: inv('circuit:getGames'),
      getCircuitTournaments: inv('circuit:getTournaments'),
      create: inv('circuit:create'),
      editGames: inv('circuit:editGames'),
      updateSetting: inv('circuit:updateSetting'),
      getCircuitsForGame: inv('circuit:getCircuitsForGame'),
      getRegionRules: inv('circuit:getRegionRules'),
      addRegionRule: inv('circuit:addRegionRule'),
      deleteRegionRule: inv('circuit:deleteRegionRule'),
      getRegions: inv('circuit:getRegions'),
      addRegion: inv('circuit:addRegion'),
      deleteRegion: inv('circuit:deleteRegion'),
      editRegion: inv('circuit:editRegion'),
      getPointsConfig: inv('circuit:getPointsConfig'),
      addPointsConfig: inv('circuit:addPointsConfig'),
      deletePointsConfig: inv('circuit:deletePointsConfig'),
      getTierAutoQualify: inv('circuit:getTierAutoQualify'),
      setTierAutoQualify: inv('circuit:setTierAutoQualify'),
      addEvent: inv('circuit:addEvent'),
      removeEvent: inv('circuit:removeEvent'),
      editEvent: inv('circuit:editEvent'),
      getAvailableEvents: inv('circuit:getAvailableEvents'),
      getTiers: inv('circuit:getTiers'),
      getLeaderboard: inv('circuit:getLeaderboard'),
      getQualificationOdds: inv('circuit:getQualificationOdds'),
      exportLeaderboardData: inv('circuit:exportLeaderboardData'),
      exportGraphicData: inv('circuit:exportGraphicData'),
      characterNames: inv('circuit:characterNames'),
      writeGraphics: inv('circuit:writeGraphics'),
      setPlayerRegion: inv('circuit:setPlayerRegion'),
      getPlayerTeam: inv('circuit:getPlayerTeam'),
      setPlayerTeam: inv('circuit:setPlayerTeam'),
      createCustomEvent: inv('circuit:createCustomEvent'),
      saveQualifierTier: inv('circuit:saveQualifierTier'),
      logos: inv('circuit:logos'),
      importLogo: inv('circuit:importLogo'),
      removeLogo: inv('circuit:removeLogo'),
    },
    top8: {
      getPhases: inv('top8:getPhases'),
      writeGraphics: inv('top8:writeGraphics'),
      getPlayersForPhase: inv('top8:getPlayersForPhase'),
      getCharacters: inv('top8:getCharacters'),
      getPlayerCharacterForEvent: inv('top8:getPlayerCharacterForEvent'),
      getEventStandings: inv('top8:getEventStandings'),
      getPointsForEvent: inv('top8:getPointsForEvent'),
      exportTop8: inv('top8:exportTop8'),
      exportResults: inv('top8:exportResults'),
      getGameLogo: inv('top8:getGameLogo'),
      getPostContext: inv('top8:getPostContext'),
      getBracketSlots: inv('top8:getBracketSlots'),
      saveHashtags: inv('top8:saveHashtags'),
      flags: inv('top8:flags'),
    },
    player: {
      getPlayer: inv('player:get'),
      update: inv('player:update'),
      search: inv('player:search'),
      createCustom: inv('player:createCustom'),
      saveCharacter: inv('player:saveCharacter'),
      getCharacter: inv('player:getCharacter'),
    },
    tournament: {
      getTournaments: inv('tournament:getAll'),
      getTournament: inv('tournament:get'),
      getGames: inv('tournament:getGames'),
      getActiveGames: inv('tournament:getActiveGames'),
      getCustomEventPlayers: inv('tournament:getCustomEventPlayers'),
      updateCustomEventStandings: inv('tournament:updateCustomEventStandings'),
    },
    liquipedia: {
      getToken: inv('liquipedia:getToken'),
      setToken: inv('liquipedia:setToken'),
      enrichTournament: inv('liquipedia:enrichTournament'),
      crossReferenceEvents: inv('liquipedia:crossReferenceEvents'),
      crossReferencePlayers: inv('liquipedia:crossReferencePlayers'),
    },
    utils: {
      openExternal: inv('utils:openExternal'),
    },
    onProgress: (callback: (data: unknown) => void) => window.afgc.on('progress', callback as any),
  };
}

/**
 * The old version kept API tokens and a second list of blocked game names in
 * browser storage. Hand them to the main process once (tokens are stored
 * encrypted, names join the one block list), then forget them here.
 */
export async function migrateLegacyTokens(
  adopt: (t: { startgg?: string | null; liquipedia?: string | null; blockedGames?: string[] | null }) => Promise<unknown>
) {
  try {
    const startgg = localStorage.getItem('startgg_token');
    const liquipedia = localStorage.getItem('liquipedia_token');
    let blockedGames: string[] = [];
    try {
      const raw = JSON.parse(localStorage.getItem('blocked_games') || '[]');
      if (Array.isArray(raw)) blockedGames = raw.filter((n) => typeof n === 'string');
    } catch {
      /* unreadable list — ignore */
    }
    if (!startgg && !liquipedia && !blockedGames.length) return;
    await adopt({ startgg, liquipedia, blockedGames });
    localStorage.removeItem('startgg_token');
    localStorage.removeItem('liquipedia_token');
    localStorage.removeItem('blocked_games');
  } catch {
    /* storage unavailable — nothing to migrate */
  }
}
