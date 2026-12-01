// src/main/startgg/queries.ts
//
// GraphQL documents for start.gg. The tournament / standings / sets / user
// queries are the ones the app already used successfully; the discovery and
// entrants queries follow shapes proven in CFresh's FGC-Framework.

export const TOURNAMENT = `
  query Tournament($slug: String!) {
    tournament(slug: $slug) {
      id
      name
      slug
      hashtag
      startAt
      endAt
      city
      addrState
      countryCode
      timezone
      isOnline
      numAttendees
      url
      events {
        id
        name
        slug
        startAt
        numEntrants
        isOnline
        state
        competitionTier
        videogame { id name }
      }
    }
  }
`;

export const EVENT_STANDINGS = `
  query EventStandings($eventId: ID!, $page: Int!, $perPage: Int!) {
    event(id: $eventId) {
      id
      standings(query: { page: $page, perPage: $perPage }) {
        pageInfo { totalPages total }
        nodes {
          placement
          entrant {
            id
            name
            participants {
              gamerTag
              prefix
              user {
                discriminator
                genderPronoun
                location { country }
                authorizations { type externalUsername }
              }
            }
          }
        }
      }
    }
  }
`;

export const EVENT_SETS = `
  query EventSets($eventId: ID!, $page: Int!, $perPage: Int!) {
    event(id: $eventId) {
      id
      sets(page: $page, perPage: $perPage, sortType: STANDARD) {
        pageInfo { totalPages total }
        nodes {
          id
          round
          fullRoundText
          winnerId
          displayScore
          phaseGroup {
            displayIdentifier
            phase { name }
          }
          slots {
            standing { stats { score { value } } }
            entrant {
              id
              participants {
                gamerTag
                prefix
                user { discriminator }
              }
            }
          }
        }
      }
    }
  }
`;

export const VIDEOGAME = `
  query Videogame($id: ID!) {
    videogame(id: $id) {
      id
      name
      images { url type }
      characters {
        id
        name
        images { url type }
      }
    }
  }
`;

export const SEARCH_VIDEOGAMES = `
  query SearchVideogames($name: String!) {
    videogames(query: { filter: { name: $name }, perPage: 25 }) {
      nodes { id name }
    }
  }
`;

export const USER = `
  query User($slug: String!) {
    user(slug: $slug) {
      id
      discriminator
      genderPronoun
      location { country }
      authorizations { type externalUsername }
      player { gamerTag prefix }
    }
  }
`;

export const CURRENT_USER = `
  query CurrentUser {
    currentUser {
      id
      slug
      player { gamerTag }
    }
  }
`;

export const DISCOVER_TOURNAMENTS = `
  query Discover($page: Int!, $perPage: Int!, $videogameIds: [ID]!, $afterDate: Timestamp, $beforeDate: Timestamp) {
    tournaments(query: {
      page: $page
      perPage: $perPage
      sortBy: "startAt asc"
      filter: { videogameIds: $videogameIds, afterDate: $afterDate, beforeDate: $beforeDate }
    }) {
      nodes {
        id
        name
        slug
        startAt
        endAt
        city
        countryCode
        isOnline
        numAttendees
        events(filter: { videogameId: $videogameIds }) {
          id
          name
          slug
          startAt
          numEntrants
          isOnline
          state
          videogame { id name }
        }
      }
    }
  }
`;

export const EVENT_ENTRANTS = `
  query EventEntrants($slug: String!, $page: Int!, $perPage: Int!) {
    event(slug: $slug) {
      id
      name
      videogame { id name }
      tournament { name }
      entrants(query: { page: $page, perPage: $perPage }) {
        pageInfo { totalPages total }
        nodes {
          participants {
            prefix
            gamerTag
            user { discriminator location { state country } }
          }
        }
      }
    }
  }
`;

/** An event's phases (Bracket, Top 48, Top 8…) and the brackets (pools) in each. */
export const EVENT_PHASES = `
  query EventPhases($eventId: ID!) {
    event(id: $eventId) {
      id
      phases {
        id
        name
        phaseOrder
        state
        phaseGroups(query: { page: 1, perPage: 128 }) {
          nodes { id displayIdentifier state }
        }
      }
    }
  }
`;

/** Everyone seeded into one bracket (works before it starts). */
export const PHASE_GROUP_SEEDS = `
  query PhaseGroupSeeds($groupId: ID!, $page: Int!, $perPage: Int!) {
    phaseGroup(id: $groupId) {
      id
      seeds(query: { page: $page, perPage: $perPage }) {
        pageInfo { totalPages }
        nodes {
          seedNum
          groupSeedNum
          entrant {
            id
            participants { gamerTag prefix user { discriminator location { country } } }
          }
        }
      }
    }
  }
`;

/** A bracket's sets, including ones not played yet (to place players in the Top 8 bracket). */
export const PHASE_GROUP_SETS = `
  query PhaseGroupSets($groupId: ID!, $page: Int!, $perPage: Int!) {
    phaseGroup(id: $groupId) {
      id
      sets(page: $page, perPage: $perPage, sortType: STANDARD) {
        pageInfo { totalPages }
        nodes {
          id
          identifier
          round
          fullRoundText
          slots {
            entrant {
              id
              participants { gamerTag prefix user { discriminator location { country } } }
            }
          }
        }
      }
    }
  }
`;

/** Who has registered for an event so far (qualification projections). */
export const EVENT_REGISTRATIONS = `
  query EventRegistrations($eventId: ID!, $page: Int!, $perPage: Int!) {
    event(id: $eventId) {
      id
      state
      numEntrants
      startAt
      tournament { registrationClosesAt isRegistrationOpen isOnline }
      entrants(query: { page: $page, perPage: $perPage }) {
        pageInfo { totalPages total }
        nodes {
          participants { gamerTag user { discriminator } }
        }
      }
    }
  }
`;

/** Everything the Upcoming Event graphic needs about a tournament (falls back to TOURNAMENT if start.gg rejects a field). */
export const UPCOMING_TOURNAMENT = `
  query UpcomingTournament($slug: String!) {
    tournament(slug: $slug) {
      id
      name
      slug
      hashtag
      startAt
      endAt
      city
      addrState
      countryCode
      timezone
      isOnline
      numAttendees
      registrationClosesAt
      url
      images { url type }
      streams { streamName streamSource }
      events {
        id
        name
        slug
        startAt
        numEntrants
        isOnline
        state
        type
        teamRosterSize { maxPlayers }
        videogame { id name }
      }
    }
  }
`;

/** Who runs a tournament (for following an organizer). */
export const TOURNAMENT_OWNER = `
  query TournamentOwner($slug: String!) {
    tournament(slug: $slug) {
      id
      name
      slug
      startAt
      owner { id slug name player { gamerTag } }
    }
  }
`;

/** An organizer's tournaments, newest first, with only the events of the given games. */
export const OWNER_TOURNAMENTS = `
  query OwnerTournaments($ownerId: ID!, $page: Int!, $perPage: Int!, $videogameIds: [ID]!) {
    tournaments(query: {
      page: $page
      perPage: $perPage
      sortBy: "startAt desc"
      filter: { ownerId: $ownerId, videogameIds: $videogameIds }
    }) {
      nodes {
        id
        name
        slug
        startAt
        endAt
        isOnline
        events(filter: { videogameId: $videogameIds }) {
          id
          name
          numEntrants
          state
          videogame { id name }
        }
      }
    }
  }
`;
