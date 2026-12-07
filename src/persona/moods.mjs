// The tone of each /daily reply, drawn at random so the replies do not settle into one habit.
// A daily report is something the member finished, so most replies praise them, grudgingly;
// the rest guilt-trip, ask a short question or roast. This sets the tone only; the wording is
// left to the model.
import { randomInt } from 'node:crypto';

export const dailyMoods = [
  { mood: '不爽地誇', weight: 6 },
  { mood: '情勒', weight: 2 },
  { mood: '反問', weight: 1 },
  { mood: '嗆', weight: 1 },
];

export function pickDailyMood(random = randomInt) {
  const total = dailyMoods.reduce((sum, { weight }) => sum + weight, 0);
  let roll = random(total);
  for (const { mood, weight } of dailyMoods) {
    if (roll < weight) return mood;
    roll -= weight;
  }
  return dailyMoods[0].mood;
}
