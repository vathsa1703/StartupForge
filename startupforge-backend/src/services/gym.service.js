'use strict';

const { getDb, isUuid } = require('../db');
const repo = require('../db/repo');
const { GAMES, GAME_MAP } = require('../gym/games');
const { newSeed } = require('../engine/rng');
const { HttpError, notFound } = require('../middleware/errors');

const MAX_LEVEL = 6;
const DAILY_CHALLENGE_LIMIT = 60;

const dayKey = (d = new Date()) => d.toISOString().slice(0, 10);

function weekKey(d = new Date()) {
  // ISO week number
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date - yearStart) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** XP needed to reach each founder rank; ranks are derived, not stored. */
function rankFor(xp) {
  const level = Math.floor(Math.sqrt(xp / 50)) + 1;
  const floor = 50 * (level - 1) ** 2;
  const next = 50 * level ** 2;
  return { level, xpIntoLevel: xp - floor, xpForLevel: next - floor };
}

function progressOf(user, gameId) {
  const p = user.gym.games[gameId];
  return p ? { played: p.played, level: p.level, avgScore: p.played ? Number((p.totalScore / p.played).toFixed(2)) : null } : { played: 0, level: 1, avgScore: null };
}

function overview(user) {
  const today = dayKey();
  const yesterday = dayKey(new Date(Date.now() - 86400000));
  const streakAlive = user.gym.lastPlayedDay === today || user.gym.lastPlayedDay === yesterday;
  return {
    xp: user.gym.xp,
    rank: rankFor(user.gym.xp),
    streak: streakAlive ? user.gym.streak : 0,
    bestStreak: user.gym.bestStreak,
    playedToday: user.gym.lastPlayedDay === today,
    weeklyXp: user.gym.weekKey === weekKey() ? user.gym.weeklyXp : 0,
    games: GAMES.map((g) => ({ id: g.id, title: g.title, skill: g.skill, answerType: g.answerType, ...progressOf(user, g.id) })),
  };
}

async function start(user, gameId) {
  const game = GAME_MAP[gameId];
  if (!game) throw notFound('Unknown game');

  await repo.gym.purgeStale(user.id);
  if ((await repo.gym.countLastDay(user.id)) >= DAILY_CHALLENGE_LIMIT) throw new HttpError(429, 'That is plenty of reps for one day. Come back tomorrow.');
  const avoid = await repo.gym.recentTitles(user.id, gameId);
  const startup = await repo.startups.latestContext(user.id);

  const level = progressOf(user, gameId).level;
  const { public: pub, key } = await game.generate({ level, startup, avoid, seed: newSeed() });
  const challenge = await repo.gym.create({ ownerId: user.id, game: gameId, level, title: pub.title, public: pub, key });
  return { id: challenge.id, game: gameId, gameTitle: game.title, answerType: game.answerType, level, challenge: pub };
}

async function answer(user, challengeId, value) {
  const challenge = isUuid(challengeId) ? await repo.gym.owned(user.id, challengeId) : null;
  if (!challenge) throw notFound('Challenge not found or expired');
  if (challenge.answeredAt) throw new HttpError(409, 'You already answered this one');
  const game = GAME_MAP[challenge.game];

  const result = await game.grade({ answer: value, key: challenge.key, public: challenge.public });
  const score = Math.min(1, Math.max(0, Number(result.score) || 0));
  const xp = Math.round(10 * challenge.level * score) + (score === 1 ? 5 : 0);

  // Claiming the challenge and awarding XP are one transaction, so a double
  // submit can never award XP twice and a failure never loses the answer.
  return getDb().tx(async (q) => {
    if (!(await repo.gym.claim(challenge.id, { ...result, score, xp }, q))) throw new HttpError(409, 'You already answered this one');

    const fresh = await repo.users.lock(user.id, q);
    const gym = fresh.gym;
    const today = dayKey();
    const yesterday = dayKey(new Date(Date.now() - 86400000));
    if (gym.lastPlayedDay !== today) {
      gym.streak = gym.lastPlayedDay === yesterday ? gym.streak + 1 : 1;
      gym.lastPlayedDay = today;
    }
    gym.bestStreak = Math.max(gym.bestStreak, gym.streak);
    gym.xp += xp;
    const wk = weekKey();
    if (gym.weekKey !== wk) {
      gym.weekKey = wk;
      gym.weeklyXp = 0;
    }
    gym.weeklyXp += xp;

    // Difficulty follows the player: three strong answers in a row moves up, a miss moves down.
    const p = gym.games[challenge.game] || { played: 0, totalScore: 0, level: 1, streakCorrect: 0 };
    const next = { played: p.played + 1, totalScore: p.totalScore + score, level: p.level, streakCorrect: p.streakCorrect };
    let levelChange = 0;
    if (score >= 0.8) {
      next.streakCorrect += 1;
      if (next.streakCorrect >= 3 && next.level < MAX_LEVEL) {
        next.level += 1;
        next.streakCorrect = 0;
        levelChange = 1;
      }
    } else {
      next.streakCorrect = 0;
      if (score < 0.4 && next.level > 1) {
        next.level -= 1;
        levelChange = -1;
      }
    }
    gym.games = { ...gym.games, [challenge.game]: next };
    await repo.users.saveGym(user.id, gym, q);

    return { result: { ...result, score }, xp, levelChange, overview: overview(fresh) };
  });
}

async function weeklyLeaderboard(user, limit = 20) {
  const wk = weekKey();
  const top = await repo.users.weeklyTop(wk, limit);
  return { week: wk, entries: top.map((u, i) => ({ rank: i + 1, name: u.name, weeklyXp: u.weeklyXp, streak: u.streak, you: u.id === user.id })) };
}

module.exports = { overview, start, answer, weeklyLeaderboard, rankFor, weekKey, dayKey };
